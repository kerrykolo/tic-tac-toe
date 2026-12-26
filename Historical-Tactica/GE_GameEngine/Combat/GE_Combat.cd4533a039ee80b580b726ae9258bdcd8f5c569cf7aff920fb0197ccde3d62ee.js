// ======================================================
// GE.Combat
// ======================================================
// PURPOSE: Existing game functions grouped by responsibility.
// Shared classic-script state remains authoritative.
// ======================================================

  function attackTargets(attacker, action = 'attack', origin = attacker.closest('td')) {
    if (!isCombatant(attacker) || !origin || origin.dataset.safeHaven) return [];
    const range = action === 'charge' ? 1 : 1 + (Number(unitCards.get(attacker).stats.range) || 0);
    const faction = attacker.dataset.faction;
    const targets = [];
    for (const cell of tilesWithinRange(origin, Math.max(1, range))) {
      if (cell === origin || cell.dataset.safeHaven) continue;
      const unit = cell.querySelector('.unit');
      const distance = Math.abs(cell.cellIndex - origin.cellIndex) +
        Math.abs(cell.parentElement.sectionRowIndex - origin.parentElement.sectionRowIndex);
      if (isSheltered(cell)) {
        if (action !== 'attack' || distance !== 1) continue;
        if (!unit) {
          if (structureRaidQuote(cell, faction) || canOccupyStructure(attacker, cell))
            targets.push(cell.querySelector('.base-marker') ?? cell);
          continue;
        }
      } else if (distance > range) continue;
      if (unit && unit.dataset.faction !== faction && !lastStandDefeated(unit.dataset.faction)) targets.push(unit);
    }
    return targets;
  }

  function canUseCombatAction(action, marker) {
    if (!isCombatant(marker) || marker?.closest('td')?.dataset.safeHaven || pendingAdvance) return false;
    if (action === 'charge') {
      return isSummerOpen() && summerMode === 'charge' && !awaitingChainChoice &&
        Boolean(marker && marker === chargeUnit && table.contains(marker));
    }
    const { mode, ap, supply } = combatActions[action];
    return Boolean(marker && table.contains(marker) && marker.dataset.faction === activeFaction &&
      canUseOperation(mode) && remainingAP >= ap && controls.get(activeFaction).supply >= supply);
  }

  function chainChargeSupplyCost(marker) {
    return unitCards.get(marker)?.type === 'berserker' ? 0 : 1;
  }

  function chainChargeQuote(marker, supply) {
    const available = awaitingChainChoice || (pendingAdvance?.action === 'charge' && !chainCharge);
    if (!marker || marker !== chargeUnit || !available || isEncircled(marker)) return null;
    return supplyActivationQuote('chainCharge', supply, false, chainChargeSupplyCost(marker) === 0);
  }

  function canBuyChainCharge(marker) {
    return Boolean(chainChargeQuote(marker, controls.get(activeFaction).supply));
  }

  function isFlanking(attacker, defender, origin = attacker.closest('td'), at = battlefieldUnitAt,
    target = defender.closest('td'), sheltered = isSheltered(target)) {
    if (sheltered || target.dataset.safeHaven || origin.dataset.safeHaven) return false;
    return isCombatant(attacker) && flankedAt(defender, target, at);
  }

  function hostileCountAt(marker, cell, at) {
  return orthogonalNeighbors(cell).filter(neighbor => {
    const enemy = at(neighbor);
    return isCombatant(enemy) && enemy.dataset.faction !== marker.dataset.faction;
  }).length;
}

function flankedAt(marker, cell, at) {
  return hostileCountAt(marker, cell, at) >= 2;
}

  function isFlanked(marker) {
    const cell = marker?.closest('td');
    return Boolean(cell && !cell.dataset.safeHaven && !isSheltered(cell) &&
      flankedAt(marker, cell, battlefieldUnitAt));
  }

  function adjacentSupportValue(unit, cell, at) {
    return orthogonalNeighbors(cell).filter(neighbor => {
      const ally = at(neighbor);
      return ally !== unit && isCombatant(ally) && !isSheltered(neighbor) &&
        ally.dataset.faction === unit.dataset.faction;
    }).length;
  }

  function hopliteArmourBonus(marker) {
    if (unitCards.get(marker).type !== 'hoplite') return 0;
    const allies = orthogonalNeighbors(marker.closest('td')).map(battlefieldUnitAt);
    const adjacent = allies.filter(unit =>
      unit?.dataset.faction === marker.dataset.faction && unitCards.get(unit).type === 'hoplite'
    ).length;
    return Math.min(modifiers.hopliteArmourCap, adjacent * modifiers.hopliteArmour);
  }

  function armourBreakdown(marker, cell = marker.closest('td'), garrison = isSheltered(cell)) {
    if (isNonCombatant(marker)) return {armor:0, defenderTerrain:cell.dataset.terrain, terrainArmor:0, garrisonArmour:0, hopliteArmor:0, effectiveArmor:0};
    const armor = Number(unitCards.get(marker).stats.armor) || 0;
    const defenderTerrain = cell.dataset.terrain;
    const terrainArmor = garrison ? 0 : (modifiers[`${defenderTerrain}Armour`] ?? 0);
    const garrisonArmour = garrison ? modifiers.garrisonDefenceArmour : 0;
    const hopliteArmor = hopliteArmourBonus(marker);
    return { armor, defenderTerrain, terrainArmor, garrisonArmour, hopliteArmor, effectiveArmor: armor + terrainArmor + garrisonArmour + hopliteArmor };
  }

  // Virtual occupancy changes only the attacker's position; never mutate the board.
  function createVirtualOccupancy(unit, destination) {
    const origin = unit.closest('td');
    return cell => !cell || cell.dataset.safeHaven ? null
      : cell === destination ? unit : cell === origin ? null : battlefieldUnitAt(cell);
  }

  // CPU previews supply virtual occupancy for both formations and flank status.
  function calculateCombatContext(attacker, defender, action, {
    attackerCell = attacker.closest('td'), at = battlefieldUnitAt,
    availableAP = null
  } = {}) {
    const destination = defender.closest('td');
    if (!isCombatant(attacker)) return null;
    // Reuse defender information only within this synchronous evaluation.
    const defenderGarrison = isSheltered(destination);
    const {armor,defenderTerrain,terrainArmor,garrisonArmour,hopliteArmor,effectiveArmor} = armourBreakdown(defender,destination,defenderGarrison);
    const attackerTerrain = attackerCell.dataset.terrain;
    const attackerGarrison = isSheltered(attackerCell);
    const terrainAttack = attackerGarrison ? 0 : (modifiers[`${attackerTerrain}Attack`] ?? 0);
    const flanking = isFlanking(attacker,defender,attackerCell,at,destination,defenderGarrison);
    const chargeKind = action === 'charge' ? 'chargeAttack' : null;
    const chargeAttack = chargeKind ? modifiers[chargeKind] : 0;
    const normalFlank = flanking ? (hostileCountAt(defender, destination, at) - 1) * modifiers.flankingAttack : 0;
    const card = unitCards.get(attacker);
    const divineFrenzy = action === 'charge' && card.type === 'berserker';
    const cavalryFlank = action === 'charge' && flanking && card.type === 'cavalry' ? modifiers.cavalryFlankAttack : 0;
    const bonus = Number(card.stats.attack) || 0;
    const unarmedTarget = isNonCombatant(defender);
    const encirclementAttack = isEncircledAt(defender,destination,at);
    const adjacentSupport = unarmedTarget ? 0 : adjacentSupportValue(attacker, attackerCell, at);
    const defenceAdjacentSupport = unarmedTarget ? 0 : adjacentSupportValue(defender, destination, at);
    const attackGarrisonSupport = attackerGarrison && !unarmedTarget ? modifiers.garrisonSupport : 0;
    const defenceGarrisonSupport = defenderGarrison && !unarmedTarget ? modifiers.garrisonSupport : 0;
    const support = { adjacentSupport: divineFrenzy ? 0 : adjacentSupport, defenceAdjacentSupport, attackGarrisonSupport: divineFrenzy ? 0 : attackGarrisonSupport, defenceGarrisonSupport };
    return {
      divineFrenzy, ...(divineFrenzy ? { divineFrenzyCritical: true, blessingEnhanced: false, blessingPerAttack: true } : {}), bonus: divineFrenzy ? 0 : bonus, chargeKind,
      chargeAttack: divineFrenzy ? 0 : chargeAttack, normalFlank: divineFrenzy ? 0 : normalFlank,
      cavalryFlank: divineFrenzy ? 0 : cavalryFlank, attackerTerrain, terrainAttack: divineFrenzy ? 0 : terrainAttack,
      armor, defenderTerrain, terrainArmor, garrisonArmour, hopliteArmor, effectiveArmor,
      encirclementAttack, ...(unarmedTarget ? { unarmedTarget: true } : {}), ...support,
      canCommitSupport: !divineFrenzy && adjacentSupport + attackGarrisonSupport > 0,
      committedSupport: availableAP === null ? 0 : maxAttackSupport({action, divineFrenzy, ...support}, availableAP),
    };
  }

  function effectiveAttackSV(combat) {
    return combat.divineFrenzy ? 0 : combat.adjacentSupport + combat.attackGarrisonSupport + (combat.reinforcement === true ? 2 : 0);
  }

  function reinforcementQuote(combat, supply, ap, cell = combat?.attacker?.closest('td'), at = battlefieldUnitAt) {
    if (!combat || combat.divineFrenzy || combat.unarmedTarget || !combat.attacker || !cell || cell.dataset.safeHaven ||
        isEncircledAt(combat.attacker,cell,at) || (!isSheltered(cell) && flankedAt(combat.attacker,cell,at)) ||
        !Number.isSafeInteger(ap) || ap <= attackBaseAP(combat)) return null;
    return supplyActivationQuote('reinforcement', supply, combat.reinforcementPaid === true);
  }

  function maxAttackSupport(combat, ap) {
    return Math.max(0, Math.min(effectiveAttackSV(combat), ap - attackBaseAP(combat)));
  }

  function attackDiceCount(combat) {
    return combat.divineFrenzy ? 1 : 1 + combat.committedSupport;
  }

  function defenceDiceCount(combat) {
    return 1 + combat.defenceGarrisonSupport + (combat.defenceAdjacentSupport ?? 0);
  }

  function attackBaseAP(combat) {
    return combatActions[combat.action].ap ?? 0;
  }

  function rollCombatDice(count) {
    return Array.from({ length: count }, () => Math.floor(Math.random() * 6) + 1);
  }

  function defenceValue(roll) {
    return roll === 1 ? modifiers.defenceOne : roll;
  }

  function criticalAttackBonus(roll) {
    return roll === 6 ? modifiers.criticalAttack : 0;
  }

  function combatAttackRoll(rolls, combat) {
    return Math.max(...rolls);
  }

  function combatCriticalBonus(roll, combat) {
    // Committed pre-amendment saves retain their original no-critical rule.
    return combat.divineFrenzy && combat.divineFrenzyCritical !== true ? 0 : criticalAttackBonus(roll);
  }

  function combatAttackValue(attackRoll, combat) {
    if (combat.divineFrenzy) return attackRoll + (combat.blessing ?? 0) + combatCriticalBonus(attackRoll, combat);
    const { bonus, chargeAttack, normalFlank = 0, cavalryFlank = 0, terrainAttack } = combat;
    return attackRoll + bonus + chargeAttack + normalFlank + cavalryFlank + terrainAttack + combatCriticalBonus(attackRoll, combat);
  }

  // Keep the pre-roll armour intact for probability calculations and saved battles.
  function combatArmourValue(defenceRoll, { effectiveArmor }) {
    return effectiveArmor + defenceValue(defenceRoll);
  }

  function exactKillChance(combat) {
    if (combat.unarmedTarget) return 1;
    const attackDice = attackDiceCount(combat);
    const defenceDice = defenceDiceCount(combat);
    // The outcome distribution depends only on dice count, not the attack roll.
    // Compute each defence multiplicity once, retaining the original summation order.
    const defenceOutcomes = [];
    for (let roll = 1; roll <= 6; roll++) {
      defenceOutcomes[roll] = roll ** defenceDice - (roll - 1) ** defenceDice;
    }
    const unknownBlessing = combat.divineFrenzy && !Number.isInteger(combat.blessing);
    const blessingDice = unknownBlessing ? (combat.blessingEnhanced === true ? 2 : 1) : 0;
    let kills = 0;
    // Keep the natural Attack die distinct: a blessing of six never crits.
    for (let attackRoll = 1; attackRoll <= 6; attackRoll++) {
      const attackOutcomes = attackRoll ** attackDice - (attackRoll - 1) ** attackDice;
      const baseResult = combatAttackValue(attackRoll, combat);
      const blessingMin = blessingDice, blessingMax = 6 * blessingDice;
      for (let extraBlessing = blessingMin; extraBlessing <= blessingMax; extraBlessing++) {
        const attackResult = baseResult + extraBlessing;
        for (let defenceRoll = 1; defenceRoll <= 6; defenceRoll++) {
          if (attackResult > combatArmourValue(defenceRoll, combat)) {
            kills += attackOutcomes * defenceOutcomes[defenceRoll] * (blessingDice === 2 ? 6 - Math.abs(7 - extraBlessing) : 1);
          }
        }
      }
    }
    return kills / (6 ** (attackDice + defenceDice + blessingDice));
  }

  // Display only: uncertain odds round upwards in 5-point steps, never to certainty.
  function displaySuccessProbability(probability) {
    return probability === 1 ? 100 : Math.min(99, Math.ceil(probability * 20) * 5);
  }

  function killChance(combat) {
    return displaySuccessProbability(exactKillChance(combat));
  }
