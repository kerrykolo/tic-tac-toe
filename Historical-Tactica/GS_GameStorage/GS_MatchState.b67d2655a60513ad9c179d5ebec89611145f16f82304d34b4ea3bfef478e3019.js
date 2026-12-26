// ======================================================
// GS.MatchState
// ======================================================
// PURPOSE: Existing game functions grouped by responsibility.
// Shared classic-script state remains authoritative.
// ======================================================

  function beginSaveIdentity() {
    saveIdentity = TacticaSaves.uid(); saveRevision = 0; saveCreatedAt = new Date().toISOString(); lastSavedState = null;
  }

  function rememberScreen(screen) {
    if (onlineMatch) return;
    try { localStorage.setItem(screenKey,JSON.stringify({screen,matchId:screen==='battle'?saveIdentity:null})); } catch { /* Storage may be unavailable. */ }
  }

  function lastScreen() {
    try { return JSON.parse(localStorage.getItem(screenKey)||'null'); } catch { return null; }
  }

  function closeForRestore(dialog) {
    if(!dialog.open)return;
    suppressedClose.set(dialog,(suppressedClose.get(dialog)||0)+1);
    dialog.close();
  }

  function hasStoredBattle() { return Boolean(autoEntry || backupEntry); }

  function serialiseMatchState() {
    return JSON.stringify(captureMatch());
  }

  function createValidatedSnapshot(serialisedState) {
    const data=JSON.parse(serialisedState);
    return TacticaSaves.validate({game:'Historical Tactica',format:2,build:buildNumber,matchId:saveIdentity,
      revision:++saveRevision,createdAt:saveCreatedAt,savedAt:new Date().toISOString(),data});
  }

  function makeSnapshot() {
    if(!saveIdentity)beginSaveIdentity();
    return createValidatedSnapshot(serialiseMatchState());
  }

  function putJournal(entry,base,options) {
    try{sessionStorage.setItem(journalKey,JSON.stringify({entry,base,options}));}catch{ /* IndexedDB remains primary. */ }
  }

  function clearJournal(token) {
    try{const j=JSON.parse(sessionStorage.getItem(journalKey)||'null');if(j?.entry?.token===token)sessionStorage.removeItem(journalKey);}catch{}
  }

  function persistBattle(options={}) {
    if(restoringMatch||!matchMap)return Promise.resolve(false);
    if (onlineMatch) {
      if (onlineMatch.session.role === 'host') publishOnlineState();
      return Promise.resolve(false);
    }
    if(!saveDB||storageConflict){if(saveReady)warnSave(Error(storageConflict?'Another tab changed this save. Reload before saving again.':'Browser save storage is unavailable.'));return Promise.resolve(false);}
    try {
      if(!saveIdentity)beginSaveIdentity();
      const fingerprint=serialiseMatchState();
      // A matching fingerprint is the exact JSON of the previously accepted state.
      // Changed and forced saves still construct independent validated snapshots.
      if(!options.force&&fingerprint===lastSavedState)return writeQueue;
      const snapshot=createValidatedSnapshot(fingerprint);
      lastSavedState=fingerprint;
      const entry={id:'auto',kind:'auto',token:TacticaSaves.uid(),writer:writerId,seq:++writerSequence,save:snapshot};
      putJournal(entry,autoEntry?.token??null,options);
      if(!board.hidden)rememberScreen('battle');
      const task=writeQueue.then(async()=>{
        if(storageConflict)throw Error('Another tab changed this save. Reload before saving again.');
        const previous=autoEntry;
        await TacticaSaves.writeAuto(saveDB,entry,previous?.token??null,options);
        if(previous&&!options.skipBackup){try{TacticaSaves.validate(previous.save);backupEntry=previous;}catch{}}
        autoEntry=entry;clearJournal(entry.token);saveWarningShown=false;updateSaveMenu();return true;
      }).catch(error=>{if(lastSavedState===fingerprint)lastSavedState=null;warnSave(error);return false;});
      writeQueue=task;return task;
    }catch(error){lastSavedState=null;warnSave(error);return Promise.resolve(false);}
  }

  // Identity-preserving graph encoding: Maps, Sets, shared card objects and
  // live/detached unit references are reconstructed without storing HTML or code.
  function captureMatch() {
    const records = [], markerRecords = [], objects = new Map(), markers = new Map();
    const attrList = node => [...node.attributes].filter(a => /^(class|title|role|type|tabindex|disabled|data-[\w-]+|aria-[\w-]+)$/.test(a.name)).map(a => [a.name, a.value]);
    function encode(value) {
      if (value === undefined) return { u: 1 };
      if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) return value;
      if (value instanceof Element) {
        if (value.matches('td') && table.contains(value)) return { cell: [value.parentElement.sectionRowIndex, value.cellIndex] };
        if (!value.matches('.unit, .base-marker, .village-supply')) throw Error('Unsupported battlefield reference');
        if (markers.has(value)) return { marker: markers.get(value) };
        const i = markerRecords.length;
        markers.set(value, i);
        markerRecords.push(null);
        const cell = value.closest('td');
        const roster = [...controls].find(([, panel]) => panel.tokenRow.contains(value));
        const kind = value.matches('.unit-source') ? 'source' : value.matches('.unit') ? 'unit' : 'token';
        markerRecords[i] = {
          kind, attrs: attrList(value), text: kind === 'unit' ? value.querySelector('.unit-name').textContent : value.textContent,
          card: encode(unitCards.get(value)),
          cell: cell && table.contains(cell) ? [cell.parentElement.sectionRowIndex, cell.cellIndex] : null,
          roster: roster ? roster[0] : null,
        };
        return { marker: i };
      }
      if (typeof value !== 'object') throw Error('Unsupported game-state value');
      if (objects.has(value)) return { ref: objects.get(value) };
      const i = records.length;
      objects.set(value, i); records.push(null);
      records[i] = value instanceof Map ? { kind: 'map', data: [...value].map(([k,v]) => [encode(k), encode(v)]) }
        : value instanceof Set ? { kind: 'set', data: [...value].map(encode) }
        : Array.isArray(value) ? { kind: 'array', data: value.map(encode) }
        : { kind: 'object', data: Object.entries(value).map(([k,v]) => [k,encode(v)]) };
      return { ref: i };
    }
    const cells = [...table.querySelectorAll('td')].map(cell => ({
      at: [cell.parentElement.sectionRowIndex, cell.cellIndex],
      label: cell.getAttribute('aria-label'),
      markers: [...cell.children].filter(node => node.matches('.unit, .base-marker, .village-supply')).map(encode),
    }));
    const factions = [...controls].map(([id,panel]) => ({
      id, supply: panel.supply, victoryPoints: panel.victoryPoints,
      roster: [...panel.tokenRow.children].filter(node => node.matches('.unit')).map(encode),
    }));
    const log = [...turnLog.children].map(group => ({
      title: group.querySelector('h3').textContent,
      entries: [...group.querySelectorAll('li')].map(li => li.textContent),
      current: group.querySelector('ul') === currentTurnEntries,
    }));
    const state = encode({
      modifiers, nextUnitNumber, eliminatedUnits, selected, moving, preferNormalMovement, targeting,
      chargeUnit, chargeStart, chainCharge, awaitingChainChoice, pendingBaseAttack, pendingVillageSupply,
      deploying, armyPool, armyPhase, armyFaction, armyDraft, armies, readyFactions,
      turn, activeFaction, remainingAP, season, summerStarted, summerMode, forcedMarchPoints, forcedMarchPlan,
      turnStart, turnStats, pendingAdvance, winner, lastStandStates, factionsThatEndedTurn, factionsRecoveringFromBadHarvest,
      battle, autoBattleEnabled, cpuPersistentFormations, cpuAssaultTargets, cpuFrontlineMemory, cpuSeenGarrisons, cpuPendingGarrisons,
      ...(hasCpuControllers()&&!isTestingMatch()?{matchCpuGpr,cpuGpr}:{}),
    });
    return {
      map: matchMap, preset: matchPreset,
      battleTelemetry: battleTelemetry ? { ...battleTelemetry, factions: Object.fromEntries(Object.entries(battleTelemetry.factions).map(([id, data]) => [id, { ...data }])) } : null,
      name: battlefieldTitle.textContent, cells, factions, log, state, records, markerRecords,
      help: document.querySelector('#unit-help').textContent,
      dialogs: {
        army: armyDialog.open, season: briefingActive || seasonDialog.open, badHarvest: badHarvestDialog.open,
        battle: battleDialog.open, base: baseAttackDialog.open, village: villageSupplyDialog.open,
        finish: finishModeDialog.open,
      },
      badHarvestMessage: document.querySelector('#bad-harvest-message').textContent,
      baseCost: document.querySelector('#base-attack-cost').textContent,
      unitActionsOpen: !unitActions.hidden, supplyOptionsOpen: !supplyOptions.hidden,
    };
  }

  function restoreMatch(save) {
    save = TacticaSaves.validate(save);
    battlefieldHud.clearTacticalMode(false);
    cpuResetWatchdog();
    const d = save.data;
    restoringMatch = true;
    try {
      clearCombatRollTimer();
      for (const dialog of [document.querySelector('#spectator-preparation-dialog'),armyDialog, seasonDialog, badHarvestDialog, battleDialog, baseAttackDialog, villageSupplyDialog, finishModeDialog]) {
        closeForRestore(dialog);
      }
      selected = null; moving = null; targeting = null; battle = null; pendingAdvance = null;
      document.querySelector('#selected-unit-card').hidden = true;
      chargeUnit = null; chargeStart = null; unitActions.hidden = true; showSupplyOptions(false);
      loadBattleMap(d.map, d.name);
      matchPreset = d.preset;
      // Preserve experimental counters when present; never backfill missing historical measurements.
      if([1,2].includes(d.battleTelemetry?.version))battleTelemetry={...d.battleTelemetry,version:2,partial:d.battleTelemetry.partial||d.battleTelemetry.version===1,factions:Object.fromEntries(Object.entries(d.battleTelemetry.factions).map(([id,data])=>[id,{...data,...(d.battleTelemetry.version===1?{baseVP:null,lapBonusVP:null}: {}),...(!['supplyFundedAP','replenishAP','badHarvestSupply'].every(key=>Number.isFinite(data[key])&&data[key]>=0)?{supplyFundedAP:null,replenishAP:null,badHarvestSupply:null}:{})}]))};
      else resetBattleTelemetry(true);
      table.querySelectorAll('.unit,.base-marker,.village-supply').forEach(node => node.remove());
      for (const panel of controls.values()) { placementHistory.delete(panel.tokenRow); panel.tokenRow.replaceChildren(); }
      const getCell = at => {
        const cell = table.rows[at?.[0]]?.cells[at?.[1]];
        if (!cell) throw Error('Invalid saved battlefield coordinate.');
        return cell;
      };
      const nodes = d.markerRecords.map(m => {
        if (!m || !['unit','source','token'].includes(m.kind) || !Array.isArray(m.attrs)) throw Error('Invalid saved unit.');
        const node = m.kind === 'token' ? document.createElement('span') : unitTemplate.cloneNode(true);
        for (const a of [...node.attributes]) node.removeAttribute(a.name);
        for (const [key,value] of m.attrs) {
          if (!/^(class|title|role|type|tabindex|disabled|data-[\w-]+|aria-[\w-]+)$/.test(key)) throw Error('Invalid saved marker attribute.');
          node.setAttribute(key, String(value));
        }
        if (m.kind === 'unit') node.querySelector('.unit-name').textContent = m.text;
        else node.textContent = m.text;
        if (m.kind !== 'token') bindUnitSelection(node);
        return node;
      });
      const objects = d.records.map(record => {
        if (record?.kind === 'map') return new Map();
        if (record?.kind === 'set') return new Set();
        if (record?.kind === 'array') return [];
        if (record?.kind === 'object') return {};
        throw Error('Invalid saved state record.');
      });
      function decode(v) {
        if (v === null || typeof v !== 'object') return v;
        if (v.u === 1) return undefined;
        if (v.cell) return getCell(v.cell);
        if (Number.isInteger(v.marker) && nodes[v.marker]) return nodes[v.marker];
        if (Number.isInteger(v.ref) && objects[v.ref]) return objects[v.ref];
        throw Error('Invalid saved game reference.');
      }
      d.records.forEach((record,i) => {
        const target = objects[i];
        if (record.kind === 'map') record.data.forEach(([k,v]) => target.set(decode(k),decode(v)));
        else if (record.kind === 'set') record.data.forEach(v => target.add(decode(v)));
        else if (record.kind === 'array') record.data.forEach(v => target.push(decode(v)));
        else record.data.forEach(([k,v]) => {
          if (typeof k !== 'string' || ['__proto__','constructor','prototype'].includes(k)) throw Error('Invalid state property.');
          Object.defineProperty(target,k,{value:decode(v),writable:true,enumerable:true,configurable:true});
        });
      });
      d.markerRecords.forEach((m,i) => {
        const card = decode(m.card);
        if (card) unitCards.set(nodes[i],card);
      });
      for (const c of d.cells) {
        const cell = getCell(c.at);
        for (const reference of c.markers) cell.append(decode(reference));
        if (c.label === null) cell.removeAttribute('aria-label'); else cell.setAttribute('aria-label',c.label.replace(/\b(?:Marsh|Ruins)\b/g, 'Open ground'));
      }
      for (const faction of d.factions) {
        const panel = controls.get(faction.id);
        if (!panel) throw Error('Invalid saved faction.');
        panel.supply = faction.supply; panel.victoryPoints = faction.victoryPoints;
        panel.supplyCounter.textContent = faction.supply;
        faction.roster.forEach(v => panel.tokenRow.append(decode(v)));
      }
      const state = decode(d.state);
      if (!state || !Number.isInteger(state.turn) || state.turn < 1 ||
          !controls.has(state.activeFaction) || !Number.isFinite(state.remainingAP) ||
          ![null,'spring','summer','winter'].includes(state.season) ||
          !['uncommitted','combat','charge','forcedMarch','barter'].includes(state.summerMode)) throw Error('Invalid saved turn state.');
      ({
        modifiers, nextUnitNumber, selected, moving, preferNormalMovement, targeting,
        chargeUnit, chargeStart, chainCharge, awaitingChainChoice, pendingBaseAttack, pendingVillageSupply,
        deploying, armyPool, armyPhase, armyFaction, armyDraft,
        turn, activeFaction, remainingAP, season, summerStarted, summerMode, forcedMarchPoints, forcedMarchPlan,
        turnStart, turnStats, pendingAdvance, winner, battle, autoBattleEnabled,
      } = state);
      eliminatedUnits = state.eliminatedUnits ?? new Set();
      if(!d.battleTelemetry&&season==='spring'&&turnStats?.roll===null)telemetryStartTurn();
      // Older matches without the new setting use the default (off).
      if (typeof modifiers.provisionDecay !== 'boolean') modifiers.provisionDecay = false;
      // Historical matches retain the former fixed rules, not current local preferences.
      for (const key of ['victoryLead', 'victoryTrackLength']) {
        if (modifiers[key] === undefined) modifiers[key] = defaultModifiers[key];
        if (![10, 20, 30, 40].includes(modifiers[key])) throw Error('Invalid saved victory threshold.');
      }
      if (typeof modifiers.legacyVP !== 'boolean') modifiers.legacyVP = true;
      lastStandStates = state.lastStandStates ?? {};
      // Remove retired terrain settings from older saved matches.
      for (const key of Object.keys(modifiers)) if (/^(Marsh|Ruins)(Attack|Armour|Move)$/.test(key)) delete modifiers[key];
      // Older saves carried only the current Summer's groups.
      cpuPersistentFormations = hasCpuControllers() && Array.isArray(state.cpuPersistentFormations) ? state.cpuPersistentFormations : hasCpuControllers() && Array.isArray(turnStats?.cpuHopliteGroups) ? turnStats.cpuHopliteGroups : [];
      cpuAssaultTargets=state.cpuAssaultTargets instanceof Map?state.cpuAssaultTargets:new Map();
      cpuFrontlineMemory=state.cpuFrontlineMemory instanceof Map?state.cpuFrontlineMemory:new Map();
      cpuSeenGarrisons=state.cpuSeenGarrisons instanceof Set?state.cpuSeenGarrisons:new Set([...table.querySelectorAll('td > .unit')].filter(u=>u.closest('td').matches(townSiteSelector)).map(u=>u.dataset.number));
      cpuPendingGarrisons=state.cpuPendingGarrisons instanceof Map?state.cpuPendingGarrisons:new Map();
      // Older saves may already have elected an anchor this Summer.
      if(!cpuFrontlineMemory.has(activeFaction)&&isCpuFaction(activeFaction)&&turnStats?.cpuFrontlineUnits?.[0]){
        cpuFrontlineMemory.set(activeFaction,{anchorId:turnStats.cpuFrontlineUnits[0].dataset.number,targetId:null});
      }
      // Pre-consolidation saves only identified the response during activation.
      const frontline=cpuFrontlineMemory.get(activeFaction);
      if(frontline&&turnStats?.cpuGarrisonResponseId&&!frontline.responseStage){
        frontline.targetId=turnStats.cpuGarrisonResponseId;
        frontline.responseStage=RESPONSE_APPROACH;
        const anchor=cpuFindUnit(frontline.anchorId);
        turnStats.cpuResponseTiles=anchor?getUnitTilesTravelled(anchor):0;
        delete turnStats.cpuCohesionForcedMarchPlan;
      }
      matchCpuGpr=normaliseCpuGpr(state.matchCpuGpr??cpuGprDefaults);
      cpuGpr=normaliseCpuGpr(state.cpuGpr??matchCpuGpr);
      armies.clear(); for (const [k,v] of state.armies) armies.set(k,v);
      for (const [target,source] of [[readyFactions,state.readyFactions],[factionsThatEndedTurn,state.factionsThatEndedTurn],[factionsRecoveringFromBadHarvest,state.factionsRecoveringFromBadHarvest]]) {
        target.clear(); for (const value of source) target.add(value);
      }
      turnLog.replaceChildren(); currentTurnEntries = null;
      for (const group of d.log) {
        const section = document.createElement('section'), title = document.createElement('h3'), list = document.createElement('ul');
        title.textContent = group.title;
        for (const message of group.entries) { const li = document.createElement('li'); li.textContent = message; list.append(li); }
        section.append(title,list); turnLog.append(section);
        if (group.current) currentTurnEntries = list;
      }
      turnLogEmpty.hidden = d.log.length > 0;
      document.querySelector('#unit-help').textContent = d.help;
      reviewArmies.hidden = armyPhase !== 'preview';
      showDeploymentZones(deploying);
      showBattlefield(false);
      renderVictoryTracker();
      updateFactionControls();
      skipAdvance.hidden = !pendingAdvance;
      autoBattle.setAttribute('aria-pressed',String(autoBattleEnabled));
      autoBattle.textContent = autoBattleEnabled ? 'Auto Battle: On' : 'Auto Battle: Off';
      if (deploying && d.dialogs.army) {
        if (armyPhase === 'handoff') showArmyHandoff();
        else if (armyPhase === 'selection') { renderArmySelection(); armyDialog.showModal(); }
        else if (armyPhase === 'reveal') { revealArmies(); armyDialog.showModal(); }
      } else if ((d.dialogs.season || summerRedeploymentPending()) && season) renderSeasonDialog();
      else clearSummerRedeploymentPresentation();
      if(turnStats?.spectatorPreparation)showSpectatorPreparation();
      if (d.dialogs.badHarvest && season === 'spring') {
        document.querySelector('#bad-harvest-message').textContent = d.badHarvestMessage;
        showCpuPresentationDialog(badHarvestDialog);
      }
      if (battle && d.dialogs.battle) {
        const savedBattle = battle;
        const savedAuto = autoBattleEnabled;
        autoBattleEnabled = false;
        presentBattle(savedBattle.attacker,savedBattle.defender,savedBattle.action,savedBattle.attackerCell);
        // Only the AP selection belongs to the player before the roll. Keep
        // the fresh formation, modifiers and rewards computed by presentBattle.
        if (savedBattle.phase === 'attacker') {
          if (savedBattle.reinforcement === true && reinforcementQuote(battle, controls.get(activeFaction).supply, remainingAP)) {
            battle.reinforcement = true;
            battle.canCommitSupport = effectiveAttackSV(battle) > 0;
          }
          const requested = savedBattle.committedSupport;
          battle.committedSupport = Number.isInteger(requested) && requested > 0
            ? Math.min(requested, maxAttackSupport(battle, remainingAP)) : 0;
        } else {
          // Preserve committed dice, results and original odds, including legacy saves.
          battle = savedBattle;
        }
        if (battle.pendingRoll && !onlineMatch) {
          const {side,rolls,result} = battle.pendingRoll;
          if (side === 'attacker') {
            battle.attackerRoll = result; battle.attackerDice = rolls; battle.critical = combatCriticalBonus(result, battle); battle.phase = 'defender';
          } else {
            battle.defenceRoll = result; battle.defenceDice = rolls; battle.phase = 'resolve';
          }
          delete battle.pendingRoll;
        }
        renderBattleResources();
        updateAttackPool();
        if (battle.phase !== 'attacker') {
          rollAttacker.disabled = true; cancelBattle.hidden = true; endAttackInBattle.hidden = true;
          if (battle.pendingRoll && onlineMatch) (battle.pendingRoll.side === 'attacker' ? attackDie : defenceDie).textContent = 'Rolling…';
          if (battle.attackerRoll !== undefined) attackDie.textContent = combatRollText(battle.attackerDice || [battle.attackerRoll],battle.attackerRoll);
          if (battle.phase === 'defender') rollDefender.disabled = false;
          if (battle.defenceRoll !== undefined) {
            defenceDie.textContent = combatRollText(battle.defenceDice || [battle.defenceRoll],defenceRollText(battle.defenceRoll));
            const phase = battle.phase;
            showBattleModifiers();
            battle.phase = phase;
          }
          if (['revealing','complete'].includes(battle.phase)) {
            resolveBattle.disabled = true;
            calculation.replaceChildren();
            const messages = battle.lines || [];
            for (const message of onlineMatch && battle.phase === 'revealing' ? messages.slice(0, battle.revealedCount || 0) : messages) { const li = document.createElement('li'); li.textContent = message; calculation.append(li); }
            if (!onlineMatch || battle.phase === 'complete') completeBattle();
          }
        }
        autoBattleEnabled = savedAuto;
        autoBattle.setAttribute('aria-pressed',String(savedAuto));
        autoBattle.textContent = savedAuto ? 'Auto Battle: On' : 'Auto Battle: Off';
        updateCombatPresentation(() => restoreCinematicCombat());
        if (blessingPhase(battle)) {
          renderBlessingPopup();
          resumeBlessingTimer();
          if (battle.phase==='blessing') document.querySelector('#blessing-pray').focus();
        }
      } else if (pendingAdvance && isSummerOpen()) showAdvance();
      else if (isSummerOpen() && summerMode === 'charge' && chargeUnit) showChargeActions();
      else {
        refreshMoveHighlights(resolveMovementBonusExpiry());
        if (selected && targeting && isSummerOpen()) {
          if (targeting === 'barter') highlightBarteringTargets(selected);
          else highlightAttackTargets(attackTargets(selected,targeting),'Attack target');
        }
        if (selected && d.unitActionsOpen && isSummerOpen()) { openUnitActions(selected); if(d.supplyOptionsOpen) showSupplyOptions(true); }
      }
      // Cancel obsolete, uncommitted token and ranged Base previews without charging.
      table.querySelectorAll('.village-supply').forEach(removeVillageSupply);
      pendingVillageSupply = pendingBaseAttack = null;
      renderRaidMarkers();
      if (turnStats?.structureChoice) {
        const { unit, cell, paid } = turnStats.structureChoice;
        showStructureChoice(unit, cell, paid);
      }
      if (d.dialogs.finish && isSummerOpen()) { renderFinishModeConfirmation(); showCpuPresentationDialog(finishModeDialog); }
      saveIdentity = save.matchId; saveRevision = save.revision; saveCreatedAt = save.createdAt || save.savedAt; lastSavedState = null;
      if (!onlineMatch) fitBattlefield();
    } finally { restoringMatch = false; if (typeof vrRefreshAllUnits === 'function') vrRefreshAllUnits(true); if (typeof vrRefreshTerrain === 'function') vrRefreshTerrain(); }
  }

  function safeMenu() {
    resetPauseState();
    gameplayDialogs.forEach(closeForRestore);
    matchMap=null;matchPreset='custom';selected=null;moving=null;targeting=null;battle=null;pendingAdvance=null;chargeUnit=null;
    board.hidden=true;menu.hidden=false;main.classList.remove('show-board');
    refreshSpectatorToolbar();
    rememberScreen('menu');lastSavedState=null;updateSaveMenu();
  }

  function restoreSafely(save) {
    TacticaSaves.validate(save);
    const previous=matchMap?makeSnapshot():null, wasBoard=!board.hidden;
    try{restoreMatch(save);}
    catch(error){
      if(previous){
        try{
          restoreMatch(previous);
          if(!wasBoard){suspendMatchForMenu();suspendGameplayDialogsForMenu();board.hidden=true;menu.hidden=false;main.classList.remove('show-board');rememberScreen('menu');}
        }catch(rollbackError){console.warn('Restore rollback failed',rollbackError);safeMenu();}
      }else safeMenu();
      throw error;
    }
  }

  async function resumeStoredBattle() {
    if(!saveDB)return notice('Unable to resume','Browser save storage is unavailable.');
    const primary=autoEntry;
    let backup;
    try{backup=await TacticaSaves.get(saveDB,'backup');}catch(error){console.warn('Recovery lookup failed',error);}
    try{
      if(!primary)throw Error('No automatic save.');
      restoreSafely(primary.save);rememberScreen('battle');
      // A read-only resume must not invalidate another tab's writer revision.
      lastSavedState=serialiseMatchState();return;
    }catch(error){console.warn('Primary recovery failed',error);}
    try{
      if(!backup)throw Error('No recovery checkpoint.');
      restoreSafely(backup.save);rememberScreen('battle');
      if(!await persistBattle({force:true,skipBackup:true}))throw Error('The backup could not be safely activated.');
      notice('Battle recovered','The latest automatic save could not be restored. The previous valid checkpoint has been loaded.');
    }catch(error){safeMenu();notice('Unable to resume','No valid recovery checkpoint could be restored. Saved data has not been deleted. '+error.message);}
  }

  // Capture both pointer and keyboard actions, plus asynchronous combat transitions
  // explicitly saved in the existing combat handlers. Deduplication avoids writes
  // for clicks that do not change the serialised state.
  function saveAfterInput(event) {
    if(!matchMap||restoringMatch||uiBusy||event.target.closest?.('#save-dialog,#save-match,#load-match,#load-battle,#pause-menu-dialog,#display-settings,.gameplay-menu-button,#open-pause-menu,#open-pause-menu-testing,#spectator-controls'))return;
    persistBattle();
    flushNotices();
  }

  async function initialiseSaves() {
    try {
      saveDB=await TacticaSaves.open();
      let oldStorage;try{oldStorage=localStorage;}catch{}
      const warnings=await TacticaSaves.migrate(saveDB,oldStorage);
      autoEntry=await TacticaSaves.get(saveDB,'auto')||null;
      backupEntry=await TacticaSaves.get(saveDB,'backup')||null;
      // A per-tab, short-lived journal protects an immediate refresh while an
      // IndexedDB write is still pending. It never overrides a newer foreign write.
      let journal;try{journal=JSON.parse(sessionStorage.getItem(journalKey)||'null');}catch{}
      if(journal?.entry?.token){
        try{
          const entry=journal.entry;
          TacticaSaves.validate(entry.save);
          if(entry.token===(autoEntry?.token??null))clearJournal(entry.token);
          else if(journal.base===(autoEntry?.token??null)||(entry.writer===autoEntry?.writer&&entry.seq>autoEntry.seq)){
            await TacticaSaves.writeAuto(saveDB,entry,autoEntry?.token??null,journal.options||{});
            autoEntry=entry;backupEntry=await TacticaSaves.get(saveDB,'backup')||null;clearJournal(entry.token);
          }else {
            // A foreign tab won the race. Keep the journal separately recoverable.
            await TacticaSaves.putManual(saveDB,{id:'manual:journal-'+entry.token,kind:'manual',token:TacticaSaves.uid(),name:'Recovered unsynchronised - '+entry.save.data.name,save:entry.save});
            clearJournal(entry.token);
            warnings.push('Recovered unsynchronised progress into the Saved Games Library.');
          }
        }catch(error){warnings.push('Pending save: '+error.message);}
      }
      const previous=lastScreen();
      if(!invitationCode&&previous?.screen==='battle'&&hasStoredBattle()&&(!previous.matchId||previous.matchId===(autoEntry||backupEntry)?.save?.matchId)){
        await resumeStoredBattle();
      }
      if(warnings.length)notice('Save migration and recovery',warnings.join(' '));
    }catch(error){warnSave(error);}
    finally{saveReady=true;updateSaveMenu();flushNotices();}
  }

  function saveAfterDialogClose(event) {
    const count=suppressedClose.get(event.target)||0;
    if(count){suppressedClose.set(event.target,count-1);event.stopImmediatePropagation();return;}
    if(event.target===pauseMenuDialog||event.target===displaySettingsDialog)return;
    // Let existing close handlers commit their state before capturing it.
    setTimeout(()=>{if(matchMap&&!restoringMatch&&event.target!==saveUI)persistBattle();flushNotices();},0);
  }

  function saveBeforePageHide() {if(matchMap&&!restoringMatch&&!board.hidden)persistBattle();}

  function saveOnVisibilityChange() {if(document.hidden&&matchMap&&!board.hidden)persistBattle();}
