// ======================================================
// GE.Movement
// ======================================================
// PURPOSE: Existing game functions grouped by responsibility.
// Shared classic-script state remains authoritative.
// ======================================================

  function adjacentEnemyCount(cell, faction) {
    if (cell.dataset.safeHaven) return 0;
    return orthogonalNeighbors(cell).filter(neighbor => {
      if (isSheltered(neighbor)) return false;
      const unit = battlefieldUnitAt(neighbor);
      return isCombatant(unit) && unit.dataset.faction !== faction;
    }).length;
  }

  // Keep the public predicate unary: Array.filter supplies extra arguments.
  function isEncircled(marker) {
    return isEncircledAt(marker, marker?.closest('td'));
  }

  function isEncircledAt(marker, cell, at = battlefieldUnitAt) {
    return Boolean(cell && !mainBaseAt(cell) && !cell.dataset.safeHaven && orthogonalNeighbors(cell).every(neighbor => {
      const enemy = at(neighbor);
      return isCombatant(enemy) && enemy.dataset.faction !== marker.dataset.faction;
    }));
  }

  function movementNeighbors(cell, faction) {
    const neighbors = orthogonalNeighbors(cell);
    const haven = cell.dataset.safeHaven;
    if (haven) return [...new Set([baseGateway(cell), ...neighbors.filter(next => next?.dataset.safeHaven === haven)])];
    if (cell.dataset.homelandBase === faction) {
      const { safeHavens } = matchMap.homelands[Number(faction) - 1];
      for (const index of safeHavens) neighbors.push(table.rows[Math.floor(index / matchMap.width)].cells[index % matchMap.width]);
    }
    return neighbors.filter(next => !next?.dataset.safeHaven || cell.dataset.homelandBase === next.dataset.safeHaven);
  }

  function movementDistances(marker, resource, parents = null, operation = summerMode, stopAtSettlement = false, allowStep = null, assault = null, maxCost = Infinity, future = null) {
    const origin = marker.closest('td');
    const distances = new Map([[origin, 0]]);
    const paysMovementCost = resource === 'AP' || resource === 'forcedMarch';
    const chargeMovement = resource === 'AP' && operation === 'charge';
    const passLegionaries = paysMovementCost && unitCards.get(marker).type === 'legionary';
    const baseCost = paysMovementCost ? modifiers.moveCost : 1;
    const queue = [origin];
    for (let index = 0; index < queue.length; index++) {
      const cell = queue[index];
      if(stopAtSettlement && cell.matches(townSiteSelector) && !(cell===origin&&isCpuFaction(marker.dataset.faction)&&cpuEndgameEnabled(marker.dataset.faction)))continue;
      // Only friendly pieces move during one synchronous assault search.
      // Terrain, gateways and enemy zones remain fixed. Occupancy and cavalry
      // screening must still be evaluated against the current speculative board.
      let edges = assault?.edges.get(cell);
      if (!edges) {
        const adjacentEnemies = resource === 'charge-reposition' ? 0 : adjacentEnemyCount(cell, marker.dataset.faction);
        const enemyZocCost = paysMovementCost ? adjacentEnemies * modifiers.zocCost : 0;
        edges = [];
        for (const neighbor of movementNeighbors(cell, marker.dataset.faction)) {
          if (!neighbor?.dataset.terrain || neighbor.classList.contains('river')) continue;
          if (neighbor.matches(townSiteSelector) || !canEnterBase(neighbor, marker.dataset.faction)) continue;
          const friendlyHomeland = homelandOwner(neighbor) === marker.dataset.faction;
          const terrainCost = paysMovementCost && !chargeMovement ? (modifiers[`${neighbor.dataset.terrain}Move`] ?? 0) : 0;
          const stepCost = (cell.dataset.safeHaven && neighbor.dataset.homelandBase === cell.dataset.safeHaven) || neighbor.matches(townSiteSelector) ? 1 : baseCost + Math.max(enemyZocCost, terrainCost);
          edges.push({neighbor, friendlyHomeland, stepCost, originOnly: adjacentEnemies > 0});
        }
        assault?.edges.set(cell, edges);
      }
      for (const {neighbor, friendlyHomeland, stepCost, originOnly} of edges) {
        // Multi-turn CPU guidance may resume from a ZOC stop. Actual plans
        // and every human movement query retain the single-move rules.
        if (originOnly && cell !== origin && !future) continue;
        if (future?.anchor && cpuTileDistance(cell,neighbor)!==1) continue;
        if (allowStep && !allowStep(neighbor)) continue;
        const present = assault ? assault.occupants.get(neighbor) : neighbor.querySelector('.unit');
        // Civilians are traversable by every faction, but emptyCell still forbids stopping on them.
        const occupant = isNonCombatant(present) || future?.vacated && !neighbor.matches(townSiteSelector) ? null : present;
        if (future?.anchor && occupant) continue;
        const legionaryPass = passLegionaries && occupant && unitCards.get(occupant).type === 'legionary';
        if (occupant && (occupant.dataset.faction !== marker.dataset.faction || (!friendlyHomeland && !legionaryPass))) continue;
        const cost = distances.get(cell) + stepCost;
        if (cost > maxCost || cost >= (distances.get(neighbor) ?? Infinity)) continue;
        distances.set(neighbor, cost);
        parents?.set(neighbor, cell);
        // A cheaper route can improve a previously discovered cost.
        queue.push(neighbor);
      }
    }
    return distances;
  }

  function activeMovementResource() {
    if (summerMode === 'forcedMarch') return 'forcedMarch';
    return 'AP';
  }

  function canMove(resource) {
    if (pendingAdvance) return isSummerOpen() && selected === pendingAdvance.attacker && resource === pendingAdvance.resource;
    if (summerMode === 'charge') {
      if (!isSummerOpen() || awaitingChainChoice || !selected || selected !== chargeUnit) return false;
      return resource === 'AP' && canUseAPMovement();
    }
    if (resource === 'advance' || resource === 'charge-reposition') return false;
    if (resource === 'forcedMarch') {
      return canUseOperation('forcedMarch') && !isFlanked(selected) && !isEncircled(selected) &&
        (summerMode === 'forcedMarch' ? forcedMarchPoints > 0
          : controls.get(activeFaction).supply >= initialOperationSupply());
    }
    return canUseOperation('uncommitted') && canUseAPMovement();
  }

  function canUseAPMovement() {
    return remainingAP > 0 || (turnStats?.movementBonusPools.get(selected) ?? 0) > 0;
  }

  function beginMovement(resource) {
    if (!selected || !canMove(resource)) return;
    moving = resource;
    centerPortraitMovement(selected, true);
    updateOperationControls();
    unitActions.hidden = true;
    showSupplyOptions(false);
    controls.get(activeFaction).status.textContent = resource === 'forcedMarch'
      ? summerMode === 'forcedMarch' ? `Choose a destination. ${forcedMarchPoints} shared movement points left.`
        : `Choose a destination. Spend ${initialOperationSupply()} Supply to start Forced March with ${movementBudget('forcedMarch')} shared movement points.`
      : `Choose a highlighted destination. ${remainingAP} AP left.`;
    refreshMoveHighlights(resolveMovementBonusExpiry());
    selected.focus({ preventScroll: true });
  }

  // Resolve paid bonus expiry only at explicit movement transitions.
  // Return the same plan used for the preview to avoid a second path search.
  function resolveMovementBonusExpiry(marker = selected, resource = moving) {
    if (!marker || marker.disabled || deploying || resource !== 'AP' ||
        marker !== selected || !canMove(resource)) return null;
    const plan = movementPlan(marker, resource, null, true);
    if (plan.paidPool > 0 && !plan.yellowPoints) turnStats.movementBonusPools.set(marker, 0);
    return plan;
  }

  function movementPlan(marker, resource, assault = null, bounded = false) {
    // Preserve full maps for strategic callers and invalid-destination feedback.
    const paidPool = resource === 'AP' ? turnStats.movementBonusPools.get(marker) : undefined;
    const bonus = resource === 'AP' ? movementBonus(marker) : 0;
    const canActivate = !preferNormalMovement && remainingAP > 0 && bonus > 0;
    const pool = paidPool ?? (canActivate ? 1 + bonus : 0);
    const combinedBudget = pool + (paidPool === undefined ? 0 : remainingAP);
    const maxCost = bounded ? Math.max(movementBudget(resource, marker), resource === 'AP' ? combinedBudget : 0) : Infinity;
    const destinations = new Map([...movementDistances(marker, resource, null, summerMode, false, null, assault, maxCost)].filter(([cell]) => emptyCell(cell, marker.dataset.faction)));
    if (resource !== 'AP') return { destinations, budget: movementBudget(resource, marker), yellowPoints: 0 };
    const yellowPoints = pool > 0 && [...destinations.values()].some(distance => distance <= combinedBudget) ? pool : 0;
    return { destinations, budget: yellowPoints ? combinedBudget : remainingAP, yellowPoints, paidPool };
  }

  function movementBudget(resource, marker = selected) {
    if (resource === 'advance') return 1;
    if (resource === 'charge-reposition') return movementBonus(marker);
    if (resource === 'forcedMarch') return summerMode === 'forcedMarch' ? forcedMarchPoints : remainingAP + modifiers.forcedMarchBonus;
    return remainingAP;
  }

  function emptyCell(element, faction, placement = deploying) {
    const cell = element?.closest('td');
    return cell && table.contains(cell) && cell.dataset.terrain && (placement || !isSheltered(cell)) && !cell.querySelector('.unit') && canEnterBase(cell, faction) ? cell : null;
  }

  function drop(marker, cell, resource = 'AP') {
    try { return commitDrop(marker,cell,resource); }
    finally { if(matchMap&&!restoringMatch)persistBattle(); }
  }

  function commitDrop(marker, cell, resource = 'AP') {
    if (!deploying && (cpuGarrisonLocked(marker)||isCpuTurn()&&(!canAnchorMoveToTile(marker,cell,resource==='charge-reposition'?resource:summerMode)||!cpuCavalryMayOccupy(marker,cell)||summerMode!=='charge'&&resource!=='charge-reposition'&&!cpuCavalryMayMove(marker,cell)&&!cpuCavalryRecoveryStep(marker,cell)))) return;
    if (!cell || !marker.isConnected || marker.disabled || (!deploying && isSheltered(cell)) || cell.querySelector('.unit') || !canEnterBase(cell, deploying && !isNonCombatant(marker) ? undefined : marker.dataset.faction)) return;
    const faction = marker.dataset.faction;
    const panel = controls.get(faction);
    if (cell.classList.contains('river')) {
      panel.status.textContent = 'River tiles are impassable. Use a bridge or go around.';
      return;
    }
    if (deploying) {
      if (armyPhase) return;
      const issue = deploymentIssue(marker, cell);
      if (issue) {
        panel.status.textContent = issue;
        return;
      }
      if (marker.classList.contains('outpost-source')) {
        placeOutpost(marker, cell, panel);
        return;
      }
      if (marker.classList.contains('unit-source')) {
        const remaining = Number(marker.dataset.remaining);
        if (remaining < 1) return;
        const placed = createUnit(cell, faction, unitCards.get(marker));
        rememberPlacement(placed, marker, null);
        marker.dataset.remaining = remaining - 1;
        marker.textContent = `${unitCards.get(marker).stats.unitName} · ${remaining - 1}`;
        updateFactionControls();
        if (remaining === 1) select(null);
        else refreshMoveHighlights();
        return;
      } else {
        rememberPlacement(marker, null, marker.closest("td"));
        placeUnit(marker, cell);
        marker.focus({ preventScroll: true });
        refreshMoveHighlights();
      }
    } else {
      if (marker.classList.contains('unit-source')) return;
      if (faction !== activeFaction || (summerMode === 'charge' && marker !== chargeUnit) || !canMove(resource) || battleDialog.open) return;
      const plan = movementPlan(marker, resource);
      const distance = plan.destinations.get(cell);
      if (distance === undefined) {
        panel.status.textContent = 'No open route reaches that tile.';
        return;
      }
      if (distance > plan.budget) {
        panel.status.textContent = resource === 'forcedMarch'
          ? 'That destination costs more movement points than are available.'
          : 'That destination is out of range.';
        return;
      }
      if (resource === 'advance' || resource === 'charge-reposition') {
        if (marker !== pendingAdvance?.attacker) return;
        const visualPath = walkingPath(marker, cell, resource, distance);
        placeUnit(marker, cell);
        vrAnimateWalk(marker, visualPath);
        recordMove(marker);
        finishAdvance();
        return;
      }
      applyMove(marker, cell, distance, resource, plan);
    }
  }

  function walkingPath(marker, cell, resource, distance) {
    const origin = marker.closest('td'), parents = new Map();
    movementDistances(marker, resource, parents, summerMode, false, null, null, distance);
    const path = [cell];
    while (path[0] !== origin && parents.has(path[0]) && path.length <= table.rows.length * table.rows[0].cells.length) path.unshift(parents.get(path[0]));
    return path[0] === origin ? path : null;
  }

  function applyMove(marker, cell, distance, resource, { yellowPoints, paidPool }) {
    const visualPath = walkingPath(marker, cell, resource, distance);
    const panel = controls.get(marker.dataset.faction);
    const forcedMarching = resource === 'forcedMarch';
    const moveCost = forcedMarching ? null : apMovementCost(distance, yellowPoints, paidPool);
    if (forcedMarching) {
      if (summerMode !== 'forcedMarch') {
        const plan = {
          ap: remainingAP, supply: panel.supply, turnStart, logSize: turnLogSize(), moved: new Set(turnStats.moved),
          positions: [...table.querySelectorAll(`.unit[data-faction="${activeFaction}"]`)]
            .map(unit => [unit, unit.closest('td')]),
        };
        const pool = remainingAP + modifiers.forcedMarchBonus;
        const quote = supplyActivationQuote('forcedMarch', panel.supply, false, initialOperationSupply() === 0);
        if (!quote || !commitOperation('forcedMarch')) return;
        forcedMarchPlan = plan;
        panel.supply -= quote.cost;
        telemetryForcedMarch(initialOperationSupply());
        appendTurnEvent(initialOperationSupply() ? 'Spent 1 Supply to begin Forced March.' : 'Last Stand · Free Forced March.');
        forcedMarchPoints = pool;
        remainingAP = 0;
      }
      forcedMarchPoints -= distance;
    } else {
      remainingAP -= moveCost.ap;
      recordAction('movementAP', moveCost.ap);
      if (moveCost.yellow) turnStats.movementBonusPools.set(marker, yellowPoints - moveCost.yellow);
    }
    const origin=marker.closest('td');
    if(isCpuTurn()&&summerMode!=='charge'){
      const step=cpuPlan?.unit===marker&&cpuPlan.path?.[0]?.cell===cell?cpuPlan.path[0]:null;
      const tiles=step?1+(step.originalThrough??step.through.length):cpuTileDistance(origin,cell);
      recordUnitOrdinaryMovement(marker,origin,cell,tiles);
      if(turnStats.cpuGarrisonResponseId&&isUnitFrontlineAnchor(marker)){
        turnStats.cpuResponseTiles=(turnStats.cpuResponseTiles??0)+tiles;
      }
    }
    placeUnit(marker, cell);
    vrAnimateWalk(marker, visualPath);
    recordMove(marker);
    updateSummerReadout();
    panel.status.textContent = forcedMarching
      ? `Spent ${distance} movement points. ${forcedMarchPoints} left. ${isFlanked(marker) ? 'This unit is flanked. Select another unit or finish Forced March.' : 'Add points or finish Forced March when ready.'}`
      : `Spent ${moveCost.yellow ? `${moveCost.yellow} yellow ${moveCost.yellow === 1 ? 'point' : 'points'} and ` : ''}${moveCost.ap} AP. ${remainingAP} AP left.`;
    if (summerMode === 'charge') {
      showChargeActions();
      return;
    }
    marker.focus({ preventScroll: true });
    refreshMoveHighlights(resolveMovementBonusExpiry());
    if (resource === 'AP' && summerMode === 'uncommitted' && !isCpuTurn()) battlefieldHud.completeTacticalMarch();
  }
