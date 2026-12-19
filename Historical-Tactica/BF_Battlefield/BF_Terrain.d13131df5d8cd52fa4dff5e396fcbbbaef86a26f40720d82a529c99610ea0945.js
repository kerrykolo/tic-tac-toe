// ======================================================
// BF.Terrain
// ======================================================
// PURPOSE: Existing game functions grouped by responsibility.
// Shared classic-script state remains authoritative.
// ======================================================

  // Cache only geometry. Occupants and structures remain live DOM state.
  let battlefieldNeighbors = new WeakMap();

  function initialiseBattlefieldLookup(body) {
    battlefieldNeighbors = new WeakMap();
    const rows = Array.from(body.rows, row => Array.from(row.cells));
    for (const [y,row] of rows.entries()) {
      for (const [x,cell] of row.entries()) {
        battlefieldNeighbors.set(cell, [rows[y-1]?.[x], rows[y+1]?.[x], row[x-1], row[x+1]]);
      }
    }
  }

  function orthogonalNeighbors(cell) {
    const cached = battlefieldNeighbors.get(cell);
    if (cached) return cached.slice(); // Movement callers may append gateways.
    const row = cell.parentElement.sectionRowIndex;
    const column = cell.cellIndex;
    return [
      table.rows[row - 1]?.cells[column],
      table.rows[row + 1]?.cells[column],
      table.rows[row].cells[column - 1],
      table.rows[row].cells[column + 1],
    ];
  }

  // Accept virtual occupancy and exclude a relocating marker when requested.
  function countNearbyFactions(cell, {includeCentre = true, at = battlefieldUnitAt, exclude = null} = {}) {
    const counts = new Map();
    const neighbors = orthogonalNeighbors(cell);
    const cells = includeCentre ? [cell, ...neighbors] : neighbors;
    for (const nearby of cells) {
      const unit = at(nearby);
      if (!isCombatant(unit) || unit === exclude) continue;
      const faction = unit.dataset.faction;
      if (faction) counts.set(faction, (counts.get(faction) ?? 0) + 1);
    }
    return counts;
  }

  // Row-major Manhattan range; occupancy and target eligibility remain live.
  function tilesWithinRange(origin, range) {
    const y = origin.parentElement.sectionRowIndex, x = origin.cellIndex;
    return cellsInRange(x, y, range, table.rows.length, row => table.rows[row].cells);
  }

  function cellsInRange(x, y, range, height, getRow, diagonals = false) {
    const radius = Math.floor(range);
    const cells = [];
    for (let row = Math.max(0,y-radius); row <= Math.min(height-1,y+radius); row++) {
      const reach = diagonals ? radius : radius - Math.abs(row-y);
      const columns = getRow(row);
      for (let col = Math.max(0,x-reach); col <= Math.min(columns.length-1,x+reach); col++) cells.push(columns[col]);
    }
    return cells;
  }

  function battlefieldUnitAt(cell) {
    return cell?.dataset.safeHaven ? null : cell?.querySelector('.unit');
  }

  function homelandOwner(cell) {
    return cell?.dataset.safeHaven || cell?.dataset.homelandBase;
  }

  function baseGateway(cell) {
    const index = matchMap?.homelands?.[Number(cell.dataset.safeHaven) - 1]?.index;
    return index === undefined ? null : table.rows[Math.floor(index / matchMap.width)].cells[index % matchMap.width];
  }

  function affectsSettlement(cell) {
    return cell?.matches(townSiteSelector) || (cell && modifiers.contestedSettlements && orthogonalNeighbors(cell).some(neighbor => neighbor?.matches(townSiteSelector)));
  }

  function markStructure(cell, faction, name) {
    const marker = document.createElement('span');
    marker.className = name === 'Outpost' ? 'base-marker outpost-marker' : 'base-marker';
    marker.dataset.faction = faction;
    marker.textContent = name;
    marker.dataset.terrainLabel = cell.getAttribute('aria-label');
    cell.append(marker);
    cell.setAttribute('aria-label', `${marker.dataset.terrainLabel}, Faction ${faction} ${name.toLowerCase()}`);
  }

  function renderBases(body, map, visible) {
    for (const { index, player, safeHavens } of map.homelands ?? []) {
      if (player >= visible) continue;
      const baseCell = body.rows[Math.floor(index / map.width)].cells[index % map.width];
      baseCell.dataset.homelandBase = String(player + 1);
      for (const haven of safeHavens) {
        const cell = body.rows[Math.floor(haven / map.width)].cells[haven % map.width];
        if (cell.dataset.safeHaven) continue;
        cell.dataset.safeHaven = String(player + 1);
        cell.setAttribute('aria-label', `${cell.getAttribute('aria-label')}, Faction ${player + 1} Safe Haven`);
        const label = document.createElement('span');
        label.className = 'safe-haven-label';
        label.textContent = 'Safe Haven';
        cell.append(label);
      }
    }
    for (const { index, player } of map.bases) {
      if (player >= visible) continue;
      markStructure(body.rows[Math.floor(index / map.width)].cells[index % map.width], String(player + 1), 'Base');
    }
  }
