const vrPreferenceKey='tactica.display-settings.v1';
const vrDisplayDefaults=Object.freeze({appearance:'pixel',size:125,shadows:true,opacity:60});
function vrNormaliseDisplay(raw={}){
  raw=raw||{};
  const range=(value,min,max,fallback)=>typeof value==='number'&&Number.isFinite(value)?Math.min(max,Math.max(min,Math.round(value/5)*5)):fallback;
  return {appearance:['pixel','classic'].includes(raw.appearance)?raw.appearance:vrDisplayDefaults.appearance,size:range(raw.size,50,200,vrDisplayDefaults.size),shadows:typeof raw.shadows==='boolean'?raw.shadows:vrDisplayDefaults.shadows,opacity:range(raw.opacity,0,60,vrDisplayDefaults.opacity)};
}
let vrDisplay=vrNormaliseDisplay();
try {const stored=localStorage.getItem(vrPreferenceKey);vrDisplay=vrNormaliseDisplay(stored?JSON.parse(stored):{appearance:localStorage.getItem('tactica.unit-appearance.v1')});}catch{}
let vrAppearance=vrDisplay.appearance;
function vrApplyDisplay(){
  const root=document.documentElement;
  root.style.setProperty('--vr-size',String(vrDisplay.size/100));
  root.style.setProperty('--vr-shadow-opacity',String(vrDisplay.shadows?vrDisplay.opacity/100:0));
  for(const control of document.querySelectorAll('[data-vr-setting]')){
    const key=control.dataset.vrSetting;
    if(control.type==='checkbox')control.checked=vrDisplay[key];else control.value=vrDisplay[key];
    control.disabled=key!=='appearance'&&(vrAppearance==='classic'||key==='opacity'&&!vrDisplay.shadows);
  }
  for(const output of document.querySelectorAll('[data-vr-output]'))output.value=vrDisplay[output.dataset.vrOutput]+'%';
}
function vrSetDisplay(patch){
  const previous=vrAppearance;
  vrDisplay=vrNormaliseDisplay({...vrDisplay,...patch});vrAppearance=vrDisplay.appearance;
  try{localStorage.setItem(vrPreferenceKey,JSON.stringify(vrDisplay));}catch{}
  vrApplyDisplay();
  if(previous!==vrAppearance)vrRefreshAllUnits();
}
function vrSetAppearance(value){vrSetDisplay({appearance:value});}
document.addEventListener('DOMContentLoaded',()=>{
  const dialog=document.querySelector('#display-settings');
  document.getElementById('open-display-settings').addEventListener('click',()=>dialog.showModal());
  for(const control of document.querySelectorAll('[data-vr-setting]')){
    const event=control.type==='range'?'input':'change';
    control.addEventListener(event,()=>vrSetDisplay({[control.dataset.vrSetting]:control.type==='checkbox'?control.checked:control.type==='range'?Number(control.value):control.value}));
  }
  for(const button of document.querySelectorAll('[data-vr-reset]'))button.addEventListener('click',()=>vrSetDisplay(vrDisplayDefaults));
  vrApplyDisplay();vrRefreshAllUnits();
});
