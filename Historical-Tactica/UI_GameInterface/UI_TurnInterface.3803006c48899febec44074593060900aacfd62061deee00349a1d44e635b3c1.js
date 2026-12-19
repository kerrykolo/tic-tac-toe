// ======================================================
// UI.TurnInterface
// ======================================================
// PURPOSE: Existing game functions grouped by responsibility.
// Shared classic-script state remains authoritative.
// ======================================================

  function appendTurnEvent(message) {
    if (!season) return;
    if (!currentTurnEntries) {
      const group = document.createElement('section');
      const heading = document.createElement('h3');
      heading.textContent = `Turn ${turn} · Faction ${activeFaction}`;
      currentTurnEntries = document.createElement('ul');
      group.append(heading, currentTurnEntries);
      turnLog.prepend(group);
      turnLogEmpty.hidden = true;
    }
    const entry = document.createElement('li');
    const phase = season[0].toUpperCase() + season.slice(1);
    entry.textContent = `${phase} · ${message}`;
    currentTurnEntries.append(entry);
  }

  function rewindTurnLog(count) {
    while (currentTurnEntries && currentTurnEntries.childElementCount > count) {
      currentTurnEntries.lastElementChild.remove();
    }
  }

  function turnLogSize() {
    return currentTurnEntries?.childElementCount ?? 0;
  }

  function displayedOperation() {
    if (!isSummerOpen()) return null;
    if (summerMode === 'forcedMarch' || moving === 'forcedMarch') return 'forcedMarch';
    if (summerMode === 'charge') return 'charge';
    if (summerMode === 'combat' || targeting === 'attack') return 'combat';
    return null;
  }

  function updateOperationControls() {
    const mode = displayedOperation();
    const screen = table.closest('.board-screen');
    if (mode) screen.dataset.operation = mode;
    else delete screen.dataset.operation;
    operationControls.hidden = mode !== 'forcedMarch';
    document.querySelector('#operation-finish').hidden = operationControls.hidden;
    if (mode === 'forcedMarch') {
      forcedMarchReadout.textContent = summerMode === 'forcedMarch'
        ? `Faction mode · Forced March · ${forcedMarchPoints} movement points left`
        : `Prepare faction Forced March · ${movementBudget('forcedMarch')} movement points · First move costs ${initialOperationSupply()} Supply`;
    }
    attackControls.hidden = mode !== 'combat' || Boolean(pendingAdvance);
    endAttackAction.hidden = attackControls.hidden;
    const { actions } = controls.get(activeFaction);
    if (commandTurnActions.firstElementChild !== actions) commandTurnActions.replaceChildren(actions);
    actions.hidden = !isSummerOpen() || Boolean(mode || pendingAdvance);
    chargeControls.hidden = mode !== 'charge';
    cancelChargeAction.hidden = !chargeStart;
    finishChargeAction.hidden = mode !== 'charge' || awaitingChainChoice || Boolean(pendingAdvance);
    battlefieldHud.requireCommand(!isCpuSpectatorMatch()&&Boolean(mode || pendingAdvance));
    refreshSpectatorStatus();
    commandInstructions.hidden = Boolean(mode || pendingAdvance);
    commandInstructions.textContent = winner ? 'Match complete.' : deploying
      ? 'Select a unit card or review deployment on the battlefield.'
      : 'Select a friendly unit to open its actions.';
    const chainChoice = mode === 'charge' && awaitingChainChoice && chargeUnit;
    chainChargePrompt.hidden = endChargeTurnAction.hidden = !chainChoice;
    if (chainChoice) {
      const canAttack = attackTargets(chargeUnit, 'charge').length > 0;
      let canReposition = false;
      if (!canAttack && canUseAPMovement()) {
        const { destinations, budget } = movementPlan(chargeUnit, 'AP', null, true);
        canReposition = [...destinations.values()].some(cost => cost <= budget);
      }
      const cost = chainChargeSupplyCost(chargeUnit);
      const hasSupply = controls.get(activeFaction).supply >= cost;
      continueChargeAction.disabled = !canBuyChainCharge(chargeUnit) || (!canAttack && !canReposition);
      document.querySelector('#chain-charge-cost').textContent =
        isEncircled(chargeUnit) ? 'Encircled units cannot Chain Charge.'
          : !hasSupply ? 'Chain Charge requires 1 Supply.'
          : canAttack || canReposition ? (cost ? 'Spend 1 Supply to continue with this unit.' : 'Divine Frenzy · Free Chain Charge.')
          : 'No legal move or attack is available.';
    }
    if (mode === 'charge') {
      if (pendingAdvance?.resource === 'charge-reposition') {
        chargeReadout.textContent = 'Reposition after the kill · 0 AP · 0 Supply · Ignores enemy ZOC';
      } else if (awaitingChainChoice) {
        chargeReadout.textContent = 'Choose whether to continue the charge.';
      } else {
        const label = chainCharge ? 'Chain Charge' : 'Charge';
        chargeReadout.textContent = `${label} · ${remainingAP} AP left. Move to a highlighted tile or select an enemy to attack.`;
      }
    }
  }

  function updateSummerReadout() {
    const panel = controls.get(activeFaction);
    panel.ap.textContent = remainingAP;
    panel.supplyCounter.textContent = panel.supply;
    const provisionWarning = document.querySelector('#provision-decay-warning');
    const provision = predictWinterResources({supply:panel.supply,ap:remainingAP,operation:summerMode});
    const provisionAP = provision.eligibleAP;
    provisionWarning.hidden = season !== 'summer' || !provision.decay || Boolean(winner);
    provisionWarning.textContent = provisionWarning.hidden ? '' : lastStandActive() ? 'Last Stand: lose 1 Supply at the end of this turn; no recovery.' : `Provision Decay: Ending your turn with ${provisionAP} unused AP and ${panel.supply} Supply will cause ${provision.decay} Supply to decay. Projected Winter Supply: ${provision.finalSupply}/${modifiers.supplyCap}.`;
    seasonIndicator.hidden = !season;
    seasonIndicator.dataset.season = season ?? '';
    for (const step of seasonIndicator.querySelectorAll('[data-season]')) {
      if (step.dataset.season === season) step.setAttribute('aria-current', 'step');
      else step.removeAttribute('aria-current');
    }
    document.querySelector('#season-turn').textContent =
      `Faction ${activeFaction} · Turn ${turn} · ${remainingAP} AP · ${panel.supply}/${modifiers.supplyCap} Supply`;
    const mode = document.querySelector('#season-mode');
    mode.hidden = season !== 'summer';
    mode.textContent = `Operation · ${chainCharge ? 'Chain Charge' : (summerMode === 'combat' ? 'Coordinated Assault' : operationTitles[summerMode])}${summerMode === 'forcedMarch' ? ` · ${forcedMarchPoints} movement points left` : ''}`;
    updateOperationControls();
    if (!unitActions.hidden && selected) {
      updateUnitActions();
      positionUnitActions();
    }
  }

  function renderSpringRedeployment(body) {
    if (!springRedeploymentOpen()) return;
    const originTurn=turnStats, originMap=matchMap;
    const units=redeploymentReserve(), cells=redeploymentDestinations(activeFaction);
    // Older saves may contain pre-purchase assignments. Convert their reserve
    // identities into a selection; no historical draft has spent resources.
    const selected=(turnStats.redeploymentSelection??(turnStats.redeploymentDraft??[]).map(([u])=>u)).filter(u=>units.includes(u)).slice(0,4);
    turnStats.redeploymentSelection=selected;
    delete turnStats.redeploymentDraft;delete turnStats.redeploymentPending;
    const quote=redeploymentPurchaseQuote(selected), panel=controls.get(activeFaction);
    const rival=Math.max(...[...controls].filter(([id])=>id!==activeFaction).map(([,p])=>p.victoryPoints));
    const cost=quote?.vp??0;
    const summary=document.createElement('div');
    summary.className='spring-execution-resources';
    for(const [label,value] of [['Total cost',quote?cost+' VP + 1 Supply':'Select eligible units'],['Supply',panel.supply+' → '+(panel.supply-(quote?1:0))],['VP lead',(panel.victoryPoints-rival)+' → '+(panel.victoryPoints-cost-rival)],['Total VP',panel.victoryPoints+' → '+(panel.victoryPoints-cost)]]){
      const row=document.createElement('p');row.textContent=label+' · '+value;summary.append(row);
    }
    body.append(summary);
    const actions=document.createElement('div');actions.className='spring-execution-actions';body.append(actions);
    const button=(id,label,handler,disabled=false,pressed=false)=>{
      const node=document.createElement('button');node.type='button';node.id=id;node.textContent=label;node.disabled=disabled;
      node.setAttribute('aria-pressed',String(pressed));node.onclick=()=>{if(node.isConnected&&turnStats===originTurn&&matchMap===originMap&&springRedeploymentOpen()&&turnStats.redeploymentSelection===selected)handler();};(id==='spring-redeploy-confirm'?body:actions).append(node);
    };
    for(const unit of units){
      const chosen=selected.includes(unit), cost=redeploymentUnitVP(unitCards.get(unit),earnedLapBonus(panel.victoryPoints));
      button('spring-redeploy-unit-'+unit.dataset.number,`${chosen?'Selected · ':''}${unitCards.get(unit).stats.unitName} #${unit.dataset.number} · ${cost} VP`,()=>{
        turnStats.redeploymentSelection=chosen?selected.filter(u=>u!==unit):[...selected,unit];renderSeasonDialog();persistBattle();
      },!chosen&&!redeploymentPurchaseQuote([...selected,unit]),chosen);
    }
    button('spring-redeploy-clear','Clear selection',()=>{turnStats.redeploymentSelection=[];renderSeasonDialog();persistBattle();},!selected.length);
    button('spring-redeploy-confirm',quote?`Purchase ${selected.length} · ${quote.vp} VP + 1 Supply`:'Confirm purchase',()=>purchaseSpringRedeployment(selected),!quote);
  }

  function clearSummerRedeploymentPresentation(){
    board.removeAttribute('data-summer-redeployment');
    seasonDialog.removeAttribute('data-summer-redeployment');
    for(const cell of table.querySelectorAll('.redeployment-target,.redeployment-assigned')){
      cell.classList.remove('redeployment-target','redeployment-assigned');
      cell.removeAttribute('data-redeployment-label');
    }
  }

  function renderSummerRedeployment(){
    clearSummerRedeploymentPresentation();
    if(!summerRedeploymentPending())return;
    const originTurn=turnStats, originMap=matchMap;
    const units=turnStats.redeploymentPurchased, sites=redeploymentDestinations(activeFaction);
    const draft=turnStats.redeploymentDraft=(turnStats.redeploymentDraft??[]).filter(([u,c])=>units.includes(u)&&sites.includes(c));
    const unit=units.find(u=>!draft.some(([chosen])=>chosen===u));
    board.setAttribute('data-summer-redeployment','');
    seasonDialog.setAttribute('data-summer-redeployment','');
    seasonDialog.dataset.season='summer';
    seasonDialog.querySelector('.battle-footer').hidden=true;

    document.querySelector('#season-title').textContent='Summer · Deploy reinforcements';
    const body=document.querySelector('#season-body');body.replaceChildren();
    const summary=document.createElement('p');
    summary.textContent=unit?`Place ${unitCards.get(unit).stats.unitName} #${unit.dataset.number} · ${draft.length}/${units.length}`:`All ${units.length} units assigned. Confirm deployment.`;
    body.append(summary);
    const button=(id,label,handler,disabled=false)=>{
      const b=document.createElement('button');b.type='button';b.id=id;b.textContent=label;b.disabled=disabled;b.onclick=()=>{if(b.isConnected&&turnStats===originTurn&&matchMap===originMap&&turnStats.redeploymentPurchased===units&&summerRedeploymentPending()&&!isGamePaused())handler();};body.append(b);return b;
    };
    if(sites.length<units.length){
      summary.textContent='Not enough legal destinations. Cancel this batch to recover its original VP and Supply.';
      button('spring-redeploy-recover','Cancel and refund',recoverImpossibleRedeployment);
    }
    for(const [u,c] of draft){c.classList.add('redeployment-assigned');c.dataset.redeploymentLabel='#'+u.dataset.number;}
    for(const cell of sites){
      if(!unit||draft.some(([,c])=>c===cell))continue;
      cell.classList.add('redeployment-target');
      const b=button('spring-redeploy-cell-'+cell.parentElement.sectionRowIndex+'-'+cell.cellIndex,
        String.fromCharCode(65+cell.cellIndex)+(cell.parentElement.sectionRowIndex+1),()=>{
          if(!summerRedeploymentPending()||isGamePaused()||turnStats.redeploymentDraft.some(([u])=>u===unit)||!redeploymentDestinations(activeFaction).includes(cell)||turnStats.redeploymentDraft.some(([,c])=>c===cell))return;
          turnStats.redeploymentDraft.push([unit,cell]);renderSummerRedeployment();persistBattle();
        });
      b.className='redeployment-coordinate';
    }
    button('spring-redeploy-clear','Clear placements',()=>{if(!summerRedeploymentPending()||isGamePaused())return;turnStats.redeploymentDraft=[];renderSummerRedeployment();persistBattle();},!draft.length);
    button('spring-redeploy-confirm','Confirm deployment',finishSummerRedeployment,!!unit);
    if(seasonDialog.matches(':modal'))closeForRestore(seasonDialog);
    if(!seasonDialog.open)seasonDialog.show();
  }

  function redeploymentTileAction(cell){
    if(!summerRedeploymentPending()||!cell?.classList.contains('redeployment-target'))return null;
    return 'spring-redeploy-cell-'+cell.parentElement.sectionRowIndex+'-'+cell.cellIndex;
  }

  const phaseInfo = document.createElement('aside');
  phaseInfo.id = 'phase-info';
  phaseInfo.hidden = true;
  phaseInfo.setAttribute('role', 'region');
  phaseInfo.setAttribute('aria-live','polite');
  phaseInfo.setAttribute('aria-labelledby', 'phase-label');
  let phaseAnchor;
  function closeSeasonInfo() {
    phaseAnchor?.setAttribute('aria-expanded', 'false');
    phaseAnchor = null;
    phaseInfo.hidden = true;
  }
  function positionSeasonInfo() {
    if (!phaseAnchor) return;
    const icon = phaseAnchor.querySelector('i');
    const r = icon.getBoundingClientRect();
    const d = seasonDialog.getBoundingClientRect();
    if (!phaseAnchor.isConnected || r.bottom < d.top || r.top > d.bottom) return closeSeasonInfo();
    positionInfoPopup(phaseInfo, icon, closeSeasonInfo);
  }
  function phaseGroup(title, rows) {
    const section = document.createElement('section');
    section.className = 'phase-group';
    const h = document.createElement('h3');
    h.textContent = title;
    section.append(h);
    for (const [label, value, lines] of rows) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'phase-row';
      btn.innerHTML = '<span></span><strong></strong><i aria-hidden="true">i</i>';
      btn.firstChild.textContent = label;
      btn.children[1].textContent = value;
      btn.setAttribute('aria-expanded', 'false');
      btn.setAttribute('aria-controls', 'phase-info');
      btn.addEventListener('keydown', (e) => e.stopPropagation());
      btn.onclick = (e) => {
        e.stopPropagation();
        const same = phaseAnchor === btn;
        closeSeasonInfo();
        if (same) return;
        ruleTooltip.hide();
        phaseAnchor = btn;
        btn.setAttribute('aria-expanded', 'true');
        phaseInfo.innerHTML = '<button type="button" aria-label="Close">×</button><h3 id="phase-label"></h3>';
        phaseInfo.children[1].textContent = label;
        phaseInfo.firstChild.onkeydown = (e) => e.stopPropagation();
        phaseInfo.firstChild.onclick = (e) => {
          e.stopPropagation();
          closeSeasonInfo();
          btn.focus({ preventScroll: true });
        };
        for (const line of lines.filter(Boolean)) {
          const p = document.createElement('p');
          p.textContent = line;
          phaseInfo.append(p);
        }
        phaseInfo.hidden = false;
        positionSeasonInfo();
      };
      section.append(btn);
    }
    document.querySelector('#season-body').append(section);
    return section;
  }
  function payoutLines(data, total) {
    if (turnStats.badHarvestSkipped) return ['Bad Harvest · Payout skipped for all factions'];
    if (!data) return ['Recorded payout  +' + total + ' VP', 'Breakdown unavailable for this save.'];
    return [
      total &&
        data.scoringSettlements &&
        data.scoringSettlements +
          (data.scoringSettlements === 1 ? ' scoring settlement  +' : ' scoring settlements  +') +
          data.scoringSettlements * (data.townVP ?? modifiers.townVP) +
          ' VP',
      data.lapBonus && 'Lap Bonus  +' + data.lapBonus + ' VP',
      data.commerce && 'Commerce  +' + data.commerce + ' VP' + (data.lapBonus ? ' (×' + (1 + data.lapBonus) + ')' : ''),
      'Total  +' + total + ' VP',
    ];
  }
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (phaseAnchor && !phaseInfo.contains(e.target) && !phaseAnchor.contains(e.target)) closeSeasonInfo();
    },
    true,
  );
  window.addEventListener(
    'keydown',
    (e) => {
      if (phaseAnchor && e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        phaseAnchor.focus({ preventScroll: true });
        closeSeasonInfo();
      }
    },
    true,
  );
  for (const t of [window, window.visualViewport])
    for (const k of ['scroll', 'resize']) t?.addEventListener(k, positionSeasonInfo, true);
  document.addEventListener('DOMContentLoaded', () => {
    phaseInfo.addEventListener('click',event=>event.stopPropagation());
    seasonDialog.append(phaseInfo);
    seasonDialog.addEventListener('close', closeSeasonInfo);
  });

  function seasonVPDetails(ts, standings, finalVP) {
    const w = ts.winter,
      a = w.awards;
    const lines = [];
    if (Number.isFinite(ts.openingVP)) {
      lines.push('Opening score  ' + ts.openingVP + ' VP');
      if (a && ts.openingVP + (ts.agricultureVP || 0) + a.combat + a.raids - (a.townCost || 0) - a.redeployment === w.beforeVP) {
        if (ts.agricultureVP) lines.push('Agriculture  +' + ts.agricultureVP + ' VP');
        if (a.redeployment) lines.push('Redeployment  −' + a.redeployment + ' VP');
        if (a.combat) lines.push('Combat  +' + a.combat + ' VP');
        if (a.townCost) lines.push('Town raids  −' + a.townCost + ' VP');
        if (a.raids) lines.push('Raiding  +' + a.raids + ' VP');
      } else if (Number.isFinite(w.beforeVP)) lines.push('Before payout  ' + w.beforeVP + ' VP');
    }
    return [...lines, 'Winter payout  +' + w.income + ' VP', 'Final score  ' + finalVP + ' VP', standings];
  }
  function seasonAPDetails(ts) {
    const w = ts.winter;
    if (!Number.isFinite(ts.summerAP))
      return ['Unused AP  ' + w.unusedAP, 'Eligible for recovery  ' + w.eligibleAP];
    const used = ts.summerAP - w.unusedAP;
    const movement = ts.movementAP;
    const recorded = movement + ts.attackAP + ts.raidAP + (w.forcedMarchAP || 0) + (ts.barterAP || 0);
    return [
      'Starting AP  ' + ts.summerAP,
      ...(recorded === used
        ? [
            movement && 'Movement  −' + movement,
            ts.attackAP && 'Assault  −' + ts.attackAP,
            ts.raidAP && 'Raiding  −' + ts.raidAP,
            w.forcedMarchAP && 'Forced March  −' + w.forcedMarchAP,
            ts.barterAP && 'Bartering  −' + ts.barterAP,
          ]
        : ['Net AP change  ' + (used > 0 ? '−' + used : -used), 'Action breakdown unavailable']),
      'Unused AP  ' + w.unusedAP,
      'Eligible for recovery  ' + w.eligibleAP,
    ];
  }
  function renderSpringAP(display, row) {
    const faces =
      turnStats.roll === null ? Array(turnStats.springDiceCount).fill(0) : (turnStats.dice ?? [turnStats.roll]);
    const pips = [[], [4], [0, 8], [0, 4, 8], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]];
    for (const face of faces) {
      const die = document.createElement('div');
      die.className = 'spring-die';
      die.setAttribute('role', 'img');
      die.setAttribute('aria-label', face ? 'Rolled ' + face : 'Not rolled');
      for (let i = 0; i < 9; i++) {
        const pip = document.createElement('span');
        if (pips[face]?.includes(i)) pip.className = 'pip';
        die.append(pip);
      }
      if (!face) die.textContent = '?';
      row.append(die);
    }
    const note = document.createElement('p');
    note.textContent = lastStandActive()
      ? 'Last Stand · No Bad Harvest'
      : turnStats.roll === 1
        ? turnStats.badHarvestSkipped
          ? 'Bad Harvest · Summer and VP payout skipped'
          : 'Bad Harvest · 1 Supply spent'
        : turnStats.resupplied
          ? 'Resupply · +' + turnStats.resupplied + ' AP'
          : '';
    if (note.textContent) display.append(note);
    if (turnStats.bountifulHarvest || turnStats.agricultureVP) {
      const harvest = document.createElement('p');
      harvest.textContent = [
        turnStats.bountifulHarvest && 'Bountiful Harvest raised the roll to 3',
        turnStats.agricultureVP && `Agriculture +${turnStats.agricultureVP} VP`,
      ]
        .filter(Boolean)
        .join(' · ');
      display.append(harvest);
    }
  }
  function renderSeasonDialog(scoring) {
    closeSeasonInfo();
    if(seasonDialog.hasAttribute('data-spring-inspection')){
      seasonDialog.removeAttribute('data-spring-inspection');
      if(seasonDialog.open&&!seasonDialog.matches(':modal')&&!onlineMatch&&!isGamePaused()){
        closeForRestore(seasonDialog);seasonDialog.showModal();
      }
    }
    if (summerRedeploymentPending()) {
      renderSummerRedeployment();
      return;
    }
    clearSummerRedeploymentPresentation();
    const panel = controls.get(activeFaction);
    const body = document.querySelector('#season-body');
    seasonDialog.dataset.season = season;
    seasonDialog.removeAttribute('data-redeployment-view');
    seasonDialog.removeAttribute('data-logistics-view');
    seasonDialog.querySelectorAll('#spring-logistics-open,#spring-inspection-open').forEach(node=>node.remove());
    seasonDialog.querySelector('.battle-footer').hidden = false;
    document.querySelector('#season-title').textContent = seasonTitles[season];
    body.replaceChildren();

    function paragraph(text) {
      const line = document.createElement('p');
      line.textContent = text;
      body.append(line);
    }

    const structures = table.querySelectorAll(`.base-marker[data-faction="${activeFaction}"]`);
    const outposts = [...structures].filter((structure) =>
      structure.classList.contains('outpost-marker'),
    ).length;
    const projection = victoryIncome(activeFaction, panel.victoryPoints, scoring);
    const { towns, controlled, contested, scoringSettlements } = projection;
    const territory = [
      ['Controlled bases', structures.length - outposts],
      ['Controlled outposts', outposts],
      ['Town and outpost garrisons', towns],
      ['Settlements controlled', controlled],
      ['Settlements scoring', scoringSettlements],
      ...(contested ? [['Tied settlements', contested]] : []),
    ];

    paragraph(`Faction ${activeFaction} · Turn ${turn}`);
    if (season !== 'winter' && lastStandActive())
      paragraph(`Last Stand · ${panel.supply} Supply remaining · lose 1 Supply at the end of your turn.`);
    const { springDiceCount } = turnStats;
    const waitingForRoll = season === 'spring' && turnStats.roll === null;
    springRoll.hidden = springResupply.hidden = season !== 'spring';
    document.querySelector('#spring-redeploy-open').hidden = season !== 'spring';

    springRoll.disabled = !waitingForRoll;
    springRoll.textContent = 'Harvest (Roll AP)';
    const resupplyGain = Math.min(modifiers.resupplyAP, modifiers.apCap - remainingAP);
    springResupply.disabled =
      turnStats.roll === null ||
      (turnStats.roll === 1 && !lastStandActive()) ||
      turnStats.resupplied ||
      turnStats.redeployed ||
      panel.supply < 1 ||
      resupplyGain === 0;
    springResupply.textContent = 'Resupply (-1 Supply)';
    seasonNext.disabled = waitingForRoll || (season === 'spring' && turnStats.badHarvestSkipped);
    if (season === 'spring') {
      const sites = new Set([...structures].map((node) => node.closest('td')));
      for (const cell of table.querySelectorAll(townSiteSelector)) {
        const unit = cell.querySelector('.unit');
        const leaders = modifiers.contestedSettlements
          ? settlementLeaders(cell)
          : isCombatant(unit)
            ? [unit.dataset.faction]
            : [];
        if (leaders.length === 1 && leaders[0] === activeFaction) sites.add(cell);
      }
      const count = table.querySelectorAll('td > .unit[data-faction="' + activeFaction + '"]').length;
      const rank = 1 + [...controls.values()].filter((c) => c.victoryPoints > panel.victoryPoints).length;
      const income = projection.total;
      const rival = Math.max(
        ...[...controls].filter(([id]) => id !== activeFaction).map(([, p]) => p.victoryPoints),
      );
      const diff = panel.victoryPoints - rival;
      const ts = turnStats;
      phaseGroup('Resources', [
        [
          'Victory Points',
          panel.victoryPoints + ' VP · #' + rank,
          [
            (ts.agricultureVP || ts.redeploymentPaidVP) && Number.isFinite(ts.openingVP) && 'Opening score  ' + ts.openingVP + ' VP',
            ts.agricultureVP &&
              'Agriculture  +' +
                ts.agricultureVP +
                ' VP' +
                (ts.agricultureBase ? ' from ' + ts.agricultureBase + ' Farmers' : ''),
            ts.redeploymentPaidVP && 'Redeployment  −' + ts.redeploymentPaidVP + ' VP',
            'Your score  ' + panel.victoryPoints + ' VP',
            'Highest rival  ' + rival + ' VP',
            diff ? Math.abs(diff) + ' VP ' + (diff > 0 ? 'ahead' : 'behind') : 'Tied for first',
          ],
        ],
        [
          'Supply',
          panel.supply + ' / ' + modifiers.supplyCap,
          [
            'Starting Supply  ' + ts.startingSupply,
            ts.villageSupplyGained && 'Village  +' + ts.villageSupplyGained,
            ts.resupplied && 'Resupply  −1',
            ts.redeployed && 'Redeployment  −1',
            ts.badHarvestSupplyGained && 'Bad Harvest  +' + ts.badHarvestSupplyGained,
            ts.roll === 1 && !lastStandActive() && !ts.badHarvestSkipped && 'Bad Harvest  −1',
            'Available  ' + panel.supply,
          ],
        ],
        window.matchMedia('(max-width: 760px) and (orientation: portrait)').matches ? [
          'VP lead',
          (diff > 0 ? '+' : '') + diff,
          ['Your score  ' + panel.victoryPoints + ' VP', 'Highest rival  ' + rival + ' VP'],
        ] : [
          'Projected income',
          '+' + (ts.badHarvestSkipped ? 0 : income) + ' VP',
          payoutLines(projection, income),
        ],
      ]);
      const readiness = phaseGroup('Action Points', [
        [
          'Action Points',
          waitingForRoll ? 'Awaiting harvest' : remainingAP + ' AP',
          waitingForRoll
            ? [springDiceCount === 1 ? 'Roll one die for AP.' : 'Roll two dice and keep the higher result.']
            : [
                ts.guaranteedRoll && 'Last Stand · Guaranteed sixes',
                ts.dice && 'Dice  ' + ts.dice.join(' · '),
                ts.dice && 'Highest roll  ' + Math.max(...ts.dice),
                ts.bountifulHarvest && 'Bountiful Harvest raised the roll to 3',
                ts.roll === 1 &&
                  !lastStandActive() &&
                  (ts.badHarvestSkipped ? 'Bad Harvest · Skip Summer' : 'Bad Harvest · 1 Supply for 5 AP'),
                ts.resupplied && 'Resupply  +' + ts.resupplied + ' AP',
                'AP cap  ' + modifiers.apCap,
                'Available  ' + remainingAP + ' AP',
              ],
        ],
      ]);
      const open = document.querySelector('#spring-redeploy-open');
      open.disabled =
        !springRedeploymentOpen() ||
        !redeploymentReserve().some((unit) =>
          redeploymentDestinations(activeFaction).some((cell) => planSpringRedeployment([[unit, cell]])),
        );
      open.onclick = () => {
        if (open.disabled || !springRedeploymentOpen()) return;
        turnStats.redeploymentView = true;
        renderSeasonDialog();
        persistBattle();
        document.querySelector('#season-title').focus({ preventScroll: true });
      };
      if (
        springRedeploymentOpen() &&
        (turnStats.redeploymentView ||
          turnStats.redeploymentSelection?.length ||
          turnStats.redeploymentDraft?.length ||
          turnStats.redeploymentPending)
      ) {
        turnStats.redeploymentView = true;
        seasonDialog.setAttribute('data-redeployment-view', '');
        seasonDialog.querySelector('.battle-footer').hidden = true;
        document.querySelector('#season-title').textContent = 'Spring · Redeployment';
        body.replaceChildren();
        renderSpringRedeployment(body);
        const back = document.createElement('button');
        back.textContent = 'Back to Manage Logistics';
        back.type = 'button';
        back.id = 'spring-redeploy-back';
        back.onclick = () => {
          delete turnStats.redeploymentView;
          delete turnStats.redeploymentDraft;
          delete turnStats.redeploymentPending;
          delete turnStats.redeploymentSelection;
          renderSeasonDialog();
          persistBattle();
          document.getElementById('spring-logistics-open')?.click();
          document.querySelector('#season-title').focus({ preventScroll: true });
        };
        body.append(back);
      }
      if (!seasonDialog.hasAttribute('data-redeployment-view')) {
        readiness.classList.add('spring-ap-focus');
        const ap = readiness.querySelector('.phase-row:last-child strong');
        ap.setAttribute('aria-live', 'polite');
        const dice = document.createElement('span');
        dice.className = 'phase-dice';
        ap.prepend(dice);
        renderSpringAP(body, dice);
      }
      if (turnStats.redeploymentPurchased?.length)
        paragraph(
          `${turnStats.redeploymentPurchased.length} purchased reinforcements will deploy before Summer operations.`,
        );
      if (!seasonDialog.hasAttribute('data-redeployment-view')) {
        const logistics = document.createElement('button');
        logistics.type = 'button';
        logistics.id = 'spring-logistics-open';
        logistics.textContent = 'Manage Logistics';
        const springFooter=seasonDialog.querySelector('.battle-footer');
        springFooter.append(logistics);
        if(!onlineMatch&&!isCpuFaction(activeFaction)){
          const inspect=document.createElement('button');inspect.type='button';inspect.id='spring-inspection-open';inspect.textContent='View Battlefield';
          inspect.onclick=()=>{
            if(season!=='spring'||!seasonDialog.open||isGamePaused()||badHarvestDialog.open||onlineMatch)return;
            closeSeasonInfo();
            const originTurn=turnStats,originMap=matchMap;
            const back=document.createElement('button');back.type='button';back.id='spring-inspection-return';back.textContent='Return to Spring';
            back.onclick=()=>{
              if(turnStats!==originTurn||matchMap!==originMap||season!=='spring'||isGamePaused())return;
              seasonDialog.removeAttribute('data-spring-inspection');
              closeForRestore(seasonDialog);seasonDialog.showModal();renderSeasonDialog();
              document.getElementById('spring-inspection-open')?.focus();
            };
            body.replaceChildren(back);
            seasonDialog.setAttribute('data-spring-inspection','');
            closeForRestore(seasonDialog);seasonDialog.show();back.focus();
          };
          springFooter.append(inspect);
        }else if(onlineMatch){
          const inspect=document.createElement('button');inspect.type='button';inspect.id='spring-inspection-open';inspect.textContent='View Battlefield';
          inspect.onclick=()=>seasonDialog.querySelector('[data-online-view-board]')?.click();
          springFooter.append(inspect);
        }
        logistics.onclick = () => {
          if(onlineMatch && (onlineMatch.disconnected || onlineFactionForDecision()!==onlineMatch.faction)) return;
          closeSeasonInfo();
          seasonDialog.setAttribute('data-logistics-view','');
          const viewer = document.createElement('section');
          viewer.className = 'spring-logistics-view';
          const title = document.querySelector('#season-title');
          title.textContent = 'Manage Logistics';
          const resources = document.createElement('div');
          resources.className = 'spring-logistics-resources';
          for (const [label,value] of [['VP lead',(diff>0?'+':'')+diff],['Supply',panel.supply+' / '+modifiers.supplyCap],['Action Points',remainingAP+' AP'],['Total VP',panel.victoryPoints+' VP']]) {
            const row = document.createElement('p');
            row.textContent = label + ' · ' + value;
            resources.append(row);
          }
          const tabs = document.createElement('div');
          tabs.className = 'spring-logistics-tabs';
          const conversion = document.createElement('p');
          conversion.className = 'spring-logistics-conversion';
          const commit = document.createElement('button');
          commit.type = 'button'; commit.textContent = 'Commit'; commit.className = 'primary';
          const choices = [
            ['Resupply','1 Supply → '+resupplyGain+' AP',springResupply],
            ['Forced Harvest','3 VP → 1 AP',null],
            ['Redeploy','1 Supply + VP → Redeploy',open]
          ];
          function choose(index) {
            const [,rate,action] = choices[index];
            conversion.textContent = rate;
            [...tabs.children].forEach((b,i)=>b.setAttribute('aria-pressed',String(i===index)));
            commit.disabled = index !== 1 && (!action || action.disabled);
            commit.onclick = () => {
              if(season!=='spring' || !seasonDialog.open || !commit.isConnected || (onlineMatch && (onlineMatch.disconnected || onlineFactionForDecision()!==onlineMatch.faction))) return;
              if(index===1){
                title.textContent='Spring · Forced Harvest';
                const execution=document.createElement('section');execution.className='spring-execution-view';
                const top=document.createElement('div');top.className='spring-execution-resources';
                const bottom=document.createElement('div');bottom.className='spring-execution-actions spring-forced-harvest';
                const rate=document.createElement('p');rate.textContent='3 VP → 1 AP';
                const selector=document.createElement('div');selector.className='spring-harvest-selector';
                const minus=document.createElement('button');minus.type='button';minus.textContent='−';minus.setAttribute('aria-label','Decrease AP');
                const amount=document.createElement('strong');amount.setAttribute('aria-live','polite');
                const plus=document.createElement('button');plus.type='button';plus.textContent='+';plus.setAttribute('aria-label','Increase AP');
                const limit=Math.max(0,Math.min(modifiers.apCap-remainingAP,Math.floor(panel.victoryPoints/3)));
                let quantity=Math.min(1,limit);
                function refresh(){
                  const cost=quantity*3;
                  top.replaceChildren();
                  for(const [label,value] of [['Total cost',cost+' VP'],['VP lead',diff+' → '+(diff-cost)],['Action Points',remainingAP+' → '+(remainingAP+quantity)],['Total VP',panel.victoryPoints+' → '+(panel.victoryPoints-cost)]]){
                    const row=document.createElement('p');row.textContent=label+' · '+value;top.append(row);
                  }
                  amount.textContent=quantity+' AP';minus.disabled=quantity===0;plus.disabled=quantity>=limit;
                }
                minus.onclick=()=>{if(quantity>0){quantity--;refresh();}};
                plus.onclick=()=>{if(quantity<limit){quantity++;refresh();}};
                selector.append(minus,amount,plus);
                const note=document.createElement('p');note.textContent='Preview only · Not yet available';
                bottom.append(rate,selector,note);
                const footer=document.createElement('div');footer.className='spring-execution-footer';
                const backButton=document.createElement('button');backButton.type='button';backButton.textContent='Back';
                backButton.onclick=()=>{title.textContent='Manage Logistics';body.replaceChildren(viewer);};
                const confirm=document.createElement('button');confirm.type='button';confirm.className='primary';confirm.textContent='Confirm';confirm.disabled=true;
                footer.append(backButton,confirm);execution.append(top,bottom,footer);body.replaceChildren(execution);refresh();return;
              }
              if(!action || action.disabled || season!=='spring' || !seasonDialog.open) return;
              if(index===2){action.click();return;}
              title.textContent='Spring · Resupply';
              const execution=document.createElement('section');execution.className='spring-execution-view';
              const top=document.createElement('div');top.className='spring-execution-resources';
              for(const [label,value] of [['Total cost','1 Supply'],['Supply',panel.supply+' → '+(panel.supply-1)],['Action Points',remainingAP+' → '+(remainingAP+resupplyGain)],['Total VP',panel.victoryPoints+' VP']]){
                const row=document.createElement('p');row.textContent=label+' · '+value;top.append(row);
              }
              const bottom=document.createElement('div');bottom.className='spring-execution-actions';bottom.textContent='1 Supply → '+resupplyGain+' AP';
              const footer=document.createElement('div');footer.className='spring-execution-footer';
              const returnButton=document.createElement('button');returnButton.type='button';returnButton.textContent='Back';
              returnButton.onclick=()=>{title.textContent='Manage Logistics';body.replaceChildren(viewer);};
              const confirm=document.createElement('button');confirm.type='button';confirm.className='primary';confirm.textContent='Confirm';
              confirm.onclick=()=>{if(confirm.isConnected&&!action.disabled&&season==='spring'&&seasonDialog.open&&(!onlineMatch||(!onlineMatch.disconnected&&onlineFactionForDecision()===onlineMatch.faction))){if(onlineMatch?.pending)return;action.click();}};
              footer.append(returnButton,confirm);execution.append(top,bottom,footer);body.replaceChildren(execution);
            };
          }
          choices.forEach(([label],index)=>{
            const b=document.createElement('button'); b.type='button'; b.textContent=label;
            b.onclick=()=>choose(index); tabs.append(b);
          });
          const back=document.createElement('button');
          back.type='button'; back.textContent='Back to Spring';
          back.onclick=()=>renderSeasonDialog();
          viewer.append(resources,tabs,conversion,commit,back);
          body.replaceChildren(viewer);
          choose(0);
        };
      }
      seasonNext.textContent = 'Begin Summer';
    } else if (season === 'summer') {
      paragraph(`${remainingAP} AP and ${panel.supply} Supply available.`);
      phaseGroup('Available actions', [
        [
          'March',
          'Reposition your troops.',
          [ruleTooltip.shortRule('march'), 'Available  ' + remainingAP + ' AP'],
        ],
        [
          'Coordinate Assault',
          'Commit your troops to battle.',
          [ruleTooltip.readRule('coordinate-assault')?.definition.textContent.trim()],
        ],
        [
          'Use Supply',
          'Commit supplies to support your troops.',
          Array.from(document.querySelectorAll('#supply-options button:not([data-tooltip-info])'), (b) =>
            b.textContent.split(' · ')[0].trim(),
          ),
        ],
      ]);
      seasonNext.textContent = 'Begin operations';
    } else {
      const { result, unusedAP, eligibleAP, recovery, decay = 0, spent, income, surrenders } = turnStats.winter;
      const highestRival = Math.max(
        ...[...controls.keys()]
          .filter((faction) => faction !== activeFaction)
          .map((faction) => controls.get(faction).victoryPoints),
      );
      const lead = panel.victoryPoints - highestRival;
      const standings = lead < 0 ? `${-lead} VP behind` : lead === 0 ? 'Tied' : `${lead} VP ahead`;
      if (winner) {
        paragraph(document.querySelector('#victory-result').textContent);
        body.lastElementChild.className = 'season-outcome';
      }
      if (result) paragraph(result);
      const ts = turnStats,
        w = ts.winter;
      const change = panel.victoryPoints - ts.openingVP;
      phaseGroup('Replenish', [
        [
          'Supply recovered',
          '+' + recovery,
          [
            'Unused AP  ' + unusedAP,
            eligibleAP !== unusedAP && 'Eligible AP  ' + eligibleAP,
            w.recoveryRate && 'Recovery rate  ' + w.recoveryRate + ' AP per Supply',
            w.lastStand && 'Last Stand prevents recovery',
            ts.badHarvestSkipped && 'Bad Harvest · Summer skipped',
            Number.isFinite(w.supplyBeforeRecovery) && 'Before recovery  ' + w.supplyBeforeRecovery + ' / ' + w.supplyCap,
            'Recovered  +' + recovery,
          ],
        ],
        ['Storage cost', '0 VP', ['Storage costs are not active. No VP is deducted.']],
      ]);
      phaseGroup('Turn results', [
        [
          'Victory Points',
          panel.victoryPoints +
            ' VP' +
            (Number.isFinite(change) ? ' · ' + (change >= 0 ? '+' : '') + change : ''),
          seasonVPDetails(ts, standings, panel.victoryPoints),
        ],
        [
          'Winter income',
          ts.badHarvestSkipped ? 'Skipped' : '+' + income + ' VP',
          payoutLines(w.payout, income),
        ],
        [
          'Supply',
          panel.supply + ' / ' + modifiers.supplyCap,
          [
            'Starting Supply  ' + ts.startingSupply,
            ts.badHarvestSupplyGained && 'Bad Harvest  +' + ts.badHarvestSupplyGained,
            ts.villageSupplyGained && 'Village  +' + ts.villageSupplyGained,
            ts.barterSupplyGained && 'Bartering  +' + ts.barterSupplyGained,
            spent && 'Spent  −' + spent,
            recovery && 'Recovered  +' + recovery,
            decay && (w.lastStand ? 'Last Stand' : 'Decay') + '  −' + decay,
            'Final Supply  ' + panel.supply,
          ],
        ],
      ]);
      phaseGroup('Military report', [
        [
          'Combat',
          ts.kills + ' killed · ' + ts.losses + ' lost',
          [
            'Units moved  ' + ts.moved.size,
            'Attacks attempted  ' + ts.attacks,
            'Enemy losses  ' + ts.kills,
            'Friendly losses  ' + ts.losses,
            ts.baseHits && 'Raids  ' + ts.baseHits,
            ts.outpostsCaptured && 'Outposts captured  ' + ts.outpostsCaptured,
            surrenders && 'Surrenders  ' + surrenders,
          ],
        ],
        [
          'Territory',
          controlled + ' controlled',
          [...territory.map(([k, v]) => k + '  ' + v), 'Last Stand lead  ' + modifiers.victoryLead + ' VP'],
        ],
        ['Action Points', unusedAP + ' unused', seasonAPDetails(ts)],
      ]);
      seasonNext.textContent = winner ? 'View battlefield' : 'End Turn';
    }
    const menuButton = seasonDialog.querySelector('.gameplay-menu-button');
    if (menuButton) {
      menuButton.setAttribute('aria-label', season === 'spring' ? 'Pause game' : 'Menu');
      menuButton.title = season === 'spring' ? 'Pause game' : 'Menu';
    }
    if (!seasonDialog.open) {
      showCpuPresentationDialog(seasonDialog);
      if (waitingForRoll) springRoll.focus();
      else seasonNext.focus();
    }
  }

  function showSupplyOptions(open) {
    supplyOptions.hidden = !open;
    supplyAction.setAttribute('aria-expanded', String(open));
    positionUnitActions();
  }

  // History belongs to one editable roster. Ready and roster replacement end it.
  const placementHistory = new WeakMap();
  function rememberPlacement(unit, source, origin) {
    if (!deploying || onlineMatch || isCpuFaction(unit.dataset.faction)) return;
    const row = controls.get(unit.dataset.faction).tokenRow;
    const history = placementHistory.get(row) || [];
    history.push({unit, source, origin});
    placementHistory.set(row, history);
  }

  function undoPlacement(row, all) {
    if (!deploying || armyPhase || onlineMatch || !row.isConnected ||
        controls.get(deploymentFaction())?.tokenRow !== row || isCpuFaction(deploymentFaction())) return;
    const history = placementHistory.get(row);
    if (!history?.length) return;
    select(null);
    do {
      const {unit, source, origin} = history.pop();
      if (!table.contains(unit) || (source && !row.contains(source))) {
        history.length = 0;
        break;
      }
      if (origin) placeUnit(unit, origin);
      else {
        unit.remove();
        if (Number(unit.dataset.number) === nextUnitNumber - 1) nextUnitNumber--;
        source.dataset.remaining = Number(source.dataset.remaining) + 1;
        source.textContent = unitCards.get(source).stats.unitName + ' · ' + source.dataset.remaining;
      }
    } while (all && history.length);
    renderTerritorialHoldings();
    updateFactionControls();
    persistBattle();
  }

  function renderDeploymentHud(placing) {
    const players = document.querySelector('.deployment-players');
    document.querySelector(".deployment-bar strong").textContent = matchPreset === "custom" ? "Custom Battle" : "Historical Tactica";
    players.replaceChildren(...factionPanels.map(panel => {
      const item = document.createElement('div');
      item.dataset.faction = panel.dataset.faction;
      item.classList.toggle('current', panel.dataset.faction === placing);
      item.textContent = panel.querySelector('.faction-heading').textContent.replace(' (prototype)', '');
      const state = document.createElement('span');
      state.textContent = panel.querySelector('.faction-state').textContent;
      item.append(state);
      return item;
    }));
    if (!placing) return;
    const {tokenRow, ready} = controls.get(placing);
    const panel = tokenRow.parentElement;
    let actions = panel.querySelector('.placement-actions');
    if (!actions) {
      actions = document.createElement('div');
      actions.className = 'placement-actions';
      actions.innerHTML = '<strong></strong><button type="button">Undo</button><button type="button" title="Return all units placed this session to the roster. Keep the Outpost.">Reset units</button>';
      actions.querySelectorAll('button').forEach((button,i) => {
        button.onclick = () => undoPlacement(tokenRow, i === 1);
      });
      panel.append(actions);
    }
    for (const source of tokenRow.querySelectorAll(".unit-source:not(.outpost-source)")) {
      if (!source.querySelector("img") && typeof vrRenderUnit === "function") vrRenderUnit(source);
    }
    const points = [...tokenRow.querySelectorAll('.unit-source:not(.outpost-source)')]
      .reduce((sum, source) => sum + Number(source.dataset.remaining) * deploymentCost(unitCards.get(source)), 0);
    actions.querySelector('strong').textContent = 'DP to place · ' + points + ' / ' + armyBudgets[controls.size];
    for (const button of actions.querySelectorAll('button')) {
      button.hidden = Boolean(onlineMatch) || isCpuFaction(placing);
      button.disabled = !placementHistory.get(tokenRow)?.length;
    }
    ready.textContent = 'Confirm Deployment';
  }

  function updateFactionControls(scoring) {
    table.closest('.board-screen').classList.toggle('is-playing', !deploying);
    const placingFaction = deploying && !armyPhase ? deploymentFaction() : null;
    for (const panel of factionPanels) {
      const faction = panel.dataset.faction;
      panel.querySelector('.faction-heading').textContent = 'Faction ' + faction + (hasCpuControllers() ? (isCpuFaction(faction) ? ' · CPU · ' + cpuDifficultyLabel(cpuControllerOption(factionController(faction))) + ' (prototype)' : ' · You') : '');
      const active = !winner && faction === activeFaction;
      const { ready, tokenRow, apDisplay, end, reset, ap, state, status } = controls.get(faction);
      const canDeploy = faction === placingFaction;
      panel.classList.toggle('is-active', deploying ? canDeploy : active);
      if (deploying) {
        state.textContent = armyPhase ? 'Army selection' : canDeploy ? 'Deploy units' : readyFactions.has(faction) ? 'Ready' : 'Waiting to deploy';
        status.textContent = !canDeploy ? '' : outpostRequired(faction)
          ? 'Place your Outpost on a highlighted tile in your Town and Outpost zone before deploying units.'
          : remainingDeployment(faction) ? `Place ${remainingDeployment(faction)} remaining units.` : 'Select Ready to lock deployment.';
      } else {
        state.textContent = winner ? 'Match complete' : lastStandDefeated(faction) ? 'Defeated' : lastStandActive(faction) ? `Last Stand · ${controls.get(faction).supply} Supply` : active ? `Turn ${turn} · Active` : 'Waiting for turn';
        status.textContent = active && isSummerOpen() ? 'Select a unit or end Summer.' : '';
      }
      ready.hidden = !deploying || Boolean(armyPhase);
      ready.disabled = !canDeploy || outpostRequired(faction) || remainingDeployment(faction) > 0;
      tokenRow.hidden = !deploying || Boolean(armyPhase);
      apDisplay.hidden = deploying;
      ap.textContent = active ? remainingAP : '—';
      controls.get(faction).supplyCap.textContent = modifiers.supplyCap;
      end.disabled = !active || !isSummerOpen() || Boolean(pendingAdvance);
      reset.disabled = end.disabled || !turnStart || summerMode !== 'uncommitted';
    }
    if (deploying) renderDeploymentHud(placingFaction);
    renderTerritorialHoldings(scoring);
    updateSummerReadout();
    for (const marker of document.querySelectorAll('.unit')) {
      marker.toggleAttribute('data-inspectable', !deploying && marker.dataset.faction !== activeFaction && !!unitCards.get(marker)?.stats);
      marker.disabled = onlineMatch && !deploying ? false : deploying
        ? marker.dataset.faction !== placingFaction ||
          (marker.classList.contains('outpost-source')
            ? marker.dataset.remaining === '0'
            : marker.classList.contains('unit-source') && marker.dataset.remaining === '0' || outpostRequired(marker.dataset.faction))
        : !isSummerOpen() || marker.dataset.faction !== activeFaction || (chargeUnit && marker !== chargeUnit) || marker.classList.contains('unit-source');
    }
  }

  function registerFactionPanel(panel) {
    panel.append(document.querySelector('#faction-controls').content.cloneNode(true));
    const faction = panel.dataset.faction;
    const tokenRow = document.createElement('div');
    tokenRow.className = 'deployment-roster';
    tokenRow.setAttribute('role', 'group');
    tokenRow.setAttribute('aria-label', 'Deployment units');
    panel.append(tokenRow);
    controls.set(faction, {
      supply: 0,
      victoryPoints: 0,
      supplyCounter: panel.querySelector('.supply-counter'),
      supplyCap: panel.querySelector('.supply-cap'),
      ready: panel.querySelector('.ready'),
      tokenRow,
      actions: panel.querySelector('.faction-actions'),
      apDisplay: panel.querySelector('.ap-display'),
      end: panel.querySelector('.end-turn'),
      reset: panel.querySelector('.reset-turn'),
      winter: panel.querySelector('.faction-winter'),
      ap: panel.querySelector('.ap-counter'),
      state: panel.querySelector('.faction-state'),
      status: panel.querySelector('.turn-status'),
    });
    return faction;
  }

  function bindFactionControls(faction, panelControls) {
    panelControls.ready.addEventListener('click', () => {
      if (!deploying || armyPhase || faction !== deploymentFaction() || outpostRequired(faction) || remainingDeployment(faction)) return;
      placementHistory.delete(panelControls.tokenRow);
      readyFactions.add(faction);
      deploying = readyFactions.size < controls.size;
      if (!deploying || selected?.dataset.faction === faction) select(null);
      updateFactionControls();
      if (!deploying) {
        showDeploymentZones(false);
        document.querySelector('#unit-help').textContent = 'Select a unit, choose March, then click a highlighted tile.';
        beginFactionTurn();
      } else {
        const next = [...controls].find(([id]) => !readyFactions.has(id))[1];
        next.tokenRow.querySelector('button')?.focus();
        deployCpuFactions();
      }
    });

    panelControls.reset.addEventListener('click', () => {
      if (faction !== activeFaction || !canUseOperation('uncommitted') || !turnStart ||
        pendingAdvance || battleDialog.open) return;
      select(null);
      for (const [marker, cell] of turnStart.positions) placeUnit(marker, cell);
      remainingAP = turnStart.ap;
      turnStats.movementAP = 0;
      rewindTurnLog(turnStart.logSize);
      turnStats.moved.clear();
      turnStats.movementBonusPools.clear();
      updateSummerReadout();
      panelControls.status.textContent = `Movement reset. Restored ${remainingAP} AP.`;
    });

    panelControls.end.addEventListener('click', () => {
      if (faction !== activeFaction || !isSummerOpen() || pendingAdvance || battleDialog.open) return;
      requestFinishMode();
    });
  }

  function configureFactions(count) {
    while (factionPanels.length > count) {
      const panel = factionPanels.pop();
      controls.delete(panel.dataset.faction);
      panel.remove();
    }
    while (factionPanels.length < count) {
      const panel = factionPanelTemplate.cloneNode(true);
      const faction = String(factionPanels.length + 1);
      panel.dataset.faction = faction;
      const heading = panel.querySelector('h3');
      heading.id = `faction-${faction}-title`;
      heading.textContent = `Faction ${faction}`;
      panel.setAttribute('aria-labelledby', heading.id);
      document.querySelector('.faction-panels').append(panel);
      factionPanels.push(panel);
      registerFactionPanel(panel);
      bindFactionControls(faction, controls.get(faction));
    }
    battlefieldHud.refresh();
  }

  function renderTerritorialHoldings(scoring = settlementScoring()) {
    for (const [faction, panel] of controls) {
      const income = victoryIncome(faction, panel.victoryPoints, scoring);
      panel.winter.textContent = `Winter: +${income.total} VP`;
      const payout = document.querySelector(`.victory-score[data-faction="${faction}"] .victory-payout`);
      if (payout && payout.textContent !== `+${income.total} VP`) payout.textContent = `+${income.total} VP`;
    }
    const panel = controls.get(activeFaction);
    if (!panel) return;
    const { outposts, scoringOutposts, rivers } = scoring.get(activeFaction);
    const paidOutposts = scoringOutposts;
    const { towns, controlled, scoringSettlements, lapBonus, total, commerce = 0 } = victoryIncome(activeFaction, panel.victoryPoints, scoring);
    document.querySelector('#holdings-faction').textContent = `Faction ${activeFaction}`;
    document.querySelector('#holdings-towns').textContent = `${controlled - outposts} · +${(scoringSettlements - paidOutposts) * modifiers.townVP} VP`;
    document.querySelector('#holdings-outposts').textContent = `${outposts} · +${paidOutposts * modifiers.townVP} VP`;
    document.querySelector('#holdings-garrisons').textContent = towns;
    document.querySelector('#river-holdings').hidden = isTestingMatch();
    document.querySelector('#holdings-rivers').textContent = rivers;
    document.querySelector('#holdings-lap').textContent = `+${lapBonus} VP`;
    document.querySelector('#holdings-commerce').textContent = `+${commerce} VP`;
    document.querySelector('#holdings-payout').textContent = `+${total} VP`;
  }

  // Track nodes are presentation-only; game state remains in controls.
  function initialiseVictoryTrack(track) {
    const label = `${modifiers.victoryTrackLength}-space victory track`;
    if (track.getAttribute('aria-label') !== label) track.setAttribute('aria-label', label);
    const existing = [...track.children];
    if (existing.length === modifiers.victoryTrackLength && existing.every(space => space.classList.contains('victory-space') && space.querySelector('.victory-markers'))) {
      const rows = [];
      for (const space of existing) rows[Number(space.dataset.position)] = space.querySelector('.victory-markers');
      if (Array.from({length:modifiers.victoryTrackLength},(_,i)=>rows[i]).every(Boolean)) return rows;
    }
    const markerRows = [];
    const spaces = Array.from({ length: modifiers.victoryTrackLength }, (_, position) => {
      const space = document.createElement('div');
      space.className = 'victory-space';
      space.dataset.position = position;
      const number = document.createElement('span');
      number.textContent = position;
      const markers = document.createElement('div');
      markers.className = 'victory-markers';
      markerRows.push(markers);
      space.append(number, markers);
      return space;
    });
    const rowSize = modifiers.victoryTrackLength / 2;
    track.style.setProperty('--victory-columns', rowSize);
    track.replaceChildren(...spaces.slice(0, rowSize), ...spaces.slice(rowSize).reverse());
    return markerRows;
  }

  function updateVictoryTokens(track, markerRows) {
    const tokens = new Map([...track.querySelectorAll('.victory-token')].map(token => [token.dataset.faction, token]));
    for (const [faction, token] of tokens) if (!controls.has(faction)) token.remove();
    // Maintain faction order on shared spaces, including after a score changes.
    const groups = new Map();
    for (const [faction, { victoryPoints }] of controls) {
      const position = victoryPoints % modifiers.victoryTrackLength;
      let token = tokens.get(faction);
      if (!token) {
        token = document.createElement('span');
        token.className = 'victory-token';
        token.dataset.faction = faction;
        token.setAttribute('role', 'img');
        token.textContent = String.fromCharCode(64 + Number(faction));
      }
      const label = `Faction ${faction} on space ${position}`;
      if (token.getAttribute('aria-label') !== label) token.setAttribute('aria-label', label);
      if (!groups.has(position)) groups.set(position, []);
      groups.get(position).push(token);
    }
    for (const [position, desired] of groups) {
      const row = markerRows[position];
      if (row.children.length !== desired.length || desired.some((token,i)=>row.children[i]!==token)) {
        for (const token of desired) row.append(token);
      }
    }
  }

  function updateVictoryScores(scores, summary) {
    const factions = [...controls.keys()];
    const valid = container => container.children.length === factions.length &&
      factions.every((faction,i)=>container.children[i].dataset.faction === faction);
    if (!valid(scores) || !valid(summary)) {
      scores.replaceChildren();
      summary.replaceChildren();
      for (const faction of factions) {
        const letter = String.fromCharCode(64 + Number(faction));
        const group = document.createElement('div');
        group.className = 'victory-score';
        group.dataset.faction = faction;
        group.setAttribute('role', 'group');
        group.setAttribute('aria-label', `Faction ${faction} victory points`);
        const name = document.createElement('span');
        name.textContent = `Faction ${letter}`;
        name.className = 'victory-faction-name';
        const score = document.createElement('output');
        const bonus = document.createElement('span');
        bonus.className = 'victory-bonus';
        bonus.setAttribute('aria-label', 'Lap Bonus');
        const payout = document.createElement('span');
        payout.className = 'victory-payout';
        payout.setAttribute('aria-label', 'Projected Winter payout');
        group.append(name, score, bonus, payout);
        scores.append(group);
        const compact = document.createElement('span');
        compact.dataset.faction = faction;
        summary.append(compact);
      }
    }
    for (const [i,faction] of factions.entries()) {
      const points = controls.get(faction).victoryPoints;
      const letter = String.fromCharCode(64 + Number(faction));
      const lap = earnedLapBonus(points);
      const output = scores.children[i].querySelector('output');
      const bonus = scores.children[i].querySelector('.victory-bonus');
      const scoreText = `${points} VP`, bonusText = `+${lap} VP`, compactText = `${letter} ${points} VP (+${lap})`;
      if (output.value !== scoreText) output.value = scoreText;
      if (bonus.textContent !== bonusText) bonus.textContent = bonusText;
      if (summary.children[i].textContent !== compactText) summary.children[i].textContent = compactText;
    }
  }

  function updateVictoryResult() {
    // Match-wide visual state; the camera and HUD remain untouched.
    document.querySelector('.battlefield-viewport')?.classList.toggle(
      'is-last-stand', !winner && [...controls.keys()].some(id => lastStandActive(id))
    );
    const [leader = 0, runnerUp = 0] = [...controls].filter(([id])=>!lastStandDefeated(id)).map(([,panel]) => panel.victoryPoints).sort((a,b)=>b-a);
    const lead = document.querySelector('#portrait-victory-lead');
    const note = document.querySelector('.victory-track-note');
    const result = document.querySelector('#victory-result');
    const leadText = `Lead ${leader - runnerUp}/${modifiers.victoryLead} VP`;
    const noteText = `Each ${modifiers.victoryTrackLength} VP lap adds +${modifiers.lapVP} VP per payout. A lead of ${modifiers.victoryLead} VP during Winter triggers Last Stand.`;
    const resultText = winner ? (winner.draw ? 'Battle drawn.' : `Faction ${winner.faction} wins with ${winner.points} VP.`) : [...controls.keys()].filter(id=>lastStandActive(id)).map(id=>`Faction ${id} · Last Stand (${controls.get(id).supply} Supply)`).join(' · ');
    if (lead.textContent !== leadText) lead.textContent = leadText;
    if (note.textContent !== noteText) note.textContent = noteText;
    if (result.textContent !== resultText) result.textContent = resultText;
  }

  function renderVictoryTracker(scoring = settlementScoring()) {
    const track = document.querySelector('.victory-track');
    const rows = initialiseVictoryTrack(track);
    updateVictoryTokens(track, rows);
    updateVictoryScores(document.querySelector('.victory-scores'), document.querySelector('#portrait-standings-summary'));
    updateVictoryResult();
    renderTerritorialHoldings(scoring);
  }

  function showDeploymentZones(visible) {
    deploymentLegend.replaceChildren();
    for (const cell of table.querySelectorAll('td')) {
      const x = cell.cellIndex;
      const y = cell.parentElement.sectionRowIndex;
      const owner = matchMap?.owners[y * matchMap.width + x];
      const structures = owner >= 0 && matchMap.structureZones?.[owner];
      cell.classList.toggle('structure-zone', Boolean(visible && structures && inMapZone(structures, x, y)));
      const zone = visible && cell.dataset.terrain && !cell.classList.contains('river') &&
        !cell.classList.contains('neutral-town') && !mainBaseAt(cell) ? deploymentZone(cell) : -1;
      if (zone >= 0) cell.dataset.deployZone = zone + 1;
      else delete cell.dataset.deployZone;
    }
    if (!visible) return;
    if (matchMap.structureZones) {
      const label = document.createElement('span');
      label.textContent = 'Red outlines · Town and Outpost zones';
      deploymentLegend.append(label);
    }
    for (const faction of controls.keys()) {
      const label = document.createElement('span');
      label.dataset.deployZone = faction;
      label.textContent = `Faction ${faction}`;
      deploymentLegend.append(label);
    }
  }
