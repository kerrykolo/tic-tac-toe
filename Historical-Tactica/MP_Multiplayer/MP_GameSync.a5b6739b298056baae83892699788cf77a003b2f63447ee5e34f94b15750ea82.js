// ======================================================
// MP.GameSync
// ======================================================
// PURPOSE: Existing game functions grouped by responsibility.
// Shared classic-script state remains authoritative.
// ======================================================

  function isOnlineRedeploymentButton(id) {
    return typeof id === 'string' && /^spring-redeploy-(?:(?:unit|remove)-\d+|cell-\d+-\d+|clear|confirm|open|back|recover)$/.test(id);
  }

  function onlineCustomMap(session) {
    const seats = session.seats;
    const base = session.customMap ?? (seats.length === 2 ? hotseatMap : generateBattleMap('river-42', seats.length));
    const controllers = Object.fromEntries(seats.map((seat, i) => [String(i + 1),
      seat.difficulty ? cpuControllerForOption(seat.difficulty) : {type:'human'}]));
    return {...base, controllers, customPreset: !session.customMap && seats.length === 2 ? 'hotseat' : 'generated'};
  }

  function onlineDeploymentOwner() {
    if (armyPhase === 'preview' || armyPhase === 'reveal') return '1';
    if (armyPhase) return armyFaction && isCpuFaction(armyFaction) ? '1' : armyFaction;
    // The host is seat 1. Only placement authority changes, never unit ownership.
    const placing = deploymentFaction();
    return placing && isCpuFaction(placing) ? '1' : placing;
  }

  // Only expose controls for the current deployment step. Resolve them again on the host.
  function onlineDeploymentControls() {
    if (armyPhase === 'preview') return [reviewArmies];
    if (armyPhase) return [armyNext, ...armyBody.querySelectorAll('button[aria-label^="Add "],button[aria-label^="Remove "]')];
    const panel = controls.get(deploymentFaction());
    return panel ? [panel.ready, ...panel.tokenRow.querySelectorAll('.unit-source')] : [];
  }

  function onlineActionFrom(target) {
    if (onlineMatch?.session.mode === 'lobby' && deploying) {
      const index = onlineDeploymentControls().findIndex(node => node.contains(target));
      if (index >= 0) return 'deploy:' + index;
    }
    const site=target.closest('td');
    if(site&&table.contains(site)&&summerRedeploymentPending()){const id=redeploymentTileAction(site);return id?'button:'+id:null;}
    const button = target.closest('button');
    if (button && (onlineButtons.has(button.id) || isOnlineRedeploymentButton(button.id))) return 'button:' + button.id;
    if (button?.closest('#command-turn-actions')) {
      if (button.classList.contains('reset-turn')) return 'reset-turn';
      if (button.classList.contains('end-turn')) return 'end-summer';
    }
    const dialog = button?.closest('dialog');
    if (onlineConfirmDialogs.includes(dialog) && button.matches('form[method="dialog"] button[type="submit"]')) return 'dismiss:' + dialog.id;
    const cell = target.closest('td');
    if (!cell || !table.contains(cell)) return null;
    const marker = target.closest('.unit');
    // Attack-target markers use pointer-events:none. Keyboard activation and
    // transported cell orders still resolve the target by board coordinate.
    if (marker && !cell.classList.contains('attack-target')) return 'unit:' + marker.dataset.number;
    return 'cell:' + cell.parentElement.sectionRowIndex + ',' + cell.cellIndex;
  }

  function onlineActionTarget(action, faction) {
    const [kind, value] = action.split(':');
    let target;
    if (onlineMatch?.session.mode === 'lobby' && deploying) {
      if (faction !== onlineDeploymentOwner()) return null;
      if (kind === 'deploy' && /^\d+$/.test(value)) {
        const node = onlineDeploymentControls()[Number(value)];
        return node && !node.disabled && !node.closest('[hidden]') ? node : null;
      }
      if (armyPhase) return null;
      const placing = deploymentFaction();
      if (!placing) return null;
      if (kind === 'cell' && /^\d{1,2},\d{1,2}$/.test(value) && selected?.dataset.faction === placing) {
        const [r,c] = value.split(',').map(Number);
        return table.rows[r]?.cells[c] ?? null;
      }
      if (kind === 'unit' && /^\d+$/.test(value)) {
        const unit = table.querySelector('.unit[data-number="' + value + '"]');
        return unit?.dataset.faction === placing ? unit : null;
      }
      return null;
    }
    if (kind === 'button' && (onlineButtons.has(value) || isOnlineRedeploymentButton(value))) {
      target = document.getElementById(value);
      if (isOnlineRedeploymentButton(value) && ((!springRedeploymentOpen()&&!summerRedeploymentPending()) || !target || !seasonDialog.contains(target))) return null;
    }
    else if (action === 'reset-turn') target = controls.get(faction).reset;
    else if (action === 'end-summer') target = controls.get(faction).end;
    else if (kind === 'dismiss') target = onlineConfirmDialogs.find(dialog => dialog.id === value)?.querySelector('form button[type="submit"]');
    else if (kind === 'unit' && /^\d+$/.test(value)) {
      target = table.querySelector('.unit[data-number="' + value + '"]');
      if (target?.dataset.faction !== faction || !isSummerOpen() || pendingAdvance || (chargeUnit && target !== chargeUnit)) return null;
    } else if (kind === 'cell' && /^\d{1,2},\d{1,2}$/.test(value)) {
      const [row, column] = value.split(',').map(Number);
      target = table.rows[row]?.cells[column];
      if (!isSummerOpen() || !selected || selected.dataset.faction !== faction) return null;
      if (moving || targeting || pendingAdvance) {
        if (!target?.matches('.in-range, .attack-target')) return null;
      }
    }
    if (!target || target.matches(':disabled') || target.closest('[hidden]')) return null;
    const dialog = target.closest('dialog');
    if (dialog !== (onlineDecision() ?? null)) return null;
    if (value === 'auto-battle') return battle?.phase === 'attacker' && faction === activeFaction ? target : null;
    if (value === 'reveal-battle') return null;
    if (value === 'blessing-sacrifice') return faction === activeFaction && blessingSacrificeQuote() ? target : null;
    if (value === 'blessing-pray') return battle?.phase === 'blessing' && faction === activeFaction ? target : null;
    if (battleDialog.open && blessingPhase(battle)) return null;
    if (value === 'roll-defender') return battle?.phase === 'defender' && faction === battle.defender.dataset.faction ? target : null;
    if (battleDialog.open && (battle?.phase === 'defender' || battle?.phase === 'rolling')) return null;
    return faction === activeFaction ? target : null;
  }

  function syncOnlineView() {
    const game = onlineMatch;
    if (!game) return;
    const dialog = onlineDecision();
    const owner = onlineFactionForDecision();
    const ownsDecision = !game.disconnected && owner === game.faction;
    const decisionKey = (dialog?.id ?? '') + ':' + owner;
    if (game.decisionKey !== decisionKey) {
      game.decisionKey = decisionKey;
      game.minimized = dialog === battleDialog ? false : !ownsDecision;
      onlineInspection.textContent = '';
    }
    board.toggleAttribute('data-online-waiting', !ownsDecision);
    for (const button of board.querySelectorAll('#command-panel button:not([data-hud-collapse]), .unit-actions button')) {
      const action = onlineActionFrom(button);
      if (action && (game.disconnected || !onlineActionTarget(action, game.faction))) button.setAttribute('aria-disabled', 'true');
      else button.removeAttribute('aria-disabled');
    }
    for (const candidate of onlineDialogs) {
      const isCurrent = candidate === dialog;
      candidate.toggleAttribute('data-online-minimized', candidate.open && (!isCurrent || game.minimized));
      const isModal = candidate.matches(':modal');
      const shouldBeModal = !pauseMenuDialog.open && isCurrent && !game.minimized && (ownsDecision || candidate === battleDialog) && !(candidate===seasonDialog&&summerRedeploymentPending());
      if (candidate.open && isModal !== shouldBeModal) {
        closeForRestore(candidate);
        if (shouldBeModal) candidate.showModal();
        else candidate.show();
      }
      for (const button of candidate.querySelectorAll('button:not([data-online-view-board])')) {
        const action = onlineActionFrom(button);
        if (action && isCurrent && !onlineActionTarget(action, game.faction) && !button.disabled) button.setAttribute('aria-disabled', 'true');
        else button.removeAttribute('aria-disabled');
      }
      candidate.querySelector('[data-online-view-board]').hidden = !isCurrent;
    }
    onlineShow.hidden = game.disconnected || !dialog || !game.minimized;
    const placing = deploying && !armyPhase && game.session.mode === 'lobby' && deploymentFaction();
    const cpuPlacement = placing && isCpuFaction(placing);
    onlineMessage.textContent = game.notice || (game.pending ? 'Waiting for the host to confirm the action…'
      : !game.revision ? 'Waiting for the host to initialise the battlefield…'
      : cpuPlacement ? (ownsDecision ? `Deploy troops for Computer Faction ${placing}` : `Host is deploying Computer Faction ${placing}`)
      : `You control Faction ${game.faction} · ${ownsDecision ? 'Your decision' : 'Waiting for Faction ' + owner}`);
  }

  function publishOnlineState() {
    const game = onlineMatch;
    if (!game || game.disconnected || game.session.role !== 'host' || game.timer) return;
    game.timer = setTimeout(() => {
      game.timer = 0;
      if (onlineMatch !== game || game.disconnected) return;
      try {
        const snapshot = makeSnapshot();
        const fingerprint = JSON.stringify(snapshot.data);
        if (game.pending || fingerprint !== game.fingerprint) {
          game.session.sendState(snapshot, ++game.revision);
          game.fingerprint = fingerprint;
        }
        game.pending = false;
        syncOnlineView();
      } catch (error) {
        console.warn('Online Quick Play state:', error);
        game.session.fail('The match could not be synchronised. Return to Multiplayer to try again.', true);
      }
    }, 0);
  }

  // Only the authority advances automatic phases. Every intermediate phase is
  // published before the next timer fires, and clients never roll on restore.
  function scheduleOnlineAuto() {
    const game = onlineMatch, combat = battle;
    if (!game || game.session.role !== 'host' || game.disconnected || !autoBattleEnabled || !combat) return;
    clearTimeout(game.autoTimer);
    const phase = combat.phase;
    const button = phase === 'defender' ? rollDefender : phase === 'resolve' ? resolveBattle : null;
    if (!button) return;
    game.autoTimer = setTimeout(() => {
      if (onlineMatch !== game || game.disconnected || !autoBattleEnabled || battle !== combat || combat.phase !== phase) return;
      game.replaying = true;
      try { button.click(); } finally { game.replaying = false; }
      publishOnlineState();
    }, 700);
  }

  function tryOnlineTacticalCamera(activate) {
    try { if (activate()) fitTacticalCameraWidth(); }
    catch (error) { console.warn('Online tactical camera:', error); }
  }

  function runOnlineAction(action, faction, revision, remote = false) {
    const game = onlineMatch;
    if (briefingActive) return;
    const target = !game.pending && revision === game.revision && onlineActionTarget(action, faction);
    if (!target) {
      if (remote) game.session.sendQuick('QUICK_REJECT', { revision }, faction);
      return;
    }
    const localCamera = !remote && faction === game.faction && !isCpuTurn();
    const before = tacticalActionState();
    game.pending = true;
    game.replaying = true;
    try { target.click(); }
    finally { game.replaying = false; }
    publishOnlineState();
    if (localCamera) tryOnlineTacticalCamera(() => tacticalActionActivated(target.id, before));
  }

  function sendOnlineAction(action) {
    const game = onlineMatch;
    if (game.disconnected || !game.revision || game.pending || !onlineActionTarget(action, game.faction)) return;
    game.notice = '';
    if (game.session.role === 'host') runOnlineAction(action, game.faction, game.revision);
    else {
      game.pending = true;
      const id = action.startsWith('button:') ? action.slice(7) : '';
      game.tacticalCameraRequest = ['march-action','forced-march-action','charge-action','attack-action'].includes(id) && !isCpuTurn()
        ? {id, revision:game.revision, before:tacticalActionState(), faction:activeFaction, turn, season} : null;
      if(action==='button:spring-redeploy-back') game.logisticsBackRevision=game.revision;
      let sent = false;
      try { sent = game.session.sendQuick('QUICK_ACTION', { action, revision: game.revision }) === true; }
      catch (error) { console.warn('Online action transmission:', error); }
      if (!sent) {
        game.tacticalCameraRequest = null;
        game.pending = false;
        // Delivery may be uncertain after a transport error. End the session
        // through its existing failure path rather than replaying the action.
        game.session.fail('The action could not be transmitted. The online match cannot safely continue.', true);
        return;
      }
      syncOnlineView();
    }
  }

  function receiveOnlineQuick(type, payload, session) {
    if (type === 'start') {
      if (matchMap) suspendedLocalMatch = makeSnapshot();
      onlineMatch = { session, faction: payload.faction, revision: 0, pending: false, localAutoBattle: autoBattleEnabled };
      back.textContent = 'Multiplayer';
      if (session.role === 'guest') {
        document.querySelector('#online-status').textContent = 'Waiting for the host to initialise the battlefield…';
      } else {
        onlineRoom.hidden = true;
        main.classList.remove('show-multiplayer');
      }
      onlineStatus.hidden = false;
      onlineInspection.textContent = '';
      board.toggleAttribute('data-online-match', true);
      battleDialog.toggleAttribute('data-online', true);
      autoBattleEnabled = true;
      renderAutoBattleSetting();
      if (session.role === 'host') {
        if (session.mode === 'lobby') loadBattleMap(onlineCustomMap(session), 'Online Custom Battle');
        else loadBattleMap(quickPlayMap, 'Online Quick Play');
        showBattlefield(false);
        resetBattlefield();
        publishOnlineState();
      } else syncOnlineView();
      return;
    }
    const game = onlineMatch;
    if (!game || game.session !== session) return;
    if (type === 'ready') {
      game.peerReady = true;
      if (briefingActive && game.localReady) finishBriefing();
    } else if (type === 'action') {
      runOnlineAction(payload.action, payload.faction, payload.revision, true);
    } else if (type === 'state') {
      // Only a newer authoritative guest snapshot may replace match state.
      if(game.session.role !== 'guest' || !Number.isSafeInteger(payload.revision) || payload.revision <= game.revision) return;
      const snapshot = payload.snapshot;
      const custom = session.mode === 'lobby';
      game.expectedMap ??= JSON.stringify(custom ? onlineCustomMap(session) : quickPlayMap);
      if (snapshot.build !== buildNumber || snapshot.data?.preset !== (custom ? 'custom' : 'quick') ||
          JSON.stringify(snapshot.data.map) !== game.expectedMap) throw Error('Incompatible online battlefield.');
      const scroller = document.fullscreenElement || document.scrollingElement;
      const localView = board.hidden ? null : {
        x: camera.x, y: camera.y, left: scroller.scrollLeft, top: scroller.scrollTop,
      };
      onlineRoom.hidden = true;
      main.classList.remove('show-multiplayer');
      const firstQuickState = !custom && !game.revision;
      // Reconstruct presentation from the previous authoritative board only.
      // Do not animate deployment, resets, or ambiguous multi-unit snapshots.
      let guestWalk = null;
      try {
        if (game.revision && localView && !deploying && season==='summer') {
          const incoming = snapshot.data.markerRecords.filter(m=>m.kind==='unit' && m.cell);
          const old = new Map([...table.querySelectorAll('td > .unit')].map(u=>[u.dataset.faction+':'+u.dataset.number,u]));
          const changed = incoming.map(m=>{
            const attrs=Object.fromEntries(m.attrs), key=attrs['data-faction']+':'+attrs['data-number'];
            const unit=old.get(key), cell=table.rows[m.cell[0]]?.cells[m.cell[1]];
            return {key,unit,cell};
          }).filter(m=>m.unit && m.cell && m.unit.closest('td')!==m.cell);
          const entries=snapshot.data.log.flatMap(g=>g.entries);
          const oldEntries=[...turnLog.querySelectorAll('li')].map(li=>li.textContent);
          const appended=entries.length>oldEntries.length && oldEntries.every((entry,i)=>entries[i]===entry);
          if(changed.length===1 && appended && entries.slice(oldEntries.length).some(e=>e.includes(' moved to '))) {
            const {key,unit,cell}=changed[0], origin=unit.closest('td');
            const resource=moving || (summerMode==='forcedMarch'?'forcedMarch':'AP');
            const path=orthogonalNeighbors(origin).includes(cell)?[origin,cell]:walkingPath(unit,cell,resource,Infinity);
            if(path)guestWalk={key,coords:path.map(t=>[t.parentElement.sectionRowIndex,t.cellIndex])};
          }
        }
      } catch (_) { /* Snapshot authority is independent of animation. */ }
      const request = game.tacticalCameraRequest;
      const localTacticalRequest = game.pending && request && request.revision === game.revision &&
        payload.revision === request.revision + 1;
      game.tacticalCameraRequest = null;
      const returnToLogistics = game.logisticsBackRevision === game.revision;
      delete game.logisticsBackRevision;
      restoreMatch(snapshot);
      if (firstQuickState) prepareBriefing();
      game.revision = payload.revision;
      game.pending = false;
      game.notice = '';
      syncOnlineView();
      if(returnToLogistics && season==='spring' && onlineFactionForDecision()===game.faction && !turnStats.redeploymentView) document.getElementById('spring-logistics-open')?.click();
      if (localView) {
        camera.x = localView.x;
        camera.y = localView.y;
        paintCamera();
        scroller.scrollTo({ left: localView.left, top: localView.top, behavior: 'instant' });
      }
      if (localView && localTacticalRequest) tryOnlineTacticalCamera(() =>
          activeFaction === request.faction && activeFaction === game.faction &&
          turn === request.turn && season === request.season && !isCpuTurn() &&
          tacticalActionActivated(request.id, request.before));
      if(guestWalk){
        const marker=[...table.querySelectorAll('td > .unit')].find(u=>u.dataset.faction+':'+u.dataset.number===guestWalk.key);
        const path=guestWalk.coords.map(([r,c])=>table.rows[r]?.cells[c]);
        if(marker && path.every(Boolean))vrAnimateWalk(marker,path);
      }
    } else if (type === 'reject' && payload.revision === game.revision) {
      game.tacticalCameraRequest = null;
      game.pending = false;
      delete game.logisticsBackRevision;
      game.notice = 'That action is no longer available. Check the current phase and try again.';
      syncOnlineView();
    }
  }

  function pauseOnlineBattle(message) {
    if (onlineMatch && briefingActive) finishBriefing(false);
    clearTimeout(onlineMatch.timer);
    clearTimeout(onlineMatch.autoTimer);
    clearCombatRollTimer();
    onlineMatch.tacticalCameraRequest = null;
    onlineMatch.disconnected = true;
    onlineMatch.minimized = true;
    onlineMatch.decisionKey = (onlineDecision()?.id ?? '') + ':' + onlineFactionForDecision();
    onlineMatch.notice = message + ' Return to Multiplayer to start another match.';
    syncOnlineView();
  }

  function leaveOnlineBattle() {
    if (onlineMatch && briefingActive) finishBriefing(false);
    if (!onlineMatch) return;
    clearTimeout(onlineMatch.timer);
    clearCombatRollTimer();
    clearTimeout(onlineMatch.autoTimer);
    autoBattleEnabled = onlineMatch.localAutoBattle;
    renderAutoBattleSetting();
    onlineMatch = null;
    back.textContent = 'Main menu';
    board.removeAttribute('data-online-match');
    board.removeAttribute('data-online-waiting');
    board.querySelectorAll('#command-panel button[aria-disabled], .unit-actions button[aria-disabled]')
      .forEach(button => button.removeAttribute('aria-disabled'));
    battleDialog.removeAttribute('data-online');
    for (const dialog of onlineDialogs) {
      dialog.removeAttribute('data-online-minimized');
      dialog.querySelector('[data-online-view-board]').hidden = true;
      dialog.querySelectorAll('[aria-disabled]').forEach(button => button.removeAttribute('aria-disabled'));
    }
    onlineStatus.hidden = true;
    safeMenu();
  }
