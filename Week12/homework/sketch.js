// ============================================================
//  ROCK PAPER SCISSORS: FIGHT NIGHT
//  Two ways to play:
//   LOCAL  - two players, ONE computer + webcam. Red = left half, Blue = right half.
//   ONLINE - two computers, two webcams.
//     ONLINE: HOST gets a 4-letter room code   -> RED corner (left)
//     ONLINE: JOIN types that code             -> BLUE corner (right)
//     Each computer tracks its OWN hand and shares video + hand data peer-to-peer
//     (PeerJS). The host's computer runs the game rules and keeps the guest in sync.
//
//  1. Both players make a fist.
//  2. Pump your fists TOGETHER: ROCK... PAPER... SCISSORS...
//  3. SHOOT! -> throw rock, paper, or scissors.
//  4. Loser freezes. Winner's hand becomes their weapon - reach across and hit them!
//  5. First to 3 round wins (best of 5) takes the belt.
//
//  Libraries: p5.js 1.x + ml5.js 1.x (handPose) + PeerJS
//  Keys:  D = toggle hand skeleton     SPACE = fake a beat (testing)
//         A = force the attack         R = restart match
//         ESC = back to the menu
// ============================================================

// ---------- TUNING KNOBS (play with these!) ----------
const CFG = {
  W: 1280,               // ONLINE: two 640x480 camera feeds side by side
  H: 480,
  LOCAL_W: 960,          // LOCAL: one camera, split down the middle
  LOCAL_H: 720,
  PUMP_FACTOR: 0.55,     // how far a fist must drop (in "hand sizes") to count as a pump
  SYNC_WINDOW: 500,      // ms - both pumps must land within this (a bit looser online for lag)
  BEAT_TIMEOUT: 2500,    // ms - pause too long and the count resets
  FIST_HOLD_FRAMES: 12,  // frames both fists must be held to start a round
  READ_DELAY: 150,       // ms after SHOOT before we start reading throws
  READ_MS: 700,          // ms we read throws for (majority vote smooths out jitter)
  MIN_VOTES: 4,          // frames a throw must be seen to count
  TOUCH_FACTOR: 1.3,     // how close (in hand sizes) the winner must get to the frozen hand to hit it
  ATTACK_TIMEOUT: 12000, // auto-attack if the winner never goes for it
  ROUNDS_TO_WIN: 3,      // best of 5
  ANIM_MS: 1700,         // length of the attack animation
  BEND_DEG: 60,          // a finger bent more than this (degrees) counts as curled
  SMOOTH_FRAMES: 6,      // gesture = most common reading over this many frames
  ROOM_PREFIX: 'rps-fight-night-v1-', // keeps our room codes from colliding with other PeerJS apps
};

// ---------- GLOBALS ----------
let video, handPose;
let localHands = [];
let state = 'LOBBY';
let stateStart = 0;
let showDebug = true;
// (on phones there's no D key, so the skeleton stays on - tap MENU to leave)

let roundNum = 1;
let beatCount = 0;
let beatTimes = [];
let shootAt = 0;
let fistFrames = 0;

let banner = { text: '', sub: '', rgb: [255, 255, 255], t: 0, dur: 0 };
let hint = { text: '', t: -9999 };
let flashAlpha = 0;
let shakeAmt = 0;
let timers = [];
let particles = [];

let result = null;     // { winner, loser, weapon, target }
let frozen = null;     // still frame of the loser's half
let wantSnapshot = false;
let anim = null;
let animCounter = 0;
let ROCK_PTS = [];

// ---------- NETWORK ----------
let role = null;       // 'local', 'host' or 'guest'
let myId = 'red';      // which corner this computer controls
let oppId = 'blue';
let peer = null, conn = null, mediaCall = null;
let remoteVid = null;  // <video> element showing the opponent
let connected = false;
let roomCode = '';
let remoteHand = null; // latest hand packet from the guest (host only)
let outEvents = [];    // sounds/effects the host tells the guest to play
let clockOffset = 0;   // guest's millis() minus host's millis()
let lobby, localBtn, hostBtn, codeInput, joinBtn, statusP, menuBtn;

// ---------- SLOW-DEVICE HELP (phones) ----------
let detectCount = 0, detectFps = 30, lastFpsCheck = 0;
let slowLocal = false, remoteSlow = false;

const WORDS = ['ROCK...', 'PAPER...', 'SCISSORS...'];
const BEATS = { rock: 'scissors', paper: 'rock', scissors: 'paper' }; // key beats value
const EMOJI = { rock: '✊', paper: '✋', scissors: '✌️' };
const HAND_LINKS = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
];

const players = {
  red: makePlayer('red', 'RED CORNER', [235, 45, 55], 'left'),
  blue: makePlayer('blue', 'BLUE CORNER', [45, 120, 245], 'right'),
};

function makePlayer(id, label, rgb, side) {
  return {
    id, label, rgb, side,
    pts: null, center: null, size: 0, gesture: null, lastSeen: 0,
    pump: { state: 'top', topY: null, bottomY: null, time: -9999, fresh: false },
    gHist: [],
    votes: { rock: 0, paper: 0, scissors: 0 },
    throwPick: null,
    score: 0,
  };
}

function other(p) { return p === players.red ? players.blue : players.red; }
function isHost() { return role === 'host'; }                       // online host
function runsGame() { return role === 'local' || role === 'host'; }  // this computer runs the rules
function isOnline() { return role === 'host' || role === 'guest'; }
function HALF() { return width / 2; }

// ============================================================
//  P5 LIFECYCLE
// ============================================================
function preload() {
  handPose = ml5.handPose({ maxHands: 2, flipped: false }); // 2 for LOCAL mode
}

function setup() {
  createCanvas(CFG.W, CFG.H);
  video = createCapture(VIDEO);
  video.size(640, 480);
  video.hide();
  handPose.detectStart(video, (res) => { localHands = res; detectCount++; });
  textFont('Impact, Haettenschweiler, "Arial Narrow Bold", sans-serif');
  strokeJoin(ROUND);
  for (let i = 0; i < 11; i++) {
    const ang = (i / 11) * TWO_PI;
    ROCK_PTS.push({ x: cos(ang) * 95 * random(0.8, 1.08), y: sin(ang) * 95 * random(0.8, 1.08) });
  }
  buildLobby();
}

function draw() {
  background(0);
  const now = millis();
  checkSpeed(now);

  if (role === 'local') updateLocalModeHands(now);
  else updateLocalHand(now);
  if (isHost()) applyRemoteHand(now);

  push();
  if (shakeAmt > 0.5) translate(random(-shakeAmt, shakeAmt), random(-shakeAmt, shakeAmt));
  shakeAmt *= 0.88;

  drawVideos();
  if (runsGame() && (connected || role === 'local')) updateGame(now);
  if (wantSnapshot && result) { takeSnapshot(); wantSnapshot = false; }
  drawCornerTint();
  drawLoserPanel(now);
  drawHands(now);
  pop();

  if (state === 'MATCH_OVER') confettiTick();
  drawParticles();
  drawThrows();
  drawHUD(now);
  drawBanner(now);
  drawFlash();
  if (state === 'LOBBY') drawTitle();

  if (connected) {
    if (isHost()) sendState(now);
    else sendHand();
  }
}

function mousePressed() {
  initAudio();
  if (state !== 'MATCH_OVER') return;
  if (runsGame()) restartMatch();
  else send({ t: 'click' });
}

function keyPressed() {
  initAudio();
  if (key === 'd' || key === 'D') { showDebug = !showDebug; return false; }
  if (keyCode === ESCAPE) { backToMenu(); return false; }
  if (role === 'local') handleKey(key);
  else if (!connected) return;
  else if (isHost()) handleKey(key);
  else send({ t: 'key', key });
  if (key === ' ') return false; // stop space from scrolling the page
}

// Game keys only run on the host (the guest forwards them)
function handleKey(k) {
  if (k === 'r' || k === 'R') restartMatch();
  if ((k === 'a' || k === 'A') && state === 'ATTACK_PROMPT') startAttack();
  if (k === ' ') {
    if (state === 'MATCH_OVER') restartMatch();
    else if (state === 'READY') setState('COUNTDOWN');
    else if (state === 'COUNTDOWN') doBeat(millis());
  }
}

// ============================================================
//  LOBBY + NETWORKING (PeerJS: free public server just introduces the two
//  browsers; after that video + data go directly computer-to-computer)
// ============================================================
function buildLobby() {
  lobby = createDiv().id('lobby');
  localBtn = createButton('LOCAL').parent(lobby).id('localBtn').mousePressed(startLocal);
  createSpan('2 players, 1 camera').parent(lobby).class('note');
  createSpan('|').parent(lobby).class('divider');
  hostBtn = createButton('ONLINE: HOST').parent(lobby).id('hostBtn').mousePressed(startHost);
  createSpan('or').parent(lobby).class('note');
  codeInput = createInput('').parent(lobby).attribute('placeholder', 'CODE').attribute('maxlength', '4');
  joinBtn = createButton('ONLINE: JOIN').parent(lobby).id('joinBtn').mousePressed(startGuest);
  statusP = createP('Allow camera access, then pick LOCAL or ONLINE.').parent(lobby).id('status');
  // on-screen replacement for the ESC key (phones don't have one)
  menuBtn = createButton('☰ MENU').id('menuBtn').mousePressed(backToMenu);
  showLobby(true);
}

function setStatus(msg) { statusP.html(msg); }

function showLobby(on) {
  if (on) { lobby.show(); menuBtn.hide(); } else { lobby.hide(); menuBtn.show(); }
  document.body.classList.toggle('in-lobby', on);
}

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

function setCanvasFor(mode) {
  const w = mode === 'local' ? CFG.LOCAL_W : CFG.W;
  const h = mode === 'local' ? CFG.LOCAL_H : CFG.H;
  if (width !== w || height !== h) resizeCanvas(w, h);
}

function startLocal() {
  initAudio();
  resetPeer();
  role = 'local'; myId = 'red'; oppId = 'blue';
  roomCode = '';
  clearHand(players.red); clearHand(players.blue);
  setCanvasFor('local');
  showLobby(false);
  restartMatch();
}

// ESC: leave whatever you're doing and go back to the start screen
function backToMenu() {
  resetPeer();
  role = null; myId = 'red'; oppId = 'blue';
  roomCode = '';
  timers = []; particles = []; frozen = null; result = null; anim = null; remoteHand = null;
  clearHand(players.red); clearHand(players.blue);
  banner.text = '';
  state = 'LOBBY';
  setCanvasFor('online');
  showLobby(true);
  setStatus('Pick LOCAL or ONLINE.');
}

function startHost() {
  initAudio();
  if (!getLocalStream()) return setStatus('Camera not ready yet - allow camera access first.');
  resetPeer();
  setCanvasFor('online');
  role = 'host'; myId = 'red'; oppId = 'blue';
  roomCode = makeCode();
  setStatus('Step 1/2: reaching the matchmaking server...');
  watch(12000, "Step 1 is stuck: can't reach the PeerJS matchmaking server. It may be busy - wait a minute and click ONLINE: HOST again, or try another network.");
  peer = new Peer(CFG.ROOM_PREFIX + roomCode);

  peer.on('open', () => {
    stopWatch();
    setStatus(`Room code: <b>${roomCode}</b> - send it to your opponent. Waiting for them to join...`);
  });
  peer.on('connection', (c) => {
    if (conn && conn.open) { c.close(); return; } // room's full
    conn = c;
    setStatus('Step 2/2: opponent found! Linking your computers...');
    watch(15000, "Step 2 is stuck: your opponent found the room, but your networks won't link directly. Try a phone hotspot on one side (school/work wifi often blocks this).");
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
    setStatus('Connection error: ' + e.type + '. Click ONLINE: HOST to try again.');
  });
}

function startGuest() {
  initAudio();
  if (!getLocalStream()) return setStatus('Camera not ready yet - allow camera access first.');
  const code = codeInput.value().trim().toUpperCase();
  if (code.length !== 4) return setStatus('Type the 4-letter room code first.');
  resetPeer();
  setCanvasFor('online');
  role = 'guest'; myId = 'blue'; oppId = 'red';
  clearHand(players.red);
  roomCode = code;
  setStatus('Step 1/2: reaching the matchmaking server...');
  watch(12000, "Step 1 is stuck: can't reach the PeerJS matchmaking server. It may be busy - wait a minute and try JOIN again, or try another network.");
  peer = new Peer();

  peer.on('open', () => {
    setStatus(`Step 2/2: knocking on room ${code}...`);
    watch(15000, `Step 2 is stuck: room ${code} exists but your networks won't link directly. Try a phone hotspot on one side (school/work wifi often blocks this), or have the host make a new room.`);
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
    showLobby(false);
    if (isHost()) restartMatch();
  });
  conn.on('data', onData);
  conn.on('close', onDisconnect);
  conn.on('error', onDisconnect);
}

function onDisconnect() {
  if (!connected || !isOnline()) return; // we hung up on purpose, or never connected
  connected = false;
  timers = []; frozen = null; result = null; anim = null; remoteHand = null;
  clearHand(players[oppId]);
  state = 'LOBBY';
  banner.text = '';
  showLobby(true);
  setStatus('Your opponent left the ring. Host or join a new fight.');
  if (mediaCall) { try { mediaCall.close(); } catch (e) {} }
  remoteVid = null;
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
  if (isHost()) {
    if (d.t === 'hand') { remoteHand = { pts: d.pts, g: d.g, at: millis() }; remoteSlow = !!d.slow; }
    if (d.t === 'key') handleKey(d.key);
    if (d.t === 'click' && state === 'MATCH_OVER') restartMatch();
  } else if (d.t === 'state') {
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
    state, roundNum, beatCount,
    scores: [R.score, B.score],
    picks: [R.throwPick, B.throwPick],
    pump: [R.pump.time, B.pump.time],
    banner, hint,
    result: result ? { w: result.winner.id, weapon: result.weapon, target: result.target } : null,
    animId: anim ? anim.id : null,
    hand: { pts: packPts(players[myId].pts), g: players[myId].gesture },
    ev: outEvents,
  });
  outEvents = [];
}

function applyState(d) {
  clockOffset = millis() - d.now; // convert host times into our own clock
  state = d.state;
  roundNum = d.roundNum;
  beatCount = d.beatCount;
  players.red.score = d.scores[0];
  players.blue.score = d.scores[1];
  players.red.throwPick = d.picks[0];
  players.blue.throwPick = d.picks[1];
  players.red.pump.time = d.pump[0] + clockOffset;
  players.blue.pump.time = d.pump[1] + clockOffset;
  banner = { ...d.banner, t: d.banner.t + clockOffset };
  hint = { ...d.hint, t: d.hint.t + clockOffset };

  if (d.result) {
    const w = players[d.result.w];
    result = { winner: w, loser: other(w), weapon: d.result.weapon, target: d.result.target };
  } else {
    result = null; frozen = null;
  }
  if (!d.animId) anim = null;

  // the host's hand
  const opp = players[oppId];
  if (d.hand.pts) setHand(opp, unpackPts(d.hand.pts), d.hand.g, millis());
  else clearHand(opp);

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
    case 'flash': flashAlpha = 255; break;
    case 'shake': shakeAmt = e.v; break;
    case 'snapshot': wantSnapshot = true; break;
    case 'anim': if (!isHost()) anim = { ...e.v, start: e.v.start + clockOffset }; break;
  }
}

// ============================================================
//  HAND TRACKING
// ============================================================
function updateLocalHand(now) {
  const p = players[myId];
  if (frozen && result && result.loser === p) return; // you're frozen, sorry
  // biggest confident hand = the player closest to the camera
  let h = null;
  for (const x of localHands) {
    if ((x.confidence ?? 1) < 0.5) continue;
    if (!h || handBox(x) > handBox(h)) h = x;
  }
  if (!h) {
    if (now - p.lastSeen > 250) clearHand(p);
    return;
  }
  const vw = video.width || 640, vh = video.height || 480;
  const x0 = p.side === 'left' ? 0 : HALF();
  // mirror x and fit your camera into your half of the screen
  let pts = h.keypoints.map((k) => ({ x: x0 + (vw - k.x) * (HALF() / vw), y: k.y * (height / vh) }));

  // Winner gets to roam: moving across YOUR camera moves you across the WHOLE ring,
  // so you can reach over and hit the frozen hand.
  if (fightIsOn() && result.winner === p) {
    const c = handCenter(pts);
    const u = (c.x - x0) / HALF();  // 0..1 across your own camera
    const dx = u * width - c.x;
    pts = pts.map((q) => ({ x: q.x + dx, y: q.y }));
  }
  setHand(p, pts, smoothGesture(p, classifyHand(h)), now);
}

// LOCAL mode: one camera sees both players. Left half = RED, right half = BLUE.
function updateLocalModeHands(now) {
  const vw = video.width || 640, vh = video.height || 480;
  const found = { red: null, blue: null };
  const candidates = [];

  for (const h of localHands) {
    if ((h.confidence ?? 1) < 0.5) continue;
    const pts = h.keypoints.map((k) => ({ x: width - k.x * (width / vw), y: k.y * (height / vh) }));
    const c = handCenter(pts);
    const size = dist(pts[0].x, pts[0].y, pts[9].x, pts[9].y);
    const side = c.x < width / 2 ? 'red' : 'blue';
    const f = { pts, c, size, h };
    candidates.push(f);
    if (!found[side] || size > found[side].size) found[side] = f;
  }

  // during the attack, the winner can walk their hand anywhere - follow the hand
  // closest to where the winner's hand just was
  if (fightIsOn()) {
    const w = result.winner;
    const ref = w.center || { x: w.side === 'left' ? width / 4 : (width * 3) / 4, y: height / 2 };
    let best = null, bestD = Infinity;
    for (const f of candidates) {
      const d = dist(f.c.x, f.c.y, ref.x, ref.y);
      if (d < bestD) { best = f; bestD = d; }
    }
    found[w.id] = best;
    found[result.loser.id] = null;
  }

  for (const id of ['red', 'blue']) {
    const p = players[id];
    const f = found[id];
    if (f) setHand(p, f.pts, smoothGesture(p, classifyHand(f.h)), now);
    else if (now - p.lastSeen > 250) clearHand(p);
  }
}

function applyRemoteHand(now) {
  const p = players[oppId];
  if (frozen && result && result.loser === p) return;
  if (remoteHand && remoteHand.pts && now - remoteHand.at < 400) {
    setHand(p, unpackPts(remoteHand.pts), remoteHand.g, now);
  } else if (now - p.lastSeen > 250) {
    clearHand(p);
  }
}

function handBox(h) {
  const k = h.keypoints;
  return dist(k[0].x, k[0].y, k[9].x, k[9].y);
}

function setHand(p, pts, gesture, now) {
  p.pts = pts;
  p.center = handCenter(pts);
  p.size = dist(pts[0].x, pts[0].y, pts[9].x, pts[9].y); // wrist -> middle knuckle
  p.gesture = gesture;
  p.lastSeen = now;
}

function clearHand(p) {
  p.pts = null; p.center = null; p.gesture = null; p.gHist = [];
}

function confettiTick() {
  if (frameCount % 2 !== 0 || !result) return;
  const w = result.winner;
  spawn(random(width), -10, 3, {
    spd: 2, g: 0.12, life: 160, size: [6, 12], rect: true,
    cols: [w.rgb, [255, 215, 0], [255, 255, 255]],
  });
}

function fightIsOn() {
  return frozen && result && ['ATTACK_PROMPT', 'ATTACK', 'WAIT'].includes(state);
}

function handCenter(pts) {
  const ids = [0, 5, 9, 13, 17];
  let x = 0, y = 0;
  for (const i of ids) { x += pts[i].x; y += pts[i].y; }
  return { x: x / ids.length, y: y / ids.length };
}

// ---------- GESTURE DETECTION ----------
// For each finger we measure how much it BENDS at its middle joint, using ml5's 3D
// keypoints. A bend is the same whether the camera sees your palm, the back of
// your hand, or your hand sideways - so an open hand seen from the back no longer
// looks like a fist. (Falls back to 2D if 3D points aren't available.)
function classifyHand(h) {
  const use3D = h.keypoints3D && h.keypoints3D.length === 21;
  const P = use3D ? h.keypoints3D : h.keypoints;
  const fingers = [[5, 6, 8], [9, 10, 12], [13, 14, 16], [17, 18, 20]]; // [knuckle, middle joint, tip]
  const ext = fingers.map(([m, j, t]) => bendAngle(P[m], P[j], P[t]) < CFG.BEND_DEG);
  const n = ext.filter(Boolean).length;
  if (ext[0] && ext[1] && !ext[2] && !ext[3]) return 'scissors';
  if (n >= 3) return 'paper';
  if (n <= 1) return 'rock';
  return null;
}

// angle (degrees) between knuckle->joint and joint->tip. Straight finger ~0, curled ~90+
function bendAngle(a, b, c) {
  const v1 = [b.x - a.x, b.y - a.y, (b.z || 0) - (a.z || 0)];
  const v2 = [c.x - b.x, c.y - b.y, (c.z || 0) - (b.z || 0)];
  const dot = v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2];
  const m1 = Math.hypot(...v1), m2 = Math.hypot(...v2);
  if (m1 === 0 || m2 === 0) return 0;
  return degrees(Math.acos(constrain(dot / (m1 * m2), -1, 1)));
}

// Majority vote over the last few frames so one glitchy frame can't flip your throw
function smoothGesture(p, g) {
  p.gHist.push(g);
  if (p.gHist.length > CFG.SMOOTH_FRAMES) p.gHist.shift();
  const counts = {};
  for (const x of p.gHist) if (x) counts[x] = (counts[x] || 0) + 1;
  let best = null, bestN = 0;
  for (const k in counts) if (counts[k] > bestN) { best = k; bestN = counts[k]; }
  return bestN >= Math.ceil(CFG.SMOOTH_FRAMES / 2) ? best : null;
}

// Detects one "pump" = the fist drops by a chunk, then has to come back up before the next one.
function updatePump(p, now) {
  const pu = p.pump;
  if (!p.center) { pu.state = 'top'; pu.topY = null; return; }
  const y = p.center.y;
  const D = p.size * pumpFactor();
  if (pu.state === 'top') {
    if (pu.topY === null || y < pu.topY) pu.topY = y;
    if (y > pu.topY + D) {
      pu.state = 'bottom'; pu.bottomY = y; pu.time = now; pu.fresh = true;
    }
  } else {
    if (y > pu.bottomY) pu.bottomY = y;
    if (y < pu.bottomY - D) { pu.state = 'top'; pu.topY = y; }
  }
}

function resetPumps() {
  for (const p of Object.values(players)) {
    p.pump = { state: 'top', topY: null, bottomY: null, time: -9999, fresh: false };
  }
}


// ============================================================
//  GAME STATE MACHINE
// ============================================================
function later(ms, fn) { timers.push({ at: millis() + ms, fn }); }

function setState(s) {
  state = s;
  stateStart = millis();

  if (s === 'INTRO') {
    showBanner('IN THE RED CORNER...', 'left side of the ring', players.red.rgb, 1700);
    later(1800, () => showBanner('...AND IN THE BLUE CORNER!', 'right side of the ring', players.blue.rgb, 1700));
    later(3600, () => { fx('bell'); showBanner('FIGHT!', 'best of 5', [255, 215, 0], 1200); });
    later(4800, () => setState('READY'));
  }
  if (s === 'READY') {
    fistFrames = 0;
    frozen = null; result = null; anim = null;
    players.red.throwPick = players.blue.throwPick = null;
  }
  if (s === 'COUNTDOWN') {
    beatCount = 0; beatTimes = [];
    resetPumps();
  }
  if (s === 'READING') {
    for (const p of Object.values(players)) p.votes = { rock: 0, paper: 0, scissors: 0 };
  }
}

function updateGame(now) {
  // run any scheduled callbacks
  for (let i = timers.length - 1; i >= 0; i--) {
    if (now >= timers[i].at) { const fn = timers[i].fn; timers.splice(i, 1); fn(); }
  }

  const R = players.red, B = players.blue;

  switch (state) {
    case 'READY': {
      const both = R.gesture === 'rock' && B.gesture === 'rock';
      fistFrames = both ? fistFrames + 1 : 0;
      if (fistFrames >= CFG.FIST_HOLD_FRAMES) setState('COUNTDOWN');
      break;
    }

    case 'COUNTDOWN': {
      updatePump(R, now);
      updatePump(B, now);
      if (R.pump.fresh && B.pump.fresh && abs(R.pump.time - B.pump.time) <= syncWindow()) {
        R.pump.fresh = B.pump.fresh = false;
        doBeat(now);
      }
      for (const p of [R, B]) {
        if (p.pump.fresh && now - p.pump.time > syncWindow()) {
          p.pump.fresh = false;
          setHint('Stay in sync!');
        }
      }
      if (beatCount > 0 && now - beatTimes[beatTimes.length - 1] > CFG.BEAT_TIMEOUT) {
        beatCount = 0; beatTimes = [];
        setHint('Lost the rhythm - start again');
      }
      break;
    }

    case 'SHOOT_WAIT':
      if (now >= shootAt) {
        fx('flash');
        fx('shake', 8);
        fx('shoot');
        showBanner('SHOOT!', '', [255, 215, 0], 700);
        setState('READING');
      }
      break;

    case 'READING': {
      const el = now - stateStart;
      if (el > CFG.READ_DELAY) {
        for (const p of [R, B]) if (p.gesture) p.votes[p.gesture]++;
      }
      if (el > CFG.READ_DELAY + CFG.READ_MS) resolveThrows();
      break;
    }

    case 'ATTACK_PROMPT': {
      // the winner has to physically reach over and touch the frozen hand
      const w = result.winner;
      const target = result.target;
      const el = now - stateStart;
      if (el > 400 && w.center) {
        const reach = (w.size + target.size) * CFG.TOUCH_FACTOR * 0.5;
        if (dist(w.center.x, w.center.y, target.x, target.y) < reach) startAttack();
      }
      if (state === 'ATTACK_PROMPT' && el > CFG.ATTACK_TIMEOUT) startAttack();
      break;
    }

    case 'ATTACK':
      if (now - anim.start > anim.dur + 300) finishAttack();
      break;
  }
}

function doBeat(now) {
  if (beatCount >= 3) return;
  beatTimes.push(now);
  beatCount++;
  fx('tick');
  showBanner(WORDS[beatCount - 1], '', [255, 255, 255], 650);
  if (beatCount === 3) {
    // SHOOT lands one beat later, at whatever tempo the players set
    let gap = beatTimes.length === 3 ? (beatTimes[2] - beatTimes[0]) / 2 : 550;
    gap = constrain(gap, 300, 900);
    shootAt = now + gap;
    setState('SHOOT_WAIT');
  }
}

function topVote(p) {
  let best = null, bestN = 0;
  for (const g of ['rock', 'paper', 'scissors']) {
    if (p.votes[g] > bestN) { best = g; bestN = p.votes[g]; }
  }
  return bestN >= CFG.MIN_VOTES ? best : null;
}

function resolveThrows() {
  const R = players.red, B = players.blue;
  const r = topVote(R), b = topVote(B);

  if (!r || !b) {
    const who = !r && !b ? 'either hand' : !r ? 'RED' : 'BLUE';
    showBanner("DIDN'T CATCH THAT", `couldn't read ${who} - hold your throw after SHOOT`, [255, 255, 255], 1700);
    setState('WAIT');
    later(1800, () => setState('READY'));
    return;
  }

  R.throwPick = r;
  B.throwPick = b;

  if (r === b) {
    showBanner('DRAW!', `both threw ${r} - go again`, [255, 255, 255], 1700);
    setState('WAIT');
    later(1800, () => setState('READY'));
    return;
  }

  const winner = BEATS[r] === b ? R : B;
  const loser = other(winner);
  // remember where the loser's hand was frozen - that's the target
  const target = loser.center
    ? { x: Math.round(loser.center.x), y: Math.round(loser.center.y), size: Math.round(loser.size) }
    : { x: (loser.side === 'left' ? 0 : HALF()) + HALF() / 2, y: height / 2, size: 90 };
  result = { winner, loser, weapon: winner.throwPick, target };
  fx('snapshot'); // both computers freeze the loser at the same moment
  showBanner(`${winner.id.toUpperCase()} WINS THE THROW`, `${winner.throwPick} beats ${loser.throwPick}`, winner.rgb, 1600);
  setState('ATTACK_PROMPT');
}

function takeSnapshot() {
  const L = result.loser;
  const x = L.side === 'left' ? 0 : width / 2;
  const w = width / 2;

  // 1) grab the loser's half and make it a gray still frame
  frozen = get(x, 0, w, height);
  frozen.filter(GRAY);
  // 2) paint their throw (rock / paper / scissors) over their hand, then grab it again
  image(frozen, x, 0, w, height);
  drawWeapon(L.throwPick, result.target.x, result.target.y, result.target.size, L.rgb, -HALF_PI, 0.6);
  frozen = get(x, 0, w, height);
}

// Draws a rock, a sheet of paper, or scissors centered on a hand.
// s = hand size, ang = which way the scissors point, open = how open the scissors are (0-1)
function drawWeapon(type, x, y, s, rgb, ang = 0, open = 0.5) {
  const k = max(s, 40) / 80; // ~1 for a normal-sized hand
  if (type === 'rock') {
    drawRock(x, y, k * 1.1, k * 1.1);
  } else if (type === 'paper') {
    push();
    translate(x, y);
    rotate(-0.12);
    scale(k);
    const pw = 150, ph = 190;
    noStroke();
    fill(0, 80);
    rect(-pw / 2 + 8, -ph / 2 + 8, pw, ph);
    fill(250, 248, 236);
    stroke(...rgb);
    strokeWeight(4);
    rect(-pw / 2, -ph / 2, pw, ph);
    stroke(150, 185, 235);
    strokeWeight(2);
    for (let yy = -ph / 2 + 35; yy < ph / 2; yy += 20) line(-pw / 2, yy, pw / 2, yy);
    stroke(235, 110, 110);
    line(-pw / 2 + 28, -ph / 2, -pw / 2 + 28, ph / 2);
    pop();
  } else if (type === 'scissors') {
    drawScissors(x, y, ang, open, rgb, 1.6 * k);
  }
}

function startAttack() {
  const L = result.loser;
  const x = L.side === 'left' ? 0 : width / 2;
  anim = makeAnim(result.weapon, x, width / 2, result.target);
  anim.id = ++animCounter;
  outEvents.push({ n: 'anim', v: { ...anim } }); // guest plays the same animation
  setState('ATTACK');

  const w = result.winner;
  if (anim.weapon === 'rock') showBanner('SMASH!', '', w.rgb, 900);
  if (anim.weapon === 'paper') { fx('swoosh'); later(anim.dur * 0.45, () => showBanner('WRAPPED!', '', w.rgb, 900)); }
  if (anim.weapon === 'scissors') later(anim.dur * 0.4, () => showBanner('SNIP SNIP!', '', w.rgb, 900));
}

function finishAttack() {
  const w = result.winner;
  w.score++;
  if (w.score >= CFG.ROUNDS_TO_WIN) {
    setState('MATCH_OVER');
    fx('ding3');
    showBanner(`${w.label} WINS!`, 'DING DING DING!', w.rgb, 1e9);
  } else {
    showBanner(`ROUND ${roundNum} TO ${w.id.toUpperCase()}`, `${players.red.score} - ${players.blue.score}`, w.rgb, 1800);
    setState('WAIT');
    later(1900, () => { roundNum++; setState('READY'); });
  }
}

function restartMatch() {
  timers = [];
  particles = [];
  roundNum = 1;
  players.red.score = players.blue.score = 0;
  frozen = null; result = null; anim = null;
  banner.text = '';
  setState('INTRO');
}

// ============================================================
//  ATTACK ANIMATIONS
// ============================================================
function makeAnim(weapon, x, w, target) {
  // the hit is centered on the loser's frozen hand
  const a = { weapon, x, w, start: millis(), dur: CFG.ANIM_MS, cx: target.x, cy: target.y };

  if (weapon === 'rock') {
    a.cracks = [];
    for (let i = 0; i < 11; i++) {
      let ang = random(TWO_PI);
      let px = a.cx, py = a.cy;
      const seg = [{ x: px, y: py }];
      const len = random(180, 420);
      for (let d = 0; d < len; d += 30) {
        ang += random(-0.5, 0.5);
        px += cos(ang) * 30;
        py += sin(ang) * 30;
        seg.push({ x: px, y: py });
      }
      a.cracks.push(seg);
    }
  }

  if (weapon === 'scissors') {
    // a diagonal cut line that passes right through the frozen hand
    const slope = random(0.35, 0.75) * random([-1, 1]);
    a.y1 = target.y - slope * (target.x - x);
    a.y2 = target.y + slope * (x + w - target.x);
  }
  return a;
}

function drawLoserPanel(now) {
  if (!frozen || !result) return;
  const x = result.loser.side === 'left' ? 0 : width / 2;
  const w = width / 2;
  const ctx = drawingContext;

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, 0, w, height);
  ctx.clip(); // nothing escapes the loser's half

  noStroke();
  fill(0);
  rect(x, 0, w, height);

  if (!anim) {
    image(frozen, x, 0, w, height);
    // pulsing "target" border
    noFill();
    stroke(255, 60 + 60 * sin(now * 0.01));
    strokeWeight(10);
    rect(x + 5, 5, w - 10, height - 10);
    // bullseye on the frozen hand
    const tg = result.target;
    const pulse = 1 + 0.15 * sin(now * 0.012);
    stroke(255, 215, 0, 220);
    strokeWeight(5);
    circle(tg.x, tg.y, tg.size * 3 * pulse);
    circle(tg.x, tg.y, tg.size * 2.2 * pulse);
  } else {
    const t = constrain((now - anim.start) / anim.dur, 0, 1);
    if (anim.weapon === 'rock') animRock(anim, t);
    if (anim.weapon === 'paper') animPaper(anim, t);
    if (anim.weapon === 'scissors') animScissors(anim, t);
  }
  ctx.restore();
}

// ROCK: the winner's rock hits the frozen hand, screen shakes, the picture cracks
function animRock(a, t) {
  const impact = 0;
  image(frozen, a.x, 0, a.w, height);

  if (!a.hit) {
    a.hit = true;
    shakeAmt = 30;
    thud();
    spawn(a.cx, a.cy + 60, 45, {
      spd: 7, g: 0.3, life: 55, size: [4, 12],
      cols: [[120, 110, 100], [90, 85, 80], [170, 160, 150]],
    });
  }

  const k = (t - impact) / (1 - impact);
  noStroke();
  fill(0, 130 * min(1, k * 3));
  rect(a.x, 0, a.w, height);

  const grow = min(1, k * 2.5);
  noFill();
  for (const [col, wt] of [[0, 7], [255, 3]]) {
    stroke(col);
    strokeWeight(wt);
    for (const seg of a.cracks) {
      const n = max(2, floor(seg.length * grow));
      beginShape();
      for (let i = 0; i < n; i++) vertex(seg[i].x, seg[i].y);
      endShape();
    }
  }
}

function drawRock(x, y, sx, sy) {
  push();
  translate(x, y);
  scale(sx, sy);
  fill(115, 110, 105);
  stroke(45);
  strokeWeight(5);
  beginShape();
  for (const p of ROCK_PTS) vertex(p.x, p.y);
  endShape(CLOSE);
  noStroke();
  fill(160, 155, 150);
  ellipse(-25, -30, 50, 30);
  fill(80);
  circle(30, 20, 14);
  circle(-10, 40, 10);
  circle(45, -20, 8);
  pop();
}

// PAPER: a sheet of notebook paper flies in and covers them
function animPaper(a, t) {
  image(frozen, a.x, 0, a.w, height);
  const k = easeOutBack(min(1, t / 0.55));
  const py = lerp(-height * 1.2, 0, k);
  const rot = lerp(-0.6, 0.03, k);

  push();
  translate(a.cx, py + height / 2);
  rotate(rot);
  const pw = a.w + 60, ph = height + 60;
  noStroke();
  fill(0, 70);
  rect(-pw / 2 + 12, -ph / 2 + 12, pw, ph); // shadow
  fill(250, 248, 236);
  stroke(190);
  strokeWeight(2);
  rect(-pw / 2, -ph / 2, pw, ph);
  stroke(150, 185, 235);
  strokeWeight(2);
  for (let y = -ph / 2 + 90; y < ph / 2; y += 34) line(-pw / 2, y, pw / 2, y);
  stroke(235, 110, 110);
  line(-pw / 2 + 70, -ph / 2, -pw / 2 + 70, ph / 2);
  // hole punches
  noStroke();
  fill(30);
  for (const y of [-ph * 0.3, 0, ph * 0.3]) circle(-pw / 2 + 32, y, 22);
  pop();
}

function easeOutBack(x) {
  const c1 = 1.70158, c3 = c1 + 1;
  return 1 + c3 * pow(x - 1, 3) + c1 * pow(x - 1, 2);
}

// SCISSORS: snip a diagonal line, the picture splits and falls apart
function animScissors(a, t) {
  const cutEnd = 0.4;
  const x1 = a.x, x2 = a.x + a.w;

  if (t < cutEnd) {
    image(frozen, a.x, 0, a.w, height);
    const k = t / cutEnd;
    const px = lerp(x1, x2, k), py = lerp(a.y1, a.y2, k);
    stroke(0); strokeWeight(7); line(x1, a.y1, px, py);
    stroke(255); strokeWeight(3); line(x1, a.y1, px, py);
    const open = abs(sin(k * PI * 5));
    drawScissors(px, py, atan2(a.y2 - a.y1, a.w), open, result.winner.rgb);
    if (!a.lastSnip || millis() - a.lastSnip > 140) { snip(); a.lastSnip = millis(); }
    return;
  }

  if (!a.cut) { a.cut = true; shakeAmt = 12; }
  const k = (t - cutEnd) / (1 - cutEnd);
  const top = [{ x: x1, y: 0 }, { x: x2, y: 0 }, { x: x2, y: a.y2 }, { x: x1, y: a.y1 }];
  const bot = [{ x: x1, y: a.y1 }, { x: x2, y: a.y2 }, { x: x2, y: height }, { x: x1, y: height }];
  drawPiece(a, top, -50 * k, -25 * k, -0.12 * k);
  drawPiece(a, bot, 40 * k, 700 * k * k, 0.35 * k); // bottom half falls away
}

function drawPiece(a, poly, dx, dy, rot) {
  push();
  translate(a.cx + dx, a.cy + dy);
  rotate(rot);
  translate(-a.cx, -a.cy);
  const ctx = drawingContext;
  ctx.save();
  ctx.beginPath();
  poly.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
  ctx.clip();
  image(frozen, a.x, 0, a.w, height);
  ctx.restore();
  stroke(255);
  strokeWeight(4);
  line(a.x, a.y1, a.x + a.w, a.y2); // bright cut edge
  pop();
}

function drawScissors(x, y, ang, open, rgb, sc = 1.5) {
  push();
  translate(x, y);
  rotate(ang);
  scale(sc);
  translate(-15, 0); // put the middle of the scissors on the point, not the pivot
  for (const s of [-1, 1]) {
    push();
    rotate(s * open * 0.35);
    fill(225);
    stroke(40);
    strokeWeight(2);
    triangle(-4, -5, 70, 0, -4, 5);   // blade
    noFill();
    stroke(...rgb);
    strokeWeight(6);
    ellipse(-40, 0, 36, 22);          // handle loop
    line(-22, 0, -4, 0);
    pop();
  }
  fill(40);
  noStroke();
  circle(0, 0, 8);
  pop();
}

// ============================================================
//  DRAWING
// ============================================================
function drawVideos() {
  if (role === 'local') {
    // one camera, mirrored, filling the whole ring
    push();
    translate(width, 0);
    scale(-1, 1);
    drawingContext.drawImage(video.elt, 0, 0, width, height);
    pop();
    return;
  }
  drawFeed(video.elt, players[myId].side);
  const oppSide = players[oppId].side;
  if (remoteVid && remoteVid.readyState >= 2) {
    drawFeed(remoteVid, oppSide);
  } else {
    const x0 = oppSide === 'left' ? 0 : HALF();
    noStroke();
    fill(20);
    rect(x0, 0, HALF(), height);
    textAlign(CENTER, CENTER);
    textSize(28);
    fill(120);
    text(connected ? "connecting opponent's camera..." : 'waiting for an opponent...', x0 + HALF() / 2, height / 2);
  }
}

// draws one camera into one half of the ring, mirrored
function drawFeed(el, side) {
  const x0 = side === 'left' ? 0 : HALF();
  push();
  translate(x0 + HALF(), 0);
  scale(-1, 1);
  drawingContext.drawImage(el, 0, 0, HALF(), height);
  pop();
}

function drawCornerTint() {
  noStroke();
  for (const p of Object.values(players)) {
    if (frozen && result && result.loser === p) continue;
    fill(...p.rgb, 40);
    rect(p.side === 'left' ? 0 : width / 2, 0, width / 2, height);
  }
  // the "rope" down the middle
  stroke(255, 220);
  strokeWeight(6);
  line(width / 2, 0, width / 2, height);
  stroke(0, 120);
  strokeWeight(2);
  line(width / 2, 0, width / 2, height);
}

function drawHands(now) {
  for (const p of Object.values(players)) {
    if (!p.pts) continue;
    if (frozen && result && result.loser === p) continue;

    // the winner's hand BECOMES their weapon and follows them anywhere on screen
    if (fightIsOn() && result.winner === p) {
      const towardLoser = p.side === 'left' ? 0 : PI;
      const open = 0.5 + 0.5 * sin(now * 0.025); // scissors snip while you move
      drawWeapon(p.throwPick, p.center.x, p.center.y, p.size, p.rgb, towardLoser, open);
      continue;
    }

    if (showDebug) {
      stroke(...p.rgb);
      strokeWeight(3);
      for (const [i, j] of HAND_LINKS) line(p.pts[i].x, p.pts[i].y, p.pts[j].x, p.pts[j].y);
      noStroke();
      fill(255);
      for (const q of p.pts) circle(q.x, q.y, 7);
    }

    if (p.gesture && !['ATTACK_PROMPT', 'ATTACK'].includes(state)) {
      let topY = height;
      for (const q of p.pts) topY = min(topY, q.y);
      textAlign(CENTER, BOTTOM);
      textSize(26);
      stroke(0);
      strokeWeight(5);
      fill(...p.rgb);
      text(p.gesture.toUpperCase(), p.center.x, topY - 12);
    }

    // a ring pops out every time a pump registers - helps players see if they're in sync
    const age = now - p.pump.time;
    if (state === 'COUNTDOWN' && age < 350) {
      noFill();
      stroke(255, map(age, 0, 350, 255, 0));
      strokeWeight(5);
      circle(p.center.x, p.center.y, p.size * 2 + age * 0.4);
    }
  }
}

function drawThrows() {
  if (!['ATTACK_PROMPT', 'ATTACK', 'WAIT'].includes(state)) return;
  for (const p of Object.values(players)) {
    if (!p.throwPick) continue;
    const cx = p.side === 'left' ? width / 4 : (width * 3) / 4;
    textAlign(CENTER, CENTER);
    textSize(56);
    noStroke();
    text(EMOJI[p.throwPick], cx, height - 140);
    textSize(28);
    stroke(0);
    strokeWeight(5);
    fill(...p.rgb);
    text(p.throwPick.toUpperCase(), cx, height - 90);
  }
}

function drawHUD(now) {
  const R = players.red, B = players.blue;

  // top bar
  noStroke();
  fill(0, 180);
  rect(0, 0, width, 64);
  textSize(30);
  stroke(0);
  strokeWeight(4);
  textAlign(LEFT, CENTER);
  fill(...R.rgb);
  text(R.label + (isOnline() && myId === 'red' ? '  (YOU)' : ''), 20, 32);
  textAlign(RIGHT, CENTER);
  fill(...B.rgb);
  text((isOnline() && myId === 'blue' ? '(YOU)  ' : '') + B.label, width - 20, 32);
  textAlign(CENTER, CENTER);
  fill(255);
  text(`ROUND ${roundNum}`, width / 2, 32);
  drawScoreLights(R, 300, 1);
  drawScoreLights(B, width - 300, -1);

  // per-side status while getting ready
  if (state === 'READY') {
    for (const p of [R, B]) {
      const cx = p.side === 'left' ? width / 4 : (width * 3) / 4;
      let msg = 'show your hand', col = [255, 255, 255];
      if (p.gesture === 'rock') { msg = 'FIST ✓'; col = [120, 255, 120]; }
      else if (p.pts) msg = 'make a fist';
      textAlign(CENTER, CENTER);
      textSize(30);
      stroke(0);
      strokeWeight(5);
      fill(...col);
      text(msg, cx, height - 100);
    }
  }

  // bottom prompt
  const msg = promptText();
  if (msg) {
    noStroke();
    fill(0, 180);
    rect(0, height - 56, width, 56);
    textAlign(CENTER, CENTER);
    textSize(26);
    stroke(0);
    strokeWeight(4);
    fill(255);
    text(msg, width / 2, height - 28);
  }

  // temporary hint
  if (now - hint.t < 1500) {
    textAlign(CENTER, CENTER);
    textSize(30);
    stroke(0);
    strokeWeight(5);
    fill(255, 215, 0);
    text(hint.text, width / 2, height - 150);
  }
}

function drawScoreLights(p, x, dir) {
  for (let i = 0; i < CFG.ROUNDS_TO_WIN; i++) {
    const cx = x + dir * i * 30;
    stroke(255);
    strokeWeight(2);
    if (i < p.score) fill(...p.rgb); else fill(40);
    circle(cx, 32, 20);
  }
}

function promptText() {
  switch (state) {
    case 'READY': return 'Both fighters: make a FIST to get ready';
    case 'COUNTDOWN': return `Pump your fists TOGETHER!   ${beatCount} / 3`;
    case 'READING': return 'THROW!';
    case 'ATTACK_PROMPT': {
      const arrow = result.winner.side === 'left' ? '→' : '←';
      if (role === 'local') return `${result.winner.label}: reach over and HIT their hand! ${arrow}`;
      if (result.winner.id === myId) return `YOU WON THE THROW! Reach across and HIT their hand! ${arrow}`;
      return `Uh oh... ${result.winner.label} is coming for you. Brace yourself!`;
    }
    case 'MATCH_OVER': return 'Click or press SPACE for a rematch';
  }
  return '';
}

function showBanner(text, sub, rgb, dur) {
  banner = { text, sub, rgb, t: millis(), dur };
}

function setHint(text) {
  hint = { text, t: millis() };
}

function drawBanner(now) {
  const el = now - banner.t;
  if (!banner.text || el > banner.dur) return;
  const popScale = el < 150 ? map(el, 0, 150, 1.6, 1) : 1;
  const fade = el > banner.dur - 200 ? map(el, banner.dur - 200, banner.dur, 255, 0) : 255;

  push();
  translate(width / 2, height / 2);
  scale(popScale);
  textAlign(CENTER, CENTER);
  textSize(fitSize(banner.text, 100, width * 0.9));
  stroke(0, fade);
  strokeWeight(12);
  fill(...banner.rgb, fade);
  text(banner.text, 0, -15);
  if (banner.sub) {
    textSize(fitSize(banner.sub, 32, width * 0.9));
    strokeWeight(6);
    fill(255, fade);
    text(banner.sub, 0, 55);
  }
  pop();
}

function fitSize(str, size, maxW) {
  textSize(size);
  const w = textWidth(str);
  return w > maxW ? (size * maxW) / w : size;
}

function drawFlash() {
  if (flashAlpha <= 1) return;
  noStroke();
  fill(255, flashAlpha * 0.7);
  rect(0, 0, width, height);
  flashAlpha *= 0.85;
}

function drawTitle() {
  noStroke();
  fill(0, 175);
  rect(0, 0, width, height);
  textAlign(CENTER, CENTER);
  stroke(0);
  strokeWeight(10);

  textSize(64);
  fill(255);
  text('ROCK  PAPER  SCISSORS', width / 2, height * 0.15);
  textSize(100);
  fill(...players.red.rgb);
  text('FIGHT', width / 2 - 120, height * 0.34);
  fill(...players.blue.rgb);
  text('NIGHT', width / 2 + 125, height * 0.34);

  noStroke();
  fill(230);
  textSize(22);
  const lines = [
    'LOCAL: both players share this camera  •  ONLINE: HOST gets a code, your friend JOINS with it',
    'Make a fist, then pump together: ROCK... PAPER... SCISSORS... SHOOT!',
    "Winner's hand becomes their weapon - reach across and HIT the frozen loser",
    `First to ${CFG.ROUNDS_TO_WIN} wins the belt`,
  ];
  lines.forEach((l, i) => text(l, width / 2, height * 0.54 + i * 32));

  stroke(0);
  strokeWeight(6);
  fill(255, 215, 0);
  if (isHost() && roomCode && peer && peer.open) {
    textSize(48);
    text(`ROOM CODE:  ${roomCode}`, width / 2, height * 0.89);
  } else if (floor(millis() / 500) % 2 === 0) {
    textSize(36);
    text('Pick LOCAL or ONLINE below', width / 2, height * 0.89);
  }
}

// ============================================================
//  PARTICLES (rock dust + victory confetti)
// ============================================================
function spawn(x, y, n, o) {
  for (let i = 0; i < n; i++) {
    particles.push({
      x, y,
      vx: random(-o.spd, o.spd),
      vy: random(-o.spd * 1.3, o.spd * 0.3),
      g: o.g, life: o.life, max: o.life,
      size: random(o.size[0], o.size[1]),
      col: random(o.cols),
      rect: !!o.rect,
      rot: random(TWO_PI), vr: random(-0.2, 0.2),
    });
  }
}

function drawParticles() {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.vy += p.g;
    p.x += p.vx;
    p.y += p.vy;
    p.rot += p.vr;
    p.life--;
    if (p.life <= 0 || p.y > height + 20) { particles.splice(i, 1); continue; }
    noStroke();
    fill(...p.col, 255 * min(1, p.life / 20));
    push();
    translate(p.x, p.y);
    rotate(p.rot);
    if (p.rect) rect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
    else circle(0, 0, p.size);
    pop();
  }
}

// ============================================================
//  SOUND (plain Web Audio, no extra library needed)
// ============================================================
let actx = null;

function initAudio() {
  try {
    if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
    actx.resume();
  } catch (e) { /* no sound, no problem */ }
}

function tone(freq, dur, { type = 'sine', vol = 0.2, delay = 0, endFreq = null } = {}) {
  if (!actx) return;
  const t0 = actx.currentTime + delay;
  const o = actx.createOscillator();
  const g = actx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, t0 + dur);
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(actx.destination);
  o.start(t0);
  o.stop(t0 + dur + 0.05);
}

function hiss(dur, vol, delay = 0, freq = 1000) {
  if (!actx) return;
  const t0 = actx.currentTime + delay;
  const buf = actx.createBuffer(1, Math.floor(actx.sampleRate * dur), actx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const src = actx.createBufferSource();
  src.buffer = buf;
  const f = actx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  const g = actx.createGain();
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(f).connect(g).connect(actx.destination);
  src.start(t0);
}

function bell(delay = 0) {
  tone(1180, 1.5, { vol: 0.2, delay });
  tone(1180 * 2.76, 0.9, { vol: 0.07, delay });
  tone(1180 * 5.4, 0.4, { vol: 0.03, delay });
}
function dingDingDing() { for (let i = 0; i < 3; i++) bell(i * 0.38); }
function tick() { tone(660, 0.12, { type: 'square', vol: 0.08 }); }
function shootSound() { tone(900, 0.3, { type: 'sawtooth', vol: 0.12, endFreq: 300 }); }
function thud() { tone(150, 0.5, { vol: 0.5, endFreq: 40 }); hiss(0.35, 0.4, 0, 400); }
function snip() { hiss(0.05, 0.25, 0, 4500); }
function swoosh() { hiss(0.45, 0.25, 0, 1400); }
