// ======================================================
// UI.UnitInterface
// ======================================================
// PURPOSE: Existing game functions grouped by responsibility.
// Shared classic-script state remains authoritative.
// ======================================================

  function select(marker) {
    selected?.setAttribute('aria-pressed', 'false');
    if (selected !== marker) preferNormalMovement = false;
    if (selected !== marker && !marker) document.querySelector('#selected-unit-card').hidden = true;
    selected = marker;
    selected?.setAttribute('aria-pressed', 'true');
    renderSelectedUnitCard();
    moving = null;
    if (targeting === 'barter' && turnStats) delete turnStats.barterTarget;
    targeting = null;
    clearAttackTargets();
    unitActions.hidden = true;
    showSupplyOptions(false);
    refreshMoveHighlights();
    updateOperationControls();
  }

  function clearAttackTargets() {
    for (const cell of table.querySelectorAll('.attack-target')) {
      cell.classList.remove('attack-target', 'barter-target');
      cell.removeAttribute('title');
      cell.removeAttribute('aria-description');
      cell.removeAttribute('tabindex');
    }
  }

  function updateUnitActions() {
    const { supply } = controls.get(activeFaction);
    const garrison = garrisonStatus(selected);
    const isolated = Boolean(garrison?.isolated);
    const resources = `${remainingAP} AP · Supply ${supply}/${modifiers.supplyCap}`;
    const statusLabel = document.querySelector("#unit-garrison-status");
    statusLabel.hidden = !garrison;
    statusLabel.dataset.ruleTooltip = 'garrison';
    statusLabel.tabIndex = 0;
    statusLabel.textContent = garrison ? `${garrison.status} · ${garrison.friendly} friendly / ${garrison.hostile} hostile` : "";
    statusLabel.style.color = !garrison ? "" : garrison.status === "Surrounded" ? "#e87979" : isolated ? "#d99b49" : "#69ad7c";
    if (unitActionResources.textContent !== resources) unitActionResources.textContent = resources;
    renderSelectedUnitCard();
    const flanked = isFlanked(selected);
    const encircled = isEncircled(selected);
    const charging = summerMode === 'charge';
    const supplyWarning = document.querySelector('#unit-flanked');
    supplyWarning.dataset.ruleTooltip = encircled ? 'encircled' : 'flanked';
    supplyWarning.hidden = !(encircled || flanked) || charging;
    supplyWarning.textContent = encircled ? 'Encircled. This unit cannot spend Supply.'
      : 'Flanked. This unit cannot use Forced March or start a Charge.';
    marchAction.hidden = charging;
    marchAction.disabled = !canMove(activeMovementResource());
    attackAction.disabled = !canUseCombatAction('attack', selected) || !attackTargets(selected, 'attack').length;
    attackAction.hidden = charging || isNonCombatant(selected);
    supplyAction.hidden = charging;
    const barterAction = document.querySelector('#barter-action');
    barterAction.hidden = charging || unitCards.get(selected)?.type !== 'merchant';
    barterAction.disabled = !canUseBartering(selected);
    supplyAction.disabled = encircled || flanked;
    supplyAction.title = encircled || flanked ? supplyWarning.textContent
      : '';
    chargeAction.disabled = isNonCombatant(selected) || supplyAction.disabled || !canUseOperation('charge') || supply < initialOperationSupply();
    chargeAction.hidden = isNonCombatant(selected);
    forcedMarchAction.disabled = supplyAction.disabled || !canUseOperation('uncommitted') || supply < initialOperationSupply();
    attackAction.title = combatActions.attack.description;
    chargeAction.title = summerMode === 'charge' ? combatActions.charge.description : `Spend ${initialOperationSupply()} Supply to activate this unit for Charge.`;
    forcedMarchAction.title = `Spend ${initialOperationSupply()} Supply for a shared pool of your remaining AP plus ${modifiers.forcedMarchBonus} movement points.`;
    marchAction.title = summerMode === 'forcedMarch' ? `Use the shared Forced March pool (${forcedMarchPoints} left).` : `Base cost is ${modifiers.moveCost} AP per square.`;
    for (const [action, mode] of [
      [marchAction, summerMode === 'forcedMarch' || summerMode === 'charge' ? summerMode : 'uncommitted'], [attackAction, 'combat'], [chargeAction, 'charge'], [forcedMarchAction, 'forcedMarch'],
    ]) {
      if (!canUseOperation(mode)) {
        action.title = `Only ${operationTitles[summerMode]} actions are available after committing.`;
      } else if ((mode === 'uncommitted' || mode === 'combat') &&
        (action === marchAction ? !canMove(activeMovementResource()) : remainingAP < 1)) {
        action.title = 'You need at least 1 AP.';
      } else if ((action === forcedMarchAction || (action === chargeAction && !chargeUnit)) && supply < initialOperationSupply()) {
        action.title = 'You need at least 1 Supply.';
      } else if (mode === 'combat' && attackAction.disabled) {
        action.title = 'There are no attack targets in range.';
      }
    }
  }

  function highlightAttackTargets(targets, description) {
    for (const defender of targets) {
      const cell = defender.closest('td');
      cell.classList.add('attack-target');
      let targetDescription;
      if (!defender.matches('.unit')) {
        targetDescription = `Assault ${structureName(cell)} for 1 AP. ${structureOptions(selected, cell).terms}`;
      } else {
        const target = isNonCombatant(defender) ? 'Non-combatant · Automatic elimination' : isEncircled(defender) ? 'Encircled target' : description;
        targetDescription = `${target} · ${combatVPReward(defender)} VP on elimination`;
      }
      cell.title = targetDescription;
      cell.setAttribute('aria-description', targetDescription);
      cell.tabIndex = 0;
    }
  }

  function highlightBarteringTargets(marker) {
    clearAttackTargets();
    for (const town of merchantTownTargets(marker)) {
      town.classList.add('attack-target', 'barter-target');
      town.title = `Barter: consume ${remainingAP} AP for ${barteringGain()} Supply`;
      town.setAttribute('aria-description', town.title);
      town.tabIndex = 0;
    }
  }

  function chooseBarteringTarget() {
    if (!canUseBartering(selected)) return;
    const merchant = selected;
    moving = null;
    refreshMoveHighlights();
    targeting = 'barter';
    unitActions.hidden = true;
    showSupplyOptions(false);
    highlightBarteringTargets(merchant);
    controls.get(activeFaction).status.textContent = 'Choose an adjacent unoccupied Town to barter.';
    merchantTownTargets(merchant)[0].focus({preventScroll:true});
    updateOperationControls();
  }

  function openBarteringConfirmation(town) {
    if (targeting !== 'barter' || !canUseBartering(selected, town) || finishModeDialog.open) return;
    turnStats.barterTarget = town;
    renderFinishModeConfirmation();
    showCpuPresentationDialog(finishModeDialog);
  }

  function renderSelectedUnitCard() {
    const button = document.querySelector('#unit-card-info'), card = document.querySelector('#selected-unit-card');
    const stats = selected && unitCards.get(selected)?.stats;
    button.hidden = !stats || isTestingMatch();
    if (button.hidden) card.hidden = true;
    button.setAttribute('aria-expanded', String(!card.hidden));
    if (!stats || card.hidden) return;
    fillUnitCard(card, selected, stats);
  }

  function fillUnitCard(card, marker, stats) {
    card.querySelector('h4').textContent = stats.unitName;
    renderStatRows(card.querySelector('dl'), stats, isNonCombatant(marker) ? nonCombatantAbilityFields(stats) : statFields);
    const ruleByLabel = {Attack:'unit-attack', Range:'range', Armor:'armour', Armour:'armour', 'Movement Bonus':'movement-bonus', Abilities:'unit-ability'};
    for (const label of card.querySelectorAll('dt')) {
      const rule = ruleByLabel[label.textContent.trim()];
      if (rule) { label.dataset.ruleTooltip = rule; label.tabIndex = 0; }
    }
    const cell = marker.closest('td');
    const armour = cell && isCombatant(marker) ? armourBreakdown(marker) : null;
    const attack = cell && !isSheltered(cell) ? modifiers[cell.dataset.terrain + 'Attack'] || 0 : 0;
    card.querySelector('p').textContent = armour ? 'Terrain Attack ' + signedModifier(attack) + ' · Effective Armour ' + armour.effectiveArmor : '';
  }


  // Inspection is local. Never pass an opponent into select() or send an order.
  window.addEventListener('click', event => {
    if (briefingActive) return; // Briefing inspection handles both armies without opening a second dialog.
    const cell = event.target.closest?.('.board-screen .board td:not(.attack-target)');
    const marker = cell?.querySelector('.unit[data-inspectable]');
    if (!marker || deploying || marker.dataset.faction === activeFaction ||
        onlineMatch?.replaying || summerRedeploymentPending() || isGamePaused()) return;
    event.stopImmediatePropagation();
    const stats = unitCards.get(marker)?.stats;
    if (!stats) return;
    ruleTooltip.hide();
    const dialog = document.querySelector('#enemy-inspection');
    fillUnitCard(dialog.querySelector('article'), marker, stats);
    dialog.showModal();
  }, true);
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape' && event.target.closest?.('#enemy-inspection')) {
      event.preventDefault();
      event.stopImmediatePropagation();
      document.querySelector('#enemy-inspection').close();
    }
  }, true);

  function openUnitActions(marker) {
    if (!isSummerOpen()) return;
    const armour = document.querySelector('#unit-armour');
    armour.hidden = awaitingChainChoice || unitCards.get(marker).type !== 'hoplite';
    if (!armour.hidden) armour.textContent = `Effective Armour ${armourBreakdown(marker).effectiveArmor}`;
    updateUnitActions();
    unitActions.hidden = false;
    positionUnitActions();
    unitActions.querySelector('button:not(:disabled):not([hidden], [hidden] *)')?.focus({ preventScroll: true });
  }

  function bindUnitSelection(marker) {
    marker.addEventListener('click', () => {
      if (pendingAdvance || (!deploying && !isSummerOpen()) || (chargeUnit && marker !== chargeUnit)) return;
      if (marker === chargeUnit) {
        showChargeActions();
        return;
      }
      if (displayedOperation() === 'forcedMarch') {
        const encircled = isEncircled(marker);
        if (encircled || isFlanked(marker)) {
          controls.get(activeFaction).status.textContent = encircled
            ? 'This unit is encircled and cannot use Forced March.' : 'This unit is flanked and cannot use Forced March.';
          return;
        }
        select(marker);
        beginMovement('forcedMarch');
        return;
      }
      const close = selected === marker && (deploying || moving || !unitActions.hidden);
      select(close ? null : marker);
      if (!deploying && selected) openUnitActions(marker);
    });

  }

  function positionUnitActions() {
    if (unitActions.hidden || !selected) return;
    if (unitActions.closest('[data-phone-hud]')) {
      unitActions.style.visibility = '';
      unitActions.style.removeProperty('left');
      unitActions.style.removeProperty('top');
      unitActions.style.removeProperty('max-height');
      unitActions.style.removeProperty('max-width');
      return;
    }
    const marker = selected.getBoundingClientRect();
    const viewport = battlefieldViewport.getBoundingClientRect();
    const left = Math.max(8, viewport.left);
    const right = Math.min(window.innerWidth - 8, viewport.right);
    const top = Math.max(0, viewport.top);
    const bottom = Math.min(window.innerHeight, viewport.bottom);
    const visible = marker.right > left && marker.left < right && marker.bottom > top && marker.top < bottom;
    unitActions.style.visibility = visible ? 'visible' : 'hidden';
    if (!visible) return;

    // Keep the anchored menu inside the map, including when details grow.
    const gap = 6;
    unitActions.style.maxWidth = Math.max(0, right - left) + 'px';
    unitActions.style.maxHeight = Math.max(0, bottom - top) + 'px';
    const width = unitActions.offsetWidth;
    const height = unitActions.offsetHeight;
    const placeRight = marker.right + gap + width <= right ||
      right - marker.right > marker.left - left;
    const x = placeRight ? marker.right + gap : marker.left - width - gap;
    unitActions.style.left = Math.max(left, Math.min(x, right - width)) + 'px';
    unitActions.style.top = Math.max(top, Math.min(marker.top, bottom - height)) + 'px';
  }
