// ======================================================
// INF.Eligibility
// ======================================================
// Existing CPU functions; shared classic-script game state.
// Function bodies preserved during structural relocation.
// ======================================================

  // Local CPU proof of concept. All decisions use the same legal movement,
  // combat, dice and season handlers as human play. No independent game state.
  // Explicit controllers take precedence; old saves and dedicated modes retain their legacy configuration.
  function cpuControllerForOption(option) {
    return option==='strategic'?{type:'cpu',difficulty:'normal',behaviour:'strategic'}:option==='formation'?{type:'cpu',difficulty:'normal',behaviour:'formation'}:option==='aggressive'?{type:'cpu',difficulty:'normal',behaviour:'aggressive'}:{type:'cpu',difficulty:option};
  }
  function cpuControllerOption(controller) {
    return controller?.behaviour==='strategic'?'strategic':controller?.behaviour==='formation'?'formation':controller?.behaviour==='aggressive'?'aggressive':controller?.difficulty??'normal';
  }
  function factionController(faction, map = matchMap) {
    if (!map || !faction || !Number.isInteger(Number(faction)) || Number(faction)<1 || Number(faction)>map.players) return null;
    if (map.controllers) return map.controllers[faction] ?? null;
    return map.cpuFaction === faction || map.cpuFaction === 'both'
      ? cpuControllerForOption(map.spectatorDifficulties?.[faction] ?? map.cpuDifficulty ?? 'normal') : {type:'human'};
  }

  // Missing or unknown profiles retain the original CPU doctrine.
  function cpuBehaviour(faction, map = matchMap) {
    const controller=factionController(faction,map);
    return controller?.type==='cpu' && ['aggressive','formation','strategic'].includes(controller.behaviour) ? controller.behaviour : 'default';
  }

  function cpuEasyDoctrine(faction=activeFaction) {
    const controller=factionController(faction);
    return controller?.type==='cpu' && controller.difficulty==='easy' && cpuBehaviour(faction)==='default';
  }

  function cpuStrategicDoctrine(faction=activeFaction) { return cpuBehaviour(faction)==='strategic'; }

  function cpuExperimentalDoctrine(faction=activeFaction) { return cpuBehaviour(faction)==='formation'; }

  function cpuAggressiveDoctrine(faction=activeFaction) {
    return cpuBehaviour(faction)==='aggressive' && !cpuEndgameEnabled(faction);
  }

  function hasCpuControllers(map = matchMap) {
    return Boolean(map && Array.from({length:map.players},(_,i)=>String(i+1)).some(f=>factionController(f,map)?.type==='cpu'));
  }

  function isCpuFaction(faction) {
    return factionController(faction)?.type === 'cpu';
  }

  function isCpuTurn() {
    return Boolean(isCpuFaction(activeFaction) &&
      (!onlineMatch || (onlineMatch.session.role === 'host' && onlineMatch.session.mode === 'lobby' && !onlineMatch.disconnected)) &&
      !isTestingMatch() && !board.hidden && !deploying && !winner && season);
  }

  function cpuGarrisonLocked(unit) {
    if(!isCombatant(unit)||cpuEndgameEnabled(unit?.dataset.faction))return false;
    return Boolean(isCpuFaction(unit?.dataset.faction) && !isTestingMatch() && unit.closest('td')?.matches(townSiteSelector));
  }

  function cpuIsHoplite(unit) { return unitCards.get(unit)?.type==='hoplite'; }

  function cpuIsCavalry(unit) { return unitCards.get(unit)?.type==='cavalry'; }

  function cpuNormalAttackPermitted(unit) { return cpuEasyDoctrine(unit?.dataset.faction)||cpuStrategicDoctrine(unit?.dataset.faction)||cpuExperimentalDoctrine(unit?.dataset.faction)||cpuAggressiveDoctrine(unit?.dataset.faction)||cpuEndgameEnabled(unit?.dataset.faction)||!cpuIsHoplite(unit)||cpuHopliteInFormation(unit); }

  // GPR-03A/B settlement occupation; GPR-04 combat evaluation; GPR-05
  // support; GPR-06 attack; GPR-07 garrisons; GPR-08 advance; GPR-09 end.
  // In a committed Forced March only movement priorities
  // remain legal; do not initiate another operation or recover Supply.
  function cpuFindUnit(id) {
    return id==null?null:[...table.querySelectorAll('td > .unit')].find(u=>u.dataset.number===id)??null;
  }
