const el = id => document.getElementById(id);
const say = t => el('status').textContent = t;
const ROOM = 'room-';
const MAX_PLAYERS = 6;

const GAME_HOOKS = {};
GAMES.forEach(g => {
  if (!g.file) return;
  GAME_HOOKS[g.key] = {
    frame: g.file,
    start: opts => openGameFrame(g.file, opts),
    receive: (d, from) => frameSend({ t: 'recv', d, from }),
    reset: () => frameSend({ t: 'reset' }),
    rematchMsg: g.rematchMsg || null
  };
});

function gameButton(name, text, onclick) {
  const b = document.createElement('button');
  b.textContent = name;
  const s = document.createElement('small');
  s.textContent = text;
  b.appendChild(s);
  b.onclick = onclick;
  return b;
}
function buildGameButtons() {
  const localBox = el('localBlock').querySelector('.games');
  const pickBox = el('picker').querySelector('.games');
  GAMES.forEach(g => {
    if (g.local) localBox.appendChild(gameButton(g.name, g.local, () => startLocal(g.key)));
    if (g.online) pickBox.appendChild(gameButton(g.name, g.online, () => startOnline(g.key)));
  });
}
buildGameButtons();

// Host side: friends is everyone let in; pendings is who is waiting to be let in;
// gamePlayers is who takes part in the current game (the rest only watch).
// Guest side: conn is the connection to the host; roster is the names in the room.
let peer = null, conn = null;
let friends = [], pendings = [], gamePlayers = [], roster = [], myRosterIndex = 0;
let isHost = false, local = false, myName = '', friendName = '', code = '', declined = false;
let joined = false, spectating = false;
let activeGame = null;

let over = false;

function showSection(id) {
  ['home', 'room'].forEach(s => el(s).classList.toggle('hidden', s !== id));
}

function startRoom() {
  isHost = true; local = false; friendName = ''; declined = false; activeGame = null;
  friends = []; pendings = []; gamePlayers = [];
  myName = 'Host';
  code = String(Math.floor(1000 + Math.random() * 9000));
  const url = new URL('index.html?join=' + code, location.href).href;
  el('share').dataset.url = url;
  peer = new Peer(ROOM + code);
  peer.on('connection', onIncoming);
  peer.on('error', e => el('homeMsg').textContent = e.type === 'unavailable-id' ? 'That code is taken. Reload the page.' : 'Error: ' + e.type);
}

function joinRoom() {
  const typed = el('code').value.trim();
  if (!typed) return el('homeMsg').textContent = 'Type the code first';
  if (peer) peer.destroy();
  myName = el('newName').value.trim() || el('name').value.trim() || 'Friend';
  el('newName').value = myName;
  isHost = false; local = false; friendName = ''; declined = false; full = false; activeGame = null;
  joined = false; spectating = false; roster = [];
  el('rejoinBtn').classList.add('hidden');
  code = typed;
  showSection('room');
  el('game').classList.add('hidden');
  renderRoom();
  say('Connecting…');
  peer = new Peer();
  peer.on('open', () => {
    const mine = conn = peer.connect(ROOM + code);
    mine.on('open', () => {
      mine.send({ type: 'join', name: myName });
      if (!full && !declined) say('Waiting for the host to let you in…');
    });
    mine.on('data', d => onData(d, mine));
    mine.on('close', () => { if (conn === mine) onHostLeft(); });
    mine.on('error', e => say('Connection failed: ' + e.type));
  });
  peer.on('error', e => say(e.type === 'peer-unavailable' ? 'No room with that code' : 'Error: ' + e.type));
}

function onIncoming(c) {
  // Room full: tell the joiner, then close.
  if (friends.length + pendings.length >= MAX_PLAYERS - 1) {
    const reply = () => { c.send({ type: 'full' }); setTimeout(() => c.close(), 300); };
    if (c.open) reply(); else c.on('open', reply);
    return;
  }
  pendings.push(c);
  c.on('data', d => onData(d, c));
  c.on('close', () => {
    const i = pendings.indexOf(c);
    if (i >= 0) {
      pendings.splice(i, 1);
      if (i === 0) {
        el('ask').classList.add('hidden');
        if (!activeGame && !friends.length && !pendings.length) say('Waiting for a friend to join…');
        showNextAsk();
      }
    } else {
      const f = friends.find(x => x.c === c);
      if (f) removeFriend(f);
    }
  });
}

function askText() {
  const more = pendings.length - 1;
  return (pendings[0].joinName || 'Friend') + ' wants to join.' + (more > 0 ? ' (' + more + ' more waiting)' : '');
}

// Show the first waiting friend; held back while a game is on.
function showNextAsk() {
  const c = pendings[0];
  if (!c || c.joinName === undefined || activeGame) return;
  el('askText').textContent = askText();
  el('ask').classList.remove('hidden');
  showSection('room');
  el('game').classList.add('hidden');
  renderRoom();
  say('A friend wants to join.');
}

function accept() {
  const c = pendings.shift();
  if (!c) return;
  el('ask').classList.add('hidden');
  myName = el('name').value.trim() || 'Host';
  const f = { c, name: c.joinName || 'Friend' };
  c.lastPing = Date.now();
  friends.push(f);
  c.send({ type: 'accepted', hostName: myName });
  broadcastRoster();
  renderRoom();
  say(f.name + ' joined.');
  showNextAsk();
}

function decline() {
  const c = pendings.shift();
  if (!c) return;
  el('ask').classList.add('hidden');
  c.send({ type: 'declined' });
  setTimeout(() => c.close(), 300);
  say(friends.length ? '' : 'Waiting for a friend to join…');
  showNextAsk();
}

function broadcastRoster() {
  const names = [myName].concat(friends.map(f => f.name));
  friends.forEach((f, i) => { if (f.c.open) f.c.send({ type: 'roster', names, you: i + 1 }); });
}

function kickFriend(f) {
  if (!friends.includes(f)) return;
  f.c.send({ type: 'kicked' });
  setTimeout(() => f.c.close(), 300);
  removeFriend(f);
}

function removeFriend(f) {
  const i = friends.indexOf(f);
  if (i < 0) return;
  friends.splice(i, 1);
  broadcastRoster();
  const wasPlaying = gamePlayers.includes(f);
  const two = (GAMES.find(g => g.key === activeGame)?.maxPlayers || MAX_PLAYERS) === 2;
  if (activeGame && wasPlaying && two) {
    friends.forEach(x => { if (x.c.open) x.c.send({ type: 'end' }); });
    endGameView();
  } else if (activeGame && wasPlaying) {
    frameSend({ t: 'left', index: gamePlayers.indexOf(f) + 1 });
  }
  if (!activeGame) {
    el('rematchAsk').classList.add('hidden');
    renderRoom();
    say(friends.length ? f.name + ' left.' : 'Friend left. Waiting for a friend to join…');
  } else if (wasPlaying && two) {
    say(f.name + ' left.');
  }
}

let kicked = false;
let full = false;

// Guest side: the host is gone.
function onHostLeft() {
  el('rematchAsk').classList.add('hidden');
  conn = null;
  friendName = '';
  joined = false;
  roster = [];
  activeGame = null;
  spectating = false;
  over = false;
  el('game').classList.add('hidden');
  if (kicked) {
    el('leaveBtn').classList.add('hidden');
    el('playersBox').classList.add('hidden');
    el('rejoinBtn').classList.remove('hidden');
    return say('The host removed you from the room.');
  }
  renderRoom();
  if (declined) return say('The host did not let you in.');
  if (full) return;
  say('Host left.');
}

function rejoinKicked() {
  kicked = false;
  el('rejoinBtn').classList.add('hidden');
  el('code').value = code;
  joinRoom();
}

function renderRoom() {
  if (el('game').classList.contains('hidden')) el('homeBtn').classList.add('hidden');
  el('nameEdit').classList.toggle('hidden', isHost || local);
  el('roomShare').classList.toggle('hidden', !(isHost && !local));
  if (local) {
    el('playersBox').classList.toggle('hidden', !isHost);
    el('players').textContent = '';
    el('playersSummary').textContent = 'Players';
    el('picker').classList.add('hidden');
    return;
  }
  const inRoom = isHost || joined;
  el('playersBox').classList.toggle('hidden', !inRoom);
  const names = isHost ? [myName].concat(friends.map(f => f.name)) : roster;
  const pl = el('players');
  pl.innerHTML = '';
  el('playersSummary').textContent = names.length + (names.length === 1 ? ' player' : ' players') + ' in the room (up to ' + MAX_PLAYERS + ')';
  names.forEach((t, i) => {
    const d = document.createElement('div');
    d.style.cssText = 'display:flex;align-items:center;justify-content:space-between';
    const name = document.createElement('span');
    name.textContent = '• ' + t + (i === 0 ? ' (host)' : '') + (!isHost && i === myRosterIndex ? ' (you)' : '');
    d.appendChild(name);
    if (isHost && i > 0) {
      const k = document.createElement('button');
      k.className = 'kick';
      k.style.marginLeft = 'auto';
      k.textContent = 'Kick';
      const f = friends[i - 1];
      k.onclick = () => kickFriend(f);
      d.appendChild(k);
    }
    pl.appendChild(d);
  });
  const sel = el('opponent');
  const keep = sel.value;
  sel.innerHTML = '';
  friends.forEach(f => {
    const o = document.createElement('option');
    o.value = f.c.peer;
    o.textContent = f.name;
    sel.appendChild(o);
  });
  if (friends.some(f => f.c.peer === keep)) sel.value = keep;
  el('opponentRow').classList.toggle('hidden', friends.length < 2);
  el('picker').classList.toggle('hidden', !(isHost && !activeGame));
}

function flashCopied() {
  ['roomShare', 'share'].forEach(id => {
    const b = el(id);
    b.textContent = 'Copied!';
    setTimeout(() => { b.textContent = 'Share'; }, 2000);
  });
}

function shareLink() {
  const url = el('share').dataset.url;
  if (navigator.clipboard) return navigator.clipboard.writeText(url).then(flashCopied, () => prompt('Copy this link:', url));
  prompt('Copy this link:', url);
}

function gameName(key) { return GAMES.find(g => g.key === key)?.name || key; }

function startOnline(key) {
  if (!friends.length) return startLocal(key, true);
  const max = GAMES.find(g => g.key === key)?.maxPlayers || 2;
  const two = max === 2;
  const opp = two ? (friends.find(f => f.c.peer === el('opponent').value) || friends[0]) : null;
  gamePlayers = two ? [opp] : friends.slice(0, max - 1);
  const names = [myName].concat(gamePlayers.map(f => f.name));
  const guestMark = Math.random() < 0.5 ? 'X' : 'O';
  friends.forEach(f => {
    const i = gamePlayers.indexOf(f);
    const msg = i < 0
      ? { type: 'game', game: key, watch: true, players: names }
      : { type: 'game', game: key, players: names, myIndex: i + 1 };
    if (key === 'ttt' && i >= 0) { msg.size = 3; msg.win = 3; msg.you = guestMark; }
    if (f.c.open) f.c.send(msg);
  });
  local = false;
  const opts = { players: names, myIndex: 0, friendName: gamePlayers[0].name };
  if (key === 'ttt') Object.assign(opts, { size: 3, win: 3, mine: guestMark === 'X' ? 'O' : 'X' });
  beginGame(key, opts);
}

let soloRoom = false;

function startLocal(key, fromRoom) {
  local = true; isHost = false; activeGame = null; gamePlayers = [];
  soloRoom = !!fromRoom;
  showSection('room');
  renderRoom();
  beginGame(key, { size: 3, win: 3 });
}

let framePending = null;

function openGameFrame(file, opts) {
  framePending = opts;
  el('gameFrame').src = file;
}

function frameSend(msg) {
  el('gameFrame').contentWindow?.postMessage(msg, '*');
}

// Send a game message to everyone playing (host) or to the host (guest).
function sendGame(d, to) {
  if (isHost) {
    gamePlayers.forEach((f, i) => { if ((to === undefined || to === i + 1) && friends.includes(f) && f.c.open) f.c.send(d); });
  } else if (conn?.open) {
    conn.send(d);
  }
}

window.addEventListener('message', e => {
  if (e.source !== el('gameFrame').contentWindow) return;
  const m = e.data || {};
  if (m.t === 'ready') return frameSend({ t: 'start', opts: framePending });
  if (m.t === 'send') return sendGame(m.d, m.to);
  if (m.t === 'again') return playAgain();
  if (m.t === 'choose') return chooseGame();
});

function beginGame(key, opts) {
  activeGame = key;
  spectating = false;
  wantRematch = false;
  const inFrame = !!GAME_HOOKS[key]?.frame;
  opts = Object.assign({ local, canChoose: canChoose(), myName, friendName, role: isHost ? 'host' : 'guest', players: [myName], myIndex: 0 }, opts);
  el('gameFrameBox').classList.toggle('hidden', !inFrame);
  over = false;
  el('picker').classList.add('hidden');
  el('playersBox').classList.add('hidden');
  el('ask').classList.add('hidden');
  say('');
  el('game').classList.remove('hidden');
  el('homeBtn').classList.toggle('hidden', !canChoose());
  if (!isHost && !soloRoom) el('leaveBtn').classList.remove('hidden');
  GAME_HOOKS[key].start(opts);
}

// A guest who is not in a 2-player game just waits and watches the status line.
function watchGame(d) {
  activeGame = d.game;
  spectating = true;
  over = false;
  el('picker').classList.add('hidden');
  el('playersBox').classList.add('hidden');
  el('game').classList.add('hidden');
  say(d.players.join(' vs ') + ' are playing ' + gameName(d.game) + '. Waiting for them to finish…');
}

function canChoose() {
  return (isHost && !local) || soloRoom;
}

function chooseGame() {
  if (soloRoom) {
    local = false; isHost = true; soloRoom = false; activeGame = null; over = false; gamePlayers = [];
    el('game').classList.add('hidden');
    say('');
    renderRoom();
    return showNextAsk();
  }
  if (isHost) friends.forEach(f => { if (f.c.open) f.c.send({ type: 'end' }); });
  endGameView();
}

function endGameView() {
  activeGame = null;
  spectating = false;
  gamePlayers = [];
  wantRematch = false;
  over = false;
  el('rematchAsk').classList.add('hidden');
  el('game').classList.add('hidden');
  renderRoom();
  say(isHost ? '' : 'Waiting for the host to pick a game…');
  showNextAsk();
}

function logout() {
  sessionStorage.removeItem('loggedInAs');
  location.href = 'index.html';
}

function leaveRoom() {
  location.reload();
}

let wantRematch = false;

// The one other player in a 2-player game: the host's opponent, or the host.
function partner() {
  if (!isHost) return conn;
  const f = gamePlayers[0];
  return f && friends.includes(f) ? f.c : null;
}

function sendPartner(m) {
  const c = partner();
  if (c?.open) c.send(m);
}

function playAgain() {
  if (local) return startRematch(false);
  if (wantRematch) return;
  if (!el('rematchAsk').classList.contains('hidden')) return acceptRematch();
  wantRematch = true;
  sendPartner({ type: 'rematch-request' });
  el('again').classList.add('hidden');
  say('Asked your friend for a rematch…');
}

function startRematch(notify) {
  const hook = GAME_HOOKS[activeGame];
  if (!hook) return;
  wantRematch = false;
  hook.reset();
  if (notify && hook.rematchMsg) sendPartner({ type: hook.rematchMsg });
}

function acceptRematch() {
  el('rematchAsk').classList.add('hidden');
  startRematch(true);
}

function declineRematch() {
  el('rematchAsk').classList.add('hidden');
  sendPartner({ type: 'rematch-declined' });
  say('You said no to a rematch.');
}

function changeName() {
  const name = el('newName').value.trim();
  if (!name) return;
  myName = name;
  if (conn?.open) conn.send({ type: 'rename', name });
  el('newName').value = name;
}

// A friend who closes the tab may send no close event, so each side sends a quiet ping
// and treats someone who has gone silent for 7 seconds as left.
setInterval(() => {
  const now = Date.now();
  friends.slice().forEach(f => {
    if (f.c.open) f.c.send({ type: 'ping' });
    if (now - (f.c.lastPing || now) > 7000) {
      try { f.c.close(); } catch (e) {}
      removeFriend(f);
    }
  });
  if (joined && conn?.open) {
    conn.send({ type: 'ping' });
    if (now - (conn.lastPing || now) > 7000) {
      const c = conn;
      try { c.close(); } catch (e) {}
      onHostLeft();
    }
  }
}, 2000);

function showRematchAsk(who) {
  el('rematchText').textContent = (who || 'Your friend') + ' wants a rematch.';
  el('rematchAsk').classList.remove('hidden');
}

function onData(d, c) {
  c.lastPing = Date.now();
  if (d.type === 'ping') return;
  if (c === conn) return onHostData(d);

  // From a friend (or someone waiting to be let in).
  const f = friends.find(x => x.c === c);
  if (d.type === 'join') {
    c.joinName = (d.name || '').trim() || 'Friend';
    if (!f) showNextAsk();
    return;
  }
  if (d.type === 'rename') {
    if (f) { f.name = d.name; broadcastRoster(); renderRoom(); }
    else { c.joinName = d.name; if (c === pendings[0] && !el('ask').classList.contains('hidden')) el('askText').textContent = askText(); }
    return;
  }
  if (!f) return;
  if (d.type === 'rematch-request') {
    if (partner() !== c) return;
    if (wantRematch) return startRematch(false);
    return showRematchAsk(f.name);
  }
  if (d.type === 'rematch-declined') {
    if (partner() !== c) return;
    wantRematch = false;
    el('again').classList.remove('hidden');
    return say(f.name + ' said no to a rematch.');
  }
  const from = gamePlayers.indexOf(f) + 1;
  const hook = GAME_HOOKS[activeGame];
  if (hook && !spectating && from > 0) hook.receive(d, from);
}

// From the host.
function onHostData(d) {
  if (d.type === 'accepted') {
    joined = true;
    friendName = d.hostName;
    el('leaveBtn').classList.remove('hidden');
    renderRoom();
    return say('Waiting for the host to pick a game…');
  }
  if (d.type === 'roster') {
    roster = d.names;
    myRosterIndex = d.you;
    return renderRoom();
  }
  if (d.type === 'full') {
    full = true;
    el('rejoinBtn').classList.remove('hidden');
    return say('The room is full. Only ' + MAX_PLAYERS + ' players can be in a room.');
  }
  if (d.type === 'declined') {
    declined = true;
    return say('The host did not let you in.');
  }
  if (d.type === 'game') {
    if (d.watch) return watchGame(d);
    return beginGame(d.game, { size: d.size, win: d.win, mine: d.you, players: d.players, myIndex: d.myIndex });
  }
  if (d.type === 'end') return endGameView();
  if (d.type === 'kicked') {
    kicked = true;
    return;
  }
  if (d.type === 'rematch-request') {
    if (wantRematch) return startRematch(false);
    return showRematchAsk(friendName);
  }
  if (d.type === 'rematch-declined') {
    wantRematch = false;
    el('again').classList.remove('hidden');
    return say('The host said no to a rematch.');
  }

  const hook = GAME_HOOKS[activeGame];
  if (hook && !spectating) hook.receive(d, 0);
}

const ACCOUNT = { user: 'Kerry', pass: '1234' };

function login() {
  const u = el('user').value.trim();
  const p = el('pass').value;
  if (u !== ACCOUNT.user || p !== ACCOUNT.pass) {
    el('loginMsg').textContent = 'Wrong username or password.';
    return;
  }
  sessionStorage.setItem('loggedInAs', u);
  startApp(u);
}

const joinParam = new URLSearchParams(location.search).get('join');

function startApp(name) {
  el('login').classList.add('hidden');
  showSection('home');
  if (joinParam) {
    el('nameBox').classList.remove('hidden');
    el('code').value = joinParam;
    el('hostBlock').classList.add('hidden');
    el('localBlock').classList.add('hidden');
    el('joinBtn').classList.remove('hidden');
    el('homeMsg').textContent = 'Type your name and press Join. You will wait for the host to let you in.';
  } else {
    el('name').value = name;
    el('nameBox').classList.add('hidden');
    startRoom();
    el('logoutBtn').classList.remove('hidden');
    myName = name;
    showSection('room');
    renderRoom();
  }
}

const savedUser = sessionStorage.getItem('loggedInAs');
if (joinParam) startApp('');
else if (savedUser === ACCOUNT.user) startApp(savedUser);
else el('login').classList.remove('hidden');
