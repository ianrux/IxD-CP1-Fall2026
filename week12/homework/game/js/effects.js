// effects.js  (Throw Hands)
//  Banners, particles (dust + confetti) and all sound.
//  All files share the same globals (p5 global mode); index.html loads them in order.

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
