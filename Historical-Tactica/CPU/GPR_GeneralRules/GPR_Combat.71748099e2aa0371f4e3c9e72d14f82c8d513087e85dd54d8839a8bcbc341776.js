// ======================================================
// GPR.Combat
// ======================================================
// Existing CPU functions; shared classic-script game state.
// Function bodies preserved during structural relocation.
// ======================================================

  // At the start of operations, an adjacent frontline unit can wait for
  // two nearby allies. Reserve at least one AP for the attack and never
  // repeat this preparation, even after restoring a saved turn.
  function cpuSupportAdvance(ranked) {
    if (turnStats.cpuSupportQueue===undefined) {
      const [first,...rest]=ranked;
      const candidates=rest.slice(0,cpuGpr.supportUnits);
      const adjacent=first&&cpuUnitTargets(first.unit).some(target=>
        cpuTileDistance(first.unit.closest('td'),target.closest('td'))===1);
      const equal=candidates.length>0&&candidates.every(row=>row.nearest===first.nearest);
      turnStats.cpuSupportAttackOnly=Boolean(adjacent&&candidates.length&&!equal);
      turnStats.cpuSupportQueue=turnStats.cpuSupportAttackOnly?candidates.map(row=>row.unit):[];
    }
    const queue=turnStats.cpuSupportQueue;
    while(queue.length&&remainingAP>combatActions.attack.ap){
      const row=ranked.find(entry=>entry.unit===queue[0]);
      if(row){
        const from=row.guidance.get(row.unit.closest('td'))??Infinity;
        const options=[];
        for(const route of row.results){
          const path=route.path;
          if(!path.length||path.length>cpuGpr.supportDistance||path.some(step=>step.through.length||step.ap!==1)||route.cost>remainingAP-combatActions.attack.ap)continue;
          const to=row.guidance.get(route.cell);
          if(to===undefined||to>=from)continue;
          options.push({unit:row.unit,path,support:true,rank:[to,route.cost]});
        }
        const action=cpuPick(options);
        if(action)return action;
      }
      queue.shift();
    }
    queue.length=0;
    return null;
  }

  // Prefer occupying the defeated unit's tile. For ranged attacks or
  // occupied/impassable targets, use any legal one-tile forward advance.
  // The normal advance handler owns movement, recording and AP accounting.
  function cpuFreeAdvance(resolved) {
    const unit=resolved.attacker,origin=unit.closest('td');
    if((resolved.resource==='advance'&&!cpuGpr.freeAdvance)||!['advance','charge-reposition'].includes(resolved.resource)||!origin||origin.matches(townSiteSelector)||(resolved.resource==='advance'&&cpuIsHoplite(unit)))return null;
    const legal=[...movementDistances(unit,resolved.resource)].filter(([cell,cost])=>
      cost===1&&canAnchorMoveToTile(unit,cell,resolved.resource)&&emptyCell(cell,unit.dataset.faction)&&cpuCavalryMayOccupy(unit,cell)&&cpuTileDistance(origin,cell)===1&&(resolved.resource==='charge-reposition'||cpuCavalryMayMove(unit,cell)));
    const destination=resolved.defeatedCell;
    if(destination){
      const from=cpuTileDistance(origin,destination);
      return cpuPick(legal.filter(([cell])=>cpuTileDistance(cell,destination)<from)
        .map(([cell])=>({cell,rank:[cpuTileDistance(cell,destination)]})))?.cell??null;
    }
    // Legacy saves lack the defeated tile; advance towards a remaining enemy.
    const guidance=cpuApproachDistances(unit),from=guidance.get(origin)??Infinity;
    return cpuPick(legal.filter(([cell])=>guidance.has(cell)&&guidance.get(cell)<from)
      .map(([cell])=>({cell,rank:[guidance.get(cell)]})))?.cell??null;
  }

  function cpuChooseCharge(ranked,alreadyActive=false,all=false) {
    if(!alreadyActive && (turnStats.cpuChargeDeclined || controls.get(activeFaction).supply<initialOperationSupply() || !canUseOperation('charge')))return all?[]:null;
    const options=[];
    for(const row of (alreadyActive?ranked.filter(row=>row.unit===chargeUnit):ranked)){
      const unit=row.unit;
      if(cpuGarrisonLocked(unit)||(alreadyActive ? unit!==chargeUnit : isFlanked(unit)||isEncircled(unit)))continue;
      const {results}=cpuRoutes(unit,'charge');
      for(const route of results){
        if(route.cell.matches(townSiteSelector))continue;
        const ap=remainingAP-route.cost;
        if(ap<0)continue;
        for(const target of cpuUnitTargets(unit,route.cell,'charge')){
          if((target.closest('td').matches(townSiteSelector)&&!(cpuAggressiveDoctrine(unit.dataset.faction)&&(target.closest('td')===cpuAggressiveSiegeSite(unit.dataset.faction)||cpuAggressiveGarrisonControl(target.closest('td')))))||!cpuCavalryMayOccupy(unit,target.closest('td')))continue;
          if(cpuAggressiveDoctrine(unit.dataset.faction)){
            const full=cpuCombatEstimate(unit,target,route.cell,remainingAP,'charge');
            if(ap<full.supportAP)continue;
          }
          const estimate=cpuCombatEstimate(unit,target,route.cell,ap,'charge');
          if(cpuAttackAllowed('charge',estimate.chance,estimate.supportAP,false,cpuIsCavalry(unit))) options.push({unit,target,path:route.path,action:'charge',rank:[-estimate.chance]});
        }
      }
    }
    return all?options:cpuPick(options,cpuGpr.randomCombat);
  }

  function cpuBestCombat(ranked,allowCharge=true) {
    const charges=allowCharge?cpuChooseCharge(ranked,false,true):[];
    if(charges.length)return {best:cpuPick(charges,cpuGpr.randomCombat),charge:true};
    const attacks=[];
    for(const row of ranked){
      if(!cpuNormalAttackPermitted(row.unit))continue;
      for(const route of row.results){
        if(cpuIsHoplite(row.unit)&&route.path.length&&!cpuEndgameEnabled(row.unit.dataset.faction))continue;
        const ap=remainingAP-route.cost;
        if(ap<combatActions.attack.ap)continue;
        for(const target of cpuUnitTargets(row.unit,route.cell)){
          if(target.closest('td').matches(townSiteSelector))continue;
          const estimate=cpuCombatEstimate(row.unit,target,route.cell,ap);
          if(cpuAttackAllowed('attack',estimate.chance,estimate.supportAP,false))attacks.push({unit:row.unit,target,path:route.path,action:'attack',rank:[-estimate.chance]});
        }
      }
    }
    return {best:cpuPick(attacks,cpuGpr.randomCombat),charge:false};
  }
