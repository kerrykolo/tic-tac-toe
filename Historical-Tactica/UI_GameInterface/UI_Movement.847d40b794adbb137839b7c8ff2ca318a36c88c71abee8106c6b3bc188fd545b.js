// ======================================================
// UI.Movement
// ======================================================
// PURPOSE: Existing game functions grouped by responsibility.
// Shared classic-script state remains authoritative.
// ======================================================

  function clearMoveHighlights() {
    hidePlacementPreview();
    for (const cell of table.querySelectorAll('.in-range, .move-blue-preview')) {
      cell.classList.remove('in-range', 'move-ap', 'move-bonus', 'move-mixed', 'move-blue-preview');
      cell.removeAttribute('title');
      cell.removeAttribute('aria-description');
      cell.removeAttribute('tabindex');
    }
  }

  function refreshMoveHighlights(plan = null) {
    clearMoveHighlights();
    movementControls.hidden = true;
    if (!selected || selected.disabled) return;
    if (deploying) {
      const placingOutpost = selected.classList.contains('outpost-source');
      const cells = placingOutpost ? outpostSites() : table.querySelectorAll('td');
      const preview = placingOutpost ? 'Place outpost' : 'Deploy unit';
      for (const cell of cells) {
        if (deploymentCell(selected, cell) && !cell.classList.contains('river') && !deploymentIssue(selected, cell)) {
          highlightDestination(cell, preview);
        }
      }
      return;
    }
    if (!moving || (!plan && !canMove(moving))) return;
    const { destinations, budget, yellowPoints, paidPool } = plan ?? movementPlan(selected, moving, null, true);
    if (moving === 'AP') {
      const canChooseBonus = remainingAP > 0 && paidPool === undefined && movementBonus(selected) > 0;
      movementControls.hidden = !yellowPoints && !canChooseBonus;
      toggleMovementBonus.hidden = !canChooseBonus;
      toggleMovementBonus.textContent = preferNormalMovement ? 'Use Movement Bonus' : 'Use normal movement';
      movementReadout.textContent = yellowPoints
        ? paidPool === undefined
          ? `Start yellow movement for 1 AP · ${yellowPoints} points · Blue shows the AP preview`
          : `${yellowPoints} yellow movement points left · ${remainingAP} AP available to extend the move`
        : `Normal movement · ${remainingAP} AP left`;
    }
    const bluePreview = yellowPoints ? remainingAP - (paidPool === undefined ? 1 : 0) : 0;
    for (const [cell, distance] of destinations) {
      const showBluePreview = distance <= bluePreview;
      const previewText = `AP preview: ${distance} AP`;
      if (showBluePreview) cell.classList.add('move-blue-preview');
      if (distance > budget) {
        if (showBluePreview) cell.title = previewText;
        continue;
      }
      const moveCost = moving === 'AP' ? apMovementCost(distance, yellowPoints, paidPool) : null;
      const preview = moving === 'advance'
        ? 'Free advance · 1 square'
        : moving === 'charge-reposition' ? `Free reposition · ${distance} ${distance === 1 ? 'square' : 'squares'} · Ignores enemy ZOC`
        : moving === 'forcedMarch' ? `${distance} movement ${distance === 1 ? 'point' : 'points'}${summerMode === 'forcedMarch' ? '' : initialOperationSupply() === 0 ? ' · Start Forced March for free' : ' · Start Forced March for 1 Supply'}`
        : apMovementCostText(moveCost, paidPool);
      highlightDestination(cell, preview);
      if (moving === 'charge-reposition') cell.classList.add('move-bonus');
      if (moveCost) {
        const mixed = paidPool !== undefined && moveCost.yellow > 0 && moveCost.ap > 0;
        cell.classList.add(mixed ? 'move-mixed' : moveCost.yellow ? 'move-bonus' : 'move-ap');
      }
    }
  }

  function apMovementCostText({ yellow, ap }, paidPool) {
    if (!yellow) return `${ap} AP`;
    const movement = `${yellow} yellow ${yellow === 1 ? 'point' : 'points'}`;
    if (paidPool === undefined) return `${movement} · Start for 1 AP`;
    return ap ? `${movement} + ${ap} AP` : movement;
  }

  function highlightDestination(cell, preview) {
    cell.title = preview;
    cell.setAttribute('aria-description', preview);
    cell.classList.add('in-range');
    cell.tabIndex = 0;
  }

  // A non-interactive preview outside the table cannot become a unit or a save entry.
  function hidePlacementPreview() {
    document.querySelector('.placement-preview')?.remove();
  }
  function showPlacementPreview(event) {
    if (!selected || !deploying || selected.disabled || event.pointerType === 'touch') return;
    const cell = event.target.closest('.board td.in-range');
    if (!cell || !table.contains(cell)) return;
    hidePlacementPreview();
    const box = cell.getBoundingClientRect();
    const preview = document.createElement('div');
    preview.className = 'placement-preview';
    preview.setAttribute('aria-hidden','true');
    Object.assign(preview.style,{left:box.left+'px',top:box.top+'px',width:box.width+'px',height:box.height+'px'});
    const label = document.createElement('span');
    label.textContent = unitCards.get(selected)?.stats.unitName || 'Outpost';
    preview.append(label);
    board.append(preview);
    unitCards.set(preview,unitCards.get(selected));
    if (typeof vrRenderUnit === 'function') vrRenderUnit(preview);
  }
  const previewBoard = document.querySelector('.battlefield-viewport');
  for (const event of ['pointerover','focusin']) previewBoard.addEventListener(event,showPlacementPreview);
  for (const event of ['pointerout','focusout','pointerdown','wheel']) previewBoard.addEventListener(event,hidePlacementPreview,{passive:true});
  window.addEventListener('resize',hidePlacementPreview);
