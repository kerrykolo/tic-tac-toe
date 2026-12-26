// ======================================================
// GE.VictoryConditions
// ======================================================
// PURPOSE: Existing game functions grouped by responsibility.
// Shared classic-script state remains authoritative.
// ======================================================

  // Match-scoped lifecycle. A faction may enter Last Stand only once.
  function lastStandActive(faction = activeFaction) {
    return Boolean(lastStandStates[faction] && !lastStandStates[faction].defeated);
  }

  function lastStandDefeated(faction) {
    return lastStandStates[faction]?.defeated === true;
  }

  function initialOperationSupply(faction = activeFaction) {
    return lastStandActive(faction) ? 0 : 1;
  }

  function survivingCombatants(faction) {
    return [...table.querySelectorAll('td > .unit')].filter(unit => unit.dataset.faction === faction && isCombatant(unit)).length;
  }

  function activateLastStand(faction, reason) {
    if (lastStandStates[faction] || survivingCombatants(faction) === 0) return false;
    lastStandStates[faction] = { firstSpring: true, activatedTurn: turn, reason, defeated: false };
    controls.get(faction).supply = 3;
    factionsRecoveringFromBadHarvest.delete(faction);
    appendTurnEvent(`Faction ${faction} enters Last Stand (${reason}). 3 Supply remaining.`);
    return true;
  }

  function defeatLastStandFaction(faction) {
    if (lastStandDefeated(faction)) return;
    const prior = lastStandStates[faction];
    lastStandStates[faction] = { ...prior, firstSpring: false, defeated: true };
    controls.get(faction).supply = 0;
    // Survivors are preserved at activation; once defeated they leave the battle.
    for (const unit of [...table.querySelectorAll('td > .unit')]) {
      if (unit.dataset.faction === faction) { unit.remove(); registerEliminatedUnit(unit); }
    }
    appendTurnEvent(`Faction ${faction} defeated.`);
  }

  // Evaluate complete elimination only after the entire casualty transaction
  // (including respawn and VP award) has committed.
  function resolveCombatantElimination(scoring) {
    const factions = [...controls.keys()].filter(id => !lastStandDefeated(id));
    const eliminated = factions.filter(id => survivingCombatants(id) === 0);
    const survivors = factions.filter(id => !eliminated.includes(id));
    for (const id of eliminated) defeatLastStandFaction(id);
    if (eliminated.length) scoring = settlementScoring();
    if (!survivors.length) {
      winner = { draw: true, faction: null, points: null };
      appendTurnEvent('Battle drawn. No combatants remain.');
    } else if (survivors.length === 1) {
      const faction = survivors[0];
      winner = { faction, points: controls.get(faction).victoryPoints };
    }
    return { scoring, survivors };
  }

  function checkVictory(scoring) {
    if (season !== 'winter' || winner) return;
    const elimination = resolveCombatantElimination(scoring);
    scoring = elimination.scoring;
    if (winner) { renderVictoryTracker(scoring); return scoring; }
    const survivors = elimination.survivors;
    let occupancyChanged = false;
    const points = id => controls.get(id).victoryPoints;
    const standings = survivors.sort((a,b) => points(b)-points(a));
    const [leader,rival] = standings;
    // Supply countdown is processed by Winter before this evaluation. A
    // completed stand wins only when strictly ahead of all surviving rivals.
    for (const faction of standings) {
      if (!lastStandActive(faction) || controls.get(faction).supply > 0) continue;
      if (standings.every(id => id === faction || points(faction) > points(id))) {
        winner = { faction, points: points(faction) };
        break;
      }
      defeatLastStandFaction(faction); occupancyChanged = true;
    }
    const remaining = standings.filter(id => !lastStandDefeated(id));
    if (!winner && remaining.length === 1) {
      winner = { faction: remaining[0], points: points(remaining[0]) };
    } else if (!winner && remaining.length === 0) {
      winner = { draw: true, faction: null, points: null };
      appendTurnEvent('Battle drawn. All remaining factions expired without a winning score.');
    } else if (!winner) {
      for (const faction of remaining) {
        if (survivingCombatants(faction) === 1) activateLastStand(faction, 'final combat unit');
      }
      const [remainingLeader, remainingRival] = remaining;
      if (remainingRival && points(remainingLeader)-points(remainingRival) >= modifiers.victoryLead) {
        for (const faction of remaining) {
          if (faction !== remainingLeader) activateLastStand(faction, 'VP lead');
        }
      }
    }
    if (occupancyChanged) scoring = settlementScoring();
    renderVictoryTracker(scoring);
    return scoring;
  }

  function closeSeasonForVictory(scoring) {
    season = null;
    summerStarted = false;
    turnStart = null;
    remainingAP = 0;
    select(null);
    updateFactionControls(scoring);
  }
