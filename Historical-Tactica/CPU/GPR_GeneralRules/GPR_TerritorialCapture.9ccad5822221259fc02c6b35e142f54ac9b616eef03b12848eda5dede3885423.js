// ======================================================
// GPR.TerritorialCapture
// ======================================================
// Existing CPU functions; shared classic-script game state.
// Function bodies preserved during structural relocation.
// ======================================================

  // Territorial objectives are derived from the current board and assigned to
  // one unit at a time. Saved turn state holds only completed/blocked units,
  // never a speculative route or a persistent reservation for a stale tile.
  function cpuObjectiveDistance(row,site,kind) {
    const {unit,distances}=row,origin=unit.closest('td');
    const target=kind==='garrison'?battlefieldUnitAt(site):site.querySelector('.outpost-marker')??site;
    if(!target)return Infinity;
    let best=Infinity;
    for(const [cell,cost] of distances){
      if(cell!==origin&&!emptyCell(cell,unit.dataset.faction))continue;
      if(kind==='supply'&&(cell.matches(townSiteSelector)||!cpuCavalryMayMove(unit,site)))continue;
      if(attackTargets(unit,'attack',cell).includes(target))best=Math.min(best,cost+1);
    }
    return best;
  }

  function cpuTerritorialObjectives(ranked,filter='all',outpostOnly=false,exactOnly=false,policy=null) {
    const held=turnStats.cpuTerritorialHeld??=new Set();
    const sites=[...table.querySelectorAll(townSiteSelector)];
    const assignments=new Map(),reserved=new Set();
    const rows=ranked.filter(row=>!held.has(row.unit)&&!row.unit.closest('td').matches(townSiteSelector)&&!(isUnitAnchor(row.unit)&&turnStats.moved.has(row.unit)));
    // Compare AP-weighted legal approach distances including the final attack
    // step, so an adjacent enemy and adjacent token are equally distant.
    const candidates=[];
    for(const row of rows){
      const enemy=Number.isFinite(row.nearest)?row.nearest+1:Infinity;
      for(const site of sites){
        if(outpostOnly&&!site.querySelector('.outpost-marker')||policy?.strategic&&site.querySelector('.outpost-marker'))continue;
        const occupant=site.querySelector('.unit'),token=filter!=='occupy' && (cpuGpr.village||policy?.strategic) && structureRaidQuote(site)?.supply > 0;
        if(occupant?.dataset.faction===activeFaction)continue;
        const kind=occupant?'garrison':token?'supply':'occupy';
        if(kind==='supply'&&!cpuGpr.village&&!policy?.strategic||kind==='occupy'&&!cpuGpr.settlements)continue;
        if(filter==='supply'&&kind!=='supply'||filter==='other'&&kind==='supply'||filter==='occupy'&&kind!=='occupy'||filter==='garrison'&&kind!=='garrison')continue;
        if(kind==='garrison'&&cpuIsHoplite(row.unit)||kind!=='garrison'&&!cpuCavalryMayOccupy(row.unit,site))continue;
        // HSR-09: complete formations anchor adjacent; other units occupy.
        // Town raiding is the higher-priority exception.
        if(kind==='occupy'&&cpuIsHoplite(row.unit)&&cpuHopliteInFormation(row.unit))continue;
        const distance=cpuObjectiveDistance(row,site,kind);
        // Enemy garrisons are an enemy themselves: equality is required for
        // the nearest garrison to be eligible. Empty sites/tokens must be closer.
        if(!Number.isFinite(distance)||(kind==='garrison'?distance>enemy:kind==='supply'&&!policy?.strategic&&distance>=enemy))continue;
        if(kind==='occupy'&&(!canOccupyStructure(row.unit,site)||exactOnly&&distance>remainingAP))continue;
        candidates.push({row,site,kind,distance,priority:kind==='supply'?0:kind==='occupy'?1:2,anchorPriority:kind==='occupy'&&isUnitAnchor(row.unit)?0:1});
      }
    }
    // Within vacant settlement occupation, prefer a mobile Hoplite anchor.
    // All normal eligibility, distance, AP and movement restrictions still apply.
    candidates.sort((a,b)=>a.priority-b.priority||a.anchorPriority-b.anchorPriority||a.distance-b.distance||a.row.nearest-b.row.nearest);
    for(const candidate of candidates){
      if(assignments.has(candidate.row.unit)||reserved.has(candidate.site))continue;
      assignments.set(candidate.row.unit,candidate);reserved.add(candidate.site);
    }
    return [...assignments.values()];
  }

  function cpuTerritorialAction(ranked,filter='all',resource='AP',exactOnly=false,outpostOnly=false,policy=null) {
    const held=turnStats.cpuTerritorialHeld??=new Set();
    for(const objective of cpuTerritorialObjectives(ranked,filter,outpostOnly,exactOnly,policy)){
      const {row,site,kind}=objective,unit=row.unit,origin=unit.closest('td');
      if(outpostOnly&&!site.querySelector('.outpost-marker'))continue;
      const target=kind==='garrison'?battlefieldUnitAt(site):site.querySelector('.outpost-marker')??site;
      const routes=row.results;
      if(target){
        // Consider legal attack positions that leave at least the base AP.
        const attackRoutes=[];
        for(const route of (resource==='forcedMarch'?[]:routes)){
          const ap=remainingAP-route.cost;
          if(ap<combatActions.attack.ap||(kind==='supply'&&(route.cell.matches(townSiteSelector)||isUnitAnchor(unit)&&(route.path.length||!canAnchorMoveToTile(unit,site))))||!attackTargets(unit,'attack',route.cell).includes(target))continue;
          const estimate=kind!=='garrison'?{chance:1,supportAP:0}:cpuCombatEstimate(unit,target,route.cell,ap);
          if(kind!=='garrison'||cpuNormalAttackPermitted(unit)&&cpuAttackAllowed('attack',estimate.chance,estimate.supportAP,true)){
            attackRoutes.push({unit,target,path:route.path,action:'attack',territorial:true,site,kind,rank:[-estimate.chance,route.cost]});
          }
        }
        const attack=cpuPick(attackRoutes,cpuGpr.randomCombat);
        if(attack)return attack;
        // Do not approach farther once a legal adjacent attack position is
        // reached but the odds are too low. Leave this unit for the turn.
        if(attackTargets(unit,'attack',origin).includes(target))continue;
      }
      if(exactOnly)continue;
      // If the objective cannot be completed now, take the best legal route
      // towards it. Compute remaining guidance from the actual route graph:
      // a route to an attack tile/site supplies a prefix of its legal path.
      const parents=new Map();
      const distances=movementDistances(unit,resource,parents,resource==='forcedMarch'?'forcedMarch':summerMode,true);
      let goal=null,best=Infinity;
      if(target)for(const [cell,cost] of distances){
        if((cell===origin||emptyCell(cell,activeFaction))&&(kind!=='supply'||!cell.matches(townSiteSelector))&&attackTargets(unit,'attack',cell).includes(target)&&cost<best){goal=cell;best=cost;}
      }
      if(goal&&goal!==origin){
        const path=cpuPath(parents,origin,goal);
        const progress=routes.filter(route=>route.path.length&&path.includes(route.cell)&&
          // Preserve an attack AP where a legal attack position is reachable.
          (resource==='forcedMarch'||kind==='occupy'||route.cost<=Math.max(0,remainingAP-combatActions.attack.ap)||!routes.some(r=>r.path.length&&path.includes(r.cell)&&r.cost<=remainingAP-combatActions.attack.ap)));
        const move=cpuPick(progress.map(route=>({unit,path:route.path,territorial:true,site,kind,rank:[-path.indexOf(route.cell),route.cost]})));
        if(move)return move;
      }
      if(kind==='garrison'&&!exactOnly)held.add(unit);
    }
    return null;
  }

  function cpuTerritorialForcedMarch(all) {
    if(!cpuGpr.settlements||!cpuCanStartForcedMarch())return null;
    const exact=cpuTerritorialAction(all,'occupy','forcedMarch',true,true);
    return exact?{...exact,resource:'forcedMarch',territorialForcedMarch:true}:null;
  }
