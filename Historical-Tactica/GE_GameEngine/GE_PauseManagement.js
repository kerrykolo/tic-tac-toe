// Local match execution only. The saved game and online authority are unchanged.
  const gamePauseState = {pausedAt:null, elapsedPaused:0, menuSuspended:false, generation:0, deferredActions:[]};

  function isGamePaused() {
    return !onlineMatch && gamePauseState.pausedAt!==null;
  }

  function gameplayTime() {
    const now=performance.now();
    if(onlineMatch)return now;
    return (gamePauseState.pausedAt??now)-gamePauseState.elapsedPaused;
  }

  function pauseGame() {
    if(onlineMatch||!matchMap||board.hidden||restoringMatch||isGamePaused())return false;
    gamePauseState.pausedAt=performance.now();
    suspendBattleTimer();
    if(battleDialog.open&&battle?.phase==='complete'&&isCpuTurn()&&Number.isFinite(cpuResultDeadline)&&cpuResultDeadline>0)
      renderCpuCombatCountdown(gameplayTime());
    refreshSpectatorStatus();
    return true;
  }

  function resumeGame() {
    if(!isGamePaused()||board.hidden||restoringMatch)return false;
    gamePauseState.elapsedPaused+=Math.max(0,performance.now()-gamePauseState.pausedAt);
    gamePauseState.pausedAt=null;
    spectatorManualPause=false;
    gamePauseState.menuSuspended=false;
    document.body.removeAttribute('data-match-suspended');
    const generation=gamePauseState.generation;
    const actions=gamePauseState.deferredActions.splice(0);
    for(const action of actions){
      if(generation!==gamePauseState.generation)break;
      action();
    }
    if(generation===gamePauseState.generation)armBattleTimer();
    refreshSpectatorStatus();
    return true;
  }

  function toggleGamePause() {
    return isGamePaused()?resumeGame():pauseGame();
  }

  // Dialog close events run in a later task. They must not advance a paused
  // match, or apply to a replaced match/turn when it is resumed.
  function runAfterGameResume(action) {
    if(!isGamePaused()){action();return;}
    const generation=gamePauseState.generation, originTurn=turnStats, originMap=matchMap;
    gamePauseState.deferredActions.push(()=>{
      if(gamePauseState.generation===generation&&turnStats===originTurn&&matchMap===originMap)action();
    });
  }

  function suspendMatchForMenu() {
    if(onlineMatch||!matchMap)return;
    if(!isGamePaused())pauseGame();
    if(!isGamePaused())return;
    gamePauseState.menuSuspended=true;
    document.body.setAttribute('data-match-suspended','');
  }

  // Replacement, reset, restore and safe-menu paths invalidate execution
  // references before a new board/turn is installed. Not a gameplay mutation.
  function resetPauseState() {
    resetPauseMenuForMatch();
    spectatorManualPause=false;
    clearCombatRollTimer();
    gamePauseState.generation++;
    gamePauseState.pausedAt=null;
    gamePauseState.elapsedPaused=0;
    gamePauseState.menuSuspended=false;
    gamePauseState.deferredActions.length=0;
    document.body.removeAttribute('data-match-suspended');
    cpuClearVisual();
    cpuTurnState=null;cpuPlan=null;cpuPhase=null;cpuNextAt=0;
    cpuLastTileAt=null;cpuAwaitingSummerEnd=false;cpuResultDeadline=0;
  }

  // Core input barrier; the menu shortcut is handled first.
  // Keep existing save, navigation and speed controls available.
  function guardPausedGameplayInput(event) {
    if(!isGamePaused()||!(event.target instanceof Element))return;
    const target=event.target,dialog=target.closest('dialog');
    if(target.closest('.gameplay-menu-button,#open-pause-menu,#open-pause-menu-testing,#spectator-controls'))return;
    if(isCpuSpectatorMatch()&&target.closest('.camera-controls,.map-view-tools,#hud-settings,#hud-layout-toggle,#hud-top-toggle,#hud-dock-toggle,[data-hud-resize],[data-hud-collapse],#command-info-toggle'))return;
    const gameplayDialog=dialog&&dialog!==replaceMatchDialog&&gameplayDialogs.includes(dialog);
    const battlefieldInput=target.closest('.board-screen')&&!target.closest('.battlefield-actions');
    if(!gameplayDialog&&!battlefieldInput)return;
    if(event.type==='keydown'&&!['Enter',' ','Escape'].includes(event.key))return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }
