/* Historical Tactica — local save storage. No network dependencies. */
(function (root) {
  'use strict';
  const DB = 'historical-tactica-saves', STORE = 'records';
  const legacy = { auto:'historical-tactica.match.v1.auto', backup:'historical-tactica.match.v1.backup', manual:'historical-tactica.match.v1.manual' };
  const uid = () => root.crypto?.randomUUID?.() || Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
  const check = (condition,message='Invalid saved game.') => { if (!condition) throw Error(message); };
  const obj = x => x && typeof x === 'object' && !Array.isArray(x);
  const integer = (x,min=0,max=Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(x) && x>=min && x<=max;
  const str = x => typeof x === 'string';
  const arr = Array.isArray;
  const forbidden = new Set(['__proto__','constructor','prototype']);
  function validate(save) {
    check(obj(save)&&save.game==='Historical Tactica'&&[1,2].includes(save.format),'Unrecognised or incompatible save format.');
    check(str(save.matchId)&&save.matchId.length<=200&&integer(save.revision,1)&&str(save.savedAt)&&Number.isFinite(Date.parse(save.savedAt))&&str(save.build));
    let d=save.data;
    const m=d?.map;
    check(obj(d)&&obj(m)&&integer(m.width,1,100)&&integer(m.height,1,100)&&[2,3,4].includes(m.players));
    const size=m.width*m.height, factions=Array.from({length:m.players},(_,i)=>String(i+1));
    check(arr(m.tiles)&&m.tiles.length===size&&m.tiles.every(x=>[' ','T','.','H','F','M','R','B','U'].includes(x)||(m.generatorVersion===9&&x==='D')));
    check(m.generatorVersion===undefined || [8,9].includes(m.generatorVersion));
    if(m.generatorVersion===9){
      check(arr(m.roadMasks)&&m.roadMasks.length===size&&m.roadMasks.every((v,i)=>integer(v,m.tiles[i]==='D'?1:0,15)));
      check(arr(m.fields)&&m.fields.length===16*m.players&&new Set(m.fields).size===m.fields.length&&m.fields.every(i=>integer(i,0,size-1)));
      check(m.seed===undefined||str(m.seed));
    }
    check(arr(m.owners)&&m.owners.length===size&&m.owners.every(x=>integer(x,-1,m.players-1)));
    check(arr(m.bases)&&m.bases.every(x=>obj(x)&&integer(x.index,0,size-1)&&integer(x.player,0,m.players-1)));
    for(const key of ['deploymentZones','structureZones'])if(m[key]!==undefined)check(arr(m[key])&&m[key].length===m.players&&m[key].every(z=>arr(z)&&z.length===4&&integer(z[0],0,m.width-1)&&integer(z[1],0,m.height-1)&&integer(z[2],1,m.width-z[0])&&integer(z[3],1,m.height-z[1])));
    if(m.outpostTiles!==undefined)check(arr(m.outpostTiles)&&m.outpostTiles.every(x=>integer(x,0,size-1)));
    if(m.homelands!==undefined) check(arr(m.homelands)&&m.homelands.every(x=>obj(x)&&integer(x.index,0,size-1)&&integer(x.player,0,m.players-1)&&arr(x.safeHavens)&&x.safeHavens.every(n=>integer(n,0,size-1))));
    if(m.controllers!==undefined){
      check(obj(m.controllers)&&d.preset==='custom'&&m.cpuFaction===undefined&&m.cpuDifficulty===undefined,'Invalid shared controller configuration.');
      check(Object.keys(m.controllers).length===factions.length&&factions.every(id=>Object.hasOwn(m.controllers,id)),'Invalid controller faction assignment.');
      for(const id of factions){
        const c=m.controllers[id];
        check(obj(c)&&['human','cpu'].includes(c.type),'Invalid faction controller.');
        check(Object.keys(c).every(k=>['type','difficulty','behaviour'].includes(k)),'Invalid controller fields.');
        check(c.type==='cpu'?['easy','normal','hard'].includes(c.difficulty):c.difficulty===undefined,'Invalid controller difficulty.');
        check(c.behaviour===undefined||(c.type==='cpu'&&['default','aggressive','formation','strategic'].includes(c.behaviour)),'Invalid controller behaviour.');
      }
      if(m.customPreset!==undefined)check(['hotseat','generated'].includes(m.customPreset)&&(m.customPreset!=='hotseat'||m.players===2),'Invalid Custom Battle map preset.');
    }
    const validCpuFactions=['1','2','both'];
    if(m.cpuFaction!==undefined)check(m.players===2&&validCpuFactions.includes(m.cpuFaction)&&d.preset==='quick','Invalid CPU faction configuration.');
    if(m.spectatorDifficulties!==undefined)check(m.cpuFaction==='both'&&obj(m.spectatorDifficulties)&&Object.keys(m.spectatorDifficulties).length===m.players&&factions.every(id=>['easy','normal','hard','aggressive','formation','strategic'].includes(m.spectatorDifficulties[id])),'Invalid spectator controllers.');
    if(m.cpuDifficulty!==undefined)check(validCpuFactions.includes(m.cpuFaction)&&['easy','normal','hard','aggressive','formation','strategic'].includes(m.cpuDifficulty),'Invalid CPU difficulty.');
    check(str(d.name)&&['quick','hotseat','custom'].includes(d.preset)&&arr(d.cells)&&d.cells.length===size&&arr(d.factions)&&d.factions.length===m.players);
    check(arr(d.records)&&d.records.length<=200000&&arr(d.markerRecords)&&d.markerRecords.length<=20000&&arr(d.log)&&obj(d.dialogs));
    function coord(v){return arr(v)&&v.length===2&&integer(v[0],0,m.height-1)&&integer(v[1],0,m.width-1);}
    function value(v) {
      if(v===null||str(v)||typeof v==='boolean'||(typeof v==='number'&&Number.isFinite(v)))return;
      check(obj(v)&&Object.keys(v).length===1);
      check(v.u===1||coord(v.cell)||integer(v.marker,0,d.markerRecords.length-1)||integer(v.ref,0,d.records.length-1),'Invalid saved state reference.');
    }
    function marker(v){check(obj(v)&&integer(v.marker,0,d.markerRecords.length-1));return v.marker;}
    for(const r of d.records){
      check(obj(r)&&['map','set','array','object'].includes(r.kind)&&arr(r.data));
      if(r.kind==='map'||r.kind==='object'){
        const keys=new Set();
        for(const pair of r.data){check(arr(pair)&&pair.length===2);if(r.kind==='object'){check(str(pair[0])&&!forbidden.has(pair[0])&&!keys.has(pair[0]));keys.add(pair[0]);}else value(pair[0]);value(pair[1]);}
      }else r.data.forEach(value);
    }
    for(const r of d.markerRecords){
      check(obj(r)&&['unit','source','token'].includes(r.kind)&&arr(r.attrs)&&str(r.text));
      const attrs=new Map();
      for(const p of r.attrs){check(arr(p)&&p.length===2&&str(p[0])&&str(p[1])&&/^(class|title|role|type|tabindex|disabled|data-[\w-]+|aria-[\w-]+)$/.test(p[0])&&!attrs.has(p[0]));attrs.set(...p);}
      const cls=(attrs.get('class')||'').split(/\s+/);
      if(r.kind==='unit')check(cls.includes('unit')&&!cls.includes('unit-source')&&attrs.get('type')==='button'&&factions.includes(attrs.get('data-faction'))&&integer(Number(attrs.get('data-number')),1));
      if(r.kind==='source')check(cls.includes('unit')&&cls.includes('unit-source')&&attrs.get('type')==='button'&&factions.includes(attrs.get('data-faction'))&&integer(Number(attrs.get('data-remaining'))));
      if(r.kind==='token')check(cls.includes('base-marker')||cls.includes('village-supply'));
      value(r.card);check(r.cell===null||coord(r.cell));check(r.roster===null||factions.includes(r.roster));
      if(r.kind==='unit'||(r.kind==='source'&&!cls.includes('outpost-source'))) {
        check(obj(r.card)&&integer(r.card.ref,0,d.records.length-1));
        const card=d.records[r.card.ref];check(card.kind==='object');
        const stats=Object.fromEntries(card.data).stats;
        check(obj(stats)&&integer(stats.ref,0,d.records.length-1)&&d.records[stats.ref].kind==='object');
        const fields=Object.fromEntries(d.records[stats.ref].data);
        check(str(fields.unitName)&&fields.unitName.length>0);
      }
    }
    const occupied=new Set(),used=new Set(),numbers=new Set();
    for(const c of d.cells){
      check(obj(c)&&coord(c.at)&&!occupied.has(c.at.join(','))&&arr(c.markers)&&(c.label===null||str(c.label)));
      occupied.add(c.at.join(','));
      let units=0;
      for(const v of c.markers){const i=marker(v),r=d.markerRecords[i];check(!used.has(i)&&r.kind!=='source'&&r.cell?.join(',')===c.at.join(','));used.add(i);if(r.kind==='unit'){units++;const n=Number(new Map(r.attrs).get('data-number'));check(!numbers.has(n));numbers.add(n);}}
      check(units<=1);
    }
    const seenFactions=new Set();
    for(const f of d.factions){
      check(obj(f)&&factions.includes(f.id)&&!seenFactions.has(f.id)&&integer(f.supply)&&integer(f.victoryPoints)&&arr(f.roster));seenFactions.add(f.id);
      for(const v of f.roster){const i=marker(v),r=d.markerRecords[i];check(!used.has(i)&&r.kind==='source'&&r.roster===f.id);used.add(i);}
    }
    for(const r of d.log)check(obj(r)&&str(r.title)&&arr(r.entries)&&r.entries.every(str)&&typeof r.current==='boolean');
    check(d.log.filter(r=>r.current).length<=1);
    value(d.state);check(integer(d.state.ref,0,d.records.length-1)&&d.records[d.state.ref].kind==='object');
    // Format 1 used March exclusively for the faction operation. Upgrade a
    // copy after graph validation so backups and journal entries stay intact.
    if (save.format === 1) {
      d = structuredClone(d);
      const keys = new Map([
        ['march','forcedMarch'], ['marchPoints','forcedMarchPoints'], ['marchPlan','forcedMarchPlan'],
        ['marchBonus','forcedMarchBonus'], ['marchSupply','forcedMarchSupply'], ['marchAP','forcedMarchAP'],
        ...['cpuAssaultMarchPlan','cpuCohesionMarchPlan','cpuCohesionMarchLogged','cpuExperimentalHTLMarch',
         'cpuFrontlineMarch','cpuTerritorialMarch','cpuTerritorialMarchLogged','assaultMarch','frontlineMarch',
         'territorialMarch','cavalryMarch','htlMarch'].map(key => [key,key.replace('March','ForcedMarch')])
      ]);
      for (const record of d.records) {
        if (record.kind !== 'object') continue;
        for (const pair of record.data) {
          pair[0] = keys.get(pair[0]) ?? pair[0];
          if (['summerMode','moving','resource','mode'].includes(pair[0]) && pair[1] === 'march') pair[1] = 'forcedMarch';
        }
        check(new Set(record.data.map(([key]) => key)).size === record.data.length);
      }
      for (const faction of Object.values(d.battleTelemetry?.factions ?? {})) {
        if (faction && Object.hasOwn(faction,'pendingMarch')) {
          faction.pendingForcedMarch = faction.pendingMarch;
          delete faction.pendingMarch;
        }
      }
      for (const group of d.log) group.entries = group.entries.map(line => line.replace(/\bMarch\b/g,'Forced March'));
      if (str(d.help)) d.help = d.help.replace(/\bMarch\b/g,'Forced March').replace('choose Move','choose March');
      save = {...save, format:2, data:d};
    }
    const state=Object.fromEntries(d.records[d.state.ref].data);
    check(integer(state.turn,1)&&factions.includes(state.activeFaction)&&integer(state.remainingAP)&&integer(state.nextUnitNumber,1)&&[null,'spring','summer','winter'].includes(state.season)&&['uncommitted','combat','charge','forcedMarch','barter'].includes(state.summerMode));
    check(typeof state.deploying==='boolean'&&typeof state.summerStarted==='boolean'&&typeof state.chainCharge==='boolean'&&typeof state.awaitingChainChoice==='boolean'&&typeof state.autoBattleEnabled==='boolean');
    check(integer(state.forcedMarchPoints)&&[null,'preview','handoff','selection','reveal'].includes(state.armyPhase));
    for(const key of ['selected','chargeUnit','pendingBaseAttack','pendingVillageSupply'])check(state[key]===null||(obj(state[key])&&integer(state[key].marker,0,d.markerRecords.length-1)));
    for(const key of ['turnStart','chargeStart','forcedMarchPlan','pendingAdvance','winner','battle'])check(state[key]===null||(obj(state[key])&&integer(state[key].ref,0,d.records.length-1)&&d.records[state[key].ref].kind==='object'));
    for(const key of ['army','season','badHarvest','battle','base','village','finish'])check(typeof d.dialogs[key]==='boolean');
    for(const [key,kind] of [['modifiers','object'],['armies','map'],['armyDraft','map'],['armyPool','array'],['readyFactions','set'],['factionsThatEndedTurn','set'],['factionsRecoveringFromBadHarvest','set']]){
      const v=state[key];check(obj(v)&&integer(v.ref,0,d.records.length-1)&&d.records[v.ref].kind===kind,'Missing saved '+key+'.');
    }
    const matchModifiers = Object.fromEntries(d.records[state.modifiers.ref].data);
    for (const key of ['victoryLead', 'victoryTrackLength']) {
      check(matchModifiers[key] === undefined || [10,20,30,40].includes(matchModifiers[key]), 'Invalid saved victory threshold.');
    }
    const reserve = new Set();
    if (state.eliminatedUnits !== undefined) {
      const ref = state.eliminatedUnits;
      check(obj(ref) && integer(ref.ref,0,d.records.length-1) && d.records[ref.ref].kind==='set','Invalid recovery reserve.');
      for (const v of d.records[ref.ref].data) {
        const i=marker(v),r=d.markerRecords[i],n=Number(new Map(r.attrs).get('data-number'));
        check(r.kind==='unit' && r.cell===null && r.roster===null && !used.has(i) && !reserve.has(i) && !numbers.has(n),'Invalid eliminated unit identity.');
        reserve.add(i); numbers.add(n);
      }
    }
    if(state.season!==null){
      check(obj(state.turnStats)&&integer(state.turnStats.ref,0,d.records.length-1)&&d.records[state.turnStats.ref].kind==='object');
      const stats=Object.fromEntries(d.records[state.turnStats.ref].data);
      for(const [key,kind] of [['moved','set'],['movementBonusPools','map'],['attackedBases','set']])check(obj(stats[key])&&integer(stats[key].ref,0,d.records.length-1)&&d.records[stats[key].ref].kind===kind);
      for (const site of d.records[stats.attackedBases.ref].data) check(coord(site?.cell), 'Invalid Raid marker.');
      if (stats.structureChoice !== undefined) {
        const record = d.records[stats.structureChoice?.ref];
        check(record?.kind === 'object' && d.dialogs.base && state.season === 'summer' &&
          state.summerStarted && !state.battle && !state.pendingAdvance, 'Invalid Assault phase.');
        const choice = Object.fromEntries(record.data);
        const attacker = d.markerRecords[marker(choice.unit)];
        const at = choice.cell?.cell;
        check(typeof choice.paid === 'boolean' && (choice.paid ? state.summerMode === 'combat' :
          state.remainingAP >= 1 && ['combat','uncommitted'].includes(state.summerMode)) &&
          attacker.kind === 'unit' && coord(attacker.cell) && coord(at) &&
          new Map(attacker.attrs).get('data-faction') === state.activeFaction &&
          Math.abs(at[0]-attacker.cell[0])+Math.abs(at[1]-attacker.cell[1]) === 1, 'Invalid Assault choice.');
      }
      check(stats.roll===null||integer(stats.roll,1,6));
      if(stats.divineSacrifice!==undefined)check(stats.divineSacrifice===true&&['summer','winter'].includes(state.season)&&state.summerMode==='charge','Invalid sacrifice state.');
      if(stats.spectatorPreparation!==undefined)check(stats.spectatorPreparation===true&&state.season==='spring'&&state.turn===1&&stats.roll===null&&(m.cpuFaction==='both'||m.controllers&&factions.every(id=>m.controllers[id]?.type==='cpu')),'Invalid spectator preparation.');
      if(stats.redeploymentView!==undefined)check(stats.redeploymentView===true&&state.season==='spring'&&stats.roll>1&&!stats.resupplied&&!stats.redeployed,'Invalid redeployment view.');
      if(stats.redeployed!==undefined)check(integer(stats.redeployed,1)&&!stats.resupplied&&stats.roll>1);
      if(stats.redeploymentPending!==undefined){
        const i=marker(stats.redeploymentPending);
        check(state.season==='spring'&&stats.roll>1&&!stats.resupplied&&!stats.redeployed&&reserve.has(i)&&new Map(d.markerRecords[i].attrs).get('data-faction')===state.activeFaction);
      }
      const validReserveIdentity=v=>{const i=marker(v);check(reserve.has(i)&&new Map(d.markerRecords[i].attrs).get('data-faction')===state.activeFaction);return i;};
      const readRoster=v=>{check(obj(v)&&integer(v.ref,0,d.records.length-1));const r=d.records[v.ref];check(r.kind==='array'&&r.data.length<=4);const ids=r.data.map(validReserveIdentity);check(new Set(ids).size===ids.length);return ids;};
      const paid=stats.redeploymentPurchased!==undefined;
      let purchased=[];
      if(stats.redeploymentSelection!==undefined){check(state.season==='spring'&&stats.roll>1&&!stats.resupplied&&!stats.redeployed&&!paid);readRoster(stats.redeploymentSelection);}
      if(stats.redeploymentPaidVP!==undefined)check(paid&&integer(stats.redeploymentPaidVP,1),'Invalid reinforcement payment.');
      if(paid){
        purchased=readRoster(stats.redeploymentPurchased);
        check(integer(stats.redeploymentPaidVP,1),'Missing reinforcement payment.');
        check(purchased.length>0&&stats.redeployed===purchased.length&&stats.roll>1&&!stats.resupplied&&
          (state.season==='spring'||state.season==='summer'&&!state.summerStarted)&&stats.redeploymentPending===undefined&&stats.redeploymentView===undefined);
      }
      if(stats.redeploymentDraft!==undefined){
        check((paid||state.season==='spring'&&stats.roll>1&&!stats.resupplied&&!stats.redeployed)&&obj(stats.redeploymentDraft)&&integer(stats.redeploymentDraft.ref,0,d.records.length-1));
        const draft=d.records[stats.redeploymentDraft.ref];check(draft.kind==='array');
        if(paid)check(draft.data.length<=purchased.length&&(state.season==='summer'||draft.data.length===0));
        const chosen=new Set(),sites=new Set();
        for(const entry of draft.data){
          check(obj(entry)&&integer(entry.ref,0,d.records.length-1));
          const pair=d.records[entry.ref];check(pair.kind==='array'&&pair.data.length===2);
          const i=validReserveIdentity(pair.data[0]),site=pair.data[1]?.cell;
          check(!chosen.has(i)&&coord(site)&&!sites.has(site.join(','))&&(!paid||purchased.includes(i)));
          chosen.add(i);sites.add(site.join(','));
        }
      }
      if(state.season==='winter')check(obj(stats.winter)&&integer(stats.winter.ref,0,d.records.length-1)&&d.records[stats.winter.ref].kind==='object');
    }
    if(d.dialogs.battle){
      check(obj(state.battle)&&integer(state.battle.ref,0,d.records.length-1));
      const b=Object.fromEntries(d.records[state.battle.ref].data);
      check(['attack','charge'].includes(b.action)&&['attacker','blessing','blessing-rolling','blessing-reveal','rolling','defender','resolve','revealing','complete'].includes(b.phase));
      const attackerRecord=d.markerRecords[marker(b.attacker)];
      marker(b.defender);check(obj(b.attackerCell)&&coord(b.attackerCell.cell));
      check(obj(attackerRecord.card)&&integer(attackerRecord.card.ref,0,d.records.length-1));
      const attackerCard=Object.fromEntries(d.records[attackerRecord.card.ref].data);
      const frenzy=b.action==='charge'&&attackerCard.type==='berserker';
      check(b.divineFrenzy===undefined?!frenzy:b.divineFrenzy===frenzy,'Invalid Divine Frenzy state.');
      const blessingPending=['blessing','blessing-rolling','blessing-reveal'].includes(b.phase);
      check(!blessingPending||frenzy&&!b.unarmedTarget,'Invalid blessing phase.');
      const savedStats=state.turnStats?.ref===undefined?{}:Object.fromEntries(d.records[state.turnStats.ref].data);
      const enhanced=b.blessingEnhanced===true;
      check(b.blessingEnhanced===undefined||frenzy&&typeof b.blessingEnhanced==='boolean','Invalid enhanced blessing flag.');
      check(b.blessingPerAttack===undefined||frenzy&&b.blessingPerAttack===true,'Invalid sacrifice rule.');
      if(b.blessingPerAttack===true)check(!enhanced||!b.unarmedTarget&&b.phase!=='attacker','Invalid per-attack sacrifice.');
      else check(enhanced===(frenzy&&savedStats.divineSacrifice===true),'Invalid legacy sacrifice inheritance.');
      const committedBlessing=frenzy&&!b.unarmedTarget&&b.phase!=='attacker';
      check(committedBlessing?integer(b.blessing,enhanced?2:1,enhanced?12:6):b.blessing===undefined,'Invalid Divine Frenzy blessing.');
      if(b.blessingFaces!==undefined){
        check(committedBlessing&&obj(b.blessingFaces)&&integer(b.blessingFaces.ref,0,d.records.length-1),'Invalid blessing dice reference.');
        const faces=d.records[b.blessingFaces.ref];
        check(faces.kind==='array'&&faces.data.length===(enhanced?2:1)&&faces.data.every(v=>integer(v,1,6))&&faces.data.reduce((a,v)=>a+v,0)===b.blessing,'Invalid blessing dice.');
      }else check(!enhanced||!committedBlessing,'Missing enhanced blessing dice.');
      function validFrenzyRoll(result,ref){
        if(!integer(result,1,6)||!obj(ref)||!integer(ref.ref,0,d.records.length-1))return false;
        const dice=d.records[ref.ref];
        return dice.kind==='array'&&dice.data.length===1&&dice.data[0]===result;
      }
      if(blessingPending)check(b.attackerRoll===undefined&&b.defenceRoll===undefined&&b.pendingRoll===undefined,'Premature combat roll.');
      if(frenzy){
        check(['bonus','chargeAttack','normalFlank','cavalryFlank','terrainAttack','adjacentSupport','attackGarrisonSupport','committedSupport'].every(k=>b[k]===0),'Invalid Divine Frenzy modifiers.');
        check(b.reinforcement!==true&&b.reinforcementPaid!==true,'Invalid Divine Frenzy support.');
        check(b.divineFrenzyCritical===undefined||b.divineFrenzyCritical===true,'Invalid Divine Frenzy critical rule.');
        const expectedCritical=b.divineFrenzyCritical===true&&b.attackerRoll===6?(matchModifiers.criticalAttack??2):0;
        check(b.critical===undefined||b.critical===expectedCritical,'Invalid Divine Frenzy critical result.');
        if(b.attackerRoll!==undefined)check(validFrenzyRoll(b.attackerRoll,b.attackerDice),'Invalid Divine Frenzy roll.');
      }
      for(const key of ['reinforcement','reinforcementPaid'])check(b[key]===undefined||typeof b[key]==='boolean','Invalid reinforcement state.');
      check(b.reinforcementPaid!==true||(b.reinforcement===true&&b.phase!=='attacker'),'Invalid committed reinforcement.');
      check(b.phase==='attacker'||b.reinforcement!==true||b.reinforcementPaid===true,'Uncommitted reinforcement in resolved combat.');
      if(b.phase==='rolling'){
        check(obj(b.pendingRoll)&&integer(b.pendingRoll.ref,0,d.records.length-1));
        const p=Object.fromEntries(d.records[b.pendingRoll.ref].data);check(['attacker','defender'].includes(p.side)&&(frenzy&&p.side==='attacker'?validFrenzyRoll(p.result,p.rolls):integer(p.result,1,6)));
      }
      if(['defender','resolve','revealing'].includes(b.phase))check(frenzy?validFrenzyRoll(b.attackerRoll,b.attackerDice):integer(b.attackerRoll,1,6));
      if(['resolve','revealing'].includes(b.phase))check(integer(b.defenceRoll,1,6));
    }
    for(const n of numbers)check(n<state.nextUnitNumber);
    return save;
  }
  function metadata(save) {
    const d=save.data,s=Object.fromEntries(d.records[d.state.ref].data);
    return {battlefield:d.name,turn:s.turn,season:s.deploying?'Deployment':s.season||'Complete',factions:d.map.players,mode:d.map.testingRoster?'Testing':d.map.controllers?'Custom Battle':d.map.cpuFaction==='both'?'CPU vs CPU':d.map.cpuFaction?'Play against CPU (preview)':d.preset==='quick'?'Quick Play':d.preset==='hotseat'||d.name.startsWith('Hotseat')?'Local Hotseat':'Custom Match',savedAt:save.savedAt,build:save.build};
  }
  const req = r => new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error||Error('Storage request failed.'));});
  function open() {
    return new Promise((resolve,reject)=>{
      if(!root.indexedDB){reject(Error('IndexedDB is unavailable.'));return;}
      const r=root.indexedDB.open(DB,1);
      r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains(STORE))r.result.createObjectStore(STORE,{keyPath:'id'});};
      r.onerror=()=>reject(r.error||Error('Could not open save database.'));
      r.onblocked=()=>reject(Error('Save database is blocked by another tab.'));
      r.onsuccess=()=>{r.result.onversionchange=()=>r.result.close();resolve(r.result);};
    });
  }
  async function transaction(db,mode,fn){
    const tx=db.transaction(STORE,mode),store=tx.objectStore(STORE);
    const done=new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error||Error('Save transaction aborted.'));tx.onerror=()=>{};});
    // Attach a handler immediately, even if a request rejects first.
    done.catch(()=>{});
    try{const result=await fn(store);await done;return result;}
    catch(e){try{tx.abort();}catch{}await done.catch(()=>{});throw e;}
  }
  async function migrate(db,storage){
    const warnings=[], entries=[];
    for(const [key,id] of Object.entries(legacy)){
      try{const raw=storage?.getItem(id);if(raw){const save=validate(JSON.parse(raw));entries.push([key,save]);}}
      catch(e){warnings.push(key+': '+e.message);}
    }
    await transaction(db,'readwrite',async s=>{
      if(await req(s.get('migration-v1')))return;
      for(const [key,save] of entries){
        const id=key==='manual'?'manual:legacy-v1':key;
        if(!(await req(s.get(id))))await req(s.put({id,save,token:uid(),name:key==='manual'?save.data.name+' - imported save':undefined,kind:key==='manual'?'manual':key}));
      }
      await req(s.put({id:'migration-v1',kind:'metadata',date:new Date().toISOString()}));
    });
    // Retain all legacy keys; migration marker prevents duplicate imports.
    return warnings;
  }
  const get=(db,id)=>transaction(db,'readonly',s=>req(s.get(id)));
  const list=async db=>(await transaction(db,'readonly',s=>req(s.getAll()))).filter(r=>r.kind==='manual'||r.kind==='recovery').sort((a,b)=>String(b.save?.savedAt).localeCompare(String(a.save?.savedAt)));
  function conflict(){const e=Error('Another tab changed this save. Reload the game before continuing.');e.code='SAVE_CONFLICT';return e;}
  async function writeAuto(db,entry,expected,{skipBackup=false,recovery=null}={}){
    return transaction(db,'readwrite',async s=>{
      const current=await req(s.get('auto'));
      if((current?.token??null)!==expected)throw conflict();
      if(current&&!skipBackup){let valid=true;try{validate(current.save);}catch{valid=false;}if(valid)await req(s.put({...current,id:'backup',kind:'backup'}));}
      if(current&&skipBackup)await req(s.put({...current,id:'damaged-auto',kind:'quarantine'}));
      if(recovery)await req(s.put(recovery));
      await req(s.put(entry));return entry;
    });
  }
  async function putManual(db,entry,expected=null){
    return transaction(db,'readwrite',async s=>{
      const existing=await req(s.get(entry.id));
      if((existing?.token??null)!==expected)throw conflict();
      await req(s.put(entry));return entry;
    });
  }
  async function removeManual(db,id,expected){
    return transaction(db,'readwrite',async s=>{
      const existing=await req(s.get(id));if(!existing||!['manual','recovery'].includes(existing.kind)||existing.token!==expected)throw conflict();
      await req(s.delete(id));
    });
  }
  root.TacticaSaves=Object.freeze({uid,validate,metadata,open,migrate,get,list,writeAuto,putManual,removeManual});
})(globalThis);
