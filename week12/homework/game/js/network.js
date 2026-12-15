// network.js  (Throw Hands)
//  The HTML pop-ups (online, how to play, accessibility) and online play with PeerJS.
//  All files share the same globals (p5 global mode); index.html loads them in order.

// ============================================================
//  HTML POP-UPS (online, how to play, camera + data)
// ============================================================
function wireUI() {
  const $ = (id) => document.getElementById(id);
  ui = {
    online: $('onlineModal'), help: $('helpModal'), a11y: $('a11yModal'),
    hostBtn: $('hostBtn'), codeBox: $('codeBox'), codeText: $('codeText'), newCode: $('newCodeBtn'),
    joinInput: $('joinInput'), joinBtn: $('joinBtn'), status: $('onlineStatus'),
  };
  ui.hostBtn.onclick = startHost;
  ui.newCode.onclick = startHost;
  ui.joinBtn.onclick = startGuest;
  ui.joinInput.onkeydown = (e) => { if (e.key === 'Enter') startGuest(); };
  // help pop-up: three tabs
  const tabs = [[$('tabPlay'), $('panelPlay')], [$('tabData'), $('panelData')], [$('tabCredits'), $('panelCredits')]];
  for (const [tab] of tabs) {
    tab.onclick = () => {
      for (const [t, panel] of tabs) { t.setAttribute('aria-selected', t === tab); panel.hidden = t !== tab; }
    };
  }
  // visual options: remembered on this device when the browser allows it
  try { Object.assign(a11y, JSON.parse(localStorage.getItem('throwHandsA11y') || '{}')); } catch (e) {}
  for (const radio of document.querySelectorAll('input[name="colorMode"]')) {
    radio.checked = radio.value === a11y.color;
    radio.onchange = () => {
      a11y.color = radio.value;
      applyPalette();
      try { localStorage.setItem('throwHandsA11y', JSON.stringify(a11y)); } catch (e) {}
    };
  }
  applyPalette();
  for (const [key, id] of [['calm', 'optCalm'], ['big', 'optBig'], ['contrast', 'optContrast']]) {
    const box = $(id);
    box.checked = !!a11y[key];
    box.onchange = () => {
      a11y[key] = box.checked;
      try { localStorage.setItem('throwHandsA11y', JSON.stringify(a11y)); } catch (e) {}
    };
  }
  // every HTML button clicks too
  document.addEventListener('pointerdown', (e) => {
    if (e.target.closest && e.target.closest('button, .opt')) { initAudio(); pressSound(); }
  });
  document.querySelectorAll('[data-close]').forEach((b) => {
    b.onclick = () => { if (b.closest('#onlineModal') && !connected) resetPeer(); closeModals(); };
  });
}

function openModal(m) { closeModals(); m.classList.add('open'); }
function closeModals() { for (const m of [ui.online, ui.help, ui.a11y]) m.classList.remove('open'); }
function anyModalOpen() { return [ui.online, ui.help, ui.a11y].some((m) => m.classList.contains('open')); }

function openOnline() {
  initAudio();
  ui.codeBox.style.display = 'none';
  ui.hostBtn.style.display = 'inline-flex';
  setStatus('');
  openModal(ui.online);
}

function setStatus(msg) { ui.status.innerHTML = msg; }

// How many hand readings per second is this device getting? Phones are often slower,
// and slow tracking makes pumps harder to catch - so we loosen the rules a bit.
function checkSpeed(now) {
  if (now - lastFpsCheck < 1000) return;
  detectFps = detectCount * 1000 / (now - lastFpsCheck);
  detectCount = 0;
  lastFpsCheck = now;
  if (detectFps > 0) slowLocal = detectFps < 18;
}
function anySlow() { return slowLocal || (isOnline() && remoteSlow); }
function syncWindow() { return CFG.SYNC_WINDOW * (anySlow() ? 1.4 : 1); }
function pumpFactor() { return CFG.PUMP_FACTOR * (anySlow() ? 0.8 : 1); }

// ============================================================
//  MODES + NETWORKING (PeerJS: a free public server just introduces the two
//  browsers; after that video + data go directly computer-to-computer)
// ============================================================
function makeCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I or O (look like 1 and 0)
  let c = '';
  for (let i = 0; i < 4; i++) c += letters[floor(random(letters.length))];
  return c;
}

function getLocalStream() {
  return video && video.elt ? video.elt.srcObject : null;
}

// If a step takes too long, tell the player WHICH step is stuck instead of hanging forever
let watchdog = null;
function watch(ms, msg) {
  clearTimeout(watchdog);
  watchdog = setTimeout(() => { if (!connected) setStatus(msg); }, ms);
}
function stopWatch() { clearTimeout(watchdog); watchdog = null; }

function resetPeer() {
  stopWatch();
  if (peer) { try { peer.destroy(); } catch (e) {} }
  peer = null; conn = null; mediaCall = null; connected = false; remoteVid = null;
}

function resetPlayers() {
  for (const p of Object.values(players)) {
    clearHand(p);
    p.readyFrames = 0;   // photos stay: you calibrate once and keep them through replays
    p.score = 0; p.throwPick = null; p.lastThrow = null;
  }
}

function startLocal() {
  initAudio();
  resetPeer();
  role = 'local'; myId = 'blue'; oppId = 'red';
  roomCode = '';
  resetPlayers();
  closeModals();
  goCalibrate();
}

// ESC or MENU: leave whatever you're doing and go back home
function backToMenu() {
  if (isOnline()) setPortrait(players[oppId], null); // the opponent's photo leaves with them
  if (tourney) { // tournament photos belong to the tournament; don't keep them in the home cards
    players.blue.portrait = players.red.portrait = null;
    players.blue.portraitGray = players.red.portraitGray = null;
    tourney = null;
    applyPalette(); // corner names back to BLUE CORNER / RED CORNER
  }
  resetPeer();
  role = null; myId = 'blue'; oppId = 'red';
  roomCode = '';
  timers = []; particles = []; frozen = null; result = null; anim = null; remoteHand = null;
  resetPlayers();
  banner.text = '';
  state = 'LOBBY';
  closeModals();
}

function startHost() {
  initAudio();
  if (!getLocalStream()) return setStatus('Camera not ready yet. Allow camera access first.');
  resetPeer();
  role = 'host'; myId = 'red'; oppId = 'blue';
  adoptPortrait();
  roomCode = makeCode();
  ui.hostBtn.style.display = 'none';
  ui.codeBox.style.display = 'flex';
  ui.codeText.textContent = '····';
  setStatus('Step 1/2: reaching the matchmaking server...');
  watch(12000, "Step 1 is stuck: can't reach the PeerJS matchmaking server. It may be busy. Wait a minute and press the refresh button, or try another network.");
  peer = new Peer(CFG.ROOM_PREFIX + roomCode);

  peer.on('open', () => {
    stopWatch();
    ui.codeText.textContent = roomCode;
    setStatus("Send this code to your opponent. You're the <b>red corner</b>.");
  });
  peer.on('connection', (c) => {
    if (conn && conn.open) { c.close(); return; } // room's full
    conn = c;
    setStatus('Step 2/2: opponent found! Linking your computers...');
    watch(15000, "Step 2 is stuck: your opponent found the room, but your networks won't link directly. Try a phone hotspot on one side (school and work wifi often block this).");
    wireConn();
  });
  peer.on('call', (c) => {
    mediaCall = c;
    c.answer(getLocalStream());
    c.on('stream', setRemoteStream);
  });
  peer.on('error', (e) => {
    if (e.type === 'unavailable-id') { startHost(); return; } // code taken, roll a new one
    stopWatch();
    setStatus('Connection error: ' + e.type + '. Press the refresh button to try again.');
  });
}

function startGuest() {
  initAudio();
  if (!getLocalStream()) return setStatus('Camera not ready yet. Allow camera access first.');
  const code = ui.joinInput.value.trim().toUpperCase();
  if (code.length !== 4) return setStatus('Type the 4-letter room code first.');
  resetPeer();
  role = 'guest'; myId = 'blue'; oppId = 'red';
  adoptPortrait();
  ui.codeBox.style.display = 'none';
  ui.hostBtn.style.display = 'inline-flex';
  roomCode = code;
  setStatus('Step 1/2: reaching the matchmaking server...');
  watch(12000, "Step 1 is stuck: can't reach the PeerJS matchmaking server. It may be busy. Wait a minute and press GO again, or try another network.");
  peer = new Peer();

  peer.on('open', () => {
    setStatus(`Step 2/2: knocking on room ${code}...`);
    watch(15000, `Step 2 is stuck: room ${code} exists but your networks won't link directly. Try a phone hotspot on one side (school and work wifi often block this), or have the host make a new code.`);
    const hostId = CFG.ROOM_PREFIX + code;
    conn = peer.connect(hostId, { reliable: true });
    wireConn();
    mediaCall = peer.call(hostId, getLocalStream());
    mediaCall.on('stream', setRemoteStream);
  });
  peer.on('error', (e) => {
    stopWatch();
    setStatus(e.type === 'peer-unavailable' ? `No room called ${code}. Check the code?` : 'Connection error: ' + e.type);
  });
}

function wireConn() {
  conn.on('open', () => {
    stopWatch();
    connected = true;
    resetPlayers();
    closeModals();
    sendPortrait(myId);
    if (tourney) { tourney.online = true; tourney.netRole = role; }
    if (isHost()) { if (tourney) tSync(); else goCalibrate(); }
    else if (tourney) send({ t: 'twant' }); // the guest picked TOURNAMENT: ask the host to switch
  });
  conn.on('data', onData);
  conn.on('close', onDisconnect);
  conn.on('error', onDisconnect);
}

function onDisconnect() {
  if (!connected || !(isOnline() || (tourney && tourney.online))) return; // we hung up on purpose, or never connected
  const wasTourney = !!tourney;
  backToMenu();
  openOnline();
  setStatus(wasTourney ? 'The other computer left the tournament. Host or join a new one.' : 'Your opponent left the ring. Host or join a new fight.');
}

function setRemoteStream(stream) {
  const v = document.createElement('video');
  v.autoplay = true;
  v.playsInline = true;
  v.muted = true;
  v.srcObject = stream;
  v.play().catch(() => {});
  remoteVid = v;
}

function send(obj) {
  if (conn && conn.open) conn.send(obj);
}

function onData(d) {
  if (!d || !d.t) return;
  if (T_MSGS.includes(d.t)) { onTourneyMsg(d); return; }
  if (d.t === 'portrait') { receivePortrait(d); return; }
  if (isHost()) {
    if (d.t === 'hand') { remoteHand = { pts: d.pts, g: d.g, at: millis() }; remoteSlow = !!d.slow; }
    if (d.t === 'key') handleKey(d.key);
    if (d.t === 'replay' && state === 'MATCH_OVER') replay();
  } else if (d.t === 'state' && role === 'guest') {
    applyState(d);
  }
}

// ---- guest -> host: my hand, ~60 times a second (tiny: 42 numbers) ----
function sendHand() {
  const p = players[myId];
  send({ t: 'hand', pts: packPts(p.pts), g: p.gesture, slow: slowLocal });
}

function packPts(pts) {
  return pts ? pts.map((q) => [Math.round(q.x), Math.round(q.y)]) : null;
}
function unpackPts(arr) {
  return arr ? arr.map(([x, y]) => ({ x, y })) : null;
}

// ---- host -> guest: everything the guest needs to draw the same game ----
function sendState(now) {
  const R = players.red, B = players.blue;
  send({
    t: 'state',
    now,
    state, roundNum, beatCount, rounds, ss: stateStart,
    scores: [R.score, B.score],
    picks: [R.throwPick, B.throwPick],
    last: [R.lastThrow, B.lastThrow],
    pump: [R.pump.time, B.pump.time],
    banner, hint,
    result: result ? { w: result.winner.id, weapon: result.weapon, target: result.target } : null,
    animId: anim ? anim.id : null,
    chaseId: chase ? chase.id : null,
    hand: { pts: packPts(players[myId].pts), g: players[myId].gesture },
    ev: outEvents,
  });
  outEvents = [];
}

function applyState(d) {
  clockOffset = millis() - d.now; // convert host times into our own clock
  state = d.state;
  stateStart = d.ss + clockOffset;
  roundNum = d.roundNum;
  beatCount = d.beatCount;
  rounds = d.rounds;
  const R = players.red, B = players.blue;
  R.score = d.scores[0]; B.score = d.scores[1];
  R.throwPick = d.picks[0]; B.throwPick = d.picks[1];
  R.lastThrow = d.last[0]; B.lastThrow = d.last[1];
  R.pump.time = d.pump[0] + clockOffset;
  B.pump.time = d.pump[1] + clockOffset;
  banner = { ...d.banner, t: d.banner.t + clockOffset };
  hint = { ...d.hint, t: d.hint.t + clockOffset };

  if (d.result) {
    const w = players[d.result.w];
    result = { winner: w, loser: other(w), weapon: d.result.weapon, target: d.result.target };
  } else {
    result = null; frozen = null;
  }
  if (!d.animId) anim = null;
  if (!d.chaseId) chase = null;

  // the host's hand
  const opp = players[oppId];
  if (!(frozen && result && result.loser === opp)) {
    if (d.hand.pts) setHand(opp, unpackPts(d.hand.pts), d.hand.g, millis());
    else clearHand(opp);
  }

  for (const e of d.ev) runEvent(e);
}

// One-shot effects. On the host, fx() plays it AND queues it for the guest.
function fx(n, v) {
  runEvent({ n, v });
  if (isHost()) outEvents.push({ n, v });
}

function runEvent(e) {
  switch (e.n) {
    case 'tick': tick(); break;
    case 'shoot': shootSound(); break;
    case 'bell': bell(); break;
    case 'ding3': dingDingDing(); break;
    case 'swoosh': swoosh(); break;
    case 'flash': if (!a11y.calm) flashAlpha = 255; break;
    case 'shake': if (!a11y.calm) shakeAmt = e.v; break;
    case 'snapshot': wantSnapshot = true; break;
    case 'anim': if (!isHost()) anim = { ...e.v, start: e.v.start + clockOffset }; break;
    case 'chase': if (!isHost()) chase = { ...e.v, start: e.v.start + clockOffset }; break;
  }
}
