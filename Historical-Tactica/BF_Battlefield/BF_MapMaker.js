// Compact map-only records. Never accept owners, controllers or deployment zones from storage or a peer.
function makerBlueprint(map) {
  return {version:1, slots:map.slots, terrain:map.tiles.join(''), site:map.site, seed:map.seed};
}

function makerArea(map, index, diagonals = true) {
  return cellsInRange(index % map.width, Math.floor(index / map.width), 1, map.height,
    row => Array.from({length:map.width}, (_, x) => row * map.width + x), diagonals);
}

function makerProtected(map) {
  return new Set(map.homelands.flatMap(home =>
    [home.index, ...home.safeHavens.flatMap(i => makerArea(map, i))]).filter(i => map.owners[i] >= 0));
}

function makerZone(map, zones, i) {
  return inMapZone(zones[map.owners[i]], i % map.width, Math.floor(i / map.width));
}

function makerBridge(map, i) {
  const wet = n => map.tiles[n] === 'R';
  const dry = n => map.owners[n] >= 0 && !['B','R'].includes(map.tiles[n]);
  if (i % map.width === 0 || i % map.width === map.width - 1) return null;
  const [n,s,w,e] = [i-map.width,i+map.width,i-1,i+1];
  if (wet(n) && wet(s) && dry(w) && dry(e)) return 'horizontal';
  if (wet(w) && wet(e) && dry(n) && dry(s)) return 'vertical';
  return null;
}

function makerRoute(map, origin, blocked) {
  const seen = new Set([origin]);
  for (const i of seen) {
    for (const next of makerArea(map, i, false)) {
      if (map.owners[next] >= 0 && !blocked.has(next) && map.tiles[next] !== 'R') seen.add(next);
    }
  }
  return seen;
}

function makerMap(record, players, draft = false) {
  const {version, slots, terrain, site, seed} = record;
  const width = 16, height = players === 2 ? 8 : 16;
  if (version !== 1 || ![2,3,4].includes(players) || !Array.isArray(slots) ||
      slots.length !== players || new Set(slots).size !== players ||
      !slots.every(i => Number.isInteger(i) && i >= 0 && i < players) ||
      typeof terrain !== 'string' || terrain.length !== width * height || /[^ .FHDRBT]/.test(terrain) ||
      typeof seed !== 'string' || seed.length > 64 || !(site === null || Number.isInteger(site))) {
    throw Error('Invalid Map Maker record or player count.');
  }
  const layout = battlefieldLayout(players);
  const grid = blankBattlefield(players, layout.quadrants, width, height);
  const order = items => slots.map(slot => items[slot]);
  const homelands = order(createHomelands(layout.quadrants,width)).map((home,player) => ({...home,player}));
  const bases = homelands.map(({index,player}) => ({index,player}));
  const owners = grid.owners.map(slot => slots.indexOf(slot));
  const tiles = [...terrain];
  const indices = tiles.map((_,i) => i);
  const map = {players,width,height,slots,site,seed,tiles,owners,bases,homelands,
    quadrants:order(layout.quadrants), starts:order(grid.starts),
    deploymentZones:order(layout.deploymentZones), structureZones:order(layout.structureZones),
    generatorVersion:9, forest:'none', hills:'none', roads:tiles.includes('D')?'on':'none', flow:'none',
    fields:homelandFields(bases.map(b=>b.index),width),
    roadMasks:fixedRoadMasks(tiles,width,bases.map(b=>b.index)), townSpacing:3};
  const locked = makerProtected(map);
  const fail = message => { throw Error(message); };
  const errors = [], warnings = [];
  const position = i => String.fromCharCode(65+i%width)+(1+Math.floor(i/width));
  const deploy = i => makerZone(map,map.deploymentZones,i);
  const structure = i => makerZone(map,map.structureZones,i);
  const spaced = i => !makerArea(map,i).some(j => j!==i && tiles[j]==='T');
  for (const i of indices) {
    if ((owners[i]<0) !== (tiles[i]===' ')) fail('Outside the battlefield.');
    if (locked.has(i) && tiles[i]!=='.') fail('Safe Havens and their surroundings must stay clear.');
    if (tiles[i]==='D' && !map.roadMasks[i]) errors.push('Erase isolated road at '+position(i)+'.');
    if (tiles[i]==='B' && !makerBridge(map,i)) errors.push('Repair bridge at '+position(i)+'.');
  }
  const towns = indices.filter(i=>tiles[i]==='T');
  for (const i of towns) {
    if (deploy(i) || !spaced(i) || towns.some(j=>j!==i &&
        Math.abs(i%width-j%width)+Math.abs(Math.floor(i/width)-Math.floor(j/width))<3)) {
      fail('Keep towns outside deployment and at least three squares apart.');
    }
  }
  map.towns = towns.map(index=>({index,player:owners[index],kind:structure(index)?'Centre':'Flank'}));
  const sites = indices.filter(i=>owners[i]===players-1 && structure(i) && !locked.has(i) &&
    ['.','F','H'].includes(tiles[i]) && spaced(i));
  if (site!==null && !sites.includes(site)) fail('Choose open land, hill or forest in the last faction’s red zone, clear of towns. Erase a pinned Outpost before replacing its terrain.');
  map.outpostTiles = site===null ? sites : [site];
  if (!sites.length) errors.push('Leave a legal Outpost site for the last faction.');
  const blocked = new Set(homelands.flatMap(h=>h.safeHavens));
  // Opposing Main Bases are objectives, never transit squares.
  for (const base of bases) blocked.add(base.index);
  const reached = makerRoute(map,bases[0].index,blocked);
  if (bases.some(b=>!makerArea(map,b.index,false).some(i=>reached.has(i)))) errors.push('Connect all bases by land or bridge.');
  for (const {player,index} of bases) {
    const spaces = indices.filter(i=>owners[i]===player && deploy(i) && tiles[i]!=='R');
    if (spaces.length<16) fail('Reserve at least 16 deployment tiles per faction.');
    const local = makerRoute(map,index,blocked);
    const usable = spaces.filter(i=>local.has(i) || homelands[player].safeHavens.includes(i));
    if (usable.length<16) errors.push('Reconnect deployment land for faction '+(player+1)+'.');
  }
  for (const i of [...towns,...map.outpostTiles]) {
    if (!reached.has(i)) warnings.push('Isolated objective at '+position(i)+'.');
  }
  if (!draft && errors.length) fail(errors[0]);
  return {map,errors,warnings};
}

const makerStore = 'taktikka.maps.v1/';
function makerOptions(select, players) {
  const previous = select.value;
  select.replaceChildren(new Option(players?'Default battlefield':'Choose a saved map',''));
  try {
    for (const key of Object.keys(localStorage).sort()) {
      if (!key.startsWith(makerStore)) continue;
      try {
        const count = JSON.parse(localStorage.getItem(key)).slots.length;
        if (!players || players===count) select.add(new Option(key.slice(makerStore.length)+' · '+count+'P',key));
      } catch { /* A damaged entry must not hide other maps. */ }
    }
    if ([...select.options].some(o=>o.value===previous)) select.value=previous;
  } catch { select.options[0].text += ' · storage unavailable'; }
}

function readMakerMap(key, players) {
  if (!key.startsWith(makerStore)) throw Error('Choose a saved map.');
  const record = JSON.parse(localStorage.getItem(key));
  if (!record) throw Error('Saved map unavailable.');
  return makerMap(record,players ?? record.slots.length).map;
}
