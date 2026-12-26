// Structure Assault shares the Attack operation, save graph and per-turn raid ledger.
// Keep the existing script path for release manifests and older installations.
function removeVillageSupply(token) {
  const cell = token.closest('td');
  if (cell && token.dataset.townLabel) cell.setAttribute('aria-label', token.dataset.townLabel);
  token.remove();
}

function structureName(cell) {
  return mainBaseAt(cell) ? 'Main Base' : cell.querySelector('.outpost-marker') ? 'Outpost' : 'Town';
}

function structureRaidQuote(cell, faction = activeFaction) {
  const player = controls.get(faction);
  if (!player || !isSheltered(cell) || cell.querySelector('.unit') || turnStats?.attackedBases.has(cell)) return null;
  const prestige = 1 + earnedLapBonus(player.victoryPoints);
  const marker = cell.querySelector('.base-marker');
  if (!marker) {
    return !lastStandActive(faction) && player.supply < modifiers.supplyCap && player.victoryPoints >= prestige
      ? { vp: -prestige, supply: Math.min(2, modifiers.supplyCap - player.supply) } : null;
  }
  if (marker.dataset.faction === faction || !supplyActivationQuote('raid', player.supply)) return null;
  if (mainBaseAt(cell) && lastStandDefeated(marker.dataset.faction)) return null;
  return { vp: mainBaseAt(cell) ? combatVPReward(marker, faction) : 5 * prestige, supply: -1 };
}

function canOccupyStructure(unit, cell) {
  return cell.matches(townSiteSelector) && !cell.querySelector('.unit') &&
    (!isCpuFaction(unit.dataset.faction) || (!cpuGarrisonLocked(unit) &&
      cpuCavalryMayOccupy(unit, cell) && cpuCavalryMayMove(unit, cell) && canAnchorMoveToTile(unit, cell)));
}

function renderRaidMarkers() {
  table.querySelectorAll('td.raided').forEach(cell => cell.classList.remove('raided'));
  table.querySelectorAll('.raid-marker').forEach(marker => marker.remove());
  for (const cell of turnStats?.attackedBases ?? []) {
    cell.classList.add('raided');
    const marker = document.createElement('span');
    marker.className = 'raid-marker';
    marker.textContent = 'Raided';
    cell.append(marker);
  }
}

function structureOptions(unit, cell) {
  const raid = structureRaidQuote(cell, unit.dataset.faction);
  const occupy = canOccupyStructure(unit, cell);
  const terms = raid ? raid.supply > 0 ? `Pay ${-raid.vp} Renown (VP) for ${raid.supply} Supply.`
    : `Pay 1 Supply for ${raid.vp} Renown (VP).` :
    turnStats.attackedBases.has(cell) ? 'Already raided this turn.' : 'Raid unavailable.';
  return { raid, occupy, terms };
}

function showStructureChoice(unit, cell, paid = false) {
  const { raid, occupy, terms } = structureOptions(unit, cell);
  if (!raid && !occupy) {
    delete turnStats.structureChoice;
    if (paid) finishCombat({result:'Assault successful. No eligible structure action.', action:'attack'});
    return;
  }
  turnStats.structureChoice = { unit, cell, paid };
  document.querySelector('#base-attack-title').textContent = `Assault ${structureName(cell)}`;
  document.querySelector('#base-attack-cost').textContent =
    `${paid ? 'Assault paid.' : 'Spend 1 AP.'} ${terms}${occupy ? ' Occupy to garrison instead of raiding.' : ''}`;
  document.querySelector('#commit-base-attack').disabled = !raid;
  document.querySelector('#occupy-structure').hidden = !occupy;
  document.querySelector('#cancel-structure').hidden = paid;
  showCpuPresentationDialog(baseAttackDialog);
}

function commitStructureChoice(raid) {
  const choice = turnStats?.structureChoice;
  if (!choice || !baseAttackDialog.open || isGamePaused() || !isSummerOpen() || battle || pendingAdvance) return;
  const { unit, cell, paid } = choice;
  const origin = unit.closest('td');
  if (!table.contains(unit) || !isCombatant(unit) || unit.dataset.faction !== activeFaction ||
      origin.dataset.safeHaven || !orthogonalNeighbors(origin).includes(cell) || !isSheltered(cell)) return;
  const options = structureOptions(unit, cell);
  if (raid ? !options.raid : !options.occupy) return;
  if (paid) {
    if (summerMode !== 'combat') return;
  } else {
    if (!canUseCombatAction('attack', unit) || !commitOperation('combat')) return;
    remainingAP -= combatActions.attack.ap;
    recordAction(raid ? 'raidAP' : 'attackAP', combatActions.attack.ap);
    recordAction('attacks');
  }
  delete turnStats.structureChoice;
  baseAttackDialog.close();
  const player = controls.get(activeFaction);
  let result;
  if (raid) {
    const { vp, supply } = options.raid;
    player.supply += supply;
    player.victoryPoints += vp;
    if (supply > 0) turnStats.villageSupplyGained += supply;
    else {
      telemetrySupply();
      appendTurnEvent(mainBaseAt(cell) ? 'Spent 1 Supply to raid enemy base.' : 'Spent 1 Supply to raid enemy outpost.');
    }
    if (mainBaseAt(cell)) recordAction('baseHits');
    if (vp < 0) {
      const stats = telemetryFaction();
      if (stats) stats.townRaidCost = (stats.townRaidCost ?? 0) - vp;
    } else telemetryRaid(vp, mainBaseAt(cell) ? combatBaseVPReward(mainBaseAt(cell)) : 5);
    turnStats.attackedBases.add(cell);
    renderRaidMarkers();
    result = `${structureName(cell)} raided. ${signedModifier(vp)} VP, ${signedModifier(supply)} Supply.`;
  } else {
    placeUnit(unit, cell);
    vrAnimateWalk(unit, [origin, cell]);
    recordMove(unit);
    if (isCpuTurn() && cpuExperimentalDoctrine()) cpuExperimentalMarkOccupation(cell);
    result = `${structureName(cell)} occupied.`;
  }
  appendTurnEvent(raid ? `Raid (${displaySuccessProbability(1)}%) · ${result}` : result);
  select(null);
  renderVictoryTracker();
  finishCombat({ result, action:'attack' });
  persistBattle();
}
