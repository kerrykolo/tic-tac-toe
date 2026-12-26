// Player-facing statistics use the same report as structured export.
function openBattleStatistics() {
  const report=battleStatisticsReport();
  if(!report)return;
  const dialog=document.querySelector('#battle-statistics-dialog'),body=dialog.querySelector('#battle-statistics-body');
  body.replaceChildren();
  dialog.querySelector('#battle-research-controls').hidden=!isTestingMatch();
  dialog.querySelector('#battle-research-status').textContent='';
  const fallback=dialog.querySelector('#battle-research-fallback');fallback.hidden=true;fallback.value='';
  const element=(tag,text)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node;};
  const grid=(rows)=>{const table=element('table');const header=element('tr');header.append(element('th','Statistic'));for(const f of report.factions)header.append(element('th','Faction '+f.id));const head=element('thead');head.append(header);table.append(head);const data=element('tbody');for(const [label,get] of rows){const row=element('tr');const title=element('th',label);title.scope='row';row.append(title);for(const f of report.factions){const value=get(f);row.append(element('td',value==null?'N/A':typeof value==='number'?Number(value.toFixed(2)).toString():String(value)));}data.append(row);}table.append(data);return table;};
  body.append(element('p',report.map.name+' · Turn '+report.turn+(report.integrity==='inconsistent'?' · Inconsistent telemetry — affected statistics unavailable':report.integrity==='partial'?' · Partial history':'')));
  body.append(grid([['Blessing of War',f=>f.performance?.war],['Blessing of Harvest',f=>f.performance?.harvest],['Tactics',f=>f.performance?.tactics],['Economic Performance (experimental)',f=>f.economic?.grade],['Tactics score (%)',f=>f.performance?.indices.tactics],['Combat Selection (%)',f=>f.performance?.components?.combatSelection],['Supply Management (%)',f=>f.performance?.components?.supplyManagement],['Successful Charges (%)',f=>f.performance?.components?.successfulCharges],['Chain Charges (%)',f=>f.performance?.components?.chainCharges],['VP Efficiency (%)',f=>f.performance?.components?.vpEfficiency]]));
  if(report.factions.some(f=>Object.values(f.performance?.provisional??{}).some(Boolean)))body.append(element('p','Grades are provisional where sample sizes are small.'));
  body.append(element('p','Experimental economic rating: 2 Effective VP per Effective AP = A. Effective VP is earned VP minus reinforcement expenditure. Supply is valued at 2 AP. Missing economic history is shown as N/A.'));
  const groups=[
    ['Economic Performance (experimental)',[['Average AP per turn',f=>f.economic?.averageAP],['Average Supply consumed per turn',f=>f.economic?.averageSupply],['Gross VP',f=>f.economic?.grossVP],['VP Expenditure',f=>f.economic?.vpExpenditure],['Effective VP',f=>f.economic?.effectiveVP],['Effective AP',f=>f.economic?.effectiveAP],['Effective VP per Effective AP',f=>f.economic?.vpPerEffectiveAP],['Economic coefficient',f=>f.economic?.coefficient]]],
    ['Battle and territory',[['Victory points',f=>f.points],['Surviving units',f=>f.surviving],['Garrisons',f=>f.garrisons],['Outposts',f=>f.outposts],['Bases',f=>f.baseCount],['Turns observed',f=>f.measurements?.turns]]],
    ['Combat',[['Combat attempts',f=>f.measurements?.attacks],['Eliminations',f=>f.measurements?.kills],['Units defeated or surrendered',f=>f.measurements?.losses],['Levies respawned',f=>f.measurements?.respawns],['Units surrendered',f=>f.measurements?.surrenders],['Average combat probability (%)',f=>f.performance?.averages.combat==null?null:100*f.performance.averages.combat],['Successful Charges',f=>f.measurements?.charges],['Successful Chain Charges',f=>f.measurements?.chains],['Chain opportunities',f=>f.measurements?.chainOpportunities]]],
    ['Resources and harvest',[['Current Supply',f=>f.supply],['Average starting Supply',f=>f.performance?.averages.reserve],['Average voluntary Supply spent',f=>f.performance?.averages.spent],['Average Spring roll',f=>f.performance?.averages.harvest],['Protected Bad Harvests',f=>f.measurements?.protectedHarvests],['Unprotected Bad Harvests',f=>f.measurements?.unprotectedHarvests]]],
    ['Victory point productivity',[['Combat VP',f=>f.measurements?.combatVP],['Raid VP',f=>f.measurements?.raidVP],['Agriculture VP',f=>f.measurements?.agricultureVP??0],['Winter VP',f=>f.measurements?.winterVP],['Average VP per turn (reference)',f=>f.performance?.averages.vp],['Redeployed units',f=>f.measurements?.redeployed??0],['Redeployment VP spent',f=>f.measurements?.redeploymentVP??0],['Base VP earned',f=>f.measurements?.baseVP],['Lap Bonus VP',f=>f.measurements?.lapBonusVP],['Available AP observed',f=>f.measurements?.ap],['Base VP per AP',f=>f.performance?.averages.baseVPPerAP]]]
  ];
  for(const [label,rows] of groups){const details=element('details');details.append(element('summary',label),grid(rows));body.append(details);}
  const map=element('details');map.append(element('summary','Map statistics'),element('p',report.map.width+' × '+report.map.height+' tiles'));for(const [tile,count] of Object.entries(report.map.tiles))map.append(element('p',tile+': '+count));body.append(map);
  if(!dialog.open)dialog.showModal();
}
function exportBattleStatistics() {
  const report=battleStatisticsReport();if(!report)return;
  const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));
  const a=document.createElement('a');a.href=url;a.download='battle-statistics.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
document.querySelector('#open-battle-statistics').addEventListener('click',openBattleStatistics);
document.querySelector('#export-battle-statistics').addEventListener('click',exportBattleStatistics);

function battleResearchRows(report) {
  const fields=['turns','rolls','rollSum','reserveObservations','reserveSum','spent','protectedHarvests','unprotectedHarvests','attacks','kills','probabilitySum','variance','charges','chains','chainOpportunities','losses','respawns','surrenders','ap','vp','baseVP','lapBonusVP','combatVP','raidVP','agricultureVP','winterVP','redeployed','redeploymentVP'];
  const components=['combatSelection','supplyManagement','successfulCharges','chainCharges','vpEfficiency'];
  const header=['build','matchId','assessmentVersion','integrity','partial','map','width','height','turn','winner','faction','controller','difficulty','points','supply','surviving','garrisons','outposts','baseCount',...fields,'tacticsGrade','tacticsScore','warGrade','warIndex','harvestGrade','harvestIndex',...components,...components.map(c=>c+'Raw'),'economicGrade','economicCoefficient','effectiveAP','averageAP','averageSupply','vpPerEffectiveAP','supplyFundedAP','replenishAP','badHarvestSupply','lapProgression','actionReturns','grossVP','vpExpenditure','effectiveVP'];
  return [header,...report.factions.map(f=>[report.build,report.matchId,report.assessmentVersion,report.integrity,report.partial,report.map.name,report.map.width,report.map.height,report.turn,report.winner?.draw?'Draw':report.winner?.faction??null,f.id,f.controller?.type,f.controller?.difficulty,f.points,f.supply,f.surviving,f.garrisons,f.outposts,f.baseCount,...fields.map(k=>f.measurements?.[k]),f.performance?.tactics,f.performance?.indices?.tactics,f.performance?.war,f.performance?.indices?.war,f.performance?.harvest,f.performance?.indices?.harvest,...components.map(k=>f.performance?.components?.[k]),...components.map(k=>f.performance?.rawComponents?.[k]),f.economic?.grade,f.economic?.coefficient,f.economic?.effectiveAP,f.economic?.averageAP,f.economic?.averageSupply,f.economic?.vpPerEffectiveAP,f.measurements?.supplyFundedAP,f.measurements?.replenishAP,f.measurements?.badHarvestSupply,f.economic?.lapProgression==null?null:JSON.stringify(f.economic.lapProgression),f.economic?.actionReturns==null?null:JSON.stringify(f.economic.actionReturns),f.economic?.grossVP,f.economic?.vpExpenditure,f.economic?.effectiveVP])];
}
function battleResearchText(report,separator=',') {
  const encode=value=>{
    if(value==null)return '';
    // Neutralise spreadsheet formula injection from editable text labels.
    let text=String(value);
    if(typeof value==='string'&&/^[\s]*[=+\-@]/.test(text))text="'"+text;
    if(separator==='\t')return text.replace(/[\t\r\n]/g,' ');
    return '"'+text.replace(/"/g,'""')+'"';
  };
  return battleResearchRows(report).map(row=>row.map(encode).join(separator)).join('\r\n');
}
function battleResearchReport(report) {
  return 'Historical Tactica — Battle Report\n'+JSON.stringify(report,null,2)+'\n\nTurn Log\n'+turnLog.textContent;
}
async function copyBattleResearch(kind) {
  if(!isTestingMatch())return;
  const report=battleStatisticsReport();if(!report)return;
  const status=document.querySelector('#battle-research-status');
  try{
    await navigator.clipboard.writeText(kind==='report'?battleResearchReport(report):battleResearchText(report,'\t'));
    status.textContent='Copied.';
  }catch{
    status.textContent='Clipboard unavailable. Select and copy the text below.';
    const text=document.querySelector('#battle-research-fallback');text.hidden=false;text.value=kind==='report'?battleResearchReport(report):battleResearchText(report,'\t');text.focus();text.select();
  }
}
function exportBattleResearchCSV() {
  if(!isTestingMatch())return;
  const report=battleStatisticsReport();if(!report)return;
  const url=URL.createObjectURL(new Blob(['\uFEFF',battleResearchText(report)],{type:'text/csv;charset=utf-8'}));
  const a=document.createElement('a');a.href=url;a.download='battle-research.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
document.querySelector('#copy-battle-report').addEventListener('click',()=>copyBattleResearch('report'));
document.querySelector('#copy-battle-research').addEventListener('click',()=>copyBattleResearch('data'));
document.querySelector('#export-battle-research').addEventListener('click',exportBattleResearchCSV);
