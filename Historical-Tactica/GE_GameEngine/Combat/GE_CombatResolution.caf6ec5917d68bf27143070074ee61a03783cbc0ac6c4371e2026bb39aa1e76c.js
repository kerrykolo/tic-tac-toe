// ======================================================
// GE.CombatResolution
// ======================================================
// PURPOSE: Existing game functions grouped by responsibility.
// Shared classic-script state remains authoritative.
// ======================================================

  function openBattle(cell) {
    if (battle || baseAttackDialog.open || villageSupplyDialog.open || !targeting || !cell || !canUseCombatAction(targeting, selected)) return;
    if (!cell.classList.contains('attack-target')) return;
    const attackerCell = selected.closest('td');
    const defender = attackTargets(selected, targeting, attackerCell).find(target => target.closest('td') === cell);
    if (!defender) return;
    if (!defender.matches('.unit')) {
      showStructureChoice(selected, cell);
      persistBattle();
      return;
    }
    presentBattle(selected, defender, targeting, attackerCell);
  }

  function presentBattle(attacker, defender, action, attackerCell = attacker.closest('td')) {
    const combat = calculateCombatContext(attacker,defender,action,{attackerCell});
    if (!combat) return;
    const title = document.querySelector('#battle-title');
    const { description } = combatActions[action];
    const label = action === 'charge' && chainCharge ? 'Chain Charge' : combatActions[action].label;
    if (typeof vrFaceTarget === 'function') vrFaceTarget(attacker, defender.closest('td'));
    const { encirclementAttack, unarmedTarget, terrainAttack } = combat;
    const defence = combat;
    const eliminationVP = combatVPReward(defender, attacker.dataset.faction);
    battle = {attacker, defender, attackerCell, ...combat, eliminationVP, baseEliminationVP: combatBaseVPReward(defender), action, label, phase:'attacker'};

    prepareCombatPresentation();
    battleDialog.toggleAttribute('data-encirclement', Boolean(unarmedTarget));
    title.textContent = unarmedTarget ? 'Attack non-combatant' : encirclementAttack ? (action === 'charge' ? 'Encirclement Charge' : 'Encirclement Attack') : label;
    const attackerEffect = battle.attackGarrisonSupport
      ? `Garrison ${signedModifier(battle.attackGarrisonSupport)} SV`
      : terrainAttack ? `Terrain ${signedModifier(terrainAttack)} Attack` : '';
    showCombatant(document.querySelector('#battle-attacker'), attacker, 'right', attackerEffect, attackerCell);
    const defenderEffect = unarmedTarget ? 'Non-combatant · Automatic elimination' : [
      encirclementAttack ? 'Encircled' : '',
      battle.defenceAdjacentSupport ? `Formation +${battle.defenceAdjacentSupport} SV` : '',
      defence.terrainArmor ? `Terrain ${signedModifier(defence.terrainArmor)} Armour` : '',
      defence.garrisonArmour ? `Garrison ${signedModifier(defence.garrisonArmour)} Armour` : '',
      battle.defenceGarrisonSupport ? `Garrison ${signedModifier(battle.defenceGarrisonSupport)} SV` : '',
      `Armour before roll ${defence.effectiveArmor}`,
    ].filter(Boolean).join(' · ');
    showCombatant(document.querySelector('#battle-defender'), defender, 'left', defenderEffect);
    const context = battleDialog.querySelector('.battle-context');
    if (unarmedTarget) {
      const cost = action === 'attack' ? 'Costs 1 AP.' : `Included in ${label} activation.`;
      context.textContent = `This non-combatant has zero combat statistics. ${cost} The target is eliminated without a roll.`;
    } else {
      context.textContent = battle.divineFrenzy ? 'Divine Frenzy: Gain 1D6 Attack when charging. Ignore all other Attack bonuses. Spend 1 Supply to gain an additional 1D6 Attack for that attack. Chain Charge is free. Natural Attack rolls of 6 can critically strike.' : description;
    }
    if (isSheltered(defender.closest('td'))) context.append(' Assault the garrison to unlock eligible structure actions.');
    context.append(` Elimination awards ${eliminationVP} VP.`);
    rollAttacker.textContent = battle.divineFrenzy && !battle.unarmedTarget ? 'Commit ' + label : label;
    cancelBattle.textContent = action === 'charge' ? 'Back to Charge' : `Cancel ${label}`;
    if (isTestingMatch()) battleModifiers.textContent = [attackModifierText(battle), adjacentSupportText(battle), ...garrisonModifierText(battle)].filter(Boolean).join(' · ') || '—';
    else renderBonusColumns(battle);
    updateAttackPool();
    attackDie.textContent = defenceDie.textContent = '—';
    const defenceDice = defenceDiceCount(battle);
    rollDefender.textContent = defenceDice === 1 ? 'Roll defence die' : `Roll ${defenceDice} defence dice`;
    rollDefender.disabled = true;
    calculation.replaceChildren();
    battleOutcome.textContent = '';
    battleOutcome.removeAttribute('data-result');
    rollAttacker.disabled = false;
    resolveBattle.disabled = true;
    revealBattle.hidden = continueBattle.hidden = true;
    continueBattle.textContent = 'Return to Battlefield';
    cpuResultCountdown.hidden = true;
    cpuResultDeadline = 0;
    cancelBattle.hidden = false;
    endAttackInBattle.hidden = action !== 'attack';
    renderBattleResources();
    select(action === 'charge' ? attacker : null);
    if (!battleDialog.open) showCpuPresentationDialog(battleDialog);
    rollAttacker.focus();
  }

  function suspendBattleTimer() {
    clearTimeout(battleTimer);
    battleTimer=undefined;
  }

  function cancelBattleTimer() {
    suspendBattleTimer();
    scheduledBattleAction=null;
  }

  function armBattleTimer() {
    suspendBattleTimer();
    const action=scheduledBattleAction;
    if(!action||isGamePaused())return;
    battleTimer=setTimeout(()=>{
      if(scheduledBattleAction!==action||isGamePaused())return;
      scheduledBattleAction=null;
      battleTimer=undefined;
      if(battle===action.battle&&onlineMatch===action.online&&gamePauseState.generation===action.generation)
        action.callback();
    },Math.max(0,Math.ceil(action.deadline-gameplayTime())));
  }

  function scheduleBattleTimer(callback,delay) {
    cancelBattleTimer();
    scheduledBattleAction={callback,deadline:gameplayTime()+Math.max(0,delay),battle,online:onlineMatch,generation:gamePauseState.generation};
    armBattleTimer();
  }

  function clearCombatRollTimer() {
    cancelBattleTimer();
    pendingCombatRollCompletion=null;
  }

  function finishPendingCombatRoll() {
    if(isGamePaused())return;
    cancelBattleTimer();
    const complete=pendingCombatRollCompletion;
    pendingCombatRollCompletion=null;
    complete?.();
  }

  function scheduleCombatRoll(complete) {
    const originalBattle=battle;
    clearCombatRollTimer();
    pendingCombatRollCompletion=()=>{if(battle===originalBattle&&battle?.phase==='rolling')complete();};
    if((cinematicLocalCombat()||isCpuTurn()&&cpuSpeed.value==='instant')&&!isGamePaused())finishPendingCombatRoll();
    else scheduleBattleTimer(finishPendingCombatRoll,isCpuTurn()?battlePause*cpuSpeedFactors[cpuSpeed.value]:battlePause);
  }

  function resetBattle() {
    clearCombatRollTimer();
    battle = null;
    renderBlessingPopup();
    cpuResultCountdown.hidden = true;
    cpuResultDeadline = 0;
    if (onlineMatch) clearTimeout(onlineMatch.autoTimer);
    if (battleDialog.open) battleDialog.close();
    updateOperationControls();
  }

  function revealNext() {
    if(isGamePaused())return;
    cancelBattleTimer();
    if (battle?.phase !== 'revealing') return;
    const index = calculation.children.length;
    const line = document.createElement('li');
    line.textContent = battle.lines[index];
    calculation.append(line);
    if (onlineMatch) { battle.revealedCount = index + 1; updateCombatPresentation(() => renderDrivenCombatProgress()); persistBattle(); }
    if (index + 1 < battle.lines.length) {
      if(!isCpuTurn()) scheduleBattleTimer(revealNext, battlePause);
      return;
    }
    completeBattle();
  }

  function completeBattle() {
    battle.phase = 'complete';
    updateCombatPresentation(() => showCompletedCinematicCombat());
    battleOutcome.dataset.result = battle.defeated ? 'success' : 'failure';
    battleOutcome.textContent = battle.defeated
      ? 'Attack successful. Defender destroyed.'
      : 'Attack unsuccessful. Defender survives.';
    if (battle.action === 'charge' && !battle.defeated) continueBattle.textContent = 'Continue to Winter';
    if (isCpuTurn()) startCpuCombatCountdown();
    revealBattle.hidden = true;
    continueBattle.hidden = false;
    continueBattle.focus();
    persistBattle();
  }

  function leaveBattle() {
    try { return commitBattleResolution(); }
    finally { if(matchMap&&!restoringMatch)persistBattle(); }
  }

  function commitBattleResolution() {
    if (battle?.phase !== 'complete' || !isSummerOpen()) return;
    const resolved = battle;
    const { attacker, defender, action, defeated } = resolved;
    resetBattle();
    // Older completed saves may predate the stored pre-roll probability.
    const probability = resolved.successProbability ?? (resolved.encirclementAttack && resolved.attackerRoll === undefined ? 1 : exactKillChance(resolved));
    telemetryCombat(resolved,probability);
    // Committed hostile combat only; preview/cancelled attacks never register Revenge.
    cpuAggressiveRecordHostility(attacker, defender);
    const logLabel = `${resolved.label} (${displaySuccessProbability(probability)}%)`;
    const combatLogResult = () => resolved.result.startsWith(`${resolved.label} result`)
      ? logLabel + resolved.result.slice(resolved.label.length)
      : `${logLabel} · ${resolved.result}`;
    if (defeated) {
      const destination = defender.closest('td');
      defender.remove();
      if (action === 'charge' && !cpuGarrisonLocked(attacker) && (!isCpuTurn()||cpuCavalryMayOccupy(attacker,destination)) && emptyCell(destination, attacker.dataset.faction)) {
        const walkOrigin = attacker.closest('td');
        placeUnit(attacker, destination);
        vrAnimateWalk(attacker,[walkOrigin,destination]);
        recordMove(attacker);
        resolved.result += ' The attacker occupied the target square.';
      }
      registerEliminatedUnit(defender);
      controls.get(attacker.dataset.faction).victoryPoints += resolved.eliminationVP;
      recordAction('kills');
      resolved.result += ` Gained ${resolved.eliminationVP} VP.`;
      appendTurnEvent(combatLogResult());
      // Losing the final combatant defeats the faction. Finish the match before offering advance.
      let scoring;
      if (isCombatant(defender) && survivingCombatants(defender.dataset.faction) === 0) {
        ({ scoring } = resolveCombatantElimination());
      }
      renderVictoryTracker(scoring);
      if (winner) {
        pendingAdvance = null;
        skipAdvance.hidden = true;
        chargeUnit = null;
        chargeStart = null;
        chainCharge = false;
        awaitingChainChoice = false;
        closeSeasonForVictory(scoring);
        persistBattle();
        return;
      }
      if (action === 'attack' && isSheltered(destination)) {
        showStructureChoice(attacker, destination, true);
        return;
      }
      if(isCpuTurn()&&cpuExperimentalDoctrine(attacker.dataset.faction))cpuExperimentalMarkOccupation(destination);
      const resource = action === 'charge' ? 'charge-reposition' : 'advance';
      const budget = movementBudget(resource, attacker);
      if (!cpuGarrisonLocked(attacker) && budget > 0 && [...movementDistances(attacker, resource, null, summerMode, false, null, null, budget)]
        .some(([cell, distance]) => distance <= budget && emptyCell(cell, attacker.dataset.faction))) {
        pendingAdvance = { ...resolved, resource, defeatedCell: destination };
        showAdvance();
        return;
      }
    }
    if (!defeated) appendTurnEvent(combatLogResult());
    finishCombat(resolved);
  }

  function finishAdvance() {
    const resolved = pendingAdvance;
    pendingAdvance = null;
    skipAdvance.hidden = true;
    select(null);
    finishCombat(resolved);
  }

  function finishCombat({ result, action, defeated }) {
    if (action === 'attack') {
      updateFactionControls();
      controls.get(activeFaction).status.textContent = `${result} ${remainingAP > 0 ? 'Select a unit to attack again or choose End Attack.' : 'Choose End Attack to open Winter.'}`;
      endAttackAction.focus({ preventScroll: true });
      return;
    }
    if (defeated && !chainCharge) {
      chainCharge = true;
      awaitingChainChoice = true;
      updateFactionControls();
      revealBattlefieldElement(chargeUnit);
      showChargeActions();
      controls.get(activeFaction).status.textContent = result;
      return;
    }
    endSummer(result);
  }

  function activateCharge() {
    const panel = controls.get(activeFaction);
    if (unitActions.hidden || supplyOptions.hidden ||
      !isCombatant(selected) || selected.dataset.faction !== activeFaction || summerMode !== 'uncommitted' ||
      !canUseOperation('charge') || panel.supply < initialOperationSupply() || cpuGarrisonLocked(selected) || isFlanked(selected) || isEncircled(selected)) return;
    const start = {
      cell: selected.closest('td'), ap: remainingAP, movementAP: turnStats.movementAP, supply: panel.supply, turnStart, logSize: turnLogSize(),
      moved: new Set(turnStats.moved), movementBonusPools: new Map(turnStats.movementBonusPools),
    };
    const quote = supplyActivationQuote('charge', panel.supply, false, initialOperationSupply() === 0);
    if (!quote || !commitOperation('charge')) return;
    chargeUnit = selected;
    chargeStart = start;
    panel.supply -= quote.cost;
    appendTurnEvent(initialOperationSupply() ? 'Spent 1 Supply to begin Charge.' : 'Last Stand · Free initial Charge.');
    showSupplyOptions(false);
    updateFactionControls();
    panel.status.textContent = 'Charge active. The first attack is included.';
    showChargeActions();
  }

  function cancelCharge() {
    if (!isSummerOpen() || summerMode !== 'charge' || battleDialog.open || !chargeStart) return;
    const start = chargeStart;
    const marker = chargeUnit;
    const panel = controls.get(activeFaction);
    chargeStart = null;
    chargeUnit = null;
    summerMode = 'uncommitted';
    remainingAP = start.ap;
    turnStats.movementAP = start.movementAP;
    panel.supply = start.supply;
    turnStart = start.turnStart;
    rewindTurnLog(start.logSize);
    turnStats.moved = start.moved;
    turnStats.movementBonusPools = start.movementBonusPools;
    if (marker.closest('td') !== start.cell) placeUnit(marker, start.cell);
    select(null);
    updateFactionControls();
    panel.status.textContent = 'Charge cancelled. Position, AP and Supply restored.';
    marker.focus({ preventScroll: true });
  }

  function activateChainCharge() {
    if (!isSummerOpen() || !awaitingChainChoice || continueChargeAction.disabled || !canBuyChainCharge(chargeUnit)) return;
    const panel = controls.get(activeFaction);
    const quote = chainChargeQuote(chargeUnit, panel.supply);
    if (!quote) return;
    awaitingChainChoice = false;
    panel.supply -= quote.cost;
    if (quote.cost) telemetrySupply(quote.cost);
    updateSummerReadout();
    appendTurnEvent(quote.cost ? 'Spent 1 Supply to begin Chain Charge.' : 'Divine Frenzy · Free Chain Charge.');
    panel.status.textContent = 'Chain Charge active. Move or use the included attack against an adjacent enemy.';
    showChargeActions();
  }

  function setCombatReinforcement(enabled) {
    if (battle?.phase !== 'attacker' || !battleDialog.open || isGamePaused() || battle.reinforcementPaid || battle.attacker.dataset.faction !== activeFaction) return false;
    if (typeof enabled !== 'boolean' || (battle.reinforcement === true) === enabled) return false;
    if (enabled && !reinforcementQuote(battle, controls.get(activeFaction).supply, remainingAP)) return false;
    battle.reinforcement = enabled;
    battle.canCommitSupport = effectiveAttackSV(battle) > 0;
    battle.committedSupport = Math.min(battle.committedSupport, maxAttackSupport(battle, remainingAP));
    updateAttackPool();
    return true;
  }

  function rollCombatAttacker() {
    if (battle?.phase !== 'attacker' || !battleDialog.open || battle.reinforcementPaid || isGamePaused()) return;
    const { action, attacker, defender, attackerCell } = battle;
    if (!canUseCombatAction(action, attacker) || !attackTargets(attacker, action, attackerCell).includes(defender)) return;
    if (!Number.isInteger(battle.committedSupport) || battle.committedSupport < 0 ||
        battle.committedSupport > maxAttackSupport(battle, remainingAP)) return;
    const apCost = attackBaseAP(battle) + battle.committedSupport;
    if (apCost > remainingAP) return;
    const panel = controls.get(activeFaction);
    const reinforcementCost = battle.reinforcement === true ? reinforcementQuote(battle, panel.supply, remainingAP) : {cost:0};
    if (!reinforcementCost) return;
    battle.availableAP = remainingAP;
    battle.successProbability = exactKillChance(battle);
    if (action === 'charge') {
      if(chargeStart)telemetrySupply(initialOperationSupply());
      chargeStart = null;
    } else {
      if (!commitOperation('combat')) return;
    }
    if (reinforcementCost.cost) {
      panel.supply -= reinforcementCost.cost;
      battle.reinforcementPaid = true;
      telemetrySupply();
      appendTurnEvent('Spent 1 Supply for Reinforcement (+2 SV).');
    }
    remainingAP -= apCost;
    recordAction('attackAP', apCost);
    recordAction('attacks');
    updateSummerReadout();
    renderBattleResources();
    turnStart = null;
    rollAttacker.disabled = true;
    cancelBattle.hidden = true;
    endAttackInBattle.hidden = true;
    if (battle.unarmedTarget) {
      battle.defeated = true;
      battle.result = 'Non-combatant eliminated.';
      completeBattle();
      return;
    }
    if (battle.divineFrenzy) {
      // Commit once, including the hidden blessing, before any player sees it.
      battle.blessingFaces = rollCombatDice(battle.blessingEnhanced ? 2 : 1);
      battle.blessing = battle.blessingFaces.reduce((sum, face) => sum + face, 0);
      battle.phase = 'blessing';
      persistBattle();
      updateAttackPool();
      document.querySelector('#blessing-pray').focus();
      return;
    }
    beginCommittedAttackRoll();
  }

  function blessingPhase(combat) {
    return ['blessing','blessing-rolling','blessing-reveal'].includes(combat?.phase);
  }

  function blessingAnimationDuration() {
    return isCpuTurn() ? Math.round(2000 * cpuSpeedFactors[cpuSpeed.value]) : 2000;
  }

  function blessingSacrificeQuote(combat = battle) {
    if (!combat?.divineFrenzy || combat.phase !== 'blessing' || combat.unarmedTarget ||
        combat.blessingEnhanced || combat.attacker !== chargeUnit ||
        isEncircled(combat.attacker)) return null;
    return supplyActivationQuote('sacrifice', controls.get(activeFaction).supply);
  }

  function offerBlessingSacrifice() {
    if (!battleDialog.open || isGamePaused() || (onlineMatch && onlineMatch.session.role !== 'host') ||
        battle?.attacker?.dataset.faction !== activeFaction) return false;
    const quote = blessingSacrificeQuote();
    if (!quote) return false;
    // The first hidden die was fixed at commitment; pay before adding the second.
    const faces = [...(battle.blessingFaces ?? [battle.blessing]), rollCombatDice(1)[0]];
    controls.get(activeFaction).supply -= quote.cost;
    battle.blessingPerAttack = true;
    battle.blessingEnhanced = true;
    battle.blessingFaces = faces;
    battle.blessing = faces.reduce((sum, face) => sum + face, 0);
    battle.successProbability = exactKillChance({...battle, blessing: undefined});
    telemetrySupply(quote.cost);
    appendTurnEvent('Divine Frenzy · Offered a sacrifice (1 Supply) for this attack.');
    updateSummerReadout();
    renderBattleResources();
    persistBattle();
    updateAttackPool();
    document.querySelector('#blessing-pray').focus();
    return true;
  }

  function prayForBlessing() {
    if (battle?.phase !== 'blessing' || !battle.divineFrenzy || isGamePaused() ||
        (onlineMatch && onlineMatch.session.role !== 'host')) return;
    battle.phase = 'blessing-rolling';
    persistBattle();
    updateAttackPool();
    resumeBlessingTimer();
  }

  function resumeBlessingTimer() {
    if (!battle?.divineFrenzy || (onlineMatch && onlineMatch.session.role !== 'host')) return;
    if (battle.phase === 'blessing-rolling') {
      scheduleBattleTimer(() => {
        battle.phase = 'blessing-reveal';
        persistBattle();
        updateAttackPool();
        resumeBlessingTimer();
      }, blessingAnimationDuration());
    } else if (battle.phase === 'blessing-reveal') {
      scheduleBattleTimer(beginCommittedAttackRoll, isCpuTurn() && cpuSpeed.value === 'instant' ? 0 : 650);
    }
  }

  function beginCommittedAttackRoll() {
    if (!battle || (battle.divineFrenzy && battle.phase !== 'blessing-reveal')) return;
    const rolls = rollCombatDice(attackDiceCount(battle));
    const result = combatAttackRoll(rolls, battle);
    battle.phase = 'rolling';
    battle.pendingRoll = { side: 'attacker', rolls, result };
    updateCombatPresentation(() => renderDrivenCombatProgress());
    persistBattle();
    updateAttackPool();
    attackDie.textContent = 'Rolling…';
    scheduleCombatRoll(() => {
      battle.attackerRoll = result;
      battle.attackerDice = rolls;
      delete battle.pendingRoll;
      battle.critical = combatCriticalBonus(result, battle);
      attackDie.textContent = combatRollText(rolls, result);
      battle.phase = 'defender';
      rollDefender.disabled = false;
      updateCombatPresentation(() => renderDrivenCombatProgress());
      persistBattle();
      if (onlineMatch) scheduleOnlineAuto();
      else if ((autoBattleEnabled || cinematicLocalCombat()) && !isCpuTurn()) rollDefender.click();
      else rollDefender.focus();
    });
  }

  function rollCombatDefender() {
    if (battle?.phase !== 'defender') return;
    rollDefender.disabled = true;
    battle.phase = 'rolling';
    defenceDie.textContent = 'Rolling…';
    const rolls = rollCombatDice(defenceDiceCount(battle));
    const result = Math.max(...rolls);
    battle.pendingRoll = { side: 'defender', rolls, result };
    persistBattle();
    scheduleCombatRoll(() => {
      battle.defenceDice = rolls;
      delete battle.pendingRoll;
      battle.defenceRoll = result;
      updateCombatPresentation(() => renderDrivenCombatProgress());
      defenceDie.textContent = combatRollText(rolls, defenceRollText(result));
      showBattleModifiers();
      persistBattle();
    });
  }

  function resolveCombatRolls() {
    if (battle?.phase !== 'resolve') return;
    const { attackerRoll, defenceRoll, bonus, critical, chargeAttack, normalFlank, cavalryFlank, terrainAttack, attackerTerrain,
      armor, hopliteArmor, terrainArmor, defenderTerrain, label } = battle;
    const attackResult = combatAttackValue(attackerRoll, battle);
    const effectiveArmor = combatArmourValue(defenceRoll, battle);
    const attackExpression = [bonus, critical, chargeAttack, normalFlank, cavalryFlank, terrainAttack, battle.blessing]
      .filter(Boolean)
      .reduce((sum, modifier) => `${sum} ${modifier < 0 ? '−' : '+'} ${Math.abs(modifier)}`, String(attackerRoll));
    battle.defeated = attackResult > effectiveArmor;
    const outcome = battle.defeated ? 'Defender destroyed.' : 'Defender survives.';
    battle.result = `${label} result ${attackResult} vs. Effective Armour ${effectiveArmor}. ${outcome}`;
    battle.lines = [
      battle.divineFrenzy ? `Divine Frenzy · Blessing +${battle.blessing}${battle.blessingEnhanced ? ' ('+battle.blessingFaces.join(' + ')+')' : ''} · Attack roll ${attackerRoll} · Defence roll ${defenceRollText(defenceRoll)}.` : `Attack roll ${attackerRoll} · Defence roll ${defenceRollText(defenceRoll)} · Base Attack ${bonus >= 0 ? '+' : '−'}${Math.abs(bonus)}.`,
      ...(critical ? [`Critical strike · ${signedModifier(critical)} Attack.`] : []),
      ...(battle.chargeKind || normalFlank ? [`${attackModifierText(battle)}.`] : []),
      ...(battle.adjacentSupport || battle.defenceAdjacentSupport ? [`${adjacentSupportText(battle)}.`] : []),
      ...(terrainAttack ? [`${attackerTerrain} · ${signedModifier(terrainAttack)} Attack.`] : []),
      `Defender base Armour ${armor}.`,
      ...(hopliteArmor ? [`Adjacent Hoplites · +${hopliteArmor} Armour.`] : []),
      ...(terrainArmor ? [`${defenderTerrain} · ${signedModifier(terrainArmor)} Armour.`] : []),
      ...garrisonModifierText(battle).map(effect => `${effect}.`),
      `Attack result ${attackResult} (${attackExpression}) vs. Effective Armour ${effectiveArmor} (${battle.effectiveArmor} + ${defenceValue(defenceRoll)}).`,
    ];
    battle.phase = 'revealing';
    resolveBattle.disabled = true;
    revealBattle.hidden = false;
    revealBattle.focus();
    updateCombatPresentation(() => renderDrivenCombatProgress());
    if (cinematicLocalCombat()) { persistBattle(); updateCombatPresentation(() => beginCinematicReveal()); }
    else if (onlineMatch) { battle.revealedCount = 0; persistBattle(); scheduleBattleTimer(revealNext, battlePause); }
    else if (isCpuTurn()) { /* CPU pacing controls the reveal. */ }
    else if (autoBattleEnabled) revealBattle.click();
    else scheduleBattleTimer(revealNext, battlePause);
  }

  function revealCombatResults() {
    if (onlineMatch || isGamePaused()) return;
    while (battle?.phase === 'revealing') revealNext();
  }

  function finishAttackFromBattle() {
    if (battle?.action !== 'attack' || battle.phase !== 'attacker') return;
    resetBattle();
    endSummer();
  }

  function cancelUncommittedBattle() {
    if (battle?.phase !== 'attacker') return;
    const { attacker } = battle;
    resetBattle();
    if (attacker === chargeUnit) showChargeActions();
    else {
      select(attacker);
      openUnitActions(attacker);
    }
  }
