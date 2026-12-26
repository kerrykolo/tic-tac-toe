// Layout preferences are independent of the match and its camera state.
const battlefieldHud = (() => {
  const screen = document.querySelector('.board-screen');
  const settings = document.querySelector('#hud-settings');
  const layoutToggle = document.querySelector('#hud-layout-toggle');
  const presetSelect = document.querySelector('#hud-preset');
  const reset = document.querySelector('#hud-reset-layout');
  const victory = document.querySelector('#victory-details');
  const victoryRegion = victory.parentElement;
  const viewport = screen.querySelector('.battlefield-viewport');
  const portrait = window.matchMedia('(max-width: 760px) and (orientation: portrait)');
  const sidebar = screen.querySelector('.battlefield-sidebar');
  const battlefield = screen.querySelector('.battlefield-main');
  const title = screen.querySelector('#board-title');
  const seasons = screen.querySelector('#season-indicator');
  const command = screen.querySelector('#command-panel');
  const commandBody = screen.querySelector('#hud-command-body');
  const commandFooter = screen.querySelector('.hud-command-footer');
  const info = screen.querySelector('#command-info-toggle');
  const commandStatus = screen.querySelector('#portrait-command-status');
  const help = screen.querySelector('#unit-help');
  const frame = viewport.parentElement;
  const factions = screen.querySelector('.faction-panels');
  const tracker = victory.querySelector('.victory-tracker');
  const portraitVictory = screen.querySelector('#portrait-victory');
  const standings = screen.querySelector('#victory-standings');
  const portraitStandings = screen.querySelector('#portrait-standings');
  const scores = standings.querySelector('.victory-scores');
  const proportionalTop = screen.querySelector('.proportional-top');
  const dockToggle = screen.querySelector('#hud-dock-toggle');
  const desktop = window.matchMedia('(min-width: 1000px) and (min-height: 600px) and (pointer: fine)');
  const mobile = window.matchMedia('(min-width: 320px) and (min-height: 300px) and (pointer: coarse)');
  const phase = document.createElement('div');
  phase.className = 'proportional-phase';
  phase.hidden = true;
  sidebar.append(phase);
  const liveRegions = [
    screen.querySelector('.battlefield-brand'),
    screen.querySelector('.hud-faction-region'),
    victoryRegion, standings, screen.querySelector('#victory-result'),
    screen.querySelector('#online-battle-status')
  ];
  // Anchors restore the exact original DOM order for deployment, portrait and legacy modes.
  const homes = new Map(liveRegions.map(node => {
    const anchor = document.createComment('HUD original position');
    node.before(anchor);
    return [node, anchor];
  }));
  const mobileInfo = document.createElement('button');
  mobileInfo.type = 'button';
  mobileInfo.textContent = 'Battle info';
  mobileInfo.hidden = true;
  mobileInfo.className = 'mobile-hud-info';
  mobileInfo.setAttribute('aria-expanded', 'false');
  frame.querySelector('.camera-controls').append(mobileInfo);
  const closeMobileInfo = () => {
    screen.removeAttribute('data-mobile-info');
    mobileInfo.setAttribute('aria-expanded', 'false');
  };
  mobileInfo.addEventListener('click', () => {
    closePhoneMore();
    mobileInfo.setAttribute('aria-expanded', String(screen.toggleAttribute('data-mobile-info')));
  });
  // Phone presentation reuses the live controls and restores their original homes.
  const phone = window.matchMedia('(pointer: coarse), (any-pointer: coarse) and (max-width: 950px)');
  const cameraControls = frame.querySelector('.camera-controls');
  const menuControl = screen.querySelector('#open-pause-menu');
  const fullscreenControl = screen.querySelector('#camera-fullscreen');
  const cameraStatus = screen.querySelector('#camera-status');
  const pauseActions = document.querySelector('#pause-menu-dialog .pause-menu-actions');
  const phoneUnitActions = screen.querySelector('.unit-actions');
  const phoneHomes = new Map([cameraControls, menuControl, phoneUnitActions, fullscreenControl, cameraStatus].map(node => {
    const anchor = document.createComment('Phone HUD home');
    node.before(anchor);
    return [node, anchor];
  }));
  // The existing Info button exposes secondary live controls without changing map geometry.
  const phoneInfoNodes = [screen.querySelector('#unit-card-info'), screen.querySelector('#selected-unit-card'),
    screen.querySelector('#unit-garrison-status'), screen.querySelector('#unit-flanked'),
    screen.querySelector('#unit-armour')];
  // Presentation-only allocation of existing controls. No proxy gameplay handlers.
  const phoneGroups = ['operation-controls','attack-controls','charge-controls','movement-controls','chain-charge-prompt'].map(id => screen.querySelector('#'+id));
  const phoneGroupHomes = new Map(phoneGroups.map(node => {
    const anchor = document.createComment('Phone operation home');
    node.before(anchor);
    return [node, anchor];
  }));
  const phoneDetailRow = phoneUnitActions.querySelector('.unit-resource-row');
  const phoneSecondary = [phoneDetailRow,...phoneInfoNodes.filter(node => node !== phoneDetailRow.querySelector('button'))];
  const phoneDetails = document.createElement('div');
  phoneDetails.className = 'phone-unit-details';
  phoneDetails.hidden = true;
  const phoneInfoPanel = document.createElement('section');
  phoneInfoPanel.id = 'phone-battle-info';
  phoneInfoPanel.className = 'phone-battle-info';
  phoneInfoPanel.setAttribute('aria-label','Battle information');
  const phoneInfoRegions = [victoryRegion,screen.querySelector('#holdings-panel'),screen.querySelector('#turn-log'),liveRegions[5],screen.querySelector('#deployment-legend'),help];
  const reviewArmies = screen.querySelector('#review-armies');
  const reviewHome = document.createComment('Army review home');
  reviewArmies.before(reviewHome);
  const phoneInfoHomes = new Map(phoneInfoRegions.map(node => {
    const anchor = document.createComment('Phone information home');
    node.before(anchor);
    return [node,anchor];
  }));
  const phoneDetailHomes = new Map(phoneSecondary.map(node => {
    const anchor = document.createComment('Phone detail home');
    node.before(anchor);
    return [node, anchor];
  }));
  // Four stable slots, with an explicit overflow drawer for additional live actions.
  const phoneMore = document.createElement('button');
  phoneMore.type = 'button';
  phoneMore.textContent = 'More';
  phoneMore.className = 'phone-more';
  phoneMore.hidden = true;
  phoneMore.setAttribute('aria-expanded','false');
  const phoneEmpty = Array.from({length:4}, () => {
    const node = document.createElement('span');
    node.className = 'phone-empty';
    node.setAttribute('aria-hidden','true');
    node.hidden = true;
    return node;
  });
  function closePhoneMore() {
    screen.removeAttribute('data-phone-more');
    phoneMore.setAttribute('aria-expanded','false');
  }
  phoneMore.addEventListener('click', () => {
    closeMobileInfo();
    phoneMore.setAttribute('aria-expanded',String(screen.toggleAttribute('data-phone-more')));
  });
  const phonePriority = {
    'march-action':10,'attack-action':20,'barter-action':20,'supply-action':30,
    'forced-march-action':10,'charge-action':20,'operation-top-up':10,'operation-reset':20,
    'operation-cancel':30,'cancel-charge':30,'continue-charge':10,
    'toggle-movement-bonus':20,'operation-finish':40,'end-attack':40,
    'finish-charge':40,'end-charge-turn':40,'skip-advance':40
  };
  const phoneOverflow = document.createElement('div');
  phoneOverflow.id='phone-command-overflow';
  phoneOverflow.className='phone-command-overflow';
  phoneOverflow.setAttribute('aria-label','Additional commands');
  phoneMore.setAttribute('aria-controls',phoneOverflow.id);
  const phoneStatus = document.createElement('div');
  phoneStatus.className='phone-operation-status';
  phoneStatus.setAttribute('role','status');
  const phoneNetwork = document.createElement('div');
  phoneNetwork.className='phone-network-status';
  phoneNetwork.setAttribute('role','status');
  const phoneRoster = document.createElement('button');
  phoneRoster.type='button'; phoneRoster.textContent='Army'; phoneRoster.className='phone-roster';
  phoneRoster.addEventListener('click',()=>{
    closePhoneMore();
    const open=screen.toggleAttribute('data-mobile-info');
    mobileInfo.setAttribute('aria-expanded',String(open));
    if(open)factions.querySelector('.is-active .deployment-roster button:not(:disabled)')?.focus({preventScroll:true});
  });
  factions.addEventListener('click',event=>{
    if(screen.hasAttribute('data-phone-deployment')&&event.target.closest('.deployment-roster button:not(:disabled)')){
      // Leave the map uncovered so the selected source can be placed.
      closeMobileInfo();
    }
  });
  const phoneReady = document.createElement('button');
  phoneReady.type='button'; phoneReady.textContent='Ready'; phoneReady.className='primary phone-ready';
  phoneReady.addEventListener('click',()=>factions.querySelector('.is-active .ready:not([hidden]):not(:disabled)')?.click());
  let phoneCommandSignature = '';
  const overflowProxies = new Map();
  let overflowOrder = [];
  let phoneAllocationQueued=false;
  const phoneCompletion = {forcedMarch:['operation-finish'],combat:['skip-advance','end-attack'],charge:['skip-advance','end-charge-turn','finish-charge']};
  const compactCommandsActive = () => screen.hasAttribute('data-phone-hud') || screen.hasAttribute('data-compact-command');
  // Proxies dispatch synthetic clicks, so enforce the same ownership boundary
  // before forwarding rather than relying on the trusted document click guard.
  function compactActionAllowed(action) {
    if(screen.hidden || !action.isConnected || action.disabled || action.closest('[hidden],[aria-disabled="true"]')) return false;
    if(screen.hasAttribute('data-spectator') || (typeof isGamePaused==='function' && isGamePaused()) || (typeof isCpuTurn==='function' && isCpuTurn())) return false;
    if(typeof onlineMatch!=='undefined' && onlineMatch && typeof onlineActionFrom==='function'){
      const request=onlineActionFrom(action);
      if(request && (onlineMatch.disconnected || onlineMatch.pending || !onlineActionTarget(request,onlineMatch.faction))) return false;
    }
    return true;
  }
  // Keep game commands in their original homes for the engine and online guards.
  const portraitHud = document.createElement('div');
  portraitHud.className = 'portrait-play';
  portraitHud.innerHTML = `
    <nav aria-label="Battle shortcuts">
      <button data-view="Faction"><i>⚑</i><span>Faction</span></button>
      <button data-view="Military"><i>⚔</i><span>Military</span></button>
      <button data-view="Economy"><i>⚖</i><span>Economy</span></button>
      <button data-view="Menu"><i>☰</i><span>Menu</span></button>
    </nav>
    <section class="portrait-score" aria-label="Operational resources"></section>
    <section class="portrait-grid" aria-label="Commands">
      <button></button><button></button><button></button>
      <button data-view="More">More ⋯</button>
    </section>
    <section class="portrait-reserve" aria-label="Additional commands" hidden></section>
    <section class="portrait-unit" aria-label="Unit actions" hidden><button>March</button><button>Charge</button></section>
    <div class="portrait-prompt" role="status" hidden>Forced March · Select a friendly unit</div>
    <section class="portrait-report" hidden></section>`;
  screen.append(portraitHud);
  const part = selector => portraitHud.querySelector(selector);
  const report = part('.portrait-report');
  const reserve = part('.portrait-reserve');
  const grid = part('.portrait-grid');
  const unitPopup = part('.portrait-unit');
  const selectionPrompt = part('.portrait-prompt');
  let pendingCommand = '', pendingContext = null;
  let tacticalMode = '', tacticalContext = null, tacticalCommitted = false;
  function enterTacticalMode(command) {
    if (!tacticalMode) lockTacticalCamera();
    else if (tacticalMode !== command) fitTacticalCameraWidth();
    tacticalMode = command; tacticalContext = modeContext(); tacticalCommitted = false;
    screen.dataset.tacticalMode = command;
    prepareCommand(command);
  }
  function exitTacticalMode(restore = true) {
    tacticalMode = ''; tacticalContext = null; tacticalCommitted = false;
    screen.removeAttribute('data-tactical-mode');
    prepareCommand();
    unlockTacticalCamera(restore);
  }
  let requestedMode = '', requestedContext = null, requestedAssaultContext = null;
  // Local presentation state must never be replayed as an online command.
  const onlineUnitFirst = () => Boolean(onlineMatch);
  const modeContext = () => ({map:matchMap,stats:turnStats,turn,faction:activeFaction,season});
  const sameModeContext = context => Boolean(context && context.map === matchMap && context.stats === turnStats && context.turn === turn && context.faction === activeFaction && context.season === season);
  const portraitModes = {'march-action':'march','attack-action':'attack','forced-march-action':'forcedMarch','charge-action':'charge'};
  const modeActions = {march:'march-action',attack:'attack-action',forcedMarch:'forced-march-action',charge:'charge-action'};
  const modeNames = {march:'March',attack:'Coordinate Assault',forcedMarch:'Forced March',charge:'Charge'};
  const modeDialog = document.createElement('dialog');
  modeDialog.id = 'portrait-mode-dialog';
  modeDialog.setAttribute('aria-labelledby','portrait-mode-title');
  modeDialog.setAttribute('aria-describedby','portrait-mode-message');
  modeDialog.innerHTML = '<h2 id="portrait-mode-title"></h2><p id="portrait-mode-message"></p><form method="dialog" class="battle-footer"><button value="cancel" autofocus>Cancel</button><button class="primary" value="confirm">Confirm</button></form>';
  // Like Coordinate Assault, dialog clicks do not reach outside-selection dismissal.
  modeDialog.addEventListener('click',event=>event.stopPropagation());
  screen.append(modeDialog);
  modeDialog.addEventListener('close',()=>{
    const command = requestedMode, context = requestedContext;
    requestedMode = ''; requestedContext = null;
    if (modeDialog.returnValue !== 'confirm' || !sameModeContext(context) || !screen.hasAttribute('data-portrait-play') || !canPrepare(command,controls.get(activeFaction))) return;
    if (selected) select(null);
    enterTacticalMode(command); setView(); refreshPortrait();
  });
  function explainMode(command) {
    requestedMode = command; requestedContext = modeContext();
    modeDialog.returnValue = '';
    modeDialog.querySelector('h2').textContent = modeNames[command];
    const cost = initialOperationSupply();
    modeDialog.querySelector('p').textContent = command === 'march' ? 'Select a friendly unit and choose a legal destination. Movement uses AP or the unit’s movement bonus.' : command === 'forcedMarch' ? `Select a friendly unit. Choose a legal destination to start Forced March for ${cost} Supply. Your remaining AP plus ${modifiers.forcedMarchBonus} bonus movement points become a shared pool. Finish the operation to end Summer.` : `Select an eligible combatant. Starting Charge costs ${cost} Supply and commits your faction to Charge. The first attack is included.`;
    modeDialog.showModal();
  }
  function eligibleAttacker(marker) {
    return !marker.disabled && canUseCombatAction('attack',marker) && attackTargets(marker,'attack').length > 0;
  }
  function eligibleModeUnit(command,marker) {
    if (!marker || marker.disabled || !table.contains(marker) || marker.dataset.faction !== activeFaction) return false;
    if (command === 'attack') return eligibleAttacker(marker);
    if (command === 'march') return canUseOperation('uncommitted') && !cpuGarrisonLocked(marker) &&
      (remainingAP > 0 || (turnStats?.movementBonusPools.get(marker) ?? 0) > 0);
    if (command !== 'forcedMarch' && command !== 'charge') return false;
    return canUseOperation('uncommitted') && controls.get(activeFaction).supply >= initialOperationSupply() &&
      !cpuGarrisonLocked(marker) && !isFlanked(marker) && !isEncircled(marker) &&
      (command !== 'charge' || isCombatant(marker));
  }
  function canPrepare(command,panel) {
    if (!panel || onlineUnitFirst() || moving || targeting || pendingAdvance || !compactActionAllowed(panel.end)) return false;
    return [...table.querySelectorAll('td > .unit')].some(marker=>eligibleModeUnit(command,marker));
  }
  function dismissModeRequests() {
    requestedMode = ''; requestedContext = null;
    if (modeDialog.open) modeDialog.close('cancel');
    if (requestedAssaultContext) {
      requestedAssaultContext = null;
      coordinateAssaultDialog.removeAttribute('data-select-attacker');
      if (coordinateAssaultDialog.open) coordinateAssaultDialog.close();
    }
  }
  function prepareCommand(command = '') {
    pendingCommand = command;
    pendingContext = command ? modeContext() : null;
    selectionPrompt.hidden = !command;
    screen.removeAttribute('data-select-command');
    for (const cell of table.querySelectorAll('.portrait-attacker')) cell.classList.remove('portrait-attacker');
    if (!command) return;
    screen.dataset.selectCommand = command;
    if (command === 'attack') {
      selectionPrompt.textContent = 'Coordinated Assault · Select an eligible attacker';
    } else selectionPrompt.textContent = `${modeNames[command]} · Select a friendly unit`;
    refreshTacticalHighlights(command);
  }
  function refreshTacticalHighlights(command = pendingCommand) {
    for (const cell of table.querySelectorAll('.portrait-attacker')) cell.classList.remove('portrait-attacker');
    screen.removeAttribute('data-tactical-highlight');
    if (onlineUnitFirst() || !isSummerOpen() || isCpuTurn() || battle || pendingAdvance) return;
    const mode = command || tacticalMode;
    if (!mode || (mode === 'attack' && !command)) return;
    if (mode !== 'attack' && !sameModeContext(tacticalContext)) return;
    for (const marker of table.querySelectorAll('td > .unit')) {
      if (marker.disabled || marker.dataset.faction !== activeFaction) continue;
      const eligible = summerMode === 'forcedMarch' && mode === 'forcedMarch'
        ? forcedMarchPoints > 0 && !isFlanked(marker) && !isEncircled(marker) && !cpuGarrisonLocked(marker)
        : summerMode === 'charge' && mode === 'charge' ? marker === chargeUnit
        : eligibleModeUnit(mode,marker);
      if (eligible) marker.closest('td').classList.add('portrait-attacker');
    }
    if (mode !== 'attack') screen.setAttribute('data-tactical-highlight','');
  }
  // Use the original command so confirmation and ownership checks still apply.
  viewport.addEventListener('click',event=>{
    const marker = event.target.closest('.unit');
    if (!marker || onlineUnitFirst() || !screen.hasAttribute('data-portrait-play')) return;
    if (!pendingCommand && tacticalMode === 'march' && sameModeContext(tacticalContext) &&
        selected === marker && !moving && !targeting && !pendingAdvance && eligibleModeUnit('march',marker)) prepareCommand('march');
    if (!pendingCommand || !sameModeContext(pendingContext)) return;
    const command = pendingCommand;
    const action = commandFooter.querySelector('#'+modeActions[command]);
    const reject = () => { selectionPrompt.textContent = `Cannot use ${modeNames[command]} · Choose another unit`; };
    if (selected !== marker || phoneUnitActions.hidden || !eligibleModeUnit(command,marker) || !available(action) ||
        (command === 'forcedMarch' && !canMove('forcedMarch'))) { reject(); return; }
    if (command === 'attack') {
      if (!compactActionAllowed(action)) { reject(); return; }
      dispatchConfirmedAssault();
    } else dispatchPortraitAction(action);
    // Clear the pending choice only when the original handler actually accepted it.
    const accepted = command === 'attack' ? targeting === 'attack' :
      command === 'charge' ? summerMode === 'charge' && chargeUnit === marker :
      moving === (command === 'march' ? 'AP' : 'forcedMarch');
    if (accepted) prepareCommand();
    else reject();
  });
  let currentView = '';
  function metric(label,value) {
    const line = document.createElement('div');
    const amount = document.createElement('b');
    amount.textContent = value;
    line.append(label,amount);
    return line;
  }
  function renderReport() {
    if (report.hidden) return;
    const scoring = settlementScoring();
    const heading = document.createElement('strong');
    heading.textContent = (currentView === 'Economy' ? 'Holdings & VP payouts' : currentView) + ' · Turn ' + turn;
    const cards = [heading];
    for (const [id,panel] of controls) {
      const holdings = scoring.get(id);
      const income = victoryIncome(id,panel.victoryPoints,scoring);
      const faction = document.createElement('h3');
      faction.textContent = 'Faction ' + String.fromCharCode(64+Number(id)) + (id === activeFaction ? ' · Active' : '');
      const name = scores.querySelector('[data-faction="'+id+'"]')?.firstElementChild;
      if (name) faction.style.color = getComputedStyle(name).color;
      cards.push(faction);
      if (currentView === 'Faction') {
        cards.push(metric('Victory points',panel.victoryPoints),metric('Winter VP','+'+income.total),
          metric('Lap bonus','+'+income.lapBonus));
      } else if (currentView === 'Military') {
        const count = table.querySelectorAll('td > .unit[data-faction="'+id+'"]').length;
        cards.push(metric('Units',count),metric('Garrisons',holdings.towns),metric('Kills',telemetryFaction(id)?.kills ?? '—'));
      } else {
        const details = document.createElement('details');
        details.dataset.owner = id;
        details.open = !!report.querySelector('details[open][data-owner="'+id+'"]');
        const summary = document.createElement('summary');
        const commerce = income.commerce ?? 0;
        const structureVP = income.total - income.lapBonus - commerce;
        const outpostVP = lastStandDefeated(id) ? 0 : income.scoringOutposts * modifiers.townVP;
        summary.textContent = 'Winter VP payout · +' + income.total + ' VP';
        cards.push(metric('Structure','+'+structureVP+' VP'),metric('Commerce','+'+commerce+' VP'),
          metric('Prestige Bonus','+'+income.lapBonus+' VP'),details);
        details.append(summary,metric('Towns',holdings.controlled-holdings.outposts),
          metric('Outposts',holdings.outposts),metric('Garrisons',holdings.towns),
          metric('Town VP','+'+(structureVP-outpostVP)),metric('Outpost VP','+'+outpostVP),
          metric('Commerce VP','+'+commerce),metric('Prestige Bonus','+'+income.lapBonus+' VP'));
      }
    }
    if (currentView === 'Faction') {
      const details = document.createElement('button');
      details.dataset.view = 'Details';
      details.textContent = 'Battle details & turn log';
      cards.push(details);
    }
    report.replaceChildren(...cards);
  }
  function setView(view = '') {
    currentView = view;
    unitPopup.hidden = !!view || pendingCommand || phoneUnitActions.hidden || summerMode === 'combat';
    reserve.hidden = view !== 'More';
    report.hidden = !['Faction','Military','Economy'].includes(view);
    if (view === 'Details') mobileInfo.click();
    else closeMobileInfo();
    for (const button of portraitHud.querySelectorAll('[data-view]'))
      button.setAttribute('aria-expanded',String(button.dataset.view === view));
    renderReport();
  }
  function available(action) {
    if (!action || action.disabled || action.hidden) return false;
    if (action.closest('#supply-options') && !onlineUnitFirst())
      return !phoneUnitActions.hidden && !action.closest('[aria-disabled="true"]') && compactActionAllowed(commandFooter.querySelector('#supply-action'));
    return compactActionAllowed(action);
  }
  portraitHud.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    const {view} = button.dataset;
    if (view) {
      const openingSupply = view === 'More' && currentView !== 'More' && grid.dataset.standard === 'true';
      if (openingSupply && onlineUnitFirst() && supplyOptions.hidden && available(supplyAction)) dispatchPortraitAction(supplyAction);
      setView(view === currentView || view === 'Menu' ? '' : view);
      if (view === 'Menu') menuControl.click();
      return;
    }
    const action = button.originalAction;
    if (!action || !screen.hasAttribute('data-portrait-play')) return;
    const command = portraitModes[action.id] || '';
    if (!onlineUnitFirst() && command && (pendingCommand === command || (tacticalMode === command && summerMode === 'uncommitted') || canPrepare(command,controls.get(activeFaction)))) {
      if (tacticalMode === command && summerMode === 'uncommitted') { if (selected) select(null); exitTacticalMode(); refreshPortrait(); return; }
      if (command === 'attack' && tacticalMode !== 'attack' && summerMode === 'uncommitted') {
        const context = requestedAssaultContext = modeContext();
        coordinateAssaultDialog.addEventListener('close',()=>{
          if (requestedAssaultContext === context) requestedAssaultContext = null;
        },{once:true});
        coordinateAssaultDialog.setAttribute('data-select-attacker','');
        coordinateAssaultDialog.showModal();
        return;
      }
      if (tacticalMode !== command && summerMode === 'uncommitted') { explainMode(command); return; }
      if (tacticalMode === command) exitTacticalMode();
      else enterTacticalMode(command);
      setView();
      refreshPortrait();
      return;
    }
    if (!available(action)) return;
    prepareCommand();
    if (tacticalMode && summerMode === 'uncommitted' && !command) exitTacticalMode();
    setView();
    dispatchPortraitAction(action);
  });
  function dispatchPortraitAction(action) {
    // Online supply options are opened by the authoritative supply-action input.
    if (!onlineUnitFirst() && action.closest('#supply-options[hidden]')) showSupplyOptions(true);
    if (compactActionAllowed(action)) action.click();
  }
  screen.addEventListener('pointerdown',event=>{
    if (currentView && viewport.contains(event.target)) setView();
  });
  document.addEventListener('keydown',event=>{
    if (event.key !== 'Escape') return;
    if (currentView) setView();
    if (tacticalMode && summerMode === 'uncommitted' && !document.querySelector('dialog[open]')) {
      exitTacticalMode();
      if (!battle && !pendingAdvance) select(null);
      refreshPortrait();
    }
  });
  const priority = ['skip-advance','continue-charge','cancel-charge','finish-charge','end-charge-turn',
    'operation-finish','operation-cancel','operation-reset','end-attack','toggle-movement-bonus','barter-action'];
  function renderCommands(panel) {
    const find = id => commandFooter.querySelector('#'+id);
    const attack = find('attack-action'), forcedMarch = find('forced-march-action');
    const defaults = [attack,forcedMarch,panel.end];
    // Once committed, the engine owns the operation. Resume after any advance decision.
    const committed = summerMode === 'combat';
    if (tacticalMode && (onlineUnitFirst() || !sameModeContext(tacticalContext) || !isSummerOpen() || isCpuTurn() ||
        (tacticalCommitted && summerMode === 'uncommitted'))) exitTacticalMode(tacticalContext?.map === matchMap);
    if (tacticalMode && summerMode !== 'uncommitted') tacticalCommitted = true;
    if (tacticalMode === 'march' && summerMode === 'uncommitted' && !targeting && !battle && !pendingAdvance &&
        !pendingCommand && !moving && canPrepare('march',panel)) prepareCommand('march');
    const resume = !onlineUnitFirst() && committed && isSummerOpen() && remainingAP > 0 && !targeting && !battle &&
      !pendingAdvance && compactActionAllowed(find('end-attack'));
    screen.toggleAttribute('data-assault-spent', committed && remainingAP <= 0 && !pendingAdvance);
    if (resume) {
      if (pendingCommand !== 'attack' || !sameModeContext(pendingContext)) prepareCommand('attack');
      if (!table.querySelector('.portrait-attacker')) selectionPrompt.textContent = 'Coordinated Assault · No targets in range · End Attack';
    } else if (pendingCommand && (onlineUnitFirst() || !sameModeContext(pendingContext) || committed || moving || targeting || pendingAdvance || !compactActionAllowed(panel.end) ||
        !canUseOperation('uncommitted') || (['forcedMarch','charge'].includes(pendingCommand) && panel.supply < initialOperationSupply()))) {
      prepareCommand();
    }
    if (!pendingCommand && isSummerOpen() && summerMode === 'forcedMarch') {
      selectionPrompt.hidden = false;
      selectionPrompt.textContent = `Faction mode · Forced March · ${forcedMarchPoints} movement points left`;
    } else if (!pendingCommand && committed) {
      selectionPrompt.hidden = false;
      selectionPrompt.textContent = 'Faction mode · Coordinated Assault';
    } else if (!pendingCommand) selectionPrompt.hidden = true;
    refreshTacticalHighlights();
    unitPopup.hidden = committed || !!currentView || pendingCommand || phoneUnitActions.hidden;
    const contextual = [...commandFooter.querySelectorAll('button')].filter(action =>
      !action.closest('[hidden],.unit-actions,.patch-info-wrap') &&
      !action.matches('.phone-more,.reset-turn,.end-turn,.rule-tooltip-info,.phone-ready,.phone-roster'));
    const barter = find('barter-action');
    if (!barter.closest('[hidden]')) contextual.push(barter);
    const rank = action => priority.includes(action.id) ? priority.indexOf(action.id) : priority.length;
    contextual.sort((a,b)=>rank(a)-rank(b));
    const actions = [...new Set([...contextual,...defaults,panel.reset])];
    if (actions.includes(find('end-charge-turn'))) actions.splice(actions.indexOf(panel.end),1);
    // Keep the default order until an operation needs the first slots.
    const ordered = contextual.length
      ? [...actions.filter(available),...actions.filter(action=>!available(action))] : actions;
    const names = new Map([[attack,'Coordinate Assault'],[forcedMarch,'Forced March'],[panel.end,'End Turn'],[panel.reset,'Reset Turn'],
      [find('march-action'),'March'],[find('charge-action'),'Charge']]);
    function bind(button,action) {
      button.originalAction = action;
      const command = portraitModes[action.id] || '';
      if (committed && action === attack && !onlineUnitFirst()) {
        button.disabled = true;
        button.textContent = 'Coordinate Assault';
        button.title = 'Assault in progress';
        return;
      }
      if (!onlineUnitFirst() && command && (pendingCommand === command || (tacticalMode === command && summerMode === 'uncommitted') || canPrepare(command,panel))) {
        button.disabled = false;
        button.textContent = tacticalMode === command ? ('Cancel '+modeNames[command]) : names.get(action);
        button.title = tacticalMode === command ? 'Cancel tactical mode' : 'Choose a friendly unit';
        return;
      }
      button.disabled = !available(action);
      button.textContent = names.get(action) || action.textContent.trim();
      button.title = action.closest('.unit-actions[hidden]') ? 'Select a friendly unit' : action.title;
    }
    bind(unitPopup.children[0],find('march-action'));
    bind(unitPopup.children[1],find('charge-action'));
    // Fixed portrait layout; online retains authoritative unit-first action routing.
    const standard = isSummerOpen() && summerMode === 'uncommitted' && !contextual.length && !moving && !targeting && !pendingAdvance;
    if (grid.dataset.standard !== String(standard)) {
      grid.dataset.standard = String(standard);
      if (currentView === 'More') setView();
    }
    const main = standard ? [find('march-action'),attack,panel.end] : ordered.slice(0,3);
    main.forEach((action,i)=>bind(grid.children[i],action));
    const menu = grid.children[3];
    menu.textContent = standard ? 'Use Supply' : 'More ⋯';
    // Retain Reset Turn in the reserve until SB1C relocates it.
    const extras = standard ? [forcedMarch,find('charge-action'),panel.reset] : ordered.slice(3);
    // If contextual controls replace the fixed grid, expose the live supply toggle online.
    if (onlineUnitFirst() && !standard && !phoneUnitActions.hidden && !supplyAction.hidden && !extras.includes(supplyAction) && !main.includes(supplyAction)) extras.unshift(supplyAction);
    while (reserve.childElementCount > extras.length) reserve.lastElementChild.remove();
    extras.forEach((action,i)=>{
      if (!reserve.children[i]) reserve.append(document.createElement('button'));
      bind(reserve.children[i],action);
    });
  }
  function refreshPortrait() {
    const enabled = portrait.matches && screen.hasAttribute('data-phone-hud') &&
      screen.classList.contains('is-playing') && !screen.hasAttribute('data-spectator') && !screen.hidden;
    if ((requestedContext && (!enabled || !sameModeContext(requestedContext) || !canPrepare(requestedMode,controls.get(activeFaction)))) ||
        (requestedAssaultContext && (!enabled || !sameModeContext(requestedAssaultContext) || !canPrepare('attack',controls.get(activeFaction))))) dismissModeRequests();
    if (enabled !== screen.hasAttribute('data-portrait-play')) {
      dismissModeRequests();
      exitTacticalMode();
      screen.toggleAttribute('data-portrait-play',enabled);
      setView();
    }
    if (!enabled) return;
    const panel = controls.get(activeFaction);
    if (!panel) return;
    const payout = turnStats?.badHarvestSkipped ? 0 : victoryIncome(activeFaction,panel.victoryPoints).total;
    part('.portrait-score').replaceChildren(metric('AP',panel.ap.textContent),
      metric('Supply',panel.supply+'/'+modifiers.supplyCap),
      metric('VP payout','+' + payout));
    renderCommands(panel);
    renderReport();
  }
  portrait.addEventListener('change',refreshPortrait);
  new MutationObserver(refreshPortrait).observe(scores,{subtree:true,childList:true,characterData:true});
  function allocatePhoneCommands() {
    if (!compactCommandsActive()) return;
    const supplyOpen = !screen.querySelector('#supply-options').hidden && !phoneUnitActions.hidden;
    const operation = screen.dataset.operation;
    const deployment = !screen.classList.contains('is-playing');
    screen.toggleAttribute('data-phone-deployment',deployment);
    const ready=factions.querySelector('.is-active .ready');
    const readyHidden=!deployment || !ready || ready.hidden;
    const readyDisabled=!ready || ready.disabled;
    const rosterHidden=!deployment || !factions.querySelector('.is-active .deployment-roster:not([hidden])');
    if(phoneReady.hidden!==readyHidden)phoneReady.hidden=readyHidden;
    if(phoneReady.disabled!==readyDisabled)phoneReady.disabled=readyDisabled;
    if(phoneRoster.hidden!==rosterHidden)phoneRoster.hidden=rosterHidden;
    // Return additional actions to their original live wrappers before reallocating.
    // Keep their event handlers and the engine's hidden/disabled state.
    const buttons = [...commandFooter.querySelectorAll('button')].filter(b => b !== phoneMore && !b.matches(".rule-tooltip-info"));
    const visible = buttons.filter(b => !b.closest('[hidden]') && !b.closest('[role="group"] > .patch-info-wrap') && (!deployment || b===reviewArmies || b===phoneReady || b===phoneRoster));
    const completion= (phoneCompletion[operation]||[]).map(id=>visible.find(b=>b.id===id&&!b.disabled)).find(Boolean);
    const priority = b => {
      if(b===phoneRoster)return 10;
      if(b===reviewArmies)return 20;
      if(b===phoneReady)return 40;
      if (b===completion) return 35;
      if (b.matches('.end-turn')) return operation?95:40;
      if (b.matches('.reset-turn')) return 99;
      if (supplyOpen && ['forced-march-action','charge-action','supply-action'].includes(b.id)) return b.id === 'supply-action' ? 30 : phonePriority[b.id];
      if (supplyOpen && phoneUnitActions.contains(b)) return 100;
      if (operation && phoneUnitActions.contains(b)) return 80 + (phonePriority[b.id] ?? 0);
      return phonePriority[b.id] ?? 70;
    };
    visible.sort((a,b) => priority(a)-priority(b));
    const sig = visible.map(b=>b.id||b.className).join('|')+';'+operation+';'+supplyOpen;
    if (sig !== phoneCommandSignature) closePhoneMore();
    phoneCommandSignature = sig;
    const resetButton=screen.hasAttribute('data-phone-hud') ? visible.find(b=>b.matches('.reset-turn')) : null;
    const mainActions=visible.filter(b=>b!==resetButton);
    const primary = mainActions.length > 4 ? mainActions.slice(0,3) : mainActions;
    if (mainActions.length > 4 && completion && !primary.includes(completion)) primary[2]=completion;
    const overflow = mainActions.filter(b=>!primary.includes(b));
    for (const b of buttons) {
      const slot = primary.indexOf(b), extra = overflow.indexOf(b);
      if (slot >= 0) { b.dataset.phoneSlot=String(slot+1); delete b.dataset.phoneExtra; }
      else if (b===resetButton) { delete b.dataset.phoneSlot; b.dataset.phoneExtra='reset'; }
      else if (extra >= 0) { delete b.dataset.phoneSlot; b.dataset.phoneExtra=String(extra+1); }
      else { delete b.dataset.phoneSlot; delete b.dataset.phoneExtra; }
    }
    // Overflow uses a bounded in-map grid of presentation buttons. Only the
    // existing live action is invoked, and its disabled state is respected.
    for(const [action,proxy] of overflowProxies){
      if(!overflow.includes(action)){proxy.remove();overflowProxies.delete(action);}
    }
    for(const action of overflow){
      let proxy=overflowProxies.get(action);
      if(!proxy){
        proxy=document.createElement('button');
        proxy.type='button';
        proxy.addEventListener('click',()=>{
          if(compactCommandsActive()&&screen.hasAttribute('data-phone-more')&&action.isConnected&&commandFooter.contains(action)&&action.dataset.phoneExtra&&action.dataset.phoneExtra!=='reset'&&compactActionAllowed(action)) action.click();
        });
        overflowProxies.set(action,proxy);
      }
      const label=action.textContent.trim();
      if(proxy.textContent!==label)proxy.textContent=label;
      const unavailable=!compactActionAllowed(action);
      if(proxy.disabled!==unavailable)proxy.disabled=unavailable;
    }
    if(overflow.length!==overflowOrder.length||overflow.some((action,i)=>action!==overflowOrder[i])){
      const focus=document.activeElement;
      overflow.forEach((action,i)=>{
        const proxy=overflowProxies.get(action);
        if(phoneOverflow.children[i]!==proxy)phoneOverflow.insertBefore(proxy,phoneOverflow.children[i]||null);
      });
      if(phoneOverflow.contains(focus)&&focus!==document.activeElement&&!focus.disabled)focus.focus({preventScroll:true});
      overflowOrder=overflow.slice();
    }
    if (phoneMore.hidden !== !overflow.length) phoneMore.hidden = !overflow.length;
    if (!overflow.length) closePhoneMore();
    for (let i=0;i<4;i++) {
      phoneEmpty[i].dataset.phoneSlot=String(i+1);
      const hide=i<primary.length || (i===3 && overflow.length>0);
      if(phoneEmpty[i].hidden!==hide) phoneEmpty[i].hidden=hide;
    }
    const messages=[...commandFooter.querySelectorAll('[role="group"] > p,[role="group"] > strong,[role="group"] > .patch-info-wrap > .patch-info-text,#provision-decay-warning')].filter(n=>!n.closest('[hidden]')).map(n=>n.textContent.trim()).filter(Boolean);
    const message=messages.join(' · ');
    if(phoneStatus.textContent!==message)phoneStatus.textContent=message;
    if(phoneStatus.hidden!==!message)phoneStatus.hidden=!message;
    refreshPortrait();
    const network=liveRegions[5];
    const networkText=network.hidden?'':network.textContent.trim();
    if(phoneNetwork.textContent!==networkText)phoneNetwork.textContent=networkText;
    if(phoneNetwork.hidden!==!networkText)phoneNetwork.hidden=!networkText;
  }
  function schedulePhoneAllocation(){
    if(phoneAllocationQueued||!compactCommandsActive())return;
    phoneAllocationQueued=true;
    queueMicrotask(()=>{phoneAllocationQueued=false;allocatePhoneCommands();});
  }
  const phoneCommandObserver = new MutationObserver(schedulePhoneAllocation);
  phoneCommandObserver.observe(commandFooter,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['hidden','disabled','aria-disabled']});
  phoneCommandObserver.observe(screen,{attributes:true,attributeFilter:['data-operation','data-online-waiting','data-spectator','hidden']});
  phoneCommandObserver.observe(document.body,{attributes:true,attributeFilter:['data-match-suspended']});
  phoneCommandObserver.observe(factions,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden','disabled','class']});
  phoneCommandObserver.observe(liveRegions[5],{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['hidden']});
  const phoneObserver = new MutationObserver(() => {
    if (!screen.hasAttribute('data-phone-hud')) return;
    if(phoneDetails.hidden!==phoneUnitActions.hidden) phoneDetails.hidden=phoneUnitActions.hidden;
  });
  phoneObserver.observe(phoneUnitActions,{attributes:true,attributeFilter:['hidden']});
  function applyPhoneLayout(enabled) {
    if(enabled) applyCompactCommands(false);
    if(!enabled&&!screen.hasAttribute('data-phone-hud'))return;
    if(screen.hasAttribute('data-phone-hud')!==enabled)screen.toggleAttribute('data-phone-hud', enabled);
    if (!enabled && screen.hasAttribute('data-mobile-info')) closeMobileInfo();
    if (enabled) {
      if (cameraControls.parentElement !== proportionalTop) proportionalTop.append(cameraControls);
      if (menuControl.parentElement !== proportionalTop) proportionalTop.append(menuControl);
      menuControl.setAttribute('aria-label','Open pause menu');
      menuControl.title = 'Open Menu';
      if (fullscreenControl.parentElement !== pauseActions) pauseActions.append(fullscreenControl, cameraStatus);
      if (phoneUnitActions.parentElement !== commandFooter) commandFooter.prepend(phoneUnitActions);
      if (reviewArmies.parentElement !== commandFooter) commandFooter.prepend(reviewArmies);
      for (const node of phoneGroups) if (node.parentElement !== commandFooter) commandFooter.append(node);
      if (phoneInfoPanel.parentElement !== screen) screen.append(phoneInfoPanel);
      for (const node of phoneInfoRegions) if (node.parentElement !== phoneInfoPanel) phoneInfoPanel.append(node);
      if (phoneDetails.parentElement !== phoneInfoPanel) phoneInfoPanel.append(phoneDetails);
      mobileInfo.setAttribute('aria-controls','phone-battle-info');
      for (const node of phoneSecondary) if (node.parentElement !== phoneDetails) phoneDetails.append(node);
      phoneDetails.hidden = phoneUnitActions.hidden;
      if (phoneMore.parentElement !== commandFooter) commandFooter.append(phoneRoster,phoneReady,phoneMore,...phoneEmpty);
      if(phoneOverflow.parentElement!==screen)screen.append(phoneOverflow,phoneStatus,phoneNetwork);
      allocatePhoneCommands();
      if (seasons.parentElement !== proportionalTop) proportionalTop.prepend(seasons);
      phoneUnitActions.style.visibility = '';
      phoneUnitActions.style.removeProperty('left');
      phoneUnitActions.style.removeProperty('top');
    } else {
      for (const [node, anchor] of phoneHomes) if (node.previousSibling !== anchor) anchor.after(node);
      for (const [node, anchor] of [...phoneGroupHomes,...phoneDetailHomes]) if (node.previousSibling !== anchor) anchor.after(node);
      for (const [node,anchor] of phoneInfoHomes) if(node.previousSibling!==anchor) anchor.after(node);
      if(reviewArmies.previousSibling!==reviewHome) reviewHome.after(reviewArmies);
      screen.removeAttribute('data-phone-deployment');
      refreshPortrait();
      phoneDetails.remove();
      phoneInfoPanel.remove();
      mobileInfo.setAttribute('aria-controls','holdings-panel turn-log victory-details');
      phoneMore.remove(); phoneRoster.remove(); phoneReady.remove();
      phoneOverflow.remove(); phoneStatus.remove(); phoneNetwork.remove();
      phoneOverflow.replaceChildren();overflowProxies.clear();overflowOrder=[];
      phoneEmpty.forEach(node=>node.remove());
      for(const b of screen.querySelectorAll('[data-phone-slot],[data-phone-extra]')) {
        delete b.dataset.phoneSlot; delete b.dataset.phoneExtra;
      }
      menuControl.removeAttribute('aria-label');
      menuControl.removeAttribute('title');
      closePhoneMore(); phoneCommandSignature='';
      if (typeof positionUnitActions === 'function') requestAnimationFrame(positionUnitActions);
      if (proportional && seasons.parentElement !== phase) phase.append(seasons);
    }
  }
  // Non-phone collapsed dock uses the same four-slot allocator and live operation nodes.
  function applyCompactCommands(enabled) {
    const active=screen.hasAttribute('data-compact-command');
    if(active===enabled)return;
    screen.toggleAttribute('data-compact-command',enabled);
    if(enabled){
      for(const node of phoneGroups) commandFooter.append(node);
      commandFooter.append(phoneMore,...phoneEmpty);
      screen.append(phoneOverflow,phoneStatus,liveRegions[5]);
      allocatePhoneCommands();
    }else{
      for(const [node,anchor] of phoneGroupHomes) anchor.after(node);
      if(proportional)commandBody.prepend(liveRegions[5]);
      else homes.get(liveRegions[5]).after(liveRegions[5]);
      screen.removeAttribute('data-phone-deployment');
      phoneMore.remove();phoneEmpty.forEach(node=>node.remove());
      phoneOverflow.remove();phoneStatus.remove();
      phoneOverflow.replaceChildren();overflowProxies.clear();overflowOrder=[];
      for(const b of screen.querySelectorAll('[data-phone-slot],[data-phone-extra]')){
        delete b.dataset.phoneSlot;delete b.dataset.phoneExtra;
      }
      closePhoneMore();phoneCommandSignature='';
    }
  }
  let proportional = false;
  let dockMinimised = true;
  let topMinimised = true;
  const topToggle = document.createElement('button');
  topToggle.type = 'button';
  topToggle.id = 'hud-top-toggle';
  topToggle.setAttribute('aria-controls', 'victory-details victory-standings');
  proportionalTop.id = 'proportional-top';
  const compact = document.createElement('div');
  compact.className = 'hud-compact-readout';
  compact.hidden = true;
  const resource = document.createElement('div');
  resource.className = 'hud-compact-resources';
  resource.setAttribute('role', 'group');
  resource.setAttribute('aria-label', 'Active faction resources');
  const resourceOutputs = new Map();
  for (const label of ['Faction', 'AP', 'Supply']) {
    const cell = document.createElement('div');
    const heading = document.createElement('small');
    heading.textContent = label;
    const output = document.createElement('strong');
    output.dataset.hudResource = label.toLowerCase();
    cell.append(heading, output);
    resource.append(cell);
    resourceOutputs.set(label, output);
  }
  const latest = document.createElement('div');
  latest.className = 'hud-compact-latest';
  const latestHeading = document.createElement('small');
  latestHeading.textContent = 'Latest action';
  const latestValue = document.createElement('span');
  latestValue.className = 'hud-compact-latest-value';
  latest.append(latestHeading, latestValue);
  compact.append(resource, latest);
  sidebar.append(compact);

  function refreshCompact() {
    if (compact.hidden) return;
    const active = factions.querySelector('.is-active');
    const read = selector => active?.querySelector(selector)?.textContent.trim();
    const supply = read('.supply-counter'), cap = read('.supply-cap');
    const values = [
      ['Faction', read('.faction-heading')?.split(' · ')[0] ?? '—'],
      ['AP', read('.ap-counter') ?? '—'],
      ['Supply', supply != null && cap != null ? supply + '/' + cap : '—']
    ];
    for (const [label, value] of values) {
      const output = resourceOutputs.get(label);
      if (output.textContent !== value) output.textContent = value;
      output.title = value;
    }
    if (!latest.hidden) {
      const groups = screen.querySelector('#turn-log-entries');
      const entry = [...groups.children].find(group => group.querySelector('li'))?.querySelector('li:last-child');
      const value = entry?.textContent ?? 'No turn events';
      if (latestValue.textContent !== value) latestValue.textContent = value;
      latest.title = value;
    }
  }

  // The resource cells are a presentation-only view of the existing counters.
  // The bottom collapse controls the log readout; either collapse retains resources.
  // Keep one set of compact elements and place it in the current live command layout.
  function applyCompact() {
    const bottomCollapsed = proportional && screen.hasAttribute('data-dock-minimised');
    const topCollapsed = proportional && screen.hasAttribute('data-master-top-minimised');
    const inSidebar = !proportional || (desktop.matches && bottomCollapsed);
    if (inSidebar) {
      if (compact.parentElement !== sidebar) sidebar.append(compact);
    } else if (compact.parentElement !== command) {
      commandBody.before(compact);
    }
    compact.hidden = !topCollapsed && !bottomCollapsed;
    latest.hidden = !bottomCollapsed;
    refreshCompact();
  }
  const compactObserver = new MutationObserver(refreshCompact);
  for (const node of [factions, screen.querySelector('#turn-log-entries')]) {
    compactObserver.observe(node,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['class','hidden']});
  }
  function applyTop() {
    const collapsed = proportional && topMinimised && !screen.hasAttribute('data-phone-hud');
    if(proportional){
      const result=liveRegions[4];
      if(collapsed && result.parentElement!==frame)frame.append(result);
      else if(!collapsed && result.parentElement!==proportionalTop)proportionalTop.insertBefore(result,topToggle);
    }
    screen.toggleAttribute('data-master-top-minimised', collapsed);
    topToggle.hidden = !proportional || screen.hasAttribute('data-phone-hud');
    topToggle.disabled = false;
    topToggle.textContent = collapsed ? '+' : '−';
    topToggle.setAttribute('aria-expanded', String(!collapsed));
    topToggle.setAttribute('aria-label', collapsed ? 'Expand top HUD' : 'Collapse top HUD');
    topToggle.title = topToggle.getAttribute('aria-label');
    applyCompact();
  }
  topToggle.addEventListener('click', () => { topMinimised = !topMinimised; save(); applyTop(); });
  new MutationObserver(applyTop).observe(liveRegions[4], {childList:true,subtree:true,characterData:true});
  function applyDock() {
    const collapsed = proportional && screen.classList.contains('is-playing') && dockMinimised && !screen.hasAttribute('data-phone-hud');
    screen.toggleAttribute('data-dock-minimised', collapsed);
    dockToggle.hidden = !proportional;
    dockToggle.disabled = false;
    applyCompactCommands(collapsed || (!proportional && !screen.hidden && commandBody.hidden));
    dockToggle.textContent = collapsed ? '+' : '−';
    dockToggle.setAttribute('aria-label', collapsed ? 'Expand bottom HUD' : 'Collapse bottom HUD');
    applyTop();
    dockToggle.setAttribute('aria-expanded', String(!collapsed));
    dockToggle.title = dockToggle.getAttribute('aria-label');
  }
  dockToggle.addEventListener('click', () => {
    if (!proportional || screen.hasAttribute('data-phone-hud')) return;
    dockMinimised = !dockMinimised;
    save();
    applyDock();
  });
  const deploymentBar = document.createElement('header');
  deploymentBar.className = 'deployment-bar';
  deploymentBar.innerHTML = '<strong>Historical Tactica</strong><div class="deployment-players"></div><button type="button">Menu</button>';
  deploymentBar.querySelector('button').onclick = () => menuControl.click();
  const deploymentDock = document.createElement('section');
  deploymentDock.className = 'deployment-dock';
  deploymentDock.setAttribute('aria-label', 'Army selection and deployment');
  proportionalTop.before(deploymentBar);
  proportionalTop.parentElement.append(deploymentDock);

  function proportionalAllowed() {
    if (!screen.hidden && !screen.classList.contains('is-playing')) return true;
    return !screen.hidden && (phone.matches || ((desktop.matches || mobile.matches) && screen.classList.contains('is-playing'))) &&
      (phone.matches || (!screen.hasAttribute('data-map-focus') && !screen.hasAttribute('data-top-collapsed') &&
      !screen.hasAttribute('data-left-collapsed'))) && !screen.hasAttribute('data-testing') && !editing;
  }
  function restoreProportional() {
    if (!proportional) return;
    if (reviewArmies.parentElement === deploymentDock) reviewHome.after(reviewArmies);
    applyCompactCommands(false);
    proportional = false;
    screen.removeAttribute('data-proportional-hud');
    screen.removeAttribute('data-mobile-proportional');
    applyPhoneLayout(false);
    mobileInfo.hidden = true;
    closeMobileInfo();
    for (const [node, anchor] of homes) anchor.after(node);
    sidebar.prepend(title, seasons, command);
    frame.before(help.closest('.patch-info-wrap') || help);
    phase.hidden = true;
    proportionalTop.hidden = true;
    victory.open = preferences.victoryOpen;
    applyCollapse();
    applyDock();
  }
  function applyProportional() {
    if (!proportionalAllowed()) { restoreProportional(); return; }
    if (!proportional) {
      applyCompactCommands(false);
      proportional = true;
      screen.setAttribute('data-proportional-hud', '');
      proportionalTop.hidden = false;
      phase.hidden = false;
      phase.append(title, seasons);
      sidebar.prepend(phase);
      proportionalTop.append(...liveRegions.slice(0, 5), topToggle);
      commandBody.prepend(...liveRegions.slice(5));
      commandBody.append(help.closest('.patch-info-wrap') || help);
      victory.open = true;
      applyCollapse();
    }
    screen.toggleAttribute('data-mobile-proportional', !desktop.matches);
    mobileInfo.hidden = desktop.matches;
    const staging = !screen.classList.contains('is-playing');
    if (staging) applyCompactCommands(false);
    applyPhoneLayout(!staging && phone.matches && !desktop.matches);
    if (staging) {
      if (liveRegions[1].parentElement !== deploymentDock) {
        deploymentDock.append(reviewArmies, liveRegions[1], liveRegions[5]);
      }
    } else if (liveRegions[1].parentElement === deploymentDock) {
      liveRegions[0].after(liveRegions[1]);
      if (!screen.hasAttribute('data-phone-hud')) reviewHome.after(reviewArmies);
    }
    if(!staging&&!screen.hasAttribute('data-phone-hud')&&!screen.hasAttribute('data-compact-command')&&liveRegions[5].parentElement!==commandBody)commandBody.prepend(liveRegions[5]);
    mobileInfo.setAttribute('aria-controls', screen.hasAttribute('data-phone-hud') ? 'phone-battle-info' : 'holdings-panel turn-log victory-details');
    if (desktop.matches) closeMobileInfo();
    applyDock();
  }

  const resizeHandles = [...screen.querySelectorAll('[data-hud-resize]')];
  const collapseButtons = [...screen.querySelectorAll('[data-hud-collapse]')];
  const storageKey = 'historicalTactics.hud.v1';
  const presets = {
    battlefield: { sidebar: 260, command: 196, holdings: 180, log: 150, factions: 154, victory: 134 },
    information: { sidebar: 340, command: 224, holdings: 225, log: 212, factions: 188, victory: 180 },
  };
  const minimums = { sidebar: 215, command: 108, holdings: 104, log: 104, factions: 92, victory: 104, viewer: 200 };
  const maximums = { sidebar: 560, command: 460, holdings: 420, log: 480, factions: 350, victory: 320, viewer: 1200 };
  const emptyPreferences = () => ({ preset: 'battlefield', sizes: {}, collapsed: {}, victoryOpen: true });
  let preferences = emptyPreferences();
  let editing = false;
  let portraitCommandCollapsed = false;
  let drag = null;

  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (saved && Object.hasOwn(presets, saved.preset)) {
      preferences.preset = saved.preset;
      for (const preset of Object.keys(presets)) {
        for (const key of Object.keys(minimums)) {
          const size = saved.sizes?.[preset]?.[key];
          if (Number.isFinite(size)) setSize(key, size, preset);
        }
      }
      for (const { dataset } of collapseButtons) {
        if (saved.collapsed?.[dataset.hudCollapse] === true) preferences.collapsed[dataset.hudCollapse] = true;
      }
      preferences.victoryOpen = saved.victoryOpen !== false;
      dockMinimised = saved.dockMinimised !== false;
      topMinimised = saved.topMinimised !== false;
    }
  } catch {
    // The HUD remains usable when preferences are unavailable.
  }

  function save() {
    try {
      localStorage.setItem(storageKey, JSON.stringify({...preferences, dockMinimised, topMinimised}));
    } catch {
      // Changes still apply for this session.
    }
  }

  function limits(key) {
    if (key === 'sidebar') {
      return [minimums.sidebar, Math.min(maximums.sidebar, Math.max(minimums.sidebar, Math.floor(screen.clientWidth * 0.44)))];
    }
    if (key === 'viewer') return [minimums.viewer, Math.min(maximums.viewer, Math.max(minimums.viewer, Math.round(window.innerHeight * 1.35)))];
    const ratio = key === 'factions' || key === 'victory' ? 0.42 : 0.64;
    let max = Math.min(maximums[key], Math.floor(window.innerHeight * ratio));
    if (key === 'victory' && victory.open && viewport.clientWidth) {
      const top = viewport.getBoundingClientRect().top - screen.closest('main').getBoundingClientRect().top;
      const frameChrome = viewport.parentElement.offsetHeight - viewport.offsetHeight;
      const budget = document.documentElement.clientHeight - top - frameChrome - 12;
      // Preserve enough room for the camera as the tracker consumes more height.
      max = Math.min(max, Math.floor(victoryRegion.offsetHeight + budget - 200));
    }
    return [minimums[key], Math.max(minimums[key], max)];
  }

  function requestedSize(key) {
    const saved = preferences.sizes[preferences.preset]?.[key];
    if (saved !== undefined) return saved;
    if (key === 'viewer') return viewport.clientHeight || minimums.viewer;
    const missingFactions = 4 - screen.querySelector('.faction-panels').childElementCount;
    return presets[preferences.preset][key] - (key === 'factions' ? missingFactions * 34 : 0);
  }

  function fitSize(key, size) {
    const [min, max] = limits(key);
    return Math.min(max, Math.max(min, Math.round(size)));
  }

  function setSize(key, size, preset = preferences.preset) {
    preferences.sizes[preset] ??= {};
    preferences.sizes[preset][key] = Math.min(maximums[key], Math.max(minimums[key], Math.round(size)));
  }

  function splitLimits(key, neighbor, total) {
    const [min, max] = limits(key);
    if (!neighbor) return [min, max];
    const [neighborMin, neighborMax] = limits(neighbor);
    return [Math.max(min, total - neighborMax), Math.min(max, total - neighborMin)];
  }

  function setSplitSize(key, neighbor, total, requested) {
    const [min, max] = splitLimits(key, neighbor, total);
    const size = Math.min(max, Math.max(min, Math.round(requested)));
    setSize(key, size);
    if (neighbor) setSize(neighbor, total - size);
    applySizes();
  }

  function applySizes() {
    if (proportional) return;
    screen.dataset.hudPreset = preferences.preset;
    const sizes = Object.fromEntries(resizeHandles.map(({ dataset }) => {
      const key = dataset.hudResize;
      return [key, fitSize(key, requestedSize(key))];
    }));
    for (const handle of resizeHandles) {
      const { hudResize: key, hudNeighbor: neighbor } = handle.dataset;
      const size = sizes[key];
      const [min, max] = splitLimits(key, neighbor, size + (sizes[neighbor] ?? 0));
      const property = `--hud-${key}-${key === 'sidebar' ? 'width' : 'height'}`;
      if (key === 'viewer' && preferences.sizes[preferences.preset]?.viewer === undefined) {
        screen.style.removeProperty(property);
      } else {
        screen.style.setProperty(property, `${size}px`);
      }
      handle.setAttribute('aria-valuemin', min);
      handle.setAttribute('aria-valuemax', max);
      handle.setAttribute('aria-valuenow', size);
    }
  }

  function applyCollapse() {
    for (const button of collapseButtons) {
      const key = button.dataset.hudCollapse;
      const preferred = key === 'command' && portrait.matches ? portraitCommandCollapsed : preferences.collapsed[key];
      const collapsed = Boolean(!proportional && preferred);
      const body = document.getElementById(button.getAttribute('aria-controls'));
      const title = button.previousElementSibling.textContent;
      body.hidden = collapsed;
      button.disabled = false;
      button.title = '';
      button.textContent = collapsed ? '+' : '−';
      button.setAttribute('aria-expanded', !collapsed);
      button.setAttribute('aria-label', `${collapsed ? 'Expand' : 'Collapse'} ${title}`);
    }
    // Legacy collapse keeps the same live completion controls in a compact footer.
    if(!proportional) applyCompactCommands(!screen.hidden && commandBody.hidden);
  }

  function refreshPortraitStatus() {
    if (!command.hasAttribute('data-info-open')) return;
    const status = factions.querySelector('.is-active .turn-status')?.textContent ?? '';
    if (commandStatus.textContent !== status) commandStatus.textContent = status;
  }

  let lastViewportMode='';
  function applyViewportLayout() {
    const mode=proportionalAllowed()?(phone.matches&&!desktop.matches?'phone':desktop.matches?'desktop':'mobile'):portrait.matches?'portrait':'legacy';
    if(mode===lastViewportMode&&proportional===proportionalAllowed()){
      applyProportional();applyCollapse();applySizes();return;
    }
    lastViewportMode=mode;
    const previousFocus = document.activeElement;
    restoreProportional();
    const legacyPortrait = portrait.matches && !proportionalAllowed();
    screen.toggleAttribute('data-portrait-hud', legacyPortrait);
    // Move the live controls so their focus order follows the screen layout.
    if (legacyPortrait) {
      battlefield.prepend(title);
      frame.before(seasons, command);
      commandBody.before(commandFooter);
      commandBody.append(help.closest('.patch-info-wrap') || help);
      portraitVictory.append(tracker);
      portraitStandings.append(scores);
    } else {
      sidebar.prepend(title, seasons, command);
      commandBody.after(commandFooter);
      frame.before(help.closest('.patch-info-wrap') || help);
      victory.append(tracker);
      standings.append(scores);
    }
    applyProportional();
    applyCollapse();
    if (previousFocus !== document.activeElement && screen.contains(previousFocus) && previousFocus.getClientRects().length) previousFocus.focus({preventScroll:true});
  }

  let viewportLayoutPending=false;
  function scheduleViewportLayout(){
    if(viewportLayoutPending)return;
    viewportLayoutPending=true;
    requestAnimationFrame(()=>{viewportLayoutPending=false;applyViewportLayout();});
  }
  desktop.addEventListener('change', scheduleViewportLayout);
  mobile.addEventListener('change', scheduleViewportLayout);
  phone.addEventListener('change', scheduleViewportLayout);
  new MutationObserver(() => {
    if (proportional !== proportionalAllowed()) applyViewportLayout();
    else if (proportional && screen.classList.contains('is-playing') === (liveRegions[1].parentElement === deploymentDock)) applyProportional();
    else { allocatePhoneCommands(); applyDock(); }
  }).observe(screen, { attributes: true, attributeFilter: ['hidden','class','data-map-focus','data-top-collapsed','data-left-collapsed','data-testing','data-spectator'] });
  const commandVisibility = new MutationObserver(applyDock);
  for (const id of ['online-battle-status','movement-controls']) commandVisibility.observe(screen.querySelector('#'+id), {attributes:true,attributeFilter:['hidden']});

  info.addEventListener('click', () => {
    const expanded = command.toggleAttribute('data-info-open');
    info.setAttribute('aria-expanded', String(expanded));
    refreshPortraitStatus();
  });
  new MutationObserver(refreshPortraitStatus).observe(factions, { childList: true, subtree: true });
  portrait.addEventListener('change', scheduleViewportLayout);

  function applyLayout() {
    presetSelect.value = preferences.preset;
    victory.open = proportional || preferences.victoryOpen;
    applySizes();
    applyCollapse();
  }

  function toggleEditing(value) {
    editing = value;
    settings.hidden = !editing;
    screen.toggleAttribute('data-layout-editing', editing);
    layoutToggle.setAttribute('aria-expanded', editing);
    for (const handle of resizeHandles) handle.hidden = !editing && !handle.hasAttribute('data-hud-edge');
    applyViewportLayout();
  }

  layoutToggle.addEventListener('click', () => toggleEditing(!editing));
  presetSelect.addEventListener('change', () => {
    if (!Object.hasOwn(presets, presetSelect.value)) return;
    preferences.preset = presetSelect.value;
    applyLayout();
    save();
  });
  reset.addEventListener('click', () => {
    preferences = emptyPreferences();
    portraitCommandCollapsed = false;
    applyLayout();
    save();
  });
  victory.addEventListener('toggle', () => {
    if (proportional) return;
    preferences.victoryOpen = victory.open;
    save();
  });
  for (const button of collapseButtons) {
    button.addEventListener('click', () => {
      const key = button.dataset.hudCollapse;
      if (key === 'command' && portrait.matches) {
        portraitCommandCollapsed = !portraitCommandCollapsed;
        applyCollapse();
        return;
      }
      if (preferences.collapsed[key]) delete preferences.collapsed[key];
      else preferences.collapsed[key] = true;
      applyCollapse();
      save();
    });
  }

  for (const handle of resizeHandles) {
    const { hudResize: key, hudNeighbor: neighbor } = handle.dataset;
    const directEdge = handle.hasAttribute('data-hud-edge');
    const position = event => key === 'sidebar' ? event.clientX : event.clientY;
    handle.addEventListener('pointerdown', event => {
      if ((!editing && !directEdge) || event.button !== 0 || drag) return;
      event.preventDefault();
      event.stopPropagation();
      const region = key === 'sidebar' ? screen.querySelector('.battlefield-sidebar')
        : key === 'viewer' ? viewport : handle.parentElement;
      const bounds = region.getBoundingClientRect();
      const size = key === 'sidebar' ? bounds.width : bounds.height;
      const total = neighbor ? Math.round(size + region.nextElementSibling.getBoundingClientRect().height) : size;
      drag = { id: event.pointerId, start: position(event), size, total };
      handle.setPointerCapture(event.pointerId);
    });
    handle.addEventListener('pointermove', event => {
      if (drag?.id !== event.pointerId) return;
      setSplitSize(key, neighbor, drag.total, drag.size + position(event) - drag.start);
    });
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      handle.addEventListener(name, event => {
        if (drag?.id !== event.pointerId) return;
        drag = null;
        save();
      });
    }
    handle.addEventListener('keydown', event => {
      if (!editing && !directEdge) return;
      const decrease = key === 'sidebar' ? 'ArrowLeft' : 'ArrowUp';
      const increase = key === 'sidebar' ? 'ArrowRight' : 'ArrowDown';
      const current = fitSize(key, requestedSize(key));
      const total = current + (neighbor ? fitSize(neighbor, requestedSize(neighbor)) : 0);
      const [min, max] = splitLimits(key, neighbor, total);
      const step = event.shiftKey ? 32 : 8;
      const adjustment = { [decrease]: current - step, [increase]: current + step, Home: min, End: max };
      if (!Object.hasOwn(adjustment, event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      setSplitSize(key, neighbor, total, adjustment[event.key]);
      save();
    });
  }

  // Fit existing button labels into two centred lines without replacing live text nodes.
  const phoneButtonSelector = '.proportional-top button,.hud-command-footer button,.phone-battle-info button,.phone-command-overflow button,#spectator-command-home button';
  const phoneDialogs = [...document.querySelectorAll('#season-dialog,#bad-harvest-dialog,#village-supply-dialog,#base-attack-dialog,#finish-mode-dialog,#battle-dialog,#pause-menu-dialog,#spectator-preparation-dialog,#battle-statistics-dialog,#save-dialog,#replace-match-dialog,#army-dialog,#display-settings,#portrait-mode-dialog')];
  let phoneFitPending=false;
  const fittedButtons=new Set();
  const labelFitCache=new WeakMap();
  const fitCanvas=document.createElement('canvas').getContext('2d');
  function fitPhoneLabels(){
    phoneFitPending=false;
    if(!phone.matches||screen.hidden){
      for(const b of fittedButtons)b.style.removeProperty('--phone-fit-font');
      fittedButtons.clear(); return;
    }
    const buttons=[...screen.querySelectorAll(phoneButtonSelector),...phoneDialogs.filter(d=>d.open).flatMap(d=>[...d.querySelectorAll('button')])];
    for(const b of buttons){
      if(b.id==='open-pause-menu'||!b.getClientRects().length||!fitCanvas)continue;
      const label=b.textContent.trim().replace(/\s+/g,' ');
      if(!label)continue;
      const cs=getComputedStyle(b);
      const width=b.clientWidth-parseFloat(cs.paddingLeft)-parseFloat(cs.paddingRight);
      if(width<=0)continue;
      const base=b.closest('dialog')?12:11;
      const signature=[label,width,base,cs.fontWeight,cs.fontFamily].join('|');
      if(labelFitCache.get(b)===signature&&b.style.getPropertyValue('--phone-fit-font'))continue;
      labelFitCache.set(b,signature);
      let chosen=8;
      for(let size=base;size>=8;size-=0.5){
        fitCanvas.font=cs.fontWeight+' '+size+'px '+cs.fontFamily;
        let lines=1,line='';
        // Break on spaces first, then on characters only when a word is too wide.
        for(const word of label.split(' ')){
          if(fitCanvas.measureText(line?line+' '+word:word).width<=width){line=line?line+' '+word:word;continue;}
          if(line){lines++;line='';}
          for(const ch of word){
            if(line&&fitCanvas.measureText(line+ch).width>width){lines++;line='';}
            line+=ch;
          }
        }
        if(lines<=2){chosen=size;break;}
      }
      const value=chosen+'px';
      if(b.style.getPropertyValue('--phone-fit-font')!==value)b.style.setProperty('--phone-fit-font',value);
      fittedButtons.add(b);
    }
    for(const b of fittedButtons)if(!b.isConnected){fittedButtons.delete(b);}
  }
  function schedulePhoneLabelFit(){
    if(phoneFitPending)return;
    phoneFitPending=true;requestAnimationFrame(fitPhoneLabels);
  }
  const phoneLabelObserver=new MutationObserver(records=>{
    if(!phone.matches||screen.hidden)return;
    const relevant=records.some(record=>{
      const node=record.target.nodeType===1?record.target:record.target.parentElement;
      if(!node)return false;
      if(record.type==='attributes'&&node===screen)return true;
      if(record.type==='attributes'&&node.matches('dialog'))return true;
      if(node.closest(phoneButtonSelector)||node.closest('dialog button'))return true;
      if(record.type==='childList')return [...record.addedNodes,...record.removedNodes].some(n=>n.nodeType===1&&(n.matches('button')||n.querySelector('button')));
      return record.type==='attributes'&&node.matches('.unit-actions,#supply-options,.phone-command-overflow,[role="group"]');
    });
    if(relevant)schedulePhoneLabelFit();
  });
  for(const root of [screen,...phoneDialogs])phoneLabelObserver.observe(root,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['hidden','open','data-phone-hud','data-phone-slot','data-phone-extra','data-phone-more','data-mobile-info']});
  window.addEventListener('resize',schedulePhoneLabelFit);
  phone.addEventListener('change',schedulePhoneLabelFit);
  const phoneLabelResize=new ResizeObserver(schedulePhoneLabelFit);
  for(const root of [screen,commandFooter,proportionalTop,...phoneDialogs])phoneLabelResize.observe(root);
  schedulePhoneLabelFit();
  window.addEventListener('resize', applySizes);
  const layoutObserver = new ResizeObserver(applySizes);
  layoutObserver.observe(screen);
  layoutObserver.observe(viewport);
  applyViewportLayout();
  applyLayout();

  return {
    clearTacticalMode(restore = false) { if (tacticalMode) exitTacticalMode(restore); },
    completeTacticalMarch() {
      if (tacticalMode !== 'march' || onlineUnitFirst() || !sameModeContext(tacticalContext) || summerMode !== 'uncommitted') return;
      select(null);
      refreshPortrait();
    },
    resetPanelDefaults() { dockMinimised = true; topMinimised = true; save(); applyDock(); },
    refresh() { applyProportional(); applySizes(); },
    requireCommand() { schedulePhoneAllocation(); },
    confirmAssaultSelection() {
      const context = requestedAssaultContext;
      requestedAssaultContext = null;
      if (!sameModeContext(context) || !screen.hasAttribute('data-portrait-play') || !canPrepare('attack',controls.get(activeFaction))) return;
      if (selected) select(null);
      enterTacticalMode('attack');
      setView();
      refreshPortrait();
    },
  };
})();
