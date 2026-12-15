// tournament.js  (Throw Hands)
//  Tournaments: setup, sign-up, the random bracket, two-computer sync.
//  All files share the same globals (p5 global mode); index.html loads them in order.

// ============================================================
//  TOURNAMENT (one computer, or two connected computers)
//  setup (4 / 8 / 16) -> sign-up (hand photos one by one) -> random bracket
//  -> each match plays like a normal match -> winners advance -> champion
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
