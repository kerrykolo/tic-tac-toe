// Presentation only: one live control group; GE Pause Management owns time.
  let spectatorManualPause=false;
  const spectatorControllerOptions=['easy','normal','hard','aggressive','formation','strategic'];

  function refreshSpectatorStatus() {
    if(!isCpuSpectatorMatch())return;
    const status=document.querySelector('#spectator-status');
    const playback=document.querySelector('#spectator-playback');
    const halted=cpuWatchdog.paused, completed=Boolean(winner), paused=isGamePaused();
    const text=completed?'Match complete':halted?'Execution halted':turnStats?.spectatorPreparation?'Awaiting simulation start':paused?'Simulation paused':'Simulation running';
    if(status.textContent!==text)status.textContent=text;
    playback.textContent=paused?'Resume':'Pause';
    playback.setAttribute('aria-pressed',String(paused));
    playback.disabled=halted||completed;
  }

  function toggleSpectatorPlayback() {
    if(!isCpuSpectatorMatch()||board.hidden||pauseMenuDialog.open||uiBusy||cpuWatchdog.paused||winner)return;
    if(isGamePaused())resumeGame();
    else {
      spectatorManualPause=true;
      if(!pauseGame())spectatorManualPause=false;
    }
    refreshSpectatorStatus();
  }

  function refreshSpectatorToolbar() {
    const spectator=isCpuSpectatorMatch();
    const group=document.querySelector('#spectator-controls');
    const home=document.querySelector('#spectator-command-home');
    const dock=document.querySelector('#spectator-dock');
    const speedField=document.querySelector('#cpu-speed-field');
    const speedHome=document.querySelector('#cpu-speed-home');
    const previousFocus=document.activeElement;
    board.toggleAttribute('data-spectator',spectator);
    if(group.hidden!==!spectator)group.hidden=!spectator;
    if(spectator){
      if(speedField.parentElement!==group)group.insertBefore(speedField,document.querySelector('#spectator-playback'));
      if(cpuSkipResult.parentElement!==group)group.append(cpuSkipResult);
      const popUp=gameplayDialogs.some(d=>d.open&&d.hasAttribute('data-cpu-presentation')&&getComputedStyle(d).display!=='none');
      // On phones keep the live controls in the permanent dock, unless a modal
      // presentation requires the existing external spectator toolbar.
      const phoneHud=board.hasAttribute('data-phone-hud');
      const docked=popUp||(!phoneHud&&(board.hasAttribute('data-left-collapsed')||board.hasAttribute('data-dock-minimised')||document.querySelector('#hud-command-body').hidden));
      const phoneHomeVisible=phoneHud&&!docked;
      board.toggleAttribute('data-phone-spectator-home',phoneHomeVisible);
      const destination=docked?dock:home;
      if(group.parentElement!==destination)destination.append(group);
      board.toggleAttribute('data-spectator-docked',docked);
      if(dock.hidden!==!docked)dock.hidden=!docked;
      refreshSpectatorStatus();
    }else{
      if(speedField.parentElement!==speedHome)speedHome.append(speedField,cpuSkipResult);
      if(group.parentElement!==home)home.append(group);
      board.removeAttribute('data-spectator-docked');board.removeAttribute('data-phone-spectator-home');dock.hidden=true;
    }
    if(previousFocus!==document.activeElement&&group.contains(previousFocus)&&previousFocus.getClientRects().length&&!board.hidden)
      previousFocus.focus({preventScroll:true});
  }

  function initialiseSpectatorToolbar() {
    const group=document.querySelector('#spectator-controls');
    document.querySelector('#spectator-playback').addEventListener('click',toggleSpectatorPlayback);
    // Observe presentation boundaries, not CPU ticks. No separate scheduler.
    const observer=new MutationObserver(refreshSpectatorToolbar);
    observer.observe(board,{attributes:true,attributeFilter:['data-left-collapsed','data-dock-minimised','data-top-collapsed','data-map-focus','data-portrait-hud','data-phone-hud','hidden']});
    observer.observe(document.querySelector('#hud-command-body'),{attributes:true,attributeFilter:['hidden']});
    observer.observe(document.body,{attributes:true,attributeFilter:['data-cpu-instant','data-match-suspended']});
    for(const dialog of gameplayDialogs)observer.observe(dialog,{attributes:true,attributeFilter:['open','data-cpu-presentation']});
    const measureDock=()=>{
      if(board.hasAttribute('data-spectator-docked')&&!board.hidden){
        const height=Math.ceil(document.querySelector('#spectator-dock').getBoundingClientRect().height);
        document.body.style.setProperty('--spectator-dock-height',height+'px');
        document.body.style.setProperty('--spectator-viewport-height',window.innerHeight+'px');
      }
    };
    const resize=new ResizeObserver(measureDock);
    resize.observe(document.querySelector('#spectator-dock'));
    window.addEventListener('resize',measureDock);
    refreshSpectatorToolbar();
  }

  // Preparation is a turn-state barrier, not a second pause or scheduler owner.
  function showSpectatorPreparation() {
    const dialog=document.querySelector('#spectator-preparation-dialog');
    if(!turnStats?.spectatorPreparation||!isCpuSpectatorMatch()||dialog.open)return;
    document.querySelector('#spectator-preparation-summary').textContent='CPU vs CPU · '+matchMap.players+' Factions';
    const speed=document.querySelector('#spectator-preparation-speed');speed.value='fast';
    const fields=document.querySelector('#spectator-preparation-factions');fields.replaceChildren();
    for(let i=1;i<=matchMap.players;i++){
      const label=document.createElement('label');label.textContent='Faction '+i;
      const select=document.createElement('select');select.dataset.faction=String(i);select.setAttribute('aria-label','Faction '+i+' difficulty');
      for(const difficulty of spectatorControllerOptions){const option=document.createElement('option');option.value=difficulty;option.textContent=cpuDifficultyLabel(difficulty);select.append(option);}
      select.value=cpuControllerOption(factionController(String(i)));label.append(select);fields.append(label);
    }
    dialog.showModal();
  }
  function confirmSpectatorPreparation(){
    const dialog=document.querySelector('#spectator-preparation-dialog');
    if(!dialog.open||!turnStats?.spectatorPreparation||!isCpuSpectatorMatch()||isGamePaused()||cpuWatchdog.paused||restoringMatch)return;
    const choices=Object.fromEntries([...dialog.querySelectorAll('select[data-faction]')].map(s=>[s.dataset.faction,s.value]));
    if(Object.keys(choices).length!==matchMap.players||Object.values(choices).some(v=>!spectatorControllerOptions.includes(v)))return;
    if(matchMap.controllers)matchMap={...matchMap,controllers:Object.fromEntries(Object.entries(matchMap.controllers).map(([id,c])=>[id,cpuControllerOption(c)===choices[id]?c:cpuControllerForOption(choices[id])]))};
    else matchMap={...matchMap,spectatorDifficulties:choices};
    setCpuPresentationSpeed(document.querySelector('#spectator-preparation-speed').value,false);
    delete turnStats.spectatorPreparation;
    dialog.close();updateFactionControls();refreshSpectatorToolbar();persistBattle();
    if (briefingActive) openBriefing();
  }
