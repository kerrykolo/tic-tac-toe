// ======================================================
// GPR.Replenish
// ======================================================
// Existing CPU functions; shared classic-script game state.
// Function bodies preserved during structural relocation.
// ======================================================

  function cpuShouldReplenish(supply,roll,ap) {
    if (lastStandActive()) return false;
    if(supply>cpuGpr.supplyThreshold||roll<cpuGpr.replenishRoll)return false;
    // Replenishment requires capacity and enough AP for recovery. Decay never
    // changes a CPU decision; Winter applies it automatically.
    return ap===undefined||(supply<modifiers.supplyCap&&ap>=modifiers.winterAP);
  }
