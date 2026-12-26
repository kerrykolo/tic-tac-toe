const makerControl = key => document.getElementById('maker-'+key);
const makerHistory = [];
const makerMessage = text => { makerControl('message').textContent=text; };

function resetMakerTools() {
  makerHistory.length=0;
  mapEditor.classList.remove('making');
  makerControl('tools').hidden=true;
  makerMessage('');
}

function makerAction(action) {
  makerMessage('');
  try { action(); } catch (error) { makerMessage(error.message); }
}

function makerLines() {
  const count = makerControl('axis').value==='Horizontal' ? plannedMap.height : plannedMap.width;
  const select = makerControl('line');
  const previous = select.value;
  select.replaceChildren(...Array.from({length:count},(_,i)=>new Option(String(i+1),String(i))));
  if (previous && Number(previous)<count) select.value=previous;
}

function showMakerPlan(map) {
  if (!map.slots) {
    resetMakerTools();
    return false;
  }
  const {errors,warnings} = makerMap(makerBlueprint(map),map.players,true);
  mapEditor.classList.add('making');
  makerControl('tools').hidden=false;
  makerControl('undo').disabled=!makerHistory.length;
  makerLines();
  const labels = ['Northwest','Northeast',map.players===3?'South':'Southwest','Southeast'];
  makerControl('slots').replaceChildren(...map.slots.map((slot,p)=>{
    const label=document.createElement('label');
    label.textContent='Faction '+(p+1)+' ';
    const select=document.createElement('select');
    map.slots.forEach((_,i)=>select.add(new Option(labels[i],String(i))));
    select.value=String(slot);
    select.onchange=()=>makerAction(()=>{
      const next=makerBlueprint(map);
      const other=map.slots.indexOf(Number(select.value));
      next.slots=map.slots.slice();
      [next.slots[p],next.slots[other]]=[next.slots[other],slot];
      if (next.slots.at(-1)!==map.slots.at(-1)) next.site=null;
      editMakerMap(next);
      if (map.site!==null && next.site===null) makerMessage('Last faction moved. Select a new Outpost or choose during deployment.');
    });
    label.append(select);
    return label;
  }));
  renderBoard(mapPreview,mapRows(map,map.players),map);
  renderBases(mapPreview,map,map.players);
  paintFields(mapPreview,map);
  const locked=makerProtected(map);
  for (const cell of mapPreview.querySelectorAll('td:not(.void)')) {
    const i=cell.parentElement.sectionRowIndex*map.width+cell.cellIndex;
    cell.dataset.square=i;
    if (makerZone(map,map.deploymentZones,i)) cell.dataset.deployZone=map.owners[i]+1;
    if (makerZone(map,map.structureZones,i)) cell.classList.add('structure-zone');
    if (locked.has(i)) cell.dataset.protected='';
    else cell.tabIndex=0;
    if (i===map.site) cell.dataset.pin='';
    const detail=locked.has(i)?'Protected':i===map.site?'Outpost':map.tiles[i]==='B'?makerBridge(map,i):'';
    if (detail) cell.setAttribute('aria-label',cell.getAttribute('aria-label')+', '+detail);
  }
  mapProgress.textContent='Map Maker · '+map.players+' factions · '+map.towns.length+' towns';
  mapChecks.textContent=[...errors,...warnings.map(w=>'Warning · '+w)].join(' ') || 'Connected by land or bridge.';
  addQuadrant.disabled=true;
  playGenerated.disabled=errors.length>0;
  if (typeof vrRefreshMapPreview==='function') vrRefreshMapPreview();
  return true;
}

function openMakerMap(map) {
  plannedMap=map;
  visibleQuadrants=map.players;
  mapForm.elements.players.value=String(map.players);
  showMapPlan();
}

function editMakerMap(record) {
  const {map}=makerMap(record,plannedMap.players,true);
  makerHistory.push(makerBlueprint(plannedMap));
  openMakerMap(map);
}

function newMakerMap() {
  const players=Number(mapForm.elements.players.value);
  const {quadrants}=battlefieldLayout(players);
  const grid=blankBattlefield(players,quadrants,16,players===2?8:16);
  const record={version:1,slots:quadrants.map((_,i)=>i),terrain:grid.tiles.join(''),site:null,seed:'manual'};
  resetMakerTools();
  openMakerMap(makerMap(record,players).map);
}

function convertMakerMap() {
  if (plannedMap?.slots) return;
  if (!plannedMap || plannedMap.players!==Number(mapForm.elements.players.value)) {
    throw Error('Generate a map for this player count or choose New blank map.');
  }
  const map=plannedMap;
  const locked=makerProtected(map);
  const record=makerBlueprint(map);
  record.slots=map.quadrants.map((_,i)=>i);
  record.site=null;
  record.terrain=map.tiles.map((tile,i)=>locked.has(i)?'.':tile).join('');
  openMakerMap(makerMap(record,map.players,true).map);
  if (record.terrain!==map.tiles.join('')) makerMessage('Restored protected Safe Haven surroundings to plains.');
}

function paintMakerTile(i) {
  const map=plannedMap;
  const tool=makerControl('tool').value;
  if (makerProtected(map).has(i)) throw Error('Protected Safe Haven area.');
  const next=makerBlueprint(map);
  const tiles=map.tiles.slice();
  if (tool==='O') next.site=i;
  else if (tool==='X' && i===map.site) next.site=null;
  else {
    if (tool==='B' && (tiles[i]!=='R' || !makerBridge(map,i))) throw Error('Choose water with opposite banks and water on both sides.');
    if (tool==='R' && (tiles[i]==='T' || i===map.site)) throw Error('Erase the structure first.');
    if (tool==='T' && tiles[i]!=='.') throw Error('Place a town on open plains.');
    tiles[i]=tool==='X' ? (tiles[i]==='B'?'R':'.') : tool;
  }
  next.terrain=tiles.join('');
  editMakerMap(next);
}

mapPreview.addEventListener('click',event=>{
  const cell=event.target.closest('td[data-square]');
  if (plannedMap?.slots && cell) makerAction(()=>paintMakerTile(Number(cell.dataset.square)));
});
mapPreview.addEventListener('keydown',event=>{
  if (!event.target.matches('td[data-square]') || !['Enter',' '].includes(event.key)) return;
  event.preventDefault();
  event.target.click();
  mapPreview.querySelector('[data-square="'+event.target.dataset.square+'"]')?.focus();
});
makerControl('axis').onchange=makerLines;
makerControl('river').onclick=()=>makerAction(()=>{
  const horizontal=makerControl('axis').value==='Horizontal';
  const line=Number(makerControl('line').value);
  const locked=makerProtected(plannedMap);
  const next=makerBlueprint(plannedMap);
  next.terrain=plannedMap.tiles.map((tile,i)=>{
    const axis=horizontal?Math.floor(i/plannedMap.width):i%plannedMap.width;
    if (axis!==line || tile===' ') return tile;
    if (locked.has(i) || tile==='T' || i===next.site) throw Error('River intersects protected land or a structure. Choose another line.');
    return 'R';
  }).join('');
  editMakerMap(next);
});
makerControl('undo').onclick=()=>makerAction(()=>{
  openMakerMap(makerMap(makerHistory.pop(),plannedMap.players,true).map);
});
makerControl('random').onclick=()=>{ resetMakerTools(); planMap(); };
makerControl('blank').onclick=()=>makerAction(newMakerMap);
makerControl('edit').onclick=()=>makerAction(convertMakerMap);
makerControl('save').onclick=()=>makerAction(()=>{
  const name=mapForm.elements.battlefieldName.value.trim();
  if (!name) throw Error('Enter a battlefield name.');
  convertMakerMap();
  const record=makerBlueprint(plannedMap);
  makerMap(record,plannedMap.players);
  const key=makerStore+name;
  if (localStorage.getItem(key)!==null && !confirm('Replace saved map “'+name+'”?')) return;
  localStorage.setItem(key,JSON.stringify(record));
  makerOptions(makerControl('list'));
  makerControl('list').value=key;
  makerMessage('Saved “'+name+'” on this device.');
});
makerControl('load').onclick=()=>makerAction(()=>{
  const key=makerControl('list').value;
  const map=readMakerMap(key,standaloneEditor?lobbyRoster.length:undefined);
  resetMakerTools();
  openMakerMap(map);
  mapForm.elements.battlefieldName.value=key.slice(makerStore.length);
});
