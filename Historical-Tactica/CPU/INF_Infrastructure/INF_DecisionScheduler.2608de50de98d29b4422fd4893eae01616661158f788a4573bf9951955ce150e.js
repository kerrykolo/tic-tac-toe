// ======================================================
// INF.DecisionScheduler
// ======================================================
// Existing CPU functions; shared classic-script game state.
// Function bodies preserved during structural relocation.
// ======================================================

  // Easy: collect the closest supply, surround the nearest enemy, attack.
  // Return exactly one engine action; re-read live occupancy after execution.
  function cpuEasyAction() {
    if(winner || lastStandDefeated(activeFaction) || !isSummerOpen()) return null;
    // Finish only the previously proven garrison Forced March.
    if(summerMode==='forcedMarch'){
      const next=turnStats.cpuAssaultForcedMarchPlan?.[0];
      if(!next||forcedMarchPoints<=0)return null;
      const plan={...next,path:next.path.map(p=>({...p,through:[...p.through]})),assaultForcedMarch:true};
      if(cpuWatchdog.failedPlans.has(cpuPlanKey(plan))){
        turnStats.cpuAssaultForcedMarchPlan=[];
        return null;
      }
      return plan;
    }
    if(!canUseOperation('combat')) return null;
    // Opening recovery takes precedence over every tactical objective.
    if(summerMode==='uncommitted' && !turnStats.cpuEasyOpeningChecked){
      turnStats.cpuEasyOpeningChecked=true;
      if(controls.get(activeFaction).supply===0 && [4,6].includes(remainingAP) &&
         !turnStats.resupplied && !lastStandActive()) return null;
    }

    const units=[...table.querySelectorAll('td > .unit')];
    const friendly=units.filter(u=>u.dataset.faction===activeFaction &&
      isCombatant(u) && !u.disabled && !turnStats.cpuFrontlineBlocked?.has(u) &&
      !turnStats.cpuTerritorialHeld?.has(u));
    const mobile=friendly.filter(u=>!cpuGarrisonLocked(u));
    const enemies=units.filter(u=>u.dataset.faction!==activeFaction &&
      !lastStandDefeated(u.dataset.faction));
    // Score once per sort. Keep equal distances in board order and
    // discard scores before another tactical step can change the board.
    function byDistance(pool,score){
      if(pool.length<2)return pool.slice();
      return pool.map(unit=>({unit,distance:score(unit)}))
        .sort((a,b)=>a.distance-b.distance)
        .map(entry=>entry.unit);
    }
    const closest=(pool,c)=>byDistance(pool,u=>cpuTileDistance(u.closest('td'),c));
    function nearestFirst(targets,pool){
      return byDistance(targets,target=>{
        const cell=target.closest('td');
        let best=Infinity;
        for(const unit of pool){
          best=Math.min(best,cpuTileDistance(unit.closest('td'),cell));
        }
        return best;
      });
    }
    const allowed=plan=>plan && !cpuWatchdog.failedPlans.has(cpuPlanKey(plan)) ? plan : null;
    // Cache legal routes for this decision only. The chosen path is copied into
    // cpuPlan and the executor reveals it tile by tile; the next decision gets
    // a fresh cache because the board may have changed.
    const routeCache=new Map();
    const routesFor=unit=>{
      if(!routeCache.has(unit))routeCache.set(unit,cpuRoutes(unit,'uncommitted','AP',false,null,
        cell=>cpuCavalryMayMove(unit,cell)&&cpuCavalryMayOccupy(unit,cell)));
      return routeCache.get(unit);
    };

    // T1: attack closest Town raid or move towards it.
    const supplies=nearestFirst([...table.querySelectorAll('td.neutral-town')].filter(c=>structureRaidQuote(c)?.supply > 0),mobile);
    for(const token of supplies){
      const town=token.closest('td');
      for(const unit of closest(mobile,town)){
        if(canUseCombatAction('attack',unit) && attackTargets(unit,'attack').includes(token) &&
           cpuCavalryMayMove(unit,town) && cpuCavalryMayOccupy(unit,town) &&
           canAnchorMoveToTile(unit,town)){
          const attack=allowed({unit,target:token,path:[],action:'attack',kind:'supply',site:town,territorial:true});
          if(attack)return attack;
        }
      }
      if(summerMode==='uncommitted'){
        for(const unit of closest(mobile,town)){
          const move=allowed(FindSupplyStep(unit,town));
          if(move)return move;
        }
      }
    }

    // Garrison priority: occupy a reachable vacant Outpost, then surround.
    if(summerMode==='uncommitted'){
      const rows=cpuRankedUnits('AP').filter(r=>mobile.includes(r.unit));
      const occupy=allowed(cpuTerritorialAction(rows,'occupy','AP',true,true));
      if(occupy)return occupy;

      const garrisons=nearestFirst(enemies.filter(u=>isCombatant(u)&&u.closest('td').matches(townSiteSelector)),mobile);
      for(const enemy of garrisons){
        const site=enemy.closest('td'),counts=cpuAssaultCounts(site);
        if(!counts||counts.E>counts.F)continue;
        const ordinary=cpuAssaultPlan(rows,site,'AP');
        if(ordinary?.E>ordinary?.F){
          const move=allowed(ordinary.steps[0]);
          if(move){cpuAssaultTargets.set(activeFaction,site);return move;}
          // Do not spend Supply when ordinary movement can already suffice.
          continue;
        }

        // No Forced March until the engine proves a complete legal surround.
        if(!cpuCanStartForcedMarch())continue;
        const forcedMarchRows=cpuRankedUnits('forcedMarch').filter(r=>mobile.includes(r.unit));
        const forcedMarch=cpuAssaultPlan(forcedMarchRows,site,'forcedMarch');
        if(!forcedMarch?.steps.length||!(forcedMarch.E>forcedMarch.F))continue;
        const first=allowed({...forcedMarch.steps[0],
          path:forcedMarch.steps[0].path.map(p=>({...p,through:[...p.through]})),assaultForcedMarch:true});
        if(!first)continue;
        cpuAssaultTargets.set(activeFaction,site);
        turnStats.cpuAssaultForcedMarchPlan=forcedMarch.steps;
        return first;
      }
    }

    // Attack a flanked enemy immediately, using the best legal odds.
    const attacks=[];
    for(const unit of friendly){
      if(!canUseCombatAction('attack',unit))continue;
      for(const target of cpuUnitTargets(unit)){
        if(!isFlanked(target) || lastStandDefeated(target.dataset.faction))continue;
        const chance=cpuCombatEstimate(unit,target,unit.closest('td'),remainingAP,'attack').chance;
        const plan=allowed({unit,target,path:[],action:'attack',kind:'easy-attack'});
        if(plan)attacks.push({plan,chance});
      }
    }
    attacks.sort((a,b)=>b.chance-a.chance);
    // Prefer a legal charge at 60% or with two affordable support dice.
    if(summerMode==='uncommitted'){
      const charges=cpuChooseCharge(mobile.map(unit=>({unit})),false,true)
        .filter(p=>!lastStandDefeated(p.target.dataset.faction) && allowed(p))
        .sort((a,b)=>a.rank[0]-b.rank[0]);
      const flankCharge=charges.find(p=>isFlanked(p.target));
      if(flankCharge)return flankCharge;
      if(attacks.length)return attacks[0].plan;
      if(charges.length)return charges[0];
    }
    if(attacks.length)return attacks[0].plan;

    // T2: select the closest enemy to any friendly combat unit.
    for(const enemy of nearestFirst(enemies,friendly)){
      const centre=enemy.closest('td');
      // T3: four orthogonal slots, W N E S, excluding off-board cells.
      const [n,s,w,e]=orthogonalNeighbors(centre);
      const slots=[w,n,e,s].filter(Boolean);

      // T4: fill one vacant slot with one legal orthogonal step.
      if(summerMode==='uncommitted'){
        for(const slot of slots){
          if(!emptyCell(slot,activeFaction))continue;
          const candidates=closest(mobile.filter(u=>!slots.includes(u.closest('td'))),slot);
          const rotation=turnStats.cpuEasySurroundRotation;
          const previous=candidates.find(u=>u.dataset.number===rotation?.unit);
          // One tile with the first unit, then two with a different unit.
          const preferred=rotation?.steps===1 && rotation?.quota===2 && previous
            ? previous : rotation ? candidates.find(u=>u!==previous) : candidates[0];
          const ordered=[preferred,...candidates.filter(u=>u!==preferred&&u!==previous),previous].filter(Boolean);
          for(const unit of [...new Set(ordered)]){
            const origin=unit.closest('td');
            if(slots.includes(origin))continue;
            const routes=routesFor(unit);
            if(!routes.distances.has(slot))continue;
            const next=cpuPath(routes.parents,origin,slot)[0];
            if(!next || cpuTileDistance(origin,next)!==1)continue;
            const route=routes.results.find(r=>
              r.cell===next && r.path.length===1 && r.path[0].through.length===0);
            if(!route)continue;
            // Reserve the attack cost when a friendly unit can already attack this enemy.
            if(friendly.some(a=>canUseCombatAction('attack',a)&&attackTargets(a,'attack').includes(enemy)) &&
               remainingAP-route.cost<combatActions.attack.ap)continue;
            const move=allowed({unit,path:route.path,resource:'AP',kind:'easy-surround'});
            if(move)return move;
          }
        }
      }

      // T5: attack if fully surrounded or no further legal step is possible.
      for(const unit of closest(friendly,centre)){
        if(!canUseCombatAction('attack',unit) || !attackTargets(unit,'attack').includes(enemy))continue;
        const attack=allowed({unit,target:enemy,path:[],action:'attack',kind:'easy-attack'});
        if(attack)return attack;
      }
    }
    return null;
  }

  function cpuChooseAction() {
    if(cpuEasyDoctrine())return cpuEasyAction();
    if(cpuStrategicDoctrine())return cpuStrategicAction();
    if(cpuExperimentalDoctrine()&&(winner||lastStandDefeated(activeFaction)))return null;
    if(summerMode==='uncommitted'&&cpuUpdateEndgame()){
      delete turnStats.cpuAggressiveCombatIntent;
      return cpuExperimentalDoctrine()&&lastStandActive(activeFaction)?cpuExperimentalLastStandAction():cpuEndgameAction();
    }
    if(cpuExperimentalDoctrine()&&summerMode==='forcedMarch'&&lastStandActive(activeFaction))return cpuExperimentalLastStandAction();
    if(cpuExperimentalDoctrine()){
      if(summerMode!=='forcedMarch')delete turnStats.cpuExperimentalHTLForcedMarch;
      const plan=cpuExperimentalAction();
      if(plan?.htlForcedMarch)turnStats.cpuExperimentalHTLForcedMarch=plan.htlForcedMarch;
      return plan;
    }
    if(cpuAggressiveDoctrine())return cpuAggressiveAction();
    const forcedMarching=summerMode==='forcedMarch';
    if(forcedMarching&&forcedMarchPoints<=0)return null;
    let all=cpuRankedUnits(forcedMarching?'forcedMarch':'AP');
    if(cpuPersistentFormations.some(group=>group.anchor?.dataset.faction===activeFaction)||all.some(row=>cpuIsHoplite(row.unit))){
      updateHopliteFormations(all);
      all=cpuRankedUnits(forcedMarching?'forcedMarch':'AP');
    }
    const previousStage=cpuFrontlineMemory.get(activeFaction)?.responseStage;
    const previousAnchor=cpuFrontlineMemory.get(activeFaction)?.anchorId,previousResponse=turnStats.cpuGarrisonResponseId;
    const frontline=updateFrontlineFormation(all);
    const memory=cpuFrontlineMemory.get(activeFaction),target=cpuResponseTarget(memory);
    const assembling=target&&memory.responseStage<RESPONSE_ASSAULT;
    if(previousAnchor!==memory.anchorId||previousResponse!==turnStats.cpuGarrisonResponseId||previousStage!==memory.responseStage)all=cpuRankedUnits(forcedMarching?'forcedMarch':'AP');
    if(turnStats.cpuFormationMoves?.length){const queued=cpuQueuedFormationStep();if(queued)return queued;}
    if(forcedMarching){
      // Committed Forced March cannot attack. Finish the original territorial route
      // after reload, or continue the capped frontline/USR operation.
      if(turnStats.cpuAssaultForcedMarchPlan){
        const next=turnStats.cpuAssaultForcedMarchPlan[0];
        return next?{...next,path:next.path.map(p=>({...p,through:[...p.through]})),assaultForcedMarch:true}:null;
      }
      const objective=turnStats.cpuTerritorialForcedMarch;
      if(objective){
        const row=all.find(entry=>entry.unit===objective.unit);
        const route=row?.results.find(entry=>entry.cell===objective.site);
        return route?.path.length?{unit:row.unit,path:route.path,site:objective.site,kind:'occupy',territorial:true,territorialForcedMarch:true,resource:'forcedMarch'}:null;
      }
      if(turnStats.cpuFrontlineForcedMarch){
        if(target)return cpuResponseStep(all,'forcedMarch',target);
        const next=turnStats.cpuCohesionForcedMarchPlan?.[0];
        return next?{...next,path:next.path.map(step=>({...step,through:[...step.through]})),frontlineForcedMarch:true}:null;
      }
      return cpuChooseUSR(all);
    }
    // Combat categories precede logistics, and garrison attacks are separate.
    const held=turnStats.cpuTerritorialHeld??=new Set();
    const available=all.filter(row=>!held.has(row.unit));
    if(!turnStats.cpuAdvanceOnly){
      const combat=cpuBestCombat(available).best;
      if(combat)return combat;
    }
    const supply=cpuGpr.village?cpuTerritorialAction(all,'supply'):null;
    if(supply)return supply;
    // Occupy with ordinary AP where possible, then consider a full legal
    // Forced March route to an empty outpost, before partial ordinary approaches.
    if(cpuGpr.settlements){
      const exact=cpuTerritorialAction(all,'occupy','AP',true);
      if(exact)return exact;
      if(cpuCanStartForcedMarch()){
        const forcedMarch=cpuTerritorialForcedMarch(cpuRankedUnits('forcedMarch'));
        if(forcedMarch)return forcedMarch;
      }
      // No partial vacant-settlement approaches: only occupy this turn.
    }
    // Keep independent Priority 5 actions available while the group forms.
    const assaultRows=assembling?all.filter(row=>!frontline.includes(row.unit)):all;
    const assaultSite=cpuAssaultTarget(assaultRows,target?.closest('td'));
    if(assaultSite&&frontline[0]&&!target)cpuUpdateFrontlineTarget(frontline[0],assaultSite);
    const assault=cpuAssaultAction(assaultRows,assaultSite);
    if(assault)return assault;
    if(controls.get(activeFaction).supply<modifiers.supplyCap&&cpuShouldReplenish(controls.get(activeFaction).supply,turnStats.roll,remainingAP))return cpuMerchantAction(false);
    const garrison=cpuTerritorialAction(assaultRows,'garrison','AP',true);
    if(garrison)return garrison;
    const reserved=cpuAssaultReserved(assaultSite);
    const usr=cpuChooseUSR(all);
    if(usr&&!reserved.has(usr.unit)&&!(turnStats.cpuFormationMoves??[]).some(p=>reserved.has(p.unit)))return usr;
    if(reserved.size)delete turnStats.cpuFormationMoves;
    if(target){
      if(!assembling)return null;
      const ordinary=cpuResponseStep(all,'AP',target);
      if(ordinary)return ordinary;
      if(cpuCanStartForcedMarch()){
        const forcedMarch=cpuResponseStep(cpuRankedUnits('forcedMarch'),'forcedMarch',target);
        if(forcedMarch)return forcedMarch;
      }
      return frontline.includes(null)?cpuShortFormationAttack(all,frontline):null;
    }
    const ordinary=cpuPlanCohesion('AP');
    if(ordinary?.length&&!ordinary.some(p=>reserved.has(p.unit)))return ordinary[0];
    if(!ordinary&&cpuCanStartForcedMarch()){
      const forcedMarch=cpuPlanCohesion('forcedMarch');
      if(forcedMarch?.length&&!forcedMarch.some(p=>reserved.has(p.unit))){turnStats.cpuCohesionForcedMarchPlan=forcedMarch;return {...forcedMarch[0],path:forcedMarch[0].path.map(step=>({...step,through:[...step.through]})),frontlineForcedMarch:true};}
    }
    return cpuChooseGPR(all.filter(r=>!reserved.has(r.unit)));
  }

  function cpuMerchantAction(allowMove = true) {
    if (summerMode !== 'uncommitted' || remainingAP <= 0) return null;
    const merchants = [...table.querySelectorAll('td > .unit')].filter(unit => unit.dataset.faction === activeFaction && unitCards.get(unit)?.type === 'merchant');
    if (!merchants.length) return null;
    const supply = controls.get(activeFaction).supply;
    const ordinary = winterProvisionOutcome(supply, remainingAP).finalSupply;
    for (const unit of merchants) {
      if (canUseBartering(unit) && supply + barteringGain() > ordinary)
        return {unit, path: [], kind: 'barter', town: merchantTownTargets(unit)[0]};
    }
    if (!allowMove) return null;
    // Bounded legal AP routes only; never displace a productive merchant or
    // assign civilians to the combat/formation planner.
    const towns = [...table.querySelectorAll('td.neutral-town')].filter(town => !town.querySelector('.unit'));
    if (!towns.length) return null;
    const options = [];
    for (const unit of merchants) {
      if (merchantTownTargets(unit).length || turnStats.cpuTerritorialHeld?.has(unit)) continue;
      const before = Math.min(...towns.map(town => cpuTileDistance(unit.closest('td'), town)));
      for (const route of cpuRoutes(unit, 'uncommitted', 'AP').results) {
        if (!route.path.length || route.cost > remainingAP || route.cell.dataset.safeHaven || route.cell.matches(townSiteSelector)) continue;
        const distance = Math.min(...towns.map(town => cpuTileDistance(route.cell, town)));
        if (distance >= before) continue;
        options.push({unit,path:route.path,resource:'AP',kind:'merchant-move',rank:[distance,route.cost]});
      }
    }
    return cpuPick(options, false);
  }

  function cpuChooseGPR(all,resource='AP') {
    return cpuFrontlineAction(all,resource);
  }

  function cpuChooseUSR(all) {
    const queued=cpuQueuedFormationStep();
    if(queued)return queued;
    const held=turnStats.cpuTerritorialHeld??=new Set();
    const available=all.filter(row=>!held.has(row.unit));
    // Hoplite doctrine: Forced March is mandatory for formation movement when
    // Supply >= 2, even if a different unit could attack.
    const forcedMarch=summerMode==='forcedMarch'||cpuCanStartForcedMarch(true);
    const formationRows=(forcedMarch?cpuRankedUnits('forcedMarch'):available).filter(row=>!held.has(row.unit));
    const formation=cpuHopliteAction(formationRows,forcedMarch?'forcedMarch':'AP',available);
    if(formation)return formation;
    // Cavalry recovery cannot initiate a standalone Forced March.
    const cavalryForcedMarch=summerMode==='forcedMarch';
    const cavalry=cpuCavalryAction(cavalryForcedMarch?cpuRankedUnits('forcedMarch').filter(row=>!held.has(row.unit)):available,cavalryForcedMarch?'forcedMarch':'AP');
    // If Forced March is impossible, allow a legal ordinary recovery before GPR.
    return cavalry??(cavalryForcedMarch&&summerMode!=='forcedMarch'?cpuCavalryAction(available,'AP'):null);
  }



  // Aggressive-only strategic state uses the existing saved per-faction map.
  // Store primitive identifiers, never speculative paths or DOM references.
  function cpuAggressiveMemory(faction=activeFaction) {
    const entry=cpuFrontlineMemory.get(faction)??{anchorId:null,targetId:null};
    if(!cpuFrontlineMemory.has(faction))cpuFrontlineMemory.set(faction,entry);
    const old=entry.aggressiveObjective;
    if(!old||typeof old!=='object'||Array.isArray(old)){
      entry.aggressiveObjective={targetFaction:null,objective:null,revenge:[],selectedTurn:null};
      cpuFrontlineMemory.set(faction,entry);
    }
    const state=entry.aggressiveObjective;
    if(!Array.isArray(state.revenge))state.revenge=[];
    return state;
  }

  function cpuAggressiveObjectiveCell(objective) {
    if(!objective||!Number.isInteger(objective.row)||!Number.isInteger(objective.col)||objective.row<0||objective.col<0)return null;
    return table.rows[objective.row]?.cells[objective.col]??null;
  }

  function cpuAggressiveObjectiveRecord(cell,kind,faction) {
    if(!cell||!['garrison','base'].includes(kind))return null;
    return {row:cell.parentElement.sectionRowIndex,col:cell.cellIndex,kind,faction};
  }

  function cpuAggressiveRecordHostility(attacker,defender) {
    const faction=defender?.dataset.faction,id=attacker?.dataset.number;
    if(!faction||!id||attacker.dataset.faction===faction||cpuBehaviour(faction)!=='aggressive'||!isCombatant(attacker)||!isCombatant(defender))return;
    const state=cpuAggressiveMemory(faction);
    if(!state.revenge.includes(id))state.revenge.push(id);
  }

  function cpuAggressiveRevengeTargets(faction=activeFaction) {
    const state=cpuAggressiveMemory(faction);
    const targets=[...new Set(state.revenge)].map(cpuFindUnit).filter(u=>u&&isCombatant(u)&&u.dataset.faction!==faction&&!lastStandDefeated(u.dataset.faction));
    state.revenge=targets.map(u=>u.dataset.number);
    return targets;
  }


  // Retain a structure objective until ownership/occupancy invalidates it.
  function cpuAggressiveObjective(rows) {
    const state=cpuAggressiveMemory();
    const valid=f=>f!==activeFaction&&controls.has(f)&&!lastStandDefeated(f);
    const previous=cpuAggressiveObjectiveCell(state.objective);
    const previousValid=Boolean(previous&&valid(state.targetFaction)&&state.objective.faction===state.targetFaction&&
      (state.objective.kind==='base'?mainBaseAt(previous)?.dataset.faction===state.targetFaction:
       state.objective.kind==='garrison'&&previous.matches(townSiteSelector)&&isCombatant(battlefieldUnitAt(previous))&&battlefieldUnitAt(previous)?.dataset.faction===state.targetFaction));
    if(previousValid&&(state.selectedTurn===turn||(state.objective.kind==='garrison'&&orthogonalNeighbors(previous).some(cell=>{const unit=battlefieldUnitAt(cell);return isCombatant(unit)&&unit.dataset.faction===activeFaction;})))){state.selectedTurn=turn;return previous;}
    const factions=[...controls.keys()].filter(valid).sort((a,b)=>controls.get(a).victoryPoints-controls.get(b).victoryPoints||Number(a)-Number(b));
    if(!factions.length){state.objective=null;state.targetFaction=null;state.selectedTurn=turn;return null;}
    const tied=factions.filter(f=>controls.get(f).victoryPoints===controls.get(factions[0]).victoryPoints);
    const faction=tied[Math.floor(Math.random()*tied.length)];
    if(previousValid&&state.targetFaction===faction){state.selectedTurn=turn;return previous;}
    const candidates=[];
    for(const cell of table.querySelectorAll('td[data-terrain]')){
      const base=mainBaseAt(cell),unit=battlefieldUnitAt(cell);
      const kind=base?.dataset.faction===faction?'base':cell.matches(townSiteSelector)&&unit?.dataset.faction===faction&&isCombatant(unit)?'garrison':null;
      if(kind)candidates.push({cell,kind,rank:[Math.min(Infinity,...rows.map(r=>cpuTileDistance(r.unit.closest('td'),cell))),kind==='garrison'?0:1]});
    }
    const next=cpuPick(candidates,false);
    state.targetFaction=faction;state.selectedTurn=turn;
    state.objective=next?cpuAggressiveObjectiveRecord(next.cell,next.kind,faction):null;
    return next?.cell??null;
  }

  function cpuAggressiveSuperiority(target,attacker,position) {
    const centre=target?.closest('td');
    if(!centre||!position)return false;
    let friendly=0,enemy=0;
    for(const unit of table.querySelectorAll('td > .unit')){
      if(!isCombatant(unit)||lastStandDefeated(unit.dataset.faction))continue;
      if(cpuTileDistance(unit===attacker?position:unit.closest('td'),centre)>3)continue;
      if(unit.dataset.faction===activeFaction)friendly++;else enemy++;
    }
    return friendly>enemy;
  }

  function cpuAggressiveGarrisonControl(site) {
    const occupant=battlefieldUnitAt(site);
    if(!occupant||occupant.dataset.faction===activeFaction)return false;
    const status=garrisonStatus(occupant,site);
    const own=orthogonalNeighbors(site).map(battlefieldUnitAt).filter(u=>isCombatant(u)&&u.dataset.faction===activeFaction).length;
    return Boolean(status&&own>status.friendly);
  }

  // Derive the lock from the saved objective and live occupancy, including
  // after reload. No separate mutable unit assignment is needed.
  function cpuAggressiveSiegeSite(faction=activeFaction) {
    const objective=cpuAggressiveMemory(faction).objective;
    const site=cpuAggressiveObjectiveCell(objective);
    const defender=site&&battlefieldUnitAt(site);
    return objective?.kind==='garrison'&&site?.matches(townSiteSelector)&&
      isCombatant(defender)&&defender.dataset.faction===objective.faction&&defender.dataset.faction!==faction&&
      !lastStandDefeated(defender.dataset.faction)?site:null;
  }

  // Stable compass identifiers, even at an edge or when the fort is excluded.
  function cpuAggressiveSiegeSlots(site,excluded=null) {
    return [[-1,0],[0,1],[1,0],[0,-1]].flatMap(([dr,dc],i)=>{
      const cell=cpuOffset(site,dr,dc);
      if(!cell||cell===excluded)return [];
      const unit=battlefieldUnitAt(cell);
      const status=isCombatant(unit)?(unit.dataset.faction===activeFaction?'F':'H'):
        !unit&&emptyCell(cell,activeFaction)&&!cell.classList.contains('river')&&!cell.matches(townSiteSelector)&&
        canEnterBase(cell,activeFaction)?'V':'X';
      return [{id:'S'+(i+1),cell,unit,status}];
    });
  }

  function cpuAggressiveAoHTarget(site,slots=cpuAggressiveSiegeSlots(site)) {
    const state=cpuAggressiveMemory();
    const friendly=slots.filter(s=>s.status==='F');
    const hostile=slots.filter(s=>s.status==='H');
    if(slots.some(s=>s.status==='V')||friendly.length>=hostile.length){
      delete state.aoh;return null;
    }
    const row=site.parentElement.sectionRowIndex,col=site.cellIndex;
    const saved=state.aoh;
    const retained=saved?.row===row&&saved.col===col&&hostile.find(s=>
      s.id===saved.slot&&s.unit.dataset.number===saved.target&&s.unit.dataset.faction===saved.faction);
    // Retain the same hostile while the primary AoH condition holds. A
    // temporarily blocked route, low chance or new reinforcement is not an
    // invalidation. Only primitives are saved with the existing objective.
    if(retained)return retained;
    delete state.aoh;
    const primary=new Set(slots.map(s=>s.cell));
    const units=[...table.querySelectorAll('td > .unit')].filter(u=>
      isCombatant(u)&&u.dataset.faction===activeFaction&&!u.disabled&&
      !primary.has(u.closest('td'))&&!cpuGarrisonLocked(u)&&
      !turnStats.cpuTerritorialHeld?.has(u)&&!turnStats.cpuFrontlineBlocked?.has(u));
    const distance=s=>Math.min(Infinity,...units.map(u=>cpuTileDistance(u.closest('td'),s.cell)));
    // Prefer an engageable hostile if the first candidate has no possible
    // secondary position. Never abandon a retained target just for a tie.
    const candidates=hostile.filter(s=>cpuAggressiveSiegeSlots(s.cell,site).some(p=>p.status==='V'||p.status==='F'));
    const target=(candidates.length?candidates:hostile).sort((a,b)=>{
      const da=distance(a),db=distance(b);
      return (da===db?0:da<db?-1:1)||a.id.localeCompare(b.id);
    })[0]??null;
    if(target)state.aoh={row,col,slot:target.id,target:target.unit.dataset.number,faction:target.unit.dataset.faction};
    return target;
  }

  function cpuAggressiveAoHSecondary(site=cpuAggressiveSiegeSite()) {
    if(!site)return [];
    const target=cpuAggressiveAoHTarget(site);
    return target?orthogonalNeighbors(target.cell).filter(c=>c!==site):[];
  }

  // During AoH, generic combat must not spend the siege's assigned troops
  // or attack its primary hostile occupants outside the AoH controller.
  // Unrelated attacks by unassigned units retain their existing priority.
  function cpuAggressiveAoHCombatAllowed(unit,target,action='attack',kind=null,path=[]) {
    const site=cpuAggressiveSiegeSite();
    if(!site)return kind!=='aggressive-aoh';
    const hostile=cpuAggressiveAoHTarget(site);
    if(!hostile)return kind!=='aggressive-aoh';
    const primary=orthogonalNeighbors(site);
    const secondary=orthogonalNeighbors(hostile.cell).filter(c=>c!==site);
    const origin=unit.closest('td');
    if(kind==='aggressive-aoh')return action==='attack'&&target===hostile.unit&&
      !primary.includes(origin)&&secondary.includes(origin)&&!path.length;
    if(secondary.includes(origin))return false;
    const targetCell=target?.closest('td');
    if(isCombatant(target)&&primary.includes(targetCell)&&target.dataset.faction!==activeFaction)return false;
    // Primary F may still conduct the existing direct fort assault, but
    // neither primary nor secondary assignments are expendable fallback troops.
    if(targetCell!==site&&(primary.includes(origin)||path.some(step=>primary.includes(step.cell))))return false;
    return !path.some(step=>secondary.includes(step.cell));
  }

  function cpuAggressiveSiegeHeld(unit,site=cpuAggressiveSiegeSite()) {
    if(!site||!isCombatant(unit)||unit.dataset.faction!==activeFaction)return false;
    const cell=unit.closest('td');
    if(orthogonalNeighbors(site).includes(cell))return true;
    return cpuAggressiveAoHSecondary(site).includes(cell);
  }

  function cpuAggressiveSiegeRoute(unit,route) {
    const site=cpuAggressiveSiegeSite();
    if(!site||!isCombatant(unit))return true;
    if(cpuAggressiveSiegeHeld(unit,site)&&route.path.length)return false;
    const adjacent=orthogonalNeighbors(site);
    const secondary=cpuAggressiveAoHSecondary(site);
    return !route.path.slice(0,-1).some(step=>adjacent.includes(step.cell)||secondary.includes(step.cell));
  }

  function cpuAggressiveAssaultChance(target,chance,action='attack') {
    const site=cpuAggressiveSiegeSite();
    const hostile=site&&cpuAggressiveAoHTarget(site);
    if(hostile&&isCombatant(target)&&target.dataset.faction!==activeFaction&&
       orthogonalNeighbors(site).includes(target.closest('td'))&&action==='attack'&&chance<=0.5)return false;
    return action==='charge'?chance>=0.75:!target.closest('td').matches(townSiteSelector)||isNonCombatant(target)||chance>=0.45;
  }

  function cpuAggressiveCombat(rows,allowed) {
    const charges=cpuChooseCharge(rows,false,true).filter(p=>allowed(p.target,p.unit,p.path.at(-1)?.cell??p.unit.closest('td'))&&cpuAggressiveAssaultChance(p.target,-p.rank[0],'charge')&&cpuAggressiveAoHCombatAllowed(p.unit,p.target,'charge',null,p.path));
    const charge=cpuPick(charges,false);
    if(charge)return charge;
    const attacks=[];
    for(const row of rows){
      if(!cpuNormalAttackPermitted(row.unit)||!canUseCombatAction('attack',row.unit))continue;
      for(const route of row.results){
        const ap=remainingAP-route.cost;
        if(ap<combatActions.attack.ap||cpuGarrisonLocked(row.unit)&&route.path.length||!cpuAggressiveSiegeRoute(row.unit,route))continue;
        for(const target of cpuUnitTargets(row.unit,route.cell)){
          if(!allowed(target,row.unit,route.cell)||!cpuAggressiveAoHCombatAllowed(row.unit,target,'attack',null,route.path))continue;
          // Reserve the real base cost plus all support affordable before movement.
          const full=cpuCombatEstimate(row.unit,target,route.cell,remainingAP);
          if(ap<combatActions.attack.ap+full.supportAP)continue;
          const estimate=cpuCombatEstimate(row.unit,target,route.cell,ap);
          if(estimate.chance>0&&cpuAggressiveAssaultChance(target,estimate.chance))attacks.push({unit:row.unit,target,path:route.path,action:'attack',reservedAP:combatActions.attack.ap+full.supportAP,rank:[-estimate.chance,route.cost]});
        }
      }
    }
    return cpuPick(attacks,false);
  }

  // Persist only identifiers and AP, never speculative routes or DOM nodes.
  // This commitment survives the executor's normal segment-by-segment replan.
  function cpuAggressiveRememberCombat(plan) {
    if(!plan?.target||plan.action!=='attack'||!Number.isInteger(plan.reservedAP)||plan.reservedAP<combatActions.attack.ap)return false;
    if(turnStats.cpuAggressiveCombatIntent)return true;
    const raid=plan.kind==='aggressive-raid';
    const target=raid?cpuAggressiveObjectiveRecord(plan.target.closest('td'),'base',plan.target.dataset.faction):plan.target.dataset.number;
    if(!target||!plan.unit?.dataset.number)return false;
    turnStats.cpuAggressiveCombatIntent={
      attacker:plan.unit.dataset.number,faction:activeFaction,turn,
      target,targetFaction:plan.target.dataset.faction,raid,reservedAP:plan.reservedAP
    };
    return true;
  }

  function cpuAggressiveResumeCombat(rows) {
    const intent=turnStats.cpuAggressiveCombatIntent;
    if(!intent)return null;
    const invalidate=()=>{delete turnStats.cpuAggressiveCombatIntent;return null;};
    if(summerMode!=='uncommitted'||intent.faction!==activeFaction||intent.turn!==turn||
       !Number.isInteger(intent.reservedAP)||intent.reservedAP<combatActions.attack.ap||remainingAP<intent.reservedAP)return invalidate();
    const unit=cpuFindUnit(intent.attacker),row=rows.find(r=>r.unit===unit);
    if(!unit||!row||unit.dataset.faction!==activeFaction||!canUseCombatAction('attack',unit))return invalidate();
    const target=intent.raid?mainBaseAt(cpuAggressiveObjectiveCell(intent.target)):cpuFindUnit(intent.target);
    if(!target||target.dataset.faction!==intent.targetFaction||target.dataset.faction===activeFaction||lastStandDefeated(target.dataset.faction))return invalidate();
    if(intent.raid&&cpuAggressiveSiegeHeld(unit)||!intent.raid&&!cpuNormalAttackPermitted(unit))return invalidate();
    const plans=[];
    for(const route of row.results){
      if(cpuGarrisonLocked(unit)&&route.path.length||!cpuAggressiveSiegeRoute(unit,route))continue;
      if(remainingAP-route.cost<intent.reservedAP)continue;
      const targets=intent.raid?attackTargets(unit,'attack',route.cell):cpuUnitTargets(unit,route.cell);
      if(!targets.includes(target)||!cpuAggressiveAoHCombatAllowed(unit,target,'attack',null,route.path))continue;
      let reserve=intent.reservedAP,chance=1;
      if(!intent.raid){
        // Revalidate the doctrine at the prospective attack position as well
        // as the authoritative target and current movement cost.
        const sheltered=target.closest('td').matches(townSiteSelector);
        if(!cpuAggressiveOpportunity(target,unit,route.cell)&&
          !(sheltered&&(target.closest('td')===cpuAggressiveSiegeSite()||cpuAggressiveGarrisonControl(target.closest('td'))))&&
          !(cpuAggressiveRevengeTargets().includes(target)&&!sheltered))continue;
        const full=cpuCombatEstimate(unit,target,route.cell,remainingAP);
        reserve=Math.max(reserve,combatActions.attack.ap+full.supportAP);
        if(remainingAP-route.cost<reserve)continue;
        chance=cpuCombatEstimate(unit,target,route.cell,remainingAP-route.cost).chance;
        if(chance<=0||!cpuAggressiveAssaultChance(target,chance))continue;
      }
      plans.push({unit,target,path:route.path,action:'attack',...(intent.raid?{kind:'aggressive-raid'}:{}),reservedAP:reserve,rank:[-chance,route.cost]});
    }
    const next=cpuPick(plans,false);
    if(!next)return invalidate();
    intent.reservedAP=next.reservedAP;
    return next;
  }

  // Objective-specific reverse guidance. Friendly field units are potential
  // future passage; actual routes still enforce all current occupancy and AP.
  function cpuAggressiveApproachDistances(goal,radius) {
    const cells=[...table.querySelectorAll('td[data-terrain]')].filter(cell=>{
      const unit=battlefieldUnitAt(cell);
      return !cell.classList.contains('river')&&!cell.matches(townSiteSelector)&&
        canEnterBase(cell,activeFaction)&&!cell.matches(townSiteSelector)&&
        (!unit||isNonCombatant(unit)||unit.dataset.faction===activeFaction);
    });
    const incoming=new Map(cells.map(cell=>[cell,[]]));
    for(const cell of cells)for(const next of movementNeighbors(cell,activeFaction))incoming.get(next)?.push(cell);
    const queue=cells.filter(cell=>cpuTileDistance(cell,goal)<=radius&&emptyCell(cell,activeFaction));
    const distances=new Map(queue.map(cell=>[cell,0]));
    for(let i=0;i<queue.length;i++)for(const previous of incoming.get(queue[i])){
      if(distances.has(previous))continue;
      distances.set(previous,distances.get(queue[i])+1);queue.push(previous);
    }
    return distances;
  }

  // Opening decision only: recover an exhausted stock before new tactical
  // objectives, after an eligible Town raid capture or committed combat.
  function cpuAggressiveOpeningReplenish(supply,roll,ap) {
    return !lastStandActive()&&supply===0&&roll>=4&&
      winterProvisionOutcome(supply,ap).finalSupply>supply;
  }

  function cpuAggressiveOpportunity(target,unit,position) {
    return (!target.closest('td').matches(townSiteSelector)||isNonCombatant(target))&&
      cpuAggressiveSuperiority(target,unit,position);
  }

  // Keep existing Aggressive posture and superiority filters for Town raids.
  function cpuAggressiveVillageOpportunity(rows) {
    const plans=[];
    for(const {unit} of rows){
      const origin=unit.closest('td');
      if(cpuGarrisonLocked(unit)||!canUseCombatAction('attack',unit)||cpuAggressiveAoHSecondary().includes(origin))continue;
      for(const target of attackTargets(unit,'attack',origin)){
        const cell=target.closest('td');
        if(!target.matches('td.neutral-town')||!structureRaidQuote(cell)||
          !cpuAggressiveAoHCombatAllowed(unit,target,'attack','supply')||
          !cpuAggressiveSuperiority(target,unit,origin)||!cpuCavalryMayOccupy(unit,cell)||
          !cpuCavalryMayMove(unit,cell)||!canAnchorMoveToTile(unit,cell))continue;
        plans.push({unit,target,path:[],kind:'supply',action:'attack',rank:[0]});
      }
    }
    return cpuPick(plans,false);
  }

  // Reverse guidance allows legal detours around obstacles, rather than
  // requiring every step to reduce Manhattan distance.
  function cpuAggressiveSiegeMove(rows,slots,resource,site) {
    const plans=[];
    const vacant=slots.filter(s=>s.status==='V').map(s=>({
      ...s,guidance:cpuAggressiveApproachDistances(s.cell,0)
    }));
    for(const {unit,results} of rows){
      if(!isCombatant(unit)||cpuGarrisonLocked(unit)||cpuAggressiveSiegeHeld(unit,site))continue;
      const origin=unit.closest('td');
      for(const slot of vacant){
        const before=slot.guidance.get(origin)??Infinity;
        if(!Number.isFinite(before))continue;
        for(const route of results){
          if(!route.path.length)continue;
          // Evaluate the legal first segment rather than rejecting a usable
          // first move because a later speculative segment crosses a ring.
          const first=route.path[0];
          if(first.cell.matches(townSiteSelector)||!cpuAggressiveSiegeRoute(unit,{path:[first]}))continue;
          const after=slot.guidance.get(first.cell)??Infinity;
          if(after>=before)continue;
          plans.push({unit,path:[first],resource,
            rank:[before,after,first.ap,slot.id.charCodeAt(1),Number(unit.dataset.number)]});
        }
      }
    }
    return cpuPick(plans,false);
  }

  function cpuAggressiveGA(rows,site,resource) {
    const slots=cpuAggressiveSiegeSlots(site);
    if(slots.some(s=>s.status==='V'))return cpuAggressiveSiegeMove(rows,slots,resource,site);
    const hostile=cpuAggressiveAoHTarget(site,slots);
    if(!hostile)return null;
    const secondary=cpuAggressiveSiegeSlots(hostile.cell,site);
    if(resource==='AP'&&summerMode==='uncommitted'&&!turnStats.cpuAdvanceOnly){
      const plans=[];
      const positions=new Set(secondary.map(s=>s.cell));
      for(const {unit} of rows){
        const cell=unit.closest('td');
        if(!positions.has(cell)||orthogonalNeighbors(site).includes(cell)||
           !cpuNormalAttackPermitted(unit)||!canUseCombatAction('attack',unit)||
           !cpuUnitTargets(unit,cell).includes(hostile.unit))continue;
        const estimate=cpuCombatEstimate(unit,hostile.unit,cell,remainingAP);
        const cost=combatActions.attack.ap+estimate.supportAP;
        if(estimate.chance>0.5&&cost<=remainingAP)
          plans.push({unit,target:hostile.unit,path:[],action:'attack',kind:'aggressive-aoh',rank:[-estimate.chance]});
      }
      const attack=cpuPick(plans,false);
      if(attack)return attack;
    }
    return cpuAggressiveSiegeMove(rows,secondary,resource,site);
  }

  function cpuAggressiveAction() {
    const forcedMarching=summerMode==='forcedMarch';
    if(forcedMarching?forcedMarchPoints<=0:summerMode!=='uncommitted')return null;
    const eligible=r=>!turnStats.cpuTerritorialHeld?.has(r.unit)&&!turnStats.cpuFrontlineBlocked?.has(r.unit);
    const all=cpuRankedUnits(forcedMarching?'forcedMarch':'AP');
    const rows=all.filter(eligible);
    const combatRows=forcedMarching?rows:all.filter(r=>!turnStats.cpuFrontlineBlocked?.has(r.unit)&&(eligible(r)||cpuGarrisonLocked(r.unit)));
    const site=cpuAggressiveObjective(rows);
    const garrison=site&&cpuAggressiveMemory().objective?.kind==='garrison';
    if(garrison)cpuAggressiveAoHTarget(site);else delete cpuAggressiveMemory().aoh;
    const revenge=new Set(cpuAggressiveRevengeTargets());
    const mobile=r=>!cpuGarrisonLocked(r.unit)&&!cpuAggressiveSiegeHeld(r.unit);
    const canForcedMarch=!forcedMarching&&remainingAP>0&&controls.get(activeFaction).supply>=initialOperationSupply()&&canUseOperation('forcedMarch');
    let forcedMarchRows=null;
    const getForcedMarch=()=>forcedMarchRows??=cpuRankedUnits('forcedMarch').filter(eligible);
    function occupation(list,resource){
      const plans=[];
      for(const r of list.filter(mobile))for(const route of r.results){
        if(resource==='forcedMarch'||route.cost+combatActions.attack.ap>remainingAP||!cpuAggressiveSiegeRoute(r.unit,route))continue;
        for(const site of orthogonalNeighbors(route.cell)){
          if(!site?.matches(townSiteSelector)||!canOccupyStructure(r.unit,site))continue;
          const target=site.querySelector('.outpost-marker')??site;
          if(!attackTargets(r.unit,'attack',route.cell).includes(target))continue;
          plans.push({unit:r.unit,path:route.path,resource,site,target,action:'attack',kind:'occupy',territorial:true,
            rank:[cpuTileDistance(r.unit.closest('td'),site),route.cost+1]});
        }
      }
      return cpuPick(plans,false);
    }
    const guidanceByRadius=new Map();
    function approach(list,resource,goal,radius,exclude=new Set()){
      const plans=[];
      if(!guidanceByRadius.has(radius))guidanceByRadius.set(radius,cpuAggressiveApproachDistances(goal,radius));
      const guidance=guidanceByRadius.get(radius);
      for(const r of list.filter(mobile)){
        if(exclude.has(r.unit))continue;
        const origin=r.unit.closest('td'),before=cpuTileDistance(origin,goal);
        if(before<=radius)continue;
        const distance=guidance.get(origin)??Infinity;
        for(const route of r.results){
          if(!route.path.length||route.cell.matches(townSiteSelector))continue;
          const first=route.path[0];
          if(garrison&&(first.cell.matches(townSiteSelector)||!cpuAggressiveSiegeRoute(r.unit,{path:[first]})))continue;
          const after=guidance.get(first.cell)??Infinity;
          if(after>=distance)continue;
          plans.push({unit:r.unit,path:[first],resource,rank:[-before,after,first.ap]});
        }
      }
      return cpuPick(plans,false);
    }
    if(forcedMarching&&turnStats.cpuTerritorialForcedMarch){
      const {unit,site:destination}=turnStats.cpuTerritorialForcedMarch;
      const route=rows.find(r=>r.unit===unit&&mobile(r))?.results.find(r=>r.cell===destination&&cpuAggressiveSiegeRoute(unit,r));
      return route?.path.length?{unit,path:route.path,resource:'forcedMarch',site:destination,kind:'occupy',territorial:true,territorialForcedMarch:true}:null;
    }
    if(!forcedMarching&&!turnStats.cpuAdvanceOnly){
      const village=cpuAggressiveVillageOpportunity(rows);
      if(village){delete turnStats.cpuAggressiveCombatIntent;return village;}
      const committed=cpuAggressiveResumeCombat(combatRows);
      if(committed)return committed;
    }
    // Recover depleted Supply before starting a new tactical objective.
    if(!forcedMarching&&!turnStats.cpuAggressiveOpeningChecked&&!turnStats.cpuAdvanceOnly&&
       !turnStats.cpuAggressiveCombatIntent&&!turnStats.moved?.size&&!turnStats.attacks&&
       cpuAggressiveOpeningReplenish(controls.get(activeFaction).supply,turnStats.roll,remainingAP)){
      return {kind:'aggressive-replenish'};
    }
    const occupy=occupation(rows,forcedMarching?'forcedMarch':'AP');
    if(occupy&&(forcedMarching||!lastStandActive()))return occupy;
    const defender=garrison?battlefieldUnitAt(site):null;
    let siegePlan=null;
    if(garrison){
      if(!forcedMarching&&!turnStats.cpuAdvanceOnly&&defender){
        const assault=cpuAggressiveCombat(combatRows,t=>t===defender);if(assault)return assault;
      }
      siegePlan=cpuAggressiveGA(rows,site,forcedMarching?'forcedMarch':'AP');
      if(siegePlan?.target)return siegePlan;
    }
    if(!forcedMarching&&!turnStats.cpuAdvanceOnly){
      const retaliation=cpuAggressiveCombat(combatRows,t=>revenge.has(t)&&(!t.closest('td').matches(townSiteSelector)||cpuAggressiveGarrisonControl(t.closest('td'))));
      if(retaliation)return retaliation;
      const opportunity=cpuAggressiveCombat(combatRows,cpuAggressiveOpportunity);
      if(opportunity)return opportunity;

      if(site&&!garrison){
        const raids=[];
        for(const r of rows)for(const route of r.results){
          if(remainingAP-route.cost<combatActions.attack.ap||!canUseCombatAction('attack',r.unit)||(cpuGarrisonLocked(r.unit)&&route.path.length))continue;
          const target=attackTargets(r.unit,'attack',route.cell).find(t=>t===mainBaseAt(site));
          if(target)raids.push({unit:r.unit,target,path:route.path,action:'attack',kind:'aggressive-raid',reservedAP:combatActions.attack.ap,rank:[route.cost]});
        }
        const raid=cpuPick(raids,false);if(raid)return raid;
      }
    }
    // Do not commit to movement-only Forced March before checking legal combat.
    if(occupy)return occupy;
    if(canForcedMarch){const plan=occupation(getForcedMarch(),'forcedMarch');if(plan)return plan;}
    if(garrison){
      if(canForcedMarch){const forcedMarch=cpuAggressiveGA(getForcedMarch(),site,'forcedMarch');if(forcedMarch)return forcedMarch;}
      if(siegePlan)return siegePlan;
    }
    if(!site)return null;
    if(garrison){
      // Final siege fallback: if no ring assignment or permitted combat
      // is executable, bring only unassigned distant units into staging
      // range. Never relax AoH odds, displace a held unit or switch H just
      // because AP is exhausted. The executor ends Summer if no action.
      const slots=cpuAggressiveSiegeSlots(site);
      const hostile=cpuAggressiveAoHTarget(site,slots);
      if(!slots.some(s=>s.status==='V')&&!hostile)return null;
      const staging=approach(rows,forcedMarching?'forcedMarch':'AP',site,3);
      if(staging)return staging;
      if(canForcedMarch)return approach(getForcedMarch(),'forcedMarch',site,3);
      return null;
    }
    const reserved=new Set();
    const advance=approach(rows,forcedMarching?'forcedMarch':'AP',site,3,reserved);
    if(advance)return advance;
    if(canForcedMarch){const plan=approach(getForcedMarch(),'forcedMarch',site,3,reserved);if(plan)return plan;}
    // Once the army is concentrated, close to legal assault/raid range.
    return approach(rows,forcedMarching?'forcedMarch':'AP',site,1,reserved);
  }

  // Resume an initial Charge against the saved target; a legal Chain Charge
  // is a new engagement and must not be restricted to the defeated target.
  function cpuAggressiveCommittedCharge() {
    const options=cpuChooseCharge(cpuRankedUnits(),true,true)
      .filter(p=>cpuAggressiveAoHCombatAllowed(p.unit,p.target,'charge',null,p.path));
    const saved=chainCharge?turnStats.cpuAggressiveChainTarget:turnStats.cpuAggressiveChargeTarget;
    if(saved!=null)return cpuPick(options.filter(p=>p.target?.dataset.number===saved&&cpuAggressiveAssaultChance(p.target,-p.rank[0],'charge')),false);
    const revenge=new Set(cpuAggressiveRevengeTargets());
    return cpuPick(options.filter(p=>cpuAggressiveAssaultChance(p.target,-p.rank[0],'charge')&&(p.target.closest('td')===cpuAggressiveSiegeSite()||revenge.has(p.target)||cpuAggressiveSuperiority(p.target,p.unit,p.path.at(-1)?.cell??p.unit.closest('td')))),false);
  }
