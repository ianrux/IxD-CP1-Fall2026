// game.js  (Throw Hands)
//  The rules: states, rounds, countdown, judging throws, the chase, scoring.
//  All files share the same globals (p5 global mode); index.html loads them in order.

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
