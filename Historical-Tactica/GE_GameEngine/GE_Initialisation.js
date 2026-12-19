  const buildNumber = '1.1.4.87';
  let onlineMatch = null, suspendedLocalMatch = null;
  document.querySelectorAll('.build-number').forEach(label => {
    label.textContent = `Build ${buildNumber}`;
  });
  const terrainModifierDefaults = [
    ['Hill', 1, 1], ['Forest', 1, 1],
  ];
  const modifierGroups = [
    ['Combat modifiers', [
      ['criticalAttack', 'Natural 6 Attack modifier', 2, -20],
      ['defenceOne', 'Natural 1 defence value', 0, 0, 6],
      ['chargeAttack', 'Charge Attack modifier', 1, -20],
     ['flankingAttack', 'Flanking Attack per additional hostile', 1, -20],
      ['cavalryFlankAttack', 'Hammer and Anvil: Extra Attack when Companion Cavalry flanks on a Charge', 2],
      ['hopliteArmour', 'Armour per adjacent friendly Hoplite', 1],
      ['hopliteArmourCap', 'Maximum Hoplite formation Armour', 2],
    ]],
    ['Terrain modifiers', [
      ...terrainModifierDefaults.flatMap(([name, attack, armour]) => [
        [`${name}Attack`, `${name} Attack modifier`, attack, -20],
        [`${name}Armour`, `${name} Armour modifier`, armour, -20],
      ]),
      ['garrisonSupport', 'Support Value when attacking or defending in a town or outpost', 1],
      ['garrisonDefenceArmour', 'Garrison Armour when defending a town or outpost', 1, -20],
    ]],
    ['Movement and Forced March', [
      ['moveCost', 'Base movement cost per tile', 1, 1],
      ['zocCost', 'Extra cost per adjacent ungarrisoned enemy when leaving ZOC', 1],
      ...terrainModifierDefaults.map(([name]) => [`${name}Move`, `Extra cost to enter ${name.toLowerCase()}`, 1]),
      ['forcedMarchBonus', 'Extra movement points at Forced March start', 4],
    ]],
    ['AP and Supply', [
      ['apCap', 'AP cap', 6, 1],
      ['supplyCap', 'Supply cap', 4, 0, 30],
      ['resupplyAP', 'AP gained from Spring Resupply', 3],
      ['winterAP', 'Unused AP per Supply recovered', 2, 1],
      ['provisionDecay', 'Provision Decay', false],
    ]],
    ['Victory points', [
      ['legacyVP', 'Legacy VP', false],
      ['eliminationVP', 'Legacy VP per regular enemy unit eliminated', 5],
      ['garrisonKillVP', 'Legacy VP per enemy garrison eliminated', 10, 0, 40],
      ['structureAttackVP', 'Legacy VP per enemy main-base raid', 5],
      ['townVP', 'VP per scoring town or outpost', 1],
      ['contestedSettlements', 'Score settlements by local majority', true],
      ['lapVP', 'VP per completed lap at each payout', 1],
      ['victoryLead', 'VP lead required to trigger Last Stand in Winter', 30, 10, 40, 10],
      ['victoryTrackLength', 'VP per tracker lap (Lap Bonus threshold)', 40, 10, 40, 10],
    ]],
  ];
  const modifierFields = modifierGroups.flatMap(([, fields]) => fields);
  const defaultModifiers = Object.fromEntries(modifierFields.map(([key, , value]) => [key, value]));
  const modifierStorageKey = 'battlefield-modifiers';
  const modifierStorageVersion = 10;
  let savedModifiers = { ...defaultModifiers };
  try {
    const stored = JSON.parse(localStorage.getItem(modifierStorageKey));
    // Device settings written before Forced March used the shorter key.
    if (stored && typeof stored === "object") stored.forcedMarchBonus ??= stored.marchBonus;
    const version = stored?.version ?? 0;
    const oldCombatDefaults = {criticalAttack:2, flankingAttack:1, garrisonDefenceArmour:1};
    for (const [key, , defaultValue, min = 0, max = 20, step = 1] of modifierFields) {
      const value = stored?.[key];
      // Older settings saved every field, including the defaults at the time.
      // Apply the balance hotfix to legacy settings for new matches only.
      if (version < 9 && (key === 'criticalAttack' || key === 'garrisonDefenceArmour')) continue;
      if (version < 7 && value === oldCombatDefaults[key]) continue;
      if (key === 'supplyCap' && version < 2 && value === 6) continue;
      if (key === 'supplyCap' && version < 10 && value === 3) continue;
      if (key === 'resupplyAP' && version < 3 && value === 2) continue;
      if (key === 'eliminationVP' && version < 4 && value === 2) continue;
      if (key === 'eliminationVP' && version < 5 && value === 3) continue;
      const valid = typeof defaultValue === 'boolean' ? typeof value === 'boolean'
        : Number.isInteger(value) && value >= min && value <= max && (value - min) % step === 0;
      if (valid) savedModifiers[key] = value;
    }
    if (stored && typeof stored === 'object' && version < 4) {
      // The old garrison reward combined the unit and structure rewards.
      const legacyUnitVP = stored?.eliminationVP;
      const validUnitVP = Number.isInteger(legacyUnitVP) && legacyUnitVP >= 0 && legacyUnitVP <= 20;
      savedModifiers.garrisonKillVP = (validUnitVP ? legacyUnitVP : 2) + savedModifiers.structureAttackVP;
    }
    // Old settings cannot distinguish an explicit 7 from the previous default.
    if (version < 6 && savedModifiers.garrisonKillVP === 7) savedModifiers.garrisonKillVP = 10;
  } catch {
    // Invalid or unavailable storage leaves the defaults in place.
  }
  let modifiers = savedModifiers;
  // GPR policy is separate from gameplay modifiers and is captured per match.
  const cpuGprGroups=[
    ['Logistics',[
      ['supplyThreshold','Replenish at Supply ≤',1,0,3],
      ['replenishRoll','Minimum Spring roll to replenish (7 = never)',4,1,7],
      ['forcedMarchSupply','Minimum Supply for territorial Forced March',2,1,3],
    ]],
    ['Combat',[
      ['attackChance','Normal Attack probability > (%)',45,0,100],
      ['attackSupport','Alternative Normal Attack Support (AP)',3,0,5],
      ['chargeChance','Standard Charge probability ≥ (%)',70,0,100],
      ['garrisonChance','Garrison Attack probability > (%)',40,0,100],
      ['garrisonAP','Alternative Garrison Attack total AP',6,1,6],
    ]],
    ['Movement',[
      ['advanceUnits','Closest advancing units (maximum 3)',3,1,3],
      ['advanceFirst','Anchor movement allowance',1,1,1],
      ['replacementAnchorMin','Replacement anchor minimum allowance',2,1,6],
      ['replacementAnchorMax','Replacement anchor maximum allowance',3,1,6],
      ['advanceSecond','First supporting unit movement allowance',2,1,6],
      ['advanceThird','Second supporting unit movement allowance',3,1,6],
      ['supportUnits','Additional pre-attack supporting units (reserved)',2,0,5],
      ['supportDistance','Pre-attack supporting distance (reserved)',1,1,5],
    ]],
    ['Behaviour',[
      ['village','Prioritise Town raids',true],
      ['settlements','Prioritise vacant settlements',true],
      ['forcedMarch','Allow territorial Forced March and cohesion-completing formation Forced March',true],
      ['freeAdvance','Free advancement after elimination',true],
      ['randomCombat','Random selection between equal combat probabilities',true],
      ['resupply','Voluntary Spring Resupply (reserved)',false],
      ['raid','Enemy base raiding (reserved)',false],
    ]],
  ];
  const cpuGprFields=cpuGprGroups.flatMap(([,fields])=>fields);
  const cpuGprDefaults=Object.freeze(Object.fromEntries(cpuGprFields.map(([key,,value])=>[key,value])));
  const cpuGprStorageKey='historical-tactica-cpu-gpr-v1';
  let savedCpuGpr={...cpuGprDefaults};
  try {
    const stored = JSON.parse(localStorage.getItem(cpuGprStorageKey));
    if (stored && typeof stored === 'object') {
      // Migrate device preferences without overriding explicit false or zero.
      stored.forcedMarch ??= stored.march;
      stored.forcedMarchSupply ??= stored.marchSupply;
    }
    savedCpuGpr = normaliseCpuGpr(stored);
  } catch {}
  let matchCpuGpr={...savedCpuGpr};
  let cpuGpr={...matchCpuGpr};




  const terrain = {
    D: ['Road', ''],
    T: ['Neutral town', 'Town'],
    '.': ['Open ground', ''],
    H: ['Hill', '◎'],
    F: ['Forest', '▲ ▲'],
    R: ['River', '≋'],
    B: ['Bridge', '║'],
  };

  const table = document.querySelector('.board-screen .board tbody');
  let matchMap = null;
  let matchPreset = 'custom';
  const isTestingMatch = () => Boolean(matchMap?.testingRoster);

  // Keep the original F-file river, bridge crossings and army formations.
  const quickPlayRows = [
    '.....R..........',
    '..DDDR.....DDD..',
    '....DBH.F..D....',
    '....TRHHFF.T....',
    '....DRHHFF.D....',
    '....DBDDDDDD....',
    '....DR.....D....',
    '....TR.....T....',
  ];
  const quickPlayHomelands = createHomelands([[0, 0], [8, 0]], 16);
  const quickPlayTiles = [...quickPlayRows.join('')];
  const quickPlayBases = quickPlayHomelands.map(home => home.index);
  const quickPlayMap = {
    generatorVersion: 9,
    flow: 'vertical',
    fields: homelandFields(quickPlayBases, 16),
    roadMasks: fixedRoadMasks(quickPlayTiles, 16, quickPlayBases),
    width: 16,
    height: quickPlayRows.length,
    players: 2,
    tiles: quickPlayTiles,
    owners: quickPlayRows.flatMap(row => [...row].map((_, column) => column < 8 ? 0 : 1)),
    bases: quickPlayHomelands.map(({ index, player }) => ({ index, player })),
    homelands: quickPlayHomelands,
  };
  const hotseatMap = { ...quickPlayMap };
  const quickPlayFormations = [
    { faction: '2', card: 'Hoplites', squares: ['M5', 'L5', 'M6', 'L6', 'M7', 'L7'] },
    { faction: '2', card: 'Companion Cavalry', squares: ['L3', 'N7'] },
    { faction: '1', card: 'Legionnaire', squares: ['D5', 'C5', 'D6', 'C6', 'D7', 'C7'] },
  ];




  const unitTemplate = document.querySelector('#unit-template').content.firstElementChild;
  let factionPanels = [...document.querySelectorAll('.unit-toolbar')];
  const factionPanelTemplate = factionPanels[0].cloneNode(true);

  const controls = new Map();
  const unitCards = new WeakMap();
  let eliminatedUnits = new Set();


  let nextUnitNumber = 1;
  let selected = null;
  let moving = null;
  let preferNormalMovement = false;
  const movementControls = document.querySelector('#movement-controls');
  const movementReadout = document.querySelector('#movement-readout');
  const toggleMovementBonus = document.querySelector('#toggle-movement-bonus');
  const unitActions = document.querySelector('.unit-actions');
  const unitActionResources = document.querySelector('#unit-action-resources');
  const marchAction = document.querySelector('#march-action');
  const attackAction = document.querySelector('#attack-action');
  const chargeAction = document.querySelector('#charge-action');
  const combatActions = {
    attack: { label: 'Attack', mode: 'combat', ap: 1, supply: 0, description: 'Spend 1 AP to attack. Spend 1 AP per extra die up to your Support Value. Both sides keep their highest die. You can attack again with remaining AP.' },
    charge: {
      label: 'Charge',
      mode: 'charge',
      get description() {
        return `Attack an adjacent enemy with one die included. Spend 1 AP per extra die up to your Support Value. Charge ${signedModifier(modifiers.chargeAttack)} Attack.`;
      },
    },
  };
  let targeting = null;
  const chargeControls = document.querySelector('#charge-controls');
  const cancelChargeAction = document.querySelector('#cancel-charge');
  const finishChargeAction = document.querySelector('#finish-charge');
  const chargeReadout = document.querySelector('#charge-readout');
  const chainChargePrompt = document.querySelector('#chain-charge-prompt');
  const continueChargeAction = document.querySelector('#continue-charge');
  const endChargeTurnAction = document.querySelector('#end-charge-turn');
  let chargeUnit = null;
  let chargeStart = null;
  let chainCharge = false;
  let awaitingChainChoice = false;
  const supplyAction = document.querySelector('#supply-action');
  const supplyOptions = document.querySelector('#supply-options');
  const forcedMarchAction = document.querySelector('#forced-march-action');
  const finishModeDialog = document.querySelector('#finish-mode-dialog');
  const baseAttackDialog = document.querySelector('#base-attack-dialog');
  const villageSupplyDialog = document.querySelector('#village-supply-dialog');
  let pendingBaseAttack = null;
  let pendingVillageSupply = null;


  let deploying = true;
  const armyBudgets = { 2: 30, 3: 25, 4: 20 };
  const armies = new Map();
  const armyDialog = document.querySelector('#army-dialog');
  const armyTitle = document.querySelector('#army-title');
  const armyBody = document.querySelector('#army-body');
  const armyNext = document.querySelector('#army-next');
  const reviewArmies = document.querySelector('#review-armies');
  const deploymentLegend = document.querySelector('#deployment-legend');
  let armyPool = [];
  let armyPhase = null;
  let armyFaction = null;
  let armyDraft = new Map();
  const readyFactions = new Set();
  let turn = 1;
  let activeFaction = '1';
  let remainingAP = 0;
  let season = null;
  let summerStarted = false;
  let summerMode = 'uncommitted';
  let forcedMarchPoints = 0;
  let forcedMarchPlan = null;
  let turnStart = null;
  let turnStats = null;
  // Battle-scoped CPU formation doctrine; the turn only owns movement budgets.
  let cpuPersistentFormations = [];
  let cpuAssaultTargets = new Map();
  // Battle-scoped IDs avoid retaining dead DOM units in saved doctrine state.
  let cpuFrontlineMemory = new Map(), cpuSeenGarrisons = new Set(), cpuPendingGarrisons = new Map();
  const seasonDialog = document.querySelector('#season-dialog');
  const badHarvestDialog = document.querySelector('#bad-harvest-dialog');
  const seasonIndicator = document.querySelector('#season-indicator');
  const springRoll = document.querySelector('#spring-roll');
  const springResupply = document.querySelector('#spring-resupply');
  const seasonNext = document.querySelector('#season-next');
  let pendingAdvance = null;


  for (const panel of factionPanels) {
    const faction = registerFactionPanel(panel);
    bindFactionControls(faction, controls.get(faction));
  }

  const townSiteSelector = 'td.neutral-town, td:has(> .outpost-marker)';
  let winner = null;
  let lastStandStates = {};
  const factionsThatEndedTurn = new Set();
  const factionsRecoveringFromBadHarvest = new Set();









  renderVictoryTracker();


  const turnLog = document.querySelector('#turn-log-entries');
  const turnLogEmpty = document.querySelector('#turn-log-empty');
  let currentTurnEntries = null;
  document.querySelector('#copy-turn-log').addEventListener('click', async () => {
    const status = document.querySelector('#turn-log-copy-status');
    const entries = [...turnLog.children].map(group => [
      '### ' + group.querySelector('h3').textContent,
      ...[...group.querySelectorAll('li')].map(li => '- ' + li.textContent),
    ].join('\n')).join('\n\n');
    if (!entries) { status.textContent = 'No events yet.'; return; }
    try {
      if (!navigator.clipboard?.writeText) throw Error('Clipboard unavailable');
      await navigator.clipboard.writeText(entries);
      status.textContent = 'Copied';
    } catch {
      const field = document.createElement('textarea');
      field.value = entries;
      field.setAttribute('readonly', '');
      field.style.cssText = 'position:fixed;left:0;top:0;opacity:0;pointer-events:none;';
      document.body.append(field);
      let copied = false;
      try { field.select(); copied = document.execCommand('copy'); } catch {}
      finally { field.remove(); document.querySelector('#copy-turn-log').focus({preventScroll:true}); }
      status.textContent = copied ? 'Copied' : 'Copy unavailable';
    }
  });

  document.querySelector('#show-turn-log').addEventListener('click', () => {
    document.querySelector('[data-hud-collapse="log"][aria-expanded="false"]')?.click();
    document.querySelector('#turn-log-title').focus();
  });





  const seasonTitles = { spring: 'Spring · Preparation', summer: 'Summer · Military operations', winter: 'Winter · Recovery' };
  const operationTitles = { uncommitted: 'Uncommitted', combat: 'Normal Combat', charge: 'Charge', forcedMarch: 'Forced March', barter: 'Bartering' };






  const commandInstructions = document.querySelector('#command-instructions');
  const commandTurnActions = document.querySelector('#command-turn-actions');
  const skipAdvance = document.querySelector('#skip-advance');
  skipAdvance.addEventListener('click', skipCombatAdvance);
  const operationControls = document.querySelector('#operation-controls');
  const forcedMarchReadout = document.querySelector('#forced-march-readout');
  const attackControls = document.querySelector('#attack-controls');
  const endAttackAction = document.querySelector('#end-attack');




  endAttackAction.addEventListener('click', requestFinishMode);

  document.querySelector('#confirm-finish-mode').addEventListener('click', confirmOperationFinish);



  document.querySelector('#operation-reset').addEventListener('click', () => reviseMode(false));
  document.querySelector('#operation-cancel').addEventListener('click', () => reviseMode(true));
  document.querySelector('#operation-finish').addEventListener('click', requestFinishMode);









  springRoll.addEventListener('click', rollSpringDice);

  badHarvestDialog.addEventListener('cancel', event => event.preventDefault());
  badHarvestDialog.addEventListener('close', () => {
    if(!badHarvestDialog.open)runAfterGameResume(acknowledgeBadHarvest);
  });

  springResupply.addEventListener('click', resupplySpring);

  seasonNext.addEventListener('click', advanceSeason);

  seasonDialog.addEventListener('cancel', event => event.preventDefault());





















  // Presentation only: observe the existing action result, never authorise it.
  function tacticalActionActivated(id, before) {
    if (id === 'march-action') return Boolean(moving && moving !== 'forcedMarch' && moving !== before.moving);
    if (id === 'forced-march-action') return moving === 'forcedMarch' && before.moving !== moving;
    if (id === 'charge-action') return summerMode === 'charge' && before.summerMode !== summerMode;
    if (id === 'attack-action') return targeting === 'attack' && before.targeting !== targeting;
    return false;
  }
  function tacticalActionState() { return {moving, targeting, summerMode}; }
  function localTacticalAction(id, execute) {
    const local = !onlineMatch && !isCpuTurn() && !tacticalCamera;
    const before = tacticalActionState();
    execute();
    if (local && tacticalActionActivated(id, before)) fitTacticalCameraWidth();
  }
  attackAction.addEventListener('click', () => localTacticalAction('attack-action', chooseAttackTarget));
  // Local confirmation only; replay and CPU commands retain their original path.
  const coordinateAssaultDialog = document.querySelector('#coordinate-assault-dialog');
  let confirmingCoordinateAssault = false;
  document.addEventListener('click', event => {
    if (!event.target.closest('#attack-action') || confirmingCoordinateAssault || onlineMatch?.replaying || isCpuTurn() || summerMode !== 'uncommitted' || attackAction.disabled) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!coordinateAssaultDialog.open) coordinateAssaultDialog.showModal();
  }, true);
  coordinateAssaultDialog.addEventListener('close', () => coordinateAssaultDialog.removeAttribute('data-select-attacker'));
  coordinateAssaultDialog.addEventListener('click', event => event.stopPropagation());
  function dispatchConfirmedAssault() {
    confirmingCoordinateAssault = true;
    try { attackAction.click(); } finally { confirmingCoordinateAssault = false; }
  }
  document.querySelector('#confirm-coordinate-assault').addEventListener('click', () => {
    const chooseUnit = coordinateAssaultDialog.hasAttribute('data-select-attacker');
    coordinateAssaultDialog.close();
    if (isCpuTurn() || summerMode !== 'uncommitted') return;
    if (chooseUnit) battlefieldHud.confirmAssaultSelection();
    else if (!attackAction.disabled) dispatchConfirmedAssault();
  });
  document.querySelector('#barter-action').addEventListener('click', chooseBarteringTarget);
  chargeAction.addEventListener('click', () => localTacticalAction('charge-action', activateCharge));

  cancelChargeAction.addEventListener('click', cancelCharge);
  finishChargeAction.addEventListener('click', requestFinishMode);
  endChargeTurnAction.addEventListener('click', requestFinishMode);
  continueChargeAction.addEventListener('click', activateChainCharge);

  const battleDialog = document.querySelector('#battle-dialog');
  const attackDie = document.querySelector('#attack-die');
  const defenceDie = document.querySelector('#defence-die');
  const rollDefender = document.querySelector('#roll-defender');
  const battleModifiers = document.querySelector('#battle-modifiers');
  const rollAttacker = document.querySelector('#roll-attacker');
  const resolveBattle = document.querySelector('#resolve-battle');
  const revealBattle = document.querySelector('#reveal-battle');
  const autoBattle = document.querySelector('#auto-battle');
  const cancelBattle = document.querySelector('#cancel-battle');
  const endAttackInBattle = document.querySelector('#end-attack-in-battle');
  const continueBattle = document.querySelector('#continue-battle');
  const cpuResultCountdown = document.querySelector('#cpu-result-countdown');
  const cpuCombatHoldMs = () => cpuSpeed.value === 'instant' ? 0 : cpuSpeed.value === 'fast' ? 1000 : 10000;
  let cpuResultDeadline = 0;
  const supportCount = document.querySelector('#attack-dice-count');
  const diceMinus = document.querySelector('#attack-dice-minus');
  const dicePlus = document.querySelector('#attack-dice-plus');
  const diceMax = document.querySelector('#attack-dice-max');
  const battleResources = document.querySelector('#battle-resources');
  const battleOutcome = document.querySelector('#battle-outcome');
  const calculation = battleDialog.querySelector('.battle-calculation');
  const battlePause = 300;
  let battle = null;
  let battleTimer, scheduledBattleAction = null, pendingCombatRollCompletion = null;
  let autoBattleEnabled = true;
  let testingAutoBattle = false;
  renderAutoBattleSetting();













  function cancelStructurePreview(event) {
    if (turnStats?.structureChoice?.paid) event.preventDefault();
    else if (turnStats) delete turnStats.structureChoice;
  }
  baseAttackDialog.addEventListener('cancel', cancelStructurePreview);
  baseAttackDialog.addEventListener('submit', cancelStructurePreview);
  baseAttackDialog.addEventListener('close', () => {
    if (!baseAttackDialog.open && !restoringMatch && isSummerOpen() && !onlineMatch) persistBattle();
  });
  document.querySelector('#occupy-structure').addEventListener('click', () => commitStructureChoice(false));
  document.querySelector('#commit-base-attack').addEventListener('click', () => commitStructureChoice(true));








  for (const [button, step] of [[diceMinus, -1], [dicePlus, 1], [diceMax, 'max']]) {
    button?.addEventListener('click', () => {
      if (battle?.phase !== 'attacker' || !battle.canCommitSupport) return;
      const maxSupport = maxAttackSupport(battle, remainingAP);
      const requested = step === 'max' ? maxSupport : battle.committedSupport + step;
      battle.committedSupport = Math.max(0, Math.min(maxSupport, requested));
      updateAttackPool();
    });
  }



  document.querySelector('#combat-reinforcement').addEventListener('click', () => setCombatReinforcement(!battle?.reinforcement));
  rollAttacker.addEventListener('click', rollCombatAttacker);

  rollDefender.addEventListener('click', rollCombatDefender);

  autoBattle.addEventListener('click', toggleAutoBattle);














  resolveBattle.addEventListener('click', resolveCombatRolls);

  revealBattle.addEventListener('click', revealCombatResults);

  continueBattle.addEventListener('click', () => leaveBattle());






  endAttackInBattle.addEventListener('click', finishAttackFromBattle);

  cancelBattle.addEventListener('click', cancelUncommittedBattle);

  battleDialog.addEventListener('cancel', handleBattleCancel);


  document.querySelector('#unit-card-info').addEventListener('click', () => {
    const card = document.querySelector('#selected-unit-card');
    card.hidden = !card.hidden; renderSelectedUnitCard(); positionUnitActions();
  });


  const battlefieldViewport = document.querySelector('.battlefield-viewport');

  const battlefieldTable = table.closest('table');
  const cameraOut = document.querySelector('#camera-out');
  const cameraIn = document.querySelector('#camera-in');
  const cameraZoom = document.querySelector('#camera-zoom');
  const cameraFullscreen = document.querySelector('#camera-fullscreen');
  const cameraRoot = battlefieldViewport.closest('main');
  const camera = { zoom: 1, fit: 1, x: 0, y: 0, width: 0, height: 0 };
  let cameraFrame = 0;
  let cameraDrag = null;
  let suppressCameraClick = false;







  document.querySelector('#camera-fit').addEventListener('click', () => fitBattlefield());
  document.querySelector('#camera-fit-width')?.addEventListener('click', () => fitBattlefield('width'));
  document.querySelector('#camera-fit-height')?.addEventListener('click', () => fitBattlefield('height'));
  cameraIn.addEventListener('click', () => zoomBattlefield(1.25));
  cameraOut.addEventListener('click', () => zoomBattlefield(1 / 1.25));
  battlefieldViewport.addEventListener('wheel', event => {
    const delta = event.deltaY || event.deltaX;
    if (board.hasAttribute('data-map-focus') && !event.shiftKey && !event.ctrlKey && !event.metaKey && delta) { event.preventDefault(); camera.y -= event.deltaY; camera.x -= event.deltaX; paintCamera(); return; }
    if ((!event.shiftKey && !board.hasAttribute('data-proportional-hud')) || event.ctrlKey || event.metaKey || !delta) return;
    event.preventDefault();
    const bounds = battlefieldViewport.getBoundingClientRect();
    zoomBattlefield(delta < 0 ? 1.15 : 1 / 1.15, event.clientX - bounds.left, event.clientY - bounds.top);
  }, { passive: false });
  const dragSurface = battlefieldViewport.closest('.board-screen');
  const dragThreshold = 5;
  let touchDrag = null;



  document.addEventListener('touchstart', event => {
    if (event.touches.length === 1 || !touchDrag) {
      touchDrag = null;
      const origin = event.touches[0].target;
      if (dragSurface.hidden || !(origin instanceof Element) || !cameraRoot.contains(origin) ||
        origin.closest('dialog, [data-hud-resize]')) return;
      touchDrag = {
        ...touchDragPoint(event.touches),
        onMap: battlefieldViewport.contains(origin),
        twoFinger: false,
        moved: false,
        gesture: null,
      };
    }
    if (event.touches.length >= 2) {
      // Rebase immediately so adding a finger does not jump the map or the page.
      Object.assign(touchDrag, touchDragPoint(event.touches), { twoFinger: true });
      if (touchDrag.onMap && event.cancelable) event.preventDefault();
    }
  }, { passive: false });

  document.addEventListener('touchmove', event => {
    if (!touchDrag || !event.cancelable) return;
    const twoFinger = event.touches.length >= 2;
    // Once a second finger joins, wait for a new gesture before panning the map again.
    if (touchDrag.twoFinger ? !twoFinger : !touchDrag.onMap || !cameraCanPan() && !board.hasAttribute('data-map-focus')) return;
    const point = touchDragPoint(event.touches);
    const dx = point.x - touchDrag.x;
    const dy = point.y - touchDrag.y;
    const travel = Math.hypot(dx, dy);
    if (twoFinger && !touchDrag.gesture) {
      const spread = Math.abs(point.span - touchDrag.span) / 2;
      if (spread >= dragThreshold && (spread > travel * 1.25 || (spread >= 3 * dragThreshold && spread >= travel))) {
        touchDrag.gesture = touchDrag.onMap ? 'map-pinch' : 'page-pinch';
      } else if (travel >= dragThreshold && travel > spread * 1.25) {
        touchDrag.gesture = 'page-scroll';
      } else {
        return;
      }
    }
    // Let the browser handle page magnification and keep that scale independent of the map.
    if (touchDrag.gesture === 'page-pinch') return;
    if (!twoFinger && !touchDrag.moved && travel < dragThreshold) return;
    event.preventDefault();
    if (touchDrag.gesture === 'map-pinch') {
      const bounds = battlefieldViewport.getBoundingClientRect();
      const factor = Math.max(1, point.span) / Math.max(1, touchDrag.span);
      zoomBattlefield(factor, touchDrag.x - bounds.left, touchDrag.y - bounds.top, dx, dy);
    } else if (twoFinger) {
      scrollBattlefieldPage(dx, dy);
    } else {
      camera.x += dx;
      camera.y += dy;
      paintCamera();
    }
    Object.assign(touchDrag, point, { moved: true });
  }, { passive: false });


  document.addEventListener('touchend', endTouchDrag, { passive: false });
  document.addEventListener('touchcancel', endTouchDrag);

  dragSurface.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary || cameraDrag) return;
    suppressCameraClick = false;
    if (event.pointerType === 'touch') return;
    const onMap = battlefieldViewport.contains(event.target);
    const panMap = onMap && (cameraCanPan() || board.hasAttribute('data-map-focus'));
    if (!onMap && event.target.closest('button, a, input, select, textarea, summary, [contenteditable], [data-hud-resize], .unit-actions, .hud-panel-body, .hud-faction-region, .hud-victory-region')) return;
    cameraDrag = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false, panMap };
  });
  window.addEventListener('pointermove', event => {
    if (cameraDrag?.id !== event.pointerId) return;
    const dx = event.clientX - cameraDrag.x;
    const dy = event.clientY - cameraDrag.y;
    if (!cameraDrag.moved && Math.hypot(dx, dy) < dragThreshold) return;
    if (!cameraDrag.moved) dragSurface.setPointerCapture(event.pointerId);
    cameraDrag.moved = true;
    cameraDrag.x = event.clientX;
    cameraDrag.y = event.clientY;
    event.preventDefault();
    dragSurface.classList.add('is-grabbing');
    if (cameraDrag.panMap) {
      camera.x += dx;
      camera.y += dy;
      paintCamera();
    } else {
      scrollBattlefieldPage(dx, dy);
    }
  }, { passive: false });
  window.addEventListener('pointerup', endCameraDrag);
  window.addEventListener('pointercancel', endCameraDrag);
  dragSurface.addEventListener('lostpointercapture', endCameraDrag);
  dragSurface.addEventListener('click', event => {
    if (!suppressCameraClick || event.detail === 0) return;
    suppressCameraClick = false;
    event.stopImmediatePropagation();
    event.preventDefault();
  }, true);
  battlefieldViewport.addEventListener('focusin', event => revealBattlefieldElement(event.target));
  battlefieldViewport.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || document.querySelector('dialog[open]') ||
      event.target.closest('input, textarea, select, [contenteditable]')) return;
    const key = event.key.toLowerCase();
    const directions = { arrowleft: [48, 0], a: [48, 0], arrowright: [-48, 0], d: [-48, 0],
      arrowup: [0, 48], w: [0, 48], arrowdown: [0, -48], s: [0, -48] };
    if (key === 'home') fitBattlefield();
    else if (key === '+' || key === '=') zoomBattlefield(1.25);
    else if (key === '-') zoomBattlefield(1 / 1.25);
    else if ((cameraCanPan() || board.hasAttribute('data-map-focus')) && Object.hasOwn(directions, key)) {
      const [x, y] = directions[key];
      camera.x += x;
      camera.y += y;
      paintCamera();
    } else return;
    event.preventDefault();
  });

  if (document.fullscreenEnabled && cameraRoot.requestFullscreen) cameraFullscreen.hidden = false;
  cameraFullscreen.addEventListener('click', async () => {
    const status = document.querySelector('#camera-status');
    try {
      if (document.fullscreenElement === cameraRoot) await document.exitFullscreen();
      else await cameraRoot.requestFullscreen();
      status.textContent = '';
    } catch {
      status.textContent = 'Fullscreen is unavailable in this browser.';
    }
  });
  document.addEventListener('fullscreenchange', () => {
    cameraFullscreen.textContent = document.fullscreenElement === cameraRoot ? 'Exit Fullscreen' : 'Fullscreen';
    scheduleCameraMeasure();
  });
  const cameraObserver = new ResizeObserver(scheduleCameraMeasure);
  cameraObserver.observe(battlefieldViewport);
  cameraObserver.observe(battlefieldTable);
  for (const element of document.querySelectorAll('.battlefield-actions, #hud-settings, .hud-faction-region, .hud-victory-region, #victory-standings, .camera-controls, #unit-help, #command-panel, #deployment-legend, #review-armies, #victory-result')) {
    cameraObserver.observe(element);
  }
  window.addEventListener('resize', scheduleCameraMeasure);


  window.addEventListener('scroll', positionUnitActions, { capture: true, passive: true });
  window.addEventListener('resize', positionUnitActions);







  toggleMovementBonus.addEventListener('click', () => {
    if (movementControls.hidden || toggleMovementBonus.hidden || moving !== 'AP') return;
    preferNormalMovement = !preferNormalMovement;
    refreshMoveHighlights(resolveMovementBonusExpiry());
  });







  marchAction.addEventListener('click', () => localTacticalAction('march-action', () => beginMovement(activeMovementResource())));

  supplyAction.addEventListener('click', () => {
    if (!isSummerOpen() || !selected || unitActions.hidden || supplyAction.disabled) return;
    showSupplyOptions(supplyOptions.hidden);
    if (!supplyOptions.hidden) supplyOptions.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
  });

  forcedMarchAction.addEventListener('click', () => {
    if (!unitActions.hidden && !supplyOptions.hidden) localTacticalAction('forced-march-action', () => beginMovement('forcedMarch'));
  });



















  updateFactionControls();

  function springInspectionActive(){
    return season==='spring' && seasonDialog.open && seasonDialog.hasAttribute('data-spring-inspection') && !onlineMatch;
  }
  function guardSpringInspection(event){
    if(!springInspectionActive())return;
    if(event.target.closest('#spring-inspection-return,.camera-controls,.map-view-tools,.gameplay-menu-button,#open-pause-menu,#pause-menu-dialog,#display-settings'))return;
    event.preventDefault();event.stopImmediatePropagation();
  }
  for(const type of ['click','keydown','dragstart','drop','contextmenu'])
    window.addEventListener(type,guardSpringInspection,true);
  table.addEventListener('click', event => {
    const cell = event.target.closest('td');
    if(summerRedeploymentPending()){
      if(!isGamePaused()&&(!onlineMatch||onlineMatch.replaying))document.getElementById(redeploymentTileAction(cell))?.click();
      return;
    }
    if (targeting && cell?.classList.contains('attack-target')) {
      if (targeting === 'barter') openBarteringConfirmation(cell);
      else openBattle(cell);
      return;
    }
    if (summerMode === 'charge') {
      if (moving && cell?.classList.contains('in-range')) drop(selected, cell, moving);
      return;
    }
    if (targeting) return;
    if (event.target.closest('.unit, .unit-actions')) return;
    if (selected && (deploying || moving)) drop(selected, deploying ? deploymentCell(selected, event.target) : emptyCell(event.target, selected.dataset.faction), moving ?? 'AP');
    else if (!unitActions.hidden && summerMode !== 'charge') select(null);
  });

  document.addEventListener('click', event => {
    if (onlineMatch && !onlineMatch.replaying) return;
    if (isGamePaused() || board.hidden || event.target.closest('#pause-menu-dialog,#display-settings,.gameplay-menu-button,#open-pause-menu,#open-pause-menu-testing,#spectator-controls')) return;
    if (summerMode !== 'charge' && !unitActions.hidden && !event.target.closest('.unit, .unit-actions, .camera-controls, #victory-details, #turn-log, .battlefield-sidebar, #command-panel, #season-indicator, [data-hud-resize], #hud-settings, #hud-layout-toggle, .hud-faction-region, .hud-victory-region, #victory-standings, #hud-top-toggle, #phone-command-overflow, .portrait-play, #online-battle-status, #victory-result, .phone-operation-status, #battle-dialog, #finish-mode-dialog, #save-match, #load-battle, #save-dialog, .map-view-tools, .patch-info-wrap') &&
      !finishModeDialog.open) select(null);
  });

  document.querySelector('.board-screen').addEventListener('keydown', event => {
    if (event.target.closest('[data-hud-resize], [data-hud-collapse], #hud-settings, #hud-layout-toggle')) return;
    if(summerRedeploymentPending()){
      if((event.key==='Enter'||event.key===' ')&&event.target.matches('.redeployment-target')&&!isGamePaused()){event.preventDefault();event.target.click();}
      return;
    }
    if (targeting && (event.key === 'Enter' || event.key === ' ') && event.target.matches('.attack-target')) {
      event.preventDefault();
      if (targeting === 'barter') openBarteringConfirmation(event.target);
      else openBattle(event.target);
      return;
    }
    if ((deploying || moving) && selected && (event.key === 'Enter' || event.key === ' ') && event.target.matches('.in-range')) {
      event.preventDefault();
      drop(selected, event.target, moving ?? 'AP');
    }
  });

  const main = document.querySelector('main');
  const menu = document.querySelector('.menu');
  const board = document.querySelector('.board-screen');
  const play = document.querySelector('#play');
  const menuShade = menu.querySelector('.menu-shade');
  const menuGroups = [...menu.querySelectorAll('.menu-group')];
  let activeMenuGroup = null;
  let menuRevision = 0;
  for (const group of menuGroups) {
    group.firstElementChild.addEventListener('click', () => {
      if (activeMenuGroup === group) closeMenuSubmenu(true);
      else openMenuSubmenu(group);
    });
  }
  menuShade.addEventListener('click', () => closeMenuSubmenu(true));
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && activeMenuGroup && !menu.hidden && !document.querySelector('dialog[open]')) {
      event.preventDefault(); closeMenuSubmenu(true);
    }
  });
  new MutationObserver(() => { if (menu.hidden) closeMenuSubmenu(); }).observe(menu, { attributes: true, attributeFilter: ['hidden'] });

  const back = document.querySelector('#back');
  const resumeMatch = document.querySelector('#resume-match');
  const replaceMatchDialog = document.querySelector('#replace-match-dialog');
  let pendingMatchStart = null;


  replaceMatchDialog.addEventListener('close', () => {
    const start = pendingMatchStart;
    pendingMatchStart = null;
    if (replaceMatchDialog.returnValue === 'replace') start?.();
  });

  play.addEventListener('click', () => startPresetMatch(quickPlayMap, 'Quick Play'));
  document.querySelector('#play-cpu-vs-cpu').addEventListener('click', () => startPresetMatch({ ...quickPlayMap, cpuFaction: 'both', cpuDifficulty: 'easy' }, 'CPU vs CPU'));


  resumeMatch.addEventListener('click', () => {
    if (matchMap) { showBattlefield(); rememberScreen('battle'); persistBattle(); }
    else if (suspendedLocalMatch) {
      runSaveUI(() => {
        restoreSafely(suspendedLocalMatch);
        suspendedLocalMatch = null;
      });
    } else runSaveUI(resumeStoredBattle);
  });


  document.querySelector('#reset-battlefield').addEventListener('click', () => {
    runSaveUI(async () => {
      if (await askGame('Reset battlefield?', 'Your current automatic save will be replaced. Manual saves will remain available.', 'Reset Battlefield')) resetBattlefield();
    });
  });




  back.addEventListener('click', returnToMainMenu);
  const mapEditor = document.querySelector('.map-editor');
  const mapEditorButton = document.querySelector('#open-map-editor');
  const mapForm = mapEditor.querySelector('form');
  const mapPreview = mapEditor.querySelector('tbody');
  const battlefieldTitle = document.querySelector('#board-title');
  const mapProgress = document.querySelector('#map-progress');
  const mapChecks = document.querySelector('#map-checks');
  const addQuadrant = document.querySelector('#add-quadrant');
  const playGenerated = document.querySelector('#play-generated');
  let plannedMap = null;
  let visibleQuadrants = 0;

  const multiplayerButton = document.querySelector('#open-multiplayer');
  const multiplayerHome = document.querySelector('#multiplayer-options');
  const hostLobby = document.querySelector('#host-lobby');
  const onlineRoom = document.querySelector('#online-room');
  const multiplayerStatus = document.querySelector('#multiplayer-status');
  const lobbyPlayerCount = document.querySelector('#lobby-player-count');
  const lobbyPlayers = document.querySelector('#lobby-players');
  const lobbyMapSummary = document.querySelector('#lobby-map-summary');
  const editLobbyMap = document.querySelector('#edit-lobby-map');
  const mapEditorBack = document.querySelector('#map-editor-back');
  const addHotseat = document.querySelector('#add-hotseat');
  const removeHotseat = document.querySelector('#remove-hotseat');
  const addLobbyCpu = document.querySelector('#add-lobby-cpu');
  const allLobbyCpu = document.querySelector('#all-lobby-cpu');
  let lobbyOrigin = 'multiplayer';
  const startLobbyMatch = document.querySelector('#start-lobby-match');
  let lobbyMode = 'hotseat';
  const cpuHumanFaction = document.querySelector('#cpu-human-faction');
  const cpuDifficultySelect = document.querySelector('#cpu-difficulty');
  const cpuFaction = () => cpuHumanFaction.value === '1' ? '2' : '1';
  let lobbyRoster = [];
  let lobbyDifficulties = [];
  let lobbyMap = null;
  let lobbyMapError = '';
  let standaloneEditor = null;




  multiplayerButton.addEventListener('click', () => { multiplayerStatus.textContent = ''; });
  document.querySelector('#play-cpu').addEventListener('click', () => {
    lobbyMode = 'cpu';
    cpuHumanFaction.value = '1';
    cpuDifficultySelect.value = 'normal';
    renderLobby();
    openMultiplayerScreen(hostLobby);
  });
  cpuHumanFaction.addEventListener('change', renderLobby);
  cpuDifficultySelect.addEventListener('change', renderLobby);
  document.querySelector('#host-room').addEventListener('click', () => openCustomBattleLobby('multiplayer'));
  document.querySelector('#play-custom-battle').addEventListener('click', () => openCustomBattleLobby('new-game'));
  document.querySelector('#host-back').addEventListener('click', () => {
    if (lobbyMode !== 'cpu' && lobbyOrigin === 'multiplayer') {
      openMultiplayerScreen(multiplayerHome);
      document.querySelector('#host-room').focus();
      return;
    }
    hostLobby.hidden = true;
    menu.hidden = false;
    main.classList.remove('show-multiplayer');
    openMenuSubmenu(document.querySelector('#game-mode-options').closest('.menu-group'));
    document.querySelector(lobbyMode === 'cpu' ? '#play-cpu' : '#play-custom-battle').focus();
  });
  addHotseat.addEventListener('click', () => appendLobbyController('Hotseat'));
  addLobbyCpu.addEventListener('click', () => appendLobbyController('CPU'));
  allLobbyCpu.addEventListener('click', fillLobbyWithCpu);
  removeHotseat.addEventListener('click', () => {
    if (lobbyMode !== 'hotseat' || lobbyRoster.length < 2) return;
    lobbyDifficulties.length = Math.min(lobbyDifficulties.length, lobbyRoster.length - 1);
    updateLobbyRoster(lobbyRoster.slice(0, -1));
  });
  lobbyPlayerCount.addEventListener('change', renderLobby);
  startLobbyMatch.addEventListener('click', () => {
    if (lobbyMode === 'cpu') {
      const map = { ...quickPlayMap, cpuFaction: cpuFaction(), cpuDifficulty: cpuDifficultySelect.value };
      requestMatchStart('Replace the current match with a new CPU preview match?', () => {
        hostLobby.hidden = true;
        main.classList.remove('show-multiplayer');
        loadBattleMap(map, 'Play against CPU');
        showBattlefield(false);
        resetBattlefield();
      });
      return;
    }
    if (!lobbyMap || startLobbyMatch.disabled) return;
    const { map, title } = lobbyMap;
    const controllers=Object.fromEntries(lobbyRoster.map((role,index)=>[String(index+1),role==='CPU'?cpuControllerForOption(lobbyDifficulties[index]??'normal'):{type:'human'}]));
    const customMap={...map,controllers,customPreset:map===hotseatMap?'hotseat':'generated'};
    requestMatchStart('Replace the current match with a new Custom Battle?', () => {
      hostLobby.hidden = true;
      main.classList.remove('show-multiplayer');
      loadBattleMap(customMap, `Custom Battle · ${title}`);
      showBattlefield(false);
      resetBattlefield();
    });
  });
  let onlineController;

  document.querySelector('#open-online-quick').addEventListener('click', () => openOnline('host', '', 'quick'));
  document.querySelector('#open-host-online').addEventListener('click', () => openOnline('host'));
  document.querySelector('#open-join-room').addEventListener('click', () => openOnline('guest'));
  const invitationCode = new URL(location.href).searchParams.get('join');
  // Invitation handling starts after the opening cinematic.





  mapForm.elements.generatorVersion.addEventListener('change', updateMapControls);
  mapEditorButton.addEventListener('click', () => {
    menu.hidden = true;
    openMapEditor();
    if (!plannedMap) planMap();
  });
  editLobbyMap.addEventListener('click', () => {
    if (lobbyMode !== 'hotseat') return;
    standaloneEditor = {
      fields: Object.fromEntries(new FormData(mapForm)),
      map: plannedMap,
      makerHistory: makerHistory.splice(0),
      visibleQuadrants,
      progress: mapProgress.textContent,
      checks: mapChecks.textContent,
      canAdd: !addQuadrant.disabled,
      canPlay: !playGenerated.disabled,
    };
    const fields = mapForm.elements;
    mapForm.reset();
    updateMapControls();
    fields.seed.setCustomValidity('');
    fields.players.value = String(lobbyRoster.length);
    fields.players.disabled = true;
    mapEditorBack.textContent = 'Cancel';
    playGenerated.textContent = 'Use Map';
    hostLobby.hidden = true;
    main.classList.remove('show-multiplayer');
    openMapEditor();
    if (lobbyMap?.map.quadrants) {
      plannedMap = lobbyMap.map;
      visibleQuadrants = plannedMap.players;
      fields.battlefieldName.value = lobbyMap.name;
      fields.generatorVersion.value = String(plannedMap.generatorVersion ?? 8);
      updateMapControls();
      for (const key of ['seed', 'forest', 'hills', 'flow', 'roads']) {
        fields[key].value = plannedMap.requestedTerrain?.[key] ?? plannedMap[key] ?? 'on';
      }
      showMapPlan();
    } else {
      planMap();
    }
  });


  mapEditorBack.addEventListener('click', () => {
    mapEditor.hidden = true;
    main.classList.remove('show-map-editor');
    if (standaloneEditor) {
      returnToLobby();
      return;
    }
    menu.hidden = false;
    mapEditorButton.focus();
  });
  mapForm.elements.seed.addEventListener('input', () => mapForm.elements.seed.setCustomValidity(''));
  mapForm.addEventListener('input', event => {
    if (event.target.name === 'battlefieldName' || !plannedMap) return;
    if (plannedMap.slots && event.target.name === 'players') {
      newMakerMap();
      return;
    }
    addQuadrant.disabled = playGenerated.disabled = true;
    mapChecks.textContent = 'Select Generate map to apply the new settings.';
  });
  mapForm.addEventListener('submit', event => {
    event.preventDefault();
    planMap();
  });
  document.querySelector('#random-map-seed').addEventListener('click', () => {
    mapForm.elements.seed.value = crypto.getRandomValues(new Uint32Array(1))[0].toString(36);
    mapForm.elements.seed.setCustomValidity('');
    planMap();
  });
  addQuadrant.addEventListener('click', () => {
    if (!plannedMap || visibleQuadrants >= plannedMap.players) return;
    visibleQuadrants++;
    showMapPlan();
    if (addQuadrant.disabled) playGenerated.focus();
  });

  playGenerated.addEventListener('click', () => {
    if (!plannedMap || visibleQuadrants !== plannedMap.players) return;
    const map = plannedMap;
    const title = mapForm.elements.battlefieldName.value.trim() || `Battlefield · ${map.seed}`;
    if (standaloneEditor) {
      lobbyMap = { map, title, name: mapForm.elements.battlefieldName.value };
      mapEditorBack.click();
      return;
    }
    requestMatchStart('Replace the current match with a new match on this map?', () => {
      loadBattleMap(map, title);
      mapEditor.hidden = true;
      main.classList.remove('show-map-editor');
      showBattlefield(false);
      resetBattlefield();
    });
  });

  const law = document.querySelector('.law-screen');
  const lawButton = document.querySelector('#open-law');

  lawButton.addEventListener('click', () => {
    for (const value of law.querySelectorAll('[data-modifier]')) {
      const amount = savedModifiers[value.dataset.modifier];
      value.textContent = value.hasAttribute('data-signed') ? signedModifier(amount) : amount;
    }
    menu.hidden = true;
    law.hidden = false;
    main.classList.add('show-law');
    document.querySelector('#law-title').focus();
  });

  document.querySelector('#law-back').addEventListener('click', () => {
    law.hidden = true;
    menu.hidden = false;
    main.classList.remove('show-law');
    lawButton.focus();
  });

  const settings = document.querySelector('.settings');
  const settingsButton = document.querySelector('#open-settings');
  const modifierForm = document.querySelector('#modifier-settings');
  const modifierStatus = document.querySelector('#modifier-status');
  const modifierGroupList = document.querySelector('#modifier-groups');

  for (const [name, fields] of modifierGroups) {
    const group = document.createElement('fieldset');
    const legend = document.createElement('legend');
    legend.textContent = name;
    const grid = document.createElement('div');
    grid.className = 'settings-fields';
    for (const [key, title, defaultValue, min = 0, max = 20, step = 1] of fields) {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.name = key;
      if (typeof defaultValue === 'boolean') {
        input.type = 'checkbox';
        input.setAttribute('role', 'switch');
        label.className = 'settings-toggle';
        label.append(input, title);
      } else {
        input.type = 'number';
        input.min = min;
        input.max = max;
        input.step = step;
        input.required = true;
        label.append(title, input);
      }
      grid.append(label);
    }
    group.append(legend, grid);
    const panel = document.createElement('div');
    panel.append(group);
    modifierGroupList.append(panel);
  }


  const cpuGprForm=document.querySelector('#cpu-gpr-settings');
  const cpuGprStatus=document.querySelector('#cpu-gpr-status');
  const cpuGprList=document.querySelector('#cpu-gpr-groups');
  for(const [name,fields] of cpuGprGroups){
    const group=document.createElement('fieldset'),legend=document.createElement('legend'),grid=document.createElement('div');
    legend.textContent=name;grid.className='settings-fields';
    for(const [key,title,fallback,min,max] of fields){
      const label=document.createElement('label'),input=document.createElement('input');
      input.name=key;
      if(typeof fallback==='boolean'){
        input.type='checkbox';input.setAttribute('role','switch');label.className='settings-toggle';
        if(key==='resupply'||key==='raid')input.disabled=true;
        label.append(input,title);
      }else{
        input.type='number';input.min=min;input.max=max;input.step=1;input.required=true;
        if(key==='supportUnits'||key==='supportDistance')input.disabled=true;
        label.append(title,input);
      }
      grid.append(label);
    }
    group.append(legend,grid);cpuGprList.append(group);
  }
  document.querySelector('#reset-cpu-gpr').addEventListener('click',()=>{
    if (!confirm('Restore CPU defaults? Save to apply them.')) return;
    fillCpuGprForm(cpuGprDefaults);cpuGprStatus.textContent='Defaults restored in the form. Select Save CPU settings to apply.';
  });
  cpuGprForm.addEventListener('input',()=>{cpuGprStatus.textContent='';});
  cpuGprForm.addEventListener('submit',event=>{
    event.preventDefault();if(!cpuGprForm.reportValidity())return;
    savedCpuGpr=normaliseCpuGpr(Object.fromEntries(cpuGprFields.map(([key])=>{
      const input=cpuGprForm.elements.namedItem(key);
      return [key,input.type==='checkbox'?input.checked:input.valueAsNumber];
    })));
    // Queue changes for the current local CPU battle's next faction turn.
    if(hasCpuControllers()&&!isTestingMatch()&&!onlineMatch){matchCpuGpr={...savedCpuGpr};persistBattle();}
    try{localStorage.setItem(cpuGprStorageKey,JSON.stringify(savedCpuGpr));cpuGprStatus.textContent='Saved. Applies to new/reset matches and the next turn of the current CPU match.';}
    catch{cpuGprStatus.textContent='Saved for this session; browser storage unavailable.';}
  });
  initialiseSettingsNavigation();

  document.querySelector('#reset-modifiers').addEventListener('click', () => {
    if (!confirm('Restore defaults across all Game Settings tabs? Save to apply them.')) return;
    fillModifierForm(defaultModifiers);
    modifierStatus.textContent = 'Defaults restored in the form. Select Save changes to apply them.';
  });

  modifierForm.addEventListener('input', () => { modifierStatus.textContent = ''; });

  modifierForm.addEventListener('submit', event => {
    event.preventDefault();
    if (!modifierForm.reportValidity()) return;
    savedModifiers = Object.fromEntries(modifierFields.map(([key]) => {
      const input = modifierForm.elements.namedItem(key);
      return [key, input.type === 'checkbox' ? input.checked : input.valueAsNumber];
    }));
    try {
      localStorage.setItem(modifierStorageKey, JSON.stringify({ ...savedModifiers, version: modifierStorageVersion }));
      modifierStatus.textContent = 'Saved for new and reset matches.';
    } catch {
      modifierStatus.textContent = 'Saved for this session. Browser storage is unavailable.';
    }
  });

  const catalog = document.querySelector('.catalog');
  const catalogButton = document.querySelector('#historical-unit');
  const cardForm = catalog.querySelector('form');
  const catalogStatus = catalog.querySelector('.catalog-status');
  const eraNames = [
    'Antiquity Era', 'Classical Era', 'Medieval Era',
    'Gunpowder Era', 'Great War Era', 'Modern Era',
  ];
  const cardStorageKey = 'historical-unit-cards';
  const starterCards = {
    'Antiquity Era': ['Levy Spearman'],
    'Classical Era': ['Companion Cavalry', 'Legionnaire', 'Hoplites'],
  };
  const toggleStorageKey = 'historical-unit-disabled-cards';
  let disabledCards = new Set();
  let addedCards = [];

  try {
    const stored = JSON.parse(localStorage.getItem(toggleStorageKey) || '[]');
    if (Array.isArray(stored)) disabledCards = new Set(stored);
  } catch {
    // Toggle settings remain available for the current page.
  }

  try {
    const stored = JSON.parse(localStorage.getItem(cardStorageKey) || '[]');
    if (Array.isArray(stored)) {
      addedCards = stored.filter(card => eraNames.includes(card?.era) &&
        typeof card.name === 'string' && card.name.trim() && card.name.length <= 70);
    }
  } catch {
    // The catalog still works for the current page when browser storage is unavailable.
  }

  const peasantLevyStats = {
    unitName: 'Peasant Levy',
    attack: '0',
    range: '0',
    armor: '2',
    abilities: 'Redeploys for 1 VP at any Lap Bonus. The usual 1 Supply per batch applies.',
  };
  const cavalryStats = {
    attack: '2',
    armor: '3',
    movementBonus: '1',
    abilities: 'Hammer and Anvil: Gains extra Attack when flanking on an initial Charge or Chain Charge. Set the bonus in Settings.',
  };
  const legionaryStats = {
    unitName: 'Legionary',
    attack: '3',
    armor: '5',
    abilities: 'Manipular Flexibility: This unit can move through friendly Legionaries while following normal movement rules.',
  };
  const hopliteStats = {
    attack: '3',
    armor: '3',
    abilities: 'Gains Armour for each orthogonally adjacent friendly Hoplite. The bonus and cap are set in Settings.',
  };
  const statsStorageKey = 'historical-unit-stats';
  const cardStats = new Map();
  try {
    for (const [key, stats] of JSON.parse(localStorage.getItem(statsStorageKey) || '[]')) {
      if (stats && typeof stats.unitName === 'string') {
        cardStats.set(key, stats);
      }
    }
  } catch {
    // Stats can still be edited for the current page.
  }

  const editor = document.querySelector('#card-editor');
  const statsForm = editor.querySelector('form');
  const statFields = [
    ['attack', 'Attack'], ['range', 'Range'], ['armor', 'Armor'], ['movementBonus', 'Movement Bonus'],
    ['abilities', 'Abilities'],
  ];
  let editingKey;


  statsForm.elements.unitName.addEventListener('input', event => event.target.setCustomValidity(''));
  document.querySelector('#cancel-card-edit').addEventListener('click', () => editor.close());
  statsForm.addEventListener('submit', event => {
    event.preventDefault();
    const stats = Object.fromEntries(new FormData(statsForm));
    stats.unitName = stats.unitName.trim();
    if (!stats.unitName) {
      statsForm.elements.unitName.setCustomValidity('Enter a unit name.');
      statsForm.reportValidity();
      return;
    }

    cardStats.set(editingKey, stats);
    catalogStatus.textContent = `Saved stats for ${stats.unitName}.`;
    try {
      localStorage.setItem(statsStorageKey, JSON.stringify([...cardStats]));
    } catch {
      catalogStatus.textContent += ' These changes last until the page is reloaded.';
    }
    editor.close();
    renderCards();
    catalog.querySelector(`[data-card-key="${CSS.escape(editingKey)}"]`).focus();
  });










  reviewArmies.addEventListener('click', () => {
    if (!deploying || armyPhase !== 'preview' || armyDialog.open) return;
    armyPool = availableUnitCards();
    reviewArmies.hidden = true;
    showArmyHandoff();
  });
  armyDialog.addEventListener('cancel', event => event.preventDefault());
  armyNext.addEventListener('click', () => {
    if (!deploying || !armyDialog.open) return;
    if (armyPhase === 'handoff') {
      armyPhase = 'selection';
      renderArmySelection();
    } else if (armyPhase === 'selection' && armyDraftIsLegal()) {
      armies.set(armyFaction, armyDraft);
      if (armies.size === controls.size) revealArmies();
      else showArmyHandoff();
    } else if (armyPhase === 'reveal' && armies.size === controls.size) {
      armyDialog.close();
      armyBody.replaceChildren();
      armyPhase = null;
      document.querySelector('#unit-help').textContent = 'Select a unit card and place your revealed army in the marked deployment zone.';
      awardDeploymentOverflow();
      loadDeploymentRoster();
      deployCpuFactions();
      controls.get(deploymentFaction())?.tokenRow.querySelector('button:enabled')?.focus();
    }
  });




  for (const era of eraNames) {
    cardForm.elements.era.add(new Option(era, era));
  }
  renderCards();

  const nameInput = cardForm.elements.unitName;
  nameInput.addEventListener('input', () => nameInput.setCustomValidity(''));
  cardForm.addEventListener('submit', event => {
    event.preventDefault();
    const name = nameInput.value.trim();
    if (!name) {
      nameInput.setCustomValidity('Enter a unit name.');
      nameInput.reportValidity();
      return;
    }
    const era = cardForm.elements.era.value;
    addedCards.push({ era, name });
    catalog.dataset.category = era;
    catalog.dataset.page = Math.floor((getEraCards(era).length - 1) / 6);
    renderCards();
    catalogStatus.textContent = `Added ${name} to ${era}.`;
    try {
      localStorage.setItem(cardStorageKey, JSON.stringify(addedCards));
    } catch {
      catalogStatus.textContent += ' This card is available until you leave or reload the page.';
    }
    nameInput.value = '';
    nameInput.focus();
  });

  catalogButton.addEventListener('click', () => {
    menu.hidden = true;
    catalog.hidden = false;
    main.classList.add('show-catalog');
    document.querySelector('#catalog-title').focus();
  });

  document.querySelector('#catalog-back').addEventListener('click', () => {
    catalog.hidden = true;
    menu.hidden = false;
    main.classList.remove('show-catalog');
    catalogButton.focus();
  });

  // Build 1.1.4.31 — local saved games, transactional storage and session recovery.
  const saveUI = document.querySelector('#save-dialog');
  const saveBody = document.querySelector('#save-dialog-body');
  const saveFooter = document.querySelector('#save-dialog-footer');
  const manualMenu = document.querySelector('#load-match');
  const manualLoad = document.querySelector('#load-battle');
  const manualSave = document.querySelector('#save-match');
  const screenKey = 'historical-tactica.last-screen.v1';
  const journalKey = 'historical-tactica.pending-save.v1';
  const writerId = TacticaSaves.uid();
  let saveIdentity = null, saveRevision = 0, saveCreatedAt = null, lastSavedState = null;
  let restoringMatch = false, saveWarningShown = false, storageConflict = false;
  let saveDB = null, autoEntry = null, backupEntry = null, saveReady = false, uiBusy = false;
  let writeQueue = Promise.resolve(), writerSequence = 0, activeFinish = null;
  const notices = [], suppressedClose = new WeakMap();
  const gameplayDialogs = [document.querySelector('#spectator-preparation-dialog'),armyDialog,seasonDialog,badHarvestDialog,battleDialog,baseAttackDialog,villageSupplyDialog,finishModeDialog,replaceMatchDialog];

  saveUI.addEventListener('cancel',cancelSaveDialog);



  manualSave.addEventListener('click',()=>runSaveUI(showManualSave));
  manualMenu.addEventListener('click',()=>runSaveUI(showSaveLibrary));
  manualLoad.addEventListener('click',()=>runSaveUI(showSaveLibrary));
  document.addEventListener('close',saveAfterDialogClose,true);
  window.addEventListener('click',saveAfterInput);
  window.addEventListener('keydown',saveAfterInput);
  window.addEventListener('pagehide',saveBeforePageHide);
  document.addEventListener('visibilitychange',saveOnVisibilityChange);
  document.addEventListener('click',guardSaveInterfaceInput,true);
  for (const type of ['click','keydown']) window.addEventListener(type,event=>{
    if (!event.isTrusted || !vrWalkingActive()) return;
    if (type==='keydown' && !['Enter',' ','Escape'].includes(event.key)) return;
    if (event.target.closest('.board-screen, dialog') && (onlineActionFrom(event.target) || event.target.closest('#reset-battlefield') || type==='keydown' && event.key==='Escape')) {
      event.preventDefault(); event.stopImmediatePropagation();
    }
  },true);

  // Online clients submit named inputs. Only the host runs the existing game
  // handlers. The guest renders the validated state from the same snapshot codec
  // used by the local save system.
  document.querySelector('#blessing-pray').addEventListener('click',prayForBlessing);
  document.querySelector('#blessing-sacrifice').addEventListener('click',offerBlessingSacrifice);
  const onlineButtons = new Set([
    'spring-roll', 'spring-resupply', 'season-next', 'acknowledge-bad-harvest',
    'march-action', 'attack-action', 'supply-action', 'forced-march-action', 'charge-action', 'barter-action',
    'toggle-movement-bonus', 'operation-reset', 'operation-cancel',
    'operation-finish', 'confirm-finish-mode', 'end-attack', 'finish-charge',
    'cancel-charge', 'continue-charge', 'end-charge-turn', 'skip-advance',
    'occupy-structure', 'commit-base-attack', 'roll-attacker', 'roll-defender', 'blessing-pray', 'blessing-sacrifice',
    'combat-reinforcement', 'attack-dice-minus', 'attack-dice-plus', 'attack-dice-max', 'resolve-battle', 'reveal-battle',
    'continue-battle', 'cancel-battle', 'end-attack-in-battle', 'auto-battle',
  ]);
  const onlineDialogs = [armyDialog, badHarvestDialog, battleDialog, villageSupplyDialog, baseAttackDialog, finishModeDialog, seasonDialog];
  const onlineStatus = document.querySelector('#online-battle-status');
  const onlineMessage = document.querySelector('#online-battle-message');
  const onlineShow = document.querySelector('#online-show-decision');
  const onlineInspection = document.querySelector('#online-unit-info');
  const onlineConfirmDialogs = [villageSupplyDialog, baseAttackDialog, finishModeDialog];
  const onlineDecision = () => onlineDialogs.find(dialog => dialog.open);
  const onlineFactionForDecision = () => deploying && onlineMatch?.session.mode === 'lobby' ? onlineDeploymentOwner() : battleDialog.open && battle?.phase === 'defender'
    ? battle.defender.dataset.faction : activeFaction;











  for (const dialog of onlineDialogs) {
    const view = document.createElement('button');
    view.type = 'button';
    view.dataset.onlineViewBoard = '';
    view.textContent = 'View battlefield';
    view.hidden = true;
    view.addEventListener('click', () => {
      if (!onlineMatch) return;
      onlineMatch.minimized = true;
      syncOnlineView();
      onlineShow.focus();
    });
    dialog.append(view);
  }
  onlineShow.addEventListener('click', () => {
    if (!onlineMatch) return;
    onlineMatch.minimized = false;
    syncOnlineView();
    onlineDecision()?.querySelector('[data-online-view-board]').focus();
  });

  document.addEventListener('click', event => {
    const game = onlineMatch;
    if (!game || game.replaying) return;
    const action = onlineActionFrom(event.target);
    const marker = event.target.closest('.unit');
    if (marker && table.contains(marker)) {
      onlineInspection.textContent = describeBattleUnit(marker);
    }
    if (action) {
      if (!suppressCameraClick || event.detail === 0) sendOnlineAction(action);
      suppressCameraClick = false;
    }
    if (action || event.target.closest('#reset-battlefield,#save-match,#load-battle,#auto-battle')) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);

  document.addEventListener('keydown', event => {
    if (!onlineMatch || onlineMatch.replaying) return;
    if (event.key === 'Escape' && event.target.closest('.board-screen, dialog')) {
      event.preventDefault();
      event.stopImmediatePropagation();
    } else if (['Enter', ' '].includes(event.key) && event.target.matches('.board td.in-range, .board td.attack-target')) {
      event.preventDefault();
      event.stopImmediatePropagation();
      sendOnlineAction(onlineActionFrom(event.target));
    }
  }, true);

  // Local map controls deliberately do not participate in the match codec.
  let mapLayout = { top: false, left: false }, mapFocus = false, beforeMapFocus = null;
  try { const raw = JSON.parse(localStorage.getItem('tactica.map-layout.v1')); if (raw) mapLayout = {top:raw.top===true,left:raw.left===true}; } catch {}
  for (const [id,key] of [['toggle-top-panel','top'],['toggle-left-panel','left']]) document.getElementById(id).addEventListener('click', () => {
    mapLayout[key] = !mapLayout[key]; applyMapView(); saveMapLayout();
  });
  document.querySelector('#map-focus').addEventListener('click', () => {
    if (!mapFocus) { beforeMapFocus = {...mapLayout}; mapLayout = {top:true,left:true}; mapFocus = true; }
    else { mapFocus = false; mapLayout = beforeMapFocus || {top:false,left:false}; }
    applyMapView();
  });

  // Keep original instruction nodes intact: existing dynamic updates still target
  // their IDs. Only explanatory copy is collapsed; statuses and warnings remain.
  const infoWrappers = [];
  for (const node of document.querySelectorAll('#unit-help,#command-instructions,#chain-charge-cost,.victory-track-note,.battle-context:not(#battle-resources),#attack-controls > p,#hotseat-help,#online-lobby-only,#online-quick-help')) {
    const wrapper = document.createElement('div'), button = document.createElement('button');
    wrapper.className = 'patch-info-wrap' + (node.id === 'unit-help' ? ' unit-help-wrap' : '');
    button.type = 'button'; button.className = 'patch-info-button'; button.textContent = 'ⓘ'; button.setAttribute('aria-label','Show instructions'); button.setAttribute('aria-expanded','false');
    node.before(wrapper); wrapper.append(button,node); node.classList.add('patch-info-text');
    if (node.hidden) wrapper.hidden = true;
    new MutationObserver(() => { wrapper.hidden = node.hidden; }).observe(node,{attributes:true,attributeFilter:['hidden']});
    button.addEventListener('click', () => { const open = !wrapper.hasAttribute('data-info-open'); closeInfo(); wrapper.toggleAttribute('data-info-open',open); button.setAttribute('aria-expanded',String(open)); });
    infoWrappers.push(wrapper);
  }
  document.addEventListener('click', event => { if (!event.target.closest('.patch-info-wrap')) closeInfo(); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') closeInfo(); });
  applyMapView();







  // Shared Anchor System: formation rules describe tactical differences.
  // Existing saved formation records remain authoritative; no new saved state.
  const anchorFormationRules = {
    frontline: { unitMatches: unit=>isCombatant(unit)&&!cpuIsHoplite(unit), baseMovementAllowance:1, garrisonResponseAllowance:5, usesTravelAllowance:true },
    phalanx: { unitMatches: unit=>cpuIsHoplite(unit), baseMovementAllowance:1, garrisonResponseAllowance:1, usesTravelAllowance:false }
  };













  const cpuSpeed = document.querySelector('#cpu-speed');
  const cpuSpeedFactors = {instant:0,fast:0.5,normal:1,slow:2,'very-slow':3};
  const cpuNormalTileMs = 1000;
  const cpuTileDelay = () => cpuNormalTileMs * cpuSpeedFactors[cpuSpeed.value];
  const cpuSkipResult = document.querySelector('#cpu-skip-result');
  let playerCpuSpeed = 'normal';
  try {
    const saved = localStorage.getItem('tactica.cpu-speed');
    if (Object.hasOwn(cpuSpeedFactors,saved)) playerCpuSpeed=saved;
  } catch {}
  cpuSpeed.value=playerCpuSpeed;
  let cpuPreviousSpeed=cpuSpeed.value;
  cpuSpeed.addEventListener('change', () => setCpuPresentationSpeed(cpuSpeed.value));
  cpuSkipResult.addEventListener('click', () => {
    if (isCpuSpectatorMatch()) setCpuPresentationSpeed('instant');
  });


























































  let cpuTurnState=null,cpuPlan=null,cpuNextAt=0,cpuPhase=null,cpuVisual=null,cpuLastTileAt=null,cpuAwaitingSummerEnd=false;


  // Keep inspection, camera, saves and navigation available; prevent humans
  // from submitting gameplay commands on the CPU's behalf.
  document.addEventListener('click', event => {
    if (!event.isTrusted || !isCpuTurn()) return;
    if (battle?.phase==='complete' && battleDialog.open && event.target.closest('#continue-battle')) return;
    if (onlineActionFrom(event.target) || event.target.closest('#reset-battlefield')) {
      event.preventDefault(); event.stopImmediatePropagation();
    }
  },true);
  document.addEventListener('keydown', event => {
    if (!isCpuTurn() || !['Escape','Enter',' '].includes(event.key)) return;
    if (event.target.closest('#cpu-speed,#spectator-controls,.gameplay-menu-button,#open-pause-menu,#open-pause-menu-testing')) return;
    if (battle?.phase==='complete' && battleDialog.open && event.key!=='Escape' && event.target.closest('#continue-battle')) return;
    if (event.target.closest('#season-dialog,#bad-harvest-dialog,#battle-dialog,#base-attack-dialog,#village-supply-dialog,#finish-mode-dialog') ||
        event.target.closest('.board-screen') && (event.key === 'Escape' || onlineActionFrom(event.target))) {
      event.preventDefault(); event.stopImmediatePropagation();
    }
  },true);
  document.addEventListener('cancel', event => {
    if (isCpuTurn() && [seasonDialog,badHarvestDialog,battleDialog,baseAttackDialog,villageSupplyDialog,finishModeDialog].includes(event.target)) {
      event.preventDefault(); event.stopImmediatePropagation();
    }
  },true);
  // The tick reads current state instead of retaining stale unit references
  // across a refresh, load, return to menu, or a new match.
  // Execution-only safety state: never encoded into saves.
  const cpuWatchdog={turnState:null,failedAttempts:0,recoveryAttempts:0,failedPlans:new Set(),paused:false,diagnostics:[],rollingSince:null};
  const cpuExecutionTimer = setInterval(runCpuExecutionBatch,50);
  const pauseMenuDialog=document.querySelector('#pause-menu-dialog');
  const displaySettingsDialog=document.querySelector('#display-settings');
  document.querySelector('#spectator-begin').addEventListener('click',confirmSpectatorPreparation);
  document.querySelector('#spectator-preparation-dialog').addEventListener('cancel',event=>event.preventDefault());
  initialisePauseMenu();
  initialiseSpectatorToolbar();
  for(const type of ['click','keydown','submit','cancel'])
    window.addEventListener(type,guardPausedGameplayInput,true);

  async function playOpeningIfAvailable() {
    const styles = document.getElementById('additional-styles');
    const script = document.getElementById('opening-script');
    const applyStyles = () => { styles.media = 'all'; };
    if (styles.sheet) applyStyles();
    else styles.addEventListener('load', applyStyles, {once:true});

    // Bound only the asset wait. The player controls a running intro, including Skip.
    if (!styles.sheet || !window.TacticaIntro) {
      await new Promise(done => {
        const timeout = setTimeout(done, 2000);
        const check = () => {
          if (styles.sheet && window.TacticaIntro) { clearTimeout(timeout); done(); }
        };
        styles.addEventListener('load', check, {once:true});
        script.addEventListener('load', check, {once:true});
      });
    }
    if (styles.sheet && window.TacticaIntro) await window.TacticaIntro.start();
  }

  playOpeningIfAvailable().catch(error => {
    console.warn('Opening cinematic unavailable.', error);
    const stage = document.getElementById('opening-cinematic');
    if (stage) stage.hidden = true;
    document.documentElement.classList.remove('intro-active');
    main.inert = false;
  }).then(() => {
    if (invitationCode) openOnline('guest', invitationCode);
    return initialiseSaves().then(initialiseReleaseUpdates);
  });

