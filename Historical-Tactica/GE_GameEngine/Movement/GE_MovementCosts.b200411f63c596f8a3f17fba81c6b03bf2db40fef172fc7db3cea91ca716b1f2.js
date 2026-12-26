// ======================================================
// GE.MovementCosts
// ======================================================
// PURPOSE: Existing game functions grouped by responsibility.
// Shared classic-script state remains authoritative.
// ======================================================

  function apMovementCost(distance, yellowPoints, paidPool) {
    const yellow = Math.min(distance, yellowPoints);
    const ap = yellow > 0 && paidPool === undefined ? 1 : distance - yellow;
    return { yellow, ap };
  }

  function movementBonus(marker) {
    return Number(unitCards.get(marker)?.stats.movementBonus) || 0;
  }
