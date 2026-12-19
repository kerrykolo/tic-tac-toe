// ======================================================
// GPR.PersistentAnchor
// ======================================================
// Existing CPU functions; shared classic-script game state.
// Function bodies preserved during structural relocation.
// ======================================================

  function cpuObserveGarrison(unit) {
    if (!isCombatant(unit)) return;
    const id=unit.dataset.number;
    if(!id||cpuSeenGarrisons.has(id))return;
    cpuSeenGarrisons.add(id);
    for(const faction of controls.keys()){
      if(faction===unit.dataset.faction||!isCpuFaction(faction))continue;
      const pending=cpuPendingGarrisons.get(faction)??new Set();
      pending.add(id);cpuPendingGarrisons.set(faction,pending);
    }
  }

  function cpuBeginAnchorTurn() {
    for(const unit of table.querySelectorAll('td > .unit'))if(unit.closest('td').matches(townSiteSelector))cpuObserveGarrison(unit);
    if(!isCpuFaction(activeFaction))return;
    turnStats.cpuGarrisonResponseCandidates=[...(cpuPendingGarrisons.get(activeFaction)??[])];
    cpuPendingGarrisons.delete(activeFaction);
  }

  // Real engine distances to open attack-adjacent squares. Use AP-weighted
  // distance consistently, irrespective of whether this turn commits Forced March.
  function cpuFrontlineGoalDistances(unit) {
    return movementDistances(unit,'AP',null,'uncommitted',true,cell=>!cell.matches(townSiteSelector)&&cpuCavalryMayMove(unit,cell)&&cpuCavalryMayOccupy(unit,cell));
  }

  function cpuFrontlineTargetDistance(unit,target,distances=cpuFrontlineGoalDistances(unit)) {
    if(!target||!table.contains(target)||target.dataset.faction===unit.dataset.faction)return Infinity;
    const origin=unit.closest('td');
    return Math.min(Infinity,...orthogonalNeighbors(target.closest('td')).filter(cell=>cell&&(cell===origin||!cell.matches(townSiteSelector)&&emptyCell(cell,unit.dataset.faction))).map(cell=>distances.get(cell)??Infinity));
  }

  function cpuFrontlineDistanceAfter(unit,cell,target) {
    const origin=unit.closest('td');
    if(!cell||cell===origin||!emptyCell(cell,unit.dataset.faction)||cell.matches(townSiteSelector))return Infinity;
    const sibling=unit.nextSibling;
    // Synchronous, read-only simulation; no movement payment, event or save.
    try{cell.append(unit);return cpuFrontlineTargetDistance(unit,target);}
    finally{origin.insertBefore(unit,sibling);}
  }

  function cpuUpdateFrontlineTarget(anchor,assault=null) {
    if(!anchor)return null;
    const memory=cpuFrontlineMemory.get(activeFaction);
    if(!memory)return null;
    const active=cpuResponseTarget(memory);
    if(active&&(turnStats.cpuGarrisonResponseChecked||!turnStats.cpuGarrisonResponseCandidates?.length))return active;
    const enemies=cpuFrontlineEnemies(),distances=cpuFrontlineGoalDistances(anchor);
    const distance=enemy=>cpuFrontlineTargetDistance(anchor,enemy,distances);
    const ranked=pool=>pool.map(enemy=>({enemy,d:distance(enemy),tie:Math.random()})).filter(x=>Number.isFinite(x.d)).sort((a,b)=>a.d-b.d||a.tie-b.tie)[0]?.enemy??null;
    // Resolve once, when a real anchor has been elected. Several simultaneous
    // first occupations share one non-stacking response; choose the closest.
    if(!turnStats.cpuGarrisonResponseChecked){
      turnStats.cpuGarrisonResponseChecked=true;
      const ids=turnStats.cpuGarrisonResponseCandidates??[];
      const candidates=enemies.filter(u=>ids.includes(u.dataset.number)&&u.closest('td').matches(townSiteSelector));
      // A blocked incumbent must not hide the trigger from its successor.
      const response=ranked(candidates)??candidates[0];
      if(response){
        turnStats.cpuGarrisonResponseId=response.dataset.number;memory.targetId=response.dataset.number;
        memory.responseStage=RESPONSE_APPROACH;
        memory.responseSite=cpuCellKey(response.closest('td'));
        cpuFormationAssessments.delete(memory);
        delete turnStats.cpuCohesionForcedMarchPlan;delete turnStats.cpuAssaultForcedMarchPlan;
        appendTurnEvent('CPU · Garrison Response: U1 targets unit '+response.dataset.number+'; up to 5 tiles this turn.');
      }
    }
    const response=cpuResponseTarget(memory);
    if(response)return response;
    const assaultUnit=assault&&battlefieldUnitAt(assault);
    if(assaultUnit&&enemies.includes(assaultUnit)&&Number.isFinite(distance(assaultUnit))){memory.targetId=assaultUnit.dataset.number;return assaultUnit;}
    const retained=cpuFindUnit(memory.targetId);
    if(retained&&enemies.includes(retained)&&Number.isFinite(distance(retained)))return retained;
    const next=ranked(enemies);memory.targetId=next?.dataset.number??null;return next;
  }

  function cpuFrontlineEnemies() {
    return [...table.querySelectorAll('.unit')].filter(unit=>unit.dataset.faction!==activeFaction&&!mainBaseAt(unit.closest('td'))&&!unit.closest('td').dataset.safeHaven);
  }

  const RESPONSE_APPROACH=1, RESPONSE_GATHER=2, RESPONSE_FINAL_APPROACH=3,
    RESPONSE_FINAL_GATHER=4, RESPONSE_ASSAULT=5;

  function cpuResponseTarget(memory=cpuFrontlineMemory.get(activeFaction)){
    if(!memory?.responseStage)return null;
    const target=cpuFindUnit(memory.targetId);
    const site=target?.closest('td');
    return isCombatant(target)&&target.dataset.faction!==activeFaction&&site.matches(townSiteSelector)&&
      (!memory.responseSite||memory.responseSite===cpuCellKey(site))?target:null;
  }

  // Only committed positions advance these gates. Once released, wings
  // can deploy for assault without being recalled by the next decision.
  function cpuAdvanceResponse(memory,group,target,changed){
    const [anchor,...wings]=group;
    if(!anchor)return;
    const centre=anchor.closest('td'),distance=cpuTileDistance(centre,target.closest('td'));
    const gathered=gap=>wings.every(u=>u&&cpuFrontlineGap(centre,u.closest('td'))<=gap);
    let stage=memory.responseStage;
    if(stage===RESPONSE_ASSAULT&&!changed&&distance===1)return;
    if(stage===RESPONSE_ASSAULT)stage=RESPONSE_FINAL_GATHER;
    if(stage===RESPONSE_APPROACH&&distance<=2)stage=RESPONSE_GATHER;
    if(stage===RESPONSE_GATHER&&distance<=2&&gathered(1))stage=RESPONSE_FINAL_APPROACH;
    if(stage===RESPONSE_FINAL_APPROACH&&distance>1&&!gathered(1))stage=RESPONSE_GATHER;
    if(stage===RESPONSE_FINAL_APPROACH&&distance===1)stage=RESPONSE_FINAL_GATHER;
    if(stage===RESPONSE_FINAL_GATHER&&distance===1&&gathered(0))stage=RESPONSE_ASSAULT;
    memory.responseStage=stage;
  }

  function updateFrontlineFormation(all){
    const memory=cpuFrontlineMemory.get(activeFaction)??{anchorId:null,targetId:null};
    cpuFrontlineMemory.set(activeFaction,memory);
    const existing=turnStats.cpuFrontlineUnits??[];
    memory.memberIds??=existing.length?existing.map(u=>u?.dataset.number??null):[memory.anchorId];
    const previousIds=memory.memberIds;
    const previous=memory.anchorId,old=cpuFindUnit(previous)??existing[0];
    let target=cpuResponseTarget(memory);
    if(memory.responseStage&&!target){
      delete memory.responseStage;delete memory.responseSite;
      delete turnStats.cpuGarrisonResponseId;
      delete turnStats.cpuCohesionForcedMarchPlan;delete turnStats.cpuAssaultForcedMarchPlan;
      memory.targetId=null;
    }
    let group;
    if(!target){
      const retained=memory.memberIds.map(cpuFindUnit).filter(u=>canUnitJoinFormation(u,'frontline'));
      if(retained.length<cpuGpr.advanceUnits){
        const ranked=rankUnitsByDistanceToEnemy(all,Infinity);
        group=[...new Set([...retained,...ranked])].slice(0,cpuGpr.advanceUnits);
      }else group=retained.slice(0,cpuGpr.advanceUnits);
      if(group[0]){
        memory.memberIds=group.map(u=>u.dataset.number);
        cpuUpdateFrontlineTarget(group[0]);
      }
    }else if(!turnStats.cpuGarrisonResponseChecked){
      const observer=cpuFindUnit(previous)??all.find(row=>canUnitJoinFormation(row.unit,'frontline'))?.unit;
      if(observer)cpuUpdateFrontlineTarget(observer);
    }
    target=cpuResponseTarget(memory);
    if(target)group=cpuAssessFormation(memory,[...table.querySelectorAll('td > .unit')],target);
    const ids=group.map(u=>u?.dataset.number??null);
    const changed=ids.some((id,i)=>id!==previousIds[i])||ids.length!==previousIds.length;
    const anchor=group[0];
    if(previous&&previous!==ids[0]&&anchor){
      turnStats.cpuReplacementAnchor=anchor;
      turnStats.cpuReplacementAnchorAllowance=old&&table.contains(old)?getReplacementAnchorAllowance(old,anchor):cpuGpr.replacementAnchorMin;
      appendTurnEvent('CPU · Anchor '+previous+' replaced by unit '+ids[0]+' (prior movement deducted).');
    }else if(!anchor){delete turnStats.cpuReplacementAnchor;delete turnStats.cpuReplacementAnchorAllowance;}
    if(changed||previous!==ids[0]){
      delete turnStats.cpuCohesionForcedMarchPlan;
      delete turnStats.cpuAssaultForcedMarchPlan;
    }
    memory.anchorId=ids[0]??null;
    memory.memberIds=ids;
    turnStats.cpuFrontlineUnits=group;
    if(target)cpuAdvanceResponse(memory,group,target,changed);
    return group;
  }
