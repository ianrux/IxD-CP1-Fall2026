// screens.js  (Throw Hands)
//  Drawing helpers (buttons, outlines, photos) and the Home, Start, Fight and Champion screens.
//  All files share the same globals (p5 global mode); index.html loads them in order.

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
