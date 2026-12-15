// hands.js  (Throw Hands)
//  Camera feeds + hand tracking: hand points, hand photos, rock/paper/scissors, fist pumps.
//  All files share the same globals (p5 global mode); index.html loads them in order.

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
