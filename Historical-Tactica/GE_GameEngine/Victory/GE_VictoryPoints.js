// ======================================================
// GE.VictoryPoints
// ======================================================
// PURPOSE: Existing game functions grouped by responsibility.
// Shared classic-script state remains authoritative.
// ======================================================

  function earnedLapBonus(points) {
    return Math.floor(points / modifiers.victoryTrackLength) * modifiers.lapVP;
  }

  function combatBaseVPReward(defender) {
    if (isNonCombatant(defender)) return 3;
    if (modifiers.legacyVP !== false) {
      return defender.classList.contains('base-marker') ? modifiers.structureAttackVP
        : isSheltered(defender.closest('td')) ? modifiers.garrisonKillVP : modifiers.eliminationVP;
    }
    return defender.classList.contains('base-marker') ? 10
      : isSheltered(defender.closest('td')) ? 5 : 3;
  }

  function combatVPReward(defender, scoringFaction = activeFaction) {
    const base = combatBaseVPReward(defender);
    // Historical snapshots lacking a mode retain the original scoring rules.
    if (modifiers.legacyVP !== false) {
      return base * (1 + earnedLapBonus(controls.get(defender.dataset.faction).victoryPoints));
    }
    const points = controls.get(scoringFaction).victoryPoints;
    const leading = [...controls].every(([id,panel]) => lastStandDefeated(id) || panel.victoryPoints <= points);
    return leading ? base : base * (1 + earnedLapBonus(points));
  }

  function settlementLeaders(cell) {
    const counts = countNearbyFactions(cell);
    if (!counts.size) return [];
    const mostUnits = Math.max(...counts.values());
    return [...counts.keys()].filter(faction => counts.get(faction) === mostUnits);
  }

  function settlementScoring() {
    const scoring = new Map([...controls.keys()].map(faction => [faction, { towns: 0, controlled: 0, outposts: 0, contested: 0, scoringSettlements: 0, scoringOutposts: 0, rivers: 0 }]));
    for (const cell of table.querySelectorAll(townSiteSelector)) {
      const occupant = cell.querySelector('.unit');
      const garrison = isCombatant(occupant) ? occupant : null;
      if (garrison) {
        const holdings = scoring.get(garrison.dataset.faction);
        holdings.towns++;
      }
      const leaders = modifiers.contestedSettlements ? settlementLeaders(cell)
        : garrison ? [garrison.dataset.faction] : [];
      if (leaders.length === 1) {
        const holdings = scoring.get(leaders[0]);
        holdings.controlled++;
        if (cell.querySelector('.outpost-marker')) holdings.outposts++;
        // Territorial influence is not entitlement to passive structure VP.
        if (garrison?.dataset.faction === leaders[0]) {
          holdings.scoringSettlements++;
          if (cell.querySelector('.outpost-marker')) holdings.scoringOutposts++;
        }
      } else {
        for (const faction of leaders) scoring.get(faction).contested++;
      }
    }
    for (const river of table.querySelectorAll('td.river')) {
      const owners = new Set(orthogonalNeighbors(river).filter(cell => cell?.matches(townSiteSelector)).map(cell => battlefieldUnitAt(cell)).filter(isCombatant).map(unit => unit.dataset.faction));
      const owner = !isTestingMatch() && owners.size === 1 ? [...owners][0] : null;
      if (owner) { river.dataset.riverControl = owner; scoring.get(owner).rivers++; }
      else if (!isTestingMatch() && owners.size > 1) river.dataset.riverControl = 'contested';
      else delete river.dataset.riverControl;
    }
    for (const merchant of table.querySelectorAll('td > .unit')) {
      if (unitCards.get(merchant)?.type !== 'merchant' || !merchantTownTargets(merchant).length) continue;
      const entry = scoring.get(merchant.dataset.faction);
      if (entry) entry.commerceBase = (entry.commerceBase ?? 0) + 1;
    }
    return scoring;
  }

  function victoryIncome(faction, points, scoring = settlementScoring()) {
    const { towns, controlled, contested, scoringSettlements, scoringOutposts } = scoring.get(faction);
    if (lastStandDefeated(faction)) return { towns, controlled, contested, scoringSettlements, scoringOutposts, lapBonus: 0, base: 0, total: 0 };
    const lapBonus = earnedLapBonus(points);
    const commerce = (scoring.get(faction).commerceBase ?? 0) * (1 + lapBonus);
    return { towns, controlled, contested, scoringSettlements, scoringOutposts, lapBonus, base: scoringSettlements * modifiers.townVP + (scoring.get(faction).commerceBase ?? 0), ...(commerce ? { commerce } : {}), total: scoringSettlements * modifiers.townVP + lapBonus + commerce };
  }

  function scoreTurn(scoringResult) {
    for (const structure of table.querySelectorAll('.outpost-marker')) {
      const cell = structure.closest('td');
      const occupant = cell.querySelector('.unit');
      if (!isCombatant(occupant) || occupant.dataset.faction !== activeFaction || structure.dataset.faction === activeFaction) continue;
      recordAction('outpostsCaptured');
      structure.dataset.faction = activeFaction;
      cell.setAttribute('aria-label', `${structure.dataset.terrainLabel}, Faction ${activeFaction} ${structure.textContent.toLowerCase()}`);
    }

    const scoring = settlementScoring();
    if (scoringResult) scoringResult.scoring = scoring;
    if (turnStats.badHarvestSkipped) return 0;

    const incomes = new Map([...controls.keys()].map(faction => [faction, victoryIncome(faction, controls.get(faction).victoryPoints, scoring)]));
    if (scoringResult) scoringResult.incomes = incomes;
    const payouts = new Map([...incomes].map(([faction,income])=>[faction,income.total]));
    for (const [faction, points] of payouts) controls.get(faction).victoryPoints += points;
    return payouts.get(activeFaction);
  }
