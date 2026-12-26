// ======================================================
// BF.Deployment
// ======================================================
// PURPOSE: Existing game functions grouped by responsibility.
// Shared classic-script state remains authoritative.
// ======================================================

  function deploymentFaction() {
    return [...controls.keys()].find(faction => !readyFactions.has(faction));
  }

  function outpostRequired(faction) {
    return Boolean(controls.get(faction).tokenRow.querySelector('.outpost-source[data-remaining="1"]'));
  }

  function deploymentZone(cell) {
    const x = cell.cellIndex;
    const y = cell.parentElement.sectionRowIndex;
    const owner = matchMap.owners[y * matchMap.width + x];
    if (owner < 0 || !matchMap.deploymentZones) return owner;
    return inMapZone(matchMap.deploymentZones[owner], x, y) ? owner : -1;
  }

  function deploymentTileIssue(faction, cell) {
    if (deploymentZone(cell) !== Number(faction) - 1) return 'Deploy within your faction’s marked zone.';
    if (cell.classList.contains('neutral-town')) return 'Deploy outside towns. Move a unit into a town during play to garrison it.';
    return '';
  }

  // Initial deployment only. Ordinary Summer movement and Spring redeployment
  // retain their existing base access and placement rules.
  function deploymentCell(marker, element) {
    return emptyCell(element, isNonCombatant(marker) ? marker.dataset.faction : undefined);
  }

  function initialDeploymentCapacity(faction, vacated = null, occupied = null) {
    const capacity = { combatants: 0, civilians: 0, total: 0 };
    for (const cell of table.querySelectorAll('td')) {
      if (cell === occupied || !cell.dataset.terrain || cell.classList.contains('river') ||
          (cell !== vacated && cell.querySelector('.unit, .village-supply'))) continue;
      const civilian = homelandOwner(cell) === faction && canEnterBase(cell, faction);
      const combatant = canEnterBase(cell, undefined) && !deploymentTileIssue(faction, cell);
      if (civilian) capacity.civilians++;
      if (combatant) capacity.combatants++;
      if (civilian || combatant) capacity.total++;
    }
    return capacity;
  }

  function initialRosterFits(units, civilians, capacity) {
    return civilians <= capacity.civilians && units - civilians <= capacity.combatants && units <= capacity.total;
  }

  function remainingInitialRoster(faction) {
    let units = 0, civilians = 0;
    for (const source of controls.get(faction).tokenRow.querySelectorAll('.unit-source:not(.outpost-source)')) {
      const count = Number(source.dataset.remaining);
      units += count;
      if (isNonCombatant(source)) civilians += count;
    }
    return { units, civilians };
  }

  function deploymentIssue(marker, cell) {
    if (marker.classList.contains('outpost-source')) {
      return outpostSites().includes(cell) ? '' : 'Choose a highlighted tile in your Town and Outpost zone.';
    }
    if (outpostRequired(marker.dataset.faction)) return 'Place your Outpost on a highlighted tile in your Town and Outpost zone before deploying units.';
    const faction = marker.dataset.faction;
    const civilian = isNonCombatant(marker);
    const issue = civilian
      ? homelandOwner(cell) === faction ? '' : 'Deploy non-combatants within your own Homeland.'
      : deploymentTileIssue(faction, cell);
    if (issue) return issue;
    const remaining = remainingInitialRoster(faction);
    const source = marker.classList.contains('unit-source');
    if (source) {
      remaining.units--;
      if (civilian) remaining.civilians--;
    }
    const capacity = initialDeploymentCapacity(faction, source ? null : marker.closest('td'), cell);
    if (!initialRosterFits(remaining.units, remaining.civilians, capacity)) {
      return 'Keep enough legal deployment spaces for the remaining army, including non-combatants in the Homeland.';
    }
    return '';
  }

  function remainingDeployment(faction) {
    return [...controls.get(faction).tokenRow.querySelectorAll('.unit-source:not(.outpost-source)')]
      .reduce((left, source) => left + Number(source.dataset.remaining), 0);
  }

  function placeOutpost(source, cell, panel) {
    markStructure(cell, source.dataset.faction, 'Outpost');
    if (typeof vrRefreshTerrain === 'function') vrRefreshTerrain();
    renderVictoryTracker();
    source.dataset.remaining = '0';
    source.textContent = 'Outpost placed';
    select(null);
    updateFactionControls();
    panel.status.textContent = 'Outpost placed. Deploy your selected army.';
    panel.tokenRow.querySelector('.unit-source:not(.outpost-source)').focus();
  }

  function outpostSites() {
    const { width, outpostTiles } = matchMap;
    return outpostTiles
      .map(index => table.rows[Math.floor(index / width)].cells[index % width])
      .filter(cell => !cell.querySelector('.unit, .base-marker'));
  }

  function deployTestingRoster(roster) {
    for (const [index, card] of roster.entries()) {
      const cells = table.rows[index + 1].cells;
      for (const column of [6, 7]) createUnit(cells[column], '1', card);
      for (const column of [8, 9]) createUnit(cells[column], '2', card);
      if (card.type === 'hoplite') {
        createUnit(cells[5], '1', card);
        createUnit(cells[10], '2', card);
      }
    }
  }

  function deployQuickPlay() {
    const cards = getEraCards('Classical Era');
    for (const formation of quickPlayFormations) {
      const index = starterCards['Classical Era'].indexOf(formation.card);
      for (const square of formation.squares) {
        const column = square.charCodeAt(0) - 65;
        const row = Number(square.slice(1)) - 1;
        createUnit(table.rows[row].cells[column], formation.faction, cards[index]);
      }
    }
  }

  function loadDeploymentRoster() {
    for (const [faction, { tokenRow }] of controls) {
      placementHistory.delete(tokenRow);
      tokenRow.replaceChildren();
      for (const [card, count] of armies.get(faction)) {
        const source = unitTemplate.cloneNode(true);
        source.classList.add('unit-source');
        source.dataset.faction = faction;
        source.dataset.remaining = count;
        source.textContent = `${card.stats.unitName} · ${count}`;
        unitCards.set(source, card);
        tokenRow.append(source);
        bindUnitSelection(source);
      }
      if (matchPreset !== 'hotseat' && matchMap?.customPreset!=='hotseat' && Number(faction) === controls.size) {
        const source = unitTemplate.cloneNode(true);
        source.classList.add('unit-source', 'outpost-source');
        source.dataset.faction = faction;
        source.dataset.remaining = '1';
        source.textContent = 'Outpost · 1';
        tokenRow.prepend(source);
        bindUnitSelection(source);
      }
    }
    updateFactionControls();
  }

  // Use the same legal placement and Ready handlers as human deployment.
  let cpuDeployingFactions=false;
  function deployCpuFactions(){
    // Online Custom Battle uses the host's normal deployment controls for CPU seats.
    if (onlineMatch?.session.mode === 'lobby') return;
    if(cpuDeployingFactions||!matchMap?.controllers)return;
    cpuDeployingFactions=true;
    try{
      while(deploying&&!armyPhase&&isCpuFaction(deploymentFaction())){
        const faction=deploymentFaction(),panel=controls.get(faction);
        for(const source of panel.tokenRow.querySelectorAll('.unit-source')){
          while(Number(source.dataset.remaining)>0){
            const before=Number(source.dataset.remaining);
            const sites=source.classList.contains('outpost-source')?outpostSites():[...table.querySelectorAll('td')];
            const cell=sites.find(c=>deploymentCell(source,c)&&!c.classList.contains('river')&&!deploymentIssue(source,c));
            if(!cell)throw Error('No legal CPU deployment tile for faction '+faction);
            commitDrop(source,cell);
            if(Number(source.dataset.remaining)>=before)throw Error('CPU deployment rejected for faction '+faction);
          }
        }
        panel.ready.click();
        if(!readyFactions.has(faction))throw Error('CPU deployment readiness rejected');
      }
    }finally{cpuDeployingFactions=false;}
    persistBattle();
  }
