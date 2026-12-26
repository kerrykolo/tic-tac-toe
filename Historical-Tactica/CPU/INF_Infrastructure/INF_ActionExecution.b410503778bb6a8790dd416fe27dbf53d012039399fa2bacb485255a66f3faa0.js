// ======================================================
// INF.ActionExecution
// ======================================================
// Existing CPU functions; shared classic-script game state.
// Function bodies preserved during structural relocation.
// ======================================================

  function isCpuSpectatorMatch() {
    return Boolean(matchMap && !onlineMatch && Array.from({length:matchMap.players},(_,i)=>String(i+1)).every(isCpuFaction));
  }

  // Spectator dialogs remain logically open for the shared game handlers,
  // but are non-modal so the speed controls and navigation stay accessible.
  function showCpuPresentationDialog(dialog) {
    const spectator = isCpuSpectatorMatch();
    dialog.toggleAttribute('data-cpu-presentation',spectator);
    if (spectator || (onlineMatch&&pauseMenuDialog.open)) dialog.show();
    else dialog.showModal();
  }

  function configureCpuPresentation(newMatch=false) {
    const spectator=isCpuSpectatorMatch();
    cpuSkipResult.hidden=!spectator;
    const newPlayerMatch=newMatch&&!onlineMatch&&!spectator&&hasCpuControllers();
    // A new mixed match must never inherit an earlier Instant session.
    if(newPlayerMatch)rememberPlayerCpuSpeed('normal');
    setCpuPresentationSpeed(spectator?'fast':playerCpuSpeed,false);
    refreshSpectatorToolbar();
  }

  // One countdown owner for combat completion, restoration and speed changes.
  function renderCpuCombatCountdown(now=gameplayTime()) {
    const seconds=Math.max(0,Math.ceil((cpuResultDeadline-now)/1000));
    cpuResultCountdown.hidden=seconds===0;
    if(seconds){
      const message='Continuing in '+seconds+(seconds===1?' second.':' seconds.')+' Select OK to continue now.';
      if(cpuResultCountdown.textContent!==message)cpuResultCountdown.textContent=message;
    }else cpuResultCountdown.textContent='';
    return seconds;
  }

  function startCpuCombatCountdown(now=gameplayTime()) {
    cpuResultDeadline=now+cpuCombatHoldMs();
    continueBattle.textContent='OK';
    return renderCpuCombatCountdown(now);
  }

  function rememberPlayerCpuSpeed(speed) {
    playerCpuSpeed=speed;
    try{localStorage.setItem('tactica.cpu-speed',speed);}catch{}
  }

  function setCpuPresentationSpeed(speed, remember=true) {
    if (!Object.hasOwn(cpuSpeedFactors,speed)) return;
    const now=gameplayTime(),previousFactor=cpuSpeedFactors[cpuPreviousSpeed];
    cpuSpeed.value=speed;
    if(remember&&!isCpuSpectatorMatch())rememberPlayerCpuSpeed(speed);
    document.body.toggleAttribute('data-cpu-instant',isCpuSpectatorMatch()&&speed==='instant');
    cpuSkipResult.disabled=speed==='instant';
    if(speed==='instant'){
      cpuNextAt=now;cpuClearVisual();
    }else if(cpuPhase==='operations'&&cpuPlan&&cpuLastTileAt!==null){
      cpuNextAt=Math.max(now,cpuLastTileAt+cpuTileDelay());
    }else{
      cpuNextAt=now+(previousFactor?Math.max(0,cpuNextAt-now)*cpuSpeedFactors[speed]/previousFactor:0);
    }
    cpuPreviousSpeed=speed;
    if(!remember)return;
    if(isCpuTurn()&&battleDialog.open&&battle?.phase==='complete'){
      startCpuCombatCountdown(now);
    }
    if(isCpuTurn()&&battle?.phase==='rolling'&&pendingCombatRollCompletion){
      if(speed==='instant'&&!isGamePaused())finishPendingCombatRoll();
      else scheduleBattleTimer(finishPendingCombatRoll,battlePause*cpuSpeedFactors[speed]);
    }
  }

  // Bounded work per timer callback: let the browser paint, process input,
  // dispatch dialog close events and perform queued storage work between batches.
  function runCpuExecutionBatch() {
    if(vrWalkingActive())return;
    if(briefingActive||isGamePaused()||turnStats?.spectatorPreparation)return;
    if (onlineMatch && isCpuTurn()) {
      const game = onlineMatch;
      game.replaying = true;
      try { safeCpuTick(); }
      finally { game.replaying = false; }
      return;
    }
    if (!isCpuSpectatorMatch() || cpuSpeed.value!=='instant') {safeCpuTick();return;}
    const deadline=performance.now()+8;
    for(let i=0;i<24;i++){
      const harvestWasOpen=badHarvestDialog.open,assaultWasOpen=baseAttackDialog.open;
      safeCpuTick();
      if(!isCpuTurn()||cpuWatchdog.paused||uiBusy||restoringMatch||
         (harvestWasOpen&&!badHarvestDialog.open)||(assaultWasOpen&&!baseAttackDialog.open)||
         document.querySelector('dialog[open]:not(#season-dialog):not(#bad-harvest-dialog):not(#battle-dialog):not(#base-attack-dialog):not(#village-supply-dialog):not(#finish-mode-dialog)')||
         performance.now()>=deadline)break;
    }
  }

  function cpuDelay(ms){cpuNextAt=gameplayTime()+ms*cpuSpeedFactors[cpuSpeed.value];}

  function cpuTileShown(){cpuLastTileAt=gameplayTime();cpuNextAt=cpuLastTileAt+cpuTileDelay();}

  function cpuClearVisual(){cpuVisual?.cancel();cpuVisual=null;}

  function cpuFollow(element){
    if(cpuSpeed.value==='instant'||tacticalCamera)return;
    animateCamera(cameraTargetRectPose(element.getBoundingClientRect()));
  }

  // Reconstruct AoH eligibility from live/restored siege state, not a transient plan.
  function cpuAggressiveFinalCombatAllowed(battle,chance) {
    if(!cpuAggressiveDoctrine())return true;
    const {attacker,defender,action}=battle;
    if(!cpuAggressiveAssaultChance(defender,chance,action))return false;
    if(cpuAggressiveAoHCombatAllowed(attacker,defender,action))return true;
    return chance>0.5&&cpuAggressiveAoHCombatAllowed(attacker,defender,action,'aggressive-aoh');
  }

  function cpuTick() {
    if(isGamePaused()||turnStats?.spectatorPreparation)return;
    if (!isCpuTurn()) {cpuClearVisual();cpuPhase=null;cpuLastTileAt=null;return;}
    if (!saveReady || uiBusy || restoringMatch) return;
    if (document.querySelector('dialog[open]:not(#season-dialog):not(#bad-harvest-dialog):not(#battle-dialog):not(#base-attack-dialog):not(#village-supply-dialog):not(#finish-mode-dialog)')) return;
    if(cpuTurnState!==turnStats){
      cpuClearVisual();cpuTurnState=turnStats;cpuPlan=null;cpuPhase=null;cpuLastTileAt=null;cpuAwaitingSummerEnd=false;cpuDelay(1000);
    }
    // Use the same authoritative Continue action at every speed.
    if (battleDialog.open && battle?.phase==='complete') {
      if (cpuSpeed.value==='instant') {continueBattle.click();return;}
      const now=gameplayTime();
      if (!Number.isFinite(cpuResultDeadline)||cpuResultDeadline<=0) startCpuCombatCountdown(now);
      if (!renderCpuCombatCountdown(now)) {continueBattle.click();return;}
      return;
    }
    const phase=badHarvestDialog.open?'harvest':battleDialog.open&&battle?'battle:'+battle.phase:
      seasonDialog.open?season+':'+(turnStats.roll===null?'unrolled':'ready'):pendingAdvance?'advance':'operations';
    if(phase!==cpuPhase){
      cpuPhase=phase;
      const delay=phase==='winter:ready'?1500:
        phase==='battle:attacker'?500:phase==='operations'?600:800;
      cpuNextAt=Math.max(cpuNextAt,gameplayTime()+delay*cpuSpeedFactors[cpuSpeed.value]);
    }
    if(gameplayTime()<cpuNextAt)return;
    if (badHarvestDialog.open) { document.querySelector('#acknowledge-bad-harvest').click(); return; }
    if (battleDialog.open && battle) {
      if (battle.phase === 'attacker') {
        (cpuExperimentalDoctrine()?cpuExperimentalPrepareCombatSupport:cpuPrepareCombatSupport)();
        updateAttackPool();
        // Recheck the real combat state, including an affordable sacrifice.
        const plannedChance = exactKillChance(cpuBlessingChoice(battle,controls.get(activeFaction).supply));
        if((battle.action==='charge'&&!cpuCavalryMayOccupy(battle.attacker,battle.defender.closest('td')))||(battle.action==='attack'&&!cpuNormalAttackPermitted(battle.attacker))||(!(cpuExperimentalDoctrine()?cpuExperimentalCombatAllowed:cpuAttackAllowed)(battle.action,plannedChance,battle.committedSupport,battle.defender.closest('td').matches(townSiteSelector),cpuIsCavalry(battle.attacker),attackDiceCount(battle)-1) && !(cpuStrategicDoctrine() && battle.action==='attack' && !chainCharge && !awaitingChainChoice && battle.reinforcement===true && !battle.divineFrenzy && (battle.adjacentSupport ?? 0)+(battle.attackGarrisonSupport ?? 0)>=2 && cpuStrategicHostileGarrison(battle.defender) && cpuStrategicGrade(plannedChance)>=2))||!cpuAggressiveFinalCombatAllowed(battle,plannedChance)){
          const action=battle.action;
          cancelBattle.click();
          cpuPlan=null;
          if(action==='charge'&&chargeStart){cancelChargeAction.click();turnStats.cpuChargeDeclined=true;}
          else {turnStats.cpuAdvanceOnly=true;if(cpuIsHoplite(selected))(turnStats.cpuTerritorialHeld??=new Set()).add(selected);}
          persistBattle();return;
        }
        rollAttacker.click();
       } else if (battle.phase === 'blessing') {
        if (blessingSacrificeQuote() && cpuBlessingChoice(battle,controls.get(activeFaction).supply).blessingEnhanced) offerBlessingSacrifice();
        prayForBlessing();
      }
      else if (battle.phase === 'defender') rollDefender.click();
      else if (battle.phase === 'resolve') resolveBattle.click();
      else if (battle.phase === 'revealing') revealBattle.click();
      return;
    }
    if (baseAttackDialog.open) {
      const { unit, cell, paid } = turnStats.structureChoice;
      const { raid, occupy } = structureOptions(unit, cell);
      const takeRaid = raid && (!occupy || (!paid && turnStats.cpuStructureIntent !== 'occupy'));
      delete turnStats.cpuStructureIntent;
      if (takeRaid && raid.supply > 0) turnStats.cpuCollectedSupply = !cpuAggressiveDoctrine();
      commitStructureChoice(Boolean(takeRaid));
      return;
    }
    if (finishModeDialog.open) { document.querySelector('#confirm-finish-mode').click(); return; }
    if (seasonDialog.open) {
      // The dialog closes synchronously but its close event may arrive after
      // another Instant batch. Finish the acknowledged skip exactly once.
      if (season === 'spring' && turnStats.badHarvestSkipped) acknowledgeBadHarvest();
      else if (season === 'spring' && turnStats.roll === null) springRoll.click();
      // Easy prioritises legal Spring Resupply over Redeployment at 2 or 3 AP.
      else if (season==='spring' && cpuEasyDoctrine() && [2,3].includes(remainingAP) &&
               controls.get(activeFaction).supply>=1 && !turnStats.resupplied && !springResupply.disabled) {
        springResupply.click(); persistBattle();
      }
      else if (season==='spring' && cpuStrategicDoctrine() && !springResupply.disabled && cpuStrategicSiegeResupply()) {
        springResupply.click(); persistBattle();
      }
      else if (season==='spring' && cpuAggressiveDoctrine() && remainingAP<modifiers.apCap &&
               controls.get(activeFaction).supply>=1 && !turnStats.resupplied && !springResupply.disabled) {
        springResupply.click(); persistBattle();
      }
      else if (season==='spring' && purchaseSpringRedeployment(cpuSpringRedeploymentPlan().map(([unit])=>unit))) { return; }
      else if (summerRedeploymentPending()) {
        const units=turnStats.redeploymentPurchased, sites=redeploymentDestinations(activeFaction);
        if(sites.length>=units.length){turnStats.redeploymentDraft=units.map((unit,i)=>[unit,sites[i]]);finishSummerRedeployment();}
        else recoverImpossibleRedeployment();
        return;
      }
      else if (season==='spring'&&!cpuStrategicDoctrine()&&(cpuExperimentalDoctrine()?(remainingAP>=2&&remainingAP<=3&&controls.get(activeFaction).supply>=3):cpuAggressiveDoctrine()?remainingAP<modifiers.apCap&&controls.get(activeFaction).supply>=1:[2,3].includes(turnStats.roll)&&[2,3].includes(remainingAP)&&controls.get(activeFaction).supply>=2)&&!turnStats.resupplied&&!springResupply.disabled) {
        springResupply.click(); persistBattle();
      }
      else if (!seasonNext.disabled) seasonNext.click();
      return;
    }
    if (!isSummerOpen()) return;
    if (pendingAdvance) {
      const unit=pendingAdvance.attacker;
      const experimental=cpuExperimentalDoctrine();
      // Preserve a reachable Chain Charge before optional repositioning.
      const preserveChain=experimental&&pendingAdvance.action==='charge'&&!chainCharge&&cpuExperimentalChainPlan();
      const cell=cpuStrategicDoctrine()?cpuStrategicAdvance(pendingAdvance):preserveChain?null:experimental?cpuExperimentalFreeAdvance(pendingAdvance):cpuFreeAdvance(pendingAdvance);
      if(cell){
        select(unit);moving=pendingAdvance.resource;
        drop(unit,cell,moving);cpuFollow(unit);cpuTileShown();
      }
      if(pendingAdvance)skipAdvance.click();
      return;
    }
    if(summerMode==='charge'&&(cpuGarrisonLocked(chargeUnit))){
      cpuPlan=null;endSummer('CPU holds its garrison.');return;
    }
    if(!cpuEasyDoctrine()&&!cpuStrategicDoctrine()&&!cpuExperimentalDoctrine()&&summerMode==='combat'&&turnStats.cpuCollectedSupply&&remainingAP>=combatActions.attack.ap){
      const options=[];
      for(const unit of table.querySelectorAll('.unit[data-faction="'+activeFaction+'"]')){
        if(!canUseCombatAction('attack',unit))continue;
        for(const target of attackTargets(unit,'attack')){
          if(cpuGpr.village&&target.matches('td.neutral-town')&&structureRaidQuote(target)&&!cpuGarrisonLocked(unit)&&cpuCavalryMayMove(unit,target.closest('td'))&&canAnchorMoveToTile(unit,target.closest('td')))options.push({unit,target,rank:[1,-1]});
          else if(target.classList.contains('unit')&&cpuNormalAttackPermitted(unit)){
            const estimate=cpuCombatEstimate(unit,target,unit.closest('td'),remainingAP);
            if(cpuAttackAllowed('attack',estimate.chance,estimate.supportAP,target.closest('td').matches(townSiteSelector)))options.push({unit,target,rank:[target.closest('td').matches(townSiteSelector)?2:0,-estimate.chance]});
          }
        }
      }
      const next=cpuPick(options,cpuGpr.randomCombat);
      if(next){select(next.unit);if(next.target.matches('td.neutral-town')){targeting='attack';showStructureChoice(next.unit,next.target.closest('td'));}else{turnStats.cpuCollectedSupply=false;presentBattle(next.unit,next.target,'attack');}persistBattle();return;}
    }
    if(cpuStrategicDoctrine() && awaitingChainChoice){
      const next = !continueChargeAction.disabled && cpuStrategicCommittedCharge();
      if (!next) { cpuPlan=null; endSummer(); return; }
      continueChargeAction.click();
      if (awaitingChainChoice) { cpuPlan=null; endSummer(); return; }
      cpuPlan=next; persistBattle(); return;
    }
    if(cpuExperimentalDoctrine()&&awaitingChainChoice){
      const next=cpuExperimentalChainPlan();
      if(next&&!continueChargeAction.disabled){
        continueChargeAction.click();
        if(!awaitingChainChoice){cpuPlan=null;persistBattle();return;}
      }
      cpuPlan=null;endSummer();return;
    }
    const experimentalChain=cpuExperimentalDoctrine()&&summerMode==='charge'&&chainCharge&&!awaitingChainChoice;
    // Aggressive takes the legal follow-up before the generic turn-end guard.
    if((cpuAggressiveDoctrine()||cpuEndgameEnabled(activeFaction))&&awaitingChainChoice){
      const next=!continueChargeAction.disabled&&canBuyChainCharge(chargeUnit)?(cpuAggressiveDoctrine()?cpuAggressiveCommittedCharge():cpuChooseCharge(cpuRankedUnits(),true)):null;
      if(next){
        continueChargeAction.click();
        if(awaitingChainChoice){cpuPlan=null;endSummer();return;}
        if(cpuAggressiveDoctrine()){turnStats.cpuAggressiveChainTarget=next.target.dataset.number;cpuPlan=null;}
        else cpuPlan=next;
        persistBattle();return;
      }
      cpuPlan=null;endSummer();return;
    }
    if(cpuEasyDoctrine()&&summerMode==='combat'&&turnStats.cpuCollectedSupply&&remainingAP>=combatActions.attack.ap){
      const next=cpuEasyAction();
      if(next?.kind==='supply'){
        select(next.unit);targeting='attack';showStructureChoice(next.unit,next.target.closest('td'));persistBattle();return;
      }
      if(next?.kind==='easy-attack'){
        turnStats.cpuCollectedSupply=false;presentBattle(next.unit,next.target,'attack');persistBattle();return;
      }
    }
    const strategicCombat = cpuStrategicDoctrine() && summerMode==='combat' &&
      remainingAP>=combatActions.attack.ap;
    const strategicChain = cpuStrategicDoctrine() && summerMode==='charge' && chainCharge;
    const continuingChain = experimentalChain || strategicChain ||
      ((cpuAggressiveDoctrine() || cpuEndgameEnabled(activeFaction)) && summerMode==='charge' && chainCharge);
    if (!strategicCombat && (summerMode==='combat' || (turnStats.attacks>0 && !continuingChain) || awaitingChainChoice)) {
      cpuPlan=null;endSummer(); return;
    }
    if(!cpuPlan){
      // A completed tactical decision must not be repeated simply because a
      // presentation interval has not elapsed. Replanning consumes randomness
      // and can mutate formation state, making outcomes depend on speed.
      if(cpuAwaitingSummerEnd){cpuAwaitingSummerEnd=false;endSummer();return;}
      // Evaluate once per saved Summer. The Aggressive scheduler may request
      // recovery only after its higher-priority tactical actions are exhausted.
      const aggressiveOpening=cpuAggressiveDoctrine()&&summerMode==='uncommitted'&&!turnStats.cpuAggressiveOpeningChecked;
      if (cpuStrategicDoctrine() && summerMode==='charge') cpuPlan=cpuStrategicCommittedCharge();
      else cpuPlan=experimentalChain?cpuExperimentalChainPlan():summerMode==='charge'?(cpuExperimentalDoctrine()&&!cpuEndgameEnabled(activeFaction)?cpuExperimentalCombat(cpuExperimentalRows('AP'),turnStats.cpuExperimentalCombatMode??'opportunity',true):cpuAggressiveDoctrine()?cpuAggressiveCommittedCharge():cpuChooseCharge(cpuRankedUnits(),true)):(cpuChooseAction()??(cpuEasyDoctrine()||cpuStrategicDoctrine()||cpuExperimentalDoctrine()?null:cpuMerchantAction(!cpuShouldReplenish(controls.get(activeFaction).supply,turnStats.roll,remainingAP))));
      if(aggressiveOpening){
        turnStats.cpuAggressiveOpeningChecked=true;
        if(cpuPlan?.kind==='aggressive-replenish'){
          cpuPlan=null;endSummer('CPU replenishes Supply through Winter recovery.');return;
        }
        persistBattle();
      }
      if(!cpuPlan){
        if(summerMode==='charge'&&chargeStart){cancelChargeAction.click();turnStats.cpuChargeDeclined=true;persistBattle();return;}
        const visibleUntil=(cpuLastTileAt??0)+cpuTileDelay();
        if(cpuLastTileAt!==null&&gameplayTime()<visibleUntil){cpuAwaitingSummerEnd=true;cpuNextAt=visibleUntil;return;}
        // No tactical action remains. Accept any Provision Decay without
        // prompting, replanning, or delaying the normal Winter transition.
        endSummer();return;
      }
      if(cpuWatchdog.failedPlans.has(cpuPlanKey(cpuPlan))){
        (turnStats.cpuTerritorialHeld??=new Set()).add(cpuPlan.unit);
        (turnStats.cpuFrontlineBlocked??=new Set()).add(cpuPlan.unit);
        cpuPlan=null;return;
      }
      if(cpuAggressiveDoctrine()&&cpuAggressiveRememberCombat(cpuPlan))persistBattle();
      select(cpuPlan.unit);cpuFollow(cpuPlan.unit);
      if (cpuPlan.kind === 'barter') {
        const plan = cpuPlan; cpuPlan = null;
        if (!commitBartering(plan.unit, plan.town)) endSummer();
        return;
      }
      if(cpuPlan.action==='charge'&&summerMode!=='charge'){
        if(cpuAggressiveDoctrine())turnStats.cpuAggressiveChargeTarget=cpuPlan.target?.dataset.number??null;
        openUnitActions(cpuPlan.unit);showSupplyOptions(true);chargeAction.click();
        if(summerMode!=='charge'){cpuPlan=null;turnStats.cpuChargeDeclined=true;persistBattle();return;}
        persistBattle();
      }
      // Initial highlight occupies one tile interval. On rotation, the
      // selection takes place inside the existing interval, not an extra delay.
      cpuNextAt=cpuLastTileAt===null?gameplayTime()+cpuTileDelay():Math.max(gameplayTime(),cpuLastTileAt+cpuTileDelay());
      return;
    }
    const {unit,target,path,support,territorial,formation,formationQueued,screening,frontline,tiles,frontlineForcedMarch,territorialForcedMarch,assault,assaultForcedMarch,kind,resource='AP',action='attack'}=cpuPlan;
    const aggressiveIntent=cpuAggressiveDoctrine()&&action==='attack'?turnStats.cpuAggressiveCombatIntent:null;
    const releaseIntent=()=>{if(aggressiveIntent)delete turnStats.cpuAggressiveCombatIntent;};
    if(!table.contains(unit)){if(action==='charge'&&chainCharge&&cpuEndgameEnabled(activeFaction)){cpuPlan=null;endSummer();return;}releaseIntent();if(assaultForcedMarch)turnStats.cpuAssaultForcedMarchPlan=[];if(frontlineForcedMarch)delete turnStats.cpuCohesionForcedMarchPlan;cpuPlan=null;return;}
    if(path.length&&(cpuGarrisonLocked(unit)||(cpuAggressiveDoctrine()&&action!=='charge'&&!cpuAggressiveSiegeRoute(unit,{path}))||
       (cpuAggressiveDoctrine()&&action==='charge'&&!cpuAggressiveAoHCombatAllowed(unit,target,action,kind,path))||
       !canAnchorMoveToTile(unit,path[0].cell,action==='charge'?'charge':resource))){
      if(action==='charge'&&chainCharge&&cpuEndgameEnabled(activeFaction)){cpuPlan=null;endSummer();return;}
      if(aggressiveIntent){releaseIntent();(turnStats.cpuFrontlineBlocked??=new Set()).add(unit);}
      if(assaultForcedMarch)turnStats.cpuAssaultForcedMarchPlan=[];
      if(frontlineForcedMarch)delete turnStats.cpuCohesionForcedMarchPlan;
      if(frontline)(turnStats.cpuFrontlineBlocked??=new Set()).add(unit);
      cpuPlan=null;cpuClearVisual();persistBattle();return;
    }
    if(path.length){
      const segment=path[0];
      if(aggressiveIntent&&(!Number.isFinite(segment.ap)||remainingAP-segment.ap<aggressiveIntent.reservedAP)){
        releaseIntent();(turnStats.cpuFrontlineBlocked??=new Set()).add(unit);cpuPlan=null;persistBattle();return;
      }
      if(segment.through.length){
        segment.originalThrough??=segment.through.length;
        const next=segment.through.shift();
        cpuClearVisual();
        cpuFollow(next);
        if(cpuSpeed.value!=='instant'&&unit.animate){
          const a=unit.closest('td').getBoundingClientRect(),b=next.getBoundingClientRect();
          const scale=camera.fit*camera.zoom;
          const x=(b.left-a.left)/scale,y=(b.top-a.top)/scale;
          cpuVisual=unit.animate([{transform:'translate('+x+'px,'+y+'px)'}],{duration:1,fill:'forwards'});
        }
        cpuTileShown();return;
      }
      cpuClearVisual();
      select(unit);preferNormalMovement=segment.normal;
      const before=unit.closest('td');
      if(frontlineForcedMarch)turnStats.cpuFrontlineForcedMarch=true;
      if(territorialForcedMarch)turnStats.cpuTerritorialForcedMarch={unit,site:cpuPlan.site};
      drop(unit,segment.cell,resource);
      if(unit.closest('td')===before){
        if(action==='charge'&&chainCharge&&cpuEndgameEnabled(activeFaction)){cpuPlan=null;endSummer();return;}
        releaseIntent();
        if(assaultForcedMarch)turnStats.cpuAssaultForcedMarchPlan=[];
        cpuPlan=null;
        if(frontline){(turnStats.cpuFrontlineBlocked??=new Set()).add(unit);delete turnStats.cpuCohesionForcedMarchPlan;if(summerMode!=='forcedMarch')turnStats.cpuFrontlineForcedMarch=false;persistBattle();return;}
        if(territorialForcedMarch&&summerMode!=='forcedMarch')delete turnStats.cpuTerritorialForcedMarch;
        if(support){turnStats.cpuSupportQueue.shift();persistBattle();return;}
        if(action==='charge'&&chargeStart){cancelChargeAction.click();turnStats.cpuChargeDeclined=true;persistBattle();return;}
        if(formation||screening){turnStats.cpuFormationMoves=[];(turnStats.cpuTerritorialHeld??=new Set()).add(unit);persistBattle();return;}
        if(territorial){(turnStats.cpuTerritorialHeld??=new Set()).add(unit);persistBattle();return;}
        (turnStats.cpuTerritorialHeld??=new Set()).add(unit);persistBattle();return;
      }
      path.shift();cpuFollow(unit);cpuStrategicRecordMove(unit,resource,kind);
      if(assaultForcedMarch)turnStats.cpuAssaultForcedMarchPlan?.shift();
      if(assault){const c=cpuAssaultCounts(cpuAssaultTargets.get(activeFaction));if(c)appendTurnEvent('CPU · Garrison positioning: E = '+c.E+', F = '+c.F+'.');}
      if(frontlineForcedMarch&&turnStats.cpuCohesionForcedMarchPlan?.length&&!turnStats.cpuCohesionForcedMarchLogged){
        turnStats.cpuCohesionForcedMarchLogged=true;appendTurnEvent('CPU · Formation Forced March: planned G12 = 0 and G13 = 0.');
      }
      if(territorialForcedMarch&&!turnStats.cpuTerritorialForcedMarchLogged){turnStats.cpuTerritorialForcedMarchLogged=true;appendTurnEvent('CPU · Forced March to reachable vacant outpost.');}
      if(summerMode==='uncommitted')turnStats.cpuAdvanceOnly=false;
      if(summerMode==='uncommitted'&&!formation&&!screening&&!frontline&&(path.length||target)){
        cpuPlan=null;turnStats.cpuAdvanceOnly=false;persistBattle();cpuTileShown();return;
      }
      if(cpuGarrisonLocked(unit)&&path.length){path.length=0;cpuPlan=null;persistBattle();cpuTileShown();return;}
      if(!target&&(!(territorial||support)||!path.length)){
        if(territorial){if(kind!=='occupy'||unit.closest('td')!==cpuPlan.site)(turnStats.cpuTerritorialHeld??=new Set()).add(unit);}
        else if(support)turnStats.cpuSupportQueue.shift();
        else if(formation||screening){if(formationQueued)turnStats.cpuFormationMoves.shift();}
        else if(frontline){
          const counts=turnStats.cpuFrontlineTiles??=new Map();counts.set(unit,(counts.get(unit)??0)+tiles);
          if(frontlineForcedMarch)turnStats.cpuCohesionForcedMarchPlan?.shift();
          turnStats.cpuAdvanceOnly=false;
        }
        else {
          const counts=turnStats.cpuMoveCounts??=new Map();
          counts.set(unit,(counts.get(unit)??0)+1);
          if(kind==='easy-surround'){
            const previous=turnStats.cpuEasySurroundRotation;
            const same=previous?.unit===unit.dataset.number;
            turnStats.cpuEasySurroundRotation={
              unit:unit.dataset.number,
              quota:previous?2:1,
              steps:same?previous.steps+1:1
            };
          }
        }
        cpuPlan=null;persistBattle();
      }
      cpuTileShown();
      // Halfway to the next tile, highlight the next unit in the rotation.
      // The next actual movement still waits for the full interval.
      if(!target)cpuNextAt=cpuLastTileAt+cpuTileDelay()/2;
      return;
    }
    cpuPlan=null;
    if ((kind==='supply' || kind==='occupy') && target?.isConnected && !cpuGarrisonLocked(unit) &&
        (!cpuAggressiveDoctrine() || kind!=='supply' || cpuAggressiveAoHCombatAllowed(unit,target,'attack','supply')) &&
        canUseCombatAction('attack',unit) && attackTargets(unit,'attack').includes(target)) {
      turnStats.cpuStructureIntent=kind;
      select(unit);
      showStructureChoice(unit,target.closest('td'));
      releaseIntent();
      persistBattle();
      return;
    }
    if(((kind==='strategic-raid'&&cpuStrategicDoctrine(unit.dataset.faction))||(kind==='endgame-raid'&&cpuEndgameEnabled(unit.dataset.faction))||(kind==='aggressive-raid'&&cpuAggressiveDoctrine(unit.dataset.faction)))&&target?.isConnected&&target.classList.contains('base-marker')&&canUseCombatAction('attack',unit)&&attackTargets(unit,'attack').includes(target)){
      select(unit);attackAction.click();openBattle(target.closest('td'));releaseIntent();persistBattle();return;
    }
    if (target && (action!=='charge'||cpuCavalryMayOccupy(unit,target.closest('td'))) && (action==='charge'||cpuNormalAttackPermitted(unit)) && canUseCombatAction(action,unit) && cpuUnitTargets(unit,unit.closest('td'),action).includes(target)) {
      const estimate=(cpuExperimentalDoctrine()?cpuExperimentalEstimate:cpuCombatEstimate)(unit,target,unit.closest('td'),remainingAP,action);
      const storm = kind==='strategic-garrison-storm' && cpuStrategicDoctrine() &&
        cpuStrategicStormDice({...calculateCombatContext(unit,target,action),attacker:unit,defender:target,action},
          remainingAP,controls.get(activeFaction).supply,unit.closest('td'),battlefieldUnitAt);
      if((storm || (cpuExperimentalDoctrine()?cpuExperimentalCombatAllowed:cpuAttackAllowed)(action,estimate.chance,estimate.supportAP,target.closest('td').matches(townSiteSelector),cpuIsCavalry(unit),estimate.supportDice))&&
         (!cpuAggressiveDoctrine()||(cpuAggressiveAssaultChance(target,estimate.chance,action)&&
          cpuAggressiveAoHCombatAllowed(unit,target,action,kind,path)))&&
         (kind!=='aggressive-aoh'||estimate.chance>0.5)){
        presentBattle(unit,target,action);
        releaseIntent();
        (cpuExperimentalDoctrine()?cpuExperimentalPrepareCombatSupport:cpuPrepareCombatSupport)();
        updateAttackPool();persistBattle();return;
      }
    }
    releaseIntent();
    if(action==='charge'&&chainCharge&&cpuEndgameEnabled(activeFaction)){endSummer();return;}
    if(action==='charge'&&chargeStart){cancelChargeAction.click();turnStats.cpuChargeDeclined=true;persistBattle();return;}
    if(territorial)(turnStats.cpuTerritorialHeld??=new Set()).add(unit);
    else {(turnStats.cpuTerritorialHeld??=new Set()).add(unit);if(cpuAggressiveDoctrine()&&cpuGarrisonLocked(unit))(turnStats.cpuFrontlineBlocked??=new Set()).add(unit);turnStats.cpuAdvanceOnly=false;}
    persistBattle();
  }
