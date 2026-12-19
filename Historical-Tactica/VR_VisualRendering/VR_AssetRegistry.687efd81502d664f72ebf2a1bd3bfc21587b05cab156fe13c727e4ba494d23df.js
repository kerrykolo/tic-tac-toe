// Visual-only configuration. Static assets omit frame; animated frames start at 01.
const vrAssetRegistry = Object.freeze({
  legionary: Object.freeze({
    unitName:'Legionary', style:'Pixel',
    actions:{idle:{directions:['left','forward','right']}},
    fallbackDirection:'forward'
  }),
  cavalry: Object.freeze({
    unitName:'CompanionCavalry', style:'Pixel', scaleMultiplier:1.6,
    actions:{idle:{directions:['left','forward','right']}},
    fallbackDirection:'forward'
  }),
  levy: Object.freeze({
    unitName:'Levy', style:'Pixel',
    actions:{idle:{directions:['left','forward','right']}},
    fallbackDirection:'forward'
  }),
  farmer: Object.freeze({
    unitName:'Farmer', style:'Pixel',
    actions:{idle:{directions:['left','forward','right']}},
    fallbackDirection:'forward'
  }),
  berserker: Object.freeze({
    unitName:'Berserker', style:'Pixel',
    actions:{idle:{directions:['left','forward','right']}},
    fallbackDirection:'forward'
  }),
  hoplite: Object.freeze({
    unitName:'Hoplite', style:'Pixel',
    actions:{idle:{directions:['left','forward']}},
    directionFallbacks:{right:{direction:'left',mirror:true}},
    fallbackDirection:'forward'
  })
});
function vrSpriteScale(type,registry=vrAssetRegistry) {
  const scale=Object.hasOwn(registry,type)?registry[type].scaleMultiplier:undefined;
  return Number.isFinite(scale)&&scale>0?scale:1;
}
function vrSpritePath(entry,action,direction,frame=null) {
  const title=s=>s[0].toUpperCase()+s.slice(1);
  return 'Media/Sprites/'+entry.style+'/'+entry.unitName+'/'+
    [title(action),entry.unitName,title(direction),...(frame===null?[]:[String(frame).padStart(2,'0')])].join('_')+'.png';
}
function vrAssetCandidates(type,direction,action='idle',frame=null,registry=vrAssetRegistry) {
  const entry=Object.hasOwn(registry,type)?registry[type]:null;
  if(!entry)return [];
  const candidates=[];
  function add(a,d,f,mirror=false){
    const config=Object.hasOwn(entry.actions,a)?entry.actions[a]:null;
    if(!config?.directions.includes(d))return;
    if(config.frames ? !Number.isInteger(f)||f<1||f>config.frames : f!==null)return;
    const path=vrSpritePath(entry,a,d,f);
    if(!candidates.some(x=>x.path===path&&x.mirror===mirror))candidates.push({path,mirror});
  }
  function addDirection(a,d,f){
    add(a,d,f);
    const alias=Object.hasOwn(entry.directionFallbacks||{},d)?entry.directionFallbacks[d]:null;
    if(alias)add(a,alias.direction,f,Boolean(alias.mirror));
  }
  addDirection(action,direction,frame);
  addDirection('idle',direction,null);
  addDirection('idle',entry.fallbackDirection||'forward',null);
  return candidates;
}
function vrAssetFor(type,direction,action='idle',frame=null){
  return vrAssetCandidates(type,direction,action,frame)[0]||null;
}
async function vrResolveAsset(candidates,load,isCurrent=()=>true){
  for(const candidate of candidates){
    if(!isCurrent())return null;
    if(await load(candidate.path))return isCurrent()?candidate:null;
  }
  return null;
}
