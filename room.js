const el = id => document.getElementById(id);
const say = t => el('status').textContent = t;
const ROOM = 'room-';

// Each game plugs into the room through these steps.
// start(opts): begin a new game. receive(data): handle a message from the other player.
// reset(): clear for a rematch. rematchMsg: the message sent to the other player on a rematch.
const GAME_HOOKS = {};
// Each game in games.js gets the same steps: start it in the game frame, pass messages to it, and reset it.
GAMES.forEach(g => {
  if (!g.file) return;
  GAME_HOOKS[g.key] = {
    frame: g.file,
    start: opts => openGameFrame(g.file, opts),
    receive: d => frameSend({ t: 'recv', d }),
    reset: () => frameSend({ t: 'reset' }),
    rematchMsg: g.rematchMsg || null
  };
});

// Build the game buttons from games.js.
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

// Room state
let peer = null, conn = null, pending = null, pendingName = '';
let isHost = false, local = false, myName = '', friendName = '', code = '', declined = false;
let activeGame = null;

// Tic Tac Toe state
// Rock Paper Scissors state
// Shared
let over = false;

function showSection(id) {
  ['home', 'room'].forEach(s => el(s).classList.toggle('hidden', s !== id));
}


// ---------- Room: invite, join, accept ----------

// The room code and link show straight away; a friend can join with them at any time.
function startRoom() {
  isHost = true; local = false; friendName = ''; declined = false; activeGame = null;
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
  // Use the name the friend last set (rejoin keeps it), else the name typed on the join screen.
  myName = el('newName').value.trim() || el('name').value.trim() || 'Friend';
  el('newName').value = myName;
  isHost = false; local = false; friendName = ''; declined = false; activeGame = null;
  code = typed;
  showSection('room');
  el('game').classList.add('hidden');
  renderRoom();
  say('Connecting…');
  peer = new Peer();
  peer.on('open', () => {
    conn = peer.connect(ROOM + code);
    conn.on('open', () => {
      conn.send({ type: 'join', name: myName });
      say('Waiting for the host to let you in…');
    });
    conn.on('data', onData);
    conn.on('close', onFriendLeft);
    conn.on('error', e => say('Connection failed: ' + e.type));
    // If the host never answers, say so instead of staying on "Connecting…".
    const attempt = conn;
    setTimeout(() => { if (conn === attempt && !attempt.open) say('Could not reach the host. Press Join again.'); }, 10000);
  });
  peer.on('error', e => say(e.type === 'peer-unavailable' ? 'No room with that code' : 'Error: ' + e.type));
}

// Host: someone tried to join. Keep them pending until the host accepts.
function onIncoming(c) {
  // A friend is already in the room: turn this one away.
  if (conn?.open) return c.close();
  // A request is still waiting (for example, from a friend who reloaded): replace it with this one.
  if (pending) {
    const old = pending;
    pending = null;
    old.close();
  }
  pending = c;
  c.on('data', onData);
  c.on('close', () => {
    if (pending === c) {
      pending = null;
      el('ask').classList.add('hidden');
      say('Waiting for a friend to join…');
    } else if (conn === c) {
      onFriendLeft();
    }
  });
}

// A join request waits until the game on screen ends, then shows.
let pendingAsk = '';
function askToJoin(name) {
  if (activeGame) { pendingAsk = name; return; }
  pendingName = name || 'Friend';
  el('askText').textContent = pendingName + ' wants to join.';
  el('ask').classList.remove('hidden');
  showSection('room');
  el('game').classList.add('hidden');
  renderRoom();
  say('A friend wants to join.');
}

function accept() {
  const c = pending;
  if (!c) return;
  pending = null;
  el('ask').classList.add('hidden');
  conn = c;
  myName = el('name').value.trim() || 'Host';
  friendName = pendingName;
  c.send({ type: 'accepted', hostName: myName });
  renderRoom();
}

function decline() {
  const c = pending;
  if (!c) return;
  pending = null;
  el('ask').classList.add('hidden');
  c.send({ type: 'declined' });
  setTimeout(() => c.close(), 300);
  say('Waiting for a friend to join…');
}

// The host removed the friend from the room.
function kickFriend() {
  const c = conn;
  if (!c) return;
  hostKicked = true;
  c.send({ type: 'kicked' });
  setTimeout(() => c.close(), 300);
  // Update the host's screen now, so the friend is removed even if the close event is late.
  conn = null;
  friendName = '';
  activeGame = null;
  over = false;
  el('game').classList.add('hidden');
  el('ask').classList.add('hidden');
  renderRoom();
  say('Waiting for a friend to join…');
}

let kicked = false;     // this player was removed by the host
let hostKicked = false; // this host removed the friend

function onFriendLeft() {
  el('rematchAsk').classList.add('hidden');
  conn = null;
  friendName = '';
  activeGame = null;
  over = false;
  el('game').classList.add('hidden');
  if (kicked) {
    // Removed by the host: show only the message and Join again.
    el('leaveBtn').classList.add('hidden');
    el('playersBox').classList.add('hidden');
    el('rejoinBtn').classList.remove('hidden');
    return say('The host removed you from the room.');
  }
  renderRoom();
  if (declined) return say('The host did not let you in.');
  if (hostKicked) {
    hostKicked = false;
    return renderRoom();
  }
  say(isHost ? 'Friend left. Waiting for a friend to join…' : 'Host left.');
}

function rejoinKicked() {
  kicked = false;
  el('rejoinBtn').classList.add('hidden');
  el('code').value = code;
  joinRoom();
}

function renderRoom() {
  if (el('game').classList.contains('hidden')) el('homeBtn').classList.add('hidden');
  el('playersBox').classList.toggle('hidden', !isHost);
  el('nameEdit').classList.toggle('hidden', isHost || local);
  el('roomShare').classList.toggle('hidden', !(isHost && !local));
  if (local) {
    el('players').textContent = '';
    el('playersSummary').textContent = 'Players';
    el('picker').classList.add('hidden');
    return;
  }
  const pl = el('players');
  pl.innerHTML = '';
  el('playersSummary').textContent = isHost ? (friendName ? '2 players' : '1 player') + ' in the room' : '';
  el('playersSummary').classList.toggle('hidden', !isHost);
  el('playersBox').style.order = isHost ? '' : '-1';
  const lines = isHost
    ? [myName + ' (host)'].concat(friendName ? [friendName] : [])
    : [];
  lines.forEach((t, i) => {
    const d = document.createElement('div');
    d.style.cssText = 'display:flex;align-items:center;justify-content:space-between';
    const name = document.createElement('span');
    name.textContent = (isHost ? '• ' : '') + t;
    d.appendChild(name);
    if (!isHost) {
      // Friend: the name shows large in a box above the wait message.
      d.style.cssText = 'font-size:18px;font-weight:700;border:1px solid #d8dee4;border-left:4px solid #0969da;border-radius:10px;padding:12px 16px;margin-bottom:12px';
    }
    // The host can kick the friend (line 2). The host's own row has no button.
    if (isHost && !local && i === 1) {
      const k = document.createElement('button');
      k.className = 'kick';
      k.style.marginLeft = 'auto';
      k.textContent = 'Kick';
      k.onclick = kickFriend;
      d.appendChild(k);
    }
    pl.appendChild(d);
  });
  el('picker').classList.toggle('hidden', !(isHost && !activeGame));
}

// Briefly change the Share button to "Copied!" so the player knows the link is copied.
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

// ---------- Starting and ending games ----------

// Host picks a game; the guest is told which game and their symbol.
function startOnline(key) {
  // No friend in the room: play the game on this device instead.
  if (!conn?.open || !friendName) return startLocal(key, true);
  const msg = { type: 'game', game: key };
  if (key === 'ttt') {
    msg.size = 3;
    msg.win = 3;
    msg.you = Math.random() < 0.5 ? 'X' : 'O';
  }
  conn.send(msg);
  local = false; // an online game is never a one-device game
  beginGame(key, { size: msg.size, win: msg.win, mine: msg.you === 'X' ? 'O' : 'X' });
}

// fromRoom: the host is alone in the room, so the host has no Leave button.
let soloRoom = false;

function startLocal(key, fromRoom) {
  local = true; isHost = false; activeGame = null;
  soloRoom = !!fromRoom;
  showSection('room');
  renderRoom();
  beginGame(key, { size: 3, win: 3 });
}

// Games that are one file run in the game frame. The frame asks for "start" once it has loaded.
let framePending = null;

function openGameFrame(file, opts) {
  framePending = opts;
  el('gameFrame').src = file;
}

function frameSend(msg) {
  el('gameFrame').contentWindow?.postMessage(msg, '*');
}

window.addEventListener('message', e => {
  if (e.source !== el('gameFrame').contentWindow) return;
  const m = e.data || {};
  if (m.t === 'ready') return frameSend({ t: 'start', opts: framePending });
  if (m.t === 'send') { if (conn?.open) conn.send(m.d); return; }
  if (m.t === 'again') return playAgain();
  if (m.t === 'choose') return chooseGame();
});

function beginGame(key, opts) {
  activeGame = key;
  const inFrame = !!GAME_HOOKS[key]?.frame;
  opts = Object.assign({ local, canChoose: canChoose(), myName, friendName, role: isHost ? 'host' : 'guest' }, opts);
  el('gameFrameBox').classList.toggle('hidden', !inFrame);
  over = false;
  el('picker').classList.add('hidden');
  el('playersBox').classList.add('hidden');
  el('ask').classList.add('hidden');
  say(''); // no waiting or join messages while a game is on screen
  el('game').classList.remove('hidden');
  el('homeBtn').classList.toggle('hidden', !canChoose());
  if (!isHost && !soloRoom) el('leaveBtn').classList.remove('hidden');
  GAME_HOOKS[key].start(opts);
}

// The host can choose another game: in a room, or alone in the room.
function canChoose() {
  return (isHost && !local) || soloRoom;
}

function chooseGame() {
  if (soloRoom) {
    // Back from a solo game to the room's game picker.
    local = false; isHost = true; soloRoom = false; activeGame = null; over = false;
    el('game').classList.add('hidden');
    say('');
    return renderRoom();
  }
  if (conn?.open) conn.send({ type: 'end' });
  endGameView();
}

function endGameView() {
  activeGame = null;
  over = false;
  el('game').classList.add('hidden');
  renderRoom();
  say(isHost ? '' : 'Waiting for the host to pick a game…');
  if (pendingAsk) { const n = pendingAsk; pendingAsk = ''; askToJoin(n); }
}

// The host logs out: back to the login screen.
function logout() {
  sessionStorage.removeItem('loggedInAs');
  location.href = 'index.html';
}

function leaveRoom() {
  location.reload();
}

// Set when this player has asked for a rematch and is waiting for the other.
let wantRematch = false;

function playAgain() {
  // Online: either player asks. If both ask, the game restarts.
  if (local) return startRematch(false);
  if (wantRematch) return;
  if (!el('rematchAsk').classList.contains('hidden')) return acceptRematch(); // they already asked
  wantRematch = true;
  if (conn?.open) conn.send({ type: 'rematch-request' });
  el('again').classList.add('hidden');
  say('Asked your friend for a rematch…');
}

// notify: tell the other player too (false when both already agreed).
function startRematch(notify) {
  const hook = GAME_HOOKS[activeGame];
  if (!hook) return;
  hook.reset();
  if (notify && conn?.open && hook.rematchMsg) conn.send({ type: hook.rematchMsg });
}

function acceptRematch() {
  el('rematchAsk').classList.add('hidden');
  startRematch(true);
}

function declineRematch() {
  el('rematchAsk').classList.add('hidden');
  if (conn?.open) conn.send({ type: 'rematch-declined' });
  say('You said no to a rematch.');
}

// ---------- Messages ----------

// The friend changed their name. Update the list, or the pending request if not accepted yet.
function changeName() {
  const name = el('newName').value.trim();
  if (!name) return;
  myName = name;
  if (conn?.open) conn.send({ type: 'rename', name });
  el('newName').value = name;
}

function onData(d) {
  if (d.type === 'rename') {
    if (conn?.open) { friendName = d.name; renderRoom(); }
    else { pendingName = d.name; el('askText').textContent = d.name + ' wants to join.'; }
    return;
  }
  if (d.type === 'join') return askToJoin(d.name);
  if (d.type === 'accepted') {
    friendName = d.hostName;
    el('leaveBtn').classList.remove('hidden');
    renderRoom();
    return say('Waiting for the host to pick a game…');
  }
  if (d.type === 'declined') {
    declined = true;
    return say('The host did not let you in.');
  }
  if (d.type === 'game') {
    return beginGame(d.game, { size: d.size, win: d.win, mine: d.you });
  }
  if (d.type === 'end') return endGameView();
  if (d.type === 'kicked') {
    kicked = true;
    return;
  }
  if (d.type === 'rematch-request') {
    if (wantRematch) return startRematch(false); // both asked: restart
    el('rematchText').textContent = (friendName || 'Your friend') + ' wants a rematch.';
    el('rematchAsk').classList.remove('hidden');
    return;
  }
  if (d.type === 'rematch-declined') {
    wantRematch = false;
    el('again').classList.remove('hidden');
    return say('The host said no to a rematch.');
  }

  const hook = GAME_HOOKS[activeGame];
  if (hook) hook.receive(d);
}

// ---------- Start from a shared link ----------

// ---------- Log in ----------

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

// The host's name is the logged-in username. A friend types their own name and needs no login.
function startApp(name) {
  el('login').classList.add('hidden');
  showSection('home');
  if (joinParam) {
    // Friend's link: name box, Join button and the wait message only.
    el('nameBox').classList.remove('hidden');
    el('code').value = joinParam;
    el('hostBlock').classList.add('hidden');
    el('localBlock').classList.add('hidden');
    el('joinBtn').classList.remove('hidden');
    el('homeMsg').textContent = 'Type your name and press Join. You will wait for the host to let you in.';
  } else {
    // Host's page: name comes from the login.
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
