// Shared battle statistics: pure calculations, independent of gameplay.
function battleWeightedAverage(values) {
  const valid=values.filter(([value,weight])=>Number.isFinite(value)&&Number.isFinite(weight)&&weight>0);
  const total=valid.reduce((sum,[,weight])=>sum+weight,0);
  return total?valid.reduce((sum,[value,weight])=>sum+value*weight,0)/total:null;
}
function battleGrade(value,thresholds) {
  return Number.isFinite(value)?['S','A','B','C','D','E','F'][thresholds.findIndex(t=>value>=t)===-1?6:thresholds.findIndex(t=>value>=t)]:'N/A';
}
function battleTarget(value,target) {
  return Number.isFinite(value)?Math.max(0,Math.min(100,value/target*100)):null;
}
function battleTacticsGrade(value) {
  if(!Number.isFinite(value))return 'N/A';
  return value>=110?'SSS':value>=100?'SS':value>=90?'S':value>=80?'A':value>=70?'B':value>=60?'C':value>=51?'D':'E';
}
function battlePerformance(data) {
  const avg=(sum,count)=>count>0?sum/count:null;
  const combat=avg(data.probabilitySum,data.attacks);
  const harvest=avg(data.rollSum,data.rolls);
  const reserve=avg(data.reserveSum,data.reserveObservations??data.turns);
  const spent=avg(data.spent,data.turns);
  const charges=avg(data.charges,data.turns);
  const vp=avg(data.vp,data.turns);
  const preparedness=battleWeightedAverage([[100,data.protectedHarvests],[0,3*data.unprotectedHarvests]]);
  const supply=battleWeightedAverage([[battleTarget(reserve,1.5),1],[battleTarget(spent,1),1],[preparedness,1]]);
  const vpEfficiency=Number.isFinite(data.baseVP)&&Number.isFinite(data.ap)&&data.ap>0?data.baseVP/data.ap*100:null;
  const rawComponents={combatSelection:battleTarget(combat,.8),supplyManagement:supply,successfulCharges:battleTarget(charges,.25),chainCharges:data.chainOpportunities?battleTarget(data.chains,2):null,vpEfficiency};
  const components=Object.fromEntries(Object.entries(rawComponents).map(([key,value])=>[key,Number.isFinite(value)?Math.round(value):null]));
  const aggregate=battleWeightedAverage(Object.values(components).map(value=>[value,1]));
  const tactics=Number.isFinite(aggregate)?Math.round(aggregate):null;
  const war=data.variance>0?(data.kills-data.probabilitySum)/Math.sqrt(data.variance):null;
  return {war:battleGrade(war,[2,1.25,.5,-.5,-1.25,-2]),harvest:battleGrade(harvest,[5,4.5,4,3,2.5,2]),tactics:battleTacticsGrade(tactics),indices:{war,harvest,tactics,supply,preparedness},components,rawComponents,averages:{combat,harvest,reserve,spent,charges,vp,baseVPPerAP:vpEfficiency===null?null:vpEfficiency/100},provisional:{war:data.attacks<10,harvest:data.rolls<10,tactics:data.turns<10||vpEfficiency===null}};
}

// Experimental economic rating; independent of existing tactics assessment.
function battleEconomicPerformance(data,complete=true,pendingVP=0) {
  const available=data.ap, supply=data.spent+(data.badHarvestSupply??0), funded=data.supplyFundedAP, replenish=data.replenishAP;
  const nonnegative=(...values)=>values.every(v=>Number.isFinite(v)&&v>=0);
  const apValid=nonnegative(available,supply,funded,replenish,data.badHarvestSupply);
  const vpValid=complete&&nonnegative(data.vp,data.redeploymentVP,data.townRaidCost??0,pendingVP);
  const effectiveAP=apValid?available-funded-replenish+2*supply:null;
  const grossVP=vpValid?data.vp:null, vpExpenditure=vpValid?data.redeploymentVP+(data.townRaidCost??0)+pendingVP:null;
  const effectiveVP=vpValid?grossVP-vpExpenditure:null;
  const valid=apValid&&vpValid;
  const coefficient=effectiveVP!==null&&effectiveAP>0?effectiveVP/(2*effectiveAP):null;
  const grade=coefficient===null?'N/A':coefficient>=1.5?'S':coefficient>1?'A+':coefficient===1?'A':coefficient>=.75?'B':coefficient>=.5?'C':coefficient>=.25?'D':'E';
  return {grossVP,vpExpenditure,effectiveVP,effectiveAP,coefficient,grade,actionReturns:valid&&data.actionReturns?Object.entries(data.actionReturns).map(([key,value])=>({...value,lap:Number(key.split(':')[0]),action:key.split(':')[1],averageVP:value.events?value.vp/value.events:null})):null,lapProgression:valid&&data.lapMilestones?Object.entries(data.lapMilestones).map(([lap,turns])=>({lap:Number(lap),turns,elapsed:turns-(data.lapMilestones[Number(lap)-1]??0)})):null,averageAP:Number.isFinite(available)&&available>=0&&data.turns>0?available/data.turns:null,averageSupply:Number.isFinite(supply)&&supply>=0&&data.turns>0?supply/data.turns:null,vpPerEffectiveAP:effectiveVP!==null&&effectiveAP>0?effectiveVP/effectiveAP:null};
}

let battleTelemetry=null;
function resetBattleTelemetry(partial=false) {
  battleTelemetry={version:2,partial,factions:Object.fromEntries([...controls.keys()].map(id=>[id,{startingVP:partial?0:controls.get(id).victoryPoints,turns:0,reserveObservations:0,reserveSum:0,spent:0,rollSum:0,rolls:0,protectedHarvests:0,unprotectedHarvests:0,attacks:0,kills:0,probabilitySum:0,variance:0,charges:0,chains:0,chainOpportunities:0,vp:0,combatVP:0,raidVP:0,agricultureVP:0,winterVP:0,losses:0,respawns:0,surrenders:0,ap:0,baseVP:0,lapBonusVP:0,redeployed:0,redeploymentVP:0,supplyFundedAP:0,replenishAP:0,badHarvestSupply:0,lapMilestones:partial?null:{},actionReturns:partial?null:{}}]))};
}
function telemetryFaction(id=activeFaction) {return battleTelemetry?.factions[id];}
function telemetryStartTurn() {
  const d=telemetryFaction();if(!d)return;
  d.turns++;d.reserveObservations=(d.reserveObservations??d.turns-1)+1;d.reserveSum+=turnStats.startingSupply;
}
function telemetryAPGrant(amount) {const d=telemetryFaction();if(d){d.ap+=amount;if(Number.isFinite(d.supplyFundedAP))d.supplyFundedAP+=amount;}}
function telemetryReplenish(amount) {const d=telemetryFaction();if(d&&Number.isFinite(d.replenishAP))d.replenishAP+=amount;}
function telemetryActionReturn(id,action,points,base,scoreBeforeAward=false) {
  const d=telemetryFaction(id), score=controls.get(id)?.victoryPoints, length=modifiers.victoryTrackLength;
  if(!d?.actionReturns||!Number.isFinite(score)||!Number.isFinite(points)||!Number.isFinite(length)||length<=0)return;
  const lap=Math.floor(Math.max(0,score-(scoreBeforeAward?0:points))/length), key=lap+':'+action;
  const old=d.actionReturns[key]??{events:0,vp:0,baseVP:0};
  d.actionReturns={...d.actionReturns,[key]:{events:old.events+1,vp:old.vp+points,baseVP:Number.isFinite(base)&&Number.isFinite(old.baseVP)?old.baseVP+base:null}};
}
function telemetryVP(d,points,base,scoreBeforeAward=false) {
  // Record first attainment using net scoreboard progression, not gross earnings.
  if(d.lapMilestones&&Number.isFinite(modifiers.victoryTrackLength)&&modifiers.victoryTrackLength>0){
    const entry=Object.entries(battleTelemetry.factions).find(([,value])=>value===d);
    const score=entry?controls.get(entry[0])?.victoryPoints:undefined;
    if(Number.isFinite(score)){
      const lap=Math.floor((score+(scoreBeforeAward?points:0))/modifiers.victoryTrackLength), milestones={...d.lapMilestones};
      for(let n=1;n<=lap;n++)if(!Object.hasOwn(milestones,n))milestones[n]=d.turns;
      d.lapMilestones=milestones;
    }
  }
  if(!Number.isFinite(base)||!Number.isFinite(d.baseVP)||!Number.isFinite(d.lapBonusVP)){d.baseVP=null;d.lapBonusVP=null;return;}
  d.baseVP+=base;d.lapBonusVP+=points-base;
}
function telemetryAgriculture(points,base) {
  const d=telemetryFaction();
  if(!d)return;
  d.agricultureVP=(d.agricultureVP??0)+points;
  d.vp+=points;
  telemetryActionReturn(activeFaction,'agriculture',points,base);
  telemetryVP(d,points,base);
}
function telemetrySpring() {
  const d=telemetryFaction();if(!d)return;
  d.rolls++;d.rollSum+=turnStats.roll;d.ap+=remainingAP;
  if(turnStats.roll===1&&!lastStandActive()&&!turnStats.badHarvestSkipped&&Number.isFinite(d.supplyFundedAP)){d.supplyFundedAP+=remainingAP;d.badHarvestSupply++;}
  if(turnStats.roll===1&&!lastStandActive())d[turnStats.badHarvestSkipped?'unprotectedHarvests':'protectedHarvests']++;
}
function telemetryCombat(resolved,p) {
  const d=telemetryFaction(resolved.attacker.dataset.faction);if(!d)return;
  if(Number.isFinite(p)&&p>=0&&p<=1){d.attacks++;d.probabilitySum+=p;d.variance+=p*(1-p);if(resolved.defeated)d.kills++;}
  if(resolved.label==='Chain Charge'){if(resolved.defeated)d.chains++;}
  telemetryActionReturn(resolved.attacker.dataset.faction,resolved.label==='Chain Charge'?'chain-charge':resolved.action==='charge'?'charge':'attack',resolved.defeated?resolved.eliminationVP:0,resolved.defeated?resolved.baseEliminationVP:0,true);
  if(resolved.defeated){
    if(resolved.action==='charge'&&resolved.label!=='Chain Charge'){d.charges++;d.chainOpportunities++;}
    d.combatVP+=resolved.eliminationVP;d.vp+=resolved.eliminationVP;telemetryVP(d,resolved.eliminationVP,resolved.baseEliminationVP,true);
    const enemy=telemetryFaction(resolved.defender.dataset.faction);if(enemy)enemy.losses++;
  }
}
function telemetryRedeployment(count, vp) {
  const d=telemetryFaction();if(d){d.redeployed=(d.redeployed??0)+count;d.redeploymentVP=(d.redeploymentVP??0)+vp;}
}
function telemetryRespawn(id) {const d=telemetryFaction(id);if(d)d.respawns=(d.respawns??0)+1;}
function telemetrySurrender(id) {const d=telemetryFaction(id);if(d){d.surrenders=(d.surrenders??0)+1;d.losses++;}}
function telemetryForcedMarch(amount) {const d=telemetryFaction();if(d)d.pendingForcedMarch=amount;}
function telemetryCommitForcedMarch() {const d=telemetryFaction();if(d){d.spent+=d.pendingForcedMarch??0;d.pendingForcedMarch=0;}}
function telemetrySupply(amount=1) {const d=telemetryFaction();if(d)d.spent+=amount;}
// A cancelled paid purchase reverses its recorded expense, without inventing
// negative history for a partially restored legacy match.
function telemetryRefundSupply(amount=1) {const d=telemetryFaction();if(d)d.spent=Math.max(0,d.spent-amount);}
function telemetryPendingRedeploymentVP(id) {
  return id===activeFaction&&turnStats?.redeploymentPurchased?.length&&Number.isSafeInteger(turnStats.redeploymentPaidVP)&&turnStats.redeploymentPaidVP>0?turnStats.redeploymentPaidVP:0;
}
function telemetryRaid(points,base) {const d=telemetryFaction();if(d){d.raidVP+=points;d.vp+=points;telemetryActionReturn(activeFaction,'raid',points,base);telemetryVP(d,points,base);}}
function telemetryWinter(payouts) {for(const [id,points,base] of payouts){const d=telemetryFaction(id);if(d){d.winterVP+=points;d.vp+=points;if(!turnStats.badHarvestSkipped)telemetryActionReturn(id,'winter-income',points,base);telemetryVP(d,points,base);}}}
function telemetryIntegrityDiagnostics() {
  if (!battleTelemetry) return {integrity:'partial',issues:[]};
  const issues=[];
  const data=Object.values(battleTelemetry.factions);
  if(data.reduce((n,d)=>n+d.turns,0)>turn) issues.push({code:'turn-count',recorded:data.reduce((n,d)=>n+d.turns,0),actual:turn});
  for(const [id,p] of controls) {
    const d=telemetryFaction(id); if(!d) continue;
    const sources=d.combatVP+d.raidVP+d.winterVP+(d.agricultureVP??0);
    const expenditure=(d.redeploymentVP??0)+(d.townRaidCost??0);
    const startingVP=d.startingVP??0;
    if(!Number.isSafeInteger(startingVP)||startingVP<0) issues.push({code:'vp-starting-balance',faction:id,recorded:startingVP});
    const expected=startingVP+d.vp-expenditure-telemetryPendingRedeploymentVP(id);
    if(d.vp!==sources) issues.push({code:'vp-source-total',faction:id,recorded:d.vp,expected:sources});
    if(!Number.isSafeInteger(expenditure)||expenditure<0) issues.push({code:'vp-expenditure',faction:id,recorded:expenditure});
    if(expected>p.victoryPoints||(!battleTelemetry.partial&&expected!==p.victoryPoints)) issues.push({code:'vp-balance',faction:id,expected,actual:p.victoryPoints});
  }
  return {integrity:issues.length?'inconsistent':battleTelemetry.partial||data.some(d=>!Number.isFinite(d.baseVP)||!Number.isFinite(d.lapBonusVP))?'partial':'complete',issues};
}
function telemetryIntegrity() {return telemetryIntegrityDiagnostics().integrity;}
function battleStatisticsReport() {
  if(!battleTelemetry)return null;
  const units=[...table.querySelectorAll('td > .unit')];
  const tiles={};for(const tile of matchMap?.tiles??[])tiles[tile]=(tiles[tile]??0)+1;
  const diagnostics=telemetryIntegrityDiagnostics(), integrity=diagnostics.integrity;
  return {version:2,assessmentVersion:2,build:buildNumber,matchId:saveIdentity,partial:battleTelemetry.partial,integrity,integrityIssues:diagnostics.issues,turn,winner: winner?{...winner}:null,map:{name:battlefieldTitle.textContent,width:matchMap?.width,height:matchMap?.height,tiles},factions:[...controls].map(([id,panel])=>{
    const data=telemetryFaction(id);const performance=data?battlePerformance(data):null;
    const turnInvalid=diagnostics.issues.some(issue=>issue.code==='turn-count');
    const vpInvalid=diagnostics.issues.some(issue=>issue.faction===id);
    const economic=data?battleEconomicPerformance(data,!battleTelemetry.partial&&!vpInvalid,telemetryPendingRedeploymentVP(id)):null;
    if(performance&&(turnInvalid||vpInvalid)){
      performance.tactics='N/A';performance.indices.tactics=null;
      if(vpInvalid){performance.components.vpEfficiency=null;performance.rawComponents.vpEfficiency=null;performance.averages.vp=null;performance.averages.baseVPPerAP=null;}
      if(turnInvalid){performance.components.supplyManagement=null;performance.components.successfulCharges=null;performance.rawComponents.supplyManagement=null;performance.rawComponents.successfulCharges=null;performance.indices.supply=null;performance.averages.reserve=null;performance.averages.spent=null;}
    }
    if(economic&&turnInvalid){economic.averageAP=null;economic.averageSupply=null;economic.lapProgression=null;}
    return {id,controller:factionController(id),points:panel.victoryPoints,supply:panel.supply,surviving:units.filter(u=>u.dataset.faction===id).length,garrisons:units.filter(u=>u.dataset.faction===id&&u.closest('td').matches(townSiteSelector)).length,outposts:table.querySelectorAll('.outpost-marker[data-faction="'+id+'"]').length,baseCount:table.querySelectorAll('.base-marker[data-faction="'+id+'"]:not(.outpost-marker)').length,measurements:data?{...data}:null,performance,economic};
  })};
}
