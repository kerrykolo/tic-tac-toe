// ======================================================
// SG.ExecutionRecovery
// ======================================================
// Existing CPU functions; shared classic-script game state.
// Function bodies preserved during structural relocation.
// ======================================================

  function cpuResetWatchdog(turnState=null){
    cpuWatchdog.turnState=turnState;cpuWatchdog.failedAttempts=0;cpuWatchdog.recoveryAttempts=0;
    cpuWatchdog.failedPlans.clear();cpuWatchdog.paused=false;cpuWatchdog.rollingSince=null;cpuWatchdog.rollingPhase=null;
    document.querySelector('#cpu-execution-diagnostic')?.remove();
    refreshSpectatorStatus();
  }

  function cpuDiagnostic(reason,detail={}){
    const entry={turn,faction:activeFaction,season,ap:remainingAP,supply:controls.get(activeFaction)?.supply,reason,...detail};
    cpuWatchdog.diagnostics.push(entry);
    if(cpuWatchdog.diagnostics.length>100)cpuWatchdog.diagnostics.shift();
    console.warn('Historical Tactica CPU:',entry);
  }

  function cpuCellKey(cell){return cell?cell.cellIndex+':'+cell.parentElement?.sectionRowIndex:'-';}

  function cpuPlanKey(plan){
    if(!plan)return '';
    return [plan.unit?.dataset.number,plan.action,plan.kind,plan.resource,cpuCellKey(plan.path?.[0]?.cell),cpuCellKey(plan.target?.closest('td'))].join('|');
  }

  function cpuExecutionFingerprint(){
    return JSON.stringify([turn,activeFaction,season,summerStarted,summerMode,remainingAP,forcedMarchPoints,turnStats?.roll,turnStats?.resupplied,
      turnStats?.attacks,turnStats?.kills,turnStats?.losses,turnStats?.baseHits,turnStats?.villageSupplyGained,
      [...controls].map(([id,p])=>[id,p.supply,p.victoryPoints]),
      [...table.querySelectorAll('td > .unit')].map(u=>[u.dataset.faction,u.dataset.number,cpuCellKey(u.closest('td')),turnStats?.movementBonusPools?.get(u)]),
      [seasonDialog,badHarvestDialog,battleDialog,baseAttackDialog,villageSupplyDialog,finishModeDialog].map(d=>d.open),
      battle?.phase,battle?.committedSupport,Boolean(pendingAdvance),awaitingChainChoice]);
  }

  function cpuRecordAttempt(before,after){
    if(before!==after){cpuWatchdog.failedAttempts=0;cpuWatchdog.recoveryAttempts=0;cpuWatchdog.failedPlans.clear();return false;}
    return ++cpuWatchdog.failedAttempts>=3;
  }

  function cpuPauseExecution(reason){
    cpuWatchdog.paused=true;cpuDiagnostic(reason);
    refreshSpectatorStatus();
    // An unresolved modal can block the normal notice queue. Put an explicit
    // recovery exit inside that modal rather than silently trapping the player.
    const current=[seasonDialog,badHarvestDialog,battleDialog,baseAttackDialog,villageSupplyDialog,finishModeDialog].filter(d=>d.open).at(-1);
    if(current){
      const diagnostic=document.createElement('div');
      diagnostic.id='cpu-execution-diagnostic';diagnostic.setAttribute('role','alert');
      const message=document.createElement('p');message.textContent='CPU execution paused. '+reason+' Your last valid save has been retained where possible.';
      const exit=document.createElement('button');exit.type='button';exit.textContent='Return to main menu';exit.addEventListener('click',()=>safeMenu());
      diagnostic.append(message,exit);current.append(diagnostic);exit.focus();
    }else notice('CPU execution paused','The CPU could not safely complete its current operation. Reload a valid save or return to the main menu. Diagnostic: '+reason);
  }

  function cpuRecoverExecution(reason,plan){
    cpuDiagnostic(reason,{plan:cpuPlanKey(plan)});
    if(plan)cpuWatchdog.failedPlans.add(cpuPlanKey(plan));
    cpuWatchdog.failedAttempts=0;cpuWatchdog.recoveryAttempts++;
    cpuPlan=null;cpuClearVisual();
    if(plan?.unit){
      (turnStats.cpuTerritorialHeld??=new Set()).add(plan.unit);
      (turnStats.cpuFrontlineBlocked??=new Set()).add(plan.unit);
    }
    if(cpuWatchdog.recoveryAttempts<=2){
      delete turnStats.cpuFormationMoves;
      delete turnStats.cpuCohesionForcedMarchPlan;
      delete turnStats.cpuAssaultForcedMarchPlan;
      delete turnStats.cpuTerritorialForcedMarch;
      cpuDelay(300);return;
    }
    const unresolved=[seasonDialog,badHarvestDialog,battleDialog,baseAttackDialog,villageSupplyDialog,finishModeDialog].some(d=>d.open)||pendingAdvance||awaitingChainChoice||chargeStart;
    if(isSummerOpen()&&!unresolved){
      endSummer('CPU ended Summer after unsuccessful action recovery.');
      return;
    }
    cpuPauseExecution(reason);
  }

  function safeCpuTick(){
    if(isGamePaused())return;
    if(!isCpuTurn()){if(cpuWatchdog.turnState!==null||cpuWatchdog.paused)cpuResetWatchdog();cpuTick();return;}
    if(cpuWatchdog.turnState!==turnStats)cpuResetWatchdog(turnStats);
    if(cpuWatchdog.paused)return;
    // Dice animations resolve asynchronously. Give their timer a generous
    // grace period, and never count the intended combat result hold as a failure.
    const now=gameplayTime();
    const animationPhase=battleDialog.open&&['rolling','blessing-rolling','blessing-reveal'].includes(battle?.phase)?battle.phase:null;
    if(animationPhase){
      if(cpuWatchdog.rollingPhase!==animationPhase){
        cpuWatchdog.rollingPhase=animationPhase;cpuWatchdog.rollingSince=now;
      }
      cpuWatchdog.rollingSince??=now;
      const delay=animationPhase==='blessing-rolling'?blessingAnimationDuration():animationPhase==='blessing-reveal'?650:battlePause*cpuSpeedFactors[cpuSpeed.value];
      if(now-cpuWatchdog.rollingSince>Math.max(20000,delay+5000)){
        cpuPauseExecution(animationPhase==='rolling'?'Combat dice animation did not complete.':'Divine Frenzy animation did not complete.');
      }
      return;
    }
    cpuWatchdog.rollingSince=null;cpuWatchdog.rollingPhase=null;
    // A deliberate animation, countdown, or user-owned dialog is not an attempt.
    const due=saveReady&&!uiBusy&&!restoringMatch&&now>=cpuNextAt&&
      !(battleDialog.open&&battle?.phase==='complete'&&cpuSpeed.value!=='instant'&&(!Number.isFinite(cpuResultDeadline)||cpuResultDeadline<=0||now<cpuResultDeadline))&&
      !document.querySelector('dialog[open]:not(#season-dialog):not(#bad-harvest-dialog):not(#battle-dialog):not(#base-attack-dialog):not(#village-supply-dialog):not(#finish-mode-dialog)');
    let before=null,oldPlan=cpuPlan,oldKey=cpuPlanKey(oldPlan),oldThrough=oldPlan?.path?.[0]?.through?.length??0;
    try{
      if(due)before=cpuExecutionFingerprint();
      cpuTick();
      if(!due||cpuWatchdog.turnState!==turnStats||!isCpuTurn())return;
      const after=cpuExecutionFingerprint();
      if(before!==after){cpuRecordAttempt(before,after);return;}
      // Planning/highlighting and intermediate visual movement are not failures.
      if((!oldPlan&&cpuPlan)||(oldPlan===cpuPlan&&(cpuPlan?.path?.[0]?.through?.length??0)<oldThrough))return;
      if(gameplayTime()<cpuNextAt&&oldPlan===cpuPlan)return;
      if(oldPlan&&!cpuPlan&&oldKey)cpuWatchdog.failedPlans.add(oldKey);
      if(cpuRecordAttempt(before,after))cpuRecoverExecution('Repeated action without gameplay progress',oldPlan);
    }catch(error){
      cpuDiagnostic('CPU execution exception',{message:String(error?.stack??error)});
      // Unknown partial mutations are not safe to retry or forcibly finalise.
      cpuPauseExecution(String(error?.message??error));
    }
  }
