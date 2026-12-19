// ======================================================
// GPR.GarrisonAssault
// ======================================================
// Existing CPU functions; shared classic-script game state.
// Function bodies preserved during structural relocation.
// ======================================================

  // Priority 5: movement only; reuse the existing garrison state and routes.
  function cpuAssaultCounts(site) {
    const unit=site&&battlefieldUnitAt(site),status=unit&&garrisonStatus(unit,site);
    return status?{E:status.hostile,F:status.friendly}:null;
  }

  function cpuAssaultEligible(row) {
    return row&&!cpuGarrisonLocked(row.unit)&&!(turnStats.cpuTerritorialHeld??new Set()).has(row.unit)&&!(turnStats.cpuFrontlineBlocked??new Set()).has(row.unit);
  }

  function cpuAssaultSlots(site) {
    return orthogonalNeighbors(site).filter(c=>c&&!c.classList.contains('river')&&!c.matches(townSiteSelector)&&!c.querySelector('.village-supply')&&canEnterBase(c,activeFaction));
  }

  function cpuAssaultDistance(row,site) {
    const origin=row.unit.closest('td');
    return Math.min(Infinity,...cpuAssaultSlots(site).filter(c=>c===origin||emptyCell(c,activeFaction)).map(c=>row.distances.get(c)??Infinity));
  }

  function cpuAssaultAnchors() {
    return new Set([turnStats.cpuFrontlineUnits?.[0],...(turnStats.cpuHopliteGroups??[]).map(g=>g.anchor)].filter(Boolean));
  }

  function cpuAssaultWings() {
    return new Set([...(turnStats.cpuFrontlineUnits??[]).slice(1),...(turnStats.cpuHopliteGroups??[]).flatMap(g=>g.members.slice(1))].filter(Boolean));
  }

  function cpuAssaultTarget(all,preferred=null) {
    const scores=settlementScoring();
    const income=f=>scores.get(f).scoringSettlements*modifiers.townVP;
    if(![...controls.keys()].some(f=>f!==activeFaction&&income(f)>income(activeFaction))){
      cpuAssaultTargets.delete(activeFaction);return null;
    }
    const rows=all.filter(cpuAssaultEligible),anchors=cpuAssaultAnchors();
    const anchorRows=rows.filter(r=>anchors.has(r.unit));
    const feasible=site=>{
      const u=battlefieldUnitAt(site),c=cpuAssaultCounts(site);
      if(!u||u.dataset.faction===activeFaction||!c)return false;
      const free=cpuAssaultSlots(site).filter(p=>emptyCell(p,activeFaction));
      const reachable=rows.filter(r=>cpuTileDistance(r.unit.closest('td'),site)!==1&&Number.isFinite(cpuAssaultDistance(r,site)));
      return c.E>c.F||c.E+Math.min(free.length,reachable.length)>c.F;
    };
    if(preferred&&feasible(preferred)){
      cpuAssaultTargets.set(activeFaction,preferred);
      return preferred;
    }
    const previous=cpuAssaultTargets.get(activeFaction);
    if(previous&&feasible(previous))return previous;
    const candidates=[...table.querySelectorAll(townSiteSelector)].filter(feasible).map(site=>({site,d:Math.min(Infinity,...(anchorRows.length?anchorRows:rows).map(r=>cpuAssaultDistance(r,site))),tie:Math.random()})).sort((a,b)=>a.d-b.d||a.tie-b.tie);
    const site=candidates[0]?.site;
    if(!site||!Number.isFinite(candidates[0].d)){cpuAssaultTargets.delete(activeFaction);return null;}
    cpuAssaultTargets.set(activeFaction,site);
    appendTurnEvent('CPU · Garrison Assault target: '+site.getAttribute('aria-label').split(',')[0]+'.');
    return site;
  }

  function cpuAssaultReserved(site) {
    const c=cpuAssaultCounts(site);
    if(!c||c.E<c.F)return new Set();
    const own=orthogonalNeighbors(site).map(battlefieldUnitAt).filter(u=>isCombatant(u)&&u.dataset.faction===activeFaction);
    const anchors=cpuAssaultAnchors();
    own.sort((a,b)=>Number(anchors.has(b))-Number(anchors.has(a)));
    return new Set(own.slice(0,Math.max(0,Math.min(own.length,c.F+1-(c.E-own.length)))));
  }

  function cpuAssaultRows(all,site,ties=new Map(turnStats.cpuAssaultTies)) {
    const anchors=cpuAssaultAnchors(),wings=cpuAssaultWings(),reserved=cpuAssaultReserved(site);
    const rows=all.filter(cpuAssaultEligible).filter(r=>!reserved.has(r.unit)&&cpuTileDistance(r.unit.closest('td'),site)!==1)
      .map(r=>{if(!ties.has(r.unit))ties.set(r.unit,Math.random());return {r,d:cpuAssaultDistance(r,site),tie:ties.get(r.unit)};})
      .filter(x=>Number.isFinite(x.d)).sort((a,b)=>a.d-b.d||a.tie-b.tie);
    const first=rows[0]?.r.unit;
    const rank=u=>u===first?0:anchors.has(u)?1:wings.has(u)?3:2;
    return rows.sort((a,b)=>rank(a.r.unit)-rank(b.r.unit));
  }

  // Prove a complete legal deployment before relaxing wing cohesion. Every
  // speculative move is undone synchronously; no combat, log or save runs.
  function cpuAssaultPlan(all,site,resource,rows=cpuAssaultRows(all,site)) {
    const oldAP=remainingAP,oldForcedMarch=forcedMarchPoints,oldMode=summerMode,oldNormal=preferNormalMovement;
    const oldPools=turnStats.movementBonusPools,oldMoved=turnStats.moved,oldTravel=turnStats.cpuOrdinaryTiles;
    const group=turnStats.cpuFrontlineUnits??[],limits=cpuFrontlineLimits();
    const spent=group.map(unit=>unit?getUnitTilesTravelled(unit):0);
    const initial=cpuAssaultCounts(site),budget=movementBudget(resource);
    if(!initial||initial.E>initial.F||budget<=0)return null;
    const assault={edges:new Map(),occupants:new Map()};
    for(const cell of table.querySelectorAll('td')){
      const unit=cell.querySelector('.unit');
      if(unit)assault.occupants.set(cell,unit);
    }
    const path=[],used=new Map(),seen=new Set();let best=null,nodes=0;
    function search(left) {
      if(++nodes>1800)return;
      const c=cpuAssaultCounts(site);
      if(c.E>=c.F&&path.length&&(!best||c.E>best.E))best={E:c.E,F:c.F,steps:path.slice()};
      if(c.E>c.F||left<0)return;
      const key=[left,...rows.map(({r:{unit}})=>{const p=unit.closest('td');return [p.cellIndex,p.parentElement.sectionRowIndex,used.get(unit)??0,turnStats.movementBonusPools.get(unit)??'-',turnStats.moved.has(unit)].join(':');})].join('|');
      if(seen.has(key))return;seen.add(key);
      for(const {r:{unit}} of rows){
        const origin=unit.closest('td'),idx=group.indexOf(unit);
        if(cpuTileDistance(origin,site)===1)continue;
        const allowance=idx<0?Infinity:limits[idx]-spent[idx]-(used.get(unit)??0);
        if(allowance<=0)continue;
        if(resource==='forcedMarch')forcedMarchPoints=left;else remainingAP=left;
        if(left===0&&(resource==='forcedMarch'||!turnStats.movementBonusPools.get(unit)))continue;
        const routes=cpuRoutes(unit,resource==='forcedMarch'?'forcedMarch':oldMode,resource,false,assault);
        const options=routes.results.filter(r=>r.path.length===1&&!r.cell.matches(townSiteSelector)&&1+r.path[0].through.length<=allowance&&cpuTileDistance(r.cell,site)<cpuTileDistance(origin,site));
        for(const route of options){
          const step=route.path[0],pool=turnStats.movementBonusPools.get(unit),wasMoved=turnStats.moved.has(unit),sibling=unit.nextSibling;
          if(resource==='forcedMarch')forcedMarchPoints=left;else remainingAP=left;
          preferNormalMovement=step.normal;
          const plan=movementPlan(unit,resource,assault),distance=plan.destinations.get(step.cell);
          if(distance===undefined||distance>plan.budget)continue;
          const payment=resource==='forcedMarch'?{ap:distance,yellow:0}:apMovementCost(distance,plan.yellowPoints,plan.paidPool);
          if(payment.ap>left)continue;
          if(payment.yellow)turnStats.movementBonusPools.set(unit,plan.yellowPoints-payment.yellow);
          const tiles=1+step.through.length,previous=used.get(unit)??0;
          const travel=turnStats.cpuOrdinaryTiles.get(unit);
          if(idx===0)recordUnitOrdinaryMovement(unit,origin,step.cell);
          used.set(unit,previous+tiles);turnStats.moved.add(unit);
          assault.occupants.delete(origin);assault.occupants.set(step.cell,unit);
          step.cell.append(unit);path.push({unit,path:[{...step,through:[...step.through]}],resource,assault:true,tiles,frontline:idx>=0});
          try{search(left-payment.ap);}finally{
            assault.occupants.delete(step.cell);assault.occupants.set(origin,unit);
            path.pop();origin.insertBefore(unit,sibling);used.set(unit,previous);
            if(travel===undefined)turnStats.cpuOrdinaryTiles.delete(unit);else turnStats.cpuOrdinaryTiles.set(unit,travel);
            if(!wasMoved)turnStats.moved.delete(unit);
            if(pool===undefined)turnStats.movementBonusPools.delete(unit);else turnStats.movementBonusPools.set(unit,pool);
          }
          if(best?.E>best?.F||nodes>1800)return;
        }
      }
    }
    try{
      turnStats.movementBonusPools=new Map(oldPools);turnStats.moved=new Set(oldMoved);turnStats.cpuOrdinaryTiles=new Map(oldTravel??[]);
      if(resource==='forcedMarch'){summerMode='forcedMarch';forcedMarchPoints=budget;}
      search(budget);return best;
    }finally{
      remainingAP=oldAP;forcedMarchPoints=oldForcedMarch;summerMode=oldMode;preferNormalMovement=oldNormal;
      turnStats.movementBonusPools=oldPools;turnStats.moved=oldMoved;
      if(oldTravel)turnStats.cpuOrdinaryTiles=oldTravel;else delete turnStats.cpuOrdinaryTiles;
    }
  }

  function cpuAssaultAction(all,site) {
    const c=cpuAssaultCounts(site);if(!c||c.E>c.F)return null;
    const ranked=cpuAssaultRows(all,site,turnStats.cpuAssaultTies??=new Map());
    const ordinary=cpuAssaultPlan(all,site,'AP',ranked);
    if(ordinary?.E>c.F)return ordinary.steps[0];
    const forcedMarch=(cpuCanStartForcedMarch()||cpuCanStartForcedMarch(true)&&all.some(r=>cpuIsHoplite(r.unit)))?cpuAssaultPlan(all,site,'forcedMarch',ranked):null;
    if(forcedMarch&&(!ordinary||forcedMarch.E>ordinary.E)){
      turnStats.cpuAssaultForcedMarchPlan=forcedMarch.steps;
      return {...forcedMarch.steps[0],path:forcedMarch.steps[0].path.map(p=>({...p,through:[...p.through]})),assaultForcedMarch:true};
    }
    if(ordinary)return ordinary.steps[0];
    // Independent unit, then anchor. Wings cannot break formation on an
    // unproven approach; Hoplite anchors use their normal group translation.
    const wings=cpuAssaultWings(),anchors=cpuAssaultAnchors();
    const rows=ranked.filter(x=>!wings.has(x.r.unit));
    const closest=rows[0]?.r.unit;
    for(const {r} of rows.filter(x=>x.r.unit===closest||anchors.has(x.r.unit))){
      const unit=r.unit,origin=unit.closest('td'),idx=(turnStats.cpuFrontlineUnits??[]).indexOf(unit);
      if(cpuIsHoplite(unit)&&anchors.has(unit))continue;
      const allowance=idx<0?Infinity:cpuFrontlineLimits()[idx]-getUnitTilesTravelled(unit);
      const parents=new Map(),distances=movementDistances(unit,'AP',parents,summerMode,true,p=>!p.matches(townSiteSelector)&&cpuCavalryMayMove(unit,p)&&cpuCavalryMayOccupy(unit,p));
      const goals=cpuAssaultSlots(site).filter(p=>emptyCell(p,activeFaction)&&distances.has(p)).sort((a,b)=>distances.get(a)-distances.get(b));
      for(const goal of goals){
        const path=cpuPath(parents,origin,goal);
        const route=r.results.find(x=>x.path.length===1&&x.cell===path.find(p=>emptyCell(p,activeFaction))&&1+x.path[0].through.length<=allowance);
        if(route)return {unit,path:route.path,resource:'AP',assault:true,frontline:idx>=0,tiles:1+route.path[0].through.length};
      }
    }
    return null;
  }
