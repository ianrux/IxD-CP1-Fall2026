// config.js  (Throw Hands)
//  Settings (CFG), colors, shared globals, the two players, and tiny helpers.
//  Loaded FIRST: every other file uses what is defined here.
//  All files share the same globals (p5 global mode); index.html loads them in order.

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
