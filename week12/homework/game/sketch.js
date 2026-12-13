// ============================================================
//  THROW HANDS  -  rock paper scissors, boxing-match style
//  Two ways to play:
//   LOCAL  - two players, ONE computer + webcam. Blue = left half, Red = right half.
//   ONLINE - two computers, two webcams (PeerJS, no server of your own).
//     Host gets a 4-letter room code   -> RED corner (right)
//     Guest types that code            -> BLUE corner (left)
//     Each computer tracks its OWN hand; the host's computer runs the rules.
//
//  Screens: HOME -> (online pop-up) -> CALIBRATE + START -> FIGHT -> CHAMPION
//  1. Hold a hand up to calibrate: your portrait is snapped and you're "ready".
//  2. Pick the number of rounds (3-11) and press START.
//  3. Pump your fists TOGETHER: ROCK... PAPER... SCISSORS... SHOOT!
//  4. Loser freezes. Winner's hand becomes their weapon - reach across and hit them!
//
//  Libraries: p5.js 1.x + ml5.js 1.x (handPose) + PeerJS
//  Keys:  D = toggle hand skeleton     SPACE = start / fake a beat (testing)
//         A = force the attack         R = restart match     ESC = home
// ============================================================

// ---------- TUNING KNOBS (play with these!) ----------
const CFG = {
  W: 1280,               // the layout was designed at 1280 x 720 (16:9)
  H: 720,                // the ring is always 720 tall; its WIDTH follows the window's shape:
  MIN_W: 960,            //   4:3 screens (tablets, small windows) get a 960-wide ring
  MAX_W: 1600,           //   phones held sideways / ultrawide monitors get up to 1600 (about 20:9)
  BAR_H: 76,             // height of the fight screen's top bar
  PUMP_FACTOR: 0.55,     // how far a fist must drop (in "hand sizes") to count as a pump
  SYNC_WINDOW: 500,      // ms - both pumps must land within this
  BEAT_TIMEOUT: 2500,    // ms - pause too long and the count resets
  FIST_HOLD_FRAMES: 12,  // frames both fists must be held to start a round
  CALIBRATE_FRAMES: 40,  // frames a hand must stay up to calibrate (about 2/3 of a second)
  PORTRAIT_PX: 220,      // size of each fighter's hand photo
  READ_DELAY: 150,       // ms after SHOOT before we start reading throws
  READ_MS: 700,          // ms we read throws for (majority vote smooths out jitter)
  MIN_VOTES: 4,          // frames a throw must be seen to count
  TOUCH_FACTOR: 1.3,     // how close (in hand sizes) the winner must get to the frozen hand to hit it
  ATTACK_TIMEOUT: 12000, // auto-attack if the winner never goes for it
  DEFAULT_ROUNDS: 5,     // best of 5 unless the players pick 3-11
  ESCAPE_CHANCE: 0.33,   // after a win, the chance the loser escapes the chase (then the round doesn't count)
  CHASE_MS: 3400,        // how long the chase runs
  ANIM_MS: 1700,         // length of the attack animation
  BEND_DEG: 60,          // a finger bent more than this (degrees) counts as curled
  SMOOTH_FRAMES: 6,      // gesture = most common reading over this many frames
  REACH_RATIO: 0.72,     // a finger reaching less than this share of the longest finger counts as curled
  ROOM_PREFIX: 'rps-fight-night-v1-', // keeps our room codes from colliding with other PeerJS apps
  MUSIC_FILE: 'music.mp3', // drop a song with this name next to sketch.js; no file = no music
  MUSIC_VOLUME: 0.3,     // on menus (it drops to half during a fight so the sound effects come through)
};

// ---------- COLORS + TYPE ----------
const NAVY = [27, 31, 59];
const GOLD = [255, 210, 31];
const TITLE_FONT = 'Luckiest Guy';
const BODY_FONT = 'Nunito';

// ---------- GLOBALS ----------
let video, handPose;
let localHands = [];
let state = 'LOBBY';
let stateStart = 0;
let showDebug = true;   // the gray "how the computer sees your hand" dots and lines
let muted = false;
let a11y = { calm: false, big: false, contrast: false, color: 'standard' }; // visual accessibility options (eye button)

// Corner colors for each kind of color vision. Every pair differs in LIGHTNESS too, not just hue,
// and any non-standard mode also adds a shape to each corner's name (● blue, ■ red).
const PALETTES = {
  standard:   { red: [232, 35, 46],   blue: [47, 123, 255] },
  redgreen:   { red: [230, 159, 0],   blue: [0, 114, 178] },   // orange vs blue (protanopia, deuteranopia)
  blueyellow: { red: [238, 51, 119],  blue: [0, 153, 136] },   // magenta vs teal (tritanopia)
  mono:       { red: [238, 238, 238], blue: [118, 118, 128] }, // light vs dark gray (no color vision)
};

let music = null; // optional background track (see CFG.MUSIC_FILE)
let pressedKey = null, pressedAt = -9999;                // for the pushed-in look of canvas buttons

let rounds = CFG.DEFAULT_ROUNDS;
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
let buttons = [];      // clickable areas drawn on the canvas this frame

let result = null;     // { winner, loser, weapon, target }
let frozen = null;     // still frame of the loser's half
let wantSnapshot = false;
let anim = null;
let animCounter = 0;
let chase = null;      // the winner's object chasing the loser's around the ring
let tourney = null;    // LOCAL tournament: { size, players: [{name, portrait}], rounds: [[{a, b, w}]], cur, ... }
let chaseCounter = 0;
let ROCK_PTS = [];

// ---------- NETWORK ----------
let role = null;       // 'local', 'host' or 'guest'
let myId = 'blue';     // which corner this computer controls
let oppId = 'red';
let peer = null, conn = null, mediaCall = null;
let remoteVid = null;  // <video> element showing the opponent
let connected = false;
let roomCode = '';
let remoteHand = null; // latest hand packet from the guest (host only)
let outEvents = [];    // sounds/effects the host tells the guest to play
let clockOffset = 0;   // guest's millis() minus host's millis()
let ui = {};           // the HTML pop-ups (online, how to play, camera + data)

// ---------- SLOW-DEVICE HELP (phones) ----------
let detectCount = 0, detectFps = 30, lastFpsCheck = 0;
let slowLocal = false, remoteSlow = false;

const WORDS = ['ROCK...', 'PAPER...', 'SCISSORS...'];
const BEATS = { rock: 'scissors', paper: 'rock', scissors: 'paper' }; // key beats value
const HAND_LINKS = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
];

const players = {
  red: makePlayer('red', 'RED CORNER', [232, 35, 46], 'right'),
  blue: makePlayer('blue', 'BLUE CORNER', [47, 123, 255], 'left'),
};

function makePlayer(id, label, rgb, side) {
  return {
    id, label, rgb, side,
    pts: null, center: null, size: 0, gesture: null, lastSeen: 0,
    pump: { state: 'top', topY: null, bottomY: null, time: -9999, fresh: false },
    gHist: [],
    votes: { rock: 0, paper: 0, scissors: 0 },
    throwPick: null,
    lastThrow: null,
    score: 0,
    readyFrames: 0,
    portrait: null,  // the hand photo snapped at calibration, used all game long
    raw: null,       // this hand's keypoints in camera pixels (only for hands on THIS computer)
  };
}

function other(p) { return p === players.red ? players.blue : players.red; }
function isHost() { return role === 'host'; }                       // online host
function runsGame() { return role === 'local' || role === 'host'; }  // this computer runs the rules
function isOnline() { return role === 'host' || role === 'guest'; }
function HALF() { return width / 2; }
function roundsToWin() { return (rounds + 1) / 2; }
function sideRect(side) { return { x: side === 'left' ? 0 : HALF(), y: 0, w: HALF(), h: height }; }
function playing() { return ['INTRO', 'READY', 'COUNTDOWN', 'SHOOT_WAIT', 'READING', 'CHASE', 'ATTACK_PROMPT', 'ATTACK', 'WAIT'].includes(state); }

// ============================================================
//  P5 LIFECYCLE
// ============================================================
function preload() {
  handPose = ml5.handPose({ maxHands: 2, flipped: false }); // 2 for LOCAL mode
}

let cnv = null; // the p5 canvas

// RESPONSIVE: the ring is 720 units tall and as wide as the window's shape allows,
// so the cameras and screens fill the window instead of sitting between black bars.
// Everything is laid out from the centre (width / 2) or the edges, so it adapts.
function ringSize() {
  const aspect = window.innerWidth / Math.max(1, window.innerHeight);
  return { W: Math.round(constrain(CFG.H * aspect, CFG.MIN_W, CFG.MAX_W)), H: CFG.H };
}

// scale the canvas to fill the window, drawn sharp on big and high-DPI screens
function fitCanvas() {
  const s = Math.min(window.innerWidth / width, window.innerHeight / height);
  const dens = Math.min(2, Math.max(1, s * (window.devicePixelRatio || 1)));
  if (Math.abs(pixelDensity() - dens) > 0.05) { pixelDensity(dens); strokeJoin(ROUND); }
  cnv.elt.style.width = Math.floor(width * s) + 'px';
  cnv.elt.style.height = Math.floor(height * s) + 'px';
}

function windowResized() {
  const { W, H } = ringSize();
  if (W !== width || H !== height) { resizeCanvas(W, H); strokeJoin(ROUND); }
  fitCanvas();
}

function setup() {
  const size = ringSize();
  cnv = createCanvas(size.W, size.H);
  fitCanvas();
  video = createCapture(VIDEO);
  video.size(640, 480);
  video.hide();
  handPose.detectStart(video, (res) => { localHands = res; detectCount++; });
  textFont(BODY_FONT);
  strokeJoin(ROUND);
  for (let i = 0; i < 11; i++) {
    const ang = (i / 11) * TWO_PI;
    ROCK_PTS.push({ x: cos(ang) * 95 * random(0.8, 1.08), y: sin(ang) * 95 * random(0.8, 1.08) });
  }
  wireUI();
  // canvas text only uses a web font once it has loaded, so ask for both fonts up front
  if (document.fonts) {
    document.fonts.load(`40px "${TITLE_FONT}"`);
    document.fonts.load(`800 20px "${BODY_FONT}"`);
    document.fonts.load(`700 20px "${BODY_FONT}"`);
  }
}

function draw() {
  background(...NAVY);
  const now = millis();
  checkSpeed(now);
  updateMusic();
  buttons = [];

  if (state === 'LOBBY') {
    // the home screen is also where you calibrate: one camera, blue = left half, red = right half
    updateLocalModeHands(now);
    calibrateTick(['blue', 'red']);
    drawHome(now);
    drawFlash();
    return;
  }
  if (state === 'TOURNEY_SETUP') { drawTourneySetup(now); drawFlash(); return; }
  if (state === 'TOURNEY_BRACKET') { if (runsGame()) runTimers(now); drawBracket(now); drawParticles(); drawFlash(); return; }
  if (state === 'TOURNEY_AWAY') { drawAway(now); drawFlash(); return; }
  if (state === 'MATCH_OVER') {
    if (runsGame()) runTimers(now);
    drawChampion(now);
    confettiTick();
    drawParticles();
    drawFlash();
    sendNet(now);
    return;
  }

  if (role === 'local') updateLocalModeHands(now);
  else updateLocalHand(now);
  if (isHost()) applyRemoteHand(now);

  push();
  if (a11y.calm) shakeAmt = 0;
  if (shakeAmt > 0.5) translate(random(-shakeAmt, shakeAmt), random(-shakeAmt, shakeAmt));
  shakeAmt *= 0.88;

  drawFeeds();
  if (runsGame() && (connected || role === 'local')) updateGame(now);
  if (state === 'CALIBRATE') calibrateTick(role === 'local' ? ['blue', 'red'] : [myId]);
  if (state === 'TOURNEY_SIGNUP') signupTick(now);
  if (wantSnapshot && result) { takeSnapshot(); wantSnapshot = false; }
  if (playing()) drawCenterLine(now);
  if (state === 'INTRO') drawIntroGlow(now);
  drawLoserPanel(now);
  drawHands(now);
  drawChase(now);
  pop();

  drawParticles();
  if (state === 'CALIBRATE') drawCalibrate(now);
  else if (state === 'TOURNEY_SIGNUP') drawSignup(now);
  else drawFightHUD(now);
  drawBanner(now);
  drawFlash();
  sendNet(now);
}

function sendNet(now) {
  if (!connected || role === 'local') return; // 'local' while online = a tournament match on one computer
  if (isHost()) sendState(now);
  else sendHand();
}

function mousePressed() {
  initAudio();
  if (anyModalOpen()) return; // clicks on a pop-up aren't meant for the game behind it
  // the canvas may be scaled to fit the screen; p5's mouseX/mouseY are already in canvas pixels
  for (let i = buttons.length - 1; i >= 0; i--) {
    const b = buttons[i];
    if (mouseX >= b.x && mouseX <= b.x + b.w && mouseY >= b.y && mouseY <= b.y + b.h) {
      pressedKey = b.key;
      pressedAt = millis();
      if (b.disabled) { dudSound(); return; }
      pressSound();
      b.fn();
      return;
    }
  }
}

function keyPressed() {
  const typing = document.activeElement && document.activeElement.tagName === 'INPUT';
  if (typing) return; // let people type the room code
  initAudio();
  if (key === 'd' || key === 'D') { showDebug = !showDebug; return false; }
  if (keyCode === ESCAPE) { if (anyModalOpen()) closeModals(); else backToMenu(); return false; }
  if (role === 'local') handleKey(key);
  else if (!connected) return;
  else if (isHost()) handleKey(key);
  else send({ t: 'key', key });
  if (key === ' ') return false; // stop space from scrolling the page
}

// Game keys only run on the computer that runs the rules (the guest forwards them)
function handleKey(k) {
  if (k === 'r' || k === 'R') startMatch();
  if ((k === 'a' || k === 'A') && state === 'ATTACK_PROMPT') startAttack();
  if (k === ' ') {
    if (state === 'CALIBRATE') startMatch(); // testing shortcut: start even if not calibrated
    else if (state === 'MATCH_OVER') { if (tourney) doTcmd('next'); else replay(); }
    else if (state === 'READY') setState('COUNTDOWN');
    else if (state === 'COUNTDOWN') doBeat(millis());
  }
}

// a clickable area on the canvas (rebuilt every frame)
function addButton(x, y, w, h, fn, disabled = false, key = null) {
  buttons.push({ x, y, w, h, fn, disabled, key });
}

// swap the corner colors for the chosen color-vision mode
function applyPalette() {
  const pal = PALETTES[a11y.color] || PALETTES.standard;
  players.red.rgb = pal.red;
  players.blue.rgb = pal.blue;
  const marks = a11y.color !== 'standard';
  players.red.label = marks ? 'RED CORNER ■' : 'RED CORNER';
  players.blue.label = marks ? '● BLUE CORNER' : 'BLUE CORNER';
  if (tourney && tourney.labels) { // mid-tournament: corners show the fighters' names
    players.blue.label = tourney.labels.blue + (marks ? ' ●' : '');
    players.red.label = tourney.labels.red + (marks ? ' ■' : '');
  }
  // the HTML pop-ups use the same colors
  const root = document.documentElement.style;
  for (const id of ['red', 'blue']) {
    root.setProperty(`--${id}`, `rgb(${pal[id]})`);
    root.setProperty(`--${id}-ink`, `rgb(${onColor(pal[id]) === NAVY ? NAVY : pal[id]})`);
    root.setProperty(`--${id}-fg`, `rgb(${onColor(pal[id])})`);
  }
}

// dark text on light colors, white text on dark ones
function onColor(rgb) {
  const lum = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
  return lum > 0.6 ? NAVY : [255, 255, 255];
}

function lighten(rgb, t) { return rgb.map((v) => Math.round(v + (255 - v) * t)); }

// how far a button is pushed in: 4px while it's held, and for a moment after a tap
function pressOffset(key) {
  if (!key || key !== pressedKey) return 0;
  return mouseIsPressed || millis() - pressedAt < 140 ? 4 : 0;
}

function uiScale() { return a11y.big ? 1.25 : 1; }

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

// ============================================================
//  CAMERA FEEDS: fit any webcam into a box (cover, mirrored)
// ============================================================
function coverFit(el, r) {
  const vw = el.videoWidth || 640, vh = el.videoHeight || 480;
  const s = Math.max(r.w / vw, r.h / vh);
  const dw = vw * s, dh = vh * s;
  return { ox: r.x + (r.w - dw) / 2, oy: r.y + (r.h - dh) / 2, dw, dh };
}

// draws a camera into box r, mirrored like a mirror, cropped to fill the box
function drawCover(el, r, clip = r) {
  const f = coverFit(el, r);
  const ctx = drawingContext;
  push();
  ctx.save();
  ctx.beginPath();
  ctx.rect(clip.x, clip.y, clip.w, clip.h);
  ctx.clip();
  translate(2 * r.x + r.w, 0);
  scale(-1, 1);
  ctx.drawImage(el, f.ox, f.oy, f.dw, f.dh);
  ctx.restore();
  pop();
}

// hand keypoints -> canvas points, matching drawCover exactly
function mapKeypoints(h, r) {
  const ew = video.width || 640, eh = video.height || 480;
  const f = coverFit(video.elt, r);
  return h.keypoints.map((k) => {
    const ux = f.ox + (k.x / ew) * f.dw;
    return { x: 2 * r.x + r.w - ux, y: f.oy + (k.y / eh) * f.dh };
  });
}

function drawFeeds() {
  if (role === 'local') {
    drawCover(video.elt, { x: 0, y: 0, w: width, h: height });
    return;
  }
  drawCover(video.elt, sideRect(players[myId].side));
  const r = sideRect(players[oppId].side);
  if (remoteVid && remoteVid.readyState >= 2) {
    drawCover(remoteVid, r);
  } else {
    noStroke();
    fill(44, 46, 58);
    rect(r.x, r.y, r.w, r.h);
    textAlign(CENTER, CENTER);
    textFont(BODY_FONT);
    textStyle(BOLD);
    textSize(24);
    fill(169, 171, 184);
    text(connected ? "Connecting your opponent's camera..." : 'Waiting for an opponent...', r.x + r.w / 2, r.y + r.h / 2);
    textStyle(NORMAL);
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
  const r = sideRect(p.side);
  let pts = mapKeypoints(h, r);

  // Winner gets to roam: moving across YOUR camera moves you across the WHOLE ring,
  // so you can reach over and hit the frozen hand.
  if (fightIsOn() && result.winner === p) {
    const c = handCenter(pts);
    const u = (c.x - r.x) / r.w;  // 0..1 across your own camera
    const dx = u * width - c.x;
    pts = pts.map((q) => ({ x: q.x + dx, y: q.y }));
  }
  setHand(p, pts, smoothGesture(p, classifyHand(h)), now, h.keypoints);
}

// LOCAL mode: one camera sees both players. Left half = BLUE, right half = RED.
function updateLocalModeHands(now) {
  const full = { x: 0, y: 0, w: width, h: height };
  const found = { red: null, blue: null };
  const candidates = [];

  for (const h of localHands) {
    if ((h.confidence ?? 1) < 0.5) continue;
    const pts = mapKeypoints(h, full);
    const c = handCenter(pts);
    const size = dist(pts[0].x, pts[0].y, pts[9].x, pts[9].y);
    const id = c.x < width / 2 ? 'blue' : 'red';
    const f = { pts, c, size, h };
    candidates.push(f);
    if (!found[id] || size > found[id].size) found[id] = f;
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
    if (f) setHand(p, f.pts, smoothGesture(p, classifyHand(f.h)), now, f.h.keypoints);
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

function setHand(p, pts, gesture, now, raw = null) {
  p.pts = pts;
  p.raw = raw;
  p.center = handCenter(pts);
  p.size = dist(pts[0].x, pts[0].y, pts[9].x, pts[9].y); // wrist -> middle knuckle
  p.gesture = gesture;
  p.lastSeen = now;
}

function clearHand(p) {
  p.pts = null; p.center = null; p.gesture = null; p.gHist = []; p.raw = null;
}

// ---------- CALIBRATION + HAND PHOTOS ----------
// Hold a hand up for a moment: we snap a square photo cropped around that hand,
// straight from the camera, and use it as that fighter's portrait for the whole game.
function calibrateTick(ids) {
  for (const id of ids) {
    const p = players[id];
    if (p.portrait) continue;
    p.readyFrames = p.pts && p.raw ? p.readyFrames + 1 : 0;
    if (p.readyFrames >= CFG.CALIBRATE_FRAMES) {
      setPortrait(p, snapPortrait(p));
      p.readyFrames = 0;
      readySound();
      if (connected) sendPortrait(id);
    }
  }
}

function isReady(p) { return !!p.portrait; }

function snapPortrait(p) {
  const el = video.elt;
  const ew = video.width || 640, eh = video.height || 480;
  const vw = el.videoWidth || ew, vh = el.videoHeight || eh;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const k of p.raw) { x0 = min(x0, k.x); y0 = min(y0, k.y); x1 = max(x1, k.x); y1 = max(y1, k.y); }
  const sx = vw / ew, sy = vh / eh; // keypoints are in the element's size; the frame may be bigger
  const cx = ((x0 + x1) / 2) * sx, cy = ((y0 + y1) / 2) * sy;
  const side = max(max((x1 - x0) * sx, (y1 - y0) * sy) * 1.35, 90);
  const px = CFG.PORTRAIT_PX;
  const g = createGraphics(px, px);
  g.pixelDensity(1);
  g.background(44, 46, 58);
  const ctx = g.drawingContext;
  ctx.save();
  ctx.translate(px, 0);
  ctx.scale(-1, 1); // mirrored, like the rest of the game
  ctx.drawImage(el, cx - side / 2, cy - side / 2, side, side, 0, 0, px, px);
  ctx.restore();
  return g;
}

function setPortrait(p, img) {
  if (p.portrait && p.portrait.remove && p.portrait !== img) p.portrait.remove(); // free old hidden canvases
  p.portrait = img;
  p.portraitGray = null;
}

// online: send my photo to the other computer (a small JPEG, sent once)
function sendPortrait(id) {
  const p = players[id];
  if (!p.portrait || !p.portrait.elt) return;
  send({ t: 'portrait', id, data: p.portrait.elt.toDataURL('image/jpeg', 0.75) });
}

function receivePortrait(d) {
  if (!d.data || typeof d.data !== 'string' || !d.data.startsWith('data:image/jpeg') || !players[d.id]) return;
  loadImage(d.data, (img) => setPortrait(players[d.id], img));
}

// going online: whichever card you calibrated on the home screen becomes YOUR photo
function adoptPortrait() {
  const me = players[myId], opp = players[oppId];
  if (!me.portrait && opp.portrait) { me.portrait = opp.portrait; me.portraitGray = null; opp.portrait = null; }
  setPortrait(opp, null);
}

function confettiTick() {
  if (frameCount % 2 !== 0 || !result) return;
  const w = result.winner;
  spawn(random(width), -10, 3, {
    spd: 2, g: 0.12, life: 160, size: [6, 12], rect: true,
    cols: [w.rgb, GOLD, [255, 255, 255]],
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
  const ext3D = fingers.map(([m, j, t]) => bendAngle(P[m], P[j], P[t]) < CFG.BEND_DEG);
  // Second opinion from the flat picture: how far each fingertip reaches from the wrist,
  // compared with its own knuckle. A curled finger reaches much less far than the longest
  // finger. This catches ring + pinky folded behind the hand (back of hand to camera),
  // where the 3D guess can think they're straight. Compared finger-to-finger, so a hand
  // pointing at the camera (every finger looks short) isn't fooled.
  const K = h.keypoints, w2 = K[0];
  const reach = fingers.map(([m, , t]) =>
    dist(K[t].x, K[t].y, w2.x, w2.y) / max(1, dist(K[m].x, K[m].y, w2.x, w2.y)));
  const longest = max(...reach);
  const ext = ext3D.map((e, i) => e && reach[i] > longest * CFG.REACH_RATIO);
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
//  GAME STATE MACHINE (runs on the local computer, or the online host)
// ============================================================
function later(ms, fn) { timers.push({ at: millis() + ms, fn }); }

function runTimers(now) {
  for (let i = timers.length - 1; i >= 0; i--) {
    if (now >= timers[i].at) { const fn = timers[i].fn; timers.splice(i, 1); fn(); }
  }
}

function setState(s) {
  state = s;
  stateStart = millis();

  if (s === 'INTRO') {
    const bName = tourney ? players.blue.label : '', rName = tourney ? players.red.label : '';
    showBanner('IN THE BLUE CORNER...', bName, players.blue.rgb, 1700);
    later(1800, () => showBanner('...AND IN THE RED CORNER!', rName, players.red.rgb, 1700));
    later(3600, () => { fx('bell'); showBanner("LET'S THROW HANDS!", `best of ${rounds}`, GOLD, 1400); });
    later(5000, () => setState('READY'));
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

// the calibrate + START screen. Players who already calibrated stay ready (for replays).
function goCalibrate() {
  timers = [];
  frozen = null; result = null; anim = null;
  banner.text = '';
  for (const p of Object.values(players)) { p.throwPick = null; p.readyFrames = 0; }
  setState('CALIBRATE');
}

function bothReady() { return isReady(players.red) && isReady(players.blue); }

function changeRounds(delta) {
  if (!runsGame()) return;
  rounds = constrain(rounds + delta, 3, 11);
}

function startMatch() {
  if (!runsGame()) return;
  timers = [];
  particles = [];
  roundNum = 1;
  for (const p of Object.values(players)) { p.score = 0; p.lastThrow = null; p.throwPick = null; }
  frozen = null; result = null; anim = null;
  banner.text = '';
  setState('INTRO');
}

function replay() {
  if (runsGame()) goCalibrate();
  else send({ t: 'replay' });
}

function updateGame(now) {
  runTimers(now);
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
        setHint('Lost the rhythm. Start again!');
      }
      break;
    }

    case 'SHOOT_WAIT':
      if (now >= shootAt) {
        fx('flash');
        fx('shake', 8);
        fx('shoot');
        showBanner('SHOOT!', '', GOLD, 700);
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

    case 'CHASE':
      if (chase && now > chase.start + chase.dur + 350) finishChase();
      break;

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
    showBanner("DIDN'T CATCH THAT", `couldn't read ${who}. Hold your throw after SHOOT`, [255, 255, 255], 1700);
    setState('WAIT');
    later(1800, () => setState('READY'));
    return;
  }

  R.throwPick = R.lastThrow = r;
  B.throwPick = B.lastThrow = b;

  if (r === b) {
    showBanner('DRAW!', `both threw ${r}. Go again!`, [255, 255, 255], 1700);
    setState('WAIT');
    later(1800, () => setState('READY'));
    return;
  }

  const winner = BEATS[r] === b ? R : B;
  const loser = other(winner);
  // remember where the loser's hand was frozen - that's the target
  const lr = sideRect(loser.side);
  const target = loser.center
    ? { x: Math.round(loser.center.x), y: Math.round(loser.center.y), size: Math.round(loser.size) }
    : { x: lr.x + lr.w / 2, y: height / 2, size: 90 };
  // only the match-winning round ends in a freeze + finishing move ("FINISH THEM!")
  const matchPoint = winner.score + 1 >= roundsToWin();
  result = { winner, loser, weapon: winner.throwPick, target, matchPoint };
  if (matchPoint) fx('snapshot'); // both computers freeze the loser at the same moment
  showBanner(`${winner.id.toUpperCase()} WINS THE THROW`, `${winner.throwPick} beats ${loser.throwPick}`, winner.rgb, 1100);
  startChase();
}

// ---------- THE CHASE ----------
// The loser's object jumps out of their hand and runs; the winner's chases it around the ring.
// The host rolls the dice once and sends the whole chase (path + outcome) so both screens match.
function startChase() {
  const W = result.winner, L = result.loser;
  const escaped = random() < CFG.ESCAPE_CHANCE;
  const top = CFG.BAR_H + 90, bot = height - 130, lft = 110, rgt = width - 110;
  const pts = [{ x: result.target.x, y: result.target.y }];
  let right = L.side === 'right';
  for (let i = 0; i < 5; i++) { // zig-zag across the ring (only scissors use this crazy route)
    right = !right;
    pts.push({ x: right ? random(width / 2 + 60, rgt) : random(lft, width / 2 - 60), y: random(top, bot) });
  }
  if (escaped) pts.push({ x: random() < 0.5 ? width + 180 : -180, y: random(top, bot) }); // off the edge!
  const wr = sideRect(W.side);
  const from = W.center ? { x: W.center.x, y: W.center.y } : { x: wr.x + wr.w / 2, y: height / 2 };
  chase = {
    id: ++chaseCounter, start: millis() + 900, dur: CFG.CHASE_MS, catchT: 0.86,
    weapon: W.throwPick, prey: L.throwPick, wrgb: W.rgb, lrgb: L.rgb,
    pts: pts.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })),
    from: { x: Math.round(from.x), y: Math.round(from.y) }, escaped,
  };
  if (isHost()) outEvents.push({ n: 'chase', v: { ...chase } });
  setState('CHASE');
  const outcomeAt = 900 + CFG.CHASE_MS * (escaped ? 0.97 : chase.catchT);
  if (escaped) later(outcomeAt, () => showBanner('GOT AWAY!', 'no point this round. Go again!', L.rgb, 1800));
  else if (result.matchPoint) later(outcomeAt, () => { fx('flash'); fx('bell'); showBanner('FINISH THEM!', `${W.label}: reach over and end it`, W.rgb, 1600); });
  else later(outcomeAt, () => showBanner('GOTCHA!', `point to ${W.label}`, W.rgb, 1100));
}

function finishChase() {
  const escaped = chase.escaped;
  chase = null;
  if (escaped) {
    setState('WAIT');
    later(1500, () => setState('READY')); // same round number: the win didn't count
  } else if (result.matchPoint) {
    setState('ATTACK_PROMPT'); // the finishing move
  } else {
    finishAttack(); // a normal round: the catch scores the point, no freeze
  }
}

// position along the loser's escape route (a smooth curve through its waypoints), u = 0..1
function chasePath(c, u) {
  const P = c.pts, n = P.length - 1;
  const f = constrain(u, 0, 1) * n;
  const i = min(floor(f), n - 1), t = f - i;
  const p0 = P[max(i - 1, 0)], p1 = P[i], p2 = P[i + 1], p3 = P[min(i + 2, n)];
  return { x: curvePoint(p0.x, p1.x, p2.x, p3.x, t), y: curvePoint(p0.y, p1.y, p2.y, p3.y, t) };
}

function drawChase(now) {
  if (state !== 'CHASE' || !chase) return;
  const c = chase;
  const t = (now - c.start) / c.dur;
  const bob = sin(now * 0.04) * 4;

  if (t < 0) { // the loser's object pops out of their hand, startled
    const pop = constrain(1 + t / 0.25, 0, 1);
    drawPrey(c, c.pts[0].x, c.pts[0].y - 20 * pop + bob, pop, now, true);
    return;
  }
  const tt = constrain(t, 0, 1);
  const caughtNow = !c.escaped && tt >= c.catchT;
  const u = c.escaped ? tt : min(tt, c.catchT);
  const { prey, hunter, tilt } =
    c.weapon === 'rock' ? rockChase(c, u) : c.weapon === 'paper' ? paperChase(c, u) : scissorsChase(c, u, tt);
  if (caughtNow && c.weapon !== 'paper') { hunter.x = prey.x; hunter.y = prey.y; }

  // the trail behind the chaser
  c.trail = c.trail || [];
  const last = c.trail[c.trail.length - 1];
  if (!last || dist(last.x, last.y, hunter.x, hunter.y) > 3) c.trail.push({ x: hunter.x, y: hunter.y });
  if (c.trail.length > 70) c.trail.shift();
  const moving = !caughtNow && tt < 1;
  const heading = last ? atan2(hunter.y - last.y, hunter.x - last.x) : 0;
  c.dist = (c.dist || 0) + (last ? dist(last.x, last.y, hunter.x, hunter.y) : 0);

  if (c.weapon === 'scissors') {
    snipTrail(c.trail);
    if (moving && (!c.lastFx || now - c.lastFx > 110)) { snip(); c.lastFx = now; }
  } else if (c.weapon === 'rock') {
    if (moving) {
      if (!a11y.calm) shakeAmt = max(shakeAmt, 4); // the ground shakes
      if (frameCount % 2 === 0) spawn(hunter.x, hunter.y + 34, 1, { spd: 2.5, g: 0.1, life: 30, size: [6, 14], cols: [[150, 135, 115], [120, 110, 100]] });
      if (!c.lastFx || now - c.lastFx > 240) { rumble(); c.lastFx = now; }
    }
  } else if (c.weapon === 'paper') {
    windTrail(c.trail, now);
    if (moving && (!c.lastFx || now - c.lastFx > 900)) { swoosh(); c.lastFx = now; }
  }

  // the loser's object runs (and gets squashed when it's caught). A rock just sits and trembles
  // while the paper drifts in: it's too heavy to run.
  const preyBob = caughtNow ? 0 : c.weapon === 'paper' ? sin(now * 0.09) * 2 : bob;
  if (prey.x > -150 && prey.x < width + 150) drawPrey(c, prey.x, prey.y + preyBob, 1, now, !caughtNow && !(c.escaped && tt > 0.7), caughtNow);

  // the winner's object chases
  push();
  if (c.weapon === 'rock') {
    translate(hunter.x, hunter.y);
    rotate(c.dist / 45); // rolling
    drawRock(0, 0, 1.1, 1.1);
  } else if (c.weapon === 'scissors') {
    drawScissors(hunter.x, hunter.y, heading, abs(sin(now * 0.03)), c.wrgb, 1.8);
  } else {
    translate(hunter.x, hunter.y);
    rotate(tilt || 0); // a gentle sway on the breeze, not a spin
    drawWeapon('paper', 0, 0, 80, c.wrgb);
  }
  pop();

  if (caughtNow && !c.hit) { // the moment of the catch
    c.hit = true;
    if (c.weapon === 'paper') { // paper settles over the rock: a soft landing
      swoosh();
      tone(220, 0.25, { vol: 0.25, endFreq: 140 });
      if (!a11y.calm) shakeAmt = 4;
      spawn(prey.x, prey.y + 30, 14, { spd: 3, g: 0.05, life: 45, size: [4, 8], cols: [[255, 255, 255], c.wrgb] });
    } else {
      thud();
      if (!a11y.calm) shakeAmt = 14;
      spawn(prey.x, prey.y, 26, { spd: 7, g: 0.15, life: 40, size: [5, 10], cols: [GOLD, [255, 255, 255], c.wrgb] });
    }
  }
}

// SCISSORS: the craziest. The loser's object zig-zags all over the ring and the scissors snip after it.
function scissorsChase(c, u, tt) {
  const lag = c.escaped ? 0.2 + 0.06 * tt : 0.2 * (1 - smoothstep01((tt - 0.4) / (c.catchT - 0.4)));
  const prey = chasePath(c, u);
  let hunter;
  if (u - lag >= 0) hunter = chasePath(c, u - lag);
  else {
    const start = chasePath(c, 0), s = constrain((u - lag + 0.2) / 0.2, 0, 1);
    hunter = { x: lerp(c.from.x, start.x, s), y: lerp(c.from.y, start.y, s) };
  }
  return { prey, hunter };
}

// ROCK: a straight line. The scissors run flat out for the edge; the rock rolls after them.
function rockChase(c, u) {
  const T = c.pts[0], F = c.from;
  const dir = T.x >= F.x ? 1 : -1;
  const edge = dir > 0 ? width - 90 : 90;
  const L = abs(edge - T.x), G = abs(T.x - F.x);
  let sp, sh;
  if (c.escaped) { // the prey makes it off the edge; the rock runs out of steam
    sp = (L + 260) * pow(u, 0.7);
    sh = (G + sp) * 0.8 * pow(u, 1.4);
  } else { // the rock closes the gap right at the catch
    const k = u / c.catchT;
    sp = L * pow(k, 0.6); // the prey bolts right away
    sh = (G + sp) * pow(k, 1.6);
  }
  const y = T.y;
  return {
    prey: { x: T.x + dir * sp, y },
    hunter: { x: F.x + dir * sh, y: lerp(F.y, y, smoothstep01(u / 0.2)) }, // drops onto the line, then straight
  };
}

// PAPER: drifts slowly across on the wind toward the rock, swaying gently.
// Caught = it lands on the rock and covers it. Escaped = a gust carries it up and away.
function paperChase(c, u) {
  const T = c.pts[0], F = c.from;
  const dir = T.x >= F.x ? 1 : -1;
  let x, y, e;
  if (!c.escaped) {
    e = 0.5 - 0.5 * cos(PI * min(u / c.catchT, 1)); // ease in and out: it settles softly
    const cx = (F.x + T.x) / 2, cy = min(F.y, T.y) - 150;     // a lazy arc
    x = sq(1 - e) * F.x + 2 * (1 - e) * e * cx + sq(e) * T.x;
    y = sq(1 - e) * F.y + 2 * (1 - e) * e * cy + sq(e) * (T.y - 12);
  } else {
    e = u;
    const cx = T.x, cy = T.y - 230;                            // sails right over the rock...
    const ex = dir > 0 ? width + 220 : -220, ey = T.y - 300;   // ...and off the edge
    x = sq(1 - e) * F.x + 2 * (1 - e) * e * cx + sq(e) * ex;
    y = sq(1 - e) * F.y + 2 * (1 - e) * e * cy + sq(e) * ey;
  }
  const settle = c.escaped ? 1 : 1 - e; // the sway calms down as it lands
  y += sin(e * TWO_PI * 2) * 34 * settle;
  const tilt = sin(e * TWO_PI * 2 + 0.8) * 0.22 * settle;
  return { prey: { x: T.x, y: T.y }, hunter: { x, y }, tilt };
}

function drawPrey(c, x, y, sc, now, scared, squashed = false) {
  push();
  translate(x, y);
  scale(sc * (squashed ? 1.25 : 1), sc * (squashed ? 0.6 : 1));
  drawWeapon(c.prey, 0, 0, 72, c.lrgb, -HALF_PI, 0.5);
  pop();
  if (scared && sc > 0.5) outlined('!', x + 46, y - 56 + sin(now * 0.05) * 3, 40, GOLD, { weight: 2.5, drop: 3 });
}

function smoothstep01(x) { x = constrain(x, 0, 1); return x * x * (3 - 2 * x); }

// scissors leave a dashed zig-zag cut behind them
function snipTrail(tr) {
  if (tr.length < 3) return;
  const ctx = drawingContext;
  for (const [col, wt] of [[NAVY, 6], [[255, 255, 255], 3]]) {
    ctx.save();
    ctx.setLineDash([10, 7]);
    noFill();
    stroke(...col);
    strokeWeight(wt);
    beginShape();
    for (let i = 1; i < tr.length; i++) {
      const a = tr[i - 1], b = tr[i];
      const ang = atan2(b.y - a.y, b.x - a.x) + HALF_PI;
      const zig = (i % 2 ? 6 : -6);
      vertex(b.x + cos(ang) * zig, b.y + sin(ang) * zig);
    }
    endShape();
    ctx.restore();
  }
}

// paper rides a gust: wispy wind lines trailing behind it
function windTrail(tr, now) {
  if (tr.length < 4) return;
  noFill();
  for (const [off, col, wt] of [[-22, [27, 31, 59, 110], 6], [0, [27, 31, 59, 110], 6], [22, [27, 31, 59, 110], 6],
                                [-22, [255, 255, 255, 220], 3], [0, [255, 255, 255, 220], 3], [22, [255, 255, 255, 220], 3]]) {
    stroke(...col);
    strokeWeight(wt);
    beginShape();
    const startI = max(1, tr.length - 28);
    for (let i = startI; i < tr.length; i++) {
      const a = tr[i - 1], b = tr[i];
      const ang = atan2(b.y - a.y, b.x - a.x) + HALF_PI;
      const wave = sin(i * 0.6 + now * 0.01) * 5;
      vertex(b.x + cos(ang) * (off + wave), b.y + sin(ang) * (off + wave));
    }
    endShape();
  }
}

function takeSnapshot() {
  const L = result.loser;
  const r = sideRect(L.side);

  // 1) grab the loser's half and make it a gray still frame
  frozen = get(r.x, 0, r.w, height);
  frozen.filter(GRAY);
  // 2) paint their throw (rock / paper / scissors) over their hand, then grab it again
  image(frozen, r.x, 0, r.w, height);
  drawWeapon(L.throwPick, result.target.x, result.target.y, result.target.size, L.rgb, -HALF_PI, 0.6);
  frozen = get(r.x, 0, r.w, height);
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
  const r = sideRect(result.loser.side);
  anim = makeAnim(result.weapon, r.x, r.w, result.target);
  anim.id = ++animCounter;
  if (isHost()) outEvents.push({ n: 'anim', v: { ...anim } }); // guest plays the same animation
  setState('ATTACK');

  const w = result.winner;
  if (anim.weapon === 'rock') showBanner('SMASH!', '', w.rgb, 900);
  if (anim.weapon === 'paper') { fx('swoosh'); later(anim.dur * 0.45, () => showBanner('WRAPPED!', '', w.rgb, 900)); }
  if (anim.weapon === 'scissors') later(anim.dur * 0.4, () => showBanner('SNIP SNIP!', '', w.rgb, 900));
}

function finishAttack() {
  const w = result.winner;
  w.score++;
  if (w.score >= roundsToWin()) {
    banner.text = '';
    particles = [];
    setState('MATCH_OVER');
    fx('ding3');
    fx('flash');
  } else {
    showBanner(`ROUND ${roundNum} TO ${w.id.toUpperCase()}`, `blue ${players.blue.score} - ${players.red.score} red`, w.rgb, 1800);
    setState('WAIT');
    later(1900, () => { roundNum++; setState('READY'); });
  }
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
  if (state === 'CHASE') return; // the freeze only shows once the loser is caught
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
//  LOOK: little drawing helpers shared by every screen
// ============================================================
// chunky Flash-style text: thick navy outline plus a drop shadow
function outlined(str, x, y, size, col, opts = {}) {
  const w = opts.weight ?? size * 0.09;
  const drop = opts.drop ?? size * 0.08;
  push();
  textFont(TITLE_FONT);
  textSize(size);
  textAlign(opts.align ?? CENTER, CENTER);
  strokeJoin(ROUND);
  stroke(...NAVY);
  strokeWeight(w * 2);
  fill(...NAVY);
  text(str, x, y + drop);
  fill(...col);
  text(str, x, y);
  pop();
}

function sunburst(cx, cy, c1, c2) {
  noStroke();
  fill(...c1);
  rect(0, 0, width, height);
  fill(...c2);
  const n = 40, R = 2000;
  for (let i = 0; i < n; i += 2) {
    const a1 = (i / n) * TWO_PI, a2 = ((i + 1) / n) * TWO_PI;
    triangle(cx, cy, cx + cos(a1) * R, cy + sin(a1) * R, cx + cos(a2) * R, cy + sin(a2) * R);
  }
}

function frameBorder() {
  noFill();
  stroke(...NAVY);
  strokeWeight(16);
  rect(0, 0, width, height);
}

// a glossy 2000s button; registers a click area
function glossyButton(x, y, w, h, cols, label, sub, txtCol, fn, disabled = false) {
  const c = disabled ? [[214, 214, 222], [190, 190, 200], [170, 170, 182]] : cols;
  const y0 = y;
  noStroke();
  fill(...NAVY);
  rect(x, y + 6, w, h, 16);
  y += pressOffset(label); // pushed in
  const g = drawingContext.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, `rgb(${c[0]})`);
  g.addColorStop(0.55, `rgb(${c[1]})`);
  g.addColorStop(1, `rgb(${c[2]})`);
  drawingContext.fillStyle = g;
  stroke(...NAVY);
  strokeWeight(4);
  drawingContext.beginPath();
  drawingContext.roundRect(x, y, w, h, 16);
  drawingContext.fill();
  drawingContext.stroke();
  noStroke();
  fill(0, 0, 0, 0); // p5 remembers its last fill; reset it after painting the gradient by hand
  fill(...(disabled ? [110, 110, 128] : txtCol));
  textAlign(CENTER, CENTER);
  textFont(TITLE_FONT);
  textSize(sub ? 30 : 34);
  text(label, x + w / 2, y + (sub ? h * 0.4 : h * 0.54));
  if (sub) {
    textFont(BODY_FONT);
    textStyle(BOLD);
    textSize(14);
    text(sub, x + w / 2, y + h * 0.76);
    textStyle(NORMAL);
  }
  addButton(x, y0, w, h + 6, fn, disabled, label);
}

const BTN_YELLOW = [[255, 240, 122], [255, 210, 31], [242, 183, 5]];
const BTN_NAVY = [[77, 85, 133], [46, 52, 96], [27, 31, 59]];
const BTN_GREEN = [[123, 227, 143], [45, 190, 78], [30, 154, 58]];
const BTN_WHITE = [[255, 255, 255], [255, 255, 255], [236, 238, 244]];

// round white icon button: 'sound', 'help', 'eye' or 'home'
function iconButton(cx, cy, kind, fn) {
  const d = 48, key = kind + cx, cy0 = cy;
  noStroke();
  fill(...NAVY);
  circle(cx, cy + 4, d);
  cy += pressOffset(key);
  fill(255);
  stroke(...NAVY);
  strokeWeight(4);
  circle(cx, cy, d);
  stroke(...NAVY);
  strokeWeight(2.6);
  noFill();
  push();
  translate(cx - 12, cy - 12); // icons are drawn on a 24x24 grid
  if (kind === 'sound') {
    fill(...NAVY);
    beginShape(); vertex(4, 9); vertex(8, 9); vertex(13, 5); vertex(13, 19); vertex(8, 15); vertex(4, 15); endShape(CLOSE);
    noFill();
    if (muted) { line(16, 9, 22, 15); line(22, 9, 16, 15); }
    else { arc(13, 12, 9, 9, -QUARTER_PI, QUARTER_PI); arc(13, 12, 16, 16, -QUARTER_PI, QUARTER_PI); }
  } else if (kind === 'help') {
    strokeWeight(3);
    arc(12, 9, 7, 7, PI, TWO_PI + QUARTER_PI);
    line(13.5, 11.5, 12, 14.5);
    point(12, 19);
  } else if (kind === 'eye') {
    beginShape(); vertex(2, 12); quadraticVertex(12, 2, 22, 12); quadraticVertex(12, 22, 2, 12); endShape();
    circle(12, 12, 6);
  } else if (kind === 'home') {
    beginShape(); vertex(4, 12); vertex(12, 5); vertex(20, 12); endShape();
    beginShape(); vertex(7, 10); vertex(7, 19); vertex(17, 19); vertex(17, 10); endShape();
  }
  pop();
  addButton(cx - d / 2, cy0 - d / 2, d, d + 4, fn, false, key);
}

function toggleSound() { muted = !muted; }

// a white fighter card with a colored header strip; returns the inside box
function fighterCard(x, y, w, h, p) {
  noStroke();
  fill(...NAVY);
  rect(x, y + 8, w, h, 22);
  fill(255);
  stroke(...NAVY);
  strokeWeight(5);
  rect(x, y, w, h, 22);
  noStroke();
  fill(...p.rgb);
  rect(x + 2.5, y + 2.5, w - 5, 44, 20, 20, 0, 0);
  textAlign(CENTER, CENTER);
  textFont(TITLE_FONT);
  textSize(26);
  fill(...onColor(p.rgb));
  text(p.label, x + w / 2, y + 28);
  return { x: x + 16, y: y + 46 + 16, w: w - 32, h: h - 46 - 32 };
}

// rock / paper / scissors drawn as a little icon, s = size in px
function gestureIcon(type, cx, cy, s) {
  push();
  translate(cx - s / 2, cy - s / 2);
  scale(s / 48);
  stroke(...NAVY);
  strokeWeight(3);
  strokeJoin(ROUND);
  if (type === 'rock') {
    fill(201, 196, 188);
    beginShape(); vertex(8, 30); vertex(14, 15); vertex(27, 9); vertex(40, 13); vertex(44, 28); vertex(37, 40); vertex(19, 42); endShape(CLOSE);
    noFill();
    beginShape(); vertex(22, 18); vertex(26, 25); vertex(22, 31); endShape();
  } else if (type === 'paper') {
    fill(251, 248, 236);
    rect(11, 6, 26, 36, 2);
    stroke(47, 123, 255);
    strokeWeight(2);
    for (const yy of [15, 21, 27]) line(16, yy, 32, yy);
    line(16, 33, 26, 33);
  } else if (type === 'scissors') {
    noFill();
    circle(15, 37, 12);
    circle(33, 37, 12);
    line(18, 32, 36, 6);
    line(30, 32, 12, 6);
  }
  pop();
}

// a circular photo with a colored ring (or a "?" while we don't have one yet)
function portraitCircle(p, cx, cy, d, ring, gray = false) {
  noStroke();
  fill(...ring);
  circle(cx, cy, d + ring_w(d) * 2);
  const ctx = drawingContext;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, d / 2, 0, TWO_PI);
  ctx.clip();
  if (p.portrait) {
    let img = p.portrait;
    if (gray) {
      if (!p.portraitGray || p.portraitGraySrc !== p.portrait) {
        p.portraitGray = p.portrait.get();
        p.portraitGray.filter(GRAY);
        p.portraitGraySrc = p.portrait;
      }
      img = p.portraitGray;
    }
    image(img, cx - d / 2, cy - d / 2, d, d);
  } else {
    fill(236, 238, 244);
    rect(cx - d / 2, cy - d / 2, d, d);
    fill(150, 152, 170);
    textAlign(CENTER, CENTER);
    textFont(TITLE_FONT);
    textSize(d * 0.5);
    text('?', cx, cy + d * 0.04);
  }
  ctx.restore();
}
function ring_w(d) { return max(4, d * 0.06); }

function pill(str, cx, cy, size, bg, fg) {
  size *= uiScale();
  if (a11y.contrast) { bg = [0, 0, 0]; fg = [255, 255, 255]; }
  textFont(BODY_FONT);
  textStyle(BOLD);
  textSize(size);
  const w = textWidth(str) + size * 1.6;
  noStroke();
  fill(...bg);
  rect(cx - w / 2, cy - size * 0.95, w, size * 1.9, size);
  fill(...fg);
  textAlign(CENTER, CENTER);
  text(str, cx, cy + 1);
  textStyle(NORMAL);
  return w;
}

// ============================================================
//  SCREEN 1: HOME
// ============================================================
function drawHome(now) {
  sunburst(width / 2, height * 0.46, [255, 198, 41], [255, 174, 18]);
  frameBorder();

  iconButton(48, 48, 'sound', toggleSound);
  iconButton(48, 110, 'help', () => openModal(ui.help));
  iconButton(48, 172, 'eye', () => openModal(ui.a11y));

  const top = 92;
  pill('ROCK · PAPER · SCISSORS', width / 2, top, 18, NAVY, [255, 255, 255]);
  push();
  textFont(TITLE_FONT);
  textSize(118);
  const full = textWidth('THROW HANDS');
  pop();
  const ts = min(118, (118 * (width - 240)) / full); // shrink on narrow screens so it clears the side buttons
  push();
  textFont(TITLE_FONT);
  textSize(ts);
  const wThrow = textWidth('THROW '), wHands = textWidth('HANDS');
  pop();
  const tx = width / 2 - (wThrow + wHands) / 2;
  outlined('THROW', tx, top + 92, ts, players.red.rgb, { align: LEFT });
  outlined('HANDS', tx + wThrow, top + 92, ts, players.blue.rgb, { align: LEFT });

  const cardW = 240, cardH = 256, cardY = top + 176;
  const inBlue = fighterCard(width / 2 - 231 - cardW / 2, cardY, cardW, cardH, players.blue);
  const inRed = fighterCard(width / 2 + 231 - cardW / 2, cardY, cardW, cardH, players.red);
  homeCard(inBlue, players.blue);
  homeCard(inRed, players.red);
  outlined('VS', width / 2, cardY + cardH / 2, 96, [255, 255, 255]);

  const by = cardY + cardH + 40;
  glossyButton(width / 2 - 368, by, 228, 70, BTN_YELLOW, 'LOCAL', '2 players · 1 camera', NAVY, startLocal);
  glossyButton(width / 2 - 120, by, 240, 70, BTN_NAVY, 'ONLINE', 'play with a room code', [255, 255, 255], openOnline);
  glossyButton(width / 2 + 140, by, 228, 70, BTN_GREEN, 'TOURNAMENT', '4, 8 or 16 players', [255, 255, 255], openTourneySetup);

  textFont(BODY_FONT);
  textStyle(BOLD);
  textSize(16);
  fill(...NAVY);
  text(`BEST OF ${rounds} · FIRST TO ${roundsToWin()} TAKES THE BELT`, width / 2, height - 30);
  textStyle(NORMAL);
}

// Each home card is a live window on that half of the camera. Hold a hand up in it
// and the bar fills; when it's full, the hand photo is snapped. Tap the card to retake.
function homeCard(box, p) {
  noStroke();
  fill(44, 46, 58);
  rect(box.x, box.y, box.w, box.h, 14);
  const ctx = drawingContext;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(box.x, box.y, box.w, box.h, 14);
  ctx.clip();
  if (p.portrait) {
    // the photo, cropped to fill the card
    const s = max(box.w, box.h);
    image(p.portrait, box.x + (box.w - s) / 2, box.y + (box.h - s) / 2, s, s);
  } else if (video && video.elt && video.elt.readyState >= 2) {
    // this card's half of the camera: the full frame is laid out twice the card's width
    const left = p.side === 'left';
    const virt = { x: left ? box.x : box.x - box.w, y: box.y, w: box.w * 2, h: box.h };
    drawCover(video.elt, virt, box);
    fill(27, 31, 59, 110);
    rect(box.x, box.y, box.w, box.h);
  }
  ctx.restore();

  textAlign(CENTER, CENTER);
  if (p.portrait) {
    pill('✓ READY', box.x + box.w / 2, box.y + 22, 13, [45, 190, 78], [14, 42, 20]);
    pill('tap to retake', box.x + box.w / 2, box.y + box.h - 20, 12, [27, 31, 59, 200], [255, 255, 255]);
    addButton(box.x, box.y, box.w, box.h, () => setPortrait(p, null), false, 'retake-' + p.id);
  } else {
    const prog = p.readyFrames / CFG.CALIBRATE_FRAMES;
    fill(255);
    textFont(BODY_FONT);
    textStyle(BOLD);
    textSize(15 * uiScale());
    text(p.pts ? 'Hold still...' : 'Hold a hand up here', box.x + box.w / 2, box.y + box.h / 2);
    textStyle(NORMAL);
    noStroke();
    fill(255, 255, 255, 70);
    rect(box.x + 16, box.y + box.h - 26, box.w - 32, 10, 5);
    fill(...GOLD);
    rect(box.x + 16, box.y + box.h - 26, (box.w - 32) * prog, 10, 5);
    // where the camera sees the hand, as gray dots
    if (p.pts) {
      const left = p.side === 'left';
      for (const q of p.pts) {
        const cx = box.x + (q.x - (left ? 0 : width / 2)) / (width / 2) * box.w;
        const cy = box.y + q.y / height * box.h;
        if (cx > box.x && cx < box.x + box.w && cy > box.y && cy < box.y + box.h) {
          fill(230, 230, 236, 200);
          circle(cx, cy, 5);
        }
      }
    }
  }
}

// ============================================================
//  SCREEN 3: CALIBRATE + START  (screen 2 is the HTML online pop-up)
// ============================================================
function drawCalibrate(now) {
  for (const p of [players.blue, players.red]) {
    const left = p.side === 'left';
    const cx = left ? 32 + 48 : width - 32 - 48;
    portraitCircle(p, cx, 76, 84, p.rgb);
    const tx = left ? cx + 62 : cx - 62;
    outlined(p.label, tx, 60, 28, [255, 255, 255], { align: left ? LEFT : RIGHT, weight: 2.5, drop: 3 });
    const mine = role === 'local' || p.id === myId;
    const msg = isReady(p) ? '✓ HAND READY' : mine ? 'HOLD YOUR HAND UP...' : 'WAITING FOR THEIR PHOTO...';
    textFont(BODY_FONT);
    textStyle(BOLD);
    textSize(15);
    const bw = textWidth(msg) + 28;
    const bx = left ? tx : tx - bw;
    noStroke();
    fill(...NAVY);
    rect(bx - 3, 86, bw + 6, 32, 16);
    fill(...(isReady(p) ? [45, 190, 78] : GOLD));
    rect(bx, 89, bw, 26, 13);
    if (!isReady(p) && p.readyFrames > 0) { // calibration progress
      fill(255, 255, 255, 150);
      rect(bx, 89, bw * (p.readyFrames / CFG.CALIBRATE_FRAMES), 26, 13);
    }
    fill(...(isReady(p) ? [14, 42, 20] : NAVY));
    textAlign(CENTER, CENTER);
    text(msg, bx + bw / 2, 102);
    textStyle(NORMAL);
  }
  iconButton(width / 2 - 34, 48, 'sound', toggleSound);
  iconButton(width / 2 + 34, 48, 'home', backToMenu);

  // the START card
  const w = 400, h = 340, x = width / 2 - w / 2, y = height * 0.55 - h / 2;
  noStroke();
  fill(...NAVY);
  rect(x, y + 10, w, h, 26);
  fill(255);
  stroke(...NAVY);
  strokeWeight(6);
  rect(x, y, w, h, 26);
  noStroke();
  fill(...NAVY);
  textAlign(CENTER, CENTER);
  textFont(TITLE_FONT);
  textSize(34);
  text('GET READY', width / 2, y + 42);
  textFont(BODY_FONT);
  textStyle(BOLD);
  textSize(14);
  text('ROUNDS', width / 2, y + 78);

  const host = runsGame();
  const sy = y + 124;
  iconStep(width / 2 - 80, sy, '−', () => changeRounds(-2), !host || rounds <= 3);
  iconStep(width / 2 + 80, sy, '+', () => changeRounds(2), !host || rounds >= 11);
  fill(255, 244, 194);
  stroke(...NAVY);
  strokeWeight(4);
  rect(width / 2 - 42, sy - 32, 84, 64, 14);
  noStroke();
  fill(...NAVY);
  textFont(TITLE_FONT);
  textSize(42);
  text(rounds, width / 2, sy + 4);
  textFont(BODY_FONT);
  textStyle(BOLD);
  textSize(15);
  text(`Best of ${rounds} · first to ${roundsToWin()} wins`, width / 2, sy + 52);
  textStyle(NORMAL);

  const ready = bothReady();
  glossyButton(x + 28, y + 212, w - 56, 70, BTN_GREEN, host ? 'START' : 'HOST STARTS', null, [255, 255, 255], startMatch, !host || !ready);
  textFont(BODY_FONT);
  textStyle(BOLD);
  textSize(14);
  fill(74, 78, 106);
  noStroke();
  textAlign(CENTER, CENTER);
  const note = ready ? ['Both fighters are ready!', '']
    : role === 'local' ? ['Blue stands on the left, red on the right.', 'Hold a hand up to calibrate.']
    : ['Hold a hand up on each side', 'to calibrate.'];
  textSize(14 * uiScale());
  text(note[0], width / 2, y + h - 40);
  text(note[1], width / 2, y + h - 21);
  textStyle(NORMAL);
}

// small round + / - button
function iconStep(cx, cy, label, fn, disabled) {
  const cy0 = cy;
  noStroke();
  fill(...NAVY);
  circle(cx, cy + 4, 50);
  cy += pressOffset('step' + label);
  fill(...(disabled ? [214, 214, 222] : [255, 255, 255]));
  stroke(...NAVY);
  strokeWeight(4);
  circle(cx, cy, 50);
  noStroke();
  fill(...(disabled ? [140, 140, 155] : NAVY));
  textAlign(CENTER, CENTER);
  textFont(TITLE_FONT);
  textSize(30);
  text(label, cx, cy + 3);
  addButton(cx - 25, cy0 - 25, 50, 54, fn, disabled, 'step' + label);
}

// ============================================================
//  SCREEN 4: FIGHT
// ============================================================
// the "rope" down the middle: a pulsing blue glow
function drawCenterLine(now) {
  const pulse = a11y.calm ? 0.6 : 0.5 + 0.5 * sin(now * 0.005);
  const ctx = drawingContext;
  ctx.save();
  ctx.shadowColor = 'rgba(47,123,255,0.95)';
  ctx.shadowBlur = 12 + 24 * pulse;
  stroke(156, 192, 255);
  strokeWeight(6);
  line(width / 2, CFG.BAR_H, width / 2, height);
  line(width / 2, CFG.BAR_H, width / 2, height); // twice = a stronger glow
  ctx.restore();
}

// While the announcer calls each corner, that whole half of the ring lights up on all four sides
function drawIntroGlow(now) {
  const el = now - stateStart;
  const B = players.blue, R = players.red;
  const who = el < 1800 ? [B] : el < 3600 ? [R] : [B, R];
  const pulse = a11y.calm ? 0.7 : 0.55 + 0.45 * sin(now * 0.008);
  const ctx = drawingContext;
  for (const p of who) {
    const r = sideRect(p.side);
    const col = el < 3600 ? p.rgb : GOLD;
    ctx.save();
    ctx.beginPath();
    ctx.rect(r.x, r.y, r.w, r.h);
    ctx.clip(); // glow only inside that half
    ctx.shadowColor = `rgba(${col}, 0.95)`;
    ctx.shadowBlur = 30 + 40 * pulse;
    noFill();
    stroke(...col);
    strokeWeight(14);
    for (let i = 0; i < 3; i++) rect(r.x + 3, r.y + 3, r.w - 6, r.h - 6, 10); // drawn 3 times = brighter glow
    ctx.restore();
  }
}

// The winner gets a big bouncing arrow pointing at the frozen loser: "GO ATTACK RED →"
function drawAttackArrow(now) {
  if (state !== 'ATTACK_PROMPT' || !result) return;
  if (isOnline() && result.winner.id !== myId) return; // the loser gets a warning in the bottom bar instead
  const w = result.winner, l = result.loser;
  const dir = l.side === 'right' ? 1 : -1;
  const bob = a11y.calm ? 0 : sin(now * 0.012) * 14;
  const word = `FINISH ${l.id.toUpperCase()}!`;
  const y = height - 112;
  push();
  textFont(TITLE_FONT);
  textSize(44);
  const tw = textWidth(word);
  pop();
  const arrowW = 110, gap = 22, total = tw + gap + arrowW;
  const left = width / 2 - total / 2;
  // text on the winner's side, arrow on the loser's side
  const textX = dir > 0 ? left + tw / 2 : left + arrowW + gap + tw / 2;
  const ax = (dir > 0 ? left + tw + gap + arrowW / 2 : left + arrowW / 2) + bob * dir;
  outlined(word, textX, y, 44, w.rgb);
  push();
  translate(ax, y);
  scale(dir, 1);
  stroke(...NAVY);
  strokeWeight(5);
  strokeJoin(ROUND);
  fill(...NAVY);
  arrowShape(0, 5);
  fill(...GOLD);
  arrowShape(0, 0);
  pop();
}

// a chunky right-pointing arrow centered on (0, oy)
function arrowShape(ox, oy) {
  beginShape();
  vertex(ox - 55, oy - 14);
  vertex(ox + 5, oy - 14);
  vertex(ox + 5, oy - 34);
  vertex(ox + 55, oy);
  vertex(ox + 5, oy + 34);
  vertex(ox + 5, oy + 14);
  vertex(ox - 55, oy + 14);
  endShape(CLOSE);
}

function drawFightHUD(now) {
  const narrow = width < 1180; // 4:3-ish screens: shorter corner names so the bar fits
  // top bar
  noStroke();
  fill(...NAVY, a11y.contrast ? 255 : 235);
  rect(0, 0, width, CFG.BAR_H);
  for (const p of [players.blue, players.red]) {
    const left = p.side === 'left';
    const pcx = left ? 18 + 28 : width - 18 - 28;
    portraitCircle(p, pcx, CFG.BAR_H / 2, 52, p.rgb);
    textFont(TITLE_FONT);
    textSize(26);
    const nx = left ? pcx + 42 : pcx - 42;
    const name = narrow ? p.label.replace(' CORNER', '') : p.label;
    fill(255);
    textAlign(left ? LEFT : RIGHT, CENTER);
    text(name, nx, CFG.BAR_H / 2 + 3);
    const dotsX = left ? nx + textWidth(name) + 18 : nx - textWidth(name) - 18;
    for (let i = 0; i < roundsToWin(); i++) {
      const dx = left ? dotsX + i * 26 + 9 : dotsX - i * 26 - 9;
      stroke(255);
      strokeWeight(3);
      if (i < p.score) fill(...p.rgb); else noFill();
      circle(dx, CFG.BAR_H / 2, 18);
    }
    noStroke();
  }
  textAlign(CENTER, CENTER);
  textFont(TITLE_FONT);
  textSize(30);
  fill(...GOLD);
  text(`ROUND ${roundNum}`, width / 2, CFG.BAR_H / 2 - 4);
  textFont(BODY_FONT);
  textStyle(BOLD);
  textSize(12);
  fill(201, 198, 214);
  text(`BEST OF ${rounds}`, width / 2, CFG.BAR_H / 2 + 22);
  textStyle(NORMAL);
  const io = narrow ? 112 : 140;
  iconButton(width / 2 - io, CFG.BAR_H / 2 - 2, 'sound', toggleSound);
  iconButton(width / 2 + io, CFG.BAR_H / 2 - 2, 'home', backToMenu);

  // last throw tiles in the bottom corners (symbols instead of words)
  for (const p of [players.blue, players.red]) {
    if (!p.lastThrow) continue;
    const left = p.side === 'left';
    const cx = left ? 20 + 42 : width - 20 - 42;
    pill('LAST THROW', cx, height - 124, 12, NAVY, [255, 255, 255]);
    noStroke();
    fill(...NAVY);
    rect(cx - 42, height - 104 + 5, 84, 84, 18);
    fill(255);
    stroke(...p.rgb);
    strokeWeight(5);
    rect(cx - 42, height - 104, 84, 84, 18);
    gestureIcon(p.lastThrow, cx, height - 62, 50);
  }

  drawAttackArrow(now);

  // what to do now
  const msg = promptText();
  if (msg) pill(msg, width / 2, height - 36, 20, [27, 31, 59, 225], [255, 255, 255]);
  if (now - hint.t < 1500) outlined(hint.text, width / 2, height - 96, 30, GOLD, { weight: 2.5, drop: 3 });
}

function promptText() {
  switch (state) {
    case 'READY': return 'Both fighters: make a FIST';
    case 'COUNTDOWN': return `Pump your fists TOGETHER!   ${beatCount} / 3`;
    case 'READING': return 'THROW!';
    case 'CHASE': return 'THE CHASE IS ON! (1 in 3 get away...)';
    case 'ATTACK_PROMPT': {
      if (role === 'local' || result.winner.id === myId) return 'FINISH THEM: reach across and touch their frozen hand';
      return `Uh oh... ${result.winner.label} is coming for you. Brace yourself!`;
    }
  }
  return '';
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

    if (showDebug) { // how the computer reads your hand: quiet gray dots and lines
      stroke(...(a11y.contrast ? [255, 255, 255, 220] : [210, 212, 222, 140]));
      strokeWeight(2);
      for (const [i, j] of HAND_LINKS) line(p.pts[i].x, p.pts[i].y, p.pts[j].x, p.pts[j].y);
      noStroke();
      fill(...(a11y.contrast ? [255, 255, 255] : [232, 233, 240, 190]));
      for (const q of p.pts) circle(q.x, q.y, 5);
    }

    // a small symbol above the hand shows what the camera reads it as
    if (p.gesture && !['CHASE', 'ATTACK_PROMPT', 'ATTACK'].includes(state)) {
      let topY = height;
      for (const q of p.pts) topY = min(topY, q.y);
      const cy = max(CFG.BAR_H + 30, topY - 34);
      noStroke();
      fill(...NAVY);
      rect(p.center.x - 26, cy - 26 + 4, 52, 52, 12);
      fill(255);
      stroke(...p.rgb);
      strokeWeight(4);
      rect(p.center.x - 26, cy - 26, 52, 52, 12);
      gestureIcon(p.gesture, p.center.x, cy, 36);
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

// ============================================================
//  TOURNAMENT (local only: everyone takes turns in front of one camera)
//  setup (4 / 8 / 12) -> sign-up (hand photos one by one) -> random bracket
//  -> each match plays like a normal LOCAL match -> winners advance -> champion
//  4, 8 or 16 players: every round splits evenly, so nobody gets a bye.
// ============================================================
function newTourney() {
  return {
    size: 8, players: [], rounds: [], cur: null, frames: 0, cooldownUntil: 0, champion: null, labels: null,
    slots: null,      // which bracket slot is fighting in each corner right now
    online: false,    // TWO COMPUTERS: fighters can sign up and fight from either computer
    netRole: null,    // 'host' or 'guest' (the host keeps the official bracket)
    savedRole: null,  // set while an online computer runs a one-camera match by itself
    photos: [],       // guest only: hand photos received from the host, by player number
  };
}

function openTourneySetup() {
  initAudio();
  resetPeer();
  role = 'local'; myId = 'blue'; oppId = 'red';
  closeModals();
  tourney = newTourney();
  rounds = 3; // shorter matches keep a tournament moving (players can change it)
  state = 'TOURNEY_SETUP';
}

// ---- TWO COMPUTERS ----
// The host keeps the official tournament. Either computer can press any button:
// the guest's presses are sent to the host as commands, and the host sends back
// the whole tournament ('tsync') plus each new hand photo ('tphoto').
// Matches: one fighter on each computer -> a normal online match.
// Both fighters at the same computer -> that computer plays it as a LOCAL match
// (both hands, one camera) while the other computer watches its live video.
const T_MSGS = ['twant', 'tcmd', 'tsync', 'tphoto', 'tsign', 'tmatch', 'taway', 'tlocal', 'tresult'];
function tNet() { return !!(tourney && tourney.online && connected); }
function tIsHost() { return tNet() && tourney.netRole === 'host'; }

function tcmd(cmd, v) {
  if (tNet() && tourney.netRole === 'guest' && role === 'guest') send({ t: 'tcmd', cmd, v });
  else doTcmd(cmd, v);
}

function doTcmd(cmd, v) {
  if (!tourney) return;
  if (cmd === 'size' && state === 'TOURNEY_SETUP' && [4, 8, 16].includes(v)) tourney.size = v;
  else if (cmd === 'rounds' && state === 'TOURNEY_SETUP') rounds = constrain(rounds + (v > 0 ? 2 : -2), 3, 11);
  else if (cmd === 'signup' && state === 'TOURNEY_SETUP') startSignup();
  else if (cmd === 'undo' && state === 'TOURNEY_SIGNUP') undoSignup();
  else if (cmd === 'fight' && state === 'TOURNEY_BRACKET') { startTourneyMatch(); return; }
  else if (cmd === 'next' && state === 'MATCH_OVER') { tourneyAfterMatch(); return; }
  else return;
  tSync();
}

function tourneyNext() {
  if (role === 'guest') send({ t: 'tcmd', cmd: 'next' });
  else doTcmd('next');
}

const T_SCREENS = ['TOURNEY_SETUP', 'TOURNEY_SIGNUP', 'TOURNEY_BRACKET'];
function tSync() {
  if (!tIsHost()) return;
  send({
    t: 'tsync', size: tourney.size, rounds,
    screen: T_SCREENS.includes(state) ? state : null,
    players: tourney.players.map((p) => ({ name: p.name, home: p.home })),
    bracket: tourney.rounds.map((rd) => rd.map((m) => ({ a: m.a, b: m.b, w: m.w }))),
    champion: tourney.champion,
  });
}

function onTourneyMsg(d) {
  const host = role === 'host' || (tourney && tourney.netRole === 'host');
  if (host) {
    if (d.t === 'twant' && !playing() && state !== 'MATCH_OVER') {
      if (!tourney) {
        tourney = newTourney();
        tourney.online = true; tourney.netRole = 'host';
        rounds = 3; timers = []; banner.text = '';
        state = 'TOURNEY_SETUP';
      }
      tSync();
    } else if (!tourney) return;
    else if (d.t === 'tcmd') doTcmd(d.cmd, d.v);
    else if (d.t === 'tsign' && typeof d.data === 'string') addSignup('guest', d.data);
    else if (d.t === 'tresult' && state === 'TOURNEY_AWAY') {
      recordResult(d.r, d.m, d.w);
      clearTourneyMatch();
      state = 'TOURNEY_BRACKET';
      celebrateChampion();
      tSync();
    }
    return;
  }
  // ---- guest ----
  if (!tourney) { tourney = newTourney(); }
  tourney.online = true; tourney.netRole = 'guest';
  if (d.t === 'tsync') applyTSync(d);
  else if (d.t === 'tphoto') {
    if (typeof d.data !== 'string' || !d.data.startsWith('data:image/jpeg') || !(d.i >= 0 && d.i < 16)) return;
    loadImage(d.data, (img) => {
      if (!tourney) return;
      tourney.photos[d.i] = img;
      const tp = tourney.players[d.i];
      if (tp) { tp.portrait = img; tp.portraitGray = null; }
    });
  } else if (d.t === 'tmatch') { assignMatch(d.r, d.m); resetPlayers(); }
  else if (d.t === 'taway') enterAway(d.r, d.m);
  else if (d.t === 'tlocal') playLocalMatch(d.r, d.m);
}

function applyTSync(d) {
  const before = state;
  tourney.size = d.size;
  rounds = d.rounds;
  tourney.players = d.players.map((m, i) => ({ name: m.name, home: m.home, portrait: tourney.photos[i] || null }));
  tourney.rounds = d.bracket;
  const hadChamp = tourney.champion !== null;
  tourney.champion = d.champion;
  if (!d.screen) return;
  if (playing() || before === 'MATCH_OVER' || before === 'TOURNEY_AWAY') clearTourneyMatch();
  if (d.screen === 'TOURNEY_SIGNUP' && before !== 'TOURNEY_SIGNUP') { tourney.frames = 0; tourney.cooldownUntil = millis() + 800; }
  if (d.screen === 'TOURNEY_BRACKET' && before === 'TOURNEY_SIGNUP') bell();
  state = d.screen;
  tourney.cur = null;
  if (!hadChamp) celebrateChampion();
}

function celebrateChampion() {
  if (tourney.champion === null) return;
  dingDingDing();
  flashAlpha = a11y.calm ? 0 : 200;
}

// ring colour for a fighter: in a two-computer tournament it shows WHICH computer they're at
function homeRing(tp) {
  if (!tourney || !tourney.online || !tp.home) return [200, 204, 216];
  return tp.home === 'host' ? players.red.rgb : players.blue.rgb;
}

function drawTourneySetup(now) {
  sunburst(width / 2, height * 0.46, [255, 198, 41], [255, 174, 18]);
  frameBorder();
  iconButton(48, 48, 'home', backToMenu);
  iconButton(48, 110, 'sound', toggleSound);

  outlined('TOURNAMENT', width / 2, 92, 88, [255, 255, 255]);
  pill(tourney.online ? 'two computers · sign up and fight from either one' : 'one camera · fighters take turns · winners advance', width / 2, 166, 18, NAVY, [255, 255, 255]);

  // the card
  const w = 640, h = 462, x = width / 2 - w / 2, y = 200;
  noStroke();
  fill(...NAVY);
  rect(x, y + 10, w, h, 26);
  fill(255);
  stroke(...NAVY);
  strokeWeight(6);
  rect(x, y, w, h, 26);
  noStroke();
  fill(...NAVY);
  textAlign(CENTER, CENTER);
  textFont(BODY_FONT);
  textStyle(BOLD);
  textSize(15 * uiScale());
  text('HOW MANY FIGHTERS?', width / 2, y + 30);
  textStyle(NORMAL);
  const sizes = [4, 8, 16];
  sizes.forEach((n, i) => {
    const bx = width / 2 - 255 + i * 180;
    glossyButton(bx, y + 50, 150, 70, tourney.size === n ? BTN_YELLOW : BTN_WHITE, String(n), null, NAVY, () => tcmd('size', n));
  });
  textFont(BODY_FONT);
  textStyle(BOLD);
  textSize(15 * uiScale());
  fill(...NAVY);
  text('ROUNDS PER MATCH', width / 2, y + 150);
  textStyle(NORMAL);
  const sy = y + 194;
  iconStep(width / 2 - 80, sy, '−', () => tcmd('rounds', -2), rounds <= 3);
  iconStep(width / 2 + 80, sy, '+', () => tcmd('rounds', 2), rounds >= 11);
  fill(255, 244, 194);
  stroke(...NAVY);
  strokeWeight(4);
  rect(width / 2 - 42, sy - 32, 84, 64, 14);
  noStroke();
  fill(...NAVY);
  textFont(TITLE_FONT);
  textSize(42);
  text(rounds, width / 2, sy + 4);

  textFont(BODY_FONT);
  textStyle(BOLD);
  textSize(15 * uiScale());
  text('WHERE ARE THE FIGHTERS?', width / 2, y + 252);
  textStyle(NORMAL);
  if (connected) {
    pill(`CONNECTED · room ${roomCode} · you're the ${role === 'host' ? 'RED' : 'BLUE'} computer`, width / 2, y + 296, 18, [45, 190, 78], [255, 255, 255]);
  } else {
    glossyButton(width / 2 - 250, y + 270, 240, 58, tourney.online ? BTN_WHITE : BTN_YELLOW, 'ONE COMPUTER', 'everyone takes turns', NAVY, () => { tourney.online = false; });
    glossyButton(width / 2 + 10, y + 270, 240, 58, tourney.online ? BTN_YELLOW : BTN_WHITE, 'TWO COMPUTERS', 'online, room code', NAVY, () => { tourney.online = true; });
  }
  if (tourney.online && !connected) glossyButton(x + 120, y + h - 92, w - 240, 66, BTN_NAVY, 'CONNECT COMPUTERS', null, [255, 255, 255], openOnline);
  else glossyButton(x + 120, y + h - 92, w - 240, 66, BTN_GREEN, 'SIGN UP FIGHTERS', null, [255, 255, 255], () => tcmd('signup'));
}

function startSignup() {
  tourney.photos = [];
  tourney.players = [];
  tourney.frames = 0;
  tourney.cooldownUntil = millis() + 800;
  for (const p of Object.values(players)) clearHand(p);
  state = 'TOURNEY_SIGNUP';
}

// one fighter at a time: hold a hand up, the bar fills, the photo is taken, next!
function signupTick(now) {
  if (tourney.players.length >= tourney.size) { tourney.frames = 0; return; }
  let p = null;
  if (tNet()) { // two computers: only this computer's own camera
    const me = players[myId];
    if (me.pts && me.raw) p = me;
  } else { // the biggest (closest) hand anywhere in the picture
    const B = players.blue, R = players.red;
    if (B.pts && B.raw) p = B;
    if (R.pts && R.raw && (!p || R.size > p.size)) p = R;
  }
  if (now < tourney.cooldownUntil) { tourney.frames = 0; return; }
  tourney.frames = p ? tourney.frames + 1 : 0;
  if (tourney.frames >= CFG.CALIBRATE_FRAMES) {
    const g = snapPortrait(p);
    tourney.frames = 0;
    tourney.cooldownUntil = now + 1600; // time for the next person to step up
    if (tNet() && tourney.netRole === 'guest') {
      send({ t: 'tsign', data: g.elt.toDataURL('image/jpeg', 0.75) }); // the host adds it and sends it back
      g.remove();
      readySound();
    } else addSignup(tNet() ? 'host' : null, g);
  }
}

// host (or one-computer tournament): add a fighter. src = a photo canvas, or a JPEG from the guest
function addSignup(home, src) {
  if (state !== 'TOURNEY_SIGNUP' || tourney.players.length >= tourney.size) return;
  const i = tourney.players.length;
  const tp = { name: `PLAYER ${i + 1}`, home, portrait: null };
  let data = null;
  if (typeof src === 'string') {
    if (!src.startsWith('data:image/jpeg')) return;
    data = src;
    loadImage(src, (img) => { tp.portrait = img; tp.portraitGray = null; });
  } else {
    tp.portrait = src;
    if (tNet()) data = src.elt.toDataURL('image/jpeg', 0.75);
  }
  tourney.players.push(tp);
  readySound();
  if (data && tNet()) send({ t: 'tphoto', i, data });
  if (tourney.players.length >= tourney.size) later(900, buildBracket);
  tSync();
}

function undoSignup() {
  if (state !== 'TOURNEY_SIGNUP' || tourney.players.length >= tourney.size) return;
  const gone = tourney.players.pop();
  if (gone && gone.portrait && gone.portrait.remove) gone.portrait.remove();
  tourney.cooldownUntil = millis() + 600;
}

function drawSignup(now) {
  const n = tourney.players.length, N = tourney.size;
  const done = n >= N;
  noStroke();
  fill(...NAVY, 230);
  rect(0, 0, width, 84);
  outlined(done ? 'EVERYONE IS IN!' : `PLAYER ${n + 1} OF ${N}`, width / 2, 40, 48, GOLD, { weight: 3, drop: 4 });
  iconButton(48, 42, 'home', backToMenu);
  iconButton(width - 48, 42, 'sound', toggleSound);

  // status + progress
  const cooling = now < tourney.cooldownUntil && n > 0 && !done;
  const msg = done ? 'Shuffling the bracket...' : cooling ? `Got PLAYER ${n}! Next fighter, step up...`
    : tNet() ? 'Hold your hand up to either computer\'s camera' : 'Hold your hand up to the camera';
  pill(msg, width / 2, height - 150, 22, [27, 31, 59, 230], [255, 255, 255]);
  if (!done && !cooling) {
    const bw = 360;
    noStroke();
    fill(27, 31, 59, 200);
    rect(width / 2 - bw / 2 - 4, height - 116, bw + 8, 20, 10);
    fill(...GOLD);
    rect(width / 2 - bw / 2, height - 112, bw * (tourney.frames / CFG.CALIBRATE_FRAMES), 12, 6);
  }

  // everyone signed up so far
  const gap = 10, d = min(54, (width - 160) / N - gap), total = N * d + (N - 1) * gap;
  const x0 = width / 2 - total / 2 + d / 2, ty = height - 52;
  noStroke();
  fill(27, 31, 59, 220);
  rect(x0 - d / 2 - 14, ty - d / 2 - 10, total + 28, d + 20, 16);
  for (let i = 0; i < N; i++) {
    const cx = x0 + i * (d + gap);
    const tp = tourney.players[i];
    if (tp) portraitCircle(tp, cx, ty, d, tNet() ? homeRing(tp) : GOLD);
    else {
      noFill();
      stroke(255, 255, 255, 120);
      strokeWeight(2);
      circle(cx, ty, d);
      noStroke();
      fill(255, 255, 255, 150);
      textAlign(CENTER, CENTER);
      textFont(TITLE_FONT);
      textSize(18);
      text(i + 1, cx, ty + 2);
    }
  }
  if (n > 0 && !done) glossyButton(width - 190, height - 182, 150, 56, BTN_WHITE, 'UNDO', null, NAVY, () => tcmd('undo'));
}

function buildBracket() {
  const N = tourney.players.length;
  const S = N <= 4 ? 4 : N <= 8 ? 8 : 16;
  const order = shuffle([...Array(N).keys()]);
  const byes = S - N;
  let pairs = [];
  for (let i = 0; i < byes; i++) pairs.push([order[i], null]);
  const rest = order.slice(byes);
  for (let i = 0; i < rest.length; i += 2) pairs.push([rest[i], rest[i + 1]]);
  pairs = shuffle(pairs);
  tourney.rounds = [pairs.map(([a, b]) => ({ a, b, w: b === null ? a : null }))];
  for (let count = pairs.length / 2; count >= 1; count /= 2) {
    tourney.rounds.push(Array.from({ length: count }, () => ({ a: null, b: null, w: null })));
  }
  advanceWinners();
  for (const p of Object.values(players)) clearHand(p);
  bell();
  state = 'TOURNEY_BRACKET';
  tSync();
}

// fill each later match with the winners of the two matches that feed it
function advanceWinners() {
  const R = tourney.rounds;
  for (let r = 1; r < R.length; r++) {
    R[r].forEach((m, i) => {
      m.a = R[r - 1][2 * i].w;
      m.b = R[r - 1][2 * i + 1].w;
    });
  }
  const final = R[R.length - 1][0];
  tourney.champion = final.w;
}

function nextMatch() {
  const R = tourney.rounds;
  for (let r = 0; r < R.length; r++) {
    for (let m = 0; m < R[r].length; m++) {
      const x = R[r][m];
      if (x.w === null && x.a !== null && x.b !== null) return { r, m };
    }
  }
  return null;
}

// which bracket slot fights in which corner. Online, the fighter at the guest
// computer is always blue (left) and the one at the host computer red (right).
function matchSides(mt) {
  const A = tourney.players[mt.a], B = tourney.players[mt.b];
  if (tourney.online && A && B && A.home === 'host' && B.home === 'guest') return { blue: mt.b, red: mt.a };
  return { blue: mt.a, red: mt.b };
}

function startTourneyMatch() {
  const nm = nextMatch();
  if (!nm) return;
  const mt = tourney.rounds[nm.r][nm.m];
  const A = tourney.players[mt.a], B = tourney.players[mt.b];
  if (tNet() && A.home === B.home) {
    // both fighters are at the same computer: that computer runs a one-camera match
    if (A.home === 'host') { send({ t: 'taway', r: nm.r, m: nm.m }); playLocalMatch(nm.r, nm.m); }
    else { send({ t: 'tlocal', r: nm.r, m: nm.m }); enterAway(nm.r, nm.m); }
    return;
  }
  if (tNet()) send({ t: 'tmatch', r: nm.r, m: nm.m });
  assignMatch(nm.r, nm.m);
  resetPlayers();
  startMatch();
}

// Photos are assigned directly (not with setPortrait) so the tournament keeps them.
function assignMatch(r, m) {
  const mt = tourney.rounds[r][m];
  const sides = matchSides(mt);
  const A = tourney.players[sides.blue], B = tourney.players[sides.red];
  tourney.cur = { r, m };
  tourney.slots = sides;
  players.blue.portrait = A.portrait; players.blue.portraitGray = null;
  players.red.portrait = B.portrait; players.red.portraitGray = null;
  tourney.labels = { blue: A.name, red: B.name };
  applyPalette();
}

// an online computer plays a match by itself (both fighters on its camera)
function playLocalMatch(r, m) {
  if (!tourney.savedRole) tourney.savedRole = role;
  role = 'local'; myId = 'blue'; oppId = 'red';
  clearTourneyMatch();
  assignMatch(r, m);
  resetPlayers();
  startMatch();
}

function restoreNetRole() {
  if (!tourney.savedRole) return;
  role = tourney.savedRole;
  tourney.savedRole = null;
  myId = role === 'host' ? 'red' : 'blue';
  oppId = role === 'host' ? 'blue' : 'red';
}

// the other computer is running this match: watch its camera
function enterAway(r, m) {
  clearTourneyMatch();
  tourney.cur = { r, m };
  state = 'TOURNEY_AWAY';
}

function clearTourneyMatch() {
  timers = []; result = null; frozen = null; anim = null; chase = null; particles = [];
  banner.text = '';
  tourney.labels = null;
  applyPalette();
  for (const p of Object.values(players)) { p.portrait = null; p.portraitGray = null; clearHand(p); }
}

function recordResult(r, m, w) {
  const mt = tourney.rounds[r] && tourney.rounds[r][m];
  if (!mt || mt.w !== null || (w !== mt.a && w !== mt.b)) return;
  mt.w = w;
  advanceWinners();
  tourney.cur = null;
}

function tourneyAfterMatch() {
  if (!tourney || !tourney.cur || !result || !tourney.slots) return;
  const { r, m } = tourney.cur;
  const w = result.winner === players.blue ? tourney.slots.blue : tourney.slots.red;
  restoreNetRole();
  recordResult(r, m, w);
  clearTourneyMatch();
  state = 'TOURNEY_BRACKET';
  celebrateChampion();
  if (tNet()) {
    if (tourney.netRole === 'guest') send({ t: 'tresult', r, m, w });
    else tSync();
  }
}

function drawAway(now) {
  const full = { x: 0, y: 0, w: width, h: height };
  if (remoteVid && remoteVid.readyState >= 2) drawCover(remoteVid, full);
  else sunburst(width / 2, height * 0.5, [44, 50, 92], [36, 41, 78]);
  const cur = tourney.cur;
  const mt = cur && tourney.rounds[cur.r] && tourney.rounds[cur.r][cur.m];
  noStroke();
  fill(...NAVY, 230);
  rect(0, 0, width, 96);
  if (mt) {
    const A = tourney.players[mt.a], B = tourney.players[mt.b];
    portraitCircle(A, width / 2 - 130, 48, 66, homeRing(A));
    outlined('VS', width / 2, 50, 40, GOLD, { weight: 3, drop: 3 });
    portraitCircle(B, width / 2 + 130, 48, 66, homeRing(B));
  }
  iconButton(48, 48, 'home', backToMenu);
  iconButton(width - 48, 48, 'sound', toggleSound);
  pill('Fighting on the other computer: watch them live! The bracket comes back when they finish.', width / 2, height - 50, 20, [27, 31, 59, 230], [255, 255, 255]);
}

function roundName(count) {
  return { 1: 'FINAL', 2: 'SEMIFINALS', 4: 'QUARTERFINALS', 8: 'ROUND 1' }[count] || `ROUND OF ${count * 2}`;
}

function drawBracket(now) {
  sunburst(width / 2, height * 0.5, [44, 50, 92], [36, 41, 78]);
  frameBorder();
  iconButton(48, 48, 'home', backToMenu);
  iconButton(48, 110, 'sound', toggleSound);
  const R = tourney.rounds, champ = tourney.champion;
  outlined(champ !== null ? 'TOURNAMENT CHAMPION' : 'THE BRACKET', width / 2, 52, 52, GOLD, { weight: 3, drop: 4 });

  const nm = nextMatch();
  const top = 120, bottom = champ !== null ? 600 : 560;
  const left = 110, right = width - 40;
  const colW = (right - left) / R.length;
  // match box = [photo] VS [photo]. Photos are as big as the first round has room for (bigger with fewer players)
  const pd = constrain((bottom - top) / R[0].length - 20, 30, 72);
  const boxW = min(pd * 2 + 70, colW - 40), boxH = pd + 12;
  const centers = []; // [round][match] -> {x, y}
  R.forEach((round, r) => {
    const x = left + r * colW + (colW - boxW) / 2;
    centers[r] = [];
    textAlign(CENTER, CENTER);
    textFont(BODY_FONT);
    textStyle(BOLD);
    textSize(12);
    noStroke();
    fill(201, 198, 214);
    text(roundName(round.length), x + boxW / 2, top - 14);
    textStyle(NORMAL);
    round.forEach((mt, m) => {
      const cy = top + ((m + 0.5) * (bottom - top)) / round.length;
      centers[r][m] = { x, y: cy };
      // lines to the next round
      if (r < R.length - 1) {
        const nx = left + (r + 1) * colW + (colW - boxW) / 2;
        const ny = top + ((floor(m / 2) + 0.5) * (bottom - top)) / R[r + 1].length;
        stroke(255, 255, 255, 90);
        strokeWeight(2);
        noFill();
        const mx = x + boxW + (nx - x - boxW) / 2; // elbow halfway between the boxes
        beginShape(); vertex(x + boxW, cy); vertex(mx, cy); vertex(mx, ny); vertex(nx, ny); endShape();
      }
      const isNext = nm && nm.r === r && nm.m === m;
      const h = boxH, d = pd;
      noStroke();
      fill(...NAVY);
      rect(x, cy - h / 2 + 4, boxW, h, 14);
      fill(255);
      stroke(...(isNext ? GOLD : NAVY));
      strokeWeight(isNext ? 4 : 3);
      rect(x, cy - h / 2, boxW, h, 14);
      noStroke();
      textAlign(CENTER, CENTER);
      textFont(TITLE_FONT);
      textSize(constrain(pd * 0.38, 14, 24));
      fill(170, 174, 192);
      text('VS', x + boxW / 2, cy + 1);
      // the two hand photos: the winner gets a gold ring, the loser goes gray
      for (const [slot, xx] of [[mt.a, x + 10 + d / 2], [mt.b, x + boxW - 10 - d / 2]]) {
        const tp = slot === null ? null : tourney.players[slot];
        const lost = mt.w !== null && slot !== null && slot !== mt.w;
        if (tp) portraitCircle(tp, xx, cy, d, mt.w === slot ? GOLD : homeRing(tp), lost);
        else {
          noFill();
          stroke(200, 204, 216);
          strokeWeight(2);
          drawingContext.setLineDash([4, 4]);
          circle(xx, cy, d);
          drawingContext.setLineDash([]);
          noStroke();
          fill(170, 174, 192);
          textFont(BODY_FONT);
          textStyle(BOLD);
          textSize(r === 0 ? 10 : 16);
          text(r === 0 ? 'BYE' : '?', xx, cy + 1);
          textStyle(NORMAL);
          textFont(TITLE_FONT);
          textSize(15);
        }
        if (lost) { stroke(232, 35, 46, 200); strokeWeight(3); line(xx - d * 0.3, cy - d * 0.3, xx + d * 0.3, cy + d * 0.3); noStroke(); }
      }
    });
  });

  if (champ !== null) {
    // the champion's photo over the bracket
    const tp = tourney.players[champ];
    portraitCircle(tp, width / 2 - 200, 646, 84, GOLD);
    outlined('WINS IT ALL!', width / 2 + 10, 648, 44, GOLD, { weight: 3, drop: 3 });
    if (frameCount % 3 === 0) spawn(random(width), -10, 2, { spd: 2, g: 0.12, life: 160, size: [6, 12], rect: true, cols: [GOLD, [255, 255, 255], [47, 123, 255], [232, 35, 46]] });
    glossyButton(width - 250, 612, 200, 62, BTN_WHITE, 'HOME', null, NAVY, backToMenu);
  } else if (nm) {
    const mt = R[nm.r][nm.m];
    const sides = matchSides(mt);
    const A = tourney.players[sides.blue], B = tourney.players[sides.red];
    const fightX = width - 330;                 // FIGHT! button, near the right edge
    const ax = 170, bx = min(600, fightX - 50), vx = (ax + bx) / 2;
    const ns = width < 1180 ? 21 : 26;          // smaller names on narrow screens
    noStroke();
    fill(...NAVY, 235);
    rect(110, 590, width - 220, 100, 20);
    portraitCircle(A, ax, 634, 60, players.blue.rgb);
    portraitCircle(B, bx, 634, 60, players.red.rgb);
    outlined(A.name, ax + 45, 634, ns, [255, 255, 255], { align: LEFT, weight: 2, drop: 2 });
    outlined('VS', vx, 636, 30, GOLD, { weight: 2.5, drop: 3 });
    outlined(B.name, bx - 45, 634, ns, [255, 255, 255], { align: RIGHT, weight: 2, drop: 2 });
    textFont(BODY_FONT);
    textStyle(BOLD);
    textSize(13);
    fill(201, 198, 214);
    textAlign(CENTER, CENTER);
    const where = !tourney.online ? 'blue stands left, red stands right'
      : A.home !== B.home ? 'one fighter at each computer'
      : `both at the ${A.home === 'host' ? 'RED' : 'BLUE'} computer, sharing its camera`;
    text(`${roundName(R[nm.r].length)} · ${where} · best of ${rounds}`, vx, 680);
    textStyle(NORMAL);
    glossyButton(fightX, 604, 190, 62, BTN_GREEN, 'FIGHT!', null, [255, 255, 255], () => tcmd('fight'));
  }
}

// ============================================================
//  SCREEN 5: CHAMPION
// ============================================================
function drawChampion(now) {
  if (!result) { backToMenu(); return; }
  const w = result.winner, l = result.loser;
  const light = lighten(w.rgb, 0.35);
  sunburst(width / 2, height * 0.55, light, w.rgb);
  frameBorder();

  outlined('CHAMPION', width / 2, 118, 124, GOLD);
  pill(`${w.label} WINS ${w.score} – ${l.score}`, width / 2, 214, 24, NAVY, [255, 255, 255]);

  // the winner, front and center
  const cx = width / 2, cy = 398;
  noStroke();
  fill(...NAVY);
  circle(cx, cy, 262);
  fill(255);
  circle(cx, cy, 250);
  portraitCircle(w, cx, cy, 228, [255, 255, 255]);

  // the loser, off to the side, in gray, crying
  const lx = cx + 250, ly = cy + 40;
  portraitCircle(l, lx, ly, 104, l.rgb, true);
  drawTear(lx + 20, ly - 6 + ((now * 0.04) % 34), 13);
  outlined(l.label, lx, ly + 76, 20, [255, 255, 255], { weight: 2, drop: 3 });

  if (tourney) glossyButton(cx - 224, 562, 208, 66, BTN_GREEN, 'BRACKET', null, [255, 255, 255], tourneyNext);
  else glossyButton(cx - 224, 562, 208, 66, BTN_GREEN, 'REPLAY', null, [255, 255, 255], replay);
  glossyButton(cx + 16, 562, 208, 66, BTN_WHITE, 'HOME', null, NAVY, backToMenu);
}

// a cartoon teardrop rolling down the loser's photo
function drawTear(x, y, s) {
  stroke(...NAVY);
  strokeWeight(2.5);
  fill(120, 190, 255);
  beginShape();
  vertex(x, y - s);
  bezierVertex(x + s * 0.7, y - s * 0.1, x + s * 0.7, y + s * 0.7, x, y + s * 0.7);
  bezierVertex(x - s * 0.7, y + s * 0.7, x - s * 0.7, y - s * 0.1, x, y - s);
  endShape(CLOSE);
  noStroke();
  fill(255, 255, 255, 200);
  circle(x - s * 0.22, y + s * 0.1, s * 0.3);
}

// ============================================================
//  BANNERS
// ============================================================
function showBanner(text, sub, rgb, dur) {
  banner = { text, sub, rgb, t: millis(), dur };
}

function setHint(text) {
  hint = { text, t: millis() };
}

function drawBanner(now) {
  const el = now - banner.t;
  if (!banner.text || el > banner.dur) return;
  const popScale = el < 150 && !a11y.calm ? map(el, 0, 150, 1.6, 1) : 1;
  const fade = el > banner.dur - 200 ? map(el, banner.dur - 200, banner.dur, 255, 0) : 255;

  push();
  translate(width / 2, height / 2);
  scale(popScale);
  if (a11y.contrast) { // a solid backdrop so the words never sit on a busy camera picture
    noStroke();
    fill(0, 0, 0, 200 * fade / 255);
    rectMode(CENTER);
    rect(0, banner.sub ? 15 : -10, width * 0.92, banner.sub ? 210 : 150, 24);
    rectMode(CORNER);
  }
  textAlign(CENTER, CENTER);
  textFont(TITLE_FONT);
  textSize(fitSize(banner.text, 110, width * 0.9));
  stroke(0, fade);
  strokeWeight(12);
  fill(...banner.rgb, fade);
  text(banner.text, 0, -15);
  if (banner.sub) {
    textFont(BODY_FONT);
    textStyle(BOLD);
    textSize(fitSize(banner.sub, 30 * uiScale(), width * 0.9));
    strokeWeight(6);
    fill(255, fade);
    text(banner.sub, 0, 62);
    textStyle(NORMAL);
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
  startMusic();
}

// Background music: browsers only allow it to start after a click or key press.
function startMusic() {
  if (music || !CFG.MUSIC_FILE) return;
  music = new Audio(CFG.MUSIC_FILE);
  music.loop = true;
  music.volume = CFG.MUSIC_VOLUME;
  music.onerror = () => { music = null; CFG.MUSIC_FILE = ''; }; // no file there: play without music
  music.play().catch(() => { music = null; });
}

// called every frame: quieter during a fight, silent when muted
function updateMusic() {
  if (!music) return;
  music.muted = muted;
  const target = CFG.MUSIC_VOLUME * (playing() ? 0.5 : 1);
  music.volume += (target - music.volume) * 0.05;
}

function tone(freq, dur, { type = 'sine', vol = 0.2, delay = 0, endFreq = null } = {}) {
  if (!actx || muted) return;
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
  if (!actx || muted) return;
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
function rumble() { tone(70, 0.22, { vol: 0.22, endFreq: 45 }); hiss(0.18, 0.12, 0, 250); }
function pressSound() { tone(170, 0.06, { vol: 0.25, endFreq: 90 }); tone(1900, 0.03, { type: 'square', vol: 0.05, delay: 0.035 }); }
function dudSound() { tone(140, 0.09, { type: 'square', vol: 0.05 }); }
function readySound() { tone(880, 0.09, { type: 'triangle', vol: 0.15 }); tone(1320, 0.14, { type: 'triangle', vol: 0.15, delay: 0.08 }); }
function snip() { hiss(0.05, 0.25, 0, 4500); }
function swoosh() { hiss(0.45, 0.25, 0, 1400); }

