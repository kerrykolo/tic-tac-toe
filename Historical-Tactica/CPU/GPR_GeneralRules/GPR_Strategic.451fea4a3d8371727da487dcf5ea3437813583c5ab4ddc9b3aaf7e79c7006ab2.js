
// STRATEGIC CONTROLLER: Check objectives before selecting an action.

function cpuStrategicAction() {
  const plan = cpuStrategicSelectAction();
  if (!winner && !lastStandDefeated(activeFaction) && isSummerOpen()) {
    const s = cpuStrategicMemory();
    const destination = plan?.path?.[0]?.cell;
    const attackTarget = plan?.target?.closest('td');
    const objective = plan?.goal ?? plan?.target?.closest('td');
    appendTurnEvent('CPU · Formation target '+(s.formationTargetKind ?? 'none')+' '+
      JSON.stringify(s.formationTarget ?? null)+' · Active objective '+(plan?.kind ?? plan?.action ?? (plan ? 'movement' : 'none'))+
      ' · Unit '+(plan?.unit?.dataset.number ?? 'none')+' · Destination '+
      JSON.stringify(destination ? cpuStrategicCoord(destination) : null)+
      ' · Attack target '+JSON.stringify(attackTarget ? cpuStrategicCoord(attackTarget) : null)+
      ' · Objective destination '+JSON.stringify(objective ? cpuStrategicCoord(objective) : null));
  }
  return plan;
}

function cpuStrategicSelectAction() {
  if (winner || lastStandDefeated(activeFaction) || !isSummerOpen()) return null;
  const s = cpuStrategicMemory();

  // Confirm the previous action before issuing another one.
  CheckStrategicProgress(s);

  if (summerMode !== 'uncommitted' && summerMode !== 'combat') return null;

  // T0: Register the battlefield if memory is not ready.
  if (s.phase !== 1 || !cpuStrategicCell(s.OurStartingPoint) ||
      ![s.EnemyBases,s.towns,s.outposts,s.units].every(Array.isArray)) cpuStrategicT0(s);
  if (!cpuStrategicCell(s.OurStartingPoint)) return null;

  // Refresh identities after redeployment. Track movement and Supply only.
  // A missed attack still resolves the operation.
  s.units = [...table.querySelectorAll('td > .unit')]
    .filter(u=>u.dataset.faction===activeFaction).map(u=>u.dataset.number);
  const structureOpen = !StrategicObjectiveBlocked(s,'structure');
  let siegeHeld = false;
  // Preserve an existing siege before considering a new territorial objective.
  if (!StrategicObjectiveBlocked(s,'concentrated-siege') && s.siege) {
    const siege = cpuStrategicConcentrate(s,true);
    siegeHeld = !!siege?.hold;
    if (siegeHeld && controls.get(activeFaction).supply===0) return null;
    if (siege && !siegeHeld) {
      if (siege.target) return siege;
      const priority=structureOpen && cpuStrategicStructures(s,false,false,true);
      if (priority?.target) return priority.kind==='supply' ? TrackStrategicAction(s,priority,'T1') : priority;
      const storm=structureOpen && cpuStrategicStructures(s,true,true,false,true);
      return storm || TrackStrategicAction(s,siege,'concentrated-siege');
    }
  } else if (StrategicObjectiveBlocked(s,'concentrated-siege')) delete s.siege;
  if (structureOpen) {
    const priority = cpuStrategicStructures(s,false,false,true);
    if (priority?.kind==='supply') return TrackStrategicAction(s,priority,'T1');
    if (priority) return priority.target ? priority : TrackStrategicAction(s,priority,'structure');
  }
  if (!siegeHeld && !StrategicObjectiveBlocked(s,'concentrated-siege')) {
    const siege = cpuStrategicConcentrate(s);
    if (siege?.hold && controls.get(activeFaction).supply===0) return null;
    if (siege && !siege.hold) {
      if (siege.target) return siege;
      const storm=structureOpen && cpuStrategicStructures(s,true,true,false,true);
      return storm || TrackStrategicAction(s,siege,'concentrated-siege');
    }
  }
  if (structureOpen) {
    // No concentrated action or resource hold: prefer an immediately viable
    // garrison assault before spending AP on ordinary siege positioning.
    const fallback = cpuStrategicStructures(s,true,true,false,true) ?? cpuStrategicStructures(s,true,true) ?? cpuStrategicStructures(s,true);
    if (fallback) return fallback.target ? fallback : TrackStrategicAction(s,fallback,'structure');
    const plan = cpuStrategicStructures(s);
    if (plan?.kind==='supply') return TrackStrategicAction(s,plan,'T1');
    if (plan) return plan.target ? plan : TrackStrategicAction(s,plan,'structure');
  }

  CheckStrategicObjectives(s);
  // T1: Try to collect Supply if the objective is incomplete.
  if (!s.T1 && !StrategicObjectiveBlocked(s,'T1')) {
    const T1 = cpuStrategicT1(s);
    if (T1) return TrackStrategicAction(s,T1,'T1');
  }

  // T2: End Summer to replenish if the existing recovery rule applies.
  if (!s.T2 && cpuStrategicT2()) return null;

  // T3 and T4: Hold if the flank objective is complete.
  if (s.T4) return null;

  const objective = s.T3 || s.formationFlankStage ? 'T4' : 'T3';
  if (StrategicObjectiveBlocked(s,objective)) return null;
  const Move = cpuStrategicT3(s);

  CheckStrategicObjectives(s);

  return TrackStrategicAction(s,Move,objective);
}


// LOOP BREAKER: maximum five failed executions per objective per Summer.
// Store only IDs and coordinates, never DOM references, in strategic memory.
function StrategicRetryState(s) {
  if (s.retryState?.turn !== turn) {
    // Retain unfinished destinations across stationary Summers. A final tile
    // may have executed just before Winter without another decision tick.
    const prior = s.retryState;
    const latest = new Map();
    for (const step of [...(prior?.previous ?? []), ...(prior?.departures ?? [])].filter(Boolean)) {
      if (step.goal && step.to) latest.set(step.id,step);
      else latest.delete(step.id);
    }
    const pending = prior?.pending;
    if (pending?.to) {
      const unit = cpuFindUnit(pending.id);
      if (unit?.dataset.faction===activeFaction && unit.closest('td')===cpuStrategicCell(pending.to)) {
        if (pending.goal) latest.set(pending.id,pending);
        else latest.delete(pending.id);
      }
    }
    const previous = [...latest.values()].filter(step=>{
      const unit = cpuFindUnit(step.id);
      const goal = cpuStrategicCell(step.goal);
      return unit?.dataset.faction===activeFaction && goal &&
        unit.closest('td')===cpuStrategicCell(step.to) && unit.closest('td')!==goal;
    });
    s.retryState = {turn, failures:{}, pending:null, previous};
  }
  return s.retryState;
}

function StrategicObjectiveBlocked(s,objective) {
  return (StrategicRetryState(s).failures[objective] ?? 0) >= 5;
}

// Successful positioning steps can oscillate without triggering the failed
// execution watchdog. Keep only departed cells for this faction's Summer.
// Combat and Charge paths remain free to revisit them.
function cpuStrategicRevisit(s,unit,cell) {
  return StrategicRetryState(s).departures?.some(step=>
    step.id===unit.dataset.number && cpuStrategicCell(step.from)===cell) ?? false;
}

// Check the proposed landing tile, excluding the mover's current position.
// A step out of danger is always allowed. Never assume a future supporter.
function cpuStrategicSupported(unit,cell,kind) {
  if (lastStandActive() || kind==='strategic-defend' ||
      ((kind==='strategic-supply' || kind==='strategic-supply-move') &&
       controls.get(activeFaction).supply===0)) return true;
  for (const neighbor of orthogonalNeighbors(cell)) {
    const ally=battlefieldUnitAt(neighbor);
    if (ally && ally!==unit && ally.dataset.faction===activeFaction && isCombatant(ally)) return true;
  }
  return ![...table.querySelectorAll('td > .unit')].some(enemy=>
    enemy.dataset.faction!==activeFaction && isCombatant(enemy) &&
    !lastStandDefeated(enemy.dataset.faction) && cpuTileDistance(enemy.closest('td'),cell)<=2);
}

function TrackStrategicAction(s,plan,objective) {
  if (!plan) return null;
  const cell = plan.unit?.closest('td');
  const destination = plan.path?.[0]?.cell;
  if (!cell || (!destination && !plan.target)) return plan;
  if (destination && plan.action!=='charge' && !cpuStrategicSupported(plan.unit,destination,plan.kind)) return null;
  if (destination && cpuStrategicRevisit(s,plan.unit,destination)) return null;
  const state = StrategicRetryState(s);
  state.pending = {
    objective,
    goal:plan.goal ? cpuStrategicCoord(plan.goal) : null,
    id:plan.unit.dataset.number,
    from:cpuStrategicCoord(cell),
    to:destination ? cpuStrategicCoord(destination) : null,
    supplySite:!destination && plan.kind === 'supply'
      ? cpuStrategicCoord(plan.site) : null
  };
  return plan;
}

function CheckStrategicProgress(s) {
  const state = StrategicRetryState(s);
  const p = state.pending;
  if (!p) return;
  state.pending = null;
  const unit = cpuFindUnit(p.id);
  const actual = unit?.closest('td');
  const site = cpuStrategicCell(p.supplySite);
  const success = p.to
    ? Boolean(actual && actual === cpuStrategicCell(p.to))
    : Boolean(site && turnStats.attackedBases.has(site));
  if (success) {
    if (p.to) (state.departures ??= []).push({id:p.id,from:p.from,to:p.to,goal:p.goal});
    state.failures[p.objective] = 0;
    return;
  }

  const failures = state.failures[p.objective] =
    (state.failures[p.objective] ?? 0) + 1;
  // Do not repeatedly select a unit that failed to execute.
  if (unit && actual && actual === cpuStrategicCell(p.from)) {
    (turnStats.cpuFrontlineBlocked ??= new Set()).add(unit);
  }
  appendTurnEvent('CPU · '+p.objective+' execution failed '+failures+
    '/5 · Unit '+p.id+(failures >= 5 ? ' · Skip objective this Summer' : ' · Replan'));
}


// T0: Memorise battlefield structures and friendly unit identities.

function cpuStrategicT0(s) {
  const cells = [...table.querySelectorAll('td')];

  const home = cells.find(c => mainBaseAt(c)?.dataset.faction === activeFaction);

  s.OurStartingPoint = home ? cpuStrategicCoord(home) : null;

  s.EnemyBases = cells
    .filter(c => mainBaseAt(c) && mainBaseAt(c).dataset.faction !== activeFaction)
    .map(c => ({
      faction: mainBaseAt(c).dataset.faction,
      position: cpuStrategicCoord(c)
    }));

  s.towns = cells
    .filter(c => c.matches(townSiteSelector) && !c.querySelector('.outpost-marker'))
    .map(cpuStrategicCoord);

  s.outposts = cells
    .filter(c => c.querySelector('.outpost-marker'))
    .map(cpuStrategicCoord);

  s.units = [...table.querySelectorAll('td > .unit')]
    .filter(u => u.dataset.faction === activeFaction && u.dataset.number != null)
    .map(u => u.dataset.number);

  s.phase = 1;
  s.supplyMemoryVersion = 1;

  appendTurnEvent(
    'CPU · T0 OurStartingPoint ' + JSON.stringify(s.OurStartingPoint)
    + ' · Enemy Bases ' + JSON.stringify(s.EnemyBases)
    + ' · Towns ' + JSON.stringify(s.towns)
    + ' · Outposts ' + JSON.stringify(s.outposts)
    + ' · Friendly IDs ' + JSON.stringify(s.units)
  );
}


// T1: Attack reachable Town Supply first, otherwise approach with G1.

function cpuStrategicT1(s) {
  if (!canUseOperation('combat') || remainingAP < combatActions.attack.ap) return null;

  const SupplyTowns = FindTownsWithSupply(s);

  for (const Town of SupplyTowns) {
    const Unit = FindUnitAtAttackPosition(s, Town);

    if (Unit) return {
      unit: Unit,
      target: Town,
      path: [],
      action: 'attack',
      territorial: true,
      site: Town,
      kind: 'supply'
    };
  }

  if (summerMode !== 'uncommitted') return null;

  for (const Town of SupplyTowns) {
    const G1 = FindClosestAvailableUnit(s, Town);

    if (!G1) continue;

    const Move = FindSupplyStep(G1, Town);

    if (Move) return Move;
  }

  return null;
}


// T2: Replenish via the existing Winter recovery.

function cpuStrategicT2() {
  const Supply = controls.get(activeFaction).supply;

  return Supply === 0 && (remainingAP === 4 || remainingAP === 6);
}


// T3: Advance the persistent anchor, then gather two and three followers.

function cpuStrategicT3(s) {

  if (summerMode !== 'uncommitted') return null;

  const units = FindFormationUnits(s);
  const target = FindStrategicTarget(s,units);
  if (!target) return null;
  const {U1, cell:Target, enemy:EG, kind} = target;

  const distance = (u,c) => cpuTileDistance(u.closest('td'),c);
  const compare = (a,b) => Number(a.dataset.number)-Number(b.dataset.number);
  const available = u =>
    !turnStats.cpuTerritorialHeld?.has(u) &&
    !turnStats.cpuFrontlineBlocked?.has(u);

  // Use normal AP movement.
  const resource = 'AP';

  const step = (u,centre,r,adjacent) => {

    if (!available(u) || movementBudget(r,u) <= 0) return null;

    const origin = u.closest('td');
    const operation = r === 'forcedMarch' ? 'forcedMarch' : 'uncommitted';
    const parents = new Map();

    const guide = movementDistances(
      u,r,parents,operation,true,
      c => cpuCavalryMayMove(u,c) && cpuCavalryMayOccupy(u,c),
      null,Infinity,{}
    );

   
const goals = [...guide.keys()].filter(c =>
  c !== origin &&
  emptyCell(c,activeFaction) &&
  (u === U1 || c !== Target) &&
  (!c.matches(townSiteSelector) || (kind === 'outpost' && u === U1 && c === Target)) &&
  (adjacent
    ? cpuTileDistance(c,centre) === 1
    : cpuTileDistance(c,centre) < cpuTileDistance(origin,centre))
);


    goals.sort((a,b) =>
      (adjacent ? 0 : cpuTileDistance(a,centre)-cpuTileDistance(b,centre))
      || guide.get(a)-guide.get(b)
    );

    const routes = cpuRoutes(u,operation,r).results;

    for (const goal of goals) {

      const path = cpuPath(parents,origin,goal);

      const first = routes.find(route =>
        route.path.length === 1 &&
        route.path[0].through.length === 0 &&
        cpuTileDistance(origin,route.cell) === 1 &&
        path.includes(route.cell)
      )?.path[0];

      if (first && cpuStrategicSupported(u,first.cell) && (u === U1 || first.cell !== Target) && (!first.cell.matches(townSiteSelector) || (kind === 'outpost' && u === U1 && first.cell === Target))) return {
        unit: u,
        path: [{...first,through:[...first.through]}],
        resource: r,
        kind: 'strategic-formation'
      };
    }

    return null;
  };

  // Occupation takes priority over forming around an enemy garrison.
  if (kind === 'outpost') {
    const plan = step(U1,Target,'AP',false);
    return plan ? {...plan,kind:'strategic-anchor'} : null;
  }

  // Advance until adjacent to the actual hostile garrison.
  if (!s.T3Anchor && s.formationAdvanceTurn !== turn) {
    const plan = step(U1,Target,'AP',false);
    if (plan) return {...plan,kind:'strategic-anchor'};
    s.formationAdvanceTurn = turn;
  }

  // Begin T4 only after T3 is complete; retain the phase while
  // the actual anchor is still adjacent and the target remains valid.
  const flankKey = FindFlankSlots(s,U1,EG)?.key;
  if (s.T3 && flankKey) s.formationFlankStage = flankKey;
  if (s.T3Anchor && flankKey && s.formationFlankStage === flankKey) {
    const push = cpuStrategicT4(s,U1,EG,units,resource);
    if (push) return push;
    if (s.T4) return null;
    const flanks = FindFlankSlots(s,U1,EG);
    if (flanks) {
      for (const slot of flanks.slots) {
        const from = cpuStrategicCell(slot.start);
        const to = cpuStrategicCell(slot.end);
        if (!from || !to || units.some(u => u.closest('td') === to)) continue;
        if (!emptyCell(from,activeFaction)) continue;
        const pool = units.filter(u => u !== U1 &&
          !flanks.slots.some(x => u.closest('td') === cpuStrategicCell(x.start) ||
                                  u.closest('td') === cpuStrategicCell(x.end)))
          .sort((a,b) => distance(a,from)-distance(b,from) || compare(a,b));
        for (const u of pool) {
          const plan = step(u,from,resource,false);
          if (plan) return plan;
        }
      }
    }
    return null;
  }

  // Gather followers.
  const reserved = new Set([U1]);

  const gather = (anchor,limit,preferred=null) => {

    const pool = units
      .filter(u => !reserved.has(u))
      .sort((a,b) =>
        Number(b === preferred)-Number(a === preferred) ||
        distance(a,anchor.closest('td'))-
        distance(b,anchor.closest('td')) ||
        compare(a,b)
      );

    const members = [];

    for (const u of pool) {

      if (members.length >= limit) break;

      // G = 0 and D = 1.
      if (distance(u,anchor.closest('td')) === 1) {
        reserved.add(u);
        members.push(u);
        continue;
      }

      const plan = step(u,anchor.closest('td'),resource,true);

      if (plan) return {members,plan};
    }

    return {members,plan:null};
  };

  const first = gather(
    U1,2,
    units.find(u => u.dataset.number === s.formationSecond)
  );

  if (first.plan) return first.plan;

  if (first.members.length < 2) return null;

  const U2 = first.members[0];

  s.formationSecond = U2.dataset.number;

  return gather(U2,3).plan;
}


// T4: Push the two opposite flanks one tile forward while U1 holds.

function cpuStrategicT4(s,U1,EG,units,resource) {

  const Flanks = FindFlankSlots(s,U1,EG);

  if (!Flanks) return undefined;

  const {key,slots} = Flanks;

  const at = p => units.find(u =>
    u.closest('td') === cpuStrategicCell(p)
  );

  let push = s.formationPush;

  if (push?.key === key && push.ids.some((id,i) => {

    const u = units.find(unit => unit.dataset.number === id);

    return !u ||
      (u.closest('td') !== cpuStrategicCell(slots[i].start) &&
       u.closest('td') !== cpuStrategicCell(slots[i].end));

  })) {
    delete s.formationPush;
    push = null;
  }

  if (push?.key !== key) {

    const wings = slots.map(slot => at(slot.end) ?? at(slot.start));

    if (!wings.every(Boolean) || wings[0] === wings[1])
      return undefined;

    push = s.formationPush = {
      key,
      ids: wings.map(u => u.dataset.number),
      done: []
    };
  }

  for (let i=0;i<slots.length;i++) {

    const u = units.find(u => u.dataset.number === push.ids[i]);

    const from = cpuStrategicCell(slots[i].start);
    const to = cpuStrategicCell(slots[i].end);

    if (!u) continue;

    // Confirm whether this flank has reached its destination.
    if (u.closest('td') === to) {
      if (!push.done.includes(i)) push.done.push(i);
      continue;
    }

    push.done = push.done.filter(n => n !== i);

    if (!from || !to ||
        u.closest('td') !== from ||
        to === EG.cell ||
        turnStats.cpuTerritorialHeld?.has(u) ||
        turnStats.cpuFrontlineBlocked?.has(u) ||
        to.matches(townSiteSelector) || mainBaseAt(to) ||
        !emptyCell(to,activeFaction) ||
        movementBudget(resource,u) <= 0) continue;

    const operation = resource === 'forcedMarch' ? 'forcedMarch' : 'uncommitted';

    const route = cpuRoutes(u,operation,resource).results.find(r =>
      r.cell === to &&
      r.path.length === 1 &&
      r.path[0].through.length === 0
    );

    if (route) return {
      unit: u,
      path: [{...route.path[0],through:[]}],
      resource,
      kind: 'strategic-flank-push'
    };
  }

  return null;
}


// TRUE / FALSE OBJECTIVE CHECKS

function CheckStrategicObjectives(s) {

  // T0: Has battlefield memory been created?
  s.T0 = s.phase === 1 &&
    s.supplyMemoryVersion === 1 &&
    Boolean(cpuStrategicCell(s.OurStartingPoint)) &&
    [s.EnemyBases,s.towns,s.outposts,s.units].every(Array.isArray);

  // T1: Are all remembered Towns without Supply?
  s.T1 = s.T0 && FindTownsWithSupply(s).length === 0;

  // T2: Does the faction have at least 1 Supply?
  s.T2 = controls.get(activeFaction).supply >= 1;

  // T3 and T4: False until confirmed.
  s.T3Anchor = false;
  s.T3Followers = false;
  s.T3 = false;
  s.T4 = false;

  if (s.T0) {

    const units = FindFormationUnits(s);
    const target = FindStrategicTarget(s,units);
    const U1 = target?.U1;
    const EG = target?.enemy;

    if (U1 && EG?.cell && target.kind === 'garrison') {
      // T3A: Actual adjacency to a hostile garrison.
      s.T3Anchor = cpuTileDistance(U1.closest('td'),EG.cell) === 1;

      // T3B: Are two followers adjacent to U1?
      const First = units.filter(u =>
        u !== U1 &&
        cpuTileDistance(u.closest('td'),U1.closest('td')) === 1
      );

      First.sort((a,b) =>
        Number(b.dataset.number === s.formationSecond) -
        Number(a.dataset.number === s.formationSecond) ||
        Number(a.dataset.number) - Number(b.dataset.number)
      );

      const U2 = First[0];

      const Reserved = [U1,...First.slice(0,2)];

      // T3C: Are three additional followers adjacent to U2?
      if (First.length >= 2) {

        const Second = units.filter(u =>
          !Reserved.includes(u) &&
          cpuTileDistance(u.closest('td'),U2.closest('td')) === 1
        );

        s.T3Followers = Second.length >= 3;
      }

      // T3: Are the anchor and followers in position?
      s.T3 = s.T3Anchor && s.T3Followers;

      // T4: Are both flank destinations occupied?
      const Flanks = FindFlankSlots(s,U1,EG);

      s.T4 = Boolean(s.T3Anchor && Flanks && Flanks.slots.every(slot => {

        const cell = cpuStrategicCell(slot.end);

        return cell && units.some(u => u.closest('td') === cell);
      }));
      // Final flank geometry supersedes the original gathering geometry.
      if (s.T4) s.T3 = true;
    }
  }

  // Record changes to objective status.
  const Status =
    'T0 ' + s.T0 +
    ' · T1 ' + s.T1 +
    ' · T2 ' + s.T2 +
    ' · Target ' + (s.formationTargetKind ?? 'none') +
    ' ' + JSON.stringify(s.formationTarget ?? null) +
    ' · T3 ' + s.T3 +
    ' (Anchor ' + s.T3Anchor +
    ', Followers ' + s.T3Followers + ')' +
    ' · T4 ' + s.T4;

  if (s.ObjectiveLog !== Status) {

    s.ObjectiveLog = Status;

    appendTurnEvent('CPU · ' + Status);
  }
}


// Find all eligible friendly units outside Towns and Outposts.

function FindFormationUnits(s) {
  return FindFriendlyUnits(s).filter(u => garrisonStatus(u) === null &&
    !s.towns.some(p => cpuStrategicCell(p) === u.closest('td')) &&
    !s.outposts.some(p => cpuStrategicCell(p) === u.closest('td')));
}

// Live targets: vacant outposts first, then positions beside hostile garrisons.
// Persist the selected anchor/target only while it remains valid.
// Cache only within one selection. Count the prospective mover exactly once.
function cpuStrategicLocalRatio() {
  const sites = new Map();
  let combatants;
  return (site,unit) => {
    if (!sites.has(site)) {
      combatants ??= [...table.querySelectorAll('td > .unit')].filter(u =>
        isCombatant(u) && !lastStandDefeated(u.dataset.faction));
      const friends = new Set();
      let enemies = 0;
      for (const u of combatants) {
        if (cpuTileDistance(u.closest('td'),site) > 3) continue;
        if (u.dataset.faction === activeFaction) friends.add(u);
        else enemies++;
      }
      sites.set(site,{friends,enemies});
    }
    const {friends,enemies} = sites.get(site);
    return enemies / (friends.size + Number(!friends.has(unit)));
  };
}

function FindStrategicTarget(s,units) {
  const outposts = s.outposts.map(cpuStrategicCell)
    .filter(c => c?.querySelector('.outpost-marker') && !c.querySelector('.unit'));
  const enemies = [...table.querySelectorAll('td > .unit')]
    .filter(u => isCombatant(u) && u.dataset.faction !== activeFaction &&
      !lastStandDefeated(u.dataset.faction) && garrisonStatus(u) !== null)
    .map(u => ({id:u.dataset.number,faction:u.dataset.faction,cell:u.closest('td')}));
  const pairs = [];
  for (const U1 of units) {
    if (turnStats.cpuFrontlineBlocked?.has(U1) || turnStats.cpuTerritorialHeld?.has(U1)) continue;
    if (outposts.length) {
      for (const cell of outposts) pairs.push({U1,cell,kind:'outpost',enemy:null});
    } else {
      for (const enemy of enemies) {
        for (const cell of orthogonalNeighbors(enemy.cell)) {
          if (!cell || cell.matches(townSiteSelector) || mainBaseAt(cell)) continue;
          if (cell === U1.closest('td') || emptyCell(cell,activeFaction))
            pairs.push({U1,cell,kind:'garrison',enemy});
        }
      }
    }
  }
  const old = pairs.find(p => p.U1.dataset.number === s.formationAnchor &&
    p.cell === cpuStrategicCell(s.formationTarget) &&
    p.kind === s.formationTargetKind &&
    (p.enemy?.id ?? null) === (s.formationGarrison ?? null) &&
    (p.enemy?.faction ?? null) === (s.formationEnemy ?? null));
  if (old) return old;
  const ratio = cpuStrategicLocalRatio();
  pairs.sort((a,b) => ratio(a.enemy?.cell ?? a.cell,a.U1) - ratio(b.enemy?.cell ?? b.cell,b.U1) ||
    cpuTileDistance(a.U1.closest('td'),a.cell) -
    cpuTileDistance(b.U1.closest('td'),b.cell) ||
    Number(a.U1.dataset.number)-Number(b.U1.dataset.number));
  const next = pairs[0];
  delete s.formationSecond;
  delete s.formationPush;
  delete s.formationFlankStage;
  delete s.formationAdvanceTurn;
  if (!next) {
    delete s.formationAnchor;
    delete s.formationTarget;
    delete s.formationTargetKind;
    delete s.formationGarrison;
    delete s.formationEnemy;
    return null;
  }
  s.formationAnchor = next.U1.dataset.number;
  s.formationTarget = cpuStrategicCoord(next.cell);
  s.formationTargetKind = next.kind;
  s.formationGarrison = next.enemy?.id ?? null;
  s.formationEnemy = next.enemy?.faction ?? null;
  return next;
}

// Flank geometry is relative to the hostile garrison and actual anchor.
function FindFlankSlots(s,U1,EG) {
  const [ex,ey] = cpuStrategicCoord(EG.cell);
  const [ax,ay] = cpuStrategicCoord(U1.closest('td'));
  const fx = ex-ax, fy = ey-ay;
  if (Math.abs(fx)+Math.abs(fy) !== 1) return null;
  const key = [U1.dataset.number,EG.faction,EG.id,ax,ay,fx,fy].join(':');
  const slots = [-1,1].map(side => {
    const start = [ax-side*fy,ay+side*fx];
    return {start,end:[start[0]+fx,start[1]+fy]};
  });
  return {key,slots};
}


// MEMORY AND ENGINE HELPERS

function cpuStrategicMemory() {

  const m = cpuFrontlineMemory.get(activeFaction) ?? {};

  cpuFrontlineMemory.set(activeFaction,m);

  if (m.strategic?.supplyMemoryVersion !== 1)
    m.strategic = {phase:0};

  return m.strategic;
}


function cpuStrategicCoord(c) {

  return [c.cellIndex,c.parentElement.sectionRowIndex];
}


function cpuStrategicCell(p) {

  return p && Number.isInteger(p[0]) && Number.isInteger(p[1])
    ? table.rows[p[1]]?.cells[p[0]] ?? null
    : null;
}


function FindTownsWithSupply(s) {

  const home = cpuStrategicCell(s.OurStartingPoint);

  return s.towns.map(cpuStrategicCell)
    .filter(c => c && structureRaidQuote(c)?.supply > 0)
    .sort((a,b) => home
      ? cpuTileDistance(home,a)-cpuTileDistance(home,b)
      : 0);
}


function FindFriendlyUnits(s) {

  return s.units.map(cpuFindUnit)
    .filter(u =>
      u &&
      u.dataset.faction === activeFaction &&
      isCombatant(u) &&
      !u.disabled &&
      !cpuGarrisonLocked(u)
    );
}


function FindUnitAtAttackPosition(s,Town) {

  const token = Town;

  return FindFriendlyUnits(s).find(u =>
    !turnStats.cpuFrontlineBlocked?.has(u) &&
    !turnStats.cpuTerritorialHeld?.has(u) &&
    canUseCombatAction('attack',u) &&
    cpuCavalryMayMove(u,Town) &&
    cpuCavalryMayOccupy(u,Town) &&
    canAnchorMoveToTile(u,Town) &&
    attackTargets(u,'attack').includes(token)
  ) ?? null;
}


function FindClosestAvailableUnit(s,Town) {

  return FindFriendlyUnits(s)
    .filter(u =>
      !turnStats.cpuTerritorialHeld?.has(u) &&
      !turnStats.cpuFrontlineBlocked?.has(u)
    )
    .sort((a,b) =>
      cpuTileDistance(a.closest('td'),Town) -
      cpuTileDistance(b.closest('td'),Town)
    )
    .find(u => FindSupplyStep(u,Town)) ?? null;
}


function FindSupplyStep(Unit,Town) {

  const origin = Unit.closest('td');
  const reserve = combatActions.attack.ap;
  const token = Town;

  if (!token || attackTargets(Unit,'attack').includes(token))
    return null;

  const parents = new Map();

  const guide = movementDistances(
    Unit,'AP',parents,'uncommitted',true,
    c => cpuCavalryMayOccupy(Unit,c) && cpuCavalryMayMove(Unit,c),
    null,Infinity,{}
  );

  const goals = [...guide.keys()].filter(c =>
    attackTargets(Unit,'attack',c).includes(token) &&
    cpuCavalryMayMove(Unit,Town) &&
    cpuCavalryMayOccupy(Unit,Town) &&
    emptyCell(c,activeFaction)
  );

  goals.sort((a,b) => guide.get(a)-guide.get(b));

  const routes = cpuRoutes(Unit,'uncommitted','AP').results;

  for (const goal of goals) {

    const path = cpuPath(parents,origin,goal);

    const route = routes.filter(r =>
      r.path.length &&
      path.includes(r.cell) &&
      r.path[0].ap <= remainingAP-reserve
    ).sort((a,b) =>
      path.indexOf(b.cell)-path.indexOf(a.cell)
    )[0];

    if (route) {

      const first = route.path[0];
      if (!cpuStrategicSupported(Unit,first.cell,'strategic-supply-move')) continue;

      return {
        unit: Unit,
        path: [{...first,through:[...first.through]}],
        resource: 'AP',
        kind: 'strategic-supply-move'
      };
    }
  }

  return null;
}


function cpuStrategicRecordMove(unit,resource,kind) {

  if (cpuStrategicDoctrine() && kind === 'strategic-anchor')
    cpuStrategicMemory().formationAdvanceTurn = turn;
}


function cpuStrategicAdvance(resolved) {
  const cell = resolved.defeatedCell;
  if (!cell?.matches(townSiteSelector) || !cpuCavalryMayOccupy(resolved.attacker,cell)) return null;
  return cpuFreeAdvance(resolved) === cell ? cell : null;
}

// Keep the player's preview boundaries. Only a certain result earns the
// internal sixth rank, so a rounded preview cannot manufacture an A+.
function cpuStrategicGrade(chance) {
  if (chance === 1) return 6;
  const preview = displayCombatPreviewProbability(chance);
  return preview === null ? 0 : ' EDCBA'.indexOf(tacticalAdvantageGrade(preview));
}

function cpuStrategicWorthAP(before,after,extra) {
  return after >= before && (after-before >= extra || (before < 3 && after >= 3));
}

// Compare the marginal cost against the last accepted dice count. Once C
// is affordable, the exception cannot subsidise a later upgrade to B.
// This also runs in the live combat dialog, after movement and Charge costs.
function cpuStrategicDice(combat,ap,supply,cell,at) {
  const natural = {...combat,reinforcement:false,committedSupport:0};
  const basic = maxAttackSupport(natural,ap);
  const enhanced = reinforcementQuote(natural,supply,ap,cell,at);
  const limit = enhanced ? maxAttackSupport({...natural,reinforcement:true},ap) : basic;
  let best;
  for (let dice=0; dice<=limit; dice++) {
    const roll = {...natural,reinforcement:dice>basic,committedSupport:dice};
    const choice = cpuBlessingChoice(roll,supply,cell,at);
    const chance = exactKillChance(choice);
    const grade = cpuStrategicGrade(chance);
    if (!best || (grade>best.grade && cpuStrategicWorthAP(best.grade,grade,dice-best.supportAP))) {
      best = {chance,grade,base:best?.base ?? grade,supportAP:dice,
        reinforcement:roll.reinforcement,sacrifice:!!choice.blessingEnhanced};
    }
    if (grade === 6) break;
  }
  return best;
}

function cpuStrategicStormDice(combat,ap,supply,cell,at) {
  if (combat.action!=='attack' || chainCharge || awaitingChainChoice ||
      !cpuStrategicHostileGarrison(combat.defender) || combat.divineFrenzy ||
      (combat.adjacentSupport ?? 0)+(combat.attackGarrisonSupport ?? 0)<2 ||
      !reinforcementQuote({...combat,reinforcement:false,committedSupport:0},supply,ap,cell,at)) return null;
  const enhanced={...combat,reinforcement:true,committedSupport:0};
  const limit=maxAttackSupport(enhanced,ap);
  for (let dice=0;dice<=limit;dice++) {
    const roll={...enhanced,committedSupport:dice};
    const choice=cpuBlessingChoice(roll,supply-1,cell,at);
    const chance=exactKillChance(choice),grade=cpuStrategicGrade(chance);
    if (grade>=2 && 1+Number(!!choice.blessingEnhanced)<=supply)
      return {chance,grade,base:grade,supportAP:dice,reinforcement:true,sacrifice:!!choice.blessingEnhanced};
  }
  return null;
}

function cpuStrategicPreview(unit,target,cell,ap,action,at=createVirtualOccupancy(unit,cell)) {
  if (isSheltered(target.closest('td')) && (action !== 'attack' || cpuTileDistance(cell,target.closest('td')) !== 1)) return null;
  const reserved = action !== 'charge' ? 0 : summerMode !== 'charge'
    ? initialOperationSupply() : awaitingChainChoice ? chainChargeSupplyCost(unit) : 0;
  const supply = controls.get(activeFaction).supply-reserved;
  if (supply < 0 || ap < (combatActions[action].ap ?? 0)) return null;
  const context = calculateCombatContext(unit,target,action,{attackerCell:cell,at});
  if (!context) return null;
  const combat={...context,attacker:unit,action};
  const dice = (action==='attack' && cpuStrategicSiegeMatches(unit,target,cell) &&
    cpuStrategicFullDice(combat,ap,supply,cell,at)) || cpuStrategicDice(combat,ap,supply,cell,at);
  return {...dice,supply:reserved+Number(dice.reinforcement)+Number(dice.sacrifice),
    ap:(combatActions[action].ap ?? 0)+dice.supportAP};
}

// The saved operation retains chargeUnit but not the transient CPU plan.
// Rebuild a legal initial Charge without charging the activation Supply again.
// Follow-ups remain limited to the existing movement bonus pool.
function cpuStrategicCommittedCharge() {
  if (!chargeUnit?.isConnected || cpuGarrisonLocked(chargeUnit) ||
      (awaitingChainChoice && !canBuyChainCharge(chargeUnit))) return null;
  const options = [];
  const pool = turnStats.movementBonusPools.get(chargeUnit);
  const budget = chainCharge ? (pool ?? 0) : remainingAP + (pool ?? movementBonus(chargeUnit));
  const routes = cpuRoutes(chargeUnit,'charge','AP',false,null,null,budget).results;
  for (const {cell,path,cost} of routes) {
    if (cell.matches(townSiteSelector) || (chainCharge && cost>0)) continue;
    for (const target of cpuUnitTargets(chargeUnit,cell,'charge')) {
      if (!cpuCavalryMayOccupy(chargeUnit,target.closest('td'))) continue;
      const site = target.closest('td');
      if (!chainCharge && !site.matches(townSiteSelector) && !orthogonalNeighbors(site).some(c=>
          c?.matches(townSiteSelector) && battlefieldUnitAt(c)?.dataset.faction===activeFaction)) continue;
      const at=createVirtualOccupancy(chargeUnit,cell);
      const context=calculateCombatContext(chargeUnit,target,'charge',{attackerCell:cell,at});
      const storm=context && cpuStrategicStormDice({...context,attacker:chargeUnit,defender:target,action:'charge'},remainingAP-cost,controls.get(activeFaction).supply,cell,at);
      const roll = storm || cpuStrategicPreview(chargeUnit,target,cell,remainingAP-cost,'charge');
      if (roll && (storm || roll.grade >= 3)) options.push({unit:chargeUnit,target,path,action:'charge',
        rank:[-roll.grade,roll.supply,cost+roll.ap,-roll.chance]});
    }
  }
  return cpuPick(options,false);
}

// Strategic-only concentration: one primary and three orthogonal supporters.
// All persistent identities and slots are plain save-compatible data.
function cpuStrategicHostileGarrison(target) {
  return isCombatant(target) && target.dataset.faction!==activeFaction &&
    !lastStandDefeated(target.dataset.faction) && target.closest('td')?.matches(townSiteSelector);
}

function cpuStrategicSiegeSlots(site,primary) {
  if (!primary || cpuTileDistance(site,primary)!==1) return [];
  const slots=[primary,...orthogonalNeighbors(primary).filter(c=>c!==site)];
  return slots.length===4 && slots.every(c=>c?.dataset.terrain && !isSheltered(c) &&
    !c.dataset.safeHaven && !c.classList.contains('river') && !c.querySelector('.village-supply')) ? slots : [];
}

function cpuStrategicSiegeUnits() {
  return [...table.querySelectorAll('td > .unit')].filter(u=>
    isCombatant(u) && u.dataset.faction===activeFaction && !u.disabled &&
    !cpuGarrisonLocked(u));
}

// Use the authoritative combat model for both forecast and actual commitment.
function cpuStrategicFullDice(combat,ap,supply,cell,at) {
  if (combat.action!=='attack' || combat.adjacentSupport!==3 ||
      !reinforcementQuote(combat,supply,ap,cell,at)) return null;
  const enhanced={...combat,reinforcement:true,committedSupport:5};
  if (maxAttackSupport(enhanced,ap)!==5) return null;
  const chance=exactKillChance(enhanced),grade=cpuStrategicGrade(chance);
  return grade>=3 ? {chance,grade,base:grade,supportAP:5,reinforcement:true,sacrifice:false} : null;
}

function cpuStrategicSiegeMatches(unit,target,cell) {
  const siege=cpuStrategicMemory().siege;
  return !chainCharge && !awaitingChainChoice && Array.isArray(siege?.slots) && siege.slots.length===4 && siege?.ids?.[0]===unit?.dataset.number &&
    siege.target===target?.dataset.number && cpuStrategicCell(siege.slots[0])===cell &&
    cpuStrategicHostileGarrison(target) &&
    siege.slots.every((p,i)=>battlefieldUnitAt(cpuStrategicCell(p))?.dataset.number===siege.ids[i]);
}

// At most four orientations per target. Cache multi-turn guides per unit,
// then fill occupied slots first and greedily assign the nearest remaining unit.
function cpuStrategicSiegeFormation(s,targets,units) {
  const ratio = cpuStrategicLocalRatio();
  if (units.length<4 || modifiers.apCap<6 || modifiers.supplyCap<1 ||
      (lastStandActive() && controls.get(activeFaction).supply<1)) return null;
  const guides=new Map();
  const distance=(u,c)=>{
    if (!guides.has(u)) guides.set(u,movementDistances(u,'AP',null,'uncommitted',true,
      p=>(!isSheltered(p) || mainBaseAt(p)?.dataset.faction===activeFaction) &&
        (!battlefieldUnitAt(p) || battlefieldUnitAt(p).dataset.faction===activeFaction) &&
        cpuCavalryMayMove(u,p) && cpuCavalryMayOccupy(u,p),
      null,Infinity,{vacated:true}));
    return guides.get(u).get(c)??Infinity;
  };
  const options=[];
  for (const target of targets) {
    const site=target.closest('td');
    for (const primary of orthogonalNeighbors(site)) {
      const slots=cpuStrategicSiegeSlots(site,primary);
      const rejected=Array.isArray(s.siegeRejected)?s.siegeRejected:s.siegeRejected?[s.siegeRejected]:[];
      if (!slots.length || rejected.some(entry=>entry.target===target.dataset.number &&
          entry.until>=turn && cpuStrategicCell(entry.primary)===primary)) continue;
      const eligible=(u,i)=>units.includes(u) && Number.isFinite(distance(u,slots[i])) &&
        cpuCavalryMayOccupy(u,slots[i]) && (i!==0 ||
        (unitCards.get(u).type!=='berserker' && cpuCavalryMayOccupy(u,site) &&
         attackTargets(u,'attack',primary).includes(target)));
      const prior=s.siege;
      const same=prior?.target===target.dataset.number &&
        prior.slots.every((p,i)=>cpuStrategicCell(p)===slots[i]);
      for (const lead of units.filter(u=>eligible(u,0))) {
        const assigned=[lead,null,null,null];
        // Preserve valid assignments and replace only lost or invalid members.
        if (same) for (let i=1;i<4;i++) {
          const u=cpuFindUnit(prior.ids[i]);
          if (eligible(u,i) && !assigned.includes(u)) assigned[i]=u;
        }
        // A unit already standing on a slot is the cheapest supporter.
        for (let i=1;i<4;i++) {
          const u=battlefieldUnitAt(slots[i]);
          if (!assigned[i] && eligible(u,i) && !assigned.includes(u)) assigned[i]=u;
        }
        for (let i=0;i<4;i++) if (!assigned[i]) assigned[i]=units.filter(u=>
          !assigned.includes(u) && eligible(u,i)).sort((a,b)=>distance(a,slots[i])-distance(b,slots[i]))[0];
        if (assigned.some(u=>!u)) continue;
        // Unassigned occupants cannot be treated as empty staging squares.
        if (slots.some(c=>battlefieldUnitAt(c) && !assigned.includes(battlefieldUnitAt(c)))) continue;
        const at=c=>slots.includes(c)?assigned[slots.indexOf(c)]:
          assigned.includes(battlefieldUnitAt(c))?null:battlefieldUnitAt(c);
        const context=calculateCombatContext(assigned[0],target,'attack',{attackerCell:primary,at});
        const roll=context && cpuStrategicFullDice({...context,attacker:assigned[0],action:'attack'},6,1,primary,at);
        if (!roll) continue;
        options.push({target:target.dataset.number,slots:slots.map(cpuStrategicCoord),
          ids:assigned.map(u=>u.dataset.number),rank:[Number(!same),Number(same && lead.dataset.number!==prior.ids[0]),ratio(site,lead),assigned.reduce((n,u,i)=>n+distance(u,slots[i]),0),-roll.grade,-roll.chance]});
      }
    }
  }
  const best=cpuPick(options,false);
  if (best) delete best.rank;
  return best;
}

function cpuStrategicConcentrate(s,committedOnly=false) {
  const targets=[...table.querySelectorAll('td > .unit')].filter(cpuStrategicHostileGarrison);
  if (!targets.length) {delete s.siege;delete s.siegeRejected;return null;}
  // Retain the siege while resolving committed combat.
  // Preserve assignments for next Summer but allow legal C+ attacks now.
  if (summerMode==='combat') {
    if (s.siege) {s.siege.couldMove=false;s.siege.stalled=0;}
    return null;
  }
  // Keep independent rejections for the active siege targets. Accept legacy saves.
  s.siegeRejected=(Array.isArray(s.siegeRejected)?s.siegeRejected:s.siegeRejected?[s.siegeRejected]:[])
    .filter(entry=>entry.until>=turn && targets.some(t=>t.dataset.number===entry.target));
  const units=cpuStrategicSiegeUnits();
  // After repeated Summers with no available staging step, temporarily use
  // the ordinary C+ fallback. A later turn can reconsider the formation.
  const old=s.siege;
  const preferred=targets.find(t=>t.dataset.number===old?.target);
  if (committedOnly && !preferred) {delete s.siege;return null;}
  const plan=cpuStrategicSiegeFormation(s,preferred?[preferred]:targets,units) ??
    (!committedOnly && preferred?cpuStrategicSiegeFormation(s,targets,units):null);
  if (!plan) {delete s.siege;return null;}
  const unchanged=old?.target===plan.target && JSON.stringify(old.slots)===JSON.stringify(plan.slots) &&
    JSON.stringify(old.ids)===JSON.stringify(plan.ids);
  const positions=plan.ids.map(id=>cpuStrategicCoord(cpuFindUnit(id).closest('td')));
  const signature=JSON.stringify(positions);
  plan.stalled=unchanged && old.signature===signature ? (old.stalled??0)+
    Number(old.checkedTurn!==turn && old.couldMove===true) : 0;
  plan.signature=signature;
  plan.checkedTurn=turn;
  plan.couldMove=unchanged && old.checkedTurn===turn ? old.couldMove : false;
  s.siege=plan;
  const target=cpuFindUnit(plan.target),primary=cpuFindUnit(plan.ids[0]);
  const slots=plan.slots.map(cpuStrategicCell);
  const complete=plan.ids.every((id,i)=>battlefieldUnitAt(slots[i])?.dataset.number===id);
  if (complete) {
    // Resource shortages and an already committed operation are temporary.
    if (summerMode!=='uncommitted' || controls.get(activeFaction).supply<1 || remainingAP<6) {
      // A resource-limited Summer is not evidence of tactical obstruction.
      plan.couldMove=false;
      plan.stalled=0;
      return {hold:true};
    }
    if (canUseCombatAction('attack',primary) && attackTargets(primary,'attack').includes(target)) {
      const roll=cpuStrategicPreview(primary,target,slots[0],remainingAP,'attack');
      if (roll?.reinforcement && roll.supportAP===5 && roll.grade>=3)
        return {unit:primary,target,path:[],action:'attack',kind:'strategic-concentrated-assault'};
    }
    // A complete but unusable formation shares the staging obstruction recovery.
    plan.couldMove=true;
    if (plan.stalled<3) return {hold:true};
  }
  if (summerMode!=='uncommitted') {
    plan.couldMove=false;
    plan.stalled=0;
    return {hold:true};
  }
  if (!complete && remainingAP<=0) return {hold:true};
  if (plan.stalled>=3) {
    // Try another orientation before conceding the concentrated formation.
    s.siegeRejected.push({target:plan.target,primary:plan.slots[0],until:turn+1});
    delete s.siege;
    return committedOnly ? null : cpuStrategicConcentrate(s);
  }
  let hasGuide=false;
  for (let i=0;i<4;i++) {
    const unit=cpuFindUnit(plan.ids[i]),goal=slots[i],origin=unit.closest('td');
    if (origin===goal || turnStats.cpuFrontlineBlocked?.has(unit) ||
        turnStats.cpuTerritorialHeld?.has(unit)) continue;
    const allowed=c=>(!isSheltered(c) || mainBaseAt(c)?.dataset.faction===activeFaction) && !cpuStrategicRevisit(s,unit,c) &&
      cpuCavalryMayMove(unit,c) && cpuCavalryMayOccupy(unit,c);
    const parents=new Map();
    movementDistances(unit,'AP',parents,'uncommitted',true,allowed,null,Infinity,{});
    const path=cpuPath(parents,origin,goal);
    if (!path.length) continue;
    hasGuide=true;
    const route=cpuRoutes(unit,'uncommitted','AP',false,null,allowed,remainingAP+
      Math.max(movementBonus(unit),turnStats.movementBonusPools.get(unit)??0)).results
      .find(r=>r.path.length===1 && path.includes(r.cell) && cpuStrategicSupported(unit,r.cell));
    if (route) return {unit,path:route.path,goal,kind:'strategic-siege-position'};
  }
  // Count obstruction when no legal route exists, or a full AP budget
  // still cannot make a step. Low Harvest alone is not infeasibility.
  if (!hasGuide || remainingAP>=modifiers.apCap) plan.couldMove=true;
  else if (!plan.couldMove) plan.stalled=0;
  return {hold:true};
}

function cpuStrategicSiegeResupply() {
  if (remainingAP>=6 || remainingAP+modifiers.resupplyAP<6 ||
      controls.get(activeFaction).supply<2 || turnStats.resupplied) return false;
  const targets=[...table.querySelectorAll('td > .unit')].filter(cpuStrategicHostileGarrison);
  return Boolean(targets.length && cpuStrategicSiegeFormation(cpuStrategicMemory(),targets,cpuStrategicSiegeUnits()));
}

// Candidate paths and virtual placements live for one decision only. Never
// reserve a tile in a save or assume that a previous move was successful.
function cpuStrategicStructures(s,siegeOnly=false,attackOnly=false,priorityOnly=false,stormOnly=false) {
  const mobile = summerMode === 'uncommitted';
  const units = [...table.querySelectorAll('td > .unit')].filter(u=>
    u.dataset.faction===activeFaction && isCombatant(u) && !u.disabled && !cpuGarrisonLocked(u) &&
    !turnStats.cpuFrontlineBlocked?.has(u) && !turnStats.cpuTerritorialHeld?.has(u));
  const sites = [...s.towns,...s.outposts].map(cpuStrategicCell).filter(Boolean);
  const bases = s.EnemyBases.map(b=>cpuStrategicCell(b.position)).filter(Boolean);
  const hostile = u => isCombatant(u) && u.dataset.faction !== activeFaction &&
    !lastStandDefeated(u.dataset.faction);
  const defenders = sites.map(battlefieldUnitAt).filter(hostile);
  const threats = new Set();
  for (const site of sites) {
    if (battlefieldUnitAt(site)?.dataset.faction !== activeFaction) continue;
    for (const n of orthogonalNeighbors(site)) {
      const enemy = battlefieldUnitAt(n);
      if (hostile(enemy)) threats.add(enemy);
    }
  }
  const options = [], routes = new Map(), chargeRoutes = new Map();
  const reach = u => remainingAP + Math.max(movementBonus(u),turnStats.movementBonusPools.get(u) ?? 0);
  const bounded = (u,operation) => cpuRoutes(u,operation,'AP',false,null,null,reach(u)).results;
  const paths = u => {
    if (!routes.has(u)) routes.set(u,bounded(u,summerMode).filter(route=>
      route.path.every(step=>!cpuStrategicRevisit(s,u,step.cell))));
    return routes.get(u);
  };
  const supply = controls.get(activeFaction).supply;
  // Evaluate only actions executable this turn. Keep emergency responses
  // separate so their existing thresholds and resource priorities still apply.
  const opportunities = [];
  const ready = (unit,target,action,roll,path=[],cost=0) => {
    if (stormOnly) return;
    if (priorityOnly && !threats.has(target)) {
      if (roll && roll.grade >= 4 && cost+roll.ap<=remainingAP && roll.supply<=supply)
        opportunities.push({unit,target,action,path,kind:'strategic-opportunity',
          rank:[-roll.chance,roll.supply,cost+roll.ap]});
      return;
    }
    if (!roll || roll.grade < 3) return;
    options.push({unit,target,action,path,kind:'strategic-assault',
      rank:[-roll.grade,roll.supply,cost+roll.ap,-roll.chance]});
  };

  const attackers = [...units,...sites.map(battlefieldUnitAt).filter(u=>
    u?.dataset.faction===activeFaction && cpuGarrisonLocked(u) && !u.disabled &&
    !turnStats.cpuFrontlineBlocked?.has(u) && !turnStats.cpuTerritorialHeld?.has(u))];
  const scanOpportunities = priorityOnly && !lastStandActive();
  const targets = scanOpportunities
    ? new Set([...threats,...[...table.querySelectorAll('td > .unit')].filter(hostile)])
    : priorityOnly ? threats : new Set(siegeOnly ? defenders : [...defenders,...threats]);
  if (siegeOnly && !defenders.length) return null;
  for (const unit of attackers) {
    const origin = unit.closest('td');
    const canCharge = !cpuGarrisonLocked(unit) && mobile && !turnStats.cpuChargeDeclined &&
      supply >= initialOperationSupply() && !isFlanked(unit) && !isEncircled(unit);
    const legal = canUseCombatAction('attack',unit) ? attackTargets(unit) : [];
    for (const target of legal) {
      if (!priorityOnly && !siegeOnly && target.matches('.base-marker:not(.outpost-marker)')) {
        options.push({unit,target,action:'attack',path:[],kind:'strategic-raid',rank:[-6,1,1,-1]});
      }
    }
    for (const target of targets) {
      const opportunity = scanOpportunities && !threats.has(target);
      if (opportunity && s.siege?.ids?.includes(unit.dataset.number)) continue;
      const site = target.closest('td');
      const distance = cpuTileDistance(origin,site);
      if (distance > reach(unit)+1+(Number(unitCards.get(unit).stats.range)||0)) continue;
      const adjacent = legal.includes(target);
      const normal = adjacent && cpuStrategicPreview(unit,target,origin,remainingAP,'attack');
      if (normal) ready(unit,target,'attack',normal);
      if (!stormOnly && normal?.grade===6 && normal.supply===0 && normal.supportAP===0) continue;
      if (stormOnly) {
        if (adjacent) {
          const context=calculateCombatContext(unit,target,'attack');
          const roll=context && cpuStrategicStormDice({...context,attacker:unit,defender:target,action:'attack'},
            remainingAP,supply,origin,battlefieldUnitAt);
          if (roll) options.push({unit,target,action:'attack',path:[],kind:'strategic-garrison-storm',
            rank:[-roll.grade,1,1+roll.supportAP,-roll.chance]});
        }
        continue;
      }
      if (canCharge && !isSheltered(site) && cpuCavalryMayOccupy(unit,site)) {
        if (distance>1 && !chargeRoutes.has(unit)) chargeRoutes.set(unit,bounded(unit,'charge'));
        const approaches = distance===1 ? [{cell:origin,path:[],cost:0}] :
          chargeRoutes.get(unit).filter(r=>cpuTileDistance(r.cell,site)===1);
        for (const {cell,path,cost} of approaches) {
          if (cell.matches(townSiteSelector) || !attackTargets(unit,'charge',cell).includes(target)) continue;
          const roll = cpuStrategicPreview(unit,target,cell,remainingAP-cost,'charge');
          if (roll && (opportunity || !normal || cpuStrategicWorthAP(normal.grade,roll.grade,
              Math.max(0,cost+roll.ap-normal.ap)))) ready(unit,target,'charge',roll,path,cost);
        }
      }
      if (stormOnly || priorityOnly || !mobile || !normal || normal.grade===6 || remainingAP<2) continue;

      // Greedily add up to two distinct helpers. Test the combined position
      // even when the first move alone does not change the letter grade.
      const slots = new Set([...orthogonalNeighbors(origin),...orthogonalNeighbors(site)]
        .filter(c=>emptyCell(c,activeFaction) && !isSheltered(c)));
      const helpers = units.filter(u=>u!==unit && cpuTileDistance(u.closest('td'),site)>1 &&
        cpuTileDistance(u.closest('td'),origin)>1)
        .sort((a,b)=>cpuTileDistance(a.closest('td'),origin)-cpuTileDistance(b.closest('td'),origin));
      const moves = [];
      let cost = 0;
      for (const ally of helpers.slice(0,4)) {
        const route = paths(ally).filter(r=>r.path.length && slots.has(r.cell) && r.cost+cost<remainingAP &&
          r.path.every(step=>!moves.some(m=>m.cell===step.cell)))
          .sort((a,b)=>a.cost-b.cost || cpuTileDistance(a.cell,origin)-cpuTileDistance(b.cell,origin))[0];
        if (!route) continue;
        moves.push({...route,unit:ally});
        slots.delete(route.cell);
        cost+=route.cost;
        const at = c => moves.find(m=>m.cell===c)?.unit ??
          (moves.some(m=>m.unit.closest('td')===c) ? null : battlefieldUnitAt(c));
        for (const action of canCharge && distance===1 && cpuCavalryMayOccupy(unit,site)
          ? ['attack','charge'] : ['attack']) {
          const roll = cpuStrategicPreview(unit,target,origin,remainingAP-cost,action,at);
          if (!roll || roll.grade<=normal.grade ||
              !cpuStrategicWorthAP(normal.grade,roll.grade,Math.max(0,cost+roll.ap-normal.ap))) continue;
          options.push({unit:moves[0].unit,path:[moves[0].path[0]],kind:'strategic-support',
            rank:[-roll.grade,roll.supply,cost+roll.ap,-roll.chance]});
        }
        if (moves.length===2) break;
      }
    }
  }
  const best = cpuPick(options.filter(option=>
    (!attackOnly || option.target) && (option.action==='charge' ||
      option.path.every(step=>cpuStrategicSupported(option.unit,step.cell,option.kind)))),false);
  if (best || attackOnly) return best;
  const opportunity = opportunities.length ? cpuPick(opportunities,false) : null;
  if (!mobile && (opportunity || siegeOnly)) return opportunity;


  // Compare reachable settlements and siege positions before the distant
  // formation fallback. Only take a step that makes actual progress.
  if (!siegeOnly && !StrategicObjectiveBlocked(s,'T1')) {
    for (const site of FindTownsWithSupply(s)) {
      const unit = FindUnitAtAttackPosition(s,site);
      if (unit) {
        const optionalSupply = {unit,target:site,path:[],
          action:'attack',territorial:true,site,kind:'supply'};
        if (!opportunity || supply===0) return optionalSupply;
        break;
      }
    }
  }
  const goals = [];
  for (const site of sites) {
    const occupant = battlefieldUnitAt(site);
    if (siegeOnly && !hostile(occupant)) continue;
    if (!occupant && structureRaidQuote(site)?.supply > 0 && !StrategicObjectiveBlocked(s,'T1')) {
      for (const cell of orthogonalNeighbors(site)) {
        if (emptyCell(cell,activeFaction) && !isSheltered(cell))
          goals.push({cell,site,priority:supply===0 ? -1 : 1,kind:'strategic-supply'});
      }
    } else if (!occupant) {
      const rivals = settlementLeaders(site).some(f=>f!==activeFaction);
      for (const cell of orthogonalNeighbors(site)) if (emptyCell(cell,activeFaction))
        goals.push({cell,site,priority:rivals?0:1,kind:'strategic-occupy'});
    } else if (hostile(occupant)) {
      for (const cell of orthogonalNeighbors(site)) {
        if (emptyCell(cell,activeFaction) && !isSheltered(cell))
          goals.push({cell,site,priority:1,kind:'strategic-siege'});
      }
    } else if (occupant?.dataset.faction===activeFaction && garrisonStatus(occupant)?.isolated) {
      for (const cell of orthogonalNeighbors(site)) {
        if (emptyCell(cell,activeFaction) && !isSheltered(cell))
          goals.push({cell,site,priority:0,kind:'strategic-defend'});
      }
    }
  }
  if (!siegeOnly && supply>0) for (const base of bases) {
    if (!mainBaseAt(base) || turnStats.attackedBases.has(base) ||
        lastStandDefeated(mainBaseAt(base).dataset.faction)) continue;
    for (const cell of orthogonalNeighbors(base)) {
      if (emptyCell(cell,activeFaction) && !isSheltered(cell))
        goals.push({cell,site:base,priority:1,kind:'strategic-approach'});
    }
  }
  const objectivePriority = goal => goal.kind==='strategic-defend' ||
    (goal.kind==='strategic-supply' && supply===0) ? 0 :
    (goal.kind==='strategic-occupy' || goal.kind==='strategic-supply') ? 1 : 2;
  const candidates = [];
  for (const unit of units) {
    const origin = unit.closest('td');
    // Keep pursuing a reachable objective until arrival. Do not dismantle
    // a position just established while the same siege is still active.
    const state = StrategicRetryState(s);
    const sameUnit = step=>step.id===unit.dataset.number;
    const recent = state.departures?.findLast(sameUnit);
    const previous = recent ?? state.previous?.findLast(sameUnit);
    const goalCell = cpuStrategicCell(previous?.to)===origin ? cpuStrategicCell(previous.goal) : null;
    if (recent && goalCell===origin && defenders.some(d=>cpuTileDistance(origin,d.closest('td'))===1)) continue;
    if (!siegeOnly && !stormOnly && canUseCombatAction('attack',unit)) {
      for (const target of attackTargets(unit)) {
        const site = target.closest('td');
        if (!sites.includes(site) || target.matches('.unit')) continue;
        const quote = structureRaidQuote(site);
        const supplyRaid = quote?.supply > 0 && !StrategicObjectiveBlocked(s,'T1');
        if (!supplyRaid && quote?.supply!==-1 && !canOccupyStructure(unit,site)) continue;
        candidates.push({unit,target,site,cell:site,distance:0,priority:0,continuing:site===goalCell,
          kind:supplyRaid?'strategic-supply':'strategic-occupy'});
      }
    }
    if (!mobile) continue;
    for (const goal of goals) {
      if (priorityOnly && objectivePriority(goal)===2) continue;
      if (goal.site && cpuTileDistance(origin,goal.site)===1) continue;
      if (cpuStrategicRevisit(s,unit,goal.cell)) continue;
      if (!cpuCavalryMayOccupy(unit,goal.cell) ||
          (goal.kind==='strategic-supply' && !cpuCavalryMayOccupy(unit,goal.site))) continue;
      const distance = cpuTileDistance(origin,goal.cell);
      // Do not pull the only adjacent assailant off a partially filled ring.
      if (goal.kind==='strategic-siege' && defenders.some(d=>cpuTileDistance(origin,d.closest('td'))===1)) continue;
      candidates.push({unit,...goal,distance,continuing:goal.cell===goalCell || goal.site===goalCell});
    }
  }
  const ratio = cpuStrategicLocalRatio();
  const pressure = goal => ratio(goal.site ?? goal.cell,goal.unit);
  candidates.sort((a,b)=>objectivePriority(a)-objectivePriority(b) ||
    Number(b.continuing)-Number(a.continuing) ||
    (a.continuing || objectivePriority(a)===0 ? 0 : pressure(a)-pressure(b)) ||
    a.distance+a.priority-b.distance-b.priority);
  // Seek a distant goal along a real route, including detours. Restrict
  // non-expansion guidance to two units and reuse their parents.
  const guides = new Map();
  const progress = ({unit,cell,kind}) => {
    if (!guides.has(unit)) {
      if (guides.size>=2 && kind!=='strategic-occupy' && kind!=='strategic-supply') return null;
      const parents = new Map();
      movementDistances(unit,'AP',parents,summerMode,true,
        c=>!cpuStrategicRevisit(s,unit,c) && cpuCavalryMayOccupy(unit,c) &&
          cpuCavalryMayMove(unit,c) && (reach(unit)>1 || !isCombatant(battlefieldUnitAt(c))),
        null,Infinity,{});
      guides.set(unit,parents);
    }
    const path = cpuPath(guides.get(unit),unit.closest('td'),cell);
    if (!path.length) return null;
    const first = paths(unit).find(r=>r.path.length===1 && path.includes(r.cell) && cpuStrategicSupported(unit,r.cell,kind));
    return first ? {unit,path:first.path,kind,goal:cell} : null;
  };
  // Exhaust each priority tier before considering a lower-priority route.
  for (const tier of [0,1,2]) {
    // Tier zero covers isolated defenders and essential Supply recovery.
    if (tier===1 && opportunity) return opportunity;
    const ranked = candidates.filter(candidate=>objectivePriority(candidate)===tier);
    for (const candidate of ranked) {
      const {unit,cell,kind,distance,continuing} = candidate;
      if (candidate.target) {
        const raid = structureRaidQuote(cell);
        return {unit,target:candidate.target,site:cell,goal:cell,path:[],action:'attack',
          kind:kind==='strategic-supply'?'supply':raid?.supply===-1?'strategic-raid':'occupy'};
      }
      if (distance<=reach(unit) || unit.closest('td').dataset.safeHaven) {
        const route = paths(unit).find(r=>r.cell===cell && r.path.length && cpuStrategicSupported(unit,r.path[0].cell,kind));
        if (route) return {unit,path:[route.path[0]],kind,goal:cell};
      }
      if (continuing || tier===1) {
        const step = progress(candidate);
        if (step) return step;
      }
    }
    for (const candidate of ranked) {
      if (candidate.continuing || tier===1) continue;
      const step = progress(candidate);
      if (step) return step;
    }
  }
  return null;
}
