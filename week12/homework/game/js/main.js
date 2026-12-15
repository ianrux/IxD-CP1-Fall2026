// main.js  (Throw Hands)
//  The p5 lifecycle: preload, setup, draw, resizing, mouse and keys.
//  Loaded LAST. p5 starts after the whole page loads, so it can call into every file.
//  All files share the same globals (p5 global mode); index.html loads them in order.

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
