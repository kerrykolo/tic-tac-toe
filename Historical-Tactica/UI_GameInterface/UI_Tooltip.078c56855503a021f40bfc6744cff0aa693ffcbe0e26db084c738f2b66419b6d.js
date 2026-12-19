// Shared, read-only rule tooltip foundation. UI bindings and preferences follow in B2.
const ruleTooltip = (() => {
  let popup = null, source = null, pending = null, delay = 500, enabled = true, touchMode = false;
  const preferenceKey = 'tactica.rule-tooltip.v1';
  function normaliseDelay(value) {
    return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(1500, Math.round(value / 250) * 250)) : 500;
  }
  function cancelPending() {
    if (pending !== null) clearTimeout(pending);
    pending = null;
  }
  function setDelay(value) {
    delay = normaliseDelay(value);
    hide();
    return delay;
  }
  let hintOwner = null, hint = '';
  function reserveHint(anchor) {
    if (!anchor.title) return;
    hintOwner = anchor;
    hint = anchor.title;
    anchor.title = '';
  }
  function releaseHint() {
    // Movement cleanup removes title, and new actions may replace it.
    if (hintOwner?.getAttribute('title') === '') hintOwner.title = hint;
    hintOwner = null;
    hint = '';
  }
  const cardFactories = new WeakMap();
  function registerCard(anchor, factory) { cardFactories.set(anchor, factory); anchor.dataset.ruleTooltip = 'unit-card'; }
  function schedule(anchor, id) {
    hide();
    if (!enabled || !anchor?.isConnected) return;
    if (anchor.title && (cardFactories.has(anchor) || readRule(id)) && !document.querySelector('#combat-modifier-popup:not([hidden]), #phase-info:not([hidden])')) reserveHint(anchor);
    if (delay === 0) return show(anchor, id);
    pending = setTimeout(() => { pending = null; show(anchor, id); }, delay);
  }
  function readRule(id) {
    const row = Array.from(document.querySelectorAll('.law-document [data-law-rule]'))
      .find(element => element.dataset.lawRule === id);
    if (!row) return null;
    const heading = row.querySelector('th');
    const cells = row.querySelectorAll('td');
    if (!heading || !cells.length) return null;
    return { title: heading.textContent.trim(), definition: cells[cells.length - 1].cloneNode(true) };
  }
  let leaveTimer;
  function hide() {
    clearTimeout(leaveTimer);
    cancelPending();
    releaseHint();
    if (source && popup) {
      const ids = (source.getAttribute('aria-describedby') || '').split(/\s+/).filter(id => id && id !== popup.id);
      if (ids.length) source.setAttribute('aria-describedby', ids.join(' '));
      else source.removeAttribute('aria-describedby');
    }
    popup?.remove();
    popup = null;
    source = null;
  }
  function position() {
    if (!popup || !source) return;
    if (!source.isConnected || !source.getClientRects().length || source.closest('[hidden]')) { hide(); return; }
    const rect = source.getBoundingClientRect(), v = window.visualViewport;
    const left = v?.offsetLeft ?? 0, top = v?.offsetTop ?? 0;
    const width = v?.width ?? window.innerWidth, height = v?.height ?? window.innerHeight;
    if (rect.bottom < top || rect.top > top + height || rect.right < left || rect.left > left + width) { hide(); return; }
    popup.style.maxWidth = Math.max(0, width - 16) + 'px';
    popup.style.maxHeight = Math.max(0, height - 16) + 'px';
    const w = popup.offsetWidth, h = popup.offsetHeight;
    // Keep the vertical operation buttons accessible while reading a rule.
    if (source.matches('button[id$="-action"]')) {
      const side = rect.left - w - 8 >= left + 8 ? rect.left - w - 8 : rect.right + 8;
      if (side + w <= left + width - 8) {
        popup.style.left = side + 'px';
        popup.style.top = Math.max(top + 8, Math.min(rect.top, top + height - h - 8)) + 'px';
        return;
      }
    }
    popup.style.left = Math.max(left + 8, Math.min(rect.left, left + width - w - 8)) + 'px';
    const y = rect.bottom + 6 + h <= top + height - 8 ? rect.bottom + 6 : rect.top - h - 6;
    popup.style.top = Math.max(top + 8, Math.min(y, top + height - h - 8)) + 'px';
  }
  function shortRule(id) {
    switch (id) {
      case 'main-base': return 'Assault from an adjacent tile to raid for VP.';
      case 'outpost': return 'Assault to occupy or raid an enemy Outpost.';
      case 'march': return summerMode === 'forcedMarch' ? `Forced March points left: ${forcedMarchPoints}.` : `Spend ${modifiers.moveCost} AP per normal tile.`;
      case 'coordinate-assault': return 'Spend 1 AP to attack or Assault an adjacent structure.';
      case 'charge':
        if (summerMode === 'charge') return 'Attack at no extra cost.';
        return initialOperationSupply() ? 'Spend 1 Supply to move and attack.' : 'Move and attack for free.';
      case 'forcedMarch': {
        const cost = initialOperationSupply() ? 'Spend 1 Supply to convert' : 'Convert';
        return `Faction mobility mode. ${cost} AP to movement (+${modifiers.forcedMarchBonus}).`;
      }
      case 'chain-charge': return chainChargeSupplyCost(chargeUnit) ? 'Spend 1 Supply to charge again.' : 'Charge again for free.';
      case 'bartering': return 'Trade all remaining AP for Supply.';
    }
  }
  function show(anchor, id) {
    hide();
    if (!enabled || !anchor?.isConnected || document.querySelector('#combat-modifier-popup:not([hidden]), #phase-info:not([hidden])')) return false;
    const factory = cardFactories.get(anchor);
    const rule = factory ? null : readRule(id);
    if (!factory && !rule) return false;
    // Read the active match's modifiers, not the Law screen's saved defaults.
    for (const value of (rule?.definition.querySelectorAll('[data-modifier]') || [])) {
      const amount = typeof modifiers === 'undefined' ? undefined : modifiers[value.dataset.modifier];
      if (typeof amount !== 'number' || !Number.isFinite(amount)) return false;
      value.textContent = value.hasAttribute('data-signed') ? signedModifier(amount) : String(amount);
    }
    const element = document.createElement('aside');
    element.id = 'rule-tooltip';
    element.setAttribute('role', 'tooltip');
    element.hidden = true;
    if (factory) {
      reserveHint(anchor);
      element.append(factory());
    } else {
    const title = document.createElement('strong');
    title.textContent = rule.title;
    const description = document.createElement('div');
    description.textContent = rule.definition.textContent.trim();
    element.append(title);
    reserveHint(anchor);
    const brief = shortRule(id);
    if (brief) description.textContent = brief;
    const minimum = hint.match(/^You need at least (\d+ (?:Supply|AP))\.$/);
    const included = minimum && brief?.startsWith('Spend ' + minimum[1] + ' ');
    if (included) description.textContent = brief.replace('Spend ', 'Requires ');
    if (!included && (!brief || anchor.disabled || anchor.dataset.terrainTooltip) && hint && !hint.startsWith('Spend ') && hint !== rule.title && hint !== description.textContent) {
      const context = document.createElement('div');
      context.textContent = hint;
      context.style.marginBottom = '6px';
      element.append(context);
    }
    element.append(description);
    if (['coordinate-assault', 'charge', 'chain-charge', 'forcedMarch', 'bartering'].includes(id)) {
      const warning = document.createElement('strong');
      warning.style.margin = '4px 0 0';
      warning.textContent = id === 'coordinate-assault' ? 'No ordinary movement. Further attacks allowed.' : id === 'forcedMarch' ? 'No combat. Reset or cancel Forced March, or finish to end Summer.' : 'Ends operations.';
      element.append(warning);
    }
    }
    element.addEventListener('pointerenter', () => clearTimeout(leaveTimer));
    element.addEventListener('pointerleave', event => { if (!source?.contains(event.relatedTarget)) hide(); });
    (anchor.closest('dialog[open]') || document.body).append(element);
    popup = element;
    source = anchor;
    const ids = (anchor.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
    anchor.setAttribute('aria-describedby', [...new Set([...ids, element.id])].join(' '));
    element.hidden = false;
    position();
    return popup !== null;
  }
  function normalisePreferences(raw) {
    return {enabled: typeof raw?.enabled === 'boolean' ? raw.enabled : true, delay: normaliseDelay(raw?.delay)};
  }
  function applyPreferences(raw, persist = false) {
    const preferences = normalisePreferences(raw);
    enabled = preferences.enabled;
    setDelay(preferences.delay);
    const toggle = document.getElementById('rule-tooltip-enabled');
    const range = document.getElementById('rule-tooltip-delay');
    const output = document.getElementById('rule-tooltip-delay-value');
    document.documentElement.classList.toggle('rule-tooltips-disabled', !enabled);
    if (toggle) toggle.checked = enabled;
    if (range) { range.value = String(delay); range.disabled = !enabled; }
    if (output) output.value = delay === 0 ? 'Instant' : (delay / 1000) + ' s';
    if (persist) {
      try { localStorage.setItem(preferenceKey, JSON.stringify(preferences)); } catch {}
    }
  }
  function init() {
    let stored;
    try { stored = JSON.parse(localStorage.getItem(preferenceKey)); } catch {}
    applyPreferences(stored);
    document.getElementById('rule-tooltip-enabled')?.addEventListener('change', event => applyPreferences({enabled: event.target.checked, delay}, true));
    document.getElementById('rule-tooltip-delay')?.addEventListener('input', event => applyPreferences({enabled, delay: Number(event.target.value)}, true));
    document.querySelector('[data-vr-reset]')?.addEventListener('click', () => applyPreferences(null, true));
    const anchorFor = target => {
      if (!(target instanceof Element) || target.closest('[data-combat-modifier], #combat-modifier-popup')) return null;
      const explicit = target.closest('[data-rule-tooltip]');
      if (explicit) return explicit;
      if (target.closest('.attack-target')) return null;
      const tile = target.closest('.board-screen .board td[data-terrain]');
      if (!tile) return null;
      const rule = tile.querySelector('.outpost-marker') ? 'outpost'
        : tile.querySelector('.base-marker') || tile.dataset.homelandBase ? 'main-base'
        : tile.dataset.safeHaven ? 'safe-haven'
        : ({River:'river', Bridge:'bridge', 'Neutral town':'town', Hill:'rough-terrain', Forest:'rough-terrain'})[tile.dataset.terrain];
      if (!rule) return null;
      const anchor = target.closest('.unit') || tile;
      anchor.dataset.terrainTooltip = rule;
      return anchor;
    };
    document.addEventListener('pointerover', event => {
      if (event.pointerType === 'touch') return;
      if (event.target.closest('.attack-target')) { hide(); return; }
      const anchor = anchorFor(event.target);
      if (anchor && anchorFor(event.relatedTarget) !== anchor) schedule(anchor, (anchor.dataset.ruleTooltip || anchor.dataset.terrainTooltip));
    });
    document.addEventListener('pointerout', event => {
      if (event.pointerType === 'touch') return;
      const anchor = anchorFor(event.target);
      if (anchor && !anchor.contains(event.relatedTarget) && !popup?.contains(event.relatedTarget)) {
        // Allow the pointer to cross the gap to a scrollable description.
        if (popup && popup.scrollHeight > popup.clientHeight) leaveTimer = setTimeout(hide, 250);
        else hide();
      }
    });
    document.addEventListener('focusin', event => {
      const anchor = anchorFor(event.target);
      if (anchor && !touchMode) schedule(anchor, (anchor.dataset.ruleTooltip || anchor.dataset.terrainTooltip));
    });
    document.addEventListener('focusout', event => {
      const anchor = anchorFor(event.target);
      if (anchor && !anchor.contains(event.relatedTarget)) hide();
    });
    document.addEventListener('pointerdown', event => {
      touchMode = event.pointerType === 'touch';
      if (!popup?.contains(event.target)) hide();
    }, true);
    document.addEventListener('click', event => {
      const anchor = anchorFor(event.target);
      if (!touchMode && !anchor?.matches('[data-tooltip-info]')) return;
      // Touch inspection is limited to non-action labels and dedicated information buttons.
      if (anchor && (anchor.matches('[data-tooltip-info]') || !anchor.closest('button, a, summary, input, select, textarea, td, [role="button"]'))) {
        show(anchor, (anchor.dataset.ruleTooltip || anchor.dataset.terrainTooltip));
      }
    });
    document.addEventListener('pointercancel', hide);
    const breakdown = document.getElementById('combat-modifier-popup');
    if (breakdown) new MutationObserver(() => { if (!breakdown.hidden) hide(); }).observe(breakdown, {attributes:true, attributeFilter:['hidden']});
    new MutationObserver(() => {
      if (source && (!source.isConnected || source.closest('[hidden]') || !source.getClientRects().length)) hide();
    }).observe(document.body, {childList:true, subtree:true, attributes:true, attributeFilter:['hidden']});
    window.addEventListener('resize', position);
    window.addEventListener('scroll', event => { if (!popup?.contains(event.target)) hide(); }, true);
    window.visualViewport?.addEventListener('resize', position);
    window.visualViewport?.addEventListener('scroll', hide);
    document.addEventListener('close', hide, true);
    document.addEventListener('visibilitychange', () => { if (document.hidden) hide(); });
    document.addEventListener('keydown', () => { touchMode = false; }, true);
    document.addEventListener('keydown', event => { if (event.key === 'Escape') hide(); });
  }
  document.addEventListener('DOMContentLoaded', init);
  return Object.freeze({registerCard, readRule, shortRule, show, hide, schedule, setDelay, getDelay: () => delay});
})();
