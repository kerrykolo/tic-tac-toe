// Visual-only terrain composition. No gameplay RNG, mutation or per-turn work.
const vrTerrainPreferenceKey='tactica.terrain-display.v2';
// Keep the v1 seed salt stable: layout choices are backwards-compatible within this asset catalog.
const vrTerrainLayoutVersion='terrain-v1';
const vrTerrainCompositionVersion='1.2.1';
const vrTerrainDefaults=Object.freeze({labels:false,townPosition:70,color1:'#ff4545',color2:'#369aff',color3:'#50d361',color4:'#ffda32',appearance:'diorama',townScale:120,forestScale:120,decorations:true,overflow:true,grid:100,treeScale:200,groundScale:250,maxOverflow:75,anchor:45});
function vrNormaliseTerrainDisplay(raw={}){
  raw=raw||{};
  const range=(key,min,max)=>typeof raw[key]==='number'&&Number.isFinite(raw[key])?Math.min(max,Math.max(min,Math.round(raw[key]/5)*5)):vrTerrainDefaults[key];
  return {appearance:['enhanced','classic','diorama'].includes(raw.appearance)?raw.appearance:vrTerrainDefaults.appearance,
    labels:raw.labels===true,
    townPosition:range('townPosition',40,100),
    ...Object.fromEntries([1,2,3,4].map(i=>{
      const key='color'+i;
      return [key,/^#[0-9a-f]{6}$/i.test(raw[key])?raw[key]:vrTerrainDefaults[key]];
    })),
    decorations:typeof raw.decorations==='boolean'?raw.decorations:true,
    overflow:typeof raw.overflow==='boolean'?raw.overflow:true,
    townScale:range('townScale',75,150),forestScale:range('forestScale',75,150),
    grid:range('grid',0,100),treeScale:range('treeScale',75,200),groundScale:range('groundScale',50,250),
    maxOverflow:range('maxOverflow',0,75),anchor:range('anchor',35,90)};
}
let vrTerrainDisplay=vrNormaliseTerrainDisplay();
// Adopt the new art and label defaults once, keeping other local adjustments.
try{
  const saved=localStorage.getItem(vrTerrainPreferenceKey);
  if(saved)vrTerrainDisplay=vrNormaliseTerrainDisplay(JSON.parse(saved));
  else{
    const legacy=JSON.parse(localStorage.getItem('tactica.terrain-display.v1')||'null');
    if(legacy){
      vrTerrainDisplay=vrNormaliseTerrainDisplay({...legacy,appearance:'diorama',labels:false});
      localStorage.setItem(vrTerrainPreferenceKey,JSON.stringify(vrTerrainDisplay));
    }
  }
}catch{}
function vrVisualHash(value){
  let h=2166136261;
  for(let i=0;i<value.length;i++){h^=value.charCodeAt(i);h=Math.imul(h,16777619);}
  h^=h>>>16;h=Math.imul(h,0x85ebca6b);h^=h>>>13;h=Math.imul(h,0xc2b2ae35);h^=h>>>16;
  return h>>>0;
}
function vrTerrainSeed(map){
  return JSON.stringify([vrTerrainLayoutVersion,map.seed??null,map.width,map.height,map.tiles]);
}
// Reusable four-neighbour geometry; never wrap across rows or connect to a void.
const vrTerrainDirections=Object.freeze([{bit:1,dx:0,dy:-1},{bit:2,dx:1,dy:0},{bit:4,dx:0,dy:1},{bit:8,dx:-1,dy:0}]);
function vrTerrainNeighbourIndex(map,index,direction){
  const x=index%map.width+direction.dx,y=Math.floor(index/map.width)+direction.dy;
  return x<0||y<0||x>=map.width||y>=map.height?null:y*map.width+x;
}
function vrTerrainNeighbour(map,index,direction){
  const neighbour=vrTerrainNeighbourIndex(map,index,direction);
  return neighbour===null?null:map.tiles[neighbour];
}
// Directional ground overlays are sliced into their host and neighbouring cell
// backgrounds. No overflow DOM, event target, stacking context or geometry changes.
// CSS background-position percentages operate on (tile size - image size).
function vrTerrainDirectionalFootprint(map,index,orientation,geometry,blocked){
  const horizontal=orientation==='horizontal';
  const size=horizontal?[geometry.length,geometry.width]:[geometry.width,geometry.length];
  const delta=geometry.length-100;
  const spills=[];
  if(delta>0){
    for(const d of vrTerrainDirections){
      if(horizontal?!d.dx:!d.dy)continue;
      const target=vrTerrainNeighbourIndex(map,index,d);
      if(target===null||blocked.has(target)||!geometry.eligible.includes(map.tiles[target]))continue;
      const positive=(horizontal?d.dx:d.dy)>0;
      const position=positive?(100+delta/2)/delta*100:(delta/2-100)/delta*100;
      const edge=horizontal?(positive?'left':'right'):(positive?'top':'bottom');
      spills.push({index:target,edge,position:horizontal?[position,50]:[50,position]});
    }
  }
  return {size,spills};
}
function vrTerrainConnectionMask(map,index,connects){
  return vrTerrainDirections.reduce((mask,d)=>mask|(connects.includes(vrTerrainNeighbour(map,index,d))?d.bit:0),0);
}
function vrTerrainWaterMask(map,index,connects){
  let mask=vrTerrainConnectionMask(map,index,connects);
  // Continue an existing straight channel to an actual outer boundary or void;
  // never extend through an ordinary land cell. Isolated water is a small pool.
  for(const d of vrTerrainDirections){
    const opposite=((d.bit<<2)|(d.bit>>2))&15;
    const tile=vrTerrainNeighbour(map,index,d);
    if((mask&opposite)&& (tile===null||tile===' '))mask|=d.bit;
  }
  return mask;
}
function vrTerrainBridgeOrientation(mask,flow){
  const ns=Number(Boolean(mask&1))+Number(Boolean(mask&4));
  const ew=Number(Boolean(mask&2))+Number(Boolean(mask&8));
  // Crossing is perpendicular to the dominant channel; ambiguous junctions use map flow.
  return ns>ew?'horizontal':ew>ns?'vertical':flow==='horizontal'?'vertical':'horizontal';
}
// Pure planner: the caller supplies reserved structure indices, not live units.
// Tall scenery crosses only the top edge into another eligible square, never the board edge.
function vrTerrainPlan(map,reserved=[],registry=vrTerrainAssetRegistry){
  const blocked=new Set(reserved);
  for(const base of map.bases??[])blocked.add(base.index);
  for(const homeland of map.homelands??[]){blocked.add(homeland.index);for(const i of homeland.safeHavens??[])blocked.add(i);}
  const seed=vrTerrainSeed(map);
  return map.tiles.flatMap((code,index)=>{
    const assets=Object.hasOwn(registry,code)?registry[code]:null;
    if(!assets||blocked.has(index))return [];
    const rand=channel=>vrVisualHash(seed+':'+index+':'+channel);
    const above=index-map.width;
    const side=rand('side')%2===0?'left':'right';
    const low=assets.low?.length&&rand('low')%4!==0?assets.low[rand('low-asset')%assets.low.length]:null;
    const tall=assets.tall?.length&&rand('tall')%13===0?assets.tall[rand('tall-asset')%assets.tall.length]:null;
    // Register additional ground variants without a new renderer; use an independent channel.
    const variants=assets.groundVariants?.length?assets.groundVariants:[assets.ground];
    const entry={index,ground:variants[rand('ground')%variants.length],side,low,tall,
      overflow:Boolean(tall&&above>=0&&!blocked.has(above)&&map.tiles[above]===code)};
    if(assets.connections){
      const mask=vrTerrainWaterMask(map,index,assets.connects);
      const choices=assets.connections[mask];
      entry.connectionMask=mask;
      entry.connection=choices[rand('connected-ground')%choices.length];
      if(assets.bridges){
        entry.bridgeOrientation=(map.slots && makerBridge(map,index)) || vrTerrainBridgeOrientation(mask,map.flow);
        entry.bridge=assets.bridges[entry.bridgeOrientation];
        if(assets.bridgeFootprint)entry.directional=vrTerrainDirectionalFootprint(map,index,entry.bridgeOrientation,assets.bridgeFootprint,blocked);
      }
    }
    return [entry];
  });
}
const vrDirectionalEdges=['top','right','bottom','left'];
const vrDirectionalProperties=['--vr-directional-core-image','--vr-directional-core-size',...vrDirectionalEdges.flatMap(edge=>['image','size','position'].map(property=>'--vr-directional-'+edge+'-'+property))];
const vrTerrainCellProperties=[...vrDirectionalProperties,'--vr-connected-image','--vr-bridge-image','--vr-ground-image','--vr-low-image','--vr-low-width','--vr-low-aspect','--vr-tall-image','--vr-tall-aspect','--vr-tall-width-cap','--vr-side','--vr-overflow-allowed'];
let vrTerrainCache=null,vrPreviewTerrainCache=null;
function vrTerrainSupported(map=matchMap){
  // Any valid battlefield geometry, irrespective of preset, title, CPU or network role.
  return Boolean(map&&Number.isInteger(map.width)&&map.width>0&&Number.isInteger(map.height)&&map.height>0&&Array.isArray(map.tiles)&&map.tiles.length===map.width*map.height);
}
function vrClearTerrainCell(cell){
  delete cell.dataset.vrHaven;
  cell.style.removeProperty('--vr-diorama-grass');
  delete cell.dataset.vrPebbles;
  cell.style.removeProperty('--vr-pebbles-position');
  cell.style.removeProperty('--vr-haven-width');
  cell.style.removeProperty('--vr-haven-height');
  if(cell.dataset.vrHill){
    delete cell.dataset.vrHill;
    cell.style.removeProperty('--vr-ridge');
  }
  for(const property of vrTerrainCellProperties)cell.style.removeProperty(property);
}
function vrTerrainImage(path){return 'url("'+new URL(globalThis.resolveAssetPath?.(path) ?? path,document.baseURI).href+'")';}
function vrDirectionalPercentPair(pair){return pair.map(value=>value+'%').join(' ');}
function vrRenderDirectionalOverlay(body,entry,cell,width){
  if(!entry.directional||!entry.bridge)return;
  const valid=target=>target&&!target.matches('.void,[data-safe-haven],[data-homeland-base],:has(> .base-marker)');
  if(!valid(cell))return;
  const image=vrTerrainImage(entry.bridge),size=vrDirectionalPercentPair(entry.directional.size);
  cell.style.setProperty('--vr-directional-core-image',image);
  cell.style.setProperty('--vr-directional-core-size',size);
  for(const spill of entry.directional.spills){
    const target=body.rows[Math.floor(spill.index/width)]?.cells[spill.index%width];
    if(!valid(target))continue; // Hidden preview quadrants and newly reserved cells.
    const prefix='--vr-directional-'+spill.edge+'-';
    target.style.setProperty(prefix+'image',image);
    target.style.setProperty(prefix+'size',size);
    target.style.setProperty(prefix+'position',vrDirectionalPercentPair(spill.position));
  }
}
// Group visible hill cells only. Start at the least-connected end so that
// removing a shape is less likely to strand a single cell in a larger patch.
function vrHillGroups(map,visible){
  const remaining=new Set(visible),groups=[];
  const adjacent=i=>vrTerrainDirections.map(d=>vrTerrainNeighbourIndex(map,i,d)).filter(n=>remaining.has(n));
  const seed=vrTerrainSeed(map);
  while(remaining.size){
    let start,degree=5;
    for(const i of remaining){
      const count=adjacent(i).length;
      if(count<degree){start=i;degree=count;}
    }
    const cells=[start];
    remaining.delete(start);
    const second=adjacent(start)[0];
    if(second!==undefined){
      cells.push(second);
      remaining.delete(second);
      const options=[...new Set([...adjacent(second),...adjacent(start)])];
      // Prefer an elbow, but keep straight runs of four as two pairs.
      const elbow=i=>cells.some(n=>n%map.width!==i%map.width)&&
        cells.some(n=>Math.floor(n/map.width)!==Math.floor(i/map.width));
      const third=options.find(i=>!adjacent(i).length)??options.find(elbow);
      if(third!==undefined){
        cells.push(third);
        remaining.delete(third);
      }
    }
    const xs=cells.map(i=>i%map.width),ys=cells.map(i=>Math.floor(i/map.width));
    const x=Math.min(...xs),y=Math.min(...ys);
    const w=Math.max(...xs)-x+1,h=Math.max(...ys)-y+1;
    const bend=w===2&&h===2;
    const file=bend?'Ridge':vrVisualHash(seed+':hill:'+start)%2?'Hill':'Shelf';
    const missing=bend?[0,1,2,3].find(k=>!cells.includes((y+(k>>1))*map.width+x+k%2)):null;
    groups.push({cells,x,y,w,h,file,missing});
  }
  return groups;
}

// Scatter small pebbles on open land without advancing the simulation RNG.
function vrPaintGrass(body,map){
  const seed=vrTerrainSeed(map);
  for(const cell of body.querySelectorAll('td:is(.forest,[data-safe-haven],[data-homeland-base]):not(.void)')){
    const index=cell.parentElement.sectionRowIndex*map.width+cell.cellIndex;
    const key=vrGrassKeys[vrVisualHash(seed+':grass:'+index)%vrGrassKeys.length];
    if(key!=='grass')cell.style.setProperty('--vr-diorama-grass','var(--vr-diorama-'+key+')');
  }
  for(const cell of body.querySelectorAll('td[data-terrain="Open ground"]:not(.void,.forest,.hill,.neutral-town,[data-safe-haven],[data-homeland-base],:has(> .base-marker))')){
    const index=cell.parentElement.sectionRowIndex*map.width+cell.cellIndex;
    const hash=vrVisualHash(seed+':pebbles:'+index);
    if(hash%5!==0)continue;
    cell.dataset.vrPebbles='';
    cell.style.setProperty('--vr-pebbles-position',(10+(hash>>>8)%81)+'% '+(15+(hash>>>16)%71)+'%');
  }
}

// Vary the silhouette within each group while keeping the foreground upright.
function vrPaintHills(body,map){
  const tiles=new Map();
  for(const cell of body.querySelectorAll('td.hill:not(.void):not(:has(> .base-marker))')){
    tiles.set(cell.parentElement.sectionRowIndex*map.width+cell.cellIndex,cell);
  }
  for(const {cells,file} of vrHillGroups(map,tiles.keys())){
    const shapes=[file,...Object.keys(vrHillAssets).filter(name=>name!==file)];
    for(const [offset,i] of cells.entries()){
      const cell=tiles.get(i);
      cell.dataset.vrHill=shapes[offset];
      cell.style.setProperty('--vr-ridge',vrTerrainImage(vrHillAssets[shapes[offset]]));
    }
  }
}

// Anchor once at the back row so units on every covered cell remain in front.
function vrPaintHavens(body,map){
  for(const home of map.homelands??[]){
    const cells=[home.index,...(home.safeHavens??[])].map(i=>
      body.rows[Math.floor(i/map.width)]?.cells[i%map.width]);
    if(cells.some(c=>!c||c.classList.contains('void')))continue;
    const xs=cells.map(c=>c.cellIndex),ys=cells.map(c=>c.parentElement.sectionRowIndex);
    const x=Math.min(...xs),y=Math.min(...ys);
    const w=Math.max(...xs)-x+1,h=Math.max(...ys)-y+1;
    if(w*h!==cells.length)continue;
    const anchor=body.rows[y].cells[x];
    anchor.dataset.vrHaven='';
    anchor.style.setProperty('--vr-haven-width',w*100+'%');
    anchor.style.setProperty('--vr-haven-height',h*100+'%');
  }
}

function vrRenderTerrainPlan(body,plan,diorama){
  // Depth belongs to the destination row, so moving units inherit it immediately.
  for(const row of body.rows){
    row.style.setProperty('--vr-row-depth',String(2+2*row.sectionRowIndex));
    for(const cell of row.cells)vrClearTerrainCell(cell);
  }
  body.style.setProperty('--vr-marker-depth',String(2+2*body.rows.length));
  const width=body.rows[0]?.cells.length??0;
  if(!width)return;
  for(const entry of plan){
    const cell=body.rows[Math.floor(entry.index/width)]?.cells[entry.index%width];
    if(!cell||cell.classList.contains('void'))continue;
    const s=cell.style;
    if(diorama&&entry.connection){
      s.setProperty('--vr-ground-image',vrTerrainImage(vrDioramaAssets.sand));
      s.setProperty('--vr-connected-image',vrTerrainImage(vrDioramaRivers[entry.connectionMask]));
      if(entry.bridge)s.setProperty('--vr-bridge-image',vrTerrainImage(vrDioramaBridges[entry.bridgeOrientation]));
      continue;
    }
    s.setProperty('--vr-ground-image',vrTerrainImage(entry.ground));
    if(entry.connection)s.setProperty('--vr-connected-image',vrTerrainImage(entry.connection));
    if(entry.bridge)s.setProperty('--vr-bridge-image',vrTerrainImage(entry.bridge));
    vrRenderDirectionalOverlay(body,entry,cell,width);
    s.setProperty('--vr-side',entry.side==='left'?'0':'1');
    if(entry.low){
      s.setProperty('--vr-low-image',vrTerrainImage(entry.low.path));
      s.setProperty('--vr-low-width',entry.low.width+'%');
      s.setProperty('--vr-low-aspect',String(entry.low.width/entry.low.height));
    }
    if(entry.tall){
      const ratio=entry.tall.width/entry.tall.height;
      s.setProperty('--vr-tall-image',vrTerrainImage(entry.tall.path));
      s.setProperty('--vr-tall-aspect',String(ratio));
      s.setProperty('--vr-tall-width-cap',90/ratio+'%');
      const above=body.rows[Math.floor(entry.index/width)-1]?.cells[entry.index%width];
      s.setProperty('--vr-overflow-allowed',entry.overflow&&above&&!above.classList.contains('void')?'1':'0');
    }
  }
}
function vrApplyTerrainControls(){
  document.documentElement.toggleAttribute('data-hide-terrain-labels',!vrTerrainDisplay.labels);
  for(const control of document.querySelectorAll('[data-vr-terrain-setting]')){
    const key=control.dataset.vrTerrainSetting;
    if(control.type==='checkbox')control.checked=vrTerrainDisplay[key];else control.value=vrTerrainDisplay[key];
    // Preferences can be chosen from the main menu before any map exists.
    if(key==='townPosition'||key==='townScale'||key==='forestScale'){
      control.disabled=vrTerrainDisplay.appearance!=='diorama';
      control.closest('label').style.display=control.disabled?'none':'';
      continue;
    }
    control.disabled=control.type!=='color'&&key!=='grid'&&key!=='labels'&&key!=='appearance'&&(vrTerrainDisplay.appearance==='classic'||(vrTerrainDisplay.appearance==='diorama'&&key!=='grid')||(['overflow','treeScale','groundScale','anchor','maxOverflow'].includes(key)&&!vrTerrainDisplay.decorations)||(key==='maxOverflow'&&!vrTerrainDisplay.overflow));
  }
  for(const output of document.querySelectorAll('[data-vr-terrain-output]'))output.value=vrTerrainDisplay[output.dataset.vrTerrainOutput]+'%';
}
function vrApplyTerrainFlags(body=table,map=matchMap){
  const root=body.closest('table');
  for(let i=1;i<=4;i++)root.style.setProperty('--vr-color'+i,vrTerrainDisplay['color'+i]);
  root.style.setProperty('--vr-grid-opacity',String(vrTerrainDisplay.grid/100));
  const diorama=vrTerrainSupported(map)&&vrTerrainDisplay.appearance==='diorama';
  root.toggleAttribute('data-vr-diorama',diorama);
  if(diorama){
    root.style.setProperty('--vr-town-bottom',(100-vrTerrainDisplay.townPosition)+'%');
    root.style.setProperty('--vr-town-scale',String(vrTerrainDisplay.townScale/100));
    root.style.setProperty('--vr-forest-scale',String(vrTerrainDisplay.forestScale/100));
    for(const [name,path] of Object.entries(vrDioramaAssets)){
      root.style.setProperty('--vr-diorama-'+name,vrTerrainImage(path));
    }
  }
  if(!vrTerrainSupported(map)||vrTerrainDisplay.appearance==='classic'){
    delete root.dataset.vrTerrain;delete root.dataset.vrDecorations;delete root.dataset.vrOverflow;

  }else{
    root.dataset.vrTerrain='enhanced';
    root.dataset.vrDecorations=String(!diorama&&vrTerrainDisplay.decorations);
    root.dataset.vrOverflow=String(vrTerrainDisplay.overflow);

    root.style.setProperty('--vr-tree-ratio',String(vrTerrainDisplay.treeScale/100));
    root.style.setProperty('--vr-ground-ratio',String(vrTerrainDisplay.groundScale/100));
    root.style.setProperty('--vr-anchor',vrTerrainDisplay.anchor+'%');
    root.style.setProperty('--vr-max-overflow',vrTerrainDisplay.maxOverflow+'%');
  }
  vrApplyTerrainControls();
}
// Reuse deterministic plans even when the same board is reconstructed on restore/online sync.
function vrComposeTerrain(body,map,cache){
  if(!vrTerrainSupported(map))return null;
  const first=body.rows[0]?.cells[0];
  if(!first)return null;
  if(vrTerrainDisplay.appearance==='classic')return cache?.first===first?cache:null;
  const reserved=[...new Set([...body.querySelectorAll('td > .base-marker')].map(marker=>{
    const cell=marker.closest('td');return cell.parentElement.sectionRowIndex*map.width+cell.cellIndex;
  }))].sort((a,b)=>a-b);
  // Static bases/havens are part of the map, including unrevealed preview quadrants.
  const staticBlocked=new Set((map.bases??[]).map(b=>b.index));
  const dynamic=reserved.filter(i=>!staticBlocked.has(i));
  const key=JSON.stringify([vrTerrainSeed(map),map.flow??null,map.bases??[],map.homelands??[],dynamic]);
  const diorama=vrTerrainDisplay.appearance==='diorama';
  if(cache?.first===first&&cache.key===key&&cache.diorama===diorama)return cache;
  const plan=cache?.key===key?cache.plan:vrTerrainPlan(map,dynamic);
  vrRenderTerrainPlan(body,plan,diorama);
  if(diorama){vrPaintHills(body,map);vrPaintHavens(body,map);vrPaintGrass(body,map);}
  return {first,key,plan,diorama};
}
function vrRefreshTerrain(){
  try{
    vrTerrainCache=vrComposeTerrain(table,matchMap,vrTerrainCache);
    vrApplyTerrainFlags();
  }catch(error){
    vrTerrainCache=null;
    const root=table.closest('table');delete root.dataset.vrTerrain;delete root.dataset.vrDecorations;delete root.dataset.vrOverflow;
    console.warn('Terrain appearance unavailable',error);
  }
}
// Editor and battle share terrain layers. Setup annotations stay in the editor.
function vrRefreshMapPreview(){
  try{
    vrPreviewTerrainCache=vrComposeTerrain(mapPreview,plannedMap,vrPreviewTerrainCache);
    vrApplyTerrainFlags(mapPreview,plannedMap);
  }catch(error){
    vrPreviewTerrainCache=null;delete mapPreview.closest('table').dataset.vrTerrain;
    console.warn('Terrain preview unavailable',error);
  }
}
function vrSetTerrainDisplay(patch){
  const previous=vrTerrainDisplay.appearance;
  vrTerrainDisplay=vrNormaliseTerrainDisplay({...vrTerrainDisplay,...patch});
  try{localStorage.setItem(vrTerrainPreferenceKey,JSON.stringify(vrTerrainDisplay));}catch{}
  if(previous!==vrTerrainDisplay.appearance||!vrTerrainCache)vrRefreshTerrain();
  else vrApplyTerrainFlags();
  if(previous!==vrTerrainDisplay.appearance||!vrPreviewTerrainCache)vrRefreshMapPreview();
  else vrApplyTerrainFlags(mapPreview,plannedMap);
}
document.addEventListener('DOMContentLoaded',()=>{
  for(const control of document.querySelectorAll('[data-vr-terrain-setting]')){
    control.addEventListener(['range','color'].includes(control.type)?'input':'change',()=>vrSetTerrainDisplay({
      [control.dataset.vrTerrainSetting]:control.type==='checkbox'?control.checked:control.type==='range'?Number(control.value):control.value
    }));
  }
  for(const button of document.querySelectorAll('[data-vr-reset]'))button.addEventListener('click',()=>vrSetTerrainDisplay(vrTerrainDefaults));
  // PR #43: repair a stale control on opening the actual testing panel.
  for(const panel of document.querySelectorAll('.vr-debug'))panel.addEventListener('toggle',()=>{if(panel.open)vrRefreshTerrain();});
  vrRefreshTerrain();
});

function paintFields(body,map){
  if(map.generatorVersion !== 9)return;
  const salt=Array.from(map.seed ?? 'quick-play').reduce((a,b)=>Math.imul(a,31)+b.charCodeAt(0)|0,0);
  for(const cell of body.querySelectorAll('td:not(.void)')){
    const i=cell.parentElement.sectionRowIndex*map.width+cell.cellIndex;
    const farm=map.fields.includes(i) && (!map.slots || map.tiles[i]==='.');
    if(cell.dataset.safeHaven||cell.dataset.homelandBase||(!farm&&map.tiles[i]!=='D'))continue;
    const layers=[];
    if(map.tiles[i]==='D'){
      const surface=romanPaving(map.roadMasks[i],(salt+13*i)&7);
      cell.style.setProperty('background','var(--vr-paving,url("'+surface+'")) center / 100% 100% no-repeat #edca87','important');
      const road=document.createElement('span');
      road.textContent='Road';
      road.className='road-label';
      cell.append(road);
      continue;
    }
    if(farm){
      cell.dataset.farm='true';
      layers.push('repeating-linear-gradient('+((salt+i*7)%3===0?15:105)+'deg,#b79143aa 0 5%,#efd28899 5% 10%)');
    }
    layers.push(vrTerrainImage('Media/Terrain/Pixel/Plains/Terrain_Plains_Base.png'));
    cell.style.setProperty('background-image','var(--vr-field-ground,'+layers.join(',')+')','important');
    cell.style.backgroundSize='100% 100%';
  }
}

const pavingCache=new Map();
function romanPaving(mask,variant){
  const key=mask*8+variant;
  if(pavingCache.has(key))return pavingCache.get(key);
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=144;
  const ctx=canvas.getContext('2d');
  let state=variant+813;
  const rand=()=>((state=Math.imul(state,1664525)+1013904223)>>>0)/4294967296;
  ctx.fillStyle='#805334';ctx.fillRect(0,0,144,144);
  function stone(x,y,w,h,curb=false){
    const a=2+rand()*4,b=2+rand()*4;
    ctx.beginPath();
    ctx.moveTo(x+a,y+1);ctx.lineTo(x+w-b,y+1);ctx.lineTo(x+w-1,y+b);
    ctx.lineTo(x+w-1,y+h-a);ctx.lineTo(x+w-a,y+h-1);
    ctx.lineTo(x+b,y+h-1);ctx.lineTo(x+1,y+h-b);ctx.lineTo(x+1,y+a);ctx.closePath();
    const tone=(curb?193:220)+Math.floor(rand()*34);
    const g=ctx.createLinearGradient(x,y,x+4,y+h);
    for(const [stop,delta] of [[0,34],[.15,11],[.86,-3],[1,-35]]){
      const v=tone+delta;g.addColorStop(stop,'rgb('+v+','+(v-35)+','+(v-101)+')');
    }
    ctx.fillStyle=g;ctx.fill();
  }
  if(mask===5||mask===1||mask===4){ctx.translate(144,0);ctx.rotate(Math.PI/2)}
  for(let row=0;row<6;row++){
    for(let x=-Math.floor(rand()*30);x<144;){
      const w=30+Math.floor(rand()*24);
      stone(x,row*24,w,24);x+=w;
    }
  }
  ctx.resetTransform();
  for(let edge=0;edge<4;edge++){
    if(!(mask&(1<<edge))){
      ctx.fillStyle='#68462e';ctx.fillRect(0,0,144,15);
      for(let x=0;x<144;x+=48)stone(x,0,48,14,true);
    }
    ctx.translate(144,0);ctx.rotate(Math.PI/2);
  }
  for(let k=0;k<1700;k++){
    ctx.fillStyle=rand()<.5?'#92542526':'#fff0be50';
    ctx.fillRect(rand()*144,rand()*144,1+rand()*2,1.5);
  }
  const src=canvas.toDataURL();
  pavingCache.set(key,src);
  return src;
}
