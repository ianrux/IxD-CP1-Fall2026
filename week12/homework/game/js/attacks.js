// attacks.js  (Throw Hands)
//  The FINISH THEM attack animations (rock, paper, scissors).
//  All files share the same globals (p5 global mode); index.html loads them in order.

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
