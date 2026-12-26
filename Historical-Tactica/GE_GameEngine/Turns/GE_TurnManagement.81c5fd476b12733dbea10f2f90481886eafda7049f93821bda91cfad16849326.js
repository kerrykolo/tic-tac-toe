// ======================================================
// GE.TurnManagement
// ======================================================
// PURPOSE: Existing game functions grouped by responsibility.
// Shared classic-script state remains authoritative.
// ======================================================

  function beginFactionTurn(startsRound = turn === 1) {
    const firstActivation=turn===1&&!turnStats;
    if (firstActivation) portraitLastMoved.clear();
    cpuGpr={...matchCpuGpr};
    const panel = controls.get(activeFaction);
    const startingSupply = panel.supply;
    const opening = !factionsThatEndedTurn.has(activeFaction);
    const badHarvestRecovery = factionsRecoveringFromBadHarvest.has(activeFaction);
    const springDiceCount = lastStandActive() || opening || badHarvestRecovery ? 2 : 1;
    currentTurnEntries = null;
    turnStats = {
      movementAP: 0, raidAP: 0, attackAP: 0, openingVP: panel.victoryPoints, startingSupply, opening, badHarvestRecovery, springDiceCount, roll: null, resupplied: 0, villageSupplyGained: 0,
      badHarvestSkipped: false, badHarvestSupplyGained: 0,
      moved: new Set(), movementBonusPools: new Map(), attacks: 0, kills: 0, losses: 0, baseHits: 0, attackedBases: new Set(), outpostsCaptured: 0,
    };
    if(!battleTelemetry)resetBattleTelemetry(turn!==1);
    telemetryStartTurn();
    // Keep opening counters to isolate this turn from cumulative match telemetry.
    const stats = telemetryFaction();
    if (stats) turnStats.openingVPStats = { combat: stats.combatVP, raids: stats.raidVP, townCost: stats.townRaidCost ?? 0, redeployment: stats.redeploymentVP };
    remainingAP = 0;
    turnStart = null;
    season = 'spring';
    if(hasCpuControllers())cpuBeginAnchorTurn();
    renderRaidMarkers();
    summerMode = 'uncommitted';
    chargeUnit = null;
    chargeStart = null;
    chainCharge = false;
    awaitingChainChoice = false;
    forcedMarchPoints = 0;
    forcedMarchPlan = null;
    summerStarted = false;
    const scoring = settlementScoring();
    updateFactionControls(scoring);
    renderSeasonDialog(scoring);
    focusPortraitFaction();
    if(firstActivation&&isCpuSpectatorMatch()&&!restoringMatch){turnStats.spectatorPreparation=true;showSpectatorPreparation();}
    persistBattle();
  }

  function endSummer(result = '') {
    if (!isSummerOpen() || pendingAdvance || battleDialog.open) return;
    beginWinter(result,predictWinterResources({supply:controls.get(activeFaction).supply,ap:remainingAP,operation:summerMode}).eligibleAP);
  }

  function beginWinter(result, eligibleAP) {
    // Guard both normal Summer and the legal skipped-Summer Spring route.
    if (!turnStats || turnStats.winter || deploying || winner ||
        !(isSummerOpen() || (season === 'spring' && turnStats.badHarvestSkipped && turnStats.roll === 1))) return;
    // Never expire Last Stand while combat or its mandatory resolution is pending.
    if (season === 'summer' && (turnStats.structureChoice || battle || pendingAdvance || battleDialog.open)) return;
    // Claim the transition synchronously before processing any rewards.
    const forcedMarchAP = forcedMarchPlan?.ap;
    const lastStand = lastStandActive();
    season = 'winter';
    turnStats.attackedBases.clear();
    renderRaidMarkers();
    forcedMarchPlan = null;
    if(chargeStart)telemetrySupply(initialOperationSupply());
    chargeStart = null;
    summerStarted = false;
    turnStart = null;
    const panel = controls.get(activeFaction);
    const unusedAP = remainingAP;
    const spent = turnStats.startingSupply + turnStats.villageSupplyGained + turnStats.badHarvestSupplyGained + (turnStats.barterSupplyGained ?? 0) - panel.supply;
    telemetryCommitForcedMarch();
    const supplyBeforeRecovery = panel.supply;
    const { recovery, decay, finalSupply } = winterProvisionOutcome(panel.supply, eligibleAP);
    telemetryReplenish(recovery * modifiers.winterAP);
    panel.supply = finalSupply;
    const scoresBefore = new Map([...controls].map(([faction, player]) => [faction, player.victoryPoints]));
    const scoringResult = {};
    const income = scoreTurn(scoringResult);
    let scoring = scoringResult.scoring;
    telemetryWinter([...controls].map(([id,p])=>[id,p.victoryPoints-scoresBefore.get(id),scoringResult.incomes?.get(id)?.base??0]));
    const payouts = [...controls].map(([faction, player]) =>
      `Faction ${faction} +${player.victoryPoints - scoresBefore.get(faction)} VP`);
    appendTurnEvent(turnStats.badHarvestSkipped ? 'VP payout skipped after Bad Harvest.' : payouts.join(' · '));
    if (!turnStats.badHarvestSkipped) for (const [faction, points] of scoresBefore) {
      const commerce = victoryIncome(faction, points, scoring).commerce;
      if (commerce) appendTurnEvent(`Faction ${faction} Commerce +${commerce} VP.`);
    }
    if (recovery) appendTurnEvent(`Recovered ${recovery} Supply.`);
    if (decay) appendTurnEvent(lastStandActive() ? `Last Stand. Lost ${decay} Supply.` : `Provision Decay. Lost ${decay} Supply.`);
    const surrendering = [...table.querySelectorAll('td > .unit')].filter(isEncircled);
    for (const unit of surrendering) {
      telemetrySurrender(unit.dataset.faction);
      unit.remove();
      registerEliminatedUnit(unit);
    }
    if (surrendering.length) {
      appendTurnEvent(`${surrendering.length} encircled unit${surrendering.length === 1 ? '' : 's'} surrendered. No VP awarded.`);
      scoring = settlementScoring();
    }
    remainingAP = 0;
    // Freeze the award before a later render can use changed garrisons or lap counts.
    const payout = scoringResult.incomes?.get(activeFaction);
    const stats = telemetryFaction(), opening = turnStats.openingVPStats;
    const awards = opening && stats ? {
      combat: stats.combatVP - opening.combat,
      raids: stats.raidVP - opening.raids,
      townCost: (stats.townRaidCost ?? 0) - (opening.townCost ?? 0),
      redeployment: stats.redeploymentVP - opening.redeployment
    } : null;
    turnStats.winter = {
      result, unusedAP, eligibleAP, recovery, decay, spent, income, surrenders: surrendering.length,
      forcedMarchAP, lastStand, awards, supplyBeforeRecovery, supplyCap: modifiers.supplyCap, beforeVP: scoresBefore.get(activeFaction),
      payout: payout && { ...payout, townVP: modifiers.townVP }, recoveryRate: modifiers.winterAP
    };
    // Ordinary and Bad Harvest Winter resolve the final standings exactly once.
    scoring = checkVictory(scoring) ?? scoring;
    if (onlineMatch && winner) { closeSeasonForVictory(scoring); persistBattle(); return; }
    select(null);
    updateFactionControls(scoring);
    renderSeasonDialog(scoring);
    persistBattle();
  }

  function recordAction(key, amount = 1) {
    if (turnStats) turnStats[key] = (turnStats[key] ?? 0) + amount;
  }

  function recordMove(marker) {
    rememberPortraitMove(marker);
    if (!vrWalkingAnimations.has(marker)) centerPortraitMovement(marker);
    turnStats?.moved.add(marker);
    const coordinate = marker.closest('td').getAttribute('aria-label').split(',')[0];
    appendTurnEvent(`${unitCards.get(marker).stats.unitName}${isCpuTurn()?' '+marker.dataset.number:''} moved to ${coordinate}.`);
    if(hasCpuControllers()&&marker.closest('td')?.matches(townSiteSelector))cpuObserveGarrison(marker);
    // Re-elect immediately after actual occupation, including Village Supply
    // collection and Charge occupation. Never change human or testing rules.
    if(isCpuTurn()&&!cpuStrategicDoctrine()&&cpuGarrisonLocked(marker)){
      if(cpuIsHoplite(marker))updateHopliteFormations(cpuRankedUnits());
      else if(turnStats.cpuFrontlineUnits?.includes(marker))updateFrontlineFormation(cpuRankedUnits(summerMode==='forcedMarch'?'forcedMarch':'AP'));
    }
  }

  function saveTurnCheckpoint() {
    const units = [...table.querySelectorAll('.unit')].filter(marker => marker.dataset.faction === activeFaction);
    turnStart = {
      ap: remainingAP, logSize: turnLogSize(),
      positions: units.map(marker => [marker, marker.closest('td')]),
    };
  }

  // Sample the board once at the guarded Spring roll, before redeployment.
  function springFarmers(faction) {
    const fields = new Set();
    let present = false;
    for (const unit of table.querySelectorAll('td > .unit')) {
      if (unit.dataset.faction !== faction || unitCards.get(unit)?.type !== 'farmer') continue;
      present = true;
      const cell = unit.parentElement;
      if (cell.dataset.terrain === 'Open ground' && !cell.matches(townSiteSelector) &&
          !cell.dataset.safeHaven && !cell.dataset.homelandBase && !mainBaseAt(cell)) fields.add(cell);
    }
    let base = 0;
    for (const cell of fields) {
      if (orthogonalNeighbors(cell).some(other => fields.has(other))) base++;
    }
    return { present, base };
  }

  function rollSpringDice() {
    if (season !== 'spring' || !seasonDialog.open || turnStats.roll !== null || turnStats.spectatorPreparation) return;
    const guaranteed = lastStandActive() && lastStandStates[activeFaction].firstSpring;
    turnStats.guaranteedRoll = guaranteed;
    turnStats.dice = Array.from({ length: turnStats.springDiceCount }, () => guaranteed ? 6 : Math.floor(Math.random() * 6) + 1);
    if (guaranteed) lastStandStates[activeFaction].firstSpring = false;
    turnStats.roll = Math.max(...turnStats.dice);
    const farmers = springFarmers(activeFaction);
    if (farmers.present && turnStats.roll < 3) {
      turnStats.bountifulHarvest = true;
      turnStats.roll = 3;
    }
    if (farmers.base) {
      const panel = controls.get(activeFaction);
      const points = farmers.base * (1 + earnedLapBonus(panel.victoryPoints));
      turnStats.agricultureBase = farmers.base;
      turnStats.agricultureVP = points;
      panel.victoryPoints += points;
      telemetryAgriculture(points, farmers.base);
      appendTurnEvent(`Agriculture earned ${points} VP from ${farmers.base} Farmers.`);
      renderVictoryTracker();
      updateFactionControls();
    }
    let ap = turnStats.roll;
    if (ap === 1 && !lastStandActive()) {
      factionsRecoveringFromBadHarvest.add(activeFaction);
      const panel = controls.get(activeFaction);
      if (panel.supply > 0) {
        panel.supply--;
        ap = 5;
      } else {
        turnStats.badHarvestSkipped = true;
        turnStats.badHarvestSupplyGained = Math.min(2, modifiers.supplyCap);
        panel.supply = turnStats.badHarvestSupplyGained;
        ap = 0;
      }
    } else {
      factionsRecoveringFromBadHarvest.delete(activeFaction);
    }
    remainingAP = Math.min(ap, modifiers.apCap);
    telemetrySpring();
    appendTurnEvent(`Rolled ${turnStats.dice.join(' and ')}.${turnStats.bountifulHarvest ? ' Bountiful Harvest raised the roll to 3.' : ''} Started with ${remainingAP} AP.`);
    if (turnStats.badHarvestSkipped) appendTurnEvent(`Bad Harvest. Gained ${turnStats.badHarvestSupplyGained} Supply and skipped Summer.`);
    else if (turnStats.roll === 1 && !lastStandActive()) appendTurnEvent('Bad Harvest. Spent 1 Supply.');
    updateSummerReadout();
    renderSeasonDialog();
    if (turnStats.roll === 1 && !lastStandActive()) {
      const explanation = turnStats.badHarvestSkipped
        ? `Gained ${turnStats.badHarvestSupplyGained} Supply. Select OK to go straight to Winter. All factions skip the VP payout. Victory is still evaluated in Winter. Winter Replenish grants 0 Supply.`
        : `Spent 1 Supply and received ${remainingAP} AP${remainingAP < ap ? ' after applying the AP cap' : ''}. This used your Resupply for the turn.`;
      const rollMessage = turnStats.springDiceCount === 2 ? 'Both Spring dice rolled a 1.' : 'You rolled a 1 in Spring.';
      document.querySelector('#bad-harvest-message').textContent =
        `${rollMessage} ${explanation} Next Spring, roll two dice and keep the higher die.`;
      showCpuPresentationDialog(badHarvestDialog);
      return;
    }
    (springResupply.disabled ? seasonNext : springResupply).focus();
  }

  function acknowledgeBadHarvest() {
    if (season !== 'spring' || !seasonDialog.open) return;
    if (turnStats.badHarvestSkipped) beginWinter('Bad Harvest skipped Summer.', 0);
    seasonNext.focus();
    persistBattle();
  }

  function advanceSeason() {
    if (!seasonDialog.open || badHarvestDialog.open) return;
    if (season === 'spring' && turnStats.roll !== null && !turnStats.badHarvestSkipped) {
      delete turnStats.redeploymentView;
      delete turnStats.redeploymentDraft;
      delete turnStats.redeploymentPending;
      delete turnStats.redeploymentSelection;
      turnStats.summerAP = remainingAP;
      season = 'summer';
      updateFactionControls();
      renderSeasonDialog();
      persistBattle();
    } else if (season === 'summer' && !summerStarted) {
      if(summerRedeploymentPending()){renderSummerRedeployment();return;}
      summerStarted = true;
      seasonDialog.close();
      saveTurnCheckpoint();
      updateFactionControls();
      controls.get(activeFaction).end.focus({ preventScroll: true });
    } else if (season === 'winter') {
      seasonDialog.close();
      if (winner) {
        closeSeasonForVictory();
        document.querySelector('#board-title').focus();
        return;
      }
      factionsThatEndedTurn.add(activeFaction);
      const factions = [...controls.keys()];
      let next = (factions.indexOf(activeFaction) + 1) % factions.length;
      let startsRound = next === 0;
      while (lastStandDefeated(factions[next]) && factions[next] !== activeFaction) {
        next = (next + 1) % factions.length;
        startsRound ||= next === 0;
      }
      turn++;
      activeFaction = factions[next];
      beginFactionTurn(startsRound);
    }
  }
