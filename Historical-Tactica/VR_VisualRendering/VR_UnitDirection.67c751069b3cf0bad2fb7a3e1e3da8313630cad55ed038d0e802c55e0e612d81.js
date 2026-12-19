// Cosmetic state is not stored on game DOM attributes or in match saves.
const vrUnitDirections = new WeakMap();
function vrDirectionBetween(origin, destination) {
  if (!origin || !destination) return 'forward';
  return destination.cellIndex < origin.cellIndex ? 'left' :
    destination.cellIndex > origin.cellIndex ? 'right' : 'forward';
}
function vrFaceTarget(marker, destination) {
  try {
    if (!marker || !destination) return;
    vrUnitDirections.set(marker,vrDirectionBetween(marker.closest('td'),destination));
    vrRenderUnit(marker);
  } catch (_) { /* Visual failure must never interrupt combat. */ }
}

const vrInitialFactionOrientations=Object.freeze({quick:Object.freeze({'1':'right','2':'left'})});
function vrInitialiseFactionOrientations(preset){
  try{
    const orientation=vrInitialFactionOrientations[preset];
    if(!orientation)return;
    for(const marker of table.querySelectorAll('td > .unit')){
      vrUnitDirections.set(marker,orientation[marker.dataset.faction]||'forward');
      vrRenderUnit(marker);
    }
  }catch{}
}
