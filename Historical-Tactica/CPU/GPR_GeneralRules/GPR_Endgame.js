// ======================================================
// GPR.Endgame
// ======================================================
// Existing CPU functions; shared classic-script game state.
// Function bodies preserved during structural relocation.
// ======================================================

  // A CPU garrison is a permanent position for this prototype. Human units
  // continue to use the unchanged movement and combat rules.
  function cpuEndgameEnabled(faction) {
    return !cpuStrategicDoctrine(faction)&&cpuFrontlineMemory.get(faction)?.endgameActive === true;
  }

  function cpuUpdateEndgame() {
    const faction=activeFaction;
    const units=[...table.querySelectorAll('td > .unit')];
    const friendly=units.filter(u=>isCombatant(u)&&u.dataset.faction===faction);
    const enemy=units.filter(u=>isCombatant(u)&&u.dataset.faction!==faction);
    const memory=cpuFrontlineMemory.get(faction)??{anchorId:null,targetId:null};
    const previous=memory.endgameActive===true;
    let enabled=previous;
    if(winner||!friendly.length||(cpuExperimentalDoctrine(faction)&&lastStandDefeated(faction)))enabled=false;
    else if(cpuExperimentalDoctrine(faction)&&(lastStandActive(faction)||cpuFormationOpponentThreat(faction)))enabled=true;
    else if(enemy.length<friendly.length)enabled=false;
    else if(!previous&&friendly.every(u=>u.closest('td')?.matches(townSiteSelector))){
      const scoring=settlementScoring();
      const income=id=>victoryIncome(id,controls.get(id).victoryPoints,scoring).total;
      enabled=[...controls.keys()].some(id=>id!==faction&&income(id)>income(faction));
    }
    if(enabled!==previous){
      memory.endgameActive=enabled;
      cpuFrontlineMemory.set(faction,memory);
      appendTurnEvent('CPU · Endgame override '+(enabled?'activated.':'ended.'));
      persistBattle();
    }
    return enabled;
  }

  // Decision scheduler: logistics first, then USR, then remaining GPR. Committed
  // actions are completed by cpuTick; no speculative plan changes the board.
  function cpuEndgameAction() {
    const ranked=cpuRankedUnits('AP').filter(row=>!turnStats.cpuTerritorialHeld?.has(row.unit)&&!turnStats.cpuFrontlineBlocked?.has(row.unit));
    if(!turnStats.cpuAdvanceOnly){
      const combat=cpuBestCombat(ranked,true).best;
      if(combat)return combat;
    }
    const raids=[],moves=[];
    for(const row of ranked){
      const unit=row.unit,origin=unit.closest('td');
      const guidance=cpuApproachDistances(unit,true);
      const before=guidance.get(origin)??Infinity;
      for(const route of row.results){
        if(remainingAP-route.cost>=combatActions.attack.ap&&!turnStats.cpuAdvanceOnly){
          for(const target of attackTargets(unit,'attack',route.cell).filter(t=>t.classList.contains('base-marker'))){
            raids.push({unit,target,path:route.path,action:'attack',kind:'endgame-raid',rank:[route.cost]});
          }
        }
        const after=guidance.get(route.cell)??Infinity;
        if(route.path.length&&after<before)moves.push({unit,path:route.path,resource:'AP',rank:[after,route.cost]});
      }
    }
    return cpuPick(raids)??cpuPick(moves)??null;
  }
