// ======================================================
// INF.Movement
// ======================================================
// Existing CPU functions; shared classic-script game state.
// Function bodies preserved during structural relocation.
// ======================================================

  function cpuOffset(cell,dr,dc) {
    return table.rows[cell.parentElement.sectionRowIndex+dr]?.cells[cell.cellIndex+dc]??null;
  }

  function cpuPick(options,random=true) {
    if (!options.length) return null;
    const compare = (a,b) => {
      for (let i=0; i<a.rank.length; i++) {
        if (a.rank[i] !== b.rank[i]) return a.rank[i] - b.rank[i];
      }
      return 0;
    };
    options.sort(compare);
    const tied = options.filter(option => compare(option, options[0]) === 0);
    return random?tied[Math.floor(Math.random()*tied.length)]:tied[0];
  }

  // A simple reverse distance field around attackable enemy units. Friendly
  // blockers are ignored for guidance only; movementPlan still enforces every
  // actual obstruction, AP cost, movement bonus and enemy zone of control.
  function cpuApproachDistances(unit,baseOnly=false) {
    const faction = unit.dataset.faction;
    const cells = [...table.querySelectorAll('td[data-terrain]')].filter(cell => {
      const occupant = battlefieldUnitAt(cell);
      return !cell.classList.contains('river') && canEnterBase(cell,faction) &&
        !cell.matches(townSiteSelector) && (!occupant || isNonCombatant(occupant) || occupant.dataset.faction === faction);
    });
    const incoming = new Map(cells.map(cell => [cell,[]]));
    for (const cell of cells) {
      for (const next of movementNeighbors(cell,faction)) incoming.get(next)?.push(cell);
    }
    const queue = cells.filter(cell => baseOnly ? attackTargets(unit,'attack',cell).some(target=>target.classList.contains('base-marker')) : cpuUnitTargets(unit,cell).length > 0);
    const distances = new Map(queue.map(cell => [cell,0]));
    for (let i=0; i<queue.length; i++) {
      for (const previous of incoming.get(queue[i])) {
        if (distances.has(previous)) continue;
        distances.set(previous,distances.get(queue[i])+1);
        queue.push(previous);
      }
    }
    return distances;
  }

  function cpuPath(parents,origin,cell) {
    const path=[];
    for(let cursor=cell;cursor!==origin;cursor=parents.get(cursor)) {
      if(!cursor||path.includes(cursor))return [];
      path.unshift(cursor);
    }
    return path;
  }

  // The engine may permit passing through a friendly unit but never stopping
  // on it. Each segment ends at a legal empty cell; its intermediate squares
  // are displayed without placing two units in one tile.
  function cpuRoutes(unit,operation=summerMode,resource='AP',screening=false,assault=null,stepFilter=null,maxCost=Infinity) {
    const origin=unit.closest('td'), parents=new Map();
    const allowStep=stepFilter??(cpuIsCavalry(unit)?cell=>cpuCavalryMayOccupy(unit,cell)&&(operation==='charge'||screening||cpuCavalryMayMove(unit,cell)):null);
    const screened=new Map();
    const check=assault&&allowStep?cell=>{
      if(!screened.has(cell))screened.set(cell,allowStep(cell));
      return screened.get(cell);
    }:allowStep;
    const distances=movementDistances(unit,resource,parents,operation,true,check,assault,maxCost);
    const results=[{cell:origin,path:[],cost:0}];
    const startingPool=turnStats.movementBonusPools.get(unit);
    const bonus=movementBonus(unit);
    for(const [cell,total] of distances) {
      // Assault consumes only a single segment. An empty intermediate
      // square already ends that segment, even when legionaries can pass.
      if(assault&&parents.get(cell)!==origin&&!assault.occupants.has(parents.get(cell)))continue;
      if(cell===origin||!emptyCell(cell,unit.dataset.faction))continue;
      const path=cpuPath(parents,origin,cell);
      if(!path.length||path.some(cell=>!cpuCavalryMayOccupy(unit,cell))||operation!=='charge'&&((!screening&&path.some(cell=>!cpuCavalryMayMove(unit,cell)))||isUnitAnchor(unit)&&(path.length!==1||!canAnchorMoveToTile(unit,cell,operation))))continue;
      if(resource==='forcedMarch'&&(isFlanked(unit)||isEncircled(unit)))continue;
      let cost=0,pool=startingPool,previous=0,legal=true;
      const segments=[];
      for(let i=0;i<path.length;i++) {
        const stop=path[i];
        if(!emptyCell(stop,unit.dataset.faction))continue;
        const distance=distances.get(stop)-previous;
        if(distance<=0){legal=false;break;}
        previous=distances.get(stop);
        let normal=false;
        const beforeCost=cost;
        if(resource==='forcedMarch'){cost+=distance;}
        else if(pool===undefined&&bonus>0&&remainingAP-cost>0&&distance<=1+bonus){
          cost+=1;pool=1+bonus-distance;
        } else if(pool===undefined){
          cost+=distance;normal=bonus>0;
        } else {
          const used=Math.min(pool,distance);pool-=used;cost+=distance-used;
        }
        if(cost>movementBudget(resource,unit)){legal=false;break;}
        segments.push({cell:stop,through:[],normal,ap:cost-beforeCost});
      }
      if(!legal||previous!==total)continue;
      // Rebuild each segment's intermediate coordinates from the original path.
      let offset=0;
      for(const segment of segments){
        const i=path.indexOf(segment.cell,offset);
        segment.through=path.slice(offset,i);
        offset=i+1;
      }
      results.push({cell,path:segments,cost});
    }
    return {results,distances,parents};
  }

  function cpuRankedUnits(resource='AP') {
    const units=[...table.querySelectorAll('.unit')].filter(unit=>isCombatant(unit)&&unit.dataset.faction===activeFaction&&!unit.disabled);
    const rows=units.map(unit=>{
      const guidance=cpuApproachDistances(unit),origin=unit.closest('td');
      const {results,distances}=cpuRoutes(unit,resource==='forcedMarch'?'forcedMarch':summerMode,resource);
      let nearest=Infinity;
      for(const [cell,distance] of distances) {
        if((cell===origin||emptyCell(cell,activeFaction))&&cpuUnitTargets(unit,cell).length)nearest=Math.min(nearest,distance);
      }
      return {unit,guidance,results,distances,nearest,guide:guidance.get(origin)??Infinity,tie:Math.random()};
    });
    const compare=(a,b)=>a===b?0:a<b?-1:1;
    return rows.sort((a,b)=>compare(a.nearest,b.nearest)||(a.nearest===Infinity?compare(a.guide,b.guide):0)||a.tie-b.tie);
  }

  function cpuTileDistance(a,b) {
    return Math.abs(a.cellIndex-b.cellIndex)+Math.abs(a.parentElement.sectionRowIndex-b.parentElement.sectionRowIndex);
  }

  // Finish the already budgeted group move before selecting another action.
  // The queue is serialisable and skips a step already committed at save time.
  function cpuForcedMarchStep(unit,to) {
    if(!cpuMobileHoplite(unit)||!to||!canAnchorMoveToTile(unit,to,'forcedMarch')||to.matches(townSiteSelector)||!emptyCell(to,activeFaction)||cpuTileDistance(unit.closest('td'),to)!==1||isFlanked(unit)||isEncircled(unit))return null;
    const cost=movementDistances(unit,'forcedMarch',null,'forcedMarch',true).get(to);
    return Number.isFinite(cost)?cost:null;
  }

  function rankUnitsByDistanceToEnemy(all,limit=cpuGpr.advanceUnits) {
    const held=turnStats.cpuTerritorialHeld??=new Set();
    const rows=all.filter(row=>canUnitJoinFormation(row.unit,'frontline'));
    const enemies=[...table.querySelectorAll('.unit')].filter(unit=>unit.dataset.faction!==activeFaction&&!mainBaseAt(unit.closest('td'))&&!unit.closest('td').dataset.safeHaven);
    const distance=row=>{const distances=cpuFrontlineGoalDistances(row.unit);return Math.min(Infinity,...enemies.map(enemy=>cpuFrontlineTargetDistance(row.unit,enemy,distances)));};
    return rows.map(row=>({row,distance:distance(row),tie:Math.random()}))
      .sort((a,b)=>(a.distance===b.distance?0:a.distance<b.distance?-1:1)||a.tie-b.tie)
      .slice(0,limit).map(({row})=>row.unit);
  }

  // A strategic path can consist of several legal moves (including a stop
  // in ZOC). Only the first segment of a live CPU route can be executed.
  // Retry with mobile blockers vacated only to distinguish waiting from
  // structural disconnection. Never issue that hypothetical path as a move.
  function cpuFormationRoute(unit,centre,radius,anchor,allowWaiting=false,reserved=null){
    const origin=unit.closest('td');
    if(cpuTileDistance(origin,centre)<=radius)return {cost:0,path:[]};
    const allowed=cell=>cell!==reserved&&cell!==centre&&!cell.matches(townSiteSelector)&&
      cpuCavalryMayOccupy(unit,cell)&&cpuCavalryMayMove(unit,cell);
    const parents=new Map();
    const distances=movementDistances(unit,'AP',parents,'uncommitted',true,allowed,null,Infinity,
      {anchor,vacated:allowWaiting});
    let goal=null,best=Infinity;
    for(const [cell,cost] of distances){
      if(cost>=best||cpuTileDistance(cell,centre)>radius||(!allowWaiting&&!emptyCell(cell,activeFaction)))continue;
      goal=cell;best=cost;
    }
    return {cost:best,path:goal?cpuPath(parents,origin,goal):[]};
  }

  function cpuFormationDistance(unit,centre,radius,anchor){
    const route=cpuFormationRoute(unit,centre,radius,anchor);
    return Number.isFinite(route.cost)?route.cost:cpuFormationRoute(unit,centre,radius,anchor,true).cost;
  }
