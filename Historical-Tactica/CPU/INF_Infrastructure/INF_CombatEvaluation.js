// ======================================================
// INF.CombatEvaluation
// ======================================================
// Existing CPU functions; shared classic-script game state.
// Function bodies preserved during structural relocation.
// ======================================================

  function cpuUnitTargets(unit, cell = unit.closest('td'), action = 'attack') {
    return attackTargets(unit, action, cell).filter(target => target.classList.contains('unit'));
  }

  // Predict attacks and Charges using the real combat probability calculator,
  // with the attacking unit virtually relocated. No DOM or match mutation.
  function cpuCombatEstimate(unit,target,cell,ap,action='attack',preferNatural=null,pendingFollowup=false) {
    if (cpuStrategicDoctrine(unit.dataset.faction)) {
      return cpuStrategicPreview(unit,target,cell,ap,action) ?? {chance:0,supportAP:0};
    }
    const combat = calculateCombatContext(unit,target,action,{
      attackerCell:cell, at:createVirtualOccupancy(unit,cell), availableAP:ap
    });
    if (!combat) return {chance:0,supportAP:0};
    // Reserve unpaid initial and follow-up operation Supply in previews.
    const reservedSupply = action !== 'charge' ? 0 : summerMode !== 'charge'
      ? initialOperationSupply(unit.dataset.faction) : (awaitingChainChoice||pendingFollowup) ? chainChargeSupplyCost(unit) : 0;
    const supply = controls.get(unit.dataset.faction).supply - reservedSupply;
    const choice = cpuReinforcementChoice({...combat, action, attacker:unit}, ap, supply, cell, createVirtualOccupancy(unit,cell), preferNatural);
    return {chance:exactKillChance(cpuBlessingChoice(choice,supply,cell,createVirtualOccupancy(unit,cell))),supportAP:choice.committedSupport};
  }

  // A CPU evaluates the expected gain, never either hidden blessing face.
  function cpuBlessingChoice(combat, supply, cell = combat.attacker?.closest('td'), at = battlefieldUnitAt) {
    if (!combat.divineFrenzy) return combat;
    const ordinary = {...combat, blessing: undefined};
    if (combat.blessingEnhanced || combat.unarmedTarget || supply < 1 || !cell || isEncircledAt(combat.attacker,cell,at)) return ordinary;
    const enhanced = {...ordinary, blessingEnhanced:true};
    return exactKillChance(enhanced) - exactKillChance(ordinary) >= 0.15 ? enhanced : ordinary;
  }

  function cpuReinforcementChoice(combat, ap, supply, cell = combat.attacker.closest('td'), at = battlefieldUnitAt, preferNatural=null) {
    const ordinary = {...combat, reinforcement:false};
    ordinary.committedSupport = maxAttackSupport(ordinary,ap);
    const compulsory = combat.attacker?.dataset?.faction != null && cpuAggressiveDoctrine(combat.attacker.dataset.faction);
    if ((!compulsory && preferNatural?.(ordinary)) || !reinforcementQuote(combat,supply,ap,cell,at)) return ordinary;
    const enhanced = {...ordinary, reinforcement:true};
    enhanced.committedSupport = maxAttackSupport(enhanced,ap);
    return compulsory || (enhanced.committedSupport > ordinary.committedSupport && exactKillChance(enhanced) > exactKillChance(ordinary)) ? enhanced : ordinary;
  }

  function cpuPrepareCombatSupport(preferNatural=null) {
    if (cpuStrategicDoctrine()) {
      const cell=battle.attacker.closest('td'),supply=controls.get(activeFaction).supply;
      const roll = (cpuStrategicSiegeMatches(battle.attacker,battle.defender,cell) &&
        cpuStrategicFullDice(battle,remainingAP,supply,cell,battlefieldUnitAt)) ||
        cpuStrategicStormDice(battle,remainingAP,supply,cell,battlefieldUnitAt) ||
        cpuStrategicDice(battle,remainingAP,supply,cell,battlefieldUnitAt);
      if (roll.reinforcement !== (battle.reinforcement === true)) setCombatReinforcement(roll.reinforcement);
      battle.committedSupport = Math.min(roll.supportAP,maxAttackSupport(battle,remainingAP));
      return;
    }
    const choice = cpuReinforcementChoice(battle,remainingAP,controls.get(activeFaction).supply,battle.attacker.closest('td'),battlefieldUnitAt,preferNatural);
    if (choice.reinforcement !== (battle.reinforcement === true)) setCombatReinforcement(choice.reinforcement);
    battle.committedSupport = maxAttackSupport(battle,remainingAP);
  }

  function cpuAttackChance(unit,target,cell,ap) { return cpuCombatEstimate(unit,target,cell,ap).chance; }

  function cpuAttackAllowed(action,chance,supportAP,garrison=false,cavalry=false) {
    if(cpuStrategicDoctrine())return cpuStrategicGrade(chance)>=3;
    if(cpuEasyDoctrine())return action==='charge'?chance>=0.6||supportAP>=2:true; if(cpuAggressiveDoctrine())return chance>0; return action==='charge'?(cavalry?chance>0.6:chance>=cpuGpr.chargeChance/100):garrison?chance>cpuGpr.garrisonChance/100||supportAP+combatActions.attack.ap>=cpuGpr.garrisonAP:chance>cpuGpr.attackChance/100||supportAP>=cpuGpr.attackSupport; }
