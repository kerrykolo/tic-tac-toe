// ======================================================
// GE.Garrison
// ======================================================
// PURPOSE: Existing game functions grouped by responsibility.
// Shared classic-script state remains authoritative.
// ======================================================

  function isSheltered(cell) {
    return Boolean(cell?.matches(townSiteSelector) || mainBaseAt(cell));
  }

  function mainBaseAt(cell) {
    return cell?.querySelector('.base-marker:not(.outpost-marker)');
  }

  function canEnterBase(cell, faction) {
    const base = mainBaseAt(cell);
    const haven = cell?.dataset.safeHaven;
    return (!base || base.dataset.faction === faction) && (!haven || faction === undefined || haven === faction);
  }

  function garrisonStatus(marker, cell = marker?.closest('td'), at = battlefieldUnitAt) {
    if (!isCombatant(marker) || !cell?.matches(townSiteSelector)) return null;
    const counts = countNearbyFactions(cell, {includeCentre:false, at, exclude:marker});
    const friendly = 1 + (counts.get(marker.dataset.faction) ?? 0);
    let hostile = 0;
    for (const [faction,count] of counts) if (faction !== marker.dataset.faction) hostile += count;
    const status = hostile === 0 ? 'Uncontested' : friendly > hostile ? 'Controlled' : friendly === hostile ? 'Contested' : 'Surrounded';
    return { status, friendly, hostile, isolated: friendly <= hostile };
  }
