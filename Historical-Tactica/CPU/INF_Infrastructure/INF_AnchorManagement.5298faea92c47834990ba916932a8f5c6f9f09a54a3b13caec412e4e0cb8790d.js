// ======================================================
// INF.AnchorManagement
// ======================================================
// Existing CPU functions; shared classic-script game state.
// Function bodies preserved during structural relocation.
// ======================================================

  function canUnitJoinFormation(unit, formationType, faction=activeFaction) {
    return Boolean(isCombatant(unit)&&table.contains(unit)&&unit.dataset.faction===faction&&anchorFormationRules[formationType]?.unitMatches(unit)&&!cpuGarrisonLocked(unit));
  }

  function selectPersistentAnchor(previousAnchor, candidates, isEligible) {
    return isEligible(previousAnchor)?previousAnchor:candidates.find(isEligible)??null;
  }

  function getUnitAnchorFormationType(unit) {
    if(!unit||!table.contains(unit))return null;
    if(isUnitFrontlineAnchor(unit))return 'frontline';
    // Legacy saved turn groups are migrated to persistent formations on load.
    if(cpuPersistentFormations.some(group=>group.anchor===unit))return 'phalanx';
    return null;
  }

  // Anchor identity persists even while its movement restrictions are suspended.
  function isUnitAnchor(unit) {
    return !cpuEasyDoctrine(unit?.dataset.faction)&&!cpuStrategicDoctrine(unit?.dataset.faction)&&!cpuAggressiveDoctrine(unit?.dataset.faction)&&!cpuEndgameEnabled(unit?.dataset.faction)&&getUnitAnchorFormationType(unit)!==null;
  }

  function canAnchorMoveToTile(unit,cell,operation=summerMode) {
    if(operation==='charge'||operation==='charge-reposition'||!isUnitAnchor(unit))return true;
    const origin=unit?.closest('td');
    if(!origin||!cell||cpuTileDistance(origin,cell)!==1)return false;
    const formationType=getUnitAnchorFormationType(unit);
    const rules=anchorFormationRules[formationType];
    if(!rules?.usesTravelAllowance)return !turnStats?.moved.has(unit); // preserve Hoplite movement semantics
    const spent=getUnitTilesTravelled(unit);
    if(spent>=getAnchorMovementAllowance(unit))return false;
    // Higher-priority tactical actions may use the standard first step.
    // A response's extra steps must advance towards its specific garrison.
    if(spent>=1&&turnStats.cpuGarrisonResponseId){
      const target=cpuResponseTarget();
      return Boolean(target&&cpuResponseAnchorStep(unit,target)===cell);
    }
    return true;
  }

  function isUnitFrontlineAnchor(unit) {
    return Boolean(unit&&cpuFrontlineMemory.get(unit.dataset.faction)?.anchorId===unit.dataset.number&&!cpuIsHoplite(unit));
  }

  function getUnitTilesTravelled(unit) {
    return Math.max(turnStats.cpuOrdinaryTiles?.get(unit)??0,turnStats.cpuFrontlineTiles?.get(unit)??0,turnStats.moved?.has(unit)?1:0);
  }

  function recordUnitOrdinaryMovement(unit,origin,cell,tiles=cpuTileDistance(origin,cell)) {
    const counts=turnStats.cpuOrdinaryTiles??=new Map();
    counts.set(unit,Math.max(counts.get(unit)??0,turnStats.cpuFrontlineTiles?.get(unit)??0,turnStats.moved?.has(unit)?1:0)+tiles);
  }

  function getAnchorMovementAllowance(unit) {
    if(!unit)return 1;
    const rules=anchorFormationRules.frontline;
    if(turnStats.cpuGarrisonResponseId&&cpuResponseTarget()){
      const remaining=Math.max(0,rules.garrisonResponseAllowance-(turnStats.cpuResponseTiles??0));
      return Math.min(rules.garrisonResponseAllowance,getUnitTilesTravelled(unit)+remaining);
    }
    return unit===turnStats.cpuReplacementAnchor?turnStats.cpuReplacementAnchorAllowance??rules.baseMovementAllowance:rules.baseMovementAllowance;
  }

  function getReplacementAnchorAllowance(oldAnchor,newAnchor) {
    const min=cpuGpr.replacementAnchorMin??2,max=Math.max(min,cpuGpr.replacementAnchorMax??3);
    const gap=cpuFrontlineGap(oldAnchor.closest('td'),newAnchor.closest('td'));
    return Math.min(max,Math.max(min,gap+1));
  }

  // Route assessments expire with the board and are never part of a save.
  const cpuFormationAssessments=new WeakMap();

  function cpuAssessFormation(memory,units,target){
    const position=units.map(u=>u.dataset.number+'@'+cpuCellKey(u.closest('td')));
    const obstacles=[...table.querySelectorAll('td.river,td:has(> .village-supply),'+townSiteSelector)].map(cpuCellKey);
    const radius=cpuResponseSupportRadius(memory);
    const key=[memory.targetId,cpuGpr.advanceUnits,radius,...position,...obstacles].join('|');
    const previous=cpuFormationAssessments.get(memory);
    if(previous?.key===key)return previous.group;
    const ids=memory.memberIds??[memory.anchorId];
    const group=Array.from({length:cpuGpr.advanceUnits},(_,i)=>cpuFindUnit(ids[i]));
    const eligible=units.filter(u=>canUnitJoinFormation(u,'frontline'));
    const site=target.closest('td');
    const distance=new Map(),routes=new Map();
    const anchorCost=u=>{
      if(!distance.has(u)){
        const route=cpuFormationRoute(u,site,1,true);
        routes.set(u,route);
        distance.set(u,Number.isFinite(route.cost)?route.cost:cpuFormationRoute(u,site,1,true,true).cost);
      }
      return distance.get(u);
    };
    if(!eligible.includes(group[0])||!Number.isFinite(anchorCost(group[0]))){
      group[0]=cpuReplacementCandidate(eligible,anchorCost);
    }
    // Reserve all still-suitable wings before filling either vacancy. A
    // promotion must leave the other wing in its original slot.
    const centre=group[0]?.closest('td');
    const costs=new Map();
    const supportCost=u=>{
      if(!costs.has(u))costs.set(u,cpuFormationDistance(u,centre,radius,false));
      return costs.get(u);
    };
    for(let i=1;i<group.length;i++){
      const unit=group[i];
      if(!eligible.includes(unit)||group.indexOf(unit)!==i||centre&&!Number.isFinite(supportCost(unit)))group[i]=null;
    }
    if(centre)for(let i=1;i<group.length;i++){
      if(!group[i])group[i]=cpuReplacementCandidate(eligible.filter(u=>!group.includes(u)),supportCost);
    }
    cpuFormationAssessments.set(memory,{key,group,centre,step:routes.get(group[0])?.path[0]});
    return group;
  }

  function cpuReplacementCandidate(units,distance){
    const candidates=units.map(unit=>({unit,rank:[distance(unit)]})).filter(row=>Number.isFinite(row.rank[0]));
    return cpuPick(candidates)?.unit??null;
  }
