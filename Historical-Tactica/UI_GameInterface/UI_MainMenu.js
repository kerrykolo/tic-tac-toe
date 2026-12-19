// ======================================================
// UI.MainMenu
// ======================================================
// PURPOSE: Existing game functions grouped by responsibility.
// Shared classic-script state remains authoritative.
// ======================================================

  function closeMenuSubmenu(restoreFocus = false) {
    const previous = activeMenuGroup;
    if (previous) menuRevision++;
    activeMenuGroup = null;
    for (const group of menuGroups) {
      group.classList.remove('is-open');
      group.firstElementChild.setAttribute('aria-expanded', 'false');
      group.querySelector('.menu-submenu').hidden = true;
    }
    for (const child of menu.children) child.inert = false;
    menuShade.hidden = true;
    if (restoreFocus && previous && !menu.hidden) previous.firstElementChild.focus();
  }

  function openMenuSubmenu(group) {
    closeMenuSubmenu();
    activeMenuGroup = group;
    menuRevision++;
    group.classList.add('is-open');
    group.firstElementChild.setAttribute('aria-expanded', 'true');
    group.querySelector('.menu-submenu').hidden = false;
    menuShade.hidden = false;
    for (const child of menu.children) child.inert = child !== group && child !== menuShade;
    group.querySelector('.menu-submenu button').focus();
  }

  function requestMatchStart(message, start) {
    if (!matchMap && !hasStoredBattle()) {
      start();
      return;
    }
    if (replaceMatchDialog.open) return;
    pendingMatchStart = start;
    replaceMatchDialog.returnValue = 'cancel';
    document.querySelector('#replace-match-message').textContent = message;
    replaceMatchDialog.showModal();
  }

  // Internal test entry point; not exposed in the player-facing menu.
  function startTestingMatch() {
    // Preserve the established combatant test fixture; Merchant scenarios deploy explicitly.
    const testingRoster = availableUnitCards().filter(card => card.category !== 'non-combatant');
    const width = 16;
    const height = Math.max(8, testingRoster.length + 2);
    const tiles = Array(width * height).fill('.');
    tiles[width + 7] = 'H';
    tiles[width + 8] = 'F';
    const owners = tiles.map((_, index) => index % width < width / 2 ? 0 : 1);
    startPresetMatch({ width, height, players: 2, tiles, owners, bases: [], testingRoster }, 'Testing');
  }

  function startPresetMatch(map, title) {
    requestMatchStart(`Replace the current match with a new ${title} match?`, () => {
      loadBattleMap(map, title);
      showBattlefield(false);
      resetBattlefield();
    });
  }

  function showBattlefield(resume = true) {
    menu.hidden = true;
    board.hidden = false;
    main.classList.add('show-board');
    if(resume&&gamePauseState.menuSuspended){
      restoreSuspendedGameplayDialogs();
      if(spectatorManualPause){
        gamePauseState.menuSuspended=false;
        document.body.removeAttribute('data-match-suspended');
      }else resumeGame();
      refreshSpectatorStatus();
      const dialog=gameplayDialogs.find(d=>d.open&&getComputedStyle(d).display!=='none');
      (dialog?.querySelector('button:not(:disabled):not([hidden])')??document.querySelector('#board-title')).focus({preventScroll:true});
      return;
    }
    if (resume && pendingAdvance) showAdvance();
    else if (resume && isSummerOpen() && summerMode === 'charge' && chargeUnit) showChargeActions();
    else if (resume && season && !isSummerOpen() && !winner) renderSeasonDialog();
    else document.querySelector('#board-title').focus({ preventScroll: Boolean(onlineMatch) });
  }

  function resetBattlefield() {
    battlefieldHud.resetPanelDefaults();
    closeForRestore(document.querySelector('#spectator-preparation-dialog'));
    battleTelemetry = null;
    resetPauseState();
    if (!onlineMatch) suspendedLocalMatch = null;
    autoBattleEnabled = isTestingMatch() ? testingAutoBattle : true;
    renderAutoBattleSetting();
    applyMapView();
    beginSaveIdentity();
    turnLog.replaceChildren();
    turnLogEmpty.hidden = false;
    currentTurnEntries = null;
    modifiers = savedModifiers;
    if (baseAttackDialog.open) baseAttackDialog.close();
    pendingBaseAttack = null;
    closeForRestore(villageSupplyDialog);
    closeForRestore(finishModeDialog);
    pendingVillageSupply = null;
    resetBattle();
    closeForRestore(badHarvestDialog);
    if (seasonDialog.open) seasonDialog.close();
    skipAdvance.hidden = true;
    pendingAdvance = null;
    season = null;
    summerStarted = false;
    summerMode = 'uncommitted';
    chargeUnit = null;
    chargeStart = null;
    chainCharge = false;
    awaitingChainChoice = false;
    forcedMarchPoints = 0;
    forcedMarchPlan = null;
    turnStats = null;
    renderRaidMarkers();
    cpuPersistentFormations = [];
    cpuAssaultTargets = new Map();
    cpuFrontlineMemory = new Map();cpuSeenGarrisons = new Set();cpuPendingGarrisons = new Map();
    matchCpuGpr={...savedCpuGpr};cpuGpr={...matchCpuGpr};
    select(null);
    table.querySelectorAll('.unit').forEach(marker => marker.remove());
    table.querySelectorAll('.village-supply').forEach(removeVillageSupply);
    for (const base of table.querySelectorAll('.outpost-marker')) {
      base.closest('td').setAttribute('aria-label', base.dataset.terrainLabel);
      base.remove();
    }
    if (matchMap) {
      for (const base of table.querySelectorAll('.base-marker')) {
        base.closest('td').setAttribute('aria-label', base.dataset.terrainLabel);
        base.remove();
      }
      renderBases(table, matchMap, matchMap.players);
      if (matchPreset === 'quick' || matchPreset === 'hotseat' || matchMap.customPreset==='hotseat') {
        markStructure(table.rows[3].cells[8], '2', 'Outpost');
      }
    }
    winner = null;
    lastStandStates = {};
    factionsThatEndedTurn.clear();
    factionsRecoveringFromBadHarvest.clear();
    if (armyDialog.open) armyDialog.close();
    armyBody.replaceChildren();
    armies.clear();
    armyPhase = null;
    reviewArmies.hidden = true;
    for (const { tokenRow } of controls.values()) tokenRow.replaceChildren();
    readyFactions.clear();
    deploying = matchPreset !== 'quick' && !matchMap?.testingRoster;
    turn = nextUnitNumber = 1;
    eliminatedUnits = new Set();
    activeFaction = '1';
    turnStart = null;
    remainingAP = 0;
    for (const [id, panel] of controls) {
      panel.supply = Math.min(2, modifiers.supplyCap);
      panel.victoryPoints = Number(id);
      panel.supplyCounter.textContent = panel.supply;
    }
    const help = document.querySelector('#unit-help');
    if (deploying) {
      renderVictoryTracker();
      armyPhase = 'preview';
      help.textContent = 'Review the map and marked deployment zones before choosing armies.';
      showDeploymentZones(true);
      updateFactionControls();
      reviewArmies.hidden = false;
      reviewArmies.focus();
    } else {
      showDeploymentZones(false);
      if (matchMap.testingRoster) deployTestingRoster(matchMap.testingRoster);
      else {
        deployQuickPlay();
        if (typeof vrInitialiseFactionOrientations === 'function' && matchPreset === 'quick' && !onlineMatch && !matchMap.cpuFaction) vrInitialiseFactionOrientations('quick');
      }
      help.textContent = 'Prepare in Spring, then select a unit to act in Summer.';
      renderVictoryTracker();
      updateFactionControls();
      beginFactionTurn();
    }
    if (typeof vrRefreshTerrain === 'function') vrRefreshTerrain();
    rememberScreen('battle');
    persistBattle();
    if (matchPreset === 'quick' && !matchMap.testingRoster) prepareBriefing();
  }

  function cpuDifficultyLabel(value) { return value === 'strategic' ? 'Strategic' : value === 'formation' ? 'Formation (Experimental)' : value === 'easy' ? 'Easy' : value === 'hard' ? 'Hard' : value === 'aggressive' ? 'Aggressive' : 'Normal'; }

  function returnToLobby() {
    const previous = standaloneEditor;
    standaloneEditor = null;
    for (const [key, value] of Object.entries(previous.fields)) mapForm.elements[key].value = value;
    updateMapControls();
    mapForm.elements.players.disabled = false;
    mapForm.elements.seed.setCustomValidity('');
    resetMakerTools();
    makerHistory.push(...previous.makerHistory);
    plannedMap = previous.map;
    visibleQuadrants = previous.visibleQuadrants;
    if (plannedMap) showMapPlan();
    else mapPreview.replaceChildren();
    mapProgress.textContent = previous.progress;
    mapChecks.textContent = previous.checks;
    addQuadrant.disabled = !previous.canAdd;
    playGenerated.disabled = !previous.canPlay;
    mapEditorBack.textContent = 'Main menu';
    playGenerated.textContent = 'Start new match';
    renderLobby();
    openMultiplayerScreen(hostLobby);
    editLobbyMap.focus();
  }

  function returnToMainMenu() {
    if (onlineMatch) {
      leaveOnlineBattle();
      void onlineController?.then(controller => controller.stop());
      openMultiplayerScreen(multiplayerHome);
      return;
    }
    suspendMatchForMenu();
    suspendGameplayDialogsForMenu();
    board.hidden = true;
    menu.hidden = false;
    main.classList.remove('show-board');
    rememberScreen('menu');
    persistBattle();
    document.querySelector('#open-game-mode').focus();
  }

  // Transient UI only. A saved opening position always resumes in Spring.
  let briefingActive = false;
  const briefing = document.querySelector('#battle-briefing');
  const inspection = document.querySelector('#briefing-inspection');
  const startBriefingBattle = document.querySelector('#briefing-start');

  function prepareBriefing() {
    briefingActive = true;
    startBriefingBattle.disabled = false;
    startBriefingBattle.textContent = 'Start Battle';
    briefing.querySelector('.briefing-copy').scrollTop = 0;
    inspection.querySelector('output').textContent = '';
    if (turnStats.spectatorPreparation) {
      document.querySelector('#spectator-begin').textContent = 'Continue to Briefing';
    } else openBriefing();
  }

  function openBriefing() {
    document.querySelector('#spectator-begin').textContent = 'Begin Simulation';
    closeForRestore(seasonDialog);
    inspection.hidden = true;
    board.setAttribute('data-briefing', '');
    measureCamera();
    briefing.showModal();
  }

  function finishBriefing(start = true) {
    briefingActive = false;
    board.removeAttribute('data-briefing');
    measureCamera();
    inspection.hidden = true;
    briefing.close();
    if (start) {
      renderSeasonDialog();
      if (onlineMatch) syncOnlineView();
    }
  }

  briefing.addEventListener('cancel', event => event.preventDefault());
  document.querySelector('#briefing-view').onclick = () => {
    briefing.close();
    inspection.hidden = false;
    battlefieldViewport.focus({preventScroll:true});
  };
  inspection.querySelector('button').onclick = openBriefing;
  startBriefingBattle.onclick = () => {
    if (!onlineMatch) return finishBriefing();
    try {
      if (onlineMatch.session.sendQuick('QUICK_READY', null) === false) throw Error('Disconnected');
    } catch {
      onlineMatch.session.fail('Battle readiness could not be sent.', true);
      return;
    }
    onlineMatch.localReady = true;
    if (onlineMatch.peerReady) return finishBriefing();
    startBriefingBattle.disabled = true;
    startBriefingBattle.textContent = 'Waiting for opponent…';
  };

  function guardBriefing(event) {
    if (!briefingActive || turnStats?.spectatorPreparation) return;
    const target = event.target;
    if (briefing.contains(target) || inspection.contains(target)) return;
    if (target.closest('#camera-in,#camera-out,#camera-fit,#camera-fit-width,#camera-fit-height')) return;
    if (event.type === 'keydown' && (event.key === 'Tab' ||
        (battlefieldViewport.contains(target) && !['Enter',' ','Escape'].includes(event.key)))) return;
    if (event.type === 'click' && !suppressCameraClick) {
      const cell = target.closest('td');
      if (cell && table.contains(cell)) {
        const unit = cell.querySelector('.unit');
        inspection.querySelector('output').textContent = [
          cell.getAttribute('aria-label'), unit && describeBattleUnit(unit)
        ].filter(Boolean).join(' · ');
      }
    }
    if (event.type === 'click') suppressCameraClick = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  }
  for (const type of ['click','submit','keydown']) window.addEventListener(type,guardBriefing,true);

  function describeBattleUnit(marker) {
      const stats = unitCards.get(marker)?.stats;
      if (stats) {
        const { unitName, attack, armor, movementBonus, range } = stats;
        return `${unitName} · Faction ${marker.dataset.faction} · Attack ${attack} · Armour ${armor} · Movement bonus ${movementBonus ?? 0} · Range ${1 + Number(range || 0)}`;
      }
      return '';
  }
