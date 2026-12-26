// ======================================================
// GPR.Forced March
// ======================================================
// Existing CPU functions; shared classic-script game state.
// Function bodies preserved during structural relocation.
// ======================================================

  function cpuCanStartForcedMarch(hoplite=false) {
    return summerMode==='uncommitted'&&(hoplite||cpuGpr.forcedMarch)&&(lastStandActive() || controls.get(activeFaction).supply>=2)&&canUseOperation('forcedMarch');
  }
