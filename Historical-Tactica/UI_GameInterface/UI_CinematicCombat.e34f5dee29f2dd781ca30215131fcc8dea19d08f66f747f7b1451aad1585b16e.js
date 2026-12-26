// Cinematic presentation reads the authoritative battle; it never rolls dice or commits resources.
const combatRevealPreferenceKey = 'historical-combat-auto-reveal';
let combatAutoReveal = false;
try { combatAutoReveal = localStorage.getItem(combatRevealPreferenceKey) === 'true'; } catch (_) {}
let combatRevealSpeed = 1;
const combatRevealStates = new WeakMap();
const combatPortraitRequests = new WeakMap();
function renderCombatPortrait(side, marker, direction) {
  const host=side.querySelector('.combat-portrait');
  if(!host)return;
  const token={}; combatPortraitRequests.set(host,token); host.replaceChildren();
  host.dataset.faction=marker.dataset.faction;
  const type=unitCards.get(marker)?.type;
  const candidates=vrAssetCandidates(type,direction);
  const fallback=document.createElement('span'); fallback.className='combat-portrait-fallback';
  fallback.textContent=unitCards.get(marker)?.stats?.unitName || 'Unit'; host.append(fallback);
  const current=()=>combatPortraitRequests.get(host)===token;
  vrResolveAsset(candidates,vrLoadAsset,current).then(asset=>{
    if(!asset||!current())return;
    const img=document.createElement('img');img.alt='';img.draggable=false;
    img.style.transform=asset.mirror?'scaleX(-1)':'';
    img.onerror=()=>{if(current())host.replaceChildren(fallback);};
    img.src=globalThis.resolveAssetPath?.(asset.path)??asset.path;
    host.replaceChildren(img);
  }).catch(()=>{});
}
function renderCombatPlayback() {
  const auto=document.querySelector('#combat-auto-reveal'), speed=document.querySelector('#combat-reveal-speed');
  auto.setAttribute('aria-pressed',String(combatAutoReveal));auto.textContent=combatAutoReveal?'▶ Auto':'Ⅱ Auto';
  speed.setAttribute('aria-pressed',String(combatRevealSpeed===2));speed.textContent=combatRevealSpeed+'×';
}
function resetCombatPresentation() {
  closeCombatModifierPopup();
  battleDialog.querySelector('.combat-playback').hidden = false;
  battleDialog.toggleAttribute('data-cinematic-local',!onlineMatch && !isCpuTurn() && !isTestingMatch());
  battleDialog.removeAttribute('data-cinematic-active');
  document.querySelector('#combat-cinematic').hidden=true;
  document.querySelector('#combat-skip').disabled=true;
  renderCombatPlayback();
}
function combatAttackModifierEntries(combat) {
  return [['Divine Frenzy',visibleBlessing(combat)],['Base Attack',combat.bonus],['Charge',combat.chargeAttack],['Flanking attack',combat.normalFlank],['Companion Cavalry',combat.cavalryFlank],[combat.attackerTerrain,combat.terrainAttack]];
}
function combatRecordedDice(combat,side) {
  const attacker=side==='attacker';
  const recorded=attacker?combat.attackerDice:combat.defenceDice;
  const kept=attacker?combat.attackerRoll:combat.defenceRoll;
  if(Array.isArray(recorded)&&recorded.length)return [...recorded].sort((a,b)=>a-b);
  // Older snapshots may contain only the kept roll. Never invent additional historical dice.
  return Number.isInteger(kept)?[kept]:Array(attacker?attackDiceCount(combat):defenceDiceCount(combat)).fill(undefined);
}
function combatRunningAttack(combat,stage,count) {
  if(stage<1)return null;
  const modifier=combatAttackModifierEntries(combat).reduce((sum,[,n])=>sum+(n||0),0);
  const dice=combatRecordedDice(combat,'attacker');
  const kept=count?dice[Math.min(count,dice.length)-1]:0;
  return count===dice.length?combatAttackValue(kept,combat):modifier+kept;
}
function renderCombatModifierList(host,entries,shown) {
  const visible=shown?entries.filter(([,n])=>Number.isFinite(n)&&n!==0):[];
  const key=JSON.stringify([shown,visible]);
  if(host.dataset.modifierKey===key&&host.childNodes.length)return;
  if(host.contains(combatModifierTrigger))closeCombatModifierPopup();
  host.dataset.modifierKey=key;
  if(!shown){host.textContent='Awaiting reveal';return;}
  const button=document.createElement('button');button.className='combat-modifier-button';
  const title=host.id==='combat-attack-modifiers'?'Attack modifiers':'Defence modifiers';
  const critical=visible.some(([name])=>name==='Critical strike')?' · Critical strike':'';
  configureCombatModifierButton(button,title,visible,null,'Total '+signedModifier(combatEntryTotal(visible))+critical);
  host.replaceChildren(button);
  host.classList.remove('combat-fade');void host.offsetWidth;host.classList.add('combat-fade');
}
function renderCombatDice(host,rolls,count,sum=false) {
  const values=rolls||[];
  while(host.children.length>values.length)host.lastElementChild.remove();
  values.forEach((value,i)=>{
    let die=host.children[i];
    if(!die){die=document.createElement('span');die.className='combat-die';host.append(die);}
    const face=i<count?String(value):'?';
    if(die.dataset.face!==face){
      die.dataset.face=face;die.replaceChildren();die.setAttribute('role','img');die.setAttribute('aria-label',face==='?'?'Concealed die':'Die '+face);
      if(face==='?')die.textContent='?';
      else for(const position of [[],[5],[1,9],[1,5,9],[1,3,7,9],[1,3,5,7,9],[1,3,4,6,7,9]][Number(face)]||[]){
        const pip=document.createElement('i');pip.style.gridArea=Math.ceil(position/3)+' / '+((position-1)%3+1);die.append(pip);
      }
      die.classList.remove('combat-fade');void die.offsetWidth;die.classList.add('combat-fade');
    }
    die.toggleAttribute('data-kept',count===values.length&&(sum||i===values.length-1));
  });
}
function renderCinematicCombat(combat,state) {
  const {stage,count}=state;
  const dice=combatRecordedDice(combat,'attacker');
  const set=(id,value)=>{const e=document.querySelector(id);const text=String(value);if(e.textContent!==text){e.textContent=text;e.classList.remove('combat-fade');void e.offsetWidth;e.classList.add('combat-fade');}};
  if(!battleDialog.hasAttribute('data-cinematic-active'))closeCombatModifierPopup();
  document.querySelector('#combat-cinematic').hidden=false;
  battleDialog.setAttribute('data-cinematic-active','');
  const attack=combatRunningAttack(combat,stage,count);
  const defenceBonus=stage>=3?defenceValue(combat.defenceRoll):0;
  const armour=stage>=3?combatArmourValue(combat.defenceRoll,combat):combat.effectiveArmor;
  set('#combat-running-ar',attack??'—');
  set('#combat-effective-armour',stage>=2?armour:'—');
  const attackModifier=combatAttackModifierEntries(combat).reduce((sum,[,n])=>sum+(n||0),0);
  const kept=count?dice[Math.min(count,dice.length)-1]:null;
  let expression='';
  if(stage===3) expression=defenceBonus===combat.defenceRoll
    ? `${combat.effectiveArmor} + ${defenceBonus} = ${armour}` : defenceRollText(combat.defenceRoll);
  else if(count) {
    const critical=count===dice.length&&combat.critical
      ? ` ${combat.critical<0?'−':'+'} ${Math.abs(combat.critical)}` : '';
    expression=`${attackModifier} + ${kept}${critical} = ${attack}`;
  }
  const phaseLabel=['Preparing combat','Attack modifiers','Defensive modifiers','Defence roll','Attack roll','Result'][stage];
  set('#combat-reveal-stage',phaseLabel+(expression?' · '+expression:''));
  renderCombatModifierList(document.querySelector('#combat-attack-modifiers'),[...combatAttackModifierEntries(combat),['Critical strike',count===dice.length?combat.critical:0]],stage>=1);
  renderCombatModifierList(document.querySelector('#combat-defence-modifiers'),[['Base Armour',combat.armor],['Adjacent Hoplites',combat.hopliteArmor],[combat.defenderTerrain,combat.terrainArmor],['Garrison Armour',combat.garrisonArmour],['Defence die',defenceBonus]],stage>=2);
  const defence=combatRecordedDice(combat,'defender');
  renderCombatDice(document.querySelector('#combat-defence-dice'),defence,stage>=3?defence.length:0);
  renderCombatDice(document.querySelector('#combat-attack-dice'),dice,count);
  document.querySelector('#combat-next').hidden=stage>=4||!cinematicLocalCombat()||combatAutoReveal;
  document.querySelector('#combat-skip').disabled=stage>=5||!cinematicLocalCombat();
}
function scheduleCinematicReveal() {
  if(battle?.phase!=='revealing'||!cinematicLocalCombat())return;
  const state=combatRevealStates.get(battle);if(!state)return;
  cancelBattleTimer();
  if(state.stage===4) scheduleBattleTimer(advanceCinematicReveal,500/combatRevealSpeed);
  else if(combatAutoReveal&&state.stage<4) scheduleBattleTimer(advanceCinematicReveal,(state.stage===1?3000:1500)/combatRevealSpeed);
}
function finishCinematicReveal() {
  if(battle?.phase!=='revealing'||!cinematicLocalCombat()||isGamePaused())return;
  cancelBattleTimer();
  revealCombatResults();
}
function advanceCinematicReveal() {
  if(battle?.phase!=='revealing'||!cinematicLocalCombat()||isGamePaused())return;
  const state=combatRevealStates.get(battle);if(!state)return;
  cancelBattleTimer();
  if(state.stage<4){state.stage++;if(state.stage===4)state.count=1;}
  else state.count++;
  if(state.stage===4&&state.count>=(battle.attackerDice||[battle.attackerRoll]).length){finishCinematicReveal();return;}
  updateCombatPresentation(()=>{renderCinematicCombat(battle,state);scheduleCinematicReveal();});
}
function beginCinematicReveal() {
  const state={stage:0,count:0};combatRevealStates.set(battle,state);
  renderCinematicCombat(battle,state);scheduleCinematicReveal();
  if(!combatAutoReveal)document.querySelector('#combat-next').focus();
}
function showCompletedCinematicCombat() {
  if(!battle||battle.unarmedTarget||battle.attackerRoll===undefined||battle.defenceRoll===undefined)return;
  const state={stage:5,count:(battle.attackerDice||[battle.attackerRoll]).length};
  combatRevealStates.set(battle,state);renderCinematicCombat(battle,state);
}
// Remote/CPU presentation follows authoritative engine phases, never a local timer.
function renderDrivenCombatProgress() {
  if(!battle||battle.unarmedTarget||(!onlineMatch&&!isCpuTurn())||isTestingMatch()||battle.phase==='attacker'||battle.phase==='complete'||blessingPhase(battle))return;
  const dice=battle.attackerDice||[battle.attackerRoll];
  let stage=battle.defenceRoll!==undefined?3:battle.attackerRoll!==undefined?2:1,count=0;
  if(battle.phase==='revealing'){
    const steps=3+dice.length;
    const progress=Math.min(steps-1,Math.floor((battle.revealedCount||0)*steps/Math.max(1,battle.lines?.length||1)));
    if(progress>3){stage=4;count=Math.min(dice.length-1,progress-3);}
  }
  renderCinematicCombat(battle,{stage,count});
}
function restoreCinematicCombat() {
  if(!battle)return;
  if(battle.phase==='complete')showCompletedCinematicCombat();
  else if(!cinematicLocalCombat())renderDrivenCombatProgress();
  else if(battle.phase==='defender'||battle.phase==='resolve'){
    // A Classic save can be waiting for a player decision. Input is guarded during
    // restoration, so expose the real controls and leave the recorded rolls alone.
    battleDialog.removeAttribute('data-cinematic-local');
  }
}
function bindCombatPresentation() {
  for (const id of ['combat-cinematic','combat-auto-reveal','combat-reveal-speed','combat-skip','combat-next',
    'combat-running-ar','combat-effective-armour','combat-reveal-stage','combat-attack-modifiers',
    'combat-defence-modifiers','combat-attack-dice','combat-defence-dice']) {
    if (!battleDialog.querySelector('#'+id)) throw Error('Missing combat control: '+id);
  }
  document.querySelector('#combat-auto-reveal').addEventListener('click',()=>updateCombatPresentation(()=>{
    combatAutoReveal=!combatAutoReveal;
    try{localStorage.setItem(combatRevealPreferenceKey,String(combatAutoReveal));}catch(_){}
    renderCombatPlayback();
    const state=battle&&combatRevealStates.get(battle);
    if(state&&battle.phase==='revealing'){renderCinematicCombat(battle,state);scheduleCinematicReveal();}
  }));
  document.querySelector('#combat-reveal-speed').addEventListener('click',()=>updateCombatPresentation(()=>{
    combatRevealSpeed=combatRevealSpeed===1?2:1;renderCombatPlayback();scheduleCinematicReveal();
  }));
  document.querySelector('#combat-skip').addEventListener('click',finishCinematicReveal);
  document.querySelector('#combat-next').addEventListener('click',advanceCinematicReveal);
  battleDialog.addEventListener('click',event=>{
    if(!cinematicLocalCombat()||event.target.closest('button,a,input,select,textarea,#combat-modifier-popup')||combatAutoReveal)return;
    const state=battle&&combatRevealStates.get(battle);
    if(state&&state.stage<4)advanceCinematicReveal();
  });
}
