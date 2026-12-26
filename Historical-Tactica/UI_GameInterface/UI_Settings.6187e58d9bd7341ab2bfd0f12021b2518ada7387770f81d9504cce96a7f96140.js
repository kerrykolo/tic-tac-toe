// ======================================================
// UI.Settings
// ======================================================
// PURPOSE: Existing game functions grouped by responsibility.
// Shared classic-script state remains authoritative.
// ======================================================

  function normaliseCpuGpr(value) {
    const result={...cpuGprDefaults};
    for(const [key,,fallback,min,max] of cpuGprFields){
      const v=value?.[key];
      if(key==='resupply'||key==='raid')continue; // unavailable, even in imported saves
      if(typeof fallback==='boolean'?typeof v==='boolean':Number.isInteger(v)&&v>=min&&v<=max)result[key]=v;
    }
    result.replacementAnchorMax=Math.max(result.replacementAnchorMin,result.replacementAnchorMax);
    return result;
  }

  function signedModifier(value) {
    return value < 0 ? `−${Math.abs(value)}` : `+${value}`;
  }

  function fillModifierForm(values) {
    for (const [key] of modifierFields) {
      const input = modifierForm.elements.namedItem(key);
      if (input.type === 'checkbox') input.checked = values[key];
      else input.value = values[key];
    }
  }

  function fillCpuGprForm(values){
    for(const [key] of cpuGprFields){
      const input=cpuGprForm.elements.namedItem(key);
      if(input.type==='checkbox')input.checked=values[key];else input.value=values[key];
    }
  }

  function openCardEditor(key, stats) {
    editingKey = key;
    for (const field of statsForm.elements) {
      if (field.name) field.value = stats[field.name] ?? '';
    }
    statsForm.elements.unitName.setCustomValidity('');
    editor.showModal();
  }

  function getEraCards(era) {
    const names = [
      ...(starterCards[era] || []),
      ...addedCards.filter(card => card.era === era).map(card => card.name),
    ];
    const cards = names.map((name, cardIndex) => {
      // Use the original catalog name so edits do not change the card identity.
      const key = JSON.stringify([era, name, cardIndex]);
      const builtIn = cardIndex < starterCards[era]?.length;
      const type = builtIn ? { 'Levy Spearman': 'levy', 'Companion Cavalry': 'cavalry', Legionnaire: 'legionary', Hoplites: 'hoplite' }[name] : undefined;
      const defaults = { levy: peasantLevyStats, cavalry: cavalryStats, legionary: legionaryStats, hoplite: hopliteStats }[type];
      const customStats = cardStats.get(key);
      const stats = { unitName: name, ...defaults, ...customStats };
      if (type === 'levy' && stats.abilities === 'Respawns at its closest friendly town or controlled outpost if the square is empty.') {
        stats.abilities = defaults.abilities;
      }
      if (type === 'legionary' && stats.abilities === 'Pass through friendly Legionaries without spending AP on their squares.') {
        stats.abilities = defaults.abilities;
      }
      if (type === 'cavalry' && [
        'Gains +2 additional Attack on a flanking Charge.',
        'Gains +3 additional Attack on a flanking Charge.',
        'Gains extra Attack on an initial flanking Charge. Set the bonus in Settings.',
      ].includes(stats.abilities)) {
        stats.abilities = defaults.abilities;
      }
      if (type === 'cavalry' && customStats?.movementBonus === undefined) {
        for (const field of ['attack', 'armor', 'abilities']) {
          if (stats[field] === '') stats[field] = defaults[field];
        }
      }
      const movement = Number(stats.movementBonus);
      stats.movementBonus = Number.isSafeInteger(movement) && movement >= 0 ? String(movement) : defaults?.movementBonus ?? '0';
      if (defaults?.unitName && stats.unitName === name) stats.unitName = defaults.unitName;
      const armor = Number(stats.armor) || 0;
      const range = Number(stats.range) || 0;
      stats.supplyCost = armor + range;
      return { key, era, stats, type, sprite: null };
    });
    // Stable identity: adding a built-in must not shift existing user-card keys.
    if (era === 'Medieval Era') {
      const key = 'builtin:berserker';
      const defaults = { unitName: 'Berserker', attack: '1', range: '0', armor: '3', movementBonus: '0',
        abilities: 'Divine Frenzy: Gain 1D6 Attack when charging. Ignore all other Attack bonuses. Spend 1 Supply to gain an additional 1D6 Attack for that attack. Chain Charge is free.' };
      const stats = {...defaults, ...cardStats.get(key)};
      if (stats.abilities === 'Divine Frenzy: Gain 1D6 Attack when charging. Ignore all other Attack bonuses. Spend 1 Supply to gain an additional 1D6 Attack for the entire Charge sequence.' || stats.abilities === 'Divine Frenzy: When charging, roll 1D6 to determine the Attack modifier. Ignore all other Attack modifiers. The Berserker may Chain Charge for free.' || stats.abilities === 'Divine Frenzy: Upon committing to a Charge, pray for a D6 blessing as the sole Attack modifier. Roll one Attack die, which can critically strike on a natural 6; no other pre-combat modifiers or attacking SV apply.' || stats.abilities === 'Divine Frenzy: Upon committing to a Charge, pray for a D6 blessing as the sole Attack modifier. Roll one Attack die; no other modifiers or attacking SV apply.') stats.abilities = defaults.abilities;
      const movement = Number(stats.movementBonus);
      stats.movementBonus = Number.isSafeInteger(movement) && movement >= 0 ? String(movement) : '0';
      stats.supplyCost = (Number(stats.armor) || 0) + (Number(stats.range) || 0);
      cards.push({ key, era, stats, type: 'berserker', sprite: null });
    }
    return cards;
  }

  const nonCombatantDP = 3;

  function merchantCard() {
    return { key: 'non-combatant:merchant', era: 'Non-combatants', type: 'merchant', category: 'non-combatant', deploymentPoints: nonCombatantDP, sprite: null,
      stats: { unitName: 'Merchant', attack: '0', armor: '0', range: '0', movementBonus: '0', supplyCost: 0,
        specialName: 'Bartering', specialAbility: 'When adjacent to an unoccupied Town, convert remaining AP into Supply at 1 AP per Supply, up to the Supply cap. Consumes all remaining AP and ends Summer.',
        vpName: 'Commerce', vpAbility: 'During Winter, gain 1 base VP when adjacent to an unoccupied Town. Scales with Lap Bonus.' } };
  }

  function farmerCard() {
    return { key: 'non-combatant:farmer', era: 'Non-combatants', type: 'farmer',
      category: 'non-combatant', deploymentPoints: nonCombatantDP, sprite: null,
      stats: { unitName: 'Farmer',
        specialName: 'Bountiful Harvest', specialAbility: 'While any friendly Farmer is on the board, Spring AP rolls of 1 or 2 count as 3, preventing Bad Harvest.',
        vpName: 'Agriculture', vpAbility: 'Each Spring, earn 1 base VP per Farmer on Open Plains next to at least one friendly Farmer on Open Plains. Orthogonal only. Scales with Lap Bonus.' } };
  }

  function nonCombatantAbilityFields(stats) {
    return [['specialAbility', 'Faction Ability · ' + stats.specialName], ['vpAbility', 'Passive Ability · ' + stats.vpName]];
  }

  function availableUnitCards() {
    return [...eraNames.flatMap(getEraCards)
      .filter(card => card.era === 'Antiquity Era' || !disabledCards.has(card.key)), merchantCard(), farmerCard()];
  }

  function deploymentCost({ stats, deploymentPoints, category }) {
    if (category === 'non-combatant') return nonCombatantDP;
    if (Number.isSafeInteger(deploymentPoints) && deploymentPoints > 0) return deploymentPoints;
    // The card stores additional range. The base attack range is one tile.
    const range = 1 + (Number(stats.range) || 0);
    return ((Number(stats.armor) || 0) + Number(stats.movementBonus)) * range;
  }

  function armyCapacity(faction) {
    // An outpost can share its square with a deployed unit.
    return initialDeploymentCapacity(faction).combatants;
  }

  function armyTotals(roster) {
    let units = 0;
    let spent = 0;
    let civilians = 0;
    for (const [card, quantity] of roster) {
      units += quantity;
      if (card.category === 'non-combatant') civilians += quantity;
      spent += deploymentCost(card) * quantity;
    }
    return { units, spent, civilians };
  }

  const armyTypeLimit = 3;
  const nonCombatantLimit = 4;

  function armyOverflow(spent) {
    return Math.max(0, spent - armyBudgets[controls.size]);
  }

  function awardDeploymentOverflow() {
    for (const [owner, roster] of armies) {
      const excess = armyOverflow(armyTotals(roster).spent);
      for (const [faction, panel] of controls) {
        if (faction !== owner) panel.victoryPoints += excess;
      }
    }
    renderVictoryTracker();
  }

  function armyDraftIsLegal() {
    const { units, spent, civilians } = armyTotals(armyDraft);
    if (!units || civilians > nonCombatantLimit || !initialRosterFits(units, civilians, initialDeploymentCapacity(armyFaction)) || armyDraft.size > armyTypeLimit) return false;
    // A legal final purchase can be removed to restore the budget.
    const excess = armyOverflow(spent);
    return !excess || [...armyDraft.keys()].some(card => deploymentCost(card) >= excess);
  }

  function renderArmySelection(focusIndex = null, focusChange = null) {
    const budget = armyBudgets[controls.size];
    const capacity = initialDeploymentCapacity(armyFaction);
    const { units, spent, civilians } = armyTotals(armyDraft);
    armyTitle.textContent = `Faction ${armyFaction} · ${isCpuFaction(armyFaction) ? 'Select CPU Army' : 'Select Army'}`;
    armyBody.replaceChildren();
    const totals = document.createElement('p');
    totals.setAttribute('role', 'status');
    totals.textContent = `${spent} / ${budget} DP · ${armyDraft.size} / ${armyTypeLimit} unit types · ${units} / ${capacity.total} deployment spaces`;
    totals.textContent += spent > budget
      ? ` · Each opponent gains ${armyOverflow(spent)} VP. Remove a unit to adjust.`
      : ' · One final unit may exceed the budget. Each opponent gains 1 VP per excess DP.';
    armyBody.append(totals);
    const groups = [false, true].map(civilian => {
      const heading = document.createElement('h3');
      heading.textContent = civilian ? 'Non-combatants' : 'Combatants';
      armyBody.append(heading);
      if (civilian) {
        const reminder = document.createElement('p');
        reminder.textContent = `Deploy only in your Homeland (Main Base and Safe Havens). Maximum ${Math.min(nonCombatantLimit, capacity.civilians)} units (${civilians} selected).`;
        armyBody.append(reminder);
      }
      const list = document.createElement('ul');
      list.className = 'army-picker';
      armyBody.append(list);
      return list;
    });
    let focusButtons;
    armyPool.forEach((card, index) => {
      const civilian = card.category === 'non-combatant';
      const item = document.createElement('li');
      const name = document.createElement('span');
      const cost = deploymentCost(card);
      const quantity = armyDraft.get(card) ?? 0;
      name.textContent = ` · ${cost} DP`;
      const count = document.createElement('span');
      count.textContent = quantity;
      const buttons = [-1, 1].map(change => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = change < 0 ? '−' : '+';
        button.setAttribute('aria-label', `${change < 0 ? 'Remove' : 'Add'} ${card.stats.unitName}`);
        button.disabled = change < 0 ? quantity === 0 : !initialRosterFits(units + 1, civilians + Number(civilian), capacity) ||
          spent > budget || (civilian && civilians >= nonCombatantLimit) || (!quantity && armyDraft.size >= armyTypeLimit);
        if (change > 0 && !button.disabled && spent + cost > budget) {
          name.textContent += ` · Opponents +${armyOverflow(spent + cost)} VP`;
          button.setAttribute('aria-label', button.getAttribute('aria-label') + ', each opponent gains ' + armyOverflow(spent + cost) + ' VP');
        }
        button.addEventListener('click', () => {
          const next = quantity + change;
          if (next === 0) armyDraft.delete(card);
          else armyDraft.set(card, next);
          renderArmySelection(index, change);
        });
        return button;
      });
      if (index === focusIndex) focusButtons = buttons;
      const info = document.createElement('button');
      info.type = 'button';
      info.className = 'army-card-toggle';
      info.textContent = 'ⓘ';
      info.title = 'View unit card';
      info.setAttribute('aria-label', `Unit card for ${card.stats.unitName}`);
      info.setAttribute('aria-expanded', 'false');
      ruleTooltip.registerCard(info, () => createHistoricalCard(card.stats, civilian ? nonCombatantAbilityFields(card.stats) : statFields));
      info.addEventListener('click', () => {
        ruleTooltip.hide();
        const preview = item.querySelector('.historical-card');
        if (preview) preview.remove();
        else item.append(createHistoricalCard(card.stats, civilian ? nonCombatantAbilityFields(card.stats) : statFields));
        info.setAttribute('aria-expanded', String(!preview));
        info.title = preview ? 'View unit card' : 'Hide unit card';
      });
      name.prepend(card.stats.unitName + ' ', info);
      item.append(name, buttons[0], count, buttons[1]);
      groups[Number(civilian)].append(item);
    });
    armyNext.textContent = 'Ready';
    armyNext.disabled = !armyDraftIsLegal();
    if (focusIndex !== null) {
      const buttons = focusButtons;
      const preferred = buttons[focusChange > 0 ? 1 : 0];
      (preferred.disabled ? buttons.find(button => !button.disabled) ?? armyNext : preferred).focus();
    } else {
      armyBody.querySelector('.army-picker li > button:enabled')?.focus();
    }
  }

  function showArmyHandoff() {
    armyPhase = 'handoff';
    armyDraft = new Map();
    armyFaction = [...controls.keys()].find(faction => !armies.has(faction));
    if(!armyFaction){if(!armyDialog.open)armyDialog.showModal();revealArmies();return;}
    const cpu=matchMap?.controllers && isCpuFaction(armyFaction);
    if(cpu){
      const cards=armyPool.filter(card=>card.category!=='non-combatant'&&deploymentCost(card)>0);
      const card=cards.find(card=>card.type==='hoplite')??cards[0];
      if(!card)throw Error('No legal CPU army card');
      const count=Math.min(armyCapacity(armyFaction),Math.floor(armyBudgets[controls.size]/deploymentCost(card)));
      if(count<1)throw Error('No legal CPU army capacity');
      armyDraft=new Map([[card,count]]);
      if(!armyDraftIsLegal())throw Error('Invalid CPU army');
    }
    armyTitle.textContent = cpu ? `Faction ${armyFaction} · CPU Army` : `Pass to Faction ${armyFaction}`;
    armyBody.replaceChildren();
    armyNext.textContent = cpu ? 'Customise CPU Army' : 'Choose Army';
    armyNext.disabled = false;
    if (!armyDialog.open) armyDialog.showModal();
    armyNext.focus();
  }

  function revealArmies() {
    armyPhase = 'reveal';
    armyDraft = new Map();
    armyTitle.textContent = 'Armies Revealed';
    armyBody.replaceChildren();
    for (const [faction, roster] of armies) {
      const heading = document.createElement('h3');
      const { spent } = armyTotals(roster);
      heading.textContent = `Faction ${faction} · ${spent} DP` + (armyOverflow(spent) ? ` · Each opponent +${armyOverflow(spent)} VP` : '');
      const list = document.createElement('ul');
      for (const [card, quantity] of roster) {
        const item = document.createElement('li');
        item.textContent = `${quantity} × ${card.stats.unitName}`;
        list.append(item);
      }
      armyBody.append(heading, list);
    }
    armyNext.textContent = 'Begin Deployment';
    armyNext.disabled = false;
    armyNext.focus();
  }

  function renderStatRows(values, stats, fields = statFields) {
    values.replaceChildren();
    for (const [field, label] of fields) {
      const row = document.createElement('div');
      const term = document.createElement('dt');
      term.textContent = `${label}: `;
      const value = document.createElement('dd');
      const raw = stats[field];
      const signed = field === 'attack' || field === 'range' || field === 'movementBonus';
      value.textContent = raw ? (signed && Number(raw) >= 0 ? `+${Number(raw)}` : raw) : '—';
      row.append(term, value);
      values.append(row);
    }
  }

  function createHistoricalCard(stats, fields = statFields) {
    const card = document.createElement('article');
    card.className = 'historical-card';
    const title = document.createElement('h4');
    title.textContent = stats.unitName;
    const values = document.createElement('dl');
    values.className = 'card-stats';
    renderStatRows(values, stats, fields);
    card.append(title, values);
    return card;
  }

  function renderNonCombatantCatalogue() {
    const units = [
      merchantCard().stats,
      farmerCard().stats,
      { unitName: 'Diplomat', vpName: 'Diplomatic Mission', vpAbility: 'Complete a round trip from your Main Base to a Town or enemy Main Base to gain twice the one-way distance in VP; the opposing faction also gains VP equal to the one-way distance if its Main Base is visited.', specialName: 'Diplomatic Immunity', specialAbility: 'Cannot be attacked; limited to one Diplomat per faction.' },
    ];
    const section = document.createElement('section');
    section.className = 'non-combatant-column';
    section.setAttribute('aria-labelledby', 'non-combatant-title');
    const heading = document.createElement('h3');
    heading.id = 'non-combatant-title';
    heading.textContent = 'Non-combatants';
    const cards = document.createElement('div');
    cards.className = 'era-cards';
    for (const unit of units) {
      const playable = unit.unitName === 'Merchant' || unit.unitName === 'Farmer';
      const card = createHistoricalCard(unit, playable ? nonCombatantAbilityFields(unit) : [['vpAbility', unit.vpName], ['specialAbility', unit.specialName]]);
      const status = document.createElement('p');
      status.className = 'non-combatant-card-status';
      status.textContent = `${nonCombatantDP} DP · ${playable ? 'Playable' : 'Coming soon'}`;
      card.append(status);
      cards.append(card);
    }
    section.append(heading, cards);
    return section;
  }

  function renderCards() {
    const grid = catalog.querySelector('.era-grid');
    grid.replaceChildren();
    const eras = document.createElement('div');
    eras.className = 'era-list';
    for (const [index, era] of eraNames.entries()) {
      const section = document.createElement('section');
      section.className = 'era';
      const heading = document.createElement('h3');
      heading.id = `era-${index}`;
      heading.textContent = era;
      section.setAttribute('aria-labelledby', heading.id);
      const cards = document.createElement('div');
      cards.className = 'era-cards';
      const eraCards = getEraCards(era);

      for (const { key, stats, type } of eraCards) {
        const card = createHistoricalCard(stats);
        if (type === 'berserker') {
          const status = document.createElement('p');
          status.className = 'non-combatant-card-status';
          status.textContent = `${deploymentCost({ stats })} DP · Playable`;
          card.append(status);
        }
        if (type && Object.hasOwn(vrAssetRegistry, type)) {
          const image = document.createElement('img');
          image.alt = '';
          const path = vrSpritePath(vrAssetRegistry[type], 'idle', 'forward');
          if (!globalThis.releaseAssetPaths || Object.hasOwn(globalThis.releaseAssetPaths, path)) {
            image.addEventListener('error', () => image.remove());
            image.src = resolveAssetPath(path);
            card.prepend(image);
          }
        }
        const edit = document.createElement('button');
        edit.type = 'button';
        edit.className = 'edit-card';
        edit.textContent = 'Edit stats';
        edit.setAttribute('aria-label', `Edit stats for ${stats.unitName}`);
        edit.dataset.cardKey = key;
        edit.addEventListener('click', () => openCardEditor(key, stats));
        card.append(edit);
        if (era === 'Antiquity Era') {
          cards.append(card);
          continue;
        }
        const entry = document.createElement('div');
        entry.className = 'card-entry';
        const toggle = document.createElement('input');
        toggle.type = 'checkbox';
        toggle.className = 'card-toggle';
        toggle.setAttribute('role', 'switch');
        toggle.setAttribute('aria-label', `Enable ${stats.unitName}`);
        toggle.title = `Enable ${stats.unitName}`;
        toggle.checked = !disabledCards.has(key);
        toggle.addEventListener('change', () => {
          if (toggle.checked) disabledCards.delete(key);
          else disabledCards.add(key);
          try {
            localStorage.setItem(toggleStorageKey, JSON.stringify([...disabledCards]));
          } catch {
            catalogStatus.textContent = 'Toggle settings are available until the page is reloaded.';
          }
        });
        entry.append(card, toggle);
        cards.append(entry);
      }
      section.append(heading, cards);
      eras.append(section);
    }
    grid.append(eras, renderNonCombatantCatalogue());
    configureUnitAlbum(grid);
  }

  function configureUnitAlbum(grid) {
    const nav = catalog.querySelector('.album-nav');
    const pages = catalog.querySelector('.album-pages');
    const add = catalog.querySelector('#album-add');
    const details = catalog.querySelector('details');
    const sections = [...grid.querySelectorAll('.era, .non-combatant-column')];
    const button = (label, action) => {
      const element = document.createElement('button');
      element.type = 'button';
      element.textContent = label;
      element.addEventListener('click', action);
      return element;
    };
    nav.replaceChildren();
    const groups = sections.map(section => {
      const name = section.querySelector('h3').textContent;
      const list = section.querySelector('.era-cards');
      const items = [...list.children];
      const tab = button(name, () => {
        details.open = false;
        catalogStatus.textContent = '';
        show(name, 0);
      });
      const count = document.createElement('span');
      count.textContent = items.length + ' / ' + Math.max(6, Math.ceil(items.length / 6) * 6);
      tab.append(count);
      nav.append(tab);
      return { name, section, list, items, tab };
    });
    function show(category, page) {
      catalog.dataset.category = category;
      catalog.dataset.page = page;
      pages.replaceChildren();
      catalog.querySelector('.album-bar h3').textContent = category;
      const editable = eraNames.includes(category);
      details.hidden = add.hidden = !editable;
      if (editable) cardForm.elements.era.value = category;
      add.onclick = () => {
        cardForm.elements.era.value = category;
        details.open = true;
        cardForm.elements.unitName.focus();
      };
      for (const {name, section, list, items, tab} of groups) {
        section.hidden = name !== category;
        tab.setAttribute('aria-pressed', String(!section.hidden));
        if (section.hidden) continue;
        const visible = items.slice(page * 6, page * 6 + 6);
        list.replaceChildren(...visible);
        for (let i = visible.length; i < 6; i++) {
          const empty = editable ? button('+', () => add.click()) : document.createElement('div');
          empty.className = 'album-empty';
          empty.setAttribute('aria-label', editable ? 'Add unit to ' + name : 'Empty card slot');
          list.append(empty);
        }
        if (items.length > 6) {
          for (let i = 0; i < Math.ceil(items.length / 6); i++) {
            const link = button('Page ' + (i + 1), () => {
              show(category, i);
              pages.children[i].focus();
            });
            link.setAttribute('aria-pressed', String(page === i));
            pages.append(link);
          }
        }
      }
    }
    show(catalog.dataset.category || 'Classical Era', Number(catalog.dataset.page || 0));
  }

  function initialiseSettingsNavigation() {
    const gameButton = document.querySelector('#open-game-settings');
    const cpuButton = document.querySelector('#open-cpu-settings');
    const title = document.querySelector('#settings-title');
    const tabList = document.querySelector('#modifier-tabs');
    const panels = Array.from(modifierGroupList.children);

    function selectTab(index) {
      panels.forEach((panel, i) => {
        const tab = tabList.children[i];
        panel.hidden = i !== index;
        tab.tabIndex = panel.hidden ? -1 : 0;
        tab.setAttribute('aria-selected', String(!panel.hidden));
      });
    }

    panels.forEach((panel, i) => {
      const tab = document.createElement('button');
      tab.type = 'button';
      tab.id = 'modifier-tab-' + i;
      tab.textContent = modifierGroups[i][0].replace(/ modifiers$/, '');
      tab.setAttribute('role', 'tab');
      panel.id = 'modifier-panel-' + i;
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', tab.id);
      tab.setAttribute('aria-controls', panel.id);
      tab.addEventListener('click', () => selectTab(i));
      tab.addEventListener('keydown', event => {
        const count = panels.length;
        const next = {ArrowLeft: (i + count - 1) % count, ArrowRight: (i + 1) % count,
          Home: 0, End: count - 1}[event.key];
        if (next === undefined) return;
        event.preventDefault();
        selectTab(next);
        tabList.children[next].focus();
      });
      tabList.append(tab);
    });

    // Reveal the first invalid field before native validation moves focus.
    modifierForm.addEventListener('invalid', event => {
      if (event.target === modifierForm.querySelector('input:invalid')) {
        selectTab(panels.indexOf(event.target.closest('[role=tabpanel]')));
      }
    }, true);

    function openSettings(game) {
      modifierForm.hidden = !game;
      cpuGprForm.hidden = game;
      title.textContent = game ? 'Game Settings' : 'CPU Behaviour';
      if (game) {
        fillModifierForm(savedModifiers);
        modifierStatus.textContent = '';
        selectTab(0);
      } else {
        fillCpuGprForm(savedCpuGpr);
        cpuGprStatus.textContent = '';
      }
      menu.hidden = true;
      settings.hidden = false;
      main.classList.add('show-settings');
      title.focus();
    }

    function leaveSettings() {
      const game = !modifierForm.hidden;
      const form = game ? modifierForm : cpuGprForm;
      const saved = game ? savedModifiers : savedCpuGpr;
      const dirty = Array.from(form.querySelectorAll('input[name]')).some(input =>
        (input.type === 'checkbox' ? input.checked : input.valueAsNumber) !== saved[input.name]);
      if (dirty && !confirm('Discard unsaved changes and return to Settings?')) return;
      settings.hidden = true;
      menu.hidden = false;
      main.classList.remove('show-settings');
      openMenuSubmenu(settingsButton.closest('.menu-group'));
      (game ? gameButton : cpuButton).focus();
    }

    gameButton.addEventListener('click', () => openSettings(true));
    cpuButton.addEventListener('click', () => openSettings(false));
    document.querySelector('#settings-back').addEventListener('click', leaveSettings);
    document.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || event.repeat || settings.hidden || document.querySelector('dialog[open]')) return;
      event.preventDefault();
      leaveSettings();
    });

    // Unit and terrain preferences share a reset button and apply immediately.
    for (const button of document.querySelectorAll('[data-vr-reset]')) {
      button.addEventListener('click', event => {
        if (!confirm('Restore unit and terrain display defaults immediately?')) event.stopImmediatePropagation();
      }, true);
    }
  }
