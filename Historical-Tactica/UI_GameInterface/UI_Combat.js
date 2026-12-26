// ======================================================
// UI.Combat
// ======================================================
// PURPOSE: Existing game functions grouped by responsibility.
// Shared classic-script state remains authoritative.
// ======================================================

  function showCombatant(side, marker, direction, effect, cell = marker.closest('td')) {
    const terrainName = cell.dataset.terrain;
    side.dataset.terrain = terrainName;
    side.querySelector('small').textContent = terrainName;
    side.querySelector('.battle-terrain-effect').textContent = effect || 'No terrain modifier';
    const card = side.querySelector('.battle-unit-card');
    card.dataset.faction = marker.dataset.faction;
    updateCombatPresentation(() => renderCombatPortrait(side, marker, direction));
    const stats = unitCards.get(marker).stats;
    card.querySelector('.battle-name').textContent = direction === 'right'
      ? `${stats.unitName} ▸` : `◂ ${stats.unitName}`;
    if (direction === 'right') closeCombatModifierPopup();
    renderCompactCombatStats(card, direction === 'right' ? 'attacker' : 'defender');
  }

  // Combat UI only: add five percentage points to exact odds. Keep the
  // engine, CPU decisions and historical turn-log probability format unchanged.
  function displayCombatPreviewProbability(probability) {
    if (!Number.isFinite(probability) || probability < 0 || probability > 1) return null;
    if (probability === 0 || probability === 1) return probability * 100;
    return Math.min(99, Math.round(probability * 100 + 5));
  }

  // Read-only presentation of the authoritative combat context.
  function compactCombatEntries(combat, side) {
    const attacker=side==='attacker';
    return {
      base:attacker?(combat.divineFrenzy?'1D6':combat.bonus):combat.armor,
      modifiers:attacker
        ? (combat.divineFrenzy ? [['Divine Frenzy',visibleBlessing(combat)]] : [['Charge',combat.chargeAttack],['Flanking attack',combat.normalFlank],['Hammer and Anvil',combat.cavalryFlank],[combat.attackerTerrain,combat.terrainAttack]])
        : [['Adjacent Hoplites',combat.hopliteArmor],[combat.defenderTerrain,combat.terrainArmor],['Garrison Armour',combat.garrisonArmour]],
      support:attacker
        ? [['Adjacent SV',combat.adjacentSupport],['Garrison SV',combat.attackGarrisonSupport],['Reinforcement SV',combat.reinforcement?2:0]]
        : [['Adjacent SV',combat.defenceAdjacentSupport],['Garrison SV',combat.defenceGarrisonSupport]],
      sv:combat.unarmedTarget?0:attacker?effectiveAttackSV(combat):defenceDiceCount(combat)-1,
    };
  }

  function combatEntryTotal(entries) {
    return entries.reduce((sum,[,v])=>sum+(Number.isFinite(v)?v:0),0);
  }

  let combatModifierTrigger=null,combatModifierEventsBound=false;
  const combatModifierData=new WeakMap();
  function closeCombatModifierPopup(restoreFocus=false) {
    const trigger=combatModifierTrigger;combatModifierTrigger=null;
    const popup=document.getElementById('combat-modifier-popup');
    if(popup)popup.hidden=true;
    if(trigger){trigger.setAttribute('aria-expanded','false');if(restoreFocus&&trigger.isConnected&&trigger.getClientRects().length)trigger.focus({preventScroll:true});}
  }

  function positionCombatModifierPopup() {
    const popup=document.getElementById('combat-modifier-popup'),trigger=combatModifierTrigger;
    if(!trigger||!popup||popup.hidden)return;
    if(!battleDialog.open||!trigger.isConnected||!trigger.getClientRects().length){closeCombatModifierPopup();return;}
    positionInfoPopup(popup, trigger, closeCombatModifierPopup);
  }

  function positionInfoPopup(popup, trigger, close) {
    const rect=trigger.getBoundingClientRect(),v=window.visualViewport;
    const left=v?.offsetLeft??0,top=v?.offsetTop??0,width=v?.width??window.innerWidth,height=v?.height??window.innerHeight;
    if(rect.bottom<top||rect.top>top+height){close();return;}
    popup.style.maxWidth=Math.max(0,width-16)+'px';popup.style.maxHeight=Math.max(0,height-16)+'px';
    const w=popup.offsetWidth,h=popup.offsetHeight;
    popup.style.left=Math.max(left+8,Math.min(rect.left,left+width-w-8))+'px';
    const preferred=rect.bottom+6+h<=top+height-8?rect.bottom+6:rect.top-h-6;
    popup.style.top=Math.max(top+8,Math.min(preferred,top+height-h-8))+'px';
  }

  function bindCombatModifierEvents() {
    if(combatModifierEventsBound)return;
    const popup=document.getElementById('combat-modifier-popup');
    combatModifierEventsBound=true;
    popup.querySelector('button').addEventListener('click',()=>closeCombatModifierPopup(true));
    document.addEventListener('pointerdown',event=>{
      if(combatModifierTrigger&&!popup.contains(event.target)&&!event.target.closest('[data-combat-modifier]'))closeCombatModifierPopup();
    },true);
    window.addEventListener('keydown',event=>{
      if(event.key==='Escape'&&combatModifierTrigger){event.preventDefault();event.stopImmediatePropagation();closeCombatModifierPopup(true);}
      // Local inspection only: intercept before the CPU gameplay key guard.
      if(battleDialog.open&&['Enter',' '].includes(event.key)&&event.target instanceof HTMLButtonElement&&battleDialog.contains(event.target)&&event.target.matches('[data-combat-modifier],#combat-modifier-popup button')&&!event.target.disabled){
        event.preventDefault();event.stopImmediatePropagation();if(!event.repeat)event.target.click();
      }
    },true);
    window.addEventListener('resize',positionCombatModifierPopup);
    window.addEventListener('scroll',positionCombatModifierPopup,true);
    window.visualViewport?.addEventListener('resize',positionCombatModifierPopup);
    window.visualViewport?.addEventListener('scroll',positionCombatModifierPopup);
    battleDialog.addEventListener('close',()=>{if(!battleDialog.open)closeCombatModifierPopup();});
  }

  // Counterfactual snapshots only: never mutate the authoritative battle.
  function tacticalProbabilityBreakdown(combat) {
    const final=choosingCombatPreviewProbability(combat);
    if(combat.unarmedTarget || combat.divineFrenzy || combat.phase!=='attacker') return [['Final actual probability',final]];
    const base={...combat,effectiveArmor:combat.armor,chargeAttack:0,normalFlank:0,cavalryFlank:0,terrainAttack:0,committedSupport:0,defenceAdjacentSupport:0,defenceGarrisonSupport:0,reinforcement:false};
    const defence={...base,effectiveArmor:combat.effectiveArmor};
    const attack={...defence,chargeAttack:combat.chargeAttack,normalFlank:combat.normalFlank,cavalryFlank:combat.cavalryFlank,terrainAttack:combat.terrainAttack};
    const dice={...attack,defenceAdjacentSupport:combat.defenceAdjacentSupport,defenceGarrisonSupport:combat.defenceGarrisonSupport,committedSupport:Math.min(combat.committedSupport,effectiveAttackSV({...combat,reinforcement:false}))};
    return [['Base attack vs base armour',exactKillChance(base)],['Defence modifiers',exactKillChance(defence)],['Attack modifiers',exactKillChance(attack)],['Additional dice',exactKillChance(dice)],['Reinforcement',exactKillChance(combat)],['Final actual probability',final]];
  }

  function fillCombatModifierPopup(trigger) {
    const popup=document.getElementById('combat-modifier-popup'),data=combatModifierData.get(trigger);
    if(!data)return;
    popup.querySelector('h3').textContent=data.title;
    const content=popup.querySelector('[data-modifier-content]');content.replaceChildren();
    if(data.probability){
      const list=document.createElement('dl');
      list.className='combat-probability-breakdown';
      const rows=tacticalProbabilityBreakdown(battle);
      for(const [index,[name,value]] of rows.entries()){
        const dt=document.createElement('dt'),dd=document.createElement('dd');
        const endpoint=index===0||index===rows.length-1;
        dt.textContent=index===rows.length-1?'Final success rate':index===0?'Base success rate':name;
        dt.className=dd.className=endpoint?'probability-endpoint':'probability-contribution';
        const previous=rows[index-1]?.[1];
        if(endpoint){
          dd.textContent=Number.isFinite(value)?Math.round(value*100)+'%':'—';
        }else if(Number.isFinite(value)&&Number.isFinite(previous)){
          const delta=Math.round((value-previous)*100);
          dd.textContent=(delta<0?'−':'+')+Math.abs(delta)+'%';
          dd.dataset.direction=delta>0?'positive':delta<0?'negative':'neutral';
          dd.title='Estimated percentage-point contribution';
        }else dd.textContent='—';
        list.append(dt,dd);
      }
      content.append(list);
      positionCombatModifierPopup();return;
    }
    for(const [heading,entries] of [['Modifiers',data.entries],['Support Value',data.support||[]]]){
      if(heading==='Support Value'&&!data.support)continue;
      const label=document.createElement('strong');label.textContent=heading;content.append(label);
      const list=document.createElement('dl');
      for(const [name,value] of [...entries.filter(([,v])=>Number.isFinite(v)&&v!==0),['Total',combatEntryTotal(entries)]]){
        const dt=document.createElement('dt'),dd=document.createElement('dd');
        dt.textContent=name;dd.textContent=signedModifier(value);list.append(dt,dd);
      }
      content.append(list);
    }
    positionCombatModifierPopup();
  }

  function configureCombatModifierButton(button,title,entries,support,label,probability=false) {
    bindCombatModifierEvents();combatModifierData.set(button,{title,entries,support,probability});
    button.textContent=label??signedModifier(combatEntryTotal(entries));
    button.setAttribute('aria-label',title+' '+button.textContent+'; show breakdown');
    if(!button.hasAttribute('data-combat-modifier')){
      button.type='button';button.dataset.combatModifier='';
      button.setAttribute('aria-controls','combat-modifier-popup');button.setAttribute('aria-expanded','false');
      button.addEventListener('click',()=>{
        if(combatModifierTrigger===button){closeCombatModifierPopup(true);return;}
        closeCombatModifierPopup();combatModifierTrigger=button;button.setAttribute('aria-expanded','true');
        document.getElementById('combat-modifier-popup').hidden=false;fillCombatModifierPopup(button);
      });
    }
    if(combatModifierTrigger===button)fillCombatModifierPopup(button);
  }

  function renderCompactCombatStats(card,side) {
    const data=compactCombatEntries(battle,side),host=card.querySelector('.card-stats');
    let fields=host.querySelectorAll('[data-combat-stat]');
    if(fields.length!==3){
      host.replaceChildren();
      for(const label of [side==='attacker'?'Attack':'Armour','Modifier','SV']){
        const cell=document.createElement('div'),dt=document.createElement('dt'),dd=document.createElement('dd');
        cell.dataset.combatStat='';dt.textContent=label;cell.append(dt,dd);host.append(cell);
        if(label==='Modifier'){const button=document.createElement('button');button.className='combat-modifier-button';dd.append(button);}
      }
      fields=host.querySelectorAll('[data-combat-stat]');
    }
    fields[0].querySelector('dd').textContent=Number.isFinite(data.base)||data.base==='1D6'?data.base:'—';
    configureCombatModifierButton(fields[1].querySelector('button'),side==='attacker'?'Attack modifiers':'Armour modifiers',data.modifiers,data.support,side==='attacker'&&battle.divineFrenzy&&visibleBlessing(battle)===undefined?'?':undefined);
    fields[2].querySelector('dd').textContent=data.sv;
  }

  function renderCombatPreviewDice(host,count,capacity) {
    const slots=Math.max(count,Number.isSafeInteger(capacity)?capacity:count);
    while(host.children.length>slots)host.lastElementChild.remove();
    while(host.children.length<slots){const die=document.createElement('span');die.className='combat-preview-die';die.setAttribute('aria-hidden','true');host.append(die);}
    [...host.children].forEach((die,i)=>{die.toggleAttribute('data-selected',i<count);die.textContent=i<count?'?':'·';});
    host.setAttribute('aria-label',count+' selected dice'+(slots>count?', '+(slots-count)+' additional slots':''));
  }

  function choosingCombatPreviewProbability(combat) {
    // Committed historical battles must retain their recorded pre-roll odds.
    return combat.phase!=='attacker'&&Number.isFinite(combat.successProbability)
      ? combat.successProbability : exactKillChance(combat);
  }

  function renderBattleResources() {
    battleResources.textContent = `${remainingAP} AP available · ${controls.get(activeFaction).supply} Supply`;
  }

  function visibleBlessing(combat) {
    return combat.divineFrenzy && !['attacker','blessing','blessing-rolling'].includes(combat.phase) ? combat.blessing : undefined;
  }

  function renderBlessingPopup() {
    const popup=document.querySelector('#blessing-popup'), pray=document.querySelector('#blessing-pray');
    const active=blessingPhase(battle);
    popup.hidden=!active;
    for (const node of battleDialog.children) {
      if (node===popup) continue;
      if (active && !node.inert) { node.inert=true; node.dataset.blessingInert=''; }
      else if (!active && node.hasAttribute('data-blessing-inert')) { node.inert=false; delete node.dataset.blessingInert; }
    }
    if (!active) return;
    const rolling=battle.phase==='blessing-rolling', revealed=battle.phase==='blessing-reveal';
    const faces=battle.blessingFaces ?? [battle.blessing];
    const dice=[popup.querySelector('#blessing-die'),popup.querySelector('#blessing-die-second')];
    dice.forEach((die,i)=>{
      die.hidden=i===1&&!battle.blessingEnhanced;
      die.classList.toggle('rolling',rolling&&!die.hidden);
      die.style.setProperty('--blessing-duration', Math.max(1,blessingAnimationDuration())+'ms');
      die.textContent=revealed&&!die.hidden?String.fromCodePoint(0x267F+faces[i]):'⚄';
      die.setAttribute('aria-label',revealed&&!die.hidden?'Die showing '+faces[i]:rolling?'Rolling die':'Unrolled die');
    });
    popup.querySelector('#blessing-result').textContent=revealed?'+'+battle.blessing+' Attack':battle.blessingEnhanced?'2D6 Attack':'1D6 Attack';
    const sacrifice=popup.querySelector('#blessing-sacrifice');
    sacrifice.hidden=battle.phase!=='blessing';
    sacrifice.disabled=!blessingSacrificeQuote();
    sacrifice.textContent=battle.blessingEnhanced?'Sacrifice offered · 2D6 Attack':'Offer a Sacrifice · 1 Supply';
    pray.disabled=battle.phase!=='blessing';
    pray.textContent=rolling?'Praying…':revealed?'Blessed':'Pray';
  }

  function tacticalAdvantageGrade(preview) {
    return preview >= 90 ? 'A' : preview >= 65 ? 'B' :
      preview >= 45 ? 'C' : preview >= 30 ? 'D' : 'E';
  }

  function tacticalAdvantageText(preview) {
    if (preview === null) return 'Tactical Advantage: —';
    const grade = tacticalAdvantageGrade(preview);
    const explanation = {A:'Overwhelming advantage',B:'Favourable engagement',
      C:'Evenly matched',D:'Unfavourable engagement',E:'May the gods be with you.'}[grade];
    return `Tactical Advantage: ${grade} · ${explanation}`;
  }

  function updateAttackPool() {
    renderBlessingPopup();
    const availableAP = battle.phase === 'attacker' ? remainingAP : battle.availableAP;
    const baseAP = attackBaseAP(battle);
    const dice = attackDiceCount(battle);
    const reinforce = document.querySelector('#combat-reinforcement');
    reinforce.hidden = battle.phase !== 'attacker' || !!battle.unarmedTarget || !!battle.divineFrenzy;
    reinforce.disabled = battle.phase !== 'attacker' || (!battle.reinforcement && !reinforcementQuote(battle, controls.get(activeFaction).supply, remainingAP));
    reinforce.setAttribute('aria-pressed', String(battle.reinforcement === true));
    reinforce.textContent = 'Reinforcement · +2 SV · 1 Supply';
    supportCount.textContent = signedModifier(battle.committedSupport);
    document.querySelector('#attack-dice-cost').textContent = [
      battle.divineFrenzy ? '1 attack die · Divine Frenzy' : dice === 1 ? '1 attack die' : `${dice} attack dice`,
      `${baseAP + battle.committedSupport} AP committed`,
      battle.reinforcement ? (battle.reinforcementPaid ? '1 Supply spent' : '1 Supply reserved') : '',

    ].filter(Boolean).join(' · ');
    if (diceMax) diceMax.disabled = !battle.canCommitSupport || battle.phase !== 'attacker' || battle.committedSupport >= maxAttackSupport(battle, availableAP);
    diceMinus.disabled = battle.phase !== 'attacker' || battle.committedSupport === 0;
    dicePlus.disabled = !battle.canCommitSupport || battle.phase !== 'attacker' ||
      battle.committedSupport >= maxAttackSupport(battle, availableAP);
    const preview=displayCombatPreviewProbability(choosingCombatPreviewProbability(battle));
    const oddsText=tacticalAdvantageText(preview), [grade,explanation]=oddsText.split(' · ');
    document.querySelector('#battle-odds-grade').textContent=grade;
    document.querySelector('#battle-odds-explanation').textContent=explanation?' · '+explanation:'';
    document.querySelector('#battle-odds-explanation').classList.toggle('tactical-prayer',grade==='Tactical Advantage: E');
    const probabilityButton = document.querySelector('#combat-probability-details');
    probabilityButton.dataset.grade = grade;
    configureCombatModifierButton(probabilityButton,'Combat probability breakdown',[],null,'+',true);
    const choosing=battle.phase==='attacker';
    const projected=document.querySelector('#combat-projected-resources');
    const portraitResources = document.querySelector('#portrait-combat-resources');
    if (choosing) {
      const ap = Math.max(0, remainingAP - baseAP - battle.committedSupport);
      const supply = controls.get(activeFaction).supply - (battle.reinforcement && !battle.reinforcementPaid ? 1 : 0);
      portraitResources.textContent = ap + ' AP · ' + supply + ' Supply';
    }
    projected.hidden=!choosing||!!battle.unarmedTarget;
    if(choosing){
      const supply=controls.get(activeFaction).supply;
      projected.textContent=`After attack: ${Math.max(0,remainingAP-baseAP-battle.committedSupport)} AP · ${Math.max(0,supply-(battle.reinforcement&&!battle.reinforcementPaid?1:0))} Supply`;
    }else closeCombatModifierPopup();
    for(const side of ['attacker','defender'])renderCompactCombatStats(document.querySelector('#battle-'+side+' .battle-unit-card'),side);
    const defence=battle.unarmedTarget?0:defenceDiceCount(battle),attack=battle.unarmedTarget?0:dice;
    const capacity=battle.unarmedTarget?0:1+Math.max(0,maxAttackSupport(battle,availableAP));
    renderCombatPreviewDice(document.querySelector('#combat-preview-attack-dice'),attack,capacity);
    renderCombatPreviewDice(document.querySelector('#combat-preview-defence-dice'),defence,defence);
    document.querySelector('#combat-preview-defence-count').textContent=defence+' dice · Automatic · Free';
  }

  function combatRollText(rolls, keptText, sum = false) {
    return sum ? `${rolls.join(' + ')} = ${keptText}` : rolls.length === 1 ? String(keptText) : `${rolls.join(', ')} · kept ${keptText}`;
  }

  function defenceRollText(roll) {
    const value = defenceValue(roll);
    return value === roll ? String(roll) : `${roll} (counts as ${value})`;
  }

  function attackModifierText({ chargeKind, chargeAttack, normalFlank, cavalryFlank }) {
    return [
      chargeKind ? `Charge · ${signedModifier(chargeAttack)} Attack` : '',
      normalFlank ? `Flanking attack · ${signedModifier(normalFlank)} Attack` : '',
      cavalryFlank ? `Hammer and Anvil · ${signedModifier(cavalryFlank)} Attack` : '',
    ].filter(Boolean).join(' · ');
  }

  function adjacentSupportText({ adjacentSupport, defenceAdjacentSupport }) {
    return [adjacentSupport ? `Attacker formation +${adjacentSupport} SV` : '',
      defenceAdjacentSupport ? `Defender formation +${defenceAdjacentSupport} SV` : ''].filter(Boolean).join(' · ');
  }

  function garrisonModifierText({ attackGarrisonSupport, defenceGarrisonSupport, garrisonArmour }) {
    return [
      garrisonArmour ? `Defender garrison · ${signedModifier(garrisonArmour)} Armour` : '',
      attackGarrisonSupport ? `Attacker garrison · ${signedModifier(attackGarrisonSupport)} SV` : '',
      defenceGarrisonSupport ? `Defender garrison · ${signedModifier(defenceGarrisonSupport)} SV` : '',
    ].filter(Boolean);
  }

  function renderBonusColumns(combat) {
    const rows = [
      ['Attack Bonus', [['Divine Frenzy', visibleBlessing(combat)], ['Critical strike', combat.critical], ['Charge', combat.chargeAttack], ['Flanking attack', combat.normalFlank], ['Companion Cavalry', combat.cavalryFlank], [combat.attackerTerrain, combat.terrainAttack]], [['Adjacent SV', combat.adjacentSupport], ['Garrison SV', combat.attackGarrisonSupport], ['Reinforcement SV', combat.reinforcement ? 2 : 0]]],
      ['Armour Bonus', [['Adjacent Hoplites', combat.hopliteArmor], [combat.defenderTerrain, combat.terrainArmor], ['Garrison Armour', combat.garrisonArmour], ['Defence die', defenceValue(combat.defenceRoll)]], [['Adjacent SV', combat.defenceAdjacentSupport], ['Garrison SV', combat.defenceGarrisonSupport]]],
    ];
    const grid = document.createElement('div'); grid.className = 'battle-bonus-columns';
    for (const [label, bonuses, support] of rows) {
      const section = document.createElement('section'), title = document.createElement('h4'), list = document.createElement('ul'), total = document.createElement('strong');
      title.textContent = label;
      for (const [name,value] of bonuses) if (value) { const li = document.createElement('li'); li.textContent = name + ' ' + signedModifier(value); list.append(li); }
      total.textContent = 'Total ' + signedModifier(bonuses.reduce((sum, [,value]) => sum + (value || 0), 0));
      section.append(title,list,total);
      for (const [name,value] of support) if (value) { const note = document.createElement('div'); note.textContent = name + ' ' + signedModifier(value); section.append(note); }
      grid.append(section);
    }
    battleModifiers.replaceChildren(grid);
  }

  function showBattleModifiers() {
    const modifiers = [];
    if (battle.divineFrenzy && visibleBlessing(battle)!==undefined) modifiers.push(`Divine Frenzy · +${battle.blessing} Attack`);
    if (battle.critical) modifiers.push(`Critical strike · ${signedModifier(battle.critical)} Attack`);
    if (battle.chargeKind || battle.normalFlank) modifiers.push(attackModifierText(battle));
    if (battle.terrainAttack) modifiers.push(`${battle.attackerTerrain} · ${signedModifier(battle.terrainAttack)} Attack`);
    if (battle.hopliteArmor) modifiers.push(`Adjacent Hoplites · +${battle.hopliteArmor} Armour`);
    if (battle.terrainArmor) modifiers.push(`${battle.defenderTerrain} · ${signedModifier(battle.terrainArmor)} Armour`);
    if (battle.adjacentSupport || battle.defenceAdjacentSupport) modifiers.push(adjacentSupportText(battle));
    modifiers.push(...garrisonModifierText(battle));
    if (isTestingMatch()) battleModifiers.textContent = modifiers.join(' · ') || 'No modifiers';
    else renderBonusColumns(battle);
    battle.phase = 'resolve';
    resolveBattle.disabled = false;
    if (onlineMatch) { if (!restoringMatch) scheduleOnlineAuto(); }
    else if ((autoBattleEnabled || cinematicLocalCombat()) && !isCpuTurn() && !restoringMatch) resolveBattle.click();
    else resolveBattle.focus();
  }

  function showAdvance() {
    const { attacker, result, resource } = pendingAdvance;
    const panel = controls.get(activeFaction);
    const repositioning = resource === 'charge-reposition';
    const budget = movementBudget(resource, attacker);
    skipAdvance.textContent = repositioning ? 'Skip reposition' : 'Skip advance';
    skipAdvance.hidden = false;
    panel.end.disabled = panel.reset.disabled = true;
    panel.status.textContent = repositioning
      ? `${result} Reposition up to ${budget} ${budget === 1 ? 'square' : 'squares'} for free, or select Skip reposition.`
      : `${result} Advance one square for free, or select Skip advance.`;
    select(attacker);
    moving = resource;
    refreshMoveHighlights();
    skipAdvance.focus({ preventScroll: true });
  }

  function showChargeActions() {
    select(chargeUnit);
    if (awaitingChainChoice) {
      (continueChargeAction.disabled ? endChargeTurnAction : continueChargeAction).focus({ preventScroll: true });
      return;
    }
    if (canMove('AP')) {
      moving = 'AP';
      refreshMoveHighlights(resolveMovementBonusExpiry());
    }
    if (canUseCombatAction('charge', chargeUnit)) {
      targeting = 'charge';
      const description = chainCharge ? 'Chain Charge target · attack included' : 'Charge target · attack included';
      highlightAttackTargets(attackTargets(chargeUnit, 'charge'), description);
    }
    chargeUnit.focus({ preventScroll: true });
  }

  function renderAutoBattleSetting() { autoBattle.setAttribute('aria-pressed', String(autoBattleEnabled)); autoBattle.textContent = autoBattleEnabled ? 'Auto Battle: On' : 'Auto Battle: Off'; }

  function skipCombatAdvance() {
    if (isSummerOpen() && pendingAdvance) finishAdvance();
  }

  function chooseAttackTarget() {
    if (!canUseCombatAction('attack', selected)) return;
    const targets = attackTargets(selected);
    if (!targets.length) return;
    targeting = 'attack';
    unitActions.hidden = true;
    showSupplyOptions(false);
    highlightAttackTargets(targets, 'Attack target');
    updateOperationControls();
    controls.get(activeFaction).status.textContent = 'Choose an enemy in range or Assault an adjacent structure for 1 AP.';
    targets[0].closest('td').focus({ preventScroll: true });
  }

  function toggleAutoBattle() {
    autoBattleEnabled = !autoBattleEnabled;
    if (isTestingMatch()) testingAutoBattle = autoBattleEnabled;
    renderAutoBattleSetting();
    if (onlineMatch) { persistBattle(); if (autoBattleEnabled) scheduleOnlineAuto(); return; }
    if (!autoBattleEnabled) {
      if (battle?.phase === 'complete') cancelBattleTimer();
      return;
    }
    if (battle?.phase === 'defender') rollDefender.click();
    else if (battle?.phase === 'resolve') resolveBattle.click();
    else if (battle?.phase === 'revealing') revealBattle.click();
  }

  function handleBattleCancel(event) {
    event.preventDefault();
    if(blessingPhase(battle))return;
    if(combatModifierTrigger){closeCombatModifierPopup(true);return;}
    if (battle?.phase === 'complete') leaveBattle();
    else cancelBattle.click();
  }


// Choose once when opening a battle. Late downloads must never change a roll in progress.
let combatPresentation = 'pending';
function cinematicLocalCombat() {
  return combatPresentation === 'cinematic' && battleDialog.hasAttribute('data-cinematic-local') &&
    !onlineMatch && !isCpuTurn() && !isTestingMatch();
}

function prepareCombatPresentation() {
  const styles = document.getElementById('cinematic-combat-styles');
  if (combatPresentation === 'pending' && styles?.sheet && typeof bindCombatPresentation === 'function') {
    try {
      if (!styles.sheet.cssRules.length) throw Error('Empty combat stylesheet');
      bindCombatPresentation();
      styles.media = 'all';
      combatPresentation = 'cinematic';
    } catch (error) {
      useClassicCombat(error);
    }
  }
  updateCombatPresentation(() => resetCombatPresentation());
}

function updateCombatPresentation(render) {
  if (combatPresentation !== 'cinematic') return;
  try { render(); }
  catch (error) { useClassicCombat(error); }
}

function useClassicCombat(error) {
  const resumeReveal = cinematicLocalCombat() && battle?.phase === 'revealing';
  combatPresentation = 'classic';
  battleDialog.removeAttribute('data-cinematic-local');
  battleDialog.removeAttribute('data-cinematic-active');
  const styles = document.getElementById('cinematic-combat-styles');
  if (styles) styles.media = 'not all';
  for (const node of battleDialog.querySelectorAll('.combat-playback, .combat-portrait, #combat-cinematic')) node.hidden = true;
  // Continue the already computed result through the normal, pause-aware Classic timer.
  if (resumeReveal) scheduleBattleTimer(revealNext, battlePause);
  console.warn('Cinematic Combat unavailable. Using Classic Combat.', error);
}
