// Session presentation only. GE Pause Management owns gameplay time.
  let pauseMenuFocus=null,pauseMenuOnlineMatch=null;

  function refreshPauseMenu() {
    const online=Boolean(onlineMatch);
    const speedField=document.querySelector('#pause-menu-cpu-speed-field');
    speedField.hidden=online||!hasCpuControllers();
    document.querySelector('#pause-menu-cpu-speed').value=cpuSpeed.value;
    document.querySelector('#pause-menu-title').textContent=online?'Game Menu':'Game Paused';
    document.querySelector('#pause-menu-resume').textContent=spectatorManualPause?'Back to Simulation':'Resume Game';
    document.querySelector('.pause-menu-hint').textContent=spectatorManualPause?'Return to the paused simulation. Use Resume in Command to continue.':'Press Esc or select Resume Game to return.';
    document.querySelector('#pause-menu-status').textContent=online?'Online match continues':winner?'Match complete':deploying?'Army selection and deployment':`Turn ${turn} · ${season?season[0].toUpperCase()+season.slice(1):'Battlefield'}`;
    document.querySelector('#pause-menu-save').disabled=online||!saveReady||!saveDB;
    document.querySelector('#pause-menu-load').disabled=online||!saveReady||!saveDB;
    document.querySelector('#pause-menu-restart').hidden=online;
    document.querySelector('#pause-menu-leave').textContent=online?'Return to Multiplayer':'Return to Main Menu';
  }

  function openPauseMenu(allowBusy=false) {
    if(pauseMenuDialog.open||!matchMap||board.hidden||restoringMatch||!saveReady||
       (!allowBusy&&uiBusy)||replaceMatchDialog.open||saveUI.open||displaySettingsDialog.open)return false;
    pauseMenuFocus=document.activeElement;
    pauseMenuOnlineMatch=onlineMatch;
    if(!onlineMatch&&!isGamePaused()&&!pauseGame())return false;
    refreshPauseMenu();
    pauseMenuDialog.showModal();
    document.querySelector('#pause-menu-resume').focus({preventScroll:true});
    return true;
  }

  function dismissPauseMenu() {
    if(pauseMenuDialog.open)pauseMenuDialog.close();
    pauseMenuFocus=null;pauseMenuOnlineMatch=null;
  }

  function closePauseMenu() {
    if(!pauseMenuDialog.open||uiBusy||saveUI.open||displaySettingsDialog.open)return false;
    const previous=pauseMenuFocus;
    dismissPauseMenu();
    if(onlineMatch)syncOnlineView();
    else if(!spectatorManualPause)resumeGame();
    const current=[...gameplayDialogs].reverse().find(d=>d.open&&getComputedStyle(d).display!=='none'&&d.matches(':modal'));
    if(previous?.isConnected&&previous.getClientRects().length&&(!current||current.contains(previous)))
      previous.focus({preventScroll:true});
    else (current?.querySelector('button:not(:disabled):not([hidden])')??document.querySelector('#board-title')).focus({preventScroll:true});
    return true;
  }

  function togglePauseMenu() {
    return pauseMenuDialog.open?closePauseMenu():openPauseMenu();
  }

  function resetPauseMenuForMatch() {
    // Guest snapshot restoration is not a new online session.
    if(pauseMenuDialog.open&&(!onlineMatch||pauseMenuOnlineMatch!==onlineMatch))dismissPauseMenu();
    for(const dialog of gameplayDialogs){
      dialog.removeAttribute('data-pause-suspended-dialog');
      dialog.removeAttribute('data-pause-was-modal');
    }
  }

  // Native modal dialogs cannot remain modal over the main menu. Reuse the
  // existing suppressed-close mechanism, preserving logical open and returnValue.
  function suspendGameplayDialogsForMenu() {
    for(const dialog of gameplayDialogs){
      if(!dialog.open||dialog===replaceMatchDialog)continue;
      const modal=dialog.matches(':modal');
      dialog.toggleAttribute('data-pause-was-modal',modal);
      if(modal){closeForRestore(dialog);dialog.show();}
      dialog.setAttribute('data-pause-suspended-dialog','');
    }
  }

  function restoreSuspendedGameplayDialogs() {
    for(const dialog of gameplayDialogs){
      if(!dialog.hasAttribute('data-pause-suspended-dialog'))continue;
      const modal=dialog.hasAttribute('data-pause-was-modal');
      dialog.removeAttribute('data-pause-suspended-dialog');
      dialog.removeAttribute('data-pause-was-modal');
      if(dialog.open&&modal){closeForRestore(dialog);dialog.showModal();}
    }
  }

  function handlePauseMenuShortcut(event) {
    if(event.key!=='Escape'||board.hidden||!matchMap||!saveReady||restoringMatch)return;
    // Independent confirmations and settings retain their own Escape behaviour.
    if(!pauseMenuDialog.open&&(saveUI.open||displaySettingsDialog.open||replaceMatchDialog.open))return;
    event.preventDefault();event.stopImmediatePropagation();
    if(event.repeat)return;
    if(pauseMenuDialog.open&&saveUI.open){cancelSaveDialog(event);return;}
    if(pauseMenuDialog.open&&displaySettingsDialog.open){displaySettingsDialog.close();return;}
    if(uiBusy)return;
    togglePauseMenu();
  }

  function handlePauseMenuCancel(event) {
    if(event.target===pauseMenuDialog){
      event.preventDefault();event.stopImmediatePropagation();closePauseMenu();return;
    }
    // Android/browser close requests on active gameplay dialogs are menu
    // requests rather than implicit acceptance/cancellation of a game action.
    if(!board.hidden&&matchMap&&saveReady&&!restoringMatch&&
       gameplayDialogs.includes(event.target)&&event.target!==replaceMatchDialog){
      event.preventDefault();event.stopImmediatePropagation();
      if(!uiBusy&&!pauseMenuDialog.open)openPauseMenu();
    }
  }

  function initialisePauseMenu() {
    window.addEventListener('keydown',handlePauseMenuShortcut,true);
    window.addEventListener('cancel',handlePauseMenuCancel,true);
    document.querySelector('#open-pause-menu').addEventListener('click',togglePauseMenu);
    document.querySelector('#open-pause-menu-testing').addEventListener('click',togglePauseMenu);
    for(const dialog of gameplayDialogs){
      if(dialog===replaceMatchDialog)continue;
      const button=document.createElement('button');
      button.type='button';button.className='gameplay-menu-button';button.textContent='Menu';
      button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-controls','pause-menu-dialog');
      button.addEventListener('click',openPauseMenu.bind(null,false));
      dialog.prepend(button);
    }
    document.querySelector('#pause-menu-cpu-speed').addEventListener('change',event=>{
      if(pauseMenuDialog.open&&!onlineMatch&&hasCpuControllers())setCpuPresentationSpeed(event.target.value);
    });
    document.querySelector('#pause-menu-resume').addEventListener('click',closePauseMenu);
    document.querySelector('#pause-menu-save').addEventListener('click',()=>{if(!onlineMatch)void runSaveUI(showManualSave);});
    document.querySelector('#pause-menu-load').addEventListener('click',()=>{if(!onlineMatch)void runSaveUI(showSaveLibrary);});
    document.querySelector('#pause-menu-settings').addEventListener('click',()=>displaySettingsDialog.showModal());
    displaySettingsDialog.addEventListener('close',()=>{
      if(pauseMenuDialog.open){document.querySelector('#pause-menu-settings').focus({preventScroll:true});flushNotices();}
    });
    document.querySelector('#pause-menu-restart').addEventListener('click',()=>{
      if(onlineMatch||!matchMap)return;
      void runSaveUI(async()=>{
        if(await askGame('Restart battle?','Restart the current battlefield from the beginning. Your automatic save will be replaced; manual saves will remain available.','Restart Battle')&&!onlineMatch&&matchMap){
          dismissPauseMenu();
          resetBattlefield();
        }
      });
    });
    document.querySelector('#pause-menu-leave').addEventListener('click',()=>{
      if(onlineMatch){
        void runSaveUI(async()=>{
          if(await askGame('Leave online match?','The shared match will disconnect.','Leave Match')){
            dismissPauseMenu();returnToMainMenu();
          }
        });
      }else{dismissPauseMenu();returnToMainMenu();}
    });
  }
