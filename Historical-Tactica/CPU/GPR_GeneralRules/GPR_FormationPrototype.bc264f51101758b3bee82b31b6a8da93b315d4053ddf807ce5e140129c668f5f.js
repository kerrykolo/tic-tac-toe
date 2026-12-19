// GPR experimental formation doctrine. Decisions only; use authoritative engine actions.
const cpuFormationPolicy=Object.freeze({lastStandWarningVP:30,opportunityChance:.85,carefulChance:.40,carefulSupport:5,primarySize:3,secondarySize:2,minSupply:2});

function cpuFormationOpponentThreat(faction=activeFaction){
  return [...controls].some(([id,panel])=>id!==faction&&!lastStandDefeated(id)&&panel.victoryPoints>=cpuFormationPolicy.lastStandWarningVP);
}
function cpuExperimentalMemory(){
  const memory=cpuFrontlineMemory.get(activeFaction)??{anchorId:null,targetId:null};
  cpuFrontlineMemory.set(activeFaction,memory);
  return memory.formationPrototype??={groups:[]};
}
function cpuExperimentalBases(){
  const bases=[...table.querySelectorAll('.base-marker:not(.outpost-marker)')];
  const home=bases.find(b=>b.dataset.faction===activeFaction)?.closest('td');
  const enemy=bases.filter(b=>b.dataset.faction!==activeFaction&&!lastStandDefeated(b.dataset.faction))
    .map(b=>b.closest('td')).sort((a,b)=>home?cpuTileDistance(home,a)-cpuTileDistance(home,b):0)[0];
  if(!home||!enemy)return null;
  const dx=enemy.cellIndex-home.cellIndex,dy=enemy.parentElement.sectionRowIndex-home.parentElement.sectionRowIndex;
  const forward=Math.abs(dx)>=Math.abs(dy)?[0,Math.sign(dx)]:[Math.sign(dy),0];
  return {home,enemy,forward,right:[forward[1],-forward[0]]};
}
function cpuExperimentalRows(resource){
  return cpuRankedUnits(resource).filter(r=>!cpuGarrisonLocked(r.unit)&&!turnStats.cpuTerritorialHeld?.has(r.unit)&&!turnStats.cpuFrontlineBlocked?.has(r.unit));
}
function cpuExperimentalIncome(id,scoring){
  return lastStandDefeated(id)?0:(scoring.get(id)?.scoringSettlements??0)*modifiers.townVP;
}
// PFR: use current legal engine routes; a strategic guidance route never authorises a drop.
function cpuExperimentalRoute(row,goal,resource){
  if(!goal||row.unit.closest('td')===goal)return null;
  const exact=row.results.find(r=>r.cell===goal&&r.path.length);
  if(exact)return {unit:row.unit,path:exact.path,resource,distance:exact.cost,rank:[0,exact.cost]};
  const origin=row.unit.closest('td'),parents=new Map();
  const distances=movementDistances(row.unit,resource,parents,resource==='forcedMarch'?'forcedMarch':'uncommitted',true,null,null,Infinity,{anchor:row.unit,vacated:false});
  if(!distances.has(goal))return null;
  const path=cpuPath(parents,origin,goal);
  return cpuPick(row.results.filter(r=>r.path.length&&path.includes(r.cell)).map(r=>({unit:row.unit,path:r.path,resource,distance:distances.get(goal),rank:[path.length-1-path.indexOf(r.cell),r.cost]})),false);
}
// Occupation requires a paid adjacent Assault.
function cpuExperimentalOccupation(rows,resource,onlySite=null,exactOnly=false){
  const sites=[...table.querySelectorAll(townSiteSelector)].filter(c=>!c.querySelector('.unit')&&(!onlySite||c===onlySite));
  const options=[];
  for(const row of rows)for(const site of sites){
    if(!cpuCavalryMayOccupy(row.unit,site))continue;
    const token=site.querySelector('.outpost-marker')??site;
    if(resource!=='forcedMarch'){
      for(const route of row.results){
        if(remainingAP-route.cost<combatActions.attack.ap||!attackTargets(row.unit,'attack',route.cell).includes(token)||route.cell.matches(townSiteSelector)||!cpuCavalryMayMove(row.unit,site))continue;
        options.push({unit:row.unit,path:route.path,kind:structureRaidQuote(site)?.supply > 0?'supply':'occupy',site,target:token,action:'attack',rank:[route.cost+combatActions.attack.ap,0,route.cost]});
      }
      if(!exactOnly)for(const cell of orthogonalNeighbors(site)){
        if(!cell||cell.matches(townSiteSelector))continue;
        const plan=cpuExperimentalRoute(row,cell,resource);
        if(plan)options.push({...plan,site,kind:'occupy-approach',rank:[plan.distance+1,1,...plan.rank]});
      }
    }
  }
  return cpuPick(options,false);
}
function cpuExperimentalCanStartCharge(unit){
  return !winner&&!lastStandDefeated(activeFaction)&&!turnStats.cpuChargeDeclined&&controls.get(activeFaction).supply>=initialOperationSupply()&&canUseOperation('charge')&&!cpuGarrisonLocked(unit)&&!isFlanked(unit)&&!isEncircled(unit);
}
function cpuExperimentalCombat(rows,mode,alreadyActive=false,objective=null){
  const options=[];
  for(const row of rows){
    const unit=row.unit;
    if(alreadyActive&&unit!==chargeUnit)continue;
    for(const action of alreadyActive?['charge']:['attack','charge']){
      if(action==='charge'&&!alreadyActive&&!cpuExperimentalCanStartCharge(unit))continue;
      if(action==='attack'&&!cpuNormalAttackPermitted(unit))continue;
      const routes=action==='charge'?cpuRoutes(unit,'charge').results:row.results;
      for(const route of routes){
        const ap=remainingAP-route.cost;
        if(ap<(action==='attack'?combatActions.attack.ap:0)||action==='charge'&&route.cell.matches(townSiteSelector))continue;
        for(const target of cpuUnitTargets(unit,route.cell,action)){
          const garrison=target.closest('td').matches(townSiteSelector);
          if(objective&&target.closest('td')!==objective)continue;
          if(mode==='careful'&&route.path.length&&!alreadyActive&&!cpuExperimentalSupportedPosition(unit,route.cell))continue;
          if((mode==='garrison')!==garrison||action==='charge'&&(garrison||!cpuCavalryMayOccupy(unit,target.closest('td'))))continue;
          const e=cpuExperimentalEstimate(unit,target,route.cell,ap,action,mode);
          const qualifies=mode==='opportunity'?e.chance>=cpuFormationPolicy.opportunityChance:mode==='careful'?e.chance>=cpuFormationPolicy.carefulChance&&e.supportDice>=cpuFormationPolicy.carefulSupport:cpuAttackAllowed(action,e.chance,e.supportAP,true);
          if(qualifies)options.push({unit,target,path:route.path,action,rank:[-e.chance,route.cost]});
        }
      }
    }
  }
  return cpuPick(options,false);
}
function cpuExperimentalSupportedPosition(unit,cell){
  const group=cpuExperimentalMemory().groups.find(g=>g.ids.includes(unit.dataset.number));
  return Boolean(group&&group.ids.some(id=>id!==unit.dataset.number&&cpuFindUnit(id)?.closest('td')&&cpuTileDistance(cpuFindUnit(id).closest('td'),cell)<=1));
}
// HTL: persistent IDs in the existing match-scoped CPU memory; no live DOM in groups.
function cpuExperimentalGroups(rows,bases){
  const state=cpuExperimentalMemory(),byId=new Map(rows.map(r=>[r.unit.dataset.number,r]));
  const available=new Set(byId.keys()),groups=[];
  const rank=id=>cpuTileDistance(byId.get(id).unit.closest('td'),bases.enemy);
  const ordered=()=>[...available].sort((a,b)=>rank(a)-rank(b)||String(a).localeCompare(String(b),undefined,{numeric:true}));
  for(let i=0;available.size>=(i===0?3:2);i++){
    const size=i===0?cpuFormationPolicy.primarySize:cpuFormationPolicy.secondarySize,old=state.groups[i];
    const ids=old?.ids?.length===size&&old.ids.every(id=>available.has(id))?[...old.ids]:null;
    let members=ids;
    if(!members){
      const anchor=ordered()[0],origin=byId.get(anchor).unit.closest('td');
      members=[anchor,...ordered().filter(id=>id!==anchor).sort((a,b)=>cpuTileDistance(byId.get(a).unit.closest('td'),origin)-cpuTileDistance(byId.get(b).unit.closest('td'),origin)).slice(0,size-1)];
    }
    members.forEach(id=>available.delete(id));
    const group={ids:members,goal:ids?old.goal??null:null,side:ids?old.side??1:1,objective:ids?old.objective??null:null};
    groups.push(group);
  }
  state.groups=groups;
  return {groups,byId,unassigned:[...available]};
}
function cpuExperimentalSlots(group,byId,bases){
  const a=byId.get(group.ids[0]).unit.closest('td');
  const centre=group.goal?table.rows[group.goal[0]]?.cells[group.goal[1]]:a;
  if(!centre)return [];
  const [dr,dc]=bases.right;
  const slot=n=>cpuOffset(centre,n*dr,n*dc);
  const offsets=group.ids.length===3?[0,-1,1]:[0,group.side];
  return offsets.map(slot);
}
function cpuExperimentalFormationStep(formation,bases,resource){
  const {groups,byId}=formation;
  for(const group of groups){
    let slots=cpuExperimentalSlots(group,byId,bases);
    // HTL Forced March completes the line with U3 only. U1/U2 and terrain recovery use AP.
    if(resource==='forcedMarch'){
      if(group.ids.length!==3||slots.length!==3||slots.some(c=>!c||c.classList.contains('river')||c.matches(townSiteSelector))||
        !group.ids.slice(0,2).every((id,i)=>byId.get(id).unit.closest('td')===slots[i]))continue;
      const plan=cpuExperimentalRoute(byId.get(group.ids[2]),slots[2],resource);
      if(plan)return {...plan,htlForcedMarch:{id:group.ids[2],goal:[slots[2].parentElement.sectionRowIndex,slots[2].cellIndex]}};
      continue;
    }
    if(group.ids.length===2&&!group.goal&&(!slots[1]||slots[1].classList.contains('river')||slots[1].matches(townSiteSelector))){
      group.side=-group.side;slots=cpuExperimentalSlots(group,byId,bases);
    }
    if(slots.length!==group.ids.length||slots.some(c=>!c||c.classList.contains('river')||c.matches(townSiteSelector))){
      const anchor=byId.get(group.ids[0]).unit.closest('td');
      const centres=[...table.querySelectorAll('td[data-terrain]')].filter(cell=>cpuExperimentalGeometry(group,cell,bases,byId,true)).sort((a,b)=>cpuTileDistance(anchor,a)-cpuTileDistance(anchor,b));
      let recovered=false;
      for(const centre of centres){
        group.goal=[centre.parentElement.sectionRowIndex,centre.cellIndex];
        slots=cpuExperimentalSlots(group,byId,bases);
        if(group.ids.every((id,i)=>byId.get(id).unit.closest('td')===slots[i]||cpuExperimentalRoute(byId.get(id),slots[i],resource))){recovered=true;break;}
      }
      if(!recovered){group.goal=null;continue;}
    }
    const ready=group.ids.every((id,i)=>byId.get(id).unit.closest('td')===slots[i]);
    if(ready){group.goal=null;continue;}
    const plans=group.ids.map((id,i)=>cpuExperimentalRoute(byId.get(id),slots[i],resource)).filter(Boolean);
    const plan=cpuPick(plans,false);
    if(plan)return plan;
  }
  return null;
}
function cpuExperimentalGeometry(group,centre,bases,byId,live=false){
  if(!centre)return false;
  const [dr,dc]=bases.right;
  const slots=(group.ids.length===3?[0,-1,1]:[0,group.side]).map(n=>cpuOffset(centre,n*dr,n*dc));
  return slots.every((cell,i)=>cell?.dataset.terrain&&!cell.classList.contains('river')&&!cell.matches(townSiteSelector)&&canEnterBase(cell,activeFaction)&&(!live||emptyCell(cell,activeFaction)||group.ids.some(id=>byId.get(id).unit.closest('td')===cell))&&cpuCavalryMayOccupy(byId.get(group.ids[i]).unit,cell));
}
// ATL structural guidance allows detours around impassable formation slots.
// It does not move units: each real segment is rechecked by PFR and drop.
function cpuExperimentalFormationCentre(group,byId,bases,target){
  const origin=byId.get(group.ids[0]).unit.closest('td'),queue=[origin],parents=new Map([[origin,null]]);
  let best=origin;
  for(let i=0;i<queue.length;i++){
    const cell=queue[i];
    if(cpuTileDistance(cell,target)<cpuTileDistance(best,target))best=cell;
    if(cpuTileDistance(best,target)<=1)break;
    for(const next of orthogonalNeighbors(cell)){
      if(!next||parents.has(next)||!cpuExperimentalGeometry(group,next,bases,byId,cell===origin))continue;
      parents.set(next,cell);queue.push(next);
    }
  }
  const path=cpuPath(parents,origin,best);
  return path[0]??null;
}
function cpuExperimentalAdvance(formation,bases,resource,objective,onlyGroup=null){
  const {groups,byId,unassigned}=formation;
  for(const group of groups){
    if(group.goal||onlyGroup&&group!==onlyGroup)continue;
    const slots=cpuExperimentalSlots(group,byId,bases);
    if(!slots.every((c,i)=>c&&byId.get(group.ids[i]).unit.closest('td')===c))continue;
    const target=objective??bases.enemy,centre=cpuExperimentalFormationCentre(group,byId,bases,target);
    if(!centre)continue;
    group.goal=[centre.parentElement.sectionRowIndex,centre.cellIndex];
    const plan=cpuExperimentalFormationStep({groups:[group],byId},bases,resource);
    if(plan)return plan;
    group.goal=null;
  }
  if(onlyGroup)return null;
  // One residual unit or a reduced army follows the nearest legal objective.
  const options=unassigned.map(id=>byId.get(id)).flatMap(row=>row.results.filter(r=>r.path.length&&(row.guidance.get(r.cell)??Infinity)<(row.guidance.get(row.unit.closest('td'))??Infinity)).map(r=>({unit:row.unit,path:r.path,resource,rank:[row.guidance.get(r.cell),r.cost]})));
  return cpuPick(options,false);
}
// Management allocates territorial targets to existing HTLs; only the
// final occupying member leaves the formation. Reassignment is handled by HTL.
function cpuExperimentalTerritorial(formation,bases,resource){
  const {groups,byId}=formation,options=[];
  const sites=[...table.querySelectorAll(townSiteSelector)].filter(c=>!c.querySelector('.unit'));
  for(const group of groups)for(const site of sites){
    const members=group.ids.map(id=>byId.get(id)),eligible=members.filter(r=>cpuCavalryMayOccupy(r.unit,site));
    if(!eligible.length)continue;
    const distance=Math.min(...eligible.map(r=>cpuTileDistance(r.unit.closest('td'),site)));
    options.push({group,site,members,rank:[distance]});
  }
  options.sort((a,b)=>a.rank[0]-b.rank[0]);
  for(const {group,site,members} of options){
    const occ=cpuExperimentalOccupation(members,resource,site,true);
    if(occ)return occ;
    const move=cpuExperimentalAdvance(formation,bases,resource,site,group);
    if(move){group.objective=[site.parentElement.sectionRowIndex,site.cellIndex];return move;}
  }
  return cpuExperimentalOccupation(formation.unassigned.map(id=>byId.get(id)),resource);
}
function cpuExperimentalDefenceTarget(rows){
  const sites=[...table.querySelectorAll(townSiteSelector)].filter(c=>battlefieldUnitAt(c)?.dataset.faction===activeFaction);
  const enemies=[...table.querySelectorAll('td > .unit')].filter(u=>isCombatant(u)&&u.dataset.faction!==activeFaction);
  return sites.filter(site=>enemies.some(u=>cpuTileDistance(u.closest('td'),site)<=2)&&!rows.some(r=>cpuTileDistance(r.unit.closest('td'),site)<=1))[0]??null;
}
function cpuExperimentalAction(){
  const forcedMarching=summerMode==='forcedMarch';
  if(winner||lastStandDefeated(activeFaction))return null;
  if(!forcedMarching)delete turnStats.cpuExperimentalCombatMode;
  if(forcedMarching&&forcedMarchPoints<=0||!forcedMarching&&summerMode!=='uncommitted')return null;
  const resource=forcedMarching?'forcedMarch':'AP',rows=cpuExperimentalRows(resource),bases=cpuExperimentalBases();
  // A committed HTL Forced March cannot transfer leftover movement to another unit or objective.
  if(forcedMarching&&turnStats.cpuExperimentalHTLForcedMarch){
    const {id,goal}=turnStats.cpuExperimentalHTLForcedMarch,byId=new Map(rows.map(r=>[r.unit.dataset.number,r]));
    const group=cpuExperimentalMemory().groups.find(g=>g.ids[2]===id);
    if(!bases||!group||!group.ids.every(member=>byId.has(member)))return null;
    const plan=cpuExperimentalFormationStep({groups:[group],byId},bases,resource);
    return plan?.htlForcedMarch?.id===id&&plan.htlForcedMarch.goal.every((n,i)=>n===goal[i])?plan:null;
  }
  const scoring=settlementScoring(),income=cpuExperimentalIncome(activeFaction,scoring);
  const enemies=[...table.querySelectorAll(townSiteSelector)].filter(c=>{const u=battlefieldUnitAt(c);return isCombatant(u)&&u.dataset.faction!==activeFaction;});
  const objective=bases?enemies.sort((a,b)=>cpuTileDistance(bases.home,a)-cpuTileDistance(bases.home,b))[0]:null;
  // MER takes precedence; an occupied target becomes an assault objective.
  if(income<1&&modifiers.townVP>0){
    const occ=cpuExperimentalOccupation(rows,resource);
    if(occ)return occ;
    if(!forcedMarching&&cpuCanStartForcedMarch()){const plan=cpuExperimentalOccupation(cpuExperimentalRows('forcedMarch'),'forcedMarch');if(plan)return plan;}
  }
  // Complete a previous GA's occupation even if the kill exhausted AP.
  const state=cpuExperimentalMemory(),pending=state.pendingOccupation;
  if(pending){
    const site=table.rows[pending[0]]?.cells[pending[1]];
    if(!site||battlefieldUnitAt(site))delete state.pendingOccupation;
    else{
      const occ=cpuExperimentalOccupation(rows,resource,site);if(occ)return occ;
    }
  }
  if(!forcedMarching&&!turnStats.cpuAdvanceOnly){
    const oa=cpuExperimentalCombat(rows,'opportunity');if(oa){turnStats.cpuExperimentalCombatMode='opportunity';return oa;}
  }
  if(!bases){if(forcedMarching)return null;const ga=cpuExperimentalCombat(rows,'garrison');if(ga)turnStats.cpuExperimentalCombatMode='garrison';return ga;}
  let formation=cpuExperimentalGroups(rows,bases);
  if(!forcedMarching&&cpuCanStartForcedMarch()){
    const forcedMarchRows=cpuExperimentalRows('forcedMarch'),forcedMarchFormation=cpuExperimentalGroups(forcedMarchRows,bases);
    const plan=cpuExperimentalFormationStep(forcedMarchFormation,bases,'forcedMarch');if(plan)return plan;
    formation=cpuExperimentalGroups(rows,bases);
  }
  const assembly=cpuExperimentalFormationStep(formation,bases,resource);
  if(assembly)return assembly;
  if(!forcedMarching&&!turnStats.cpuAdvanceOnly){
    const readyIds=new Set(formation.groups.filter(g=>cpuExperimentalSlots(g,formation.byId,bases).every((c,i)=>c===formation.byId.get(g.ids[i]).unit.closest('td'))).flatMap(g=>g.ids));
    const ready=rows.filter(r=>readyIds.has(r.unit.dataset.number));
    const ga=cpuExperimentalCombat(ready,'garrison',false,income<1?objective:null)??(ready.length<1&&rows.length<3?cpuExperimentalCombat(rows,'garrison',false,income<1?objective:null):null);if(ga){turnStats.cpuExperimentalCombatMode='garrison';return ga;}
    const ca=cpuExperimentalCombat(ready,'careful');if(ca){turnStats.cpuExperimentalCombatMode='careful';return ca;}
  }
  // Management: supply first when depleted, then territorial deficit, then advance.
  const supply=controls.get(activeFaction).supply;
  if(!forcedMarching&&!lastStandActive()&&supply<cpuFormationPolicy.minSupply){
    const village=cpuTerritorialAction(rows,'supply');if(village)return village;
    const barter=cpuMerchantAction(true);if(barter)return barter;
    if(cpuShouldReplenish(supply,turnStats.roll,remainingAP))return null;
  }
  const opponent=Math.max(0,...[...controls.keys()].filter(id=>id!==activeFaction&&!lastStandDefeated(id)).map(id=>cpuExperimentalIncome(id,scoring)));
  if(income<=opponent){const occ=cpuExperimentalTerritorial(formation,bases,resource);if(occ)return occ;}
  const defensive=cpuExperimentalDefenceTarget(rows),target=income<1&&objective?objective:defensive??objective;
  if(!forcedMarching&&cpuCanStartForcedMarch()){
    const mr=cpuExperimentalRows('forcedMarch'),mf=cpuExperimentalGroups(mr,bases);
    const advance=cpuExperimentalAdvance(mf,bases,'forcedMarch',target);if(advance)return advance;
  }
  const advance=cpuExperimentalAdvance(formation,bases,resource,target);if(advance)return advance;
  if(!forcedMarching&&!lastStandActive()){const merchant=cpuMerchantAction(true);if(merchant)return merchant;}
  return cpuCavalryAction(rows,resource);
}

 // Live recheck: the experimental profile preserves the decision category
 // across action execution and restoration. Chain Charge never reuses OA/CA thresholds.
function cpuExperimentalNaturalCA(combat){
  return combat.committedSupport>=cpuFormationPolicy.carefulSupport&&exactKillChance(combat)>=cpuFormationPolicy.carefulChance;
}
function cpuExperimentalNaturalPreference(mode=turnStats.cpuExperimentalCombatMode){
  return mode==='careful'&&!chainCharge&&!cpuEndgameEnabled(activeFaction)?cpuExperimentalNaturalCA:null;
}
function cpuExperimentalEstimate(unit,target,cell,ap,action,mode=turnStats.cpuExperimentalCombatMode,pendingFollowup=false){
  const result=cpuCombatEstimate(unit,target,cell,ap,action,pendingFollowup?null:cpuExperimentalNaturalPreference(mode),pendingFollowup);
  return {...result,supportDice:result.supportAP};
}
function cpuExperimentalPrepareCombatSupport(){
  cpuPrepareCombatSupport(cpuExperimentalNaturalPreference());
}
function cpuExperimentalCombatAllowed(action,chance,support,garrison,cavalry,totalSupport=support){
  if(action==='charge'&&chainCharge)return true;
  if(cpuEndgameEnabled(activeFaction))return cpuAttackAllowed(action,chance,support,garrison,cavalry);
  const mode=turnStats.cpuExperimentalCombatMode;
  if(mode==='opportunity')return !garrison&&chance>=cpuFormationPolicy.opportunityChance;
  if(mode==='careful')return !garrison&&chance>=cpuFormationPolicy.carefulChance&&totalSupport>=cpuFormationPolicy.carefulSupport;
  return cpuAttackAllowed(action,chance,support,garrison,cavalry);
}
function cpuExperimentalChainPlan(){
  const unit=chargeUnit;
  if(winner||lastStandDefeated(activeFaction)||!unit?.isConnected||cpuGarrisonLocked(unit))return null;
  if((awaitingChainChoice||pendingAdvance)&&!canBuyChainCharge(unit))return null;
  const routes=cpuRoutes(unit,'charge').results,options=[];
  for(const route of routes){
    if(route.cell.matches(townSiteSelector))continue;
    const ap=remainingAP-route.cost;if(ap<0)continue;
    for(const target of cpuUnitTargets(unit,route.cell,'charge')){
      if(target.closest('td').matches(townSiteSelector)||!cpuCavalryMayOccupy(unit,target.closest('td')))continue;
      // Before the first kill's advance is resolved, the follow-up is not yet paid.
      const pendingFollowup=Boolean(awaitingChainChoice||(pendingAdvance?.action==='charge'&&!chainCharge));
      const estimate=cpuExperimentalEstimate(unit,target,route.cell,ap,'charge','chain',pendingFollowup);
      options.push({unit,target,path:route.path,action:'charge',rank:[-estimate.chance,route.cost]});
    }
  }
  const attack=cpuPick(options,false);if(attack)return attack;
  // Movement-only follow-up is also legal. Spend the allowance productively;
  // prefer HTL improvement, then enemy approach, then minimum legal cost.
  const guidance=cpuApproachDistances(unit);
  return cpuPick(routes.filter(r=>r.path.length&&!r.cell.matches(townSiteSelector)).map(r=>({unit,path:r.path,resource:'AP',action:'charge',rank:[guidance.get(r.cell)??Infinity,r.cost]})),false);
}
function cpuExperimentalMarkOccupation(site){
  if(site?.matches(townSiteSelector))cpuExperimentalMemory().pendingOccupation=[site.parentElement.sectionRowIndex,site.cellIndex];
}
function cpuExperimentalFreeAdvance(resolved){
  const unit=resolved.attacker,origin=unit.closest('td'),bases=cpuExperimentalBases();
  if(winner||lastStandDefeated(activeFaction)||!origin||cpuGarrisonLocked(unit))return null;
  const budget=movementBudget(resolved.resource,unit);
  const legal=[...movementDistances(unit,resolved.resource)].filter(([cell,cost])=>cost>0&&cost<=budget&&emptyCell(cell,unit.dataset.faction)&&cpuCavalryMayOccupy(unit,cell)&&canAnchorMoveToTile(unit,cell,resolved.resource)&&(resolved.resource==='charge-reposition'||cpuCavalryMayMove(unit,cell)));
  // OCC after a garrison kill takes precedence over optional formation repair.
  const site=resolved.defeatedCell;
  if(site?.matches(townSiteSelector)&&legal.some(([cell])=>cell===site))return site;
  if(!bases)return null;
  const state=cpuExperimentalMemory();
  if(!state.groups.length)cpuExperimentalGroups(cpuExperimentalRows('AP'),bases);
  const group=state.groups.find(g=>g.ids.includes(unit.dataset.number));
  if(!group)return null;
  const members=group.ids.map(id=>cpuFindUnit(id));
  if(members.some(u=>!u))return null;
  const [dr,dc]=bases.right,offsets=members.length===3?[0,-1,1]:[0,group.side];
  const alignment=cell=>{
    const positions=members.map(u=>u===unit?cell:u.closest('td'));
    const centre=group.goal?table.rows[group.goal[0]]?.cells[group.goal[1]]:positions[0];
    if(!centre)return Infinity;
    const slots=offsets.map(n=>cpuOffset(centre,n*dr,n*dc));
    if(slots.some(c=>!c||c.classList.contains('river')||c.matches(townSiteSelector)))return Infinity;
    return slots.reduce((total,slot,i)=>total+cpuTileDistance(slot,positions[i]),0);
  };
  const before=alignment(origin);
  return cpuPick(legal.filter(([cell])=>alignment(cell)<before).map(([cell,cost])=>({cell,rank:[alignment(cell),cost]})),false)?.cell??null;
}

 // Actual Last Stand only; preparation warning retains ordinary EGR.
function cpuExperimentalLastStandAction(){
  if(winner||lastStandDefeated(activeFaction)||!lastStandActive(activeFaction))return null;
  const forcedMarching=summerMode==='forcedMarch';
  if(forcedMarching?forcedMarchPoints<=0:summerMode!=='uncommitted')return null;
  const eligible=row=>!turnStats.cpuTerritorialHeld?.has(row.unit)&&!turnStats.cpuFrontlineBlocked?.has(row.unit);
  if(!forcedMarching&&!turnStats.cpuAdvanceOnly){
    const rows=cpuRankedUnits('AP').filter(eligible);
    const combat=cpuBestCombat(rows,true).best;if(combat)return combat;
    const assault=cpuExperimentalCombat(rows,'garrison');if(assault)return assault;
    const raids=[];
    for(const row of rows)for(const route of row.results){
      if(remainingAP-route.cost<combatActions.attack.ap)continue;
      for(const target of attackTargets(row.unit,'attack',route.cell)){
        if(target.classList.contains('base-marker'))raids.push({unit:row.unit,target,path:route.path,action:'attack',kind:'endgame-raid',rank:[route.cost]});
      }
    }
    const raid=cpuPick(raids,false);if(raid)return raid;
  }
  const approach=resource=>{
    const options=[];
    for(const row of cpuRankedUnits(resource).filter(eligible)){
      if(cpuGarrisonLocked(row.unit))continue;
      const origin=row.unit.closest('td'),base=cpuApproachDistances(row.unit,true),field=row.guidance;
      const distance=c=>Math.min(field.get(c)??Infinity,base.get(c)??Infinity);
      for(const route of row.results)if(route.path.length&&distance(route.cell)<distance(origin))options.push({unit:row.unit,path:route.path,resource,rank:[distance(route.cell),route.cost]});
    }
    return cpuPick(options,false);
  };
  if(forcedMarching)return approach('forcedMarch');
  if(cpuCanStartForcedMarch()){const forcedMarch=approach('forcedMarch');if(forcedMarch)return forcedMarch;}
  return approach('AP');
}
