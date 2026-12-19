// ======================================================
// MP.GameLobby
// ======================================================
// PURPOSE: Existing game functions grouped by responsibility.
// Shared classic-script state remains authoritative.
// ======================================================

  function openMultiplayerScreen(screen) {
    closeMenuSubmenu();
    if (screen === multiplayerHome) {
      hostLobby.hidden = onlineRoom.hidden = true;
      menu.hidden = false;
      main.classList.remove('show-multiplayer');
      openMenuSubmenu(multiplayerHome.closest('.menu-group'));
      return;
    }
    menu.hidden = true;
    for (const panel of [hostLobby, onlineRoom]) panel.hidden = panel !== screen;
    main.classList.add('show-multiplayer');
    screen.querySelector('h2').focus();
  }

  function openCustomBattleLobby(origin) {
    lobbyMode = 'hotseat';
    lobbyOrigin = origin;
    lobbyPlayerCount.value = '2';
    lobbyMap = null;
    lobbyDifficulties = [];
    updateLobbyRoster(['You · Host']);
    openMultiplayerScreen(hostLobby);
  }

  function appendLobbyController(role) {
    if (lobbyMode !== 'hotseat' || lobbyRoster.length >= Number(lobbyPlayerCount.value)) return;
    updateLobbyRoster([...lobbyRoster, role]);
  }

  function fillLobbyWithCpu() {
    if (lobbyMode !== 'hotseat') return;
    const capacity = Number(lobbyPlayerCount.value);
    if (![2, 3, 4].includes(capacity)) return;
    updateLobbyRoster(Array(capacity).fill('CPU'));
  }

  function updateLobbyRoster(roster) {
    lobbyRoster = roster;
    const count = roster.length;
    lobbyMapError = '';
    if (lobbyMap?.map.players !== count) {
      lobbyMap = null;
      if (count === 2) lobbyMap = { map: hotseatMap, title: 'Quick Play' };
      if (count >= 3) {
        try {
          const map = generateBattleMap('river-42', count);
          const title = `Battlefield · ${count} players`;
          lobbyMap = { map, title, name: title };
        } catch (error) {
          lobbyMapError = `${error.message} Use Edit Map to try another seed.`;
        }
      }
    }
    renderLobby();
  }

  function renderLobby() {
    const cpu = lobbyMode === 'cpu';
    document.querySelector('#host-title').textContent = cpu ? 'Play against CPU' : 'Custom Battle';
    document.querySelector('#host-back').textContent = cpu ? 'Main menu' : lobbyOrigin === 'new-game' ? 'New Game' : 'Multiplayer';
    document.querySelector('#hotseat-slot-field').hidden = cpu;
    document.querySelector('#cpu-faction-field').hidden = !cpu;
    document.querySelector('#cpu-difficulty-field').hidden = !cpu;
    document.querySelector('#cpu-preview-status').hidden = !cpu;
    document.querySelector('#hotseat-help').hidden = cpu;
    addHotseat.hidden = removeHotseat.hidden = editLobbyMap.hidden = addLobbyCpu.hidden = allLobbyCpu.hidden = cpu;
    lobbyPlayers.setAttribute('aria-label', cpu ? 'Faction controllers' : 'Player slots');
    if (cpu) {
      lobbyPlayers.replaceChildren(...['1','2'].map(faction => {
        const slot = document.createElement('li');
        slot.textContent = 'Faction ' + faction + ' · ' + (faction === '1' ? 'Romans' : 'Greeks') + ' · ' + (faction === cpuHumanFaction.value ? 'You' : 'CPU · ' + cpuDifficultyLabel(cpuDifficultySelect.value) + ' (prototype)');
        return slot;
      }));
      lobbyMapSummary.textContent = 'Quick Play · Fixed battlefield · Predeployed armies · Faction 1 plays first';
      startLobbyMatch.disabled = false;
      return;
    }
    const capacity = Number(lobbyPlayerCount.value);
    const occupied = lobbyRoster.length;
    for (const option of lobbyPlayerCount.options) option.disabled = Number(option.value) < occupied;
    lobbyPlayers.replaceChildren(...Array.from({ length: capacity }, (_, index) => {
      const slot = document.createElement('li');
      slot.textContent = `Player ${index + 1} · ${lobbyRoster[index] ?? 'Open'}`;
      if(index<occupied){
        const controller=document.createElement('select');
        controller.setAttribute('aria-label',`Player ${index+1} controller`);
        controller.add(new Option('Human','human'));controller.add(new Option('CPU','cpu'));
        controller.value=lobbyRoster[index]==='CPU'?'cpu':'human';
        controller.addEventListener('change',()=>{lobbyRoster[index]=controller.value==='cpu'?'CPU':index===0?'You · Host':'Hotseat';renderLobby();});
        slot.append(' ',controller);
        if(controller.value==='cpu'){
          const difficulty=document.createElement('select');
          difficulty.setAttribute('aria-label',`Player ${index+1} CPU difficulty`);
          for(const value of ['easy','normal','hard','aggressive','formation','strategic'])difficulty.add(new Option(cpuDifficultyLabel(value),value));
          difficulty.value=lobbyDifficulties[index]??'normal';
          difficulty.addEventListener('change',()=>{lobbyDifficulties[index]=difficulty.value;});
          slot.append(' ',difficulty);
        }
      }
      return slot;
    }));
    lobbyMapSummary.textContent = lobbyMap
      ? [lobbyMap.title, lobbyMap.map.seed && `Seed ${lobbyMap.map.seed}`].filter(Boolean).join(' · ')
      : lobbyMapError || 'Waiting for another player to select a map.';
    addHotseat.disabled = addLobbyCpu.disabled = occupied >= capacity;
    allLobbyCpu.disabled = occupied === capacity && lobbyRoster.every(role => role === 'CPU');
    removeHotseat.disabled = occupied < 2;
    editLobbyMap.disabled = occupied < 2;
    startLobbyMatch.disabled = !lobbyMap || occupied !== capacity;
  }

  async function openOnline(role, code = '', mode = 'lobby') {
    const source = code ? menu : multiplayerHome;
    const revision = menuRevision;
    const sourceAvailable = () => !menu.hidden && !source.hidden && (code || revision === menuRevision);
    try {
      onlineController ??= import(new URL(globalThis.resolveAssetPath?.('MP_Multiplayer/MP_LobbyInterface.mjs') ?? 'MP_Multiplayer/MP_LobbyInterface.mjs', document.baseURI).href).then(({ createLobbyUI }) =>
        createLobbyUI(onlineRoom, message => {
          if (onlineMatch && !board.hidden) {
            pauseOnlineBattle(message);
            return;
          }
          if (onlineMatch) leaveOnlineBattle();
          multiplayerStatus.textContent = message;
          openMultiplayerScreen(multiplayerHome);
        }, receiveOnlineQuick));
      const controller = await onlineController;
      if (!sourceAvailable()) return;
      controller.show(role, code, mode);
      openMultiplayerScreen(onlineRoom);
    } catch {
      onlineController = null;
      if (!sourceAvailable()) return;
      multiplayerStatus.textContent = 'Could not load online multiplayer. Local Hotseat is available.';
      openMultiplayerScreen(multiplayerHome);
    }
  }
