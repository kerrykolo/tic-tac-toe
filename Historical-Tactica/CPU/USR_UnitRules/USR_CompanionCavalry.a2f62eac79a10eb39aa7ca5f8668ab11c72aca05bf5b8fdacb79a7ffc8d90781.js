// ======================================================
// USR.CompanionCavalry
// ======================================================
// Existing CPU functions; shared classic-script game state.
// Function bodies preserved during structural relocation.
// ======================================================

  // USR-C01: a friendly unit must be strictly between Cavalry and a nearest
  // enemy on a shortest orthogonal path. No enemy means no screen is required.
  function cpuCavalryScreened(unit,cell) {
    if(!cell)return false;
    const units=[...table.querySelectorAll('.unit')].filter(u=>u!==unit&&isCombatant(u)&&battlefieldUnitAt(u.closest('td'))===u);
    const enemies=units.filter(u=>u.dataset.faction!==unit.dataset.faction);
    const friends=units.filter(u=>u.dataset.faction===unit.dataset.faction);
    if(!enemies.length)return true;
    const nearest=Math.min(...enemies.map(e=>cpuTileDistance(cell,e.closest('td'))));
    return enemies.some(e=>{
      const target=e.closest('td');
      return cpuTileDistance(cell,target)===nearest&&friends.some(f=>{
        const screen=f.closest('td'),a=cpuTileDistance(cell,screen),b=cpuTileDistance(screen,target);
        return a>0&&b>0&&a+b===nearest;
      });
    });
  }

  function cpuCavalryMayOccupy(unit,cell) {
    return !cpuIsCavalry(unit)||!cell?.matches(townSiteSelector);
  }

  function cpuCavalryMayMove(unit,cell) {
    return !cpuIsCavalry(unit)||Boolean(cell&&cpuCavalryMayOccupy(unit,cell)&&(cpuAggressiveDoctrine(unit.dataset.faction)||cpuEndgameEnabled(unit.dataset.faction)||cpuCavalryScreened(unit,cell)));
  }

  // An exposed cavalry unit may traverse unscreened squares only as part of
  // a selected USR-C01 recovery route, never as ordinary GPR movement.
  function cpuCavalryRecoveryStep(unit,cell) {
    return Boolean(cpuPlan?.screening&&cpuPlan.unit===unit&&cpuPlan.path[0]?.cell===cell&&!cpuCavalryScreened(unit,unit.closest('td')));
  }

  // USR-C01: recover an exposed cavalry unit before GPR, using a legal
  // path towards a screened, non-settlement destination. If not reachable
  // this Summer, take a legal prefix and re-evaluate after each tile.
  function cpuCavalryAction(ranked,resource='AP') {
    const options=[];
    for(const {unit} of ranked){
      const origin=unit.closest('td');
      if(!cpuIsCavalry(unit)||cpuGarrisonLocked(unit)||cpuCavalryScreened(unit,origin))continue;
      const operation=resource==='forcedMarch'?'forcedMarch':summerMode;
      const parents=new Map(),distances=movementDistances(unit,resource,parents,operation,true,cell=>cpuCavalryMayOccupy(unit,cell));
      const routes=cpuRoutes(unit,operation,resource,true).results;
      for(const [goal,distance] of distances){
        if(goal===origin||!emptyCell(goal,activeFaction)||!cpuCavalryMayMove(unit,goal))continue;
        const path=cpuPath(parents,origin,goal);
        if(path.some(cell=>!cpuCavalryMayOccupy(unit,cell)))continue;
        for(const route of routes){
          if(!route.path.length||!path.includes(route.cell))continue;
          const first=route.path[0];
          if(first.through.length||first.cell!==path[0])continue;
          options.push({unit,path:[first],resource,screening:true,rank:[distance,-path.indexOf(route.cell),first.ap]});
        }
      }
    }
    return cpuPick(options);
  }
