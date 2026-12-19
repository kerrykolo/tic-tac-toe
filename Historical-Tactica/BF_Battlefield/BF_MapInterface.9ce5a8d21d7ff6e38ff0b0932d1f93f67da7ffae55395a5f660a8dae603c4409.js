// ======================================================
// BF.MapInterface
// ======================================================
// PURPOSE: Existing game functions grouped by responsibility.
// Shared classic-script state remains authoritative.
// ======================================================

  function renderBoard(body, rows, map) {
    if (body === table) body.closest('table').style.setProperty('--board-columns', rows[0].length);
    body.replaceChildren();
    for (const [rowIndex, row] of rows.entries()) {
      const boardRow = body.insertRow();
      for (const [columnIndex, tile] of [...row].entries()) {
        const cell = boardRow.insertCell();
        if (tile === ' ') {
          cell.className = 'void';
          cell.setAttribute('aria-hidden', 'true');
          continue;
        }
        const [label, icon] = terrain[tile];
        cell.dataset.terrain = label;
        cell.setAttribute('aria-label', `${String.fromCharCode(65 + columnIndex)}${rowIndex + 1}, ${label}`);
        if (!icon) continue;

        cell.className = label.toLowerCase().replaceAll(' ', '-');
        const content = document.createElement('div');
        content.className = 'tile-content';
        content.setAttribute('aria-hidden', 'true');
        const symbol = document.createElement('span');
        symbol.className = 'tile-icon';
        if (tile !== 'T') symbol.textContent = icon;
        if (tile === 'B' && map?.slots && makerBridge(map,rowIndex*map.width+columnIndex)==='horizontal') {
          symbol.textContent = '═';
        }
        const name = document.createElement('span');
        name.className = 'tile-label';
        name.textContent = tile === 'T' ? 'Town' : label;
        content.append(symbol, name);
        cell.append(content);
      }
    }
    if (body === table) initialiseBattlefieldLookup(body);
  }

  function mapRows(map, visible) {
    return Array.from({ length: map.height }, (_, row) =>
      map.tiles.slice(row * map.width, (row + 1) * map.width).map((tile, column) => {
        if (map.owners[row * map.width + column] >= visible) return ' ';
        return tile;
      })
    );
  }

  function showMapPlan() {
    if (showMakerPlan(plannedMap)) return;
    const complete = visibleQuadrants === plannedMap.players;
    renderBoard(mapPreview, mapRows(plannedMap, visibleQuadrants));
    for (let owner = 0; owner < visibleQuadrants; owner++) {
      const [x, y] = plannedMap.quadrants[owner];
      for (let i = 0; i < 8; i++) {
        mapPreview.rows[y + i].cells[x].classList.add('quadrant-left');
        mapPreview.rows[y].cells[x + i].classList.add('quadrant-top');
      }
      const start = plannedMap.starts[owner][0];
      const cell = mapPreview.rows[Math.floor(start / plannedMap.width)].cells[start % plannedMap.width];
      cell.classList.add('player-start');
      cell.textContent = `P${owner + 1}`;
      cell.setAttribute('aria-label', `${cell.getAttribute('aria-label')}, Faction ${owner + 1} starting area`);
    }
    renderBases(mapPreview, plannedMap, visibleQuadrants); paintFields(mapPreview,plannedMap);
    for (const town of plannedMap.towns.filter(t=>t.kind && t.player<visibleQuadrants)) {
      const cell=mapPreview.rows[Math.floor(town.index/plannedMap.width)].cells[town.index%plannedMap.width];
      cell.title=town.kind+' Town';
      const label=cell.querySelector('.tile-label');
      if(label)label.textContent=town.kind;
    }
    for (const cell of mapPreview.querySelectorAll('td:not(.void)')) {
      const x = cell.cellIndex;
      const y = cell.parentElement.sectionRowIndex;
      const owner = plannedMap.owners[y * plannedMap.width + x];
      if (owner < 0 || owner >= visibleQuadrants) continue;
      if (inMapZone(plannedMap.deploymentZones[owner], x, y)) cell.dataset.deployZone = owner + 1;
      if (inMapZone(plannedMap.structureZones[owner], x, y)) cell.classList.add('structure-zone');
    }
    mapProgress.textContent = `${visibleQuadrants} of ${plannedMap.players} quadrants attached. Seed: ${plannedMap.seed} · Generator ${plannedMap.generatorVersion ?? 8}`;
    if(plannedMap.generatorVersion === 9)mapProgress.textContent+=' · Forest '+plannedMap.forest+' · Hills '+plannedMap.hills+' · River '+plannedMap.flow+' · Roads '+plannedMap.roads;
    mapChecks.textContent = complete
      ? `${plannedMap.bases.length} bases at least 13 squares apart · ${plannedMap.towns.length} towns · At least ${plannedMap.townSpacing} squares apart · Connected by land or bridge. Start-to-town distances: ${plannedMap.towns.map(town => `P${town.player + 1} ${town.kind ? town.kind+' ' : ''}${town.distance} squares`).join(' · ')}. Faction 1’s shortest deployment-to-town route is ${plannedMap.openingTownDistance} ${plannedMap.openingTownDistance === 1 ? 'square' : 'squares'} on an empty board.`
      : standaloneEditor ? 'Add the remaining quadrants to use this map.' : 'Add the remaining quadrants to start a match.';
    if (typeof vrRefreshMapPreview === 'function') vrRefreshMapPreview();
    addQuadrant.disabled = complete;
    playGenerated.disabled = !complete;
  }

  function updateMapControls() {
    const {generatorVersion, roads, forest, hills, flow} = mapForm.elements;
    const legacy = generatorVersion.value === '8';
    roads.parentElement.style.display = legacy ? 'none' : '';
    for (const field of [forest, hills, flow]) {
      for (const option of field.options) {
        option.disabled = legacy && (option.value === 'random' || (field !== flow && option.value === 'none'));
        option.hidden = option.disabled;
        const size = {low:3, medium:5, high:7}[option.value];
        if (size) option.textContent = option.value[0].toUpperCase() + option.value.slice(1) + (legacy ? '' : ' · ' + size + ' tiles');
      }
      if (field.selectedOptions[0]?.disabled) field.value = field === flow ? 'horizontal' : 'medium';
    }
  }

  function planMap() {
    resetMakerTools();
    const seed = mapForm.elements.seed.value.trim();
    if (!seed) {
      mapForm.elements.seed.setCustomValidity('Enter a seed.');
      mapForm.reportValidity();
      return;
    }
    try {
      const { players, forest, hills, flow } = mapForm.elements;
      plannedMap = generateBattleMap(seed, Number(players.value), {
        generatorVersion: Number(mapForm.elements.generatorVersion.value),
        roads: mapForm.elements.roads.value, forest: forest.value, hills: hills.value, flow: flow.value,
      });
      visibleQuadrants = 1;
      showMapPlan();
    } catch (error) {
      plannedMap = null;
      visibleQuadrants = 0;
      mapPreview.replaceChildren();
      mapProgress.textContent = error.message;
      mapChecks.textContent = '';
      addQuadrant.disabled = playGenerated.disabled = true;
    }
  }

  function openMapEditor() {
    makerOptions(document.querySelector('#maker-list'));
    mapEditor.hidden = false;
    main.classList.add('show-map-editor');
    document.querySelector('#map-editor-title').focus();
  }

  function loadBattleMap(map, name) {
    cancelCameraTransition();
    battleTelemetry=null;
    resetPauseState();
    // M and U are retired terrain codes. Keep old saved maps loadable.
    if (map.tiles.some(tile => tile === 'M' || tile === 'U')) {
      map = { ...map, tiles: map.tiles.map(tile => tile === 'M' || tile === 'U' ? '.' : tile) };
    }
    // Older CPU previews have no difficulty. Normal is the backwards-compatible default.
    cpuPersistentFormations = [];
    cpuAssaultTargets = new Map();
    cpuFrontlineMemory = new Map();cpuSeenGarrisons = new Set();cpuPendingGarrisons = new Map();
    matchCpuGpr={...savedCpuGpr};cpuGpr={...matchCpuGpr};
    matchMap = map.cpuFaction && map.cpuDifficulty === undefined ? { ...map, cpuDifficulty: 'normal' } : map;
    document.querySelector('#cpu-speed-field').hidden = !hasCpuControllers(matchMap);
    configureCpuPresentation(!restoringMatch);
    applyMapView();
    matchPreset = map.controllers ? 'custom' : map === quickPlayMap || map.cpuFaction ? 'quick' : map === hotseatMap ? 'hotseat' : 'custom';
    resumeMatch.hidden = false;
    configureFactions(map.players);
    renderBoard(table, mapRows(map, map.players), map);
    renderBases(table, map, map.players); paintFields(table,map);
    table.closest('table').classList.add('generated-board');
    battlefieldTitle.textContent = name;
    if (!restoringMatch && typeof vrRefreshTerrain === 'function') vrRefreshTerrain();
    if (!onlineMatch || !restoringMatch) fitBattlefield();
  }
