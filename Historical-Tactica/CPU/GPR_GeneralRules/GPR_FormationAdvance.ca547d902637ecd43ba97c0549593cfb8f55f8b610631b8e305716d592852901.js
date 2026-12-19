// ======================================================
// GPR.FormationAdvance
// ======================================================
// Existing CPU functions; shared classic-script game state.
// Function bodies preserved during structural relocation.
// ======================================================

  function cpuFrontlineGap(anchor,cell) {
    return Math.max(0,cpuTileDistance(anchor,cell)-1);
  }

  function cpuFrontlineAnchorOptions(row,resource,allowance) {
    const unit=row.unit,origin=unit.closest('td');
    const memory=cpuFrontlineMemory.get(unit.dataset.faction);
    const target=cpuFindUnit(memory?.targetId);
    if(!allowance||!target)return [];
    const before=cpuFrontlineTargetDistance(unit,target);
    if(!Number.isFinite(before)||before<=0)return [];
    const options=[];
    for(const route of row.results){
      if(route.path.length!==1||route.path[0].through.length||route.cell.matches(townSiteSelector)||cpuTileDistance(origin,route.cell)!==1)continue;
      const after=cpuFrontlineDistanceAfter(unit,route.cell,target);
      if(!(after<before))continue;
      options.push({unit,path:route.path,resource,frontline:true,tiles:1,rank:[after,route.cost]});
    }
    // Each option has strictly positive progress; prefer greatest remaining
    // route reduction, then real resource cost, with a stable tile tie-break.
    return options.sort((a,b)=>a.rank[0]-b.rank[0]||a.rank[1]-b.rank[1]||a.path[0].cell.parentElement.sectionRowIndex-b.path[0].cell.parentElement.sectionRowIndex||a.path[0].cell.cellIndex-b.path[0].cell.cellIndex);
  }

  function cpuFrontlineSupportOptions(row,resource,allowance,anchor) {
    const unit=row.unit,origin=unit.closest('td'),anchorCell=anchor.closest('td');
    const gap=cpuFrontlineGap(anchorCell,origin),enemies=cpuFrontlineEnemies();
    if(!allowance||!gap)return [];
    const distance=cell=>Math.min(Infinity,...enemies.map(enemy=>cpuTileDistance(cell,enemy.closest('td'))));
    const options=[];
    // Evaluate exact legal route to an anchor-adjacent tile, rather than
    // assuming Manhattan gap equals cost. Allow a legal detour where needed.
    const parents=new Map();
    const allowStep=cell=>!cell.matches(townSiteSelector)&&cpuCavalryMayMove(unit,cell)&&cpuCavalryMayOccupy(unit,cell);
    const distances=movementDistances(unit,resource,parents,resource==='forcedMarch'?'forcedMarch':summerMode,true,allowStep);
    for(const goal of orthogonalNeighbors(anchorCell)){
      if(!emptyCell(goal,activeFaction)||!distances.has(goal)||goal.matches(townSiteSelector))continue;
      const route=cpuPath(parents,origin,goal);
      if(!route.length)continue;
      const first=row.results.find(r=>r.path.length===1&&r.cell===route.find(cell=>emptyCell(cell,activeFaction)));
      if(!first||first.cell.matches(townSiteSelector))continue;
      const step=first.path[0],tiles=1+step.through.length;
      if(tiles>allowance)continue;
      const nextGap=cpuFrontlineGap(anchorCell,first.cell),remaining=route.length-tiles;
      if(distance(first.cell)>distance(origin)&&remaining+tiles>allowance)continue;
      // A partial step must reduce gap; a detour is allowed only if the
      // complete legal path fits the remaining individual allowance.
      if(nextGap>=gap&&remaining+tiles>allowance)continue;
      options.push({unit,path:[step],resource,frontline:true,tiles,rank:[route.length>allowance?1:0,nextGap,distance(first.cell),distances.get(goal),first.cost]});
    }
    // If the anchor is not yet reachable, still make legal progress toward it.
    if(!options.length)for(const route of row.results){
      if(route.path.length!==1||route.cell.matches(townSiteSelector))continue;
      const step=route.path[0],tiles=1+step.through.length;
      const nextGap=cpuFrontlineGap(anchorCell,route.cell);
      if(tiles>allowance||nextGap>=gap||distance(route.cell)>distance(origin))continue;
      options.push({unit,path:[step],resource,frontline:true,tiles,rank:[1,nextGap,distance(route.cell),route.cost,route.cost]});
    }
    return options.sort((a,b)=>{for(let i=0;i<a.rank.length;i++){if(a.rank[i]!==b.rank[i])return a.rank[i]-b.rank[i];}return 0;});
  }

  function cpuFrontlineStep(row,resource,allowance,anchor=null) {
    if(resource==='forcedMarch'&&(isFlanked(row.unit)||isEncircled(row.unit)))return null;
    const options=anchor?cpuFrontlineSupportOptions(row,resource,allowance,anchor):cpuFrontlineAnchorOptions(row,resource,allowance);
    return options[0]??null;
  }

  function cpuFrontlineLimits() {
    const anchor=turnStats.cpuFrontlineUnits?.[0];
    return [getAnchorMovementAllowance(anchor),cpuGpr.advanceSecond,cpuGpr.advanceThird];
  }

  function cpuFrontlineAction(all,resource='AP') {
    const blocked=turnStats.cpuFrontlineBlocked??=new Set();
    const limits=cpuFrontlineLimits(),anchor=turnStats.cpuFrontlineUnits[0];
    if(!anchor||!table.contains(anchor))return null;
    for(const [index,unit] of turnStats.cpuFrontlineUnits.entries()){
      if(blocked.has(unit))continue;
      const row=all.find(entry=>entry.unit===unit);
      const left=(limits[index]??0)-getUnitTilesTravelled(unit);
      if(!row||left<=0||cpuGarrisonLocked(unit)||(turnStats.cpuTerritorialHeld??new Set()).has(unit))continue;
      const next=cpuFrontlineStep(row,resource,left,index===0?null:anchor);
      if(next)return next;
    }
    return null;
  }

  // Explore complete legal formation sequences before committing resources.
  // The small 1/2/3 tile bounds keep the search finite. Temporary DOM moves
  // are synchronous and reverted; no logs, score, AP or save are emitted.
  function cpuPlanCohesion(resource) {
    const units=turnStats.cpuFrontlineUnits??[];
    if(units.length!==3||units.some(u=>!u||!table.contains(u)||cpuGarrisonLocked(u)))return null;
    const [anchor]=units,limits=cpuFrontlineLimits(),spent=units.map(getUnitTilesTravelled);
    const oldAP=remainingAP,oldForcedMarch=forcedMarchPoints,oldMode=summerMode,oldNormal=preferNormalMovement;
    const oldPools=turnStats.movementBonusPools,oldTravel=turnStats.cpuOrdinaryTiles;
    const oldCells=units.map(u=>u.closest('td')),oldSiblings=units.map(u=>u.nextSibling);
    const held=turnStats.cpuTerritorialHeld??new Set(),blocked=turnStats.cpuFrontlineBlocked??new Set();
    const initialBudget=resource==='forcedMarch'?movementBudget('forcedMarch'):remainingAP;
    if(initialBudget<=0)return null;
    const path=[],seen=new Set();
    let nodes=0;
    function search(index,budget,used){
      if(++nodes>3000)return null; // conservative: never commit on an unproven result
      if(index===3)return units.slice(1).every(u=>cpuFrontlineGap(anchor.closest('td'),u.closest('td'))===0)?path.slice():null;
      const unit=units[index],origin=unit.closest('td');
      const left=limits[index]-spent[index]-used;
      if(index>0&&cpuFrontlineGap(anchor.closest('td'),origin)===0)return search(index+1,budget,0);
      if(left<=0||held.has(unit)||blocked.has(unit)||resource==='forcedMarch'&&(isFlanked(unit)||isEncircled(unit)))return search(index+1,budget,0);
      if(resource==='forcedMarch')forcedMarchPoints=budget;else remainingAP=budget;
      const row={unit,...cpuRoutes(unit,resource==='forcedMarch'?'forcedMarch':oldMode,resource)};
      const options=index===0?cpuFrontlineAnchorOptions(row,resource,left):cpuFrontlineSupportOptions(row,resource,left,anchor);
      if(!options.length)return search(index+1,budget,0);
      const key=[index,budget,used,...units.map(u=>{const c=u.closest('td');return c.cellIndex+':'+c.parentElement.sectionRowIndex}),...units.map(u=>turnStats.movementBonusPools.get(u)??'-')].join('|');
      if(seen.has(key))return null;seen.add(key);
      for(const option of options){
        const step=option.path[0],pool=turnStats.movementBonusPools.get(unit),sibling=unit.nextSibling;
        if(resource==='forcedMarch')forcedMarchPoints=budget;else remainingAP=budget;
        preferNormalMovement=step.normal;
        const plan=movementPlan(unit,resource),distance=plan.destinations.get(step.cell);
        if(distance===undefined||distance>plan.budget)continue;
        const payment=resource==='forcedMarch'?{ap:distance,yellow:0}:apMovementCost(distance,plan.yellowPoints,plan.paidPool);
        if(payment.ap>budget)continue;
        if(payment.yellow)turnStats.movementBonusPools.set(unit,plan.yellowPoints-payment.yellow);
        const travel=turnStats.cpuOrdinaryTiles.get(unit);
        if(index===0)recordUnitOrdinaryMovement(unit,origin,step.cell);
        step.cell.append(unit);path.push(option);
        let result;
        try{result=search(index,budget-payment.ap,used+option.tiles);}
        finally{
          path.pop();origin.insertBefore(unit,sibling);
          if(travel===undefined)turnStats.cpuOrdinaryTiles.delete(unit);else turnStats.cpuOrdinaryTiles.set(unit,travel);
          if(pool===undefined)turnStats.movementBonusPools.delete(unit);else turnStats.movementBonusPools.set(unit,pool);
        }
        if(result)return result;
      }
      return null;
    }
    try{
      turnStats.movementBonusPools=new Map(oldPools);turnStats.cpuOrdinaryTiles=new Map(oldTravel??[]);
      if(resource==='forcedMarch'){summerMode='forcedMarch';forcedMarchPoints=initialBudget;}
      return search(0,initialBudget,0);
    }finally{
      units.forEach((u,i)=>{if(u.closest('td')!==oldCells[i])oldCells[i].insertBefore(u,oldSiblings[i]);});
      remainingAP=oldAP;forcedMarchPoints=oldForcedMarch;summerMode=oldMode;preferNormalMovement=oldNormal;turnStats.movementBonusPools=oldPools;
      if(oldTravel)turnStats.cpuOrdinaryTiles=oldTravel;else delete turnStats.cpuOrdinaryTiles;
    }
  }

  // Stop at the first ring on a route that also reaches the inner one.
  // The final ring is unlocked only by committed first consolidation.
  function cpuResponseAnchorStep(unit,target){
    const distance=cpuTileDistance(unit.closest('td'),target.closest('td'));
    const memory=cpuFrontlineMemory.get(activeFaction);
    if(distance<=(memory.responseStage<=RESPONSE_GATHER?2:1))return null;
    const assessment=cpuFormationAssessments.get(memory);
    if(assessment?.group[0]===unit&&assessment.centre===unit.closest('td'))return assessment.step??null;
    return cpuFormationRoute(unit,target.closest('td'),1,true).path[0]??null;
  }

  function cpuResponseSupportRadius(memory){
    return memory.responseStage<RESPONSE_FINAL_GATHER?2:1;
  }

  function cpuResponseStep(all,resource,target){
    const group=turnStats.cpuFrontlineUnits,[anchor]=group;
    const memory=cpuFrontlineMemory.get(activeFaction),stage=memory.responseStage;
    if(!anchor||stage===RESPONSE_ASSAULT)return null;
    const limits=cpuFrontlineLimits(),centre=anchor.closest('td');
    const distance=cpuTileDistance(centre,target.closest('td'));
    const approaching=distance>(stage<=RESPONSE_GATHER?2:1);
    const anchorStep=approaching?cpuResponseAnchorStep(anchor,target):null;
    const obstruction=approaching&&!anchorStep?
      cpuFormationRoute(anchor,target.closest('td'),1,true,true).path[0]:null;
    for(const [index,unit] of group.entries()){
      if(!unit||turnStats.cpuFrontlineBlocked?.has(unit)||turnStats.cpuTerritorialHeld?.has(unit))continue;
      const left=limits[index]-getUnitTilesTravelled(unit);
      if(left<=0)continue;
      const row=all.find(r=>r.unit===unit);
      if(!row)continue;
      let next;
      if(index===0){
        if(!approaching)continue;
        next=anchorStep;
      }else{
        // Wings may catch up while an exhausted anchor waits. Do not occupy
        // the anchor's last approach tile during the outer hold.
        const radius=cpuResponseSupportRadius(memory);
        if(unit.closest('td')===obstruction){
          const clear=row.results.find(r=>r.path.length===1&&!r.path[0].through.length&&
            !r.cell.matches(townSiteSelector)&&cpuTileDistance(r.cell,centre)<=2&&
            cpuTileDistance(r.cell,target.closest('td'))>1);
          next=clear?.cell;
        }else{
          const route=cpuFormationRoute(unit,centre,radius,false,false,anchorStep);
          next=route.path.find(cell=>emptyCell(cell,activeFaction));
        }
      }
      const route=next&&row.results.find(r=>r.cell===next&&r.path.length===1);
      if(!route)continue;
      const tiles=1+route.path[0].through.length;
      if(tiles<=left)return {unit,path:route.path,resource,frontline:true,tiles,frontlineForcedMarch:resource==='forcedMarch'};
    }
    return null;
  }

  // A vacant role cannot satisfy a consolidation gate. Keep U1 stationary
  // and consider existing territorial attacks within each wing's allowance.
  function cpuShortFormationAttack(all,frontline){
    const limits=cpuFrontlineLimits(),available=[];
    for(const row of all){
      const index=frontline.indexOf(row.unit);
      if(index<0)continue;
      if(index===0&&!cpuUnitTargets(row.unit).some(u=>u.closest('td').matches(townSiteSelector)))continue;
      const left=index===0?0:limits[index]-getUnitTilesTravelled(row.unit);
      const results=row.results.filter(route=>!route.path.length||
        route.path.reduce((tiles,step)=>tiles+1+step.through.length,0)<=left);
      available.push({...row,results});
    }
    return cpuTerritorialAction(available,'garrison','AP',true);
  }
