// ======================================================
// GE.Operations
// ======================================================
// PURPOSE: Existing game functions grouped by responsibility.
// Shared classic-script state remains authoritative.
// ======================================================

  function isSummerOpen() {
    return !deploying && !winner && season === 'summer' && summerStarted;
  }

  function canUseOperation(mode) {
    return isSummerOpen() && (summerMode === 'uncommitted' || summerMode === mode);
  }

  function commitOperation(mode) {
    if (!canUseOperation(mode)) return false;
    summerMode = mode;
    turnStart = null;
    controls.get(activeFaction).reset.disabled = true;
    updateSummerReadout();
    return true;
  }

  function requestFinishMode() {
    if (!isSummerOpen() || battleDialog.open || baseAttackDialog.open || villageSupplyDialog.open || finishModeDialog.open || pendingAdvance) return;
    const mode = displayedOperation();
    if (mode === 'forcedMarch') {
      renderFinishModeConfirmation();
      showCpuPresentationDialog(finishModeDialog);
      return;
    }
    endSummer(mode === 'charge' ? 'Charge finished.' : '');
  }

  function restoreForcedMarch(exit) {
    const panel = controls.get(activeFaction);
    const plan = forcedMarchPlan;
    if (!plan) return;
    // Reconstruct the original transaction, not another activation against the live balance.
    const quote = exit ? {cost:0} : supplyActivationQuote('forcedMarch', plan.supply, false, initialOperationSupply() === 0);
    if (!quote) return;
    const markerToRestore = selected;
    select(null);
    for (const [marker, cell] of plan.positions) placeUnit(marker, cell);
    turnStats.moved = new Set(plan.moved);
    rewindTurnLog(plan.logSize);
    telemetryForcedMarch(quote.cost);
    if (!exit) appendTurnEvent(quote.cost ? 'Spent 1 Supply to begin Forced March.' : 'Last Stand · Free Forced March.');
    panel.supply = plan.supply - quote.cost;
    remainingAP = exit ? plan.ap : 0;
    forcedMarchPoints = exit ? 0 : plan.ap + modifiers.forcedMarchBonus;
    if (exit) {
      forcedMarchPlan = null;
      summerMode = 'uncommitted';
      turnStart = plan.turnStart;
    }
    updateFactionControls();
    if (!exit && markerToRestore) {
      select(markerToRestore);
      beginMovement('forcedMarch');
    }
    panel.status.textContent = exit ? 'Forced March cancelled. Resources and positions restored.' : 'Forced March reset. Choose a unit to move.';
  }

  function reviseMode(exit) {
    if (!isSummerOpen() || battleDialog.open) return;
    const mode = displayedOperation();
    if (mode !== 'forcedMarch') return;
    if (forcedMarchPlan) {
      restoreForcedMarch(exit);
      return;
    }
    const marker = selected;
    select(exit ? null : marker);
    if (!exit && mode === 'forcedMarch') beginMovement('forcedMarch');
    if (exit) controls.get(activeFaction).status.textContent = `${operationTitles[mode]} cancelled.`;
  }

  function renderFinishModeConfirmation() {
    const barter = targeting === 'barter' && turnStats?.barterTarget;
    document.querySelector('#finish-mode-title').textContent = barter ? 'Confirm Bartering?' : 'Finish Forced March?';
    document.querySelector('#finish-mode-cost').textContent = barter
      ? `Consume all ${remainingAP} remaining AP to gain ${barteringGain()} Supply. Excess AP are forfeited. Summer ends.`
      : 'Ending Summer opens Winter.';
    finishModeDialog.querySelector('button[type="submit"]').textContent = barter ? 'Cancel' : 'Continue Forced March';
    document.querySelector('#confirm-finish-mode').textContent = barter ? 'Barter and end Summer' : 'Finish and end Summer';
  }

  function confirmOperationFinish() {
    if (!finishModeDialog.open) return;
    const barter = targeting === 'barter';
    const town = turnStats?.barterTarget;
    finishModeDialog.close();
    if (barter) {
      if (!commitBartering(selected, town)) {
        delete turnStats.barterTarget;
        select(null);
      }
      return;
    }
    endSummer();
  }
