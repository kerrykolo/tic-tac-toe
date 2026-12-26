
// ======================================================
// USR.Hoplite — H1/H2
// Existing shared engine helpers retained.
// ======================================================

function cpuBaseAxis(anchor) {
  const origin=anchor.closest('td'),faction=anchor.dataset.faction;
  const enemies=[...table.querySelectorAll('.unit')].filter(u=>u.dataset.faction!==faction&&battlefieldUnitAt(u.closest('td'))===u)
    .sort((a,b)=>cpuTileDistance(origin,a.closest('td'))-cpuTileDistance(origin,b.closest('td')));
  const closest=enemies[0];
  const bases=[...table.querySelectorAll('.base-marker:not(.outpost-marker)')].filter(b=>b.dataset.faction!==faction);
  bases.sort((a,b)=>cpuTileDistance(origin,a.closest('td'))-cpuTileDistance(origin,b.closest('td'))||
    Number(b.dataset.faction===closest?.dataset.faction)-Number(a.dataset.faction===closest?.dataset.faction));
  const target=bases[0]?.closest('td')??closest?.closest('td');
  if(!target)return [1,0];
  const home=[...table.querySelectorAll('.base-marker:not(.outpost-marker)')].filter(b=>b.dataset.faction===faction)
    .sort((a,b)=>cpuTileDistance(origin,a.closest('td'))-cpuTileDistance(origin,b.closest('td')))[0]?.closest('td')??origin;
  const dx=Math.abs(target.cellIndex-home.cellIndex),dy=Math.abs(target.parentElement.sectionRowIndex-home.parentElement.sectionRowIndex);
  if(dx!==dy)return dx>dy?[1,0]:[0,1];
  const enemy=closest?.closest('td');
  if(enemy){
    const ex=Math.abs(enemy.cellIndex-origin.cellIndex),ey=Math.abs(enemy.parentElement.sectionRowIndex-origin.parentElement.sectionRowIndex);
    if(ex!==ey)return ex>ey?[1,0]:[0,1];
  }
  return [1,0];
}

function cpuMobileHoplite(unit) {
  return Boolean(unit && canUnitJoinFormation(unit,'phalanx'));
}

function cpuHopliteInFormation(unit) {
  if(!cpuMobileHoplite(unit))return false;
  const group=turnStats?.cpuHopliteGroups?.find(g=>g.members.includes(unit));
  if(!group||group.members.length!==3||!group.members.every(cpuMobileHoplite))return false;
  const origin=group.anchor.closest('td'),[dr,dc]=group.axis;
  return group.members[1].closest('td')===cpuOffset(origin,-dr,-dc)&&group.members[2].closest('td')===cpuOffset(origin,dr,dc);
}

// H2: Keep one persistent U1 for each faction; find the two nearest wings.

function updateHopliteFormations(ranked) {
  const units = ranked.map(row => row.unit).filter(u => cpuMobileHoplite(u));
  const previous = cpuPersistentFormations.find(g => g.anchor?.dataset.faction === activeFaction && table.contains(g.anchor));
  const others = cpuPersistentFormations.filter(g => g.anchor?.dataset.faction !== activeFaction);
  let U1 = previous?.anchor;

  // U1: closest to an enemy base; quadrant centre breaks ties.

  if (!U1) {
    const bases = [...table.querySelectorAll('.base-marker:not(.outpost-marker)')].filter(b =>
      b.dataset.faction !== activeFaction && !lastStandDefeated(b.dataset.faction));

    const quadrant = matchMap?.quadrants?.[Number(activeFaction) - 1];

    const distance = u => Math.min(Infinity, ...bases.map(b =>
      cpuTileDistance(u.closest('td'), b.closest('td'))));

    const centreDistance = u => {
      if (!quadrant) return 0;
      const c = u.closest('td');

      return Math.abs(c.cellIndex - quadrant[0] - 3.5)
        + Math.abs(c.parentElement.sectionRowIndex - quadrant[1] - 3.5);
    };

    U1 = [...units].sort((a,b) =>
      (distance(a) === distance(b) ? 0 : distance(a) < distance(b) ? -1 : 1)
      || centreDistance(a) - centreDistance(b)
      || Number(a.dataset.number) - Number(b.dataset.number))[0];
  }

  if (!U1 || !units.includes(U1)) {

    // Remember a surviving garrisoned U1, but do not move it.

    cpuPersistentFormations = previous ? [...others, previous] : others;
    turnStats.cpuHopliteGroups = [];
    turnStats.cpuAnchorUnits = new Set();

    return [];
  }

  const origin = U1.closest('td');
  const axis = cpuBaseAxis(U1);
  const [dr, dc] = axis;

  const left = cpuOffset(origin, -dr, -dc);
  const right = cpuOffset(origin, dr, dc);

  const closest = (pool, tile) => !tile ? null : [...pool].sort((a,b) =>
    cpuTileDistance(a.closest('td'), tile) - cpuTileDistance(b.closest('td'), tile)
    || Number(a.dataset.number) - Number(b.dataset.number))[0] ?? null;

  const U2 = closest(units.filter(u => u !== U1), left);
  const U3 = closest(units.filter(u => u !== U1 && u !== U2), right);

  const group = {
    id: String(U1.dataset.number),
    anchor: U1,
    members: [U1,U2,U3],
    axis,
    target: null
  };

  cpuPersistentFormations = [...others,group];
  turnStats.cpuHopliteGroups = [group];
  turnStats.cpuAnchorUnits = new Set([U1]);

  return [group];
}

// Existing engine helpers retained for compatibility with other modules.

function cpuFormationStep(row,cell) {
  if(!row||!cell||cell.matches(townSiteSelector)||!canAnchorMoveToTile(row.unit,cell))return null;
  const origin=row.unit.closest('td');
  if(cpuTileDistance(origin,cell)!==1)return null;
  return row.results.find(route=>route.cell===cell&&route.path.length===1&&!route.path[0].through.length)??null;
}

function cpuFormationAdvanceAnchor(row) {
  if(turnStats.moved.has(row.unit))return null;
  const origin=row.unit.closest('td'),from=row.guidance.get(origin)??Infinity;
  return cpuPick(row.results.filter(route=>route.path.length===1&&!route.path[0].through.length&&!route.cell.matches(townSiteSelector)&&
    cpuTileDistance(origin,route.cell)===1&&(row.guidance.get(route.cell)??Infinity)<from)
    .map(route=>({unit:row.unit,path:route.path,formation:true,rank:[row.guidance.get(route.cell),route.cost]})));
}

function cpuQueuedFormationStep() {
  const queue=turnStats.cpuFormationMoves;
  if(!queue?.length)return null;
  while(queue.length&&queue[0].unit.closest('td')===queue[0].to)queue.shift();
  if(!queue.length)return null;
  const step=queue[0];
  if(!cpuMobileHoplite(step.unit)||step.unit.closest('td')!==step.from){queue.length=0;return null;}
  if(step.resource==='forcedMarch'){
    const cost=cpuForcedMarchStep(step.unit,step.to);
    if(cost===null||cost>movementBudget('forcedMarch',step.unit)||(summerMode!=='forcedMarch'&&controls.get(activeFaction).supply<2)){queue.length=0;return null;}
    return {unit:step.unit,path:[{cell:step.to,through:[],normal:false,ap:cost}],resource:'forcedMarch',formation:true,formationQueued:true,rank:[0]};
  }
  const route=cpuFormationStep({unit:step.unit,results:cpuRoutes(step.unit).results},step.to);
  if(!route||route.cost>remainingAP){queue.length=0;return null;}
  return {unit:step.unit,path:route.path,formation:true,formationQueued:true,rank:[0]};
}

function cpuFormationLayout(group,centre) {
  if(!centre)return null;
  const [dr,dc]=group.axis;
  const cells=[centre,cpuOffset(centre,-dr,-dc),cpuOffset(centre,dr,dc)];
  return cells.every(cell=>cell&&cell.dataset.terrain&&!cell.classList.contains('river')&&
    !cell.matches(townSiteSelector)&&!cell.querySelector('.village-supply')&&canEnterBase(cell,activeFaction)&&
    (!battlefieldUnitAt(cell)||group.members.includes(battlefieldUnitAt(cell))))?cells:null;
}

function cpuFormationTranslation(group,from,to) {
  const a=cpuFormationLayout(group,from),b=cpuFormationLayout(group,to);
  if(!a||!b||cpuTileDistance(from,to)!==1)return null;
  const dr=to.parentElement.sectionRowIndex-from.parentElement.sectionRowIndex,dc=to.cellIndex-from.cellIndex;
  const steps=[];
  for(let i=0;i<3;i++){
    if(!movementNeighbors(a[i],activeFaction).includes(b[i]))return null;
    const terrain=modifiers[b[i].dataset.terrain+'Move']??0;
    const zoc=adjacentEnemyCount(a[i],activeFaction)*modifiers.zocCost;
    const cost=a[i].dataset.safeHaven&&b[i].dataset.homelandBase===a[i].dataset.safeHaven?1:modifiers.moveCost+Math.max(terrain,zoc);
    steps.push({unit:group.members[i],from:a[i],to:b[i],cost});
  }
  steps.sort((x,y)=>(y.from.parentElement.sectionRowIndex-x.from.parentElement.sectionRowIndex)*dr+(y.from.cellIndex-x.from.cellIndex)*dc);
  return {steps,cost:steps.reduce((sum,step)=>sum+step.cost,0)};
}

function cpuFormationGraph(group) {
  const origin=group.anchor.closest('td');
  const distances=new Map([[origin,0]]),first=new Map(),open=[origin];
  while(open.length){
    open.sort((a,b)=>distances.get(a)-distances.get(b));
    const from=open.shift();
    for(const to of orthogonalNeighbors(from)){
      const move=cpuFormationTranslation(group,from,to);
      if(!move)continue;
      const cost=distances.get(from)+move.cost;
      if(cost>=(distances.get(to)??Infinity))continue;
      distances.set(to,cost);first.set(to,from===origin?to:first.get(from));
      if(!open.includes(to))open.push(to);
    }
  }
  return {distances,first};
}

function cpuStructureEligible(site) {
  return Boolean(site&&table.contains(site)&&site.matches(townSiteSelector)&&
    site.querySelector('.unit')?.dataset.faction!==activeFaction);
}

function cpuFormationObjective(group,graph) {
  const assault=cpuAssaultTargets.get(activeFaction);
  const sites=assault&&cpuStructureEligible(assault)?[assault]:[...table.querySelectorAll(townSiteSelector)].filter(cpuStructureEligible);
  const reserved=new Set(cpuPersistentFormations.filter(other=>other.anchor?.dataset.faction===activeFaction&&other.id!==group.id&&cpuStructureEligible(other.target)).map(other=>other.target));
  const goals=[];
  for(const site of sites){
    for(const cell of orthogonalNeighbors(site)){
      const distance=graph.distances.get(cell);
      if(distance!==undefined)goals.push({site,cell,distance});
    }
  }
  goals.sort((a,b)=>a.distance-b.distance);
  const goal=goals.find(g=>g.site===group.target)??goals.find(g=>!reserved.has(g.site))??goals[0]??null;
  group.target=goal?.site??null;
  return goal;
}

function cpuFormationNext(group,anchor,resource,budget) {
  const origin=group.anchor.closest('td');
  const graph=cpuFormationGraph(group),goal=cpuFormationObjective(group,graph);
  if(goal?.cell===origin)return null;
  let next=goal?graph.first.get(goal.cell):null;
  if(!goal){
    const from=anchor.guidance.get(origin)??Infinity;
    const options=[...graph.distances].filter(([cell,cost])=>cost>0&&(anchor.guidance.get(cell)??Infinity)<from)
      .sort((a,b)=>(anchor.guidance.get(a[0])??Infinity)-(anchor.guidance.get(b[0])??Infinity)||a[1]-b[1]);
    if(options.length)next=graph.first.get(options[0][0]);
  }
  if(!next||turnStats.moved.has(group.anchor))return null;
  const move=cpuFormationTranslation(group,origin,next);
  if(!move||move.cost>budget)return null;
  if(resource==='forcedMarch'&&group.members.some(unit=>isFlanked(unit)||isEncircled(unit)))return null;
  const steps=move.steps.map(step=>({...step,resource}));
  const first=steps[0];
  if(resource==='forcedMarch'){
    const cost=cpuForcedMarchStep(first.unit,first.to);
    if(cost===null||cost>budget)return null;
  }else if(!cpuFormationStep({unit:first.unit,results:cpuRoutes(first.unit).results},first.to))return null;
  turnStats.cpuFormationMoves=steps;
  return cpuQueuedFormationStep();
}

// USR entry point: return one engine action, never execute movement here.

function cpuHopliteAction(ranked,resource='AP',combatRows=ranked) {

  const held=turnStats.cpuTerritorialHeld??=new Set();

  const eligible=row=>cpuMobileHoplite(row.unit)
    &&!held.has(row.unit)
    &&!turnStats.cpuFrontlineBlocked?.has(row.unit);

  const rows=ranked.filter(eligible);

  if(!rows.length)return null;

  const allowed=plan=>plan&&!cpuWatchdog.failedPlans.has(cpuPlanKey(plan))?plan:null;

  // H1: Attack Village Supply and occupy reachable vacant Towns or Outposts.

  if(summerMode==='uncommitted'){

    const ordinary=combatRows.filter(eligible);

    const supply=allowed(cpuTerritorialAction(ordinary,'supply','AP'));

    if(supply)return supply;

    const settlement=allowed(cpuTerritorialAction(ordinary,'occupy','AP',true));

    if(settlement)return settlement;
  }

  // H2: Identify U1, U2 and U3; use live engine paths.

  const group=updateHopliteFormations(ranked)[0];

  if(!group)return null;

  const [U1,U2,U3]=group.members;
  const [dr,dc]=group.axis;

  const origin=U1.closest('td');
  const left=cpuOffset(origin,-dr,-dc);
  const right=cpuOffset(origin,dr,dc);

  const rowFor=unit=>rows.find(r=>r.unit===unit);

  const planFor=(row,route)=>allowed({
    unit:row.unit,
    path:route.path.map(p=>({...p,through:[...p.through]})),
    resource,
    formation:true
  });

  const legalStep=(row,route)=>route.path.length===1
    &&route.path[0].through.length===0
    &&!route.cell.matches(townSiteSelector)
    &&cpuTileDistance(row.unit.closest('td'),route.cell)===1
    &&canAnchorMoveToTile(row.unit,route.cell,resource==='forcedMarch'?'forcedMarch':summerMode);

  function moveTowards(unit,target,limit){

    if(!unit||!target||getUnitTilesTravelled(unit)>=limit)return null;

    const row=rowFor(unit),from=unit.closest('td');

    if(!row||from===target)return null;

    const parents=new Map();

    const distances=movementDistances(
      unit,
      resource,
      parents,
      resource==='forcedMarch'?'forcedMarch':summerMode,
      true,
      cell=>!cell.matches(townSiteSelector),
      null,
      Infinity
    );

    if(!distances.has(target))return null;

    const next=cpuPath(parents,from,target)[0];

    const route=row.results.find(r=>r.cell===next&&legalStep(row,r));

    return route?planFor(row,route):null;
  }

  // U1: Prepare one legal tile towards the nearest enemy.

  const enemies=[...table.querySelectorAll('td > .unit')].filter(u=>
    u.dataset.faction!==activeFaction
    &&!lastStandDefeated(u.dataset.faction)
  );

  const enemy=enemies.sort((a,b)=>
    cpuTileDistance(origin,a.closest('td'))
    -cpuTileDistance(origin,b.closest('td'))
  )[0];

  let advance=null;

  const anchorRow=rowFor(U1);

  if(enemy&&anchorRow&&getUnitTilesTravelled(U1)<1){

    const target=enemy.closest('td');

    const options=anchorRow.results.filter(r=>
      legalStep(anchorRow,r)
      &&cpuTileDistance(r.cell,target)<cpuTileDistance(origin,target)
    ).map(r=>({
      plan:planFor(anchorRow,r),
      rank:[cpuTileDistance(r.cell,target),r.cost]
    })).filter(r=>r.plan);

    advance=cpuPick(options,false)?.plan??null;
  }

  // Reserve enough movement resources for the anchor's legal advance.

  const reserve=advance?.path[0]?.ap??0;

  const affordable=plan=>plan
    &&plan.path[0].ap+reserve<=movementBudget(resource);

  // U2: X-1, up to 2 tiles per turn.

  if(left&&emptyCell(left,activeFaction)){

    const move=moveTowards(U2,left,2);

    if(affordable(move))return move;
  }

  // U3: X+1, up to 3 tiles per turn.

  if(right&&emptyCell(right,activeFaction)){

    const move=moveTowards(U3,right,3);

    if(affordable(move))return move;
  }

  // U1: Advance even when either wing is missing or blocked.

  return advance;
}
