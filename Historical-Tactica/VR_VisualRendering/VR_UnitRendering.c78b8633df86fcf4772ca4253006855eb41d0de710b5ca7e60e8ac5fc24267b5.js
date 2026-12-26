const vrAssetLoads = new Map();
const vrRenderRequests = new WeakMap();
function vrLoadAsset(path) {
  let assetPath;
  try { assetPath = globalThis.resolveAssetPath?.(path) ?? path; } catch (_) { return Promise.resolve(false); }
  if (!vrAssetLoads.has(path)) vrAssetLoads.set(path,new Promise(resolve=>{
    const image = new Image();
    image.onload = ()=>resolve(true);
    image.onerror = ()=>resolve(false);
    image.src = assetPath;
  }));
  return vrAssetLoads.get(path);
}
function vrClearUnitVisual(marker) {
  marker.querySelector(':scope > .vr-unit-art')?.remove();
  marker.style.removeProperty('--vr-depth');
  marker.style.removeProperty('--vr-unit-scale');
}
function vrRenderUnit(marker) {
  try {
    const request = {};
    vrRenderRequests.set(marker,request);
    const type = unitCards.get(marker)?.type;
    const candidates = vrAppearance === 'pixel' ? vrAssetCandidates(type,vrUnitDirections.get(marker) || 'forward') : [];
    if (!candidates.length) { vrClearUnitVisual(marker); return; }
    const current = ()=>vrRenderRequests.get(marker)===request && marker.isConnected;
    vrResolveAsset(candidates,vrLoadAsset,current).then(selected=>{
      if (!current()) return;
      if (!selected) { vrClearUnitVisual(marker); return; }
      let art = marker.querySelector(':scope > .vr-unit-art');
      if (!art) {
        art = document.createElement('img');
        art.className = 'vr-unit-art';
        art.alt = '';
        art.setAttribute('aria-hidden','true');
        art.draggable = false;
        marker.append(art);
      }
      marker.style.setProperty('--vr-depth',String(10+(marker.closest('td')?.parentElement.sectionRowIndex||0)));
      marker.style.setProperty('--vr-unit-scale',String(vrSpriteScale(type)));
      art.style.transform = selected.mirror ? 'scaleX(-1)' : '';
      art.onerror = ()=>{ if (current()) vrClearUnitVisual(marker); };
      const assetPath = globalThis.resolveAssetPath?.(selected.path) ?? selected.path;
      if (art.getAttribute('src')!==assetPath) art.src=assetPath;
    }).catch(()=>{if(current())vrClearUnitVisual(marker);});
  } catch (_) { /* Preserve classic unit on visual errors. */ }
}
function vrRefreshPlacedUnit(marker, origin, destination) {
  try {
    if (!origin || origin !== destination) vrUnitDirections.set(marker,vrDirectionBetween(origin,destination));
    if(marker.querySelector(':scope > .vr-unit-art'))marker.style.setProperty('--vr-depth',String(10+destination.parentElement.sectionRowIndex));
    vrRenderUnit(marker);
  } catch (_) { /* Visual failure must not affect placement. */ }
}
function vrRefreshAllUnits(resetDirection=false) {
  try {
    for (const marker of table.querySelectorAll('td > .unit')) {
      if (resetDirection) vrUnitDirections.delete(marker);
      vrRenderUnit(marker);
    }
  } catch (_) { /* Preserve gameplay on visual errors. */ }
}

 // Presentation only: the authoritative unit is already at its destination.
 const vrWalkingAnimations = new Map();
 function vrWalkingActive() {
   for (const [marker, animation] of vrWalkingAnimations) {
     if (board.hidden || !marker.isConnected || animation.playState === 'finished' || animation.playState === 'idle') {
       animation.cancel(); vrWalkingAnimations.delete(marker);
     }
   }
   return vrWalkingAnimations.size > 0;
 }
 function vrAnimateWalk(marker, path) {
   try {
     if (!path || path.length < 2 || !marker.animate || board.hidden || restoringMatch || (isCpuTurn() && cpuSpeed.value === 'instant')) return;
     const previous = vrWalkingAnimations.get(marker);
     previous?.cancel();
     const destination = path[path.length-1].getBoundingClientRect();
     const scale = battlefieldTable.getBoundingClientRect().width / battlefieldTable.offsetWidth;
     if (!(scale > 0)) return;
     const points = path.map(cell => {
       const r = cell.getBoundingClientRect();
       return [(r.left+r.right-destination.left-destination.right)/(2*scale),
         (r.top+r.bottom-destination.top-destination.bottom)/(2*scale)];
     });
     const frames = [];
     for (let i=0;i<points.length-1;i++) {
       const [x,y]=points[i], [nx,ny]=points[i+1];
       frames.push({translate:`${x}px ${y}px`,offset:i/(points.length-1)});
       frames.push({translate:`${(x+nx)/2}px ${(y+ny)/2-4}px`,offset:(i+.5)/(points.length-1)});
     }
     frames.push({translate:'0px 0px',offset:1});
     const animation=marker.animate(frames,{duration:500*(points.length-1),easing:'linear'});
     vrWalkingAnimations.set(marker,animation);
     const clear=()=>{if(vrWalkingAnimations.get(marker)===animation)vrWalkingAnimations.delete(marker);};
     const destinationCell = path[path.length-1];
     let segment = -1;
     function follow() {
       if (vrWalkingAnimations.get(marker)!==animation || !marker.isConnected || marker.closest('td')!==destinationCell || board.hidden) { animation.cancel(); return; }
       const reached = Math.min(path.length-1,Math.floor((animation.currentTime || 0)/500));
       const next = Math.min(path.length-2,reached);
       centerPortraitMovement(marker,false,path[reached]);
       if (next !== segment) {
         segment=next;
         vrUnitDirections.set(marker,vrDirectionBetween(path[next],path[next+1]));
         vrRenderUnit(marker);
       }
       if (animation.playState !== 'finished' && animation.playState !== 'idle') requestAnimationFrame(follow);
     }
     follow();
     animation.finished.then(()=>{if(vrWalkingAnimations.get(marker)!==animation)return;clear();if(marker.isConnected && marker.closest('td')===destinationCell && !board.hidden){centerPortraitMovement(marker,false,destinationCell);vrUnitDirections.set(marker,vrDirectionBetween(path[path.length-2],destinationCell));vrRenderUnit(marker);}},clear);
   } catch (_) { /* Never interrupt authoritative movement. */ }
 }
