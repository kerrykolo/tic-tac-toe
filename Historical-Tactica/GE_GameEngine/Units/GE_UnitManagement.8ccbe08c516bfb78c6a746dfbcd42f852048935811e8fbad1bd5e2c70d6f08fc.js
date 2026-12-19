// ======================================================
// GE.UnitManagement
// ======================================================
// PURPOSE: Existing game functions grouped by responsibility.
// Shared classic-script state remains authoritative.
// ======================================================


  function redeploymentUnitVP(card, lapBonus, dp = deploymentCost(card)) {
    return card.type === 'levy' ? 1 : dp * (lapBonus + 1);
  }

  // Shared batch pricing. Take one snapshot of the faction's VP before any
  // deduction: crossing a lap boundary during recovery must not reprice
  // later units. Return null for an invalid or unaffordable batch.
  function redeploymentBatchQuote(cards, points, supply) {
    if (!Array.isArray(cards) || !cards.length ||
        !Number.isSafeInteger(points) || points < 0 ||
        !Number.isSafeInteger(supply) || supply < 1) return null;
    const costs = cards.map(card => card?.stats ? deploymentCost(card) : NaN);
    if (costs.some(cost => !Number.isSafeInteger(cost) || cost < 1)) return null;
    const dp = costs.reduce((total, cost) => total + cost, 0);
    const lapBonus = earnedLapBonus(points);
    const vp = cards.reduce((total, card, i) => total + redeploymentUnitVP(card, lapBonus, costs[i]), 0);
    if (!Number.isSafeInteger(dp) || !Number.isSafeInteger(vp) || vp < 1 || vp > points) return null;
    return { dp, lapBonus, vp, supply: 1 };
  }

  function registerEliminatedUnit(marker) {
    if (marker?.matches('.unit:not(.unit-source)') && unitCards.has(marker) && !table.contains(marker)) eliminatedUnits.add(marker);
  }

  function springRedeploymentOpen() {
    return !deploying && !winner && !lastStandActive() && !isGamePaused() && season === 'spring' &&
      !badHarvestDialog.open && turnStats?.roll > 1 && !turnStats.resupplied && !turnStats.redeployed;
  }

  function redeploymentDestinations(faction) {
    const sites = new Set([...table.querySelectorAll('td[data-safe-haven]')].filter(cell => cell.dataset.safeHaven === faction));
    for(const cell of table.querySelectorAll('td'))if(mainBaseAt(cell)?.dataset.faction===faction)sites.add(cell);
    for (const cell of table.querySelectorAll(townSiteSelector)) {
      const marker = cell.querySelector('.unit');
      if (marker?.dataset.faction !== faction || !['Controlled','Uncontested'].includes(garrisonStatus(marker, cell)?.status)) continue;
      const row=cell.parentElement.sectionRowIndex, col=cell.cellIndex;
      for (const [dr,dc] of [[-1,0],[1,0],[0,-1],[0,1]]) {
        const neighbor=table.rows[row+dr]?.cells[col+dc];
        if(neighbor)sites.add(neighbor);
      }
    }
    return [...sites].filter(cell=>emptyCell(cell,faction,true));
  }

  // Match the Winter VP-lead trigger: leader must lead every surviving rival.
  // Preview only; never activate Last Stand or mutate the score here.
  function redeploymentTriggersLastStand(faction, cost) {
    const standings=[...controls.keys()].filter(id=>!lastStandDefeated(id)&&survivingCombatants(id)>0)
      .map(id=>({id,points:controls.get(id).victoryPoints-(id===faction?cost:0)}))
      .sort((a,b)=>b.points-a.points);
    return standings.length>1&&standings[0].id!==faction&&
      standings[0].points-standings[1].points>=modifiers.victoryLead;
  }

  function redeploymentSafeQuote(cards, faction=activeFaction) {
    const panel=controls.get(faction);
    const quote=redeploymentBatchQuote(cards,panel.victoryPoints,panel.supply);
    return quote&&!redeploymentTriggersLastStand(faction,quote.vp)?quote:null;
  }

  function redeploymentPurchaseQuote(units) {
    if(!springRedeploymentOpen()||!Array.isArray(units)||!units.length||units.length>4||new Set(units).size!==units.length)return null;
    const reserve=new Set(redeploymentReserve());
    if(units.some(unit=>!reserve.has(unit))||redeploymentDestinations(activeFaction).length<units.length)return null;
    return redeploymentSafeQuote(units.map(unit=>unitCards.get(unit)));
  }

  function purchaseSpringRedeployment(units) {
    if(!seasonDialog.open)return false;
    const quote=redeploymentPurchaseQuote(units);
    if(!quote)return false;
    const panel=controls.get(activeFaction);
    const activation = supplyActivationQuote('redeployment', panel.supply, !!(turnStats.redeployed || turnStats.resupplied));
    if (!activation || activation.cost !== quote.supply) return false;
    panel.supply-=activation.cost;panel.victoryPoints-=quote.vp;
    turnStats.redeployed=units.length;
    turnStats.redeploymentPurchased=units.slice();
    turnStats.redeploymentPaidVP=quote.vp;
    turnStats.redeploymentDraft=[];
    delete turnStats.redeploymentView;delete turnStats.redeploymentPending;delete turnStats.redeploymentSelection;
    telemetrySupply();
    appendTurnEvent(`Purchased ${units.length} reinforcements for ${quote.vp} VP and 1 Supply.`);
    renderVictoryTracker();updateFactionControls();renderSeasonDialog();persistBattle();
    return true;
  }

  function summerRedeploymentPending() {
    return season==='summer'&&!summerStarted&&Array.isArray(turnStats?.redeploymentPurchased)&&turnStats.redeploymentPurchased.length>0;
  }

  // Exceptional recovery only: if the purchased batch no longer fits,
  // cancel the whole batch, restoring its exact original price once.
  function recoverImpossibleRedeployment() {
    if(!summerRedeploymentPending()||isGamePaused())return false;
    if(onlineMatch&&onlineMatch.session.role!=='host')return false;
    const units=turnStats.redeploymentPurchased;
    if(redeploymentDestinations(activeFaction).length>=units.length)return false;
    const refund=turnStats.redeploymentPaidVP;
    if(!Number.isSafeInteger(refund)||refund<1)return false;
    const panel=controls.get(activeFaction);
    panel.victoryPoints+=refund;panel.supply+=1;
    delete turnStats.redeploymentPurchased;delete turnStats.redeploymentPaidVP;
    delete turnStats.redeploymentDraft;delete turnStats.redeploymentPending;
    delete turnStats.redeployed;
    telemetryRefundSupply();
    appendTurnEvent(`Redeployment cancelled: insufficient legal destinations. Refunded ${refund} VP and 1 Supply.`);
    renderVictoryTracker();renderSeasonDialog();updateFactionControls();persistBattle();
    return true;
  }

  function finishSummerRedeployment() {
    if(!summerRedeploymentPending()||isGamePaused())return false;
    const units=turnStats.redeploymentPurchased, draft=turnStats.redeploymentDraft??[];
    const reserve=new Set(redeploymentReserve()), sites=new Set(redeploymentDestinations(activeFaction));
    if(draft.length!==units.length||new Set(draft.map(([u])=>u)).size!==units.length||
       new Set(draft.map(([,c])=>c)).size!==units.length||draft.some(([u,c])=>!units.includes(u)||!reserve.has(u)||!sites.has(c)))return false;
    const paid=turnStats.redeploymentPaidVP;
    if(!Number.isSafeInteger(paid)||paid<1)return false;
    for(const [u,c] of draft){eliminatedUnits.delete(u);placeUnit(u,c);}
    telemetryRedeployment(units.length,paid);
    delete turnStats.redeploymentPaidVP;
    delete turnStats.redeploymentPurchased;delete turnStats.redeploymentDraft;delete turnStats.redeploymentPending;
    appendTurnEvent(`Deployed ${units.length} purchased reinforcements.`);
    renderSeasonDialog();
    advanceSeason();
    persistBattle();
    return true;
  }

  function redeploymentReserve(faction = activeFaction) {
    return [...eliminatedUnits].filter(marker => marker.dataset.faction === faction && !table.contains(marker) && unitCards.has(marker));
  }

  function planSpringRedeployment(assignments) {
    if (!springRedeploymentOpen() || !Array.isArray(assignments) || !assignments.length || assignments.length > 4) return null;
    const reserve = new Set(redeploymentReserve());
    const destinations = new Set(redeploymentDestinations(activeFaction));
    const units = new Set(), cells = new Set();
    for (const pair of assignments) {
      if (!Array.isArray(pair) || pair.length !== 2) return null;
      const [marker, cell] = pair;
      if (!reserve.has(marker) || !destinations.has(cell) || units.has(marker) || cells.has(cell)) return null;
      units.add(marker); cells.add(cell);
    }
    return redeploymentSafeQuote([...units].map(marker => unitCards.get(marker)));
  }

  function commitSpringRedeployment(assignments) {
    if (!seasonDialog.open) return false;
    const quote = planSpringRedeployment(assignments);
    if (!quote) return false;
    const panel = controls.get(activeFaction);
    // All identity, occupancy, phase and resource checks precede any mutation.
    const activation = supplyActivationQuote('redeployment', panel.supply, !!(turnStats.redeployed || turnStats.resupplied));
    if (!activation || activation.cost !== quote.supply) return false;
    panel.supply -= activation.cost;
    panel.victoryPoints -= quote.vp;
    turnStats.redeployed = assignments.length;
    delete turnStats.redeploymentView;
    delete turnStats.redeploymentDraft;
    delete turnStats.redeploymentPending;
    delete turnStats.redeploymentSelection;
    for (const [marker, cell] of assignments) {
      eliminatedUnits.delete(marker);
      placeUnit(marker, cell);
    }
    telemetrySupply();
    telemetryRedeployment(assignments.length, quote.vp);
    appendTurnEvent(`Redeployed ${assignments.length} unit(s). Spent 1 Supply and ${quote.vp} VP.`);
    renderVictoryTracker();
    updateFactionControls();
    renderSeasonDialog();
    persistBattle();
    return true;
  }

  function cpuSpringRedeploymentPlan() {
    if (!springRedeploymentOpen()) return [];
    const cells = redeploymentDestinations(activeFaction);
    const reserve = redeploymentReserve().sort((a,b) => deploymentCost(unitCards.get(a)) - deploymentCost(unitCards.get(b)) ||
      Number(a.dataset.number) - Number(b.dataset.number));
    const assignments = [];
    for (const marker of reserve) {
      if (assignments.length >= Math.min(4,cells.length)) break;
      const candidate = [...assignments, [marker, cells[assignments.length]]];
      if (planSpringRedeployment(candidate)) assignments.push(candidate[candidate.length - 1]);
    }
    return assignments;
  }

  function isNonCombatant(marker) {
    return unitCards.get(marker)?.category === 'non-combatant';
  }

  function isCombatant(marker) {
    return Boolean(marker && !isNonCombatant(marker));
  }

  function placeUnit(marker, cell) {
    const updateIncome = isNonCombatant(marker) || affectsSettlement(marker.closest('td')) || affectsSettlement(cell);
    const coordinate = String.fromCharCode(65 + cell.cellIndex) + (cell.parentElement.sectionRowIndex + 1);
    marker.setAttribute('aria-label', `${unitCards.get(marker).stats.unitName} ${marker.dataset.number} at ${coordinate}, Faction ${marker.dataset.faction}`);
    const visualOrigin = marker.closest('td');
    cell.append(marker);
    if (typeof vrRefreshPlacedUnit === 'function') vrRefreshPlacedUnit(marker, visualOrigin, cell);
    if (updateIncome) renderTerritorialHoldings();
  }

  function createUnit(cell, faction, card) {
    const marker = unitTemplate.cloneNode(true);
    marker.dataset.faction = faction;
    marker.dataset.number = nextUnitNumber++;
    marker.querySelector('.unit-name').textContent = card.stats.unitName;
    marker.title = card.stats.unitName;
    unitCards.set(marker, card);
    marker.removeAttribute('aria-describedby');
    bindUnitSelection(marker);
    placeUnit(marker, cell);
    return marker;
  }
