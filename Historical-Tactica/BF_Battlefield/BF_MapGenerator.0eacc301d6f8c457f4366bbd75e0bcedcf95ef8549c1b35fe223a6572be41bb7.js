const mapGeneratorVersion = 9;

function createHomelands(quadrants, width) {
  return quadrants.map(([left, top], player) => {
    const right = player === 1 || player === 3;
    const bottom = top > 0;
    const x = left + (right ? 7 : 0);
    const y = top + (bottom ? 7 : 0);
    const dx = right ? -1 : 1;
    const dy = bottom ? -1 : 1;
    return {
      player,
      index: (y + dy) * width + x + dx,
      safeHavens: [y * width + x, y * width + x + dx, (y + dy) * width + x],
    };
  });
}

function homelandFields(baseTiles, width) {
  return baseTiles.flatMap(index => {
    const top = Math.floor(index / width / 4) * 4;
    const left = Math.floor(index % width / 4) * 4;
    return Array.from({length: 16}, (_, i) => (top + Math.floor(i / 4)) * width + left + i % 4);
  });
}

// The fixed battlefield is shared by local, online and CPU presets.
function fixedRoadMasks(tiles, width, bases) {
  return tiles.map((tile, index) => {
    if (tile !== 'D') return 0;
    const x = index % width;
    const adjacent = [index - width, x < width - 1 ? index + 1 : -1,
      index + width, x ? index - 1 : -1];
    return adjacent.reduce((mask, neighbor, bit) =>
      ['D', 'B', 'T'].includes(tiles[neighbor]) || bases.includes(neighbor)
        ? mask | (1 << bit) : mask, 0);
  });
}

function inMapZone(zone, x, y) {
  const [left, top, width, height] = zone;
  return x >= left && x < left + width && y >= top && y < top + height;
}

function battlefieldLayout(players) {
  const layouts = {
    2: [[0, 0], [8, 0]],
    3: [[0, 0], [8, 0], [4, 8]],
    4: [[0, 0], [8, 0], [0, 8], [8, 8]],
  };
  const deploymentZones = players === 4
    ? [[0, 0, 4, 4], [12, 0, 4, 4], [0, 12, 4, 4], [12, 12, 4, 4]]
    : [[0, 0, 4, 8], [12, 0, 4, 8], [4, 12, 8, 4]].slice(0, players);
  const structureZones = players === 4
    ? [[4, 4, 4, 4], [8, 4, 4, 4], [4, 8, 4, 4], [8, 8, 4, 4]]
    : [[5, 1, 3, 6], [8, 1, 3, 6], [5, 8, 6, 3]].slice(0, players);
  return { quadrants: layouts[players], deploymentZones, structureZones };
}

function blankBattlefield(players, quadrants, width, height) {
    const tiles = Array(width * height).fill(' ');
    const owners = tiles.map(() => -1);
    const starts = quadrants.map(([x, y], player) => {
      for (let row = y; row < y + 8; row++) {
        for (let col = x; col < x + 8; col++) {
          tiles[row * width + col] = '.';
          owners[row * width + col] = player;
        }
      }
      const localStartX = players === 3 && player === 2 ? 4 : player % 2 ? 5 : 2;
      const startY = y + (y > 0 ? 7 : 0);
      const inward = y > 0 ? -width : width;
      const center = startY * width + x + localStartX;
      return [center, center - 1, center + 1, center + inward];
    });
    return { tiles, owners, starts };
}

function generateBattleMap(seed, players, { generatorVersion = mapGeneratorVersion, roads='on', forest = 'medium', hills = 'medium', flow = 'horizontal' } = {}) {
  if (![8, 9].includes(generatorVersion)) throw new Error('Unsupported map generator version.');
  const useV9 = generatorVersion === 9;
  const requestedTerrain = {forest, hills, flow, roads};
  const { quadrants, deploymentZones, structureZones } = battlefieldLayout(players);
  const townSpacing = useV9 ? 3 : players === 4 ? 7 : 8;
  const density = useV9 ? {none:0,low:3,medium:5,high:7} : { low: 5, medium: 10, high: 15 };
  if(useV9){
    const resolve=(value,channel,choices)=>{
      if(value!=='random')return value;
      let h=2166136261;
      for(const c of JSON.stringify([seed,players,channel]))h=Math.imul(h^c.codePointAt(0),16777619);
      return choices[Math.floor((h>>>0)*choices.length/4294967296)];
    };
    forest=resolve(forest,'forest',Object.keys(density));
    hills=resolve(hills,'hills',Object.keys(density));
    flow=resolve(flow,'river',['none','vertical','horizontal']);
    roads=resolve(roads,'roads',['none','on']);
    if (!['none','on'].includes(roads)) throw new Error('Choose a road setting.');
  }
  if (!quadrants) throw new Error('Choose 2, 3, or 4 players.');
  if (!Object.hasOwn(density, forest) || !Object.hasOwn(density, hills)) throw new Error('Choose a terrain density.');
  if (!['horizontal', 'vertical', 'none'].includes(flow)) throw new Error('Choose a river direction.');

  function seededRandom(attempt) {
    let state = 2166136261;
    for (const character of JSON.stringify([generatorVersion, seed, players, forest, hills, flow, attempt])) {
      state = Math.imul(state ^ character.codePointAt(0), 16777619);
    }
    return limit => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return Math.floor(state / 4294967296 * limit);
    };
  }

  const width = 16;
  const height = players === 2 ? 8 : 16;
  const steps = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const neighbors = index => {
    const x = index % width;
    const y = Math.floor(index / width);
    return steps.filter(([dx, dy]) => x + dx >= 0 && x + dx < width && y + dy >= 0 && y + dy < height)
      .map(([dx, dy]) => (y + dy) * width + x + dx);
  };
  const gridDistance = (a, b) => Math.abs(a % width - b % width) +
    Math.abs(Math.floor(a / width) - Math.floor(b / width));

  const homelands = createHomelands(quadrants, width);
  const bases = homelands.map(({ index, player }) => ({ index, player }));
  const baseTiles = bases.map(({ index }) => index);
  const homelandTiles = new Set(homelands.flatMap(({ index, safeHavens }) => [index, ...safeHavens]));
  const havenHomes = new Map(homelands.flatMap(home => home.safeHavens.map(index => [index, home])));
  const baseHomes = new Map(homelands.map(home => [home.index, home]));
  function routeNeighbors(index, player) {
    const haven = havenHomes.get(index);
    const adjacent = neighbors(index);
    if (haven) return [haven.index, ...adjacent.filter(next => havenHomes.get(next) === haven)];
    const base = baseHomes.get(index);
    return [...adjacent.filter(next => !havenHomes.has(next)),
      ...(base?.player === player ? base.safeHavens : [])];
  }
  if (baseTiles.some((base, player) => baseTiles.slice(0, player).some(other => gridDistance(base, other) < 13))) {
    throw new Error('Homeland bases are too close together.');
  }

  const fields = useV9 ? homelandFields(baseTiles, width) : [];
  let riverLines = [];
  if (flow !== 'none') {
    const horizontal = flow === 'horizontal';
    // Keep straight rivers on the established axes through the first quadrant.
    const offsets = useV9 ? Array.from({length:(horizontal?height:width)-2},(_,i)=>i+1) : horizontal ? [3, 4, 5] : [4, 5, 6, 7];
    riverLines = offsets.map(offset => Array.from({ length: horizontal ? width : height }, (_, step) =>
      horizontal ? offset * width + step : step * width + offset
    )).filter(line => line.every(index => {
      // Keep land on both banks, including along the staggered board's cutouts.
      const bankStep = horizontal ? width : 1;
      if (useV9 && ![-bankStep,bankStep].every(delta=>quadrants.some(([x,y])=>inMapZone([x,y,8,8],(index+delta)%width,Math.floor((index+delta)/width)))))return false;
      if (useV9 && (fields.includes(index)||!quadrants.some(([x,y])=>inMapZone([x,y,8,8],index%width,Math.floor(index/width)))))return false;
      if (homelandTiles.has(index)) return false;
      return players !== 4 || !deploymentZones.some(zone =>
        inMapZone(zone, index % width, Math.floor(index / width))
      );
    }));
    if (!riverLines.length) throw new Error('No river route fits this layout.');
  }

  for (let attempt = 0; attempt < 128; attempt++) {
    const random = seededRandom(attempt);
    const { tiles, owners, starts } = blankBattlefield(players, quadrants, width, height);
    const protectedTiles = new Set(starts.flatMap(zone => {
      const [center, , , exit] = zone;
      return [...zone, exit + (exit - center)];
    }));

    if (riverLines.length) {
      riverLines[random(riverLines.length)].forEach((index, step) => {
        tiles[index] = [2, 5].includes(step % 8) ? 'B' : 'R';
      });
    }

    for(const i of fields)protectedTiles.add(i);
    for (const index of homelandTiles) protectedTiles.add(index);

    if(!useV9) for (const player of quadrants.keys()) {
      for (const [terrain, count] of [['F', density[forest]], ['H', density[hills]]]) {
        const open = tiles.flatMap((tile, i) => tile === '.' && owners[i] === player && !protectedTiles.has(i) ? [i] : []);
        const cluster = [];
        for (let i = 0; i < count; i++) {
          const fringe = [...new Set(cluster.flatMap(neighbors))]
            .filter(index => tiles[index] === '.' && owners[index] === player && !protectedTiles.has(index));
          const choices = fringe.length ? fringe : open;
          const tile = choices[random(choices.length)];
          tiles[tile] = terrain;
          cluster.push(tile);
          open.splice(open.indexOf(tile), 1);
        }
      }
    }

    function distances(origins, player = null) {
      const result = new Map(origins.map(origin => [origin, 0]));
      const queue = [...origins];
      for (let i = 0; i < queue.length; i++) {
        for (const next of routeNeighbors(queue[i], player)) {
          if (tiles[next] === ' ' || tiles[next] === 'R' || result.has(next)) continue;
          if (baseHomes.has(next) && baseHomes.get(next).player !== player) continue;
          result.set(next, result.get(queue[i]) + 1);
          queue.push(next);
        }
      }
      return result;
    }

    const paths = starts.map((zone, player) => distances([zone[0]], player));
    const passableCount = tiles.filter(tile => tile !== ' ' && tile !== 'R').length;
    if (paths.some(path => path.size !== passableCount - (players - 1) * 4) || [...protectedTiles].some(i => tiles[i] !== '.')) continue;

    const candidates = quadrants.map(([x, y], player) => {
      const center = (y + 3) * width + x + 3;
      return tiles.flatMap((tile, index) => {
        if (tile !== '.' || owners[index] !== player || protectedTiles.has(index) ||
          !inMapZone(structureZones[player], index % width, Math.floor(index / width))) return [];
        return [{ index, centerDistance: gridDistance(index, center), tie: random(1000) }];
      }).sort((a, b) => a.centerDistance - b.centerDistance || a.tie - b.tie);
    });
    const outpostOwner = players - 1;
    const outpostCandidates = tiles.flatMap((tile, index) => {
      const inZone = inMapZone(structureZones[outpostOwner], index % width, Math.floor(index / width));
      return owners[index] === outpostOwner && inZone && ['.', 'H', 'F'].includes(tile) &&
        !homelandTiles.has(index) ? [index] : [];
    });
    if (useV9) {
      for (const player of quadrants.keys()) {
        const flank = tiles.flatMap((tile,index) => {
          if (owners[index] !== player || tile !== '.' || protectedTiles.has(index)) return [];
          const x = index % width, y = Math.floor(index / width);
          if (inMapZone(deploymentZones[player],x,y) || inMapZone(structureZones[player],x,y)) return [];
          return [{index, tie:random(100000)}];
        });
        candidates.push(flank.sort((a,b)=>a.tie-b.tie));
      }
      if (candidates.some(list=>!list.length)) continue;
    }
    const chosen = [];
    function placeTowns(player) {
      if (player === candidates.length) return outpostCandidates.some(index => !chosen.includes(index));
      for (const { index } of candidates[player]) {
        if (chosen.some(town => gridDistance(index, town) < townSpacing)) continue;
        chosen.push(index);
        if (placeTowns(player + 1)) return true;
        chosen.pop();
      }
      return false;
    }
    if (!placeTowns(0)) continue;
    const towns = chosen.map((index, slot) => {
      const player = slot % players;
      tiles[index] = 'T';
      return { index, player, ...(useV9 ? {kind:slot<players?'Centre':'Flank'} : {}), distance: paths[player].get(index) };
    });
    const outpostTiles = outpostCandidates.filter(index => !chosen.includes(index));
    const deploymentSpaces = quadrants.map(() => 0);
    for (const [index, player] of owners.entries()) {
      if (player < 0 || ['T', 'R'].includes(tiles[index]) || baseHomes.has(index)) continue;
      if (!inMapZone(deploymentZones[player], index % width, Math.floor(index / width))) continue;
      deploymentSpaces[player]++;
    }
    if (deploymentSpaces.some(count => count === 0)) continue;
    const townDistances = distances(chosen, 0);
    const openingTownDistance = Math.min(...tiles.flatMap((tile, index) =>
      owners[index] === 0 && tile !== 'T' && tile !== 'R' && !baseHomes.has(index) &&
        inMapZone(deploymentZones[0], index % width, Math.floor(index / width)) ? [townDistances.get(index)] : []
    ));
    let extra={};
    if(useV9){
      const roadMasks=tiles.map(()=>0);
      function route(start,end){
        const dist=tiles.map(()=>Infinity), prev=[], queue=[start];
        dist[start]=0;
        while(queue.length){
          queue.sort((a,b)=>dist[b]-dist[a]);
          const i=queue.pop();
          if(i===end)break;
          for(const j of neighbors(i)){
            if(j!==end && (homelandTiles.has(j)||' RT'.includes(tiles[j])))continue;
            if((tiles[i]==='B'||tiles[j]==='B')&&((Math.abs(i-j)===1)===(flow==='horizontal')))continue;
            const cost=dist[i]+({F:35,H:60,D:3,B:6}[tiles[j]]||10)+random(4);
            if(cost>=dist[j])continue;
            dist[j]=cost;prev[j]=i;if(!queue.includes(j))queue.push(j);
          }
        }
        if(!Number.isFinite(dist[end]))return false;
        const bit=d=>d===1?2:d===-1?8:d===width?4:1;
        for(let i=end;i!==start;i=prev[i]){
          const j=prev[i];
          roadMasks[i]|=bit(j-i);roadMasks[j]|=bit(i-j);
          if(i!==end&&tiles[i]!=='B')tiles[i]='D';
        }
        return true;
      }
      if(roads!=='none'){
      if(!chosen.slice(0,players).every((t,p)=>route(baseTiles[p],t)))continue;
      const linked=[chosen[0]],remaining=chosen.slice(1,players);
      while(remaining.length){
        const [a,b]=linked.flatMap(a=>remaining.map(b=>[a,b])).sort(([a,b],[c,d])=>gridDistance(a,b)-gridDistance(c,d))[0];
        if(!route(a,b))break;
        linked.push(b);remaining.splice(remaining.indexOf(b),1);
      }
      if(remaining.length)continue;
      if (!chosen.slice(players).every((flank,p)=>{
        const foreign = linked.filter(t=>owners[t]!==p);
        foreign.sort((a,b)=>gridDistance(a,flank)-gridDistance(b,flank));
        return foreign.some(t=>route(flank,t));
      })) continue;
      // Reject solid road squares, including those formed by separate routes.
      if (tiles.some((t,i)=>t==='D' && i%width<width-1 &&
          tiles[i+1]==='D' && tiles[i+width]==='D' && tiles[i+width+1]==='D')) continue;
      }
      // Grow one connected patch per quadrant after roads and settlements are fixed.
      function growPatch(player,terrain,size){
        if(!size)return true;
        const available=new Set(tiles.flatMap((t,i)=>t==='.' && owners[i]===player &&
          !protectedTiles.has(i) && !neighbors(i).some(n=>tiles[n]===terrain) ? [i] : []));
        while(available.size>=size){
          const frontier=new Set([[...available][random(available.size)]]);
          const patch=[];
          while(frontier.size && patch.length<size){
            const cell=[...frontier][random(frontier.size)];
            frontier.delete(cell);
            available.delete(cell);
            patch.push(cell);
            for(const next of neighbors(cell))if(available.has(next))frontier.add(next);
          }
          if(patch.length===size){
            for(const i of patch)tiles[i]=terrain;
            return true;
          }
        }
        return false;
      }
      if(!quadrants.every((_,p)=>growPatch(p,'F',density[forest]) && growPatch(p,'H',density[hills])))continue;
      const sites=outpostTiles.filter(i=>tiles[i]!=='D');
      if(!sites.length)continue;
      extra={requestedTerrain,roads,roadMasks,fields,outpostTiles:sites,generatorVersion};
    }
    return { seed, players, forest, hills, flow, quadrants, width, height, tiles, owners, starts, towns, bases, homelands, outpostTiles, deploymentZones, structureZones, townSpacing, openingTownDistance,...extra };
  }
  throw new Error('No connected layout with a legal outpost tile was found for this seed. Try another seed.');
}
