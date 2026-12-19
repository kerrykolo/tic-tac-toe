// ======================================================
// GE.ProvisionManagement
// ======================================================
// PURPOSE: Existing game functions grouped by responsibility.
// Shared classic-script state remains authoritative.
// ======================================================

  // Voluntary Supply activation policy. Callers retain their authoritative
  // phase, target and transaction guards; automatic resource changes are excluded.
  const supplyActivationScopes = Object.freeze({
    resupply: 'spring', redeployment: 'spring', forcedMarch: 'turn',
    charge: 'charge', chainCharge: 'attackSequence', sacrifice: 'combat', reinforcement: 'combat',
    raid: 'basePerFactionTurn',
  });

  // Read-only quote: no mutation or telemetry. The caller supplies its existing
  // instance state so cancellation and snapshot restoration need no second ledger.
  function supplyActivationQuote(action, supply, alreadyActivated = false, freeActivation = false) {
    if (!Object.hasOwn(supplyActivationScopes, action) ||
        !Number.isSafeInteger(supply) || supply < 0 ||
        typeof alreadyActivated !== 'boolean' || alreadyActivated ||
        typeof freeActivation !== 'boolean') return null;
    if (freeActivation && !['forcedMarch','charge','chainCharge'].includes(action)) return null;
    const cost = freeActivation ? 0 : 1;
    return supply >= cost ? { cost, scope: supplyActivationScopes[action] } : null;
  }

  // Winter recovery consumes eligible AP first; every three excess AP spoils one provision.
  function winterProvisionOutcome(supply, eligibleAP) {
    if (lastStandActive()) return { recovery: 0, decay: Math.min(1, supply), finalSupply: Math.max(0, supply - 1) };
    const recovery = Math.max(0, Math.min(modifiers.supplyCap - supply, Math.floor(eligibleAP / modifiers.winterAP)));
    const excessAP = Math.max(0, eligibleAP - recovery * modifiers.winterAP);
    const decay = modifiers.provisionDecay === true ? Math.min(supply + recovery, Math.floor(excessAP / 3)) : 0;
    return { recovery, decay, finalSupply: supply + recovery - decay };
  }

  // Read-only forecast shared by the HUD and Summer transition.
  function predictWinterResources({supply,ap,operation}) {
    const eligibleAP=operation==='charge'||operation==='barter'?0:ap;
    return {eligibleAP,...winterProvisionOutcome(supply,eligibleAP)};
  }

  // The same live eligibility and conversion serve human, CPU and network actions.
  function merchantTownTargets(marker, origin = marker?.closest('td')) {
    if (unitCards.get(marker)?.type !== 'merchant' || !origin || origin.dataset.safeHaven) return [];
    return orthogonalNeighbors(origin).filter(cell => cell?.matches('td.neutral-town') && !cell.querySelector('.unit'));
  }

  function barteringGain(ap = remainingAP, supply = controls.get(activeFaction).supply) {
    return lastStandActive() ? 0 : Math.max(0, Math.min(ap, modifiers.supplyCap - supply));
  }

  function canUseBartering(marker, town = null) {
    if (!isSummerOpen() || summerMode !== 'uncommitted' || isGamePaused() || pendingAdvance || battleDialog.open || baseAttackDialog.open || villageSupplyDialog.open ||
        !marker || !table.contains(marker) || marker.dataset.faction !== activeFaction || barteringGain() <= 0 || isEncircled(marker)) return false;
    const towns = merchantTownTargets(marker);
    return town ? towns.includes(town) : towns.length > 0;
  }

  function commitBartering(marker, town) {
    if (!town || !canUseBartering(marker, town)) return false;
    const panel = controls.get(activeFaction);
    const ap = remainingAP, gain = barteringGain(ap, panel.supply);
    if (!commitOperation('barter')) return false;
    remainingAP = 0;
    panel.supply += gain;
    turnStats.barterAP = ap;
    turnStats.barterSupplyGained = gain;
    delete turnStats.barterTarget;
    appendTurnEvent(`Bartering. Spent ${ap} AP; gained ${gain} Supply.`);
    endSummer(`Bartering completed. Gained ${gain} Supply.`);
    return true;
  }

  function resupplySpring() {
    if (season !== 'spring' || !seasonDialog.open || turnStats.roll === null || (turnStats.roll === 1 && !lastStandActive()) || turnStats.resupplied || turnStats.redeployed) return;
    const panel = controls.get(activeFaction);
    const gain = Math.min(modifiers.resupplyAP, modifiers.apCap - remainingAP);
    const quote = supplyActivationQuote('resupply', panel.supply, !!(turnStats.resupplied || turnStats.redeployed));
    if (!quote || gain <= 0) return;
    panel.supply -= quote.cost;
    telemetrySupply();
    remainingAP += gain;
    telemetryAPGrant(gain);
    turnStats.resupplied = gain;
    delete turnStats.redeploymentView;
    delete turnStats.redeploymentDraft;
    delete turnStats.redeploymentPending;
    delete turnStats.redeploymentSelection;
    appendTurnEvent(`Spent 1 Supply to gain ${gain} AP.`);
    updateSummerReadout();
    renderSeasonDialog();
    seasonNext.focus();
  }
