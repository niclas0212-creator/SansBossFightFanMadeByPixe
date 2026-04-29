const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

const ui = {
  screenText: document.getElementById("screenText"),
  hpLabel: document.getElementById("hpLabel"),
  levelLabel: document.getElementById("levelLabel"),
  roomLabel: document.getElementById("roomLabel"),
};

const W = canvas.width;
const H = canvas.height;
const keys = Object.create(null);
const pressed = new Set();
const touch = {
  mode: "",
  controlScheme: "",
  joystickId: null,
  centerX: 0,
  centerY: 0,
  dx: 0,
  dy: 0,
  activeButtons: new Set(),
};

const deviceOptionBoxes = [
  { mode: "phone", x: 330, y: 258, w: 300, h: 42 },
  { mode: "tablet", x: 318, y: 312, w: 324, h: 42 },
  { mode: "pc", x: 382, y: 366, w: 196, h: 42 },
];
const controlOptionBoxes = [
  { scheme: "arrows", x: 302, y: 286, w: 356, h: 48 },
  { scheme: "joystick", x: 282, y: 352, w: 396, h: 48 },
];

const NORMAL_BOX = { x: 264, y: 276, w: 432, h: 224 };
const WIDE_BOX = { x: 44, y: 270, w: 872, h: 230 };
const BOX = { ...NORMAL_BOX };
const MENU = ["FIGHT", "ACT", "ITEM", "MERCY"];
const ACTS = ["Check", "Joke", "Focus"];
const ITEMS = ["Pie Slice", "Instant Noodles", "Snowpiece"];
const BLUE = "#26a8ff";
const ORANGE = "#ff9d28";
const FONT = "pixel";
const BOSS_MAX_HP = 6;
const EASY_MODE = true;
const DIFFICULTY = EASY_MODE
  ? { speed: 0.36, homingBoneSpeed: 0.28, spawn: 2.6, damage: 0.28, attackLength: 0.58, blasterDelay: 2.1, blasterLife: 0.42 }
  : { speed: 1, homingBoneSpeed: 1, spawn: 1, damage: 1, attackLength: 1, blasterDelay: 1, blasterLife: 1 };

const audio = {
  ctx: null,
  track: null,
  master: null,
  delay: null,
  delayGain: null,
  delayFeedback: null,
  sfx: null,
  masterGain: 0.18,
  muted: false,
  started: false,
  songStartAt: 0,
  bars: 0,
  nodes: [],
  nextNoteAt: 0,
  bpm: 168,
  beat: 0,
  lastState: "",
  lastMode: "",
  dropQueuedAt: -1,
  dropStrength: 0,
};

audio.track = new Audio("megalovania.mp3?v=1");
audio.track.loop = true;
audio.track.preload = "auto";

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

function ensureAudio() {
  if (audio.ctx) return true;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return false;
  audio.ctx = new Ctx();
  audio.master = audio.ctx.createGain();
  audio.master.gain.value = 0;
  audio.sfx = audio.ctx.createGain();
  audio.sfx.gain.value = 0.95;
  // Simple echo chain for "epic" feel (subtle, not muddy)
  audio.delay = audio.ctx.createDelay(1.0);
  audio.delay.delayTime.value = 0.16;
  audio.delayGain = audio.ctx.createGain();
  audio.delayGain.gain.value = 0.22;
  audio.delayFeedback = audio.ctx.createGain();
  audio.delayFeedback.gain.value = 0.32;

  audio.master.connect(audio.ctx.destination);
  audio.sfx.connect(audio.ctx.destination);
  audio.master.connect(audio.delay);
  audio.delay.connect(audio.delayGain);
  audio.delayGain.connect(audio.ctx.destination);
  audio.delay.connect(audio.delayFeedback);
  audio.delayFeedback.connect(audio.delay);
  return true;
}

function scheduleSfxTone(at, duration, freq, type = "square", gain = 0.06, pan = 0) {
  if (!audio.ctx || !audio.sfx) return;
  const osc = audio.ctx.createOscillator();
  const g = audio.ctx.createGain();
  const p = audio.ctx.createStereoPanner ? audio.ctx.createStereoPanner() : null;
  osc.type = type;
  osc.frequency.setValueAtTime(freq, at);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), at + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(0.02, duration));
  if (p) p.pan.setValueAtTime(pan, at);
  osc.connect(g);
  if (p) g.connect(p), p.connect(audio.sfx);
  else g.connect(audio.sfx);
  osc.start(at);
  osc.stop(at + duration + 0.05);
  audio.nodes.push(osc, g, ...(p ? [p] : []));
}

function scheduleSfxNoise(at, duration, gain = 0.03) {
  if (!audio.ctx || !audio.sfx) return;
  const bufferSize = Math.max(1, Math.floor(audio.ctx.sampleRate * duration));
  const buffer = audio.ctx.createBuffer(1, bufferSize, audio.ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = (Math.random() * 2 - 1) * 0.85;
  const src = audio.ctx.createBufferSource();
  src.buffer = buffer;
  const g = audio.ctx.createGain();
  g.gain.setValueAtTime(gain, at);
  src.connect(g);
  g.connect(audio.sfx);
  src.start(at);
  src.stop(at + duration);
  audio.nodes.push(src, g);
}

function scheduleSfxSweep(at, duration, fromHz, toHz, gain = 0.05) {
  if (!audio.ctx || !audio.sfx) return;
  const osc = audio.ctx.createOscillator();
  const g = audio.ctx.createGain();
  osc.type = "sawtooth";
  osc.frequency.setValueAtTime(fromHz, at);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, toHz), at + Math.max(0.02, duration));
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), at + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(0.02, duration));
  osc.connect(g);
  g.connect(audio.sfx);
  osc.start(at);
  osc.stop(at + duration + 0.05);
  audio.nodes.push(osc, g);
}

function playLaserCharge(delaySeconds = 0.25) {
  if (!audio.ctx || !audio.started) return;
  const t0 = audio.ctx.currentTime + Math.max(0, delaySeconds - 0.18);
  scheduleSfxSweep(t0, 0.16, 180, 820, 0.045);
  scheduleSfxTone(t0 + 0.06, 0.12, 620, "square", 0.015, 0.12);
  scheduleSfxNoise(t0 + 0.1, 0.06, 0.012);
}

function playLaserFire() {
  if (!audio.ctx || !audio.started) return;
  const t0 = audio.ctx.currentTime;
  scheduleSfxNoise(t0, 0.04, 0.06);
  scheduleSfxTone(t0, 0.06, 110, "square", 0.07, 0);
  scheduleSfxTone(t0 + 0.01, 0.09, 55, "square", 0.05, -0.05);
  scheduleSfxSweep(t0 + 0.015, 0.08, 1600, 240, 0.035);
}

function setMusicVolume(level) {
  audio.masterGain = clamp01(level);
  if (audio.track) audio.track.volume = audio.muted ? 0 : audio.masterGain;
  if (!audio.master) return;
  const target = audio.muted ? 0 : audio.masterGain;
  audio.master.gain.setTargetAtTime(target, audio.ctx.currentTime, 0.015);
}

function toggleMute() {
  audio.muted = !audio.muted;
  setMusicVolume(audio.masterGain);
}

function resumeAudioIfNeeded() {
  if (!ensureAudio()) return;
  if (audio.ctx.state === "suspended") audio.ctx.resume();
  if (!audio.started) {
    audio.started = true;
    audio.songStartAt = audio.ctx.currentTime + 0.02;
    audio.nextNoteAt = audio.songStartAt;
  }
  setMusicVolume(audio.masterGain);
  if (audio.track && battleMusicIsActiveForState(state) && audio.track.paused) {
    audio.track.play().catch(() => {});
  }
}

function stopScheduledMusic() {
  if (!audio.ctx) return;
  for (const n of audio.nodes) {
    try {
      n.stop?.();
    } catch (e) {}
    try {
      n.disconnect?.();
    } catch (e) {}
  }
  audio.nodes = [];
}

function scheduleTone(at, duration, freq, type = "square", gain = 0.06, pan = 0) {
  if (!audio.ctx) return;
  const osc = audio.ctx.createOscillator();
  const g = audio.ctx.createGain();
  const p = audio.ctx.createStereoPanner ? audio.ctx.createStereoPanner() : null;
  osc.type = type;
  osc.frequency.setValueAtTime(freq, at);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), at + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(0.02, duration));
  if (p) p.pan.setValueAtTime(pan, at);

  osc.connect(g);
  if (p) g.connect(p), p.connect(audio.master);
  else g.connect(audio.master);

  osc.start(at);
  osc.stop(at + duration + 0.05);
  audio.nodes.push(osc, g, ...(p ? [p] : []));
}

function scheduleNoise(at, duration, gain = 0.035) {
  if (!audio.ctx) return;
  const bufferSize = Math.max(1, Math.floor(audio.ctx.sampleRate * duration));
  const buffer = audio.ctx.createBuffer(1, bufferSize, audio.ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = (Math.random() * 2 - 1) * 0.9;

  const src = audio.ctx.createBufferSource();
  src.buffer = buffer;
  const g = audio.ctx.createGain();
  g.gain.setValueAtTime(gain, at);
  src.connect(g);
  g.connect(audio.master);
  src.start(at);
  src.stop(at + duration);
  audio.nodes.push(src, g);
}

function scheduleSweep(at, duration, fromHz, toHz, gain = 0.06) {
  if (!audio.ctx) return;
  const osc = audio.ctx.createOscillator();
  const g = audio.ctx.createGain();
  osc.type = "sawtooth";
  osc.frequency.setValueAtTime(fromHz, at);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, toHz), at + Math.max(0.02, duration));
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), at + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(0.02, duration));
  osc.connect(g);
  g.connect(audio.master);
  osc.start(at);
  osc.stop(at + duration + 0.05);
  audio.nodes.push(osc, g);
}

function midiToHz(m) {
  return 440 * Math.pow(2, (m - 69) / 12);
}

function musicIsActiveForState(s) {
  return battleMusicIsActiveForState(s) || dialogueMusicIsActiveForState(s);
}

function battleMusicIsActiveForState(s) {
  return s === "fight";
}

function dialogueMusicIsActiveForState(s) {
  return s === "postfight" || s === "choice" || s === "ending" || s === "death" || s === "credits";
}

function setMusicForLevel() {
  // Map levels to BPM + energy. Attack sections are faster & denser.
  const base = 160 + Math.min(30, (turn - 1) * 2);
  const attackBoost = mode === "attack" ? 8 : 0;
  audio.bpm = clamp(base + attackBoost, 150, 196);
}

function queueBeatDrop(strength = 1) {
  if (!audio.ctx) return;
  audio.dropQueuedAt = audio.ctx.currentTime + 0.04;
  audio.dropStrength = clamp01(strength);
}

function scheduleMusic(dt) {
  if (!audio.ctx || !audio.started) return;
  if (!musicIsActiveForState(state)) return;
  if (dialogueMusicIsActiveForState(state)) {
    if (state === "credits") scheduleCreditsMusic();
    else scheduleDialogueMusic();
    return;
  }
  if (audio.track) return;
  if (state === "fight") setMusicForLevel();

  const secondsPerBeat = 60 / audio.bpm;
  const step = secondsPerBeat / 2; // 8th notes
  const lookAhead = 0.16;
  const now = audio.ctx.currentTime;

  // Original battle loop (fast, punchy chiptune energy).
  // Intensity scales with turn; ending/credits pull back a bit.
  const intensity = state === "fight" ? clamp01((turn - 1) / 12) : 0.35;
  const section = Math.floor(audio.beat / 32) % 4; // 4-bar phrases (A A B A)
  const modeShift = section === 2 ? 2 : 0;

  const bassA = [36, 36, 43, 43, 41, 41, 48, 48];
  const bassB = [36, 43, 36, 43, 41, 48, 41, 48];
  const bass = section === 2 ? bassB : bassA;

  const leadA = [60, 67, 72, 67, 70, 67, 74, 67];
  const leadB = [62, 69, 74, 69, 71, 69, 76, 69];
  const leadC = [64, 71, 76, 71, 74, 71, 79, 71];
  const lead = section === 2 ? leadC : section === 1 ? leadB : leadA;

  const arpA = [55, 59, 62, 59, 55, 59, 64, 59];
  const arpB = [57, 60, 64, 60, 57, 60, 65, 60];
  const arp = section === 2 ? arpB : arpA;

  while (audio.nextNoteAt < now + lookAhead) {
    const i = audio.beat % 8;
    const bar = Math.floor(audio.beat / 8);
    const inFill = section === 2 && (bar % 4 === 3);

    // one-shot beatdrop (synced to attack start)
    if (audio.dropQueuedAt > 0 && audio.nextNoteAt >= audio.dropQueuedAt && audio.nextNoteAt < audio.dropQueuedAt + step) {
      const s = audio.dropStrength;
      scheduleSweep(audio.nextNoteAt, 0.18, 220 + s * 220, 50, 0.05 + s * 0.08);
      scheduleNoise(audio.nextNoteAt + 0.02, 0.06, 0.03 + s * 0.05);
      scheduleTone(audio.nextNoteAt + 0.04, 0.14, 54, "square", 0.05 + s * 0.08, 0);
      scheduleTone(audio.nextNoteAt + 0.04, 0.14, 36, "square", 0.03 + s * 0.06, -0.1);
      audio.dropQueuedAt = -1;
      audio.dropStrength = 0;
    }

    // drums
    if (i === 0) scheduleTone(audio.nextNoteAt, 0.055, 86, "square", 0.05 + intensity * 0.015);
    if (i === 4) scheduleTone(audio.nextNoteAt, 0.045, 128, "square", 0.028 + intensity * 0.01);
    if (i === 2 || i === 6) scheduleNoise(audio.nextNoteAt, 0.018, 0.02 + intensity * 0.01);
    if (inFill && (i === 1 || i === 3 || i === 5 || i === 7)) scheduleNoise(audio.nextNoteAt, 0.012, 0.015);
    // extra driving hats on later turns / attack mode
    if (state === "fight" && mode === "attack" && turn >= 9 && (i === 1 || i === 3 || i === 5 || i === 7)) {
      scheduleNoise(audio.nextNoteAt, 0.01, 0.012 + intensity * 0.012);
    }

    // bass pulse
    scheduleTone(audio.nextNoteAt, step * 0.95, midiToHz(bass[i] + modeShift), "square", 0.032 + intensity * 0.014, -0.18);

    // arpeggio bed (adds "epic" motion)
    if (i % 2 === 0 || intensity > 0.55) {
      scheduleTone(audio.nextNoteAt, step * 0.55, midiToHz(arp[i] + modeShift), "triangle", 0.01 + intensity * 0.012, 0.05);
    }

    // lead (brightens in later turns, but stays original)
    const octave = intensity > 0.8 ? 12 : 0;
    const leadNote = lead[i] + octave + (inFill ? 12 : 0);
    scheduleTone(
      audio.nextNoteAt,
      step * (inFill ? 0.42 : 0.65),
      midiToHz(leadNote),
      "square",
      0.016 + intensity * 0.018,
      0.22
    );

    audio.beat += 1;
    audio.nextNoteAt += step;
  }

  // cleanup old nodes (best-effort)
  if (audio.nodes.length > 600) audio.nodes.splice(0, 300);
}

function scheduleDialogueMusic() {
  if (!audio.ctx || !audio.started) return;
  audio.bpm = 112;
  const secondsPerBeat = 60 / audio.bpm;
  const step = secondsPerBeat / 2;
  const lookAhead = 0.18;
  const now = audio.ctx.currentTime;
  const melody = [72, 76, 79, 76, 74, 72, 69, 72, 71, 74, 78, 74, 72, 71, 67, 71];
  const harmony = [60, 64, 67, 64, 59, 62, 67, 62, 57, 60, 64, 60, 55, 59, 62, 59];
  const bass = [48, 48, 43, 43, 45, 45, 40, 40];

  while (audio.nextNoteAt < now + lookAhead) {
    const i = audio.beat % melody.length;
    const bassIndex = Math.floor(audio.beat / 2) % bass.length;

    if (i % 2 === 0) {
      scheduleTone(audio.nextNoteAt, step * 1.7, midiToHz(bass[bassIndex]), "triangle", 0.02, -0.2);
    }

    scheduleTone(audio.nextNoteAt, step * 0.78, midiToHz(melody[i]), "triangle", 0.032, 0.16);
    if (i % 4 === 0) {
      scheduleTone(audio.nextNoteAt + step * 0.1, step * 1.4, midiToHz(harmony[i]), "sine", 0.02, -0.05);
    }

    audio.beat += 1;
    audio.nextNoteAt += step;
  }

  if (audio.nodes.length > 600) audio.nodes.splice(0, 300);
}

function scheduleCreditsMusic() {
  if (!audio.ctx || !audio.started) return;
  audio.bpm = 96;
  const secondsPerBeat = 60 / audio.bpm;
  const step = secondsPerBeat / 2;
  const lookAhead = 0.18;
  const now = audio.ctx.currentTime;
  const melody = [67, 71, 74, 79, 78, 74, 71, 67, 64, 67, 71, 76, 74, 71, 67, 64];
  const chord = [48, 55, 60, 64, 50, 57, 62, 65, 52, 59, 64, 67, 43, 50, 55, 59];

  while (audio.nextNoteAt < now + lookAhead) {
    const i = audio.beat % melody.length;
    if (i % 4 === 0) {
      scheduleTone(audio.nextNoteAt, step * 3.2, midiToHz(chord[i]), "triangle", 0.026, -0.18);
      scheduleTone(audio.nextNoteAt + step * 0.08, step * 3, midiToHz(chord[i + 1]), "sine", 0.018, 0);
      scheduleTone(audio.nextNoteAt + step * 0.16, step * 2.8, midiToHz(chord[i + 2]), "sine", 0.014, 0.18);
    }
    scheduleTone(audio.nextNoteAt, step * 0.9, midiToHz(melody[i]), "triangle", 0.026, 0.1);
    audio.beat += 1;
    audio.nextNoteAt += step;
  }

  if (audio.nodes.length > 600) audio.nodes.splice(0, 300);
}
const PIXEL_FONT = {
  A: ["011110", "111111", "110011", "111111", "110011", "110011", "110011"],
  B: ["111110", "110011", "110011", "111110", "110011", "110011", "111110"],
  C: ["011111", "111111", "110000", "110000", "110000", "111111", "011111"],
  D: ["111110", "111111", "110011", "110011", "110011", "111111", "111110"],
  E: ["111111", "110000", "110000", "111110", "110000", "110000", "111111"],
  F: ["111111", "110000", "110000", "111110", "110000", "110000", "110000"],
  G: ["011111", "111111", "110000", "110111", "110011", "111111", "011111"],
  H: ["110011", "110011", "110011", "111111", "110011", "110011", "110011"],
  I: ["111111", "001100", "001100", "001100", "001100", "001100", "111111"],
  J: ["001111", "000110", "000110", "000110", "110110", "111110", "011100"],
  K: ["110011", "110110", "111100", "111000", "111100", "110110", "110011"],
  L: ["110000", "110000", "110000", "110000", "110000", "110000", "111111"],
  M: ["110011", "111111", "111111", "111111", "110011", "110011", "110011"],
  N: ["110011", "111011", "111111", "110111", "110011", "110011", "110011"],
  O: ["011110", "111111", "110011", "110011", "110011", "111111", "011110"],
  P: ["111110", "110011", "110011", "111110", "110000", "110000", "110000"],
  Q: ["011110", "111111", "110011", "110011", "110111", "111110", "011011"],
  R: ["111110", "110011", "110011", "111110", "111100", "110110", "110011"],
  S: ["011111", "111111", "110000", "111110", "000011", "111111", "111110"],
  T: ["111111", "111111", "001100", "001100", "001100", "001100", "001100"],
  U: ["110011", "110011", "110011", "110011", "110011", "111111", "011110"],
  V: ["110011", "110011", "110011", "110011", "110011", "011110", "001100"],
  W: ["110011", "110011", "110011", "110011", "111111", "111111", "110011"],
  X: ["110011", "110011", "011110", "001100", "011110", "110011", "110011"],
  Y: ["110011", "110011", "011110", "001100", "001100", "001100", "001100"],
  Z: ["111111", "000011", "000110", "001100", "011000", "110000", "111111"],
  0: ["011110", "111111", "110111", "111111", "111011", "111111", "011110"],
  1: ["001100", "011100", "001100", "001100", "001100", "001100", "111111"],
  2: ["111110", "000011", "000011", "011110", "110000", "110000", "111111"],
  3: ["111110", "000011", "000011", "011110", "000011", "000011", "111110"],
  4: ["110011", "110011", "110011", "111111", "000011", "000011", "000011"],
  5: ["111111", "110000", "110000", "111110", "000011", "000011", "111110"],
  6: ["011111", "110000", "110000", "111110", "110011", "110011", "011110"],
  7: ["111111", "000011", "000110", "001100", "011000", "011000", "011000"],
  8: ["011110", "110011", "110011", "011110", "110011", "110011", "011110"],
  9: ["011110", "110011", "110011", "011111", "000011", "000011", "111110"],
  "*": ["001100", "111111", "011110", "111111", "011110", "111111", "001100"],
  ".": ["000000", "000000", "000000", "000000", "000000", "011000", "011000"],
  ",": ["000000", "000000", "000000", "000000", "011000", "001100", "011000"],
  ":": ["000000", "011000", "011000", "000000", "011000", "011000", "000000"],
  "!": ["001100", "001100", "001100", "001100", "001100", "000000", "001100"],
  "?": ["011110", "110011", "000011", "000110", "001100", "000000", "001100"],
  "-": ["000000", "000000", "000000", "111111", "111111", "000000", "000000"],
  "/": ["000011", "000110", "000110", "001100", "011000", "011000", "110000"],
  "'": ["001100", "001100", "011000", "000000", "000000", "000000", "000000"],
  " ": ["000000", "000000", "000000", "000000", "000000", "000000", "000000"],
};

const sansSource = new Image();
sansSource.src = "sans-colored.png?v=1";
let sansSprite = null;

sansSource.addEventListener("load", () => {
  sansSprite = sansSource;
});

const heartSource = new Image();
heartSource.src = "heart-photo.webp?v=4";
let heartSprite = null;

heartSource.addEventListener("load", () => {
  try {
    heartSprite = makeTransparentSprite(heartSource);
  } catch (error) {
    heartSprite = null;
  }
});

const logoSource = new Image();
logoSource.src = "undertale-font.jpg";

const boneSource = new Image();
boneSource.src = "bone-reference.webp?v=6";
let boneSprite = null;

boneSource.addEventListener("load", () => {
  try {
    boneSprite = makeBoneSprite(boneSource);
  } catch (error) {
    boneSprite = null;
  }
});

const blasterSource = new Image();
blasterSource.src = "blaster-head.png?v=1";
let blasterSprite = null;

blasterSource.addEventListener("load", () => {
  try {
    blasterSprite = makeWhiteSprite(blasterSource);
  } catch (error) {
    blasterSprite = null;
  }
});

const soul = {
  x: BOX.x + BOX.w / 2,
  y: BOX.y + BOX.h / 2,
  size: 24,
  vx: 0,
  vy: 0,
  hp: 92,
  maxHp: 92,
  kr: 0,
  iframes: 0,
  grounded: false,
  coyote: 0,
  jumpBuffer: 0,
};

const boss = {
  hp: BOSS_MAX_HP,
  maxHp: BOSS_MAX_HP,
  dodge: 0,
  sweat: 0,
  grin: 1,
  death: 0,
  move: {
    kind: "idle",
    t: 0,
    d: 0,
    strength: 0,
  },
};

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

function triggerSansMove(kind, duration = 0.22, strength = 1) {
  boss.move.kind = kind;
  boss.move.t = 0;
  boss.move.d = Math.max(0.05, duration);
  boss.move.strength = strength;
}

function updateSansMove(dt) {
  if (boss.move.d <= 0) return;
  boss.move.t = Math.min(boss.move.d, boss.move.t + dt);
  if (boss.move.t >= boss.move.d) {
    boss.move.kind = "idle";
    boss.move.d = 0;
    boss.move.strength = 0;
  }
}

let state = "device";
let turn = 1;
let mode = "menu";
let menuIndex = 0;
let subIndex = 0;
let submenu = "";
let message = "";
let overlayTimer = 0;
let attackTimer = 0;
let attackLength = 6;
let timingTimer = 0;
let timingCursor = 0;
let timingStopped = false;
let timingScore = 0;
let attackPower = 1;
let wave = 0;
let mercy = 0;
let endingIndex = 0;
let endingKind = "survive";
let creditsTime = 0;
let creditsDone = false;
let postFightIndex = 0;
let finalChoiceIndex = 0;
let finalChoiceKind = "";
let deathIndex = 0;
let deathTimer = 0;
let deathLineTimer = 0;
let usedItems = [];
let hazards = [];
let beams = [];
let blastersThisAttack = 0;
let soulHistory = [];
let damagePopups = [];
let gravity = "free";
let gravityTimer = 0;
let shake = 0;
let lastTime = 0;
let blink = 0;

const quips = [
  "* sans is sparing you the lecture.",
  "* you feel like you're gonna have a bad time.",
  "* blue means stop. orange means move.",
  "* sans shrugs. somehow, that's worse.",
  "* there is a whoopee cushion sound in the distance.",
];

const deathDialogue = [
  "* ...",
  "* welp.",
  "* guess that's it, huh?",
  "* don't say i didn't warn ya.",
  "* ...",
  "* see ya, kid.",
];

const endingSurvive = [
  "* ...",
  "* heh.",
  "* you're still standing.",
  "* gotta admit, kid...",
  "* that's pretty impressive.",
  "* most folks would've reset by now.",
  "* maybe you really are different.",
  "* ...",
  "* don't get cocky, though.",
];

const endingSpare = [
  "* ...",
  "* huh.",
  "* you picked MERCY.",
  "* after all that.",
  "* heh.",
  "* guess some jokes do land twice.",
  "* ...",
  "* alright.",
  "* i'll let this one slide.",
];

const endingPeace = [
  "* ...",
  "* you lower your weapon.",
  "* sans looks tired.",
  "* more tired than usual.",
  "* ...",
  "* good choice, kid.",
];

const endingFight = [
  "* ...",
  "* so you're still swinging.",
  "* figured.",
  "* well...",
  "* don't say i didn't give you a chance.",
  "* ...",
  "* bad time it is.",
];

const endingLeave = [
  "* ...",
  "* you're leaving?",
  "* heh.",
  "* probably the smartest thing anybody's done today.",
  "* ...",
  "* see ya.",
];

const postFightDialogue = [
  "* ...",
  "* sans adjusts his jacket.",
  "* not bad, kid.",
  "* you've made it farther than i thought.",
  "* but here's the thing.",
  "* fighting forever is kinda boring.",
  "* ...",
  "* so. what's it gonna be?",
];

const creditsLines = [
  "SANS CUSTOM BOSSFIGHT",
  "",
  "GAME DESIGN",
  "Pixe",
  "",
  "PROGRAMMING",
  "Pixe",
  "",
  "PIXEL ART",
  "SANS SPRITES",
  "",
  "MUSIC",
  "MEGALOVANIA",
  "",
  "SPECIAL THANKS",
  "EVERYONE WHO PLAYED",
  "",
  "THANKS FOR PLAYING",
  "",
  "PRESS ENTER TO RETURN",
];

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function makeUndertaleSprite(source) {
  const offscreen = document.createElement("canvas");
  const scale = 2;
  offscreen.width = source.naturalWidth * scale;
  offscreen.height = source.naturalHeight * scale;
  const off = offscreen.getContext("2d");
  off.imageSmoothingEnabled = false;
  off.drawImage(source, 0, 0, offscreen.width, offscreen.height);

  const pixels = off.getImageData(0, 0, offscreen.width, offscreen.height);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const r = pixels.data[i];
    const g = pixels.data[i + 1];
    const b = pixels.data[i + 2];
    if (r > 225 && g > 225 && b > 225) {
      pixels.data[i + 3] = 0;
    } else {
      pixels.data[i] = 255;
      pixels.data[i + 1] = 255;
      pixels.data[i + 2] = 255;
      pixels.data[i + 3] = 255;
    }
  }
  off.putImageData(pixels, 0, 0);
  return offscreen;
}

function makeTransparentSprite(source) {
  const sourceCanvas = document.createElement("canvas");
  sourceCanvas.width = source.naturalWidth;
  sourceCanvas.height = source.naturalHeight;
  const sourceCtx = sourceCanvas.getContext("2d");
  sourceCtx.imageSmoothingEnabled = false;
  sourceCtx.drawImage(source, 0, 0);

  const pixels = sourceCtx.getImageData(0, 0, sourceCanvas.width, sourceCanvas.height);
  let minX = sourceCanvas.width;
  let minY = sourceCanvas.height;
  let maxX = 0;
  let maxY = 0;

  for (let i = 0; i < pixels.data.length; i += 4) {
    const r = pixels.data[i];
    const g = pixels.data[i + 1];
    const b = pixels.data[i + 2];
    const pixel = i / 4;
    const x = pixel % sourceCanvas.width;
    const y = Math.floor(pixel / sourceCanvas.width);
    const isBackground = r > 165 && g > 165 && b > 165;
    const isHeart = r > 105 && g < 135 && b < 135 && r > g * 1.35 && r > b * 1.35;

    if (isBackground || !isHeart) {
      pixels.data[i + 3] = 0;
    } else {
      pixels.data[i] = 255;
      pixels.data[i + 1] = Math.min(20, g);
      pixels.data[i + 2] = Math.min(20, b);
      pixels.data[i + 3] = 255;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }

  if (maxX <= minX || maxY <= minY) {
    return { canvas: sourceCanvas, width: sourceCanvas.width, height: sourceCanvas.height };
  }

  sourceCtx.putImageData(pixels, 0, 0);
  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;
  const offscreen = document.createElement("canvas");
  offscreen.width = cropW;
  offscreen.height = cropH;
  const off = offscreen.getContext("2d");
  off.imageSmoothingEnabled = false;
  off.drawImage(
    sourceCanvas,
    minX,
    minY,
    cropW,
    cropH,
    0,
    0,
    cropW,
    cropH
  );
  return { canvas: offscreen, width: cropW, height: cropH };
}

function makeMonochromeSprite(source) {
  const sourceCanvas = document.createElement("canvas");
  sourceCanvas.width = source.naturalWidth;
  sourceCanvas.height = source.naturalHeight;
  const sourceCtx = sourceCanvas.getContext("2d");
  sourceCtx.imageSmoothingEnabled = false;
  sourceCtx.drawImage(source, 0, 0);

  const pixels = sourceCtx.getImageData(0, 0, sourceCanvas.width, sourceCanvas.height);
  let minX = sourceCanvas.width;
  let minY = sourceCanvas.height;
  let maxX = 0;
  let maxY = 0;

  for (let i = 0; i < pixels.data.length; i += 4) {
    const r = pixels.data[i];
    const g = pixels.data[i + 1];
    const b = pixels.data[i + 2];
    const pixel = i / 4;
    const x = pixel % sourceCanvas.width;
    const y = Math.floor(pixel / sourceCanvas.width);
    const isInk = r < 170 || g < 170 || b < 170;

    if (!isInk) {
      pixels.data[i + 3] = 0;
    } else {
      pixels.data[i] = 255;
      pixels.data[i + 1] = 255;
      pixels.data[i + 2] = 255;
      pixels.data[i + 3] = 255;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }

  if (maxX <= minX || maxY <= minY) {
    return { canvas: sourceCanvas, width: sourceCanvas.width, height: sourceCanvas.height };
  }

  sourceCtx.putImageData(pixels, 0, 0);
  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;
  const offscreen = document.createElement("canvas");
  offscreen.width = cropW;
  offscreen.height = cropH;
  const off = offscreen.getContext("2d");
  off.imageSmoothingEnabled = false;
  off.drawImage(sourceCanvas, minX, minY, cropW, cropH, 0, 0, cropW, cropH);
  return { canvas: offscreen, width: cropW, height: cropH };
}

function makeBoneSprite(source) {
  const sourceCanvas = document.createElement("canvas");
  sourceCanvas.width = source.naturalWidth;
  sourceCanvas.height = source.naturalHeight;
  const sourceCtx = sourceCanvas.getContext("2d");
  sourceCtx.imageSmoothingEnabled = false;
  sourceCtx.drawImage(source, 0, 0);

  const pixels = sourceCtx.getImageData(0, 0, sourceCanvas.width, sourceCanvas.height);
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const transparent = new Uint8Array(w * h);
  const queue = [];

  function isOutsideBackground(index) {
    const r = pixels.data[index * 4];
    const g = pixels.data[index * 4 + 1];
    const b = pixels.data[index * 4 + 2];
    return r > 185 && g > 185 && b > 185;
  }

  function push(index) {
    if (index < 0 || index >= transparent.length || transparent[index] || !isOutsideBackground(index)) return;
    transparent[index] = 1;
    queue.push(index);
  }

  for (let x = 0; x < w; x += 1) {
    push(x);
    push((h - 1) * w + x);
  }
  for (let y = 0; y < h; y += 1) {
    push(y * w);
    push(y * w + w - 1);
  }

  while (queue.length) {
    const index = queue.shift();
    const x = index % w;
    const y = Math.floor(index / w);
    if (x > 0) push(index - 1);
    if (x < w - 1) push(index + 1);
    if (y > 0) push(index - w);
    if (y < h - 1) push(index + w);
  }

  let minX = w;
  let minY = h;
  let maxX = 0;
  let maxY = 0;
  for (let i = 0; i < transparent.length; i += 1) {
    if (transparent[i]) {
      pixels.data[i * 4 + 3] = 0;
      continue;
    }
    const alpha = pixels.data[i * 4 + 3];
    if (alpha > 0) {
      const r = pixels.data[i * 4];
      const g = pixels.data[i * 4 + 1];
      const b = pixels.data[i * 4 + 2];
      const isOutline = r < 120 && g < 120 && b < 120;
      if (isOutline) {
        pixels.data[i * 4] = 255;
        pixels.data[i * 4 + 1] = 255;
        pixels.data[i * 4 + 2] = 255;
        const x = i % w;
        const y = Math.floor(i / w);
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      } else {
        pixels.data[i * 4 + 3] = 0;
      }
    }
  }

  sourceCtx.putImageData(pixels, 0, 0);
  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;
  const offscreen = document.createElement("canvas");
  offscreen.width = cropW;
  offscreen.height = cropH;
  const off = offscreen.getContext("2d");
  off.imageSmoothingEnabled = false;
  off.drawImage(sourceCanvas, minX, minY, cropW, cropH, 0, 0, cropW, cropH);
  return { canvas: offscreen, width: cropW, height: cropH };
}

function makeWhiteSprite(source) {
  const sourceCanvas = document.createElement("canvas");
  sourceCanvas.width = source.naturalWidth;
  sourceCanvas.height = source.naturalHeight;
  const sourceCtx = sourceCanvas.getContext("2d");
  sourceCtx.imageSmoothingEnabled = false;
  sourceCtx.drawImage(source, 0, 0);

  const pixels = sourceCtx.getImageData(0, 0, sourceCanvas.width, sourceCanvas.height);
  let minX = sourceCanvas.width;
  let minY = sourceCanvas.height;
  let maxX = 0;
  let maxY = 0;

  for (let i = 0; i < pixels.data.length; i += 4) {
    const r = pixels.data[i];
    const g = pixels.data[i + 1];
    const b = pixels.data[i + 2];
    const pixel = i / 4;
    const x = pixel % sourceCanvas.width;
    const y = Math.floor(pixel / sourceCanvas.width);
    const isWhite = r > 150 && g > 150 && b > 150 && Math.abs(r - g) < 45 && Math.abs(r - b) < 45;

    if (!isWhite) {
      pixels.data[i + 3] = 0;
    } else {
      pixels.data[i] = 255;
      pixels.data[i + 1] = 255;
      pixels.data[i + 2] = 255;
      pixels.data[i + 3] = 255;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }

  sourceCtx.putImageData(pixels, 0, 0);
  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;
  const offscreen = document.createElement("canvas");
  offscreen.width = cropW;
  offscreen.height = cropH;
  const off = offscreen.getContext("2d");
  off.imageSmoothingEnabled = false;
  off.drawImage(sourceCanvas, minX, minY, cropW, cropH, 0, 0, cropW, cropH);
  return { canvas: offscreen, width: cropW, height: cropH };
}

function setOverlay(text, duration = 0) {
  ui.screenText.textContent = text;
  ui.screenText.classList.toggle("is-hidden", !text);
  overlayTimer = duration;
}

function setBattleBox(box) {
  BOX.x = box.x;
  BOX.y = box.y;
  BOX.w = box.w;
  BOX.h = box.h;
}

function isWideBoneLaneWave(waveId) {
  return waveId === 10;
}

function keepWaveDifficulty(waveId) {
  return true;
}

function isHardenedWave(waveId) {
  return !keepWaveDifficulty(waveId);
}

function resetSoul() {
  soul.x = BOX.x + BOX.w / 2;
  soul.y = BOX.y + BOX.h / 2;
  soul.vx = 0;
  soul.vy = 0;
  soul.iframes = 0;
  soul.grounded = false;
  soul.coyote = 0;
  soul.jumpBuffer = 0;
}

function resetSoulHistory() {
  soulHistory = [{ t: attackTimer, x: soul.x, y: soul.y }];
}

function recordSoulHistory() {
  soulHistory.push({ t: attackTimer, x: soul.x, y: soul.y });
  while (soulHistory.length > 2 && attackTimer - soulHistory[0].t > 5.4) {
    soulHistory.shift();
  }
}

function soulPositionAgo(seconds) {
  const targetTime = attackTimer - seconds;
  let chosen = soulHistory[0] || { x: soul.x, y: soul.y };
  for (const point of soulHistory) {
    if (point.t > targetTime) break;
    chosen = point;
  }
  return chosen;
}

function addDamagePopup(amount) {
  const text = amount > 0 ? `-${amount} HP` : "MISS";
  damagePopups.push({
    text,
    x: W / 2 + 92,
    y: 48,
    t: 0,
    life: 1.05,
  });
}

function updateDamagePopups(dt) {
  for (const popup of damagePopups) popup.t += dt;
  damagePopups = damagePopups.filter((popup) => popup.t < popup.life);
}

function startGame() {
  setBattleBox(NORMAL_BOX);
  state = "fight";
  turn = 1;
  mode = "intro";
  menuIndex = 0;
  subIndex = 0;
  submenu = "";
  message = "* sans blocks the way.";
  mercy = 0;
  postFightIndex = 0;
  endingIndex = 0;
  endingKind = "survive";
  creditsTime = 0;
  creditsDone = false;
  deathIndex = 0;
  deathTimer = 0;
  deathLineTimer = 0;
  attackPower = 1;
  usedItems = [];
  hazards = [];
  beams = [];
  blastersThisAttack = 0;
  soulHistory = [];
  damagePopups = [];
  gravity = "free";
  boss.hp = boss.maxHp;
  boss.dodge = 0;
  boss.death = 0;
  soul.hp = soul.maxHp;
  soul.kr = 0;
  resetSoul();
  resetSoulHistory();
  setOverlay("Press Z / Enter", 0);
}

function restart() {
  setOverlay("");
  startGame();
}

function updateHud() {
  ui.hpLabel.textContent = `${Math.ceil(soul.hp)} / ${soul.maxHp}`;
  ui.levelLabel.textContent = state === "fight" ? String(turn) : state === "death" ? "END" : "--";
  ui.roomLabel.textContent =
    mode === "attack" ? "Bone Zone" : state === "credits" ? "Credits" : state === "death" ? "Judgement Hall" : "Last Corridor";
}

function enterMenu(text) {
  setBattleBox(NORMAL_BOX);
  mode = "menu";
  submenu = "";
  subIndex = 0;
  menuIndex = 0;
  hazards = [];
  beams = [];
  gravity = "free";
  resetSoul();
  message = text || quips[Math.min(turn - 1, quips.length - 1)];
}

function beginAttack() {
  mode = "attack";
  hazards = [];
  beams = [];
  blastersThisAttack = 0;
  wave = patternForTurn(turn);
  setBattleBox(isWideBoneLaneWave(wave) ? WIDE_BOX : NORMAL_BOX);
  attackTimer = 0;
  attackLength = ((isWideBoneLaneWave(wave) ? 6.6 : 5.5) + Math.min(turn, 17) * 0.18 + (isHardenedWave(wave) ? 0.35 : 0)) * DIFFICULTY.attackLength;
  gravity = wave === 1 || wave === 4 || wave === 6 ? "down" : "free";
  gravityTimer = 0.9;
  resetSoul();
  resetSoulHistory();
  setOverlay("");

  // Music beatdrop synced to the attack start.
  // Stronger drops on later turns to match difficulty ramp.
  resumeAudioIfNeeded();
  queueBeatDrop(turn >= 9 ? 1 : 0.65);

  // Undertale-ish: the boss "gets serious" when attacks start.
  triggerSansMove(turn >= 9 ? "teleport" : "nod", turn >= 9 ? 0.28 : 0.18, turn >= 9 ? 1 : 0.7);
}

function finishAttack() {
  beginFightTiming();
}

function beginFightTiming() {
  mode = "timing";
  hazards = [];
  beams = [];
  gravity = "free";
  timingTimer = 0;
  timingCursor = 0;
  timingStopped = false;
  timingScore = 0;
  resetSoul();
  message = "* Strike the center.";
}

function finishFightTiming() {
  const label = timingScore >= 0.9 ? "PERFECT" : timingScore >= 0.65 ? "NICE" : timingScore >= 0.35 ? "OK" : "MISS";
  attackPower = timingScore >= 0.9 ? 3 : timingScore >= 0.65 ? 2 : timingScore >= 0.35 ? 1 : 0;
  enterMenu(`* ${label}. ${quips[(turn - 1) % quips.length].replace(/^(\*\s*)+/, "")}`);
}

function updateFightTiming(dt) {
  timingTimer += dt;
  if (!timingStopped) {
    timingCursor = (Math.sin(timingTimer * 4.8 - Math.PI / 2) + 1) / 2;
    if (pressed.has("Enter") || pressed.has("KeyZ") || pressed.has("Space")) {
      timingStopped = true;
      timingScore = clamp01(1 - Math.abs(timingCursor - 0.5) * 2.4);
      timingTimer = 0;
      shake = 4 + timingScore * 8;
      triggerSansMove("snap", 0.16, 0.45 + timingScore);
      playLaserFire();
    }
  }
  if ((!timingStopped && timingTimer > 3.4) || (timingStopped && timingTimer > 0.65)) {
    finishFightTiming();
  }
}

function nextAttackTurn() {
  turn += 1;
  beginAttack();
}

function beginPostFightDialogue() {
  state = "postfight";
  mode = "cutscene";
  hazards = [];
  beams = [];
  gravity = "free";
  resetSoul();
  postFightIndex = 0;
  setOverlay(postFightDialogue[0], 0);
  triggerSansMove("nod", 0.18, 0.6);
}

function advancePostFightDialogue() {
  postFightIndex += 1;
  if (postFightIndex >= postFightDialogue.length) {
    beginFinalChoice();
    return;
  }
  setOverlay(postFightDialogue[postFightIndex], 0);
  triggerSansMove("nod", 0.16, 0.5);
}

function openSubmenu(name) {
  submenu = name;
  subIndex = 0;
  if (name === "ACT") message = "* what will you do?";
  if (name === "ITEM") message = "* you check your pockets.";
}

function chooseMenu() {
  if (submenu) {
    if (submenu === "ACT") chooseAct();
    if (submenu === "ITEM") chooseItem();
    return;
  }

  const choice = MENU[menuIndex];
  if (choice === "FIGHT") {
    const damageDone = Math.min(attackPower, boss.hp);
    boss.hp = Math.max(0, boss.hp - damageDone);
    addDamagePopup(damageDone);
    mercy = Math.max(0, mercy - 0.25);
    triggerSansMove("snap", 0.28, 1);
    shake = 8;
    if (boss.hp <= 0 && turn >= 5) {
      beginSansDeath();
      return;
    }
    if (boss.hp <= 0) boss.hp = 1;
    boss.dodge = damageDone > 0 ? 0 : 0.45;
    message =
      damageDone > 0
        ? turn < 5 && boss.hp <= 1
          ? "* sans dodges like it's nothing."
          : `* You hit sans for ${damageDone}. Sans HP: ${boss.hp} / ${boss.maxHp}.`
        : `* You missed. Sans HP: ${boss.hp} / ${boss.maxHp}.`;
    nextAttackTurn();
  } else if (choice === "ACT") {
    openSubmenu("ACT");
  } else if (choice === "ITEM") {
    openSubmenu("ITEM");
  } else {
    mercy += 0.75;
    message = mercy >= 4 ? "* sans seems ready to stop." : "* sans is still watching you.";
    nextAttackTurn();
  }
}

function beginSansDeath() {
  state = "death";
  mode = "cutscene";
  hazards = [];
  beams = [];
  gravity = "free";
  resetSoul();
  deathIndex = 0;
  deathTimer = 0;
  deathLineTimer = 0;
  boss.death = 0;
  message = "* sans is still standing.";
  setOverlay(deathDialogue[0], 0);
  triggerSansMove("snap", 0.38, 1.2);
}

function advanceDeathDialogue() {
  deathIndex += 1;
  deathLineTimer = 0;
  if (deathIndex >= deathDialogue.length) {
    beginCredits();
    return;
  }
  setOverlay(deathDialogue[deathIndex], 0);
}

function updateDeath(dt) {
  deathTimer += dt;
  deathLineTimer += dt;
  boss.death = clamp01(deathTimer / 8);
  if (deathLineTimer > 2.35 || pressed.has("Enter") || pressed.has("KeyZ") || pressed.has("KeyX")) {
    advanceDeathDialogue();
  }
}

function beginFinalChoice() {
  state = "choice";
  mode = "cutscene";
  hazards = [];
  beams = [];
  gravity = "free";
  resetSoul();
  finalChoiceIndex = 0;
  finalChoiceKind = "";
  setOverlay(finalChoiceOverlayText(), 0);
}

function finalChoiceOptions() {
  return ["SPARE", "FIGHT", "LEAVE"];
}

function finalChoiceOverlayText() {
  const opts = finalChoiceOptions();
  const lines = opts
    .map((o, i) => (i === finalChoiceIndex ? `> ${o}` : `  ${o}`))
    .join("\n");
  return `A CHOICE.\n\n${lines}\n\nARROWS TO MOVE\nZ / ENTER TO CHOOSE`;
}

function confirmFinalChoice() {
  const pick = finalChoiceOptions()[finalChoiceIndex];
  finalChoiceKind = pick.toLowerCase();
  if (pick === "SPARE") beginEnding("peace");
  else if (pick === "FIGHT") beginEnding("fight");
  else beginEnding("leave");
}

function beginEnding(kind) {
  state = "ending";
  mode = "cutscene";
  endingKind = kind;
  endingIndex = 0;
  hazards = [];
  beams = [];
  gravity = "free";
  resetSoul();
  setOverlay(currentEndingLine(), 0);
}

function currentEndingLine() {
  const lines =
    endingKind === "spare"
      ? endingSpare
      : endingKind === "peace"
        ? endingPeace
        : endingKind === "fight"
          ? endingFight
          : endingKind === "leave"
            ? endingLeave
            : endingSurvive;
  return lines[Math.min(endingIndex, lines.length - 1)] || "";
}

function advanceEnding() {
  const lines =
    endingKind === "spare"
      ? endingSpare
      : endingKind === "peace"
        ? endingPeace
        : endingKind === "fight"
          ? endingFight
          : endingKind === "leave"
            ? endingLeave
            : endingSurvive;
  endingIndex += 1;
  if (endingIndex >= lines.length) {
    beginCredits();
    return;
  }
  setOverlay(currentEndingLine(), 0);
}

function beginCredits() {
  state = "credits";
  mode = "cutscene";
  creditsTime = 0;
  creditsDone = false;
  setOverlay("");
}

function patternForTurn(t) {
  if (t <= 8) return (t - 1) % 5;
  if (t <= 12) return 5 + ((t - 9) % 4);
  // 5 more stages: turns 13-17 map to waves 9-13
  return 9 + (t - 13);
}

function chooseAct() {
  const act = ACTS[subIndex];
  if (act === "Check") {
    mercy += 1;
    message = `* SANS 1 ATK 1 DEF. HP ${boss.hp} / ${boss.maxHp}.`;
  } else if (act === "Joke") {
    mercy += 1.5;
    message = "* You tell sans a joke. He almost laughs.";
  } else {
    mercy += 1;
    soul.kr = Math.max(0, soul.kr - 8);
    message = "* You breathe. The blue pull feels less cruel.";
  }
  nextAttackTurn();
}

function chooseItem() {
  const item = ITEMS[subIndex];
  if (usedItems.includes(item)) {
    message = "* You already used that.";
    return;
  }
  usedItems.push(item);
  const heal = item === "Pie Slice" ? 44 : item === "Instant Noodles" ? 28 : 18;
  soul.hp = clamp(soul.hp + heal, 0, soul.maxHp);
  soul.kr = Math.max(0, soul.kr - 10);
  message = `* You ate the ${item}.`;
  nextAttackTurn();
}

function damage(amount, kr = 5) {
  if (soul.iframes > 0) return;
  amount *= DIFFICULTY.damage;
  kr *= DIFFICULTY.damage;
  soul.hp = clamp(soul.hp - amount, 0, soul.maxHp);
  soul.kr = clamp(soul.kr + kr, 0, 35);
  soul.iframes = EASY_MODE ? 0.8 : 0.45;
  shake = 10;
  if (soul.hp <= 0) {
    state = "lose";
    setOverlay("sans wins.\npress R to retry.", 0);
  }
}

function updateMenuInput() {
  const list = submenu === "ACT" ? ACTS : submenu === "ITEM" ? ITEMS : MENU;
  if (pressed.has("ArrowLeft") || pressed.has("KeyA") || pressed.has("ArrowUp") || pressed.has("KeyW")) {
    const index = submenu ? "subIndex" : "menuIndex";
    if (index === "subIndex") subIndex = (subIndex + list.length - 1) % list.length;
    else menuIndex = (menuIndex + list.length - 1) % list.length;
  }
  if (pressed.has("ArrowRight") || pressed.has("KeyD") || pressed.has("ArrowDown") || pressed.has("KeyS")) {
    const index = submenu ? "subIndex" : "menuIndex";
    if (index === "subIndex") subIndex = (subIndex + 1) % list.length;
    else menuIndex = (menuIndex + 1) % list.length;
  }
  if (pressed.has("KeyX")) {
    submenu = "";
    message = "* Think fast, but not too fast.";
  }
  if (pressed.has("Enter") || pressed.has("KeyZ")) {
    chooseMenu();
  }
}

function updateSoul(dt) {
  const left = keys.ArrowLeft || keys.KeyA;
  const right = keys.ArrowRight || keys.KeyD;
  const up = keys.ArrowUp || keys.KeyW;
  const down = keys.ArrowDown || keys.KeyS;
  const mx = (right ? 1 : 0) - (left ? 1 : 0);
  const my = (down ? 1 : 0) - (up ? 1 : 0);

  const wantJump =
    pressed.has("Space") ||
    pressed.has("ArrowUp") ||
    pressed.has("KeyW") ||
    pressed.has("ArrowLeft") ||
    pressed.has("ArrowRight") ||
    pressed.has("KeyA") ||
    pressed.has("KeyD");

  if (wantJump) soul.jumpBuffer = 0.14;
  else soul.jumpBuffer = Math.max(0, soul.jumpBuffer - dt);

  soul.coyote = soul.grounded ? 0.1 : Math.max(0, soul.coyote - dt);

  if (gravity === "free") {
    const accel = EASY_MODE ? 2800 : 2400;
    const maxSpeed = EASY_MODE ? 305 : 255;
    const friction = 13.5;
    soul.vx += mx * accel * dt;
    soul.vy += my * accel * dt;
    if (mx === 0) soul.vx *= Math.exp(-friction * dt);
    if (my === 0) soul.vy *= Math.exp(-friction * dt);
    soul.vx = clamp(soul.vx, -maxSpeed, maxSpeed);
    soul.vy = clamp(soul.vy, -maxSpeed, maxSpeed);
  } else {
    const g = gravity === "down" ? 820 : gravity === "up" ? -820 : 0;
    const sideG = gravity === "right" ? 820 : gravity === "left" ? -820 : 0;
    soul.vx += sideG * dt;
    soul.vy += g * dt;
    if (gravity === "down" || gravity === "up") {
      const airControl = EASY_MODE ? 2150 : 1800;
      const maxH = EASY_MODE ? 285 : 245;
      soul.vx += mx * airControl * dt;
      soul.vx = clamp(soul.vx, -maxH, maxH);
      const canJump = soul.coyote > 0;
      if (soul.jumpBuffer > 0 && canJump) {
        soul.vy = gravity === "down" ? -430 : 430;
        soul.jumpBuffer = 0;
        soul.coyote = 0;
        soul.grounded = false;
      }
    } else {
      const airControl = EASY_MODE ? 2150 : 1800;
      const maxV = EASY_MODE ? 285 : 245;
      soul.vy += my * airControl * dt;
      soul.vy = clamp(soul.vy, -maxV, maxV);
      const canJump = soul.coyote > 0;
      if (soul.jumpBuffer > 0 && canJump) {
        soul.vx = gravity === "right" ? -430 : 430;
        soul.jumpBuffer = 0;
        soul.coyote = 0;
        soul.grounded = false;
      }
    }
  }

  soul.x += soul.vx * dt;
  soul.y += soul.vy * dt;
  soul.grounded = false;

  const half = soul.size / 2;
  if (soul.x < BOX.x + half) {
    soul.x = BOX.x + half;
    soul.vx = 0;
    if (gravity === "left") soul.grounded = true;
  }
  if (soul.x > BOX.x + BOX.w - half) {
    soul.x = BOX.x + BOX.w - half;
    soul.vx = 0;
    if (gravity === "right") soul.grounded = true;
  }
  if (soul.y < BOX.y + half) {
    soul.y = BOX.y + half;
    soul.vy = 0;
    if (gravity === "up") soul.grounded = true;
  }
  if (soul.y > BOX.y + BOX.h - half) {
    soul.y = BOX.y + BOX.h - half;
    soul.vy = 0;
    if (gravity === "down") soul.grounded = true;
  }
}

function addBone(x, y, w, h, vx, vy, type = "white") {
  if (mode === "attack" && isHardenedWave(wave)) {
    vx *= 1.1;
    vy *= 1.1;
  }
  vx *= DIFFICULTY.speed;
  vy *= DIFFICULTY.speed;
  hazards.push({ kind: "bone", x, y, w: w * 0.78, h: h * 0.78, vx, vy, type });
}

function addBlade(x, y, w, h, vx, vy, type = "white", angle = 0) {
  if (mode === "attack" && isHardenedWave(wave)) {
    vx *= 1.08;
    vy *= 1.08;
  }
  vx *= DIFFICULTY.speed;
  vy *= DIFFICULTY.speed;
  hazards.push({ kind: "blade", x, y, w: w * 0.72, h: h * 0.72, vx, vy, type, angle, spin: (Math.random() - 0.5) * 1.4 });
}

function addHomingBone(x, y, speed = 86) {
  speed *= DIFFICULTY.homingBoneSpeed;
  const dx = soul.x - x;
  const dy = soul.y - y;
  const len = Math.hypot(dx, dy) || 1;
  hazards.push({
    kind: "homingBone",
    x,
    y,
    w: 14,
    h: 52,
    vx: (dx / len) * speed,
    vy: (dy / len) * speed,
    type: "white",
    speed,
    life: 4,
    age: 0,
    wobble: Math.random() * Math.PI * 2,
  });
}

function addBlaster(x, y, angle, delay) {
  const warningDelay = delay * DIFFICULTY.blasterDelay + 0.55;
  beams.push({ x, y, angle, delay: warningDelay, life: 1.15 * DIFFICULTY.blasterLife });
  playLaserCharge(warningDelay);
  triggerSansMove("snap", 0.18, 0.9);
}

function spawnUnusedBoneWave(t, dt) {
  const pulse = (offset, interval) => {
    interval *= DIFFICULTY.spawn;
    return Math.floor((t - offset) / interval) !== Math.floor((t - dt - offset) / interval);
  };
  const edgePoint = (side) => {
    if (side === 0) return { x: BOX.x - 34, y: BOX.y + Math.random() * BOX.h };
    if (side === 1) return { x: BOX.x + BOX.w + 6, y: BOX.y + Math.random() * BOX.h };
    if (side === 2) return { x: BOX.x + Math.random() * BOX.w, y: BOX.y - 34 };
    return { x: BOX.x + Math.random() * BOX.w, y: BOX.y + BOX.h + 6 };
  };
  const sweepColumn = (x, gapY, color = "white", speed = -320) => {
    const gap = EASY_MODE ? 82 : 52;
    addBlade(x, BOX.y - 8, 18, Math.max(24, gapY - BOX.y - 44), speed, 0, color, 0);
    addBlade(x, gapY + gap, 18, Math.max(24, BOX.y + BOX.h - gapY - gap), speed, 0, color, 0);
  };
  const sweepRow = (y, gapX, color = "white", speed = 320) => {
    const gap = EASY_MODE ? 90 : 52;
    addBlade(BOX.x - 8, y, Math.max(24, gapX - BOX.x - 44), 18, 0, speed, color, 0);
    addBlade(gapX + gap, y, Math.max(24, BOX.x + BOX.w - gapX - gap), 18, 0, speed, color, 0);
  };

  if (wave === 0) {
    if (pulse(0.25, 0.72)) {
      const top = Math.random() > 0.5;
      addBlade(BOX.x + 24 + Math.random() * (BOX.w - 48), top ? BOX.y - 82 : BOX.y + BOX.h + 10, 18, 78, 0, top ? 300 : -300, "white", 0);
    }
    if (crossed(t, dt, 1.4) || crossed(t, dt, 3.8)) addHomingBone(BOX.x - 32, BOX.y + BOX.h * (t < 2 ? 0.3 : 0.7), 82);
    if (pulse(1.55, 1.15)) addBlade(BOX.x + BOX.w + 18, BOX.y + 26 + Math.random() * (BOX.h - 52), 108, 16, -330, 0, "blue", 0);
  } else if (wave === 1) {
    if (crossed(t, dt, 0.25)) gravity = "free";
    if (pulse(0.35, 0.64)) {
      const y = BOX.y + 24 + Math.random() * (BOX.h - 48);
      addBlade(BOX.x - 118, y, 104, 16, 350, 0, Math.random() > 0.5 ? "orange" : "white", 0.1);
      addBlade(BOX.x + BOX.w + 14, BOX.y + BOX.h - (y - BOX.y) - 24, 104, 16, -350, 0, "blue", -0.1);
    }
    if (crossed(t, dt, 1.2) || crossed(t, dt, 3.2)) {
      const p = edgePoint(Math.floor(Math.random() * 4));
      addHomingBone(p.x, p.y, 95);
    }
  } else if (wave === 2) {
    if (pulse(0.15, 0.5)) {
      const gapX = BOX.x + 54 + Math.random() * (BOX.w - 108);
      for (let x = BOX.x + 10; x < BOX.x + BOX.w; x += 58) {
        if (Math.abs(x - gapX) > 42) addBlade(x, BOX.y - 70, 16, 64, 0, 370, "white", 0);
      }
    }
    if (pulse(1.0, 1.35)) addHomingBone(BOX.x + BOX.w + 12, BOX.y + 20 + Math.random() * (BOX.h - 40), 88);
  } else if (wave === 3) {
    if (pulse(0.3, 0.58)) {
      const y = BOX.y + 32 + Math.random() * (BOX.h - 64);
      addBlade(BOX.x - 118, y, 110, 16, 390, 0, "orange", 0);
      addBlade(BOX.x + BOX.w + 10, y + (Math.random() > 0.5 ? -42 : 42), 110, 16, -390, 0, "white", 0);
    }
    if (pulse(0.75, 1.8)) {
      addHomingBone(BOX.x + Math.random() * BOX.w, BOX.y - 32, 108);
      addHomingBone(BOX.x + Math.random() * BOX.w, BOX.y + BOX.h + 8, 108);
    }
  } else if (wave === 4) {
    if (crossed(t, dt, 0.2)) gravity = "left";
    if (crossed(t, dt, 1.55)) gravity = "right";
    if (crossed(t, dt, 2.85)) gravity = "free";
    if (pulse(0.3, 0.7)) {
      const fromTop = Math.random() > 0.5;
      addBlade(BOX.x + 18 + Math.random() * (BOX.w - 36), fromTop ? BOX.y - 84 : BOX.y + BOX.h + 12, 18, 82, 0, fromTop ? 360 : -360, "blue", 0);
    }
    if (crossed(t, dt, 3.4)) addHomingBone(BOX.x + BOX.w + 12, BOX.y + Math.random() * BOX.h, 120);
  } else if (wave === 5) {
    if (pulse(0.22, 0.46)) {
      const side = Math.floor(Math.random() * 4);
      const p = edgePoint(side);
      const horizontal = side < 2;
      addBlade(p.x, p.y, horizontal ? 112 : 16, horizontal ? 16 : 84, side === 0 ? 430 : side === 1 ? -430 : 0, side === 2 ? 430 : side === 3 ? -430 : 0, Math.random() > 0.55 ? "orange" : "white", 0);
    }
    if (pulse(0.9, 1.35)) addHomingBone(BOX.x - 34, BOX.y + 20 + Math.random() * (BOX.h - 40), 108);
  } else if (wave === 6) {
    if (crossed(t, dt, 0.2)) gravity = "down";
    if (crossed(t, dt, 2.4)) gravity = "free";
    if (pulse(0.35, 0.55)) {
      const gap = BOX.x + 42 + Math.random() * (BOX.w - 84);
      for (let x = BOX.x + 8; x < BOX.x + BOX.w; x += 52) {
        if (Math.abs(x - gap) > 34) addBlade(x, BOX.y + BOX.h + 10, 16, 78, 0, -390, "white", 0);
      }
    }
    if (crossed(t, dt, 1.5) || crossed(t, dt, 3.6)) addHomingBone(BOX.x + BOX.w + 8, BOX.y + BOX.h - 28, 112);
  } else if (wave === 7) {
    if (pulse(0.2, 0.36)) {
      const fromLeft = Math.random() > 0.5;
      addBlade(fromLeft ? BOX.x - 120 : BOX.x + BOX.w + 10, BOX.y + 16 + Math.random() * (BOX.h - 32), 112, 14, fromLeft ? 470 : -470, 0, "blue", 0);
    }
    if (pulse(0.75, 1.25)) {
      const p = edgePoint(Math.floor(Math.random() * 4));
      addHomingBone(p.x, p.y, 122);
    }
  } else if (wave === 8) {
    if (pulse(0.18, 0.5)) {
      addBlade(BOX.x - 112, BOX.y + 30 + Math.random() * (BOX.h - 60), 100, 16, 430, 0, "white", 0);
      addBlade(BOX.x + BOX.w + 12, BOX.y + 30 + Math.random() * (BOX.h - 60), 100, 16, -430, 0, "orange", 0);
    }
    if (pulse(1.0, 1.15)) addHomingBone(BOX.x + Math.random() * BOX.w, BOX.y - 34, 118);
  } else if (wave === 9) {
    if (pulse(0.18, 0.44)) {
      const gapY = BOX.y + 34 + Math.random() * (BOX.h - 86);
      sweepColumn(BOX.x + BOX.w + 18, gapY, Math.random() > 0.5 ? "blue" : "white", -440);
    }
    if (pulse(0.9, 1.25)) addHomingBone(BOX.x - 34, BOX.y + 20 + Math.random() * (BOX.h - 40), 126);
  } else if (wave === 10) {
    if (crossed(t, dt, 0.25)) gravity = "up";
    if (crossed(t, dt, 1.75)) gravity = "down";
    if (crossed(t, dt, 3.15)) gravity = "free";
    if (pulse(0.3, 0.52)) {
      const gapX = BOX.x + 46 + Math.random() * (BOX.w - 92);
      sweepRow(BOX.y - 18, gapX, "orange", 380);
    }
    if (pulse(0.95, 1.35)) addHomingBone(BOX.x + BOX.w + 8, BOX.y + Math.random() * BOX.h, 120);
  } else if (wave === 11) {
    if (pulse(0.14, 0.34)) {
      const fromLeft = Math.random() > 0.5;
      addBlade(fromLeft ? BOX.x - 120 : BOX.x + BOX.w + 12, BOX.y + 18 + Math.random() * (BOX.h - 36), 116, 14, fromLeft ? 520 : -520, 0, Math.random() > 0.55 ? "blue" : "white", 0);
    }
    if (pulse(0.7, 0.95)) {
      const p = edgePoint(Math.floor(Math.random() * 4));
      addHomingBone(p.x, p.y, 136);
    }
  } else if (wave === 12) {
    if (pulse(0.2, 0.5)) {
      const gapY = BOX.y + 36 + Math.random() * (BOX.h - 90);
      sweepColumn(BOX.x - 30, gapY, "orange", 440);
      sweepColumn(BOX.x + BOX.w + 12, BOX.y + BOX.h - (gapY - BOX.y) - 52, "blue", -440);
    }
    if (pulse(0.9, 1.1)) addHomingBone(BOX.x + Math.random() * BOX.w, Math.random() > 0.5 ? BOX.y - 34 : BOX.y + BOX.h + 8, 132);
  } else {
    if (pulse(0.12, 0.38)) {
      const side = Math.floor(Math.random() * 4);
      const p = edgePoint(side);
      const horizontal = side < 2;
      addBlade(p.x, p.y, horizontal ? 116 : 16, horizontal ? 16 : 88, side === 0 ? 500 : side === 1 ? -500 : 0, side === 2 ? 500 : side === 3 ? -500 : 0, Math.random() > 0.5 ? "blue" : "white", 0);
    }
    if (pulse(0.7, 1.0)) {
      const p = edgePoint(Math.floor(Math.random() * 4));
      addHomingBone(p.x, p.y, 132);
    }
  }

  spawnExtraPressure(t, dt);
}

function spawnWave(dt) {
  const t = attackTimer;
  if (wave === 0) {
    if (crossed(t, dt, 0.45)) for (let i = 0; i < 7; i += 1) addBone(BOX.x + i * 70, BOX.y + BOX.h + 16, 24, 90, 0, -210);
    if (crossed(t, dt, 0.95)) for (let i = 0; i < 5; i += 1) addBlade(BOX.x + 42 + i * 82, BOX.y - 58, 18, 72, 0, 260, i % 2 ? "blue" : "white", 0.15);
    if (crossed(t, dt, 1.5)) for (let i = 0; i < 6; i += 1) addBone(BOX.x - 30, BOX.y + 20 + i * 34, 88, 18, 250, 0, i % 2 ? "blue" : "white");
    if (crossed(t, dt, 2.7)) for (let i = 0; i < 5; i += 1) addBone(BOX.x + BOX.w + 18, BOX.y + 18 + i * 42, 100, 18, -280, 0, i % 2 ? "orange" : "white");
    if (crossed(t, dt, 3.35)) for (let i = 0; i < 4; i += 1) addBlade(BOX.x + BOX.w + 32, BOX.y + 34 + i * 44, 92, 16, -310, 0, i % 2 ? "orange" : "white", -0.2);
    if (crossed(t, dt, 4.0)) addBlaster(156, 246, 0, 0.35);
  } else if (wave === 1) {
    if (crossed(t, dt, 0.4)) gravity = "down";
    if (crossed(t, dt, 0.55)) for (let i = 0; i < 8; i += 1) addBone(BOX.x + i * 58, BOX.y + BOX.h - 34, 22, 110, -130, 0, i % 3 === 0 ? "blue" : "white");
    if (crossed(t, dt, 1.22)) addBlade(BOX.x + BOX.w + 26, BOX.y + BOX.h - 82, 118, 18, -330, 0, "orange", -0.15);
    if (crossed(t, dt, 2.0)) gravity = "up";
    if (crossed(t, dt, 2.15)) for (let i = 0; i < 7; i += 1) addBone(BOX.x + i * 66, BOX.y + 6, 22, 112, 150, 0, i % 2 ? "orange" : "white");
    if (crossed(t, dt, 3.05)) addBlade(BOX.x - 144, BOX.y + 58, 118, 18, 340, 0, "blue", 0.15);
    if (crossed(t, dt, 4.0)) gravity = "down";
    if (crossed(t, dt, 4.25)) addBlaster(812, 244, Math.PI, 0.25);
  } else if (wave === 2) {
    if (Math.floor(t / 0.55) !== Math.floor((t - dt) / 0.55)) {
      const gap = BOX.y + 28 + Math.random() * (BOX.h - 72);
      addBone(BOX.x + BOX.w + 18, BOX.y, 22, gap - BOX.y - 30, -245, 0);
      addBone(BOX.x + BOX.w + 18, gap + 58, 22, BOX.y + BOX.h - gap - 58, -245, 0);
    }
    if (Math.floor((t - 0.2) / 0.88) !== Math.floor((t - dt - 0.2) / 0.88)) {
      const y = BOX.y + 28 + Math.random() * (BOX.h - 56);
      addBlade(BOX.x - 112, y, 104, 18, 360, 0, Math.random() > 0.5 ? "blue" : "orange", 0);
    }
    if (crossed(t, dt, 2.4)) addBlaster(480, 114, Math.PI / 2, 0.35);
    if (crossed(t, dt, 3.7)) addBlaster(480, 556, -Math.PI / 2, 0.35);
  } else if (wave === 3) {
    if (Math.floor(t / 0.42) !== Math.floor((t - dt) / 0.42)) {
      const top = Math.random() > 0.5;
      addBone(BOX.x + Math.random() * BOX.w, top ? BOX.y - 60 : BOX.y + BOX.h + 16, 18, 70, 0, top ? 260 : -260, Math.random() > 0.5 ? "blue" : "orange");
    }
    if (Math.floor((t - 0.1) / 0.7) !== Math.floor((t - dt - 0.1) / 0.7)) {
      addBlade(BOX.x + Math.random() * BOX.w, BOX.y - 78, 16, 76, 0, 340, "white", Math.random() * 0.5 - 0.25);
    }
    if (crossed(t, dt, 1.2)) addBlaster(162, 220, 0.25, 0.25);
    if (crossed(t, dt, 2.7)) addBlaster(798, 430, Math.PI + 0.25, 0.25);
    if (crossed(t, dt, 4.2)) addBlaster(480, 120, Math.PI / 2, 0.25);
  } else if (wave === 4) {
    if (crossed(t, dt, 0.35)) gravity = "right";
    if (crossed(t, dt, 1.5)) gravity = "left";
    if (crossed(t, dt, 2.7)) gravity = "down";
    if (crossed(t, dt, 4.1)) gravity = "free";
    if (Math.floor(t / 0.5) !== Math.floor((t - dt) / 0.5)) {
      addBone(BOX.x - 20, BOX.y + Math.random() * (BOX.h - 30), 90, 18, 310, 0);
      addBone(BOX.x + BOX.w + 20, BOX.y + Math.random() * (BOX.h - 30), 90, 18, -310, 0);
    }
    if (crossed(t, dt, 4.8)) {
      addBlaster(150, 176, 0.35, 0.18);
      addBlaster(810, 176, Math.PI - 0.35, 0.18);
    }
  } else if (wave === 5) {
    if (Math.floor(t / 0.62) !== Math.floor((t - dt) / 0.62)) {
      const gap = BOX.x + 44 + Math.random() * (BOX.w - 88);
      addBone(BOX.x, BOX.y - 60, gap - BOX.x - 30, 18, 0, 260, "white");
      addBone(gap + 70, BOX.y - 60, BOX.x + BOX.w - (gap + 70), 18, 0, 260, "orange");
    }
    if (Math.floor((t - 0.35) / 0.76) !== Math.floor((t - dt - 0.35) / 0.76)) {
      const fromLeft = Math.random() > 0.5;
      addBlade(fromLeft ? BOX.x - 126 : BOX.x + BOX.w + 22, BOX.y + 22 + Math.random() * (BOX.h - 44), 108, 16, fromLeft ? 350 : -350, 0, "blue", 0);
    }
    if (crossed(t, dt, 1.4)) addBlaster(188, 190, 0.58, 0.22);
    if (crossed(t, dt, 2.5)) addBlaster(772, 190, Math.PI - 0.58, 0.22);
    if (crossed(t, dt, 3.6)) addBlaster(188, 364, 0.18, 0.22);
    if (crossed(t, dt, 4.7)) addBlaster(772, 364, Math.PI - 0.18, 0.22);
  } else if (wave === 6) {
    if (crossed(t, dt, 0.3)) gravity = "down";
    if (Math.floor(t / 0.48) !== Math.floor((t - dt) / 0.48)) {
      const fromLeft = Math.random() > 0.5;
      const y = BOX.y + 10 + Math.random() * (BOX.h - 20);
      addBone(fromLeft ? BOX.x - 120 : BOX.x + BOX.w + 20, y, 120, 18, fromLeft ? 360 : -360, 0, "blue");
    }
    if (crossed(t, dt, 2.15)) gravity = "up";
    if (crossed(t, dt, 2.3)) for (let i = 0; i < 7; i += 1) addBone(BOX.x + 8 + i * 60, BOX.y + BOX.h - 34, 20, 110, -150, 0, i % 2 ? "blue" : "white");
    if (crossed(t, dt, 4.4)) gravity = "down";
    if (crossed(t, dt, 4.7)) addBlaster(480, 120, Math.PI / 2, 0.24);
  } else if (wave === 7) {
    if (Math.floor(t / 0.38) !== Math.floor((t - dt) / 0.38)) {
      const x = BOX.x + 18 + Math.random() * (BOX.w - 36);
      const type = Math.random() > 0.6 ? "orange" : "white";
      addBone(x, BOX.y - 90, 18, 78, 0, 360, type);
    }
    if (crossed(t, dt, 1.0)) addBlaster(220, 560, -0.9, 0.25);
    if (crossed(t, dt, 2.2)) addBlaster(740, 560, -Math.PI + 0.9, 0.25);
    if (crossed(t, dt, 3.4)) addBlaster(480, 116, Math.PI / 2, 0.2);
  } else if (wave === 8) {
    if (Math.floor(t / 0.46) !== Math.floor((t - dt) / 0.46)) {
      const gap = BOX.y + 26 + Math.random() * (BOX.h - 78);
      addBone(BOX.x + BOX.w + 18, BOX.y, 22, gap - BOX.y - 30, -290, 0, "white");
      addBone(BOX.x + BOX.w + 18, gap + 58, 22, BOX.y + BOX.h - gap - 58, -290, 0, "white");
    }
    if (Math.floor((t - 0.12) / 0.62) !== Math.floor((t - dt - 0.12) / 0.62)) {
      addBlade(BOX.x + 24 + Math.random() * (BOX.w - 48), BOX.y - 74, 16, 74, 0, 390, Math.random() > 0.5 ? "blue" : "orange", 0.08);
    }
    if (crossed(t, dt, 1.8)) addBlaster(164, 244, 0, 0.18);
    if (crossed(t, dt, 2.15)) addBlaster(796, 244, Math.PI, 0.18);
    if (crossed(t, dt, 3.25)) addBlaster(480, 114, Math.PI / 2, 0.22);
    if (crossed(t, dt, 4.05)) addBlaster(480, 556, -Math.PI / 2, 0.22);
  } else if (wave === 9) {
    // Turn 13: "crossfire lanes" - alternating side bones + rotating blasters
    if (Math.floor(t / 0.52) !== Math.floor((t - dt) / 0.52)) {
      const y = BOX.y + 14 + Math.random() * (BOX.h - 28);
      const fromLeft = Math.random() > 0.5;
      addBone(fromLeft ? BOX.x - 120 : BOX.x + BOX.w + 20, y, 120, 18, fromLeft ? 380 : -380, 0, Math.random() > 0.5 ? "orange" : "blue");
      addBlade(fromLeft ? BOX.x + BOX.w + 30 : BOX.x - 126, BOX.y + 20 + Math.random() * (BOX.h - 40), 108, 16, fromLeft ? -410 : 410, 0, "white", 0);
    }
    if (crossed(t, dt, 1.1)) addBlaster(160, 120, 0.45, 0.22);
    if (crossed(t, dt, 2.0)) addBlaster(800, 120, Math.PI - 0.45, 0.22);
    if (crossed(t, dt, 3.1)) addBlaster(160, 440, -0.2, 0.22);
    if (crossed(t, dt, 4.0)) addBlaster(800, 440, Math.PI + 0.2, 0.22);
  } else if (wave === 10) {
    // Turn 14: "gravity relay" - quick gravity swaps + floor/ceiling bones
    if (crossed(t, dt, 0.25)) gravity = "down";
    if (crossed(t, dt, 0.5)) {
      for (let i = 0; i < 19; i += 1) {
        const height = i % 4 === 2 ? 148 : 126;
        addBone(BOX.x + 8 + i * 48, BOX.y + BOX.h - height + 8, 16, height, -190, 0, i % 3 ? "white" : "blue");
      }
    }
    if (crossed(t, dt, 1.8)) gravity = "up";
    if (crossed(t, dt, 2.05)) {
      for (let i = 0; i < 19; i += 1) {
        const height = i % 5 === 0 ? 146 : 122;
        addBone(BOX.x + 18 + i * 47, BOX.y + 4, 16, height, 190, 0, i % 3 === 1 ? "orange" : "white");
      }
    }
    if (crossed(t, dt, 3.35)) gravity = "down";
    if (crossed(t, dt, 3.45)) {
      for (let i = 0; i < 14; i += 1) {
        addBone(BOX.x + 28 + i * 64, BOX.y + BOX.h - 106, 16, 106, -170, 0, i % 2 ? "blue" : "white");
        addBone(BOX.x + 58 + i * 64, BOX.y, 16, 98, 170, 0, i % 2 ? "white" : "orange");
      }
    }
    if (crossed(t, dt, 3.55)) addBlaster(480, 120, Math.PI / 2, 0.2);
    if (crossed(t, dt, 4.05)) addBlaster(480, 556, -Math.PI / 2, 0.2);
  } else if (wave === 11) {
    // Turn 15: "box rain" - vertical drops + safe gap + late double fire
    if (Math.floor(t / 0.34) !== Math.floor((t - dt) / 0.34)) {
      const gapX = BOX.x + 46 + Math.random() * (BOX.w - 92);
      const x = BOX.x + 10 + Math.random() * (BOX.w - 20);
      if (Math.abs(x - gapX) < 38) return;
      addBone(x, BOX.y - 90, 18, 78, 0, 420, Math.random() > 0.65 ? "orange" : "white");
      addBlade(BOX.x + 18 + Math.random() * (BOX.w - 36), BOX.y + BOX.h + 22, 16, 70, 0, -380, Math.random() > 0.5 ? "blue" : "white", 0);
    }
    if (crossed(t, dt, 2.4)) {
      addBlaster(150, 176, 0.18, 0.18);
      addBlaster(810, 176, Math.PI - 0.18, 0.18);
    }
    if (crossed(t, dt, 4.35)) {
      addBlaster(150, 430, -0.18, 0.18);
      addBlaster(810, 430, Math.PI + 0.18, 0.18);
    }
  } else if (wave === 12) {
    // Turn 16: "spiral squeeze" - alternating walls + center blaster
    if (Math.floor(t / 0.58) !== Math.floor((t - dt) / 0.58)) {
      const gap = BOX.y + 34 + Math.random() * (BOX.h - 80);
      addBone(BOX.x - 30, BOX.y, 88, gap - BOX.y - 22, 320, 0, "white");
      addBone(BOX.x - 30, gap + 62, 88, BOX.y + BOX.h - (gap + 62), 320, 0, "white");
      addBone(BOX.x + BOX.w + 18, BOX.y, 88, gap - BOX.y - 22, -320, 0, "orange");
      addBone(BOX.x + BOX.w + 18, gap + 62, 88, BOX.y + BOX.h - (gap + 62), -320, 0, "orange");
    }
    if (crossed(t, dt, 3.0)) addBlaster(480, 114, Math.PI / 2, 0.18);
  } else {
    // wave 13 (Turn 17): "finale" - faster gaps + triple blaster
    if (Math.floor(t / 0.42) !== Math.floor((t - dt) / 0.42)) {
      const gap = BOX.y + 24 + Math.random() * (BOX.h - 74);
      addBone(BOX.x + BOX.w + 18, BOX.y, 22, gap - BOX.y - 26, -325, 0, "white");
      addBone(BOX.x + BOX.w + 18, gap + 56, 22, BOX.y + BOX.h - gap - 56, -325, 0, "white");
      addBlade(BOX.x - 126, BOX.y + 24 + Math.random() * (BOX.h - 48), 110, 16, 430, 0, Math.random() > 0.5 ? "blue" : "orange", 0);
    }
    if (crossed(t, dt, 1.6)) addBlaster(156, 246, 0, 0.16);
    if (crossed(t, dt, 1.9)) addBlaster(812, 246, Math.PI, 0.16);
    if (crossed(t, dt, 3.4)) addBlaster(480, 120, Math.PI / 2, 0.18);
  }
  if (!EASY_MODE) {
    spawnExtraPressure(t, dt);
    spawnExtraBlasters(t, dt);
  }
}

function spawnExtraBlasters(t, dt) {
  if (mode !== "attack" || t < 1.45) return;
  const interval = turn >= 9 ? 3.35 : 4.1;
  if (Math.floor((t - 0.35) / interval) === Math.floor((t - dt - 0.35) / interval)) return;

  const patterns = [
    [BOX.x - 96, BOX.y + BOX.h * 0.3, 0.12],
    [BOX.x + BOX.w + 96, BOX.y + BOX.h * 0.7, Math.PI - 0.12],
    [BOX.x + BOX.w * 0.5, BOX.y - 92, Math.PI / 2],
    [BOX.x + BOX.w * 0.5, BOX.y + BOX.h + 92, -Math.PI / 2],
  ];
  const pick = patterns[(turn + Math.floor(t)) % patterns.length];
  addBlaster(pick[0], pick[1], pick[2], turn >= 9 ? 0.32 : 0.38);
}

function spawnExtraPressure(t, dt) {
  if (!isHardenedWave(wave) || t < 1.35 || mode !== "attack") return;
  const interval = (turn >= 9 ? 1.3 : 1.6) * DIFFICULTY.spawn;
  if (Math.floor((t - 0.2) / interval) === Math.floor((t - dt - 0.2) / interval)) return;

  const type = Math.random() > 0.7 ? (Math.random() > 0.5 ? "blue" : "orange") : "white";
  if (gravity === "free" || wave % 2 === 0) {
    const fromTop = Math.random() > 0.5;
    addBlade(BOX.x + 22 + Math.random() * (BOX.w - 44), fromTop ? BOX.y - 82 : BOX.y + BOX.h + 18, 16, 72, 0, fromTop ? 330 : -330, type, 0);
    if (turn >= 8 && Math.random() > 0.72) {
      const p = fromTop ? { x: BOX.x + Math.random() * BOX.w, y: BOX.y + BOX.h + 8 } : { x: BOX.x + Math.random() * BOX.w, y: BOX.y - 32 };
      addHomingBone(p.x, p.y, 92 + turn * 2);
    }
  } else {
    const fromLeft = Math.random() > 0.5;
    const y = BOX.y + 24 + Math.random() * (BOX.h - 48);
    addBlade(fromLeft ? BOX.x - 104 : BOX.x + BOX.w + 16, y, 100, 16, fromLeft ? 320 : -320, 0, type, 0);
    if (turn >= 8 && Math.random() > 0.72) addHomingBone(fromLeft ? BOX.x + BOX.w + 8 : BOX.x - 34, y, 92 + turn * 2);
  }
}

function crossed(t, dt, mark) {
  return t >= mark && t - dt < mark;
}

function updateHazards(dt) {
  for (let i = hazards.length - 1; i >= 0; i -= 1) {
    const h = hazards[i];
    if (h.kind === "homingBone") {
      h.age += dt;
      h.life -= dt;
      const cx = h.x + h.w / 2;
      const cy = h.y + h.h / 2;
      const dx = soul.x - cx;
      const dy = soul.y - cy;
      const len = Math.hypot(dx, dy) || 1;
      h.vx += (dx / len) * h.speed * 5.5 * dt;
      h.vy += (dy / len) * h.speed * 5.5 * dt;
      const maxSpeed = h.speed + Math.min(80, h.age * 22);
      const mag = Math.hypot(h.vx, h.vy) || 1;
      if (mag > maxSpeed) {
        h.vx = (h.vx / mag) * maxSpeed;
        h.vy = (h.vy / mag) * maxSpeed;
      }
      h.vx *= Math.exp(-1.4 * dt);
      h.vy *= Math.exp(-1.4 * dt);
    } else if (h.kind === "blade") {
      h.angle += h.spin * dt;
    }
    h.x += h.vx * dt;
    h.y += h.vy * dt;
    if (h.life <= 0 || h.x < BOX.x - 180 || h.x > BOX.x + BOX.w + 180 || h.y < BOX.y - 180 || h.y > BOX.y + BOX.h + 180) {
      hazards.splice(i, 1);
      continue;
    }
    if (touchesSoul(h) && typeAllowsHit(h.type)) damage(h.kind === "homingBone" ? 2 : h.type === "white" ? 3 : 2, h.kind === "homingBone" ? 2 : 3);
  }

  for (let i = beams.length - 1; i >= 0; i -= 1) {
    const b = beams[i];
    b.delay -= dt;
    if (b.delay <= 0) {
      b.life -= dt;
      if (beamHitsSoul(b)) damage(3, 3);
    }
    if (b.life <= 0) beams.splice(i, 1);
  }
}

function typeAllowsHit(type) {
  const moving = Math.hypot(soul.vx, soul.vy) > 24;
  if (type === "blue") return moving;
  if (type === "orange") return !moving;
  return true;
}

function touchesSoul(h) {
  const half = soul.size / 2 - 2;
  return soul.x + half > h.x && soul.x - half < h.x + h.w && soul.y + half > h.y && soul.y - half < h.y + h.h;
}

function beamHitsSoul(b) {
  const dx = soul.x - b.x;
  const dy = soul.y - b.y;
  const along = Math.cos(b.angle) * dx + Math.sin(b.angle) * dy;
  const side = Math.abs(-Math.sin(b.angle) * dx + Math.cos(b.angle) * dy);
  return along > 0 && along < 900 && side < 14 && b.life < 0.28;
}

function updateAttack(dt) {
  attackTimer += dt;
  if (soul.iframes > 0) soul.iframes = Math.max(0, soul.iframes - dt);
  if (soul.kr > 0 && soul.hp > 1) {
    const drain = Math.min(soul.kr, dt * 5.5);
    soul.kr -= drain;
    soul.hp = Math.max(1, soul.hp - drain * 0.45);
  }
  if (gravityTimer > 0) gravityTimer -= dt;
  updateSoul(dt);
  recordSoulHistory();
  spawnWave(dt);
  updateHazards(dt);
  if (attackTimer >= attackLength) finishAttack();
}

function update(dt) {
  blink += dt;

  // music controls + scheduling
  if (pressed.size) resumeAudioIfNeeded();
  if (pressed.has("KeyM")) toggleMute();
  if (pressed.has("BracketLeft")) setMusicVolume(audio.masterGain - 0.05);
  if (pressed.has("BracketRight")) setMusicVolume(audio.masterGain + 0.05);
  if (audio.lastState !== state || audio.lastMode !== mode) {
    audio.lastState = state;
    audio.lastMode = mode;
    // keep loop continuous; just ensure volume reflects current mute state
    if (audio.ctx) setMusicVolume(audio.masterGain);
    // avoid runaway scheduling after long pauses
    if (audio.ctx) {
      audio.nextNoteAt = audio.ctx.currentTime + 0.02;
      audio.beat = 0;
    }
  }
  musicIsActiveForState(state) && scheduleMusic(dt);

  updateSansMove(dt);
  updateDamagePopups(dt);

  if (overlayTimer > 0) {
    overlayTimer -= dt;
    if (overlayTimer <= 0) setOverlay("");
  }
  if (shake > 0) shake = Math.max(0, shake - dt * 26);

  if (pressed.has("KeyR")) restart();
  if (state === "device") {
    setOverlay("");
    handleDeviceSelectInput();
  }
  if (state === "control") {
    setOverlay("");
    handleControlSelectInput();
  }
  if (state === "title") {
    setOverlay("");
    if (pressed.has("Enter") || pressed.has("KeyZ")) startGame();
  }
  if (state === "postfight") {
    if (pressed.has("Enter") || pressed.has("KeyZ") || pressed.has("KeyX")) advancePostFightDialogue();
  }
  if (state === "ending") {
    if (pressed.has("Enter") || pressed.has("KeyZ") || pressed.has("KeyX")) advanceEnding();
  }
  if (state === "death") {
    updateDeath(dt);
  }
  if (state === "choice") {
    if (pressed.has("ArrowUp") || pressed.has("KeyW") || pressed.has("ArrowLeft") || pressed.has("KeyA")) {
      finalChoiceIndex = (finalChoiceIndex + finalChoiceOptions().length - 1) % finalChoiceOptions().length;
      setOverlay(finalChoiceOverlayText(), 0);
      triggerSansMove("nod", 0.14, 0.45);
    }
    if (pressed.has("ArrowDown") || pressed.has("KeyS") || pressed.has("ArrowRight") || pressed.has("KeyD")) {
      finalChoiceIndex = (finalChoiceIndex + 1) % finalChoiceOptions().length;
      setOverlay(finalChoiceOverlayText(), 0);
      triggerSansMove("nod", 0.14, 0.45);
    }
    if (pressed.has("Enter") || pressed.has("KeyZ")) {
      confirmFinalChoice();
    }
    if (pressed.has("KeyX")) {
      // small "are you sure" vibe: just re-render
      setOverlay(finalChoiceOverlayText(), 0);
    }
  }
  if (state === "credits") {
    creditsTime += dt;
    if (!creditsDone && creditsTime > 10.5) creditsDone = true;
    if (creditsDone && (pressed.has("Enter") || pressed.has("KeyZ") || pressed.has("KeyX"))) {
      state = "title";
      mode = "menu";
      setOverlay("Press Enter");
    }
  }
  if (state === "fight") {
    if (mode === "intro" && (pressed.has("Enter") || pressed.has("KeyZ") || pressed.has("KeyX"))) {
      setOverlay("");
      message = "* sans gives you the first bad time.";
      beginAttack();
    } else if (mode === "menu") {
      updateMenuInput();
    } else if (mode === "attack") {
      updateAttack(dt);
    } else if (mode === "timing") {
      updateFightTiming(dt);
    }
  }
  if (audio.track && audio.started) {
    if (battleMusicIsActiveForState(state)) {
      if (audio.track.paused) audio.track.play().catch(() => {});
    } else if (!audio.track.paused) {
      audio.track.pause();
    }
  }
  updateHud();
}

function draw() {
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  if (shake > 0) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, W, H);

  drawHall();
  if (state === "device") {
    drawDeviceSelect();
  } else if (state === "control") {
    drawControlSelect();
  } else if (state === "title") {
    drawTitle();
  } else if (state === "credits") {
    drawCredits();
  } else {
    drawBoss();
    drawBattleBox();
    drawHazards();
    if (mode === "timing") drawFightTimingBar();
    drawSoul();
    drawBottomPanel();
  }
  ctx.restore();
}

function handleDeviceSelectInput() {
  if (pressed.has("Digit1") || pressed.has("Numpad1")) selectDevice("phone");
  if (pressed.has("Digit2") || pressed.has("Numpad2")) selectDevice("tablet");
  if (pressed.has("Digit3") || pressed.has("Numpad3") || pressed.has("Enter") || pressed.has("KeyZ")) {
    selectDevice("pc");
  }
}

function selectDevice(modeName) {
  touch.mode = modeName;
  touch.controlScheme = "";
  document.body.classList.remove("touch-phone", "touch-tablet", "touch-arrows", "touch-joystick-mode");
  if (modeName === "pc") {
    state = "title";
    return;
  }
  state = "control";
}

function drawDeviceSelect() {
  drawPixelText("SELECT DEVICE", W / 2, 174, 34, "#fff", "center");
  for (const box of deviceOptionBoxes) {
    ctx.strokeStyle = "#fff15b";
    ctx.lineWidth = 3;
    ctx.strokeRect(box.x, box.y, box.w, box.h);
  }
  drawPixelText("1 PHONE", W / 2, 270, 24, "#fff15b", "center");
  drawPixelText("2 TABLET", W / 2, 324, 24, "#fff15b", "center");
  drawPixelText("3 PC", W / 2, 378, 24, "#fff15b", "center");
  drawPixelText("PC KEEPS KEYBOARD CONTROLS", W / 2, 460, 18, "#b9b9c4", "center");
}

function handleControlSelectInput() {
  if (pressed.has("Digit1") || pressed.has("Numpad1")) selectControlScheme("arrows");
  if (pressed.has("Digit2") || pressed.has("Numpad2") || pressed.has("Enter") || pressed.has("KeyZ")) {
    selectControlScheme("joystick");
  }
}

function selectControlScheme(scheme) {
  touch.controlScheme = scheme;
  document.body.classList.toggle("touch-phone", touch.mode === "phone");
  document.body.classList.toggle("touch-tablet", touch.mode === "tablet");
  document.body.classList.toggle("touch-arrows", scheme === "arrows");
  document.body.classList.toggle("touch-joystick-mode", scheme === "joystick");
  state = "title";
}

function drawControlSelect() {
  drawPixelText("SELECT CONTROLS", W / 2, 198, 32, "#fff", "center");
  for (const box of controlOptionBoxes) {
    ctx.strokeStyle = "#fff15b";
    ctx.lineWidth = 3;
    ctx.strokeRect(box.x, box.y, box.w, box.h);
  }
  drawPixelText("1 ARROW KEYS", W / 2, 300, 24, "#fff15b", "center");
  drawPixelText("2 JOYSTICK", W / 2, 366, 24, "#fff15b", "center");
  drawPixelText("TOUCH BUTTONS STAY ON BOTH", W / 2, 460, 18, "#b9b9c4", "center");
}

function drawHall() {
  ctx.fillStyle = "#060608";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#101015";
  for (let x = 0; x < W; x += 80) ctx.fillRect(x, 194, 42, 10);
  ctx.strokeStyle = "rgba(255,255,255,0.12)";
  ctx.lineWidth = 2;
  for (let x = 54; x < W; x += 92) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 26, 196);
    ctx.stroke();
  }
}

function drawTitle() {
  drawPixelText("SANS", W / 2, 210, 38, "#fff", "center");
  drawPixelText("BOSSFIGHT", W / 2, 256, 38, "#fff", "center");
  drawPixelText("BAD TIME SIMULATION", W / 2, 332, 22, "#b9b9c4", "center");
  drawPixelText("PRESS ENTER", W / 2, 384, 24, "#fff15b", "center");
}

function drawBoss() {
  const bob = Math.sin(blink * 2.8) * 2;
  const x = W / 2;
  const y = 136 + bob;

  let dx = 0;
  let dy = 0;
  let rot = 0;
  if (boss.move.d > 0) {
    const t = clamp(boss.move.t / boss.move.d, 0, 1);
    const e = easeOutCubic(t);
    const s = boss.move.strength;
    if (boss.move.kind === "nod") {
      dy = Math.sin(e * Math.PI) * -10 * s;
    } else if (boss.move.kind === "lean") {
      dx = Math.sin(e * Math.PI) * 14 * s;
      rot = Math.sin(e * Math.PI) * 0.06 * s;
    } else if (boss.move.kind === "snap") {
      rot = Math.sin(e * Math.PI) * -0.08 * s;
      dy = Math.sin(e * Math.PI) * -6 * s;
    } else if (boss.move.kind === "teleport") {
      const j = (1 - e) * 1.0;
      dx = (Math.random() - 0.5) * 18 * s * j;
      dy = (Math.random() - 0.5) * 10 * s * j;
    }
  }

  if (state === "death") {
    const t = boss.death;
    const wobble = Math.sin(t * Math.PI * 12) * Math.max(0, 1 - t);
    if (t < 0.18) {
      dx += wobble * 14;
      dy -= Math.sin(t * Math.PI / 0.18) * 12;
      rot += wobble * 0.05;
    } else if (t < 0.58) {
      const p = (t - 0.18) / 0.4;
      dx += wobble * 8;
      dy += easeOutCubic(p) * 42;
      rot += 0.16 * p + wobble * 0.035;
    } else {
      const p = (t - 0.58) / 0.42;
      dy += 42 + easeOutCubic(p) * 88;
      dx += Math.sin(p * Math.PI * 2) * 8 * (1 - p);
      rot += 0.16 + p * 0.28;
    }
  }

  ctx.save();
  ctx.translate(x + dx, y + dy);
  if (rot) ctx.rotate(rot);
  if (state === "death") {
    const flicker = boss.death < 0.22 && Math.floor(blink * 26) % 2 === 0 ? 0.45 : 0;
    ctx.globalAlpha = Math.max(0.12, 1 - boss.death * 0.9 - flicker);
  }
  if (sansSprite) {
    const drawH = 238;
    const drawW = Math.round(drawH * (sansSprite.naturalWidth / sansSprite.naturalHeight));
    ctx.drawImage(sansSprite, -drawW / 2, -124, drawW, drawH);
  } else if (sansSource.complete && sansSource.naturalWidth > 0) {
    const drawH = 238;
    const drawW = Math.round(drawH * (sansSource.naturalWidth / sansSource.naturalHeight));
    ctx.drawImage(sansSource, -drawW / 2, -124, drawW, drawH);
  } else {
    drawFallbackSans();
  }

  if (boss.dodge > 0) {
    drawPixelText("MISS", 82, -92, 20, "#b9b9c4", "left");
    boss.dodge = Math.max(0, boss.dodge - 0.015);
  }
  ctx.restore();

  drawDamagePopups();
  if (state === "death") drawDeathParticles(x, y, boss.death);
}

function drawDamagePopups() {
  for (const popup of damagePopups) {
    const p = popup.t / popup.life;
    const y = popup.y - p * 44;
    ctx.save();
    ctx.globalAlpha = Math.max(0, 1 - p);
    const hit = popup.text !== "MISS";
    drawPixelText(popup.text, popup.x, y, 22, hit ? "#ff3048" : "#b9b9c4", "center");
    drawPixelText(hit ? "DAMAGE" : "NO DAMAGE", popup.x, y + 26, 14, hit ? "#fff15b" : "#b9b9c4", "center");
    ctx.restore();
  }
}

function drawDeathParticles(x, y, t) {
  ctx.save();
  const amount = 44;
  for (let i = 0; i < amount; i += 1) {
    const p = clamp01((t - 0.18) * 1.4 + i * 0.013);
    const drift = Math.sin(i * 12.989) * (38 + i * 1.6);
    const px = x + drift * p;
    const py = y + 18 + p * (116 + (i % 5) * 10) + Math.cos(i * 4.2) * 8;
    const size = i % 4 === 0 ? 5 : 3;
    ctx.fillStyle = i % 5 === 0 ? "#b9b9c4" : "#fff";
    ctx.globalAlpha = Math.max(0, (1 - p) * t);
    ctx.fillRect(Math.round(px), Math.round(py), size, size);
  }
  if (t > 0.08) {
    const slash = clamp01((t - 0.08) / 0.28);
    ctx.globalAlpha = Math.min(0.9, slash);
    ctx.strokeStyle = "#ff3048";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(x - 88, y - 70 + slash * 24);
    ctx.lineTo(x + 88, y + 34 + slash * 24);
    ctx.stroke();
  }
  if (t > 0.55) {
    const p = clamp01((t - 0.55) / 0.45);
    ctx.globalAlpha = 0.35 * p;
    ctx.fillStyle = "#fff";
    ctx.fillRect(Math.round(x - 70 + p * 16), Math.round(y + 160), Math.round(140 - p * 32), 6);
  }
  ctx.restore();
}

function drawFallbackSans() {
  ctx.strokeStyle = "#fff";
  ctx.fillStyle = "#fff";
  ctx.lineWidth = 5;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.roundRect(-40, -86, 80, 64, 22);
  ctx.stroke();
  ctx.fillStyle = "#000";
  ctx.beginPath();
  ctx.arc(-18, -62, 9, 0, Math.PI * 2);
  ctx.arc(17, -62, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.fillRect(-22, -39, 44, 5);
  for (let i = -18; i <= 18; i += 9) ctx.fillRect(i, -39, 3, 10);
  ctx.strokeStyle = "#fff";
  ctx.strokeRect(-54, 10, 108, 82);
  ctx.strokeRect(-20, 28, 40, 46);
  ctx.beginPath();
  ctx.moveTo(-52, 92);
  ctx.lineTo(-70, 144);
  ctx.moveTo(52, 92);
  ctx.lineTo(70, 144);
  ctx.stroke();
}

function drawBattleBox() {
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 4;
  ctx.strokeRect(BOX.x, BOX.y, BOX.w, BOX.h);
  if (mode === "attack" && gravity !== "free") {
    drawPixelText(`GRAVITY: ${gravity.toUpperCase()}`, BOX.x, BOX.y - 28, 16, BLUE);
  }
}

function drawHazards() {
  for (const b of beams) drawBlaster(b);
  for (const h of hazards) {
    if (h.kind === "homingBone") drawHomingBoneHazard(h);
    else if (h.kind === "blade") drawBladeHazard(h);
    else drawBoneHazard(h);
  }
}

function drawHomingBoneHazard(h) {
  const cx = h.x + h.w / 2;
  const cy = h.y + h.h / 2;
  const fade = clamp(h.life / 5, 0, 1);
  const step = Math.sin((h.age || 0) * 12 + h.wobble) * 3;

  ctx.save();
  ctx.globalAlpha = Math.max(0.2, fade);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(Math.round(cx - 8), Math.round(cy - 7), 16, 14);
  ctx.fillRect(Math.round(cx - 4), Math.round(cy - 12), 8, 6);
  ctx.fillStyle = "#26a8ff";
  ctx.fillRect(Math.round(cx - 3), Math.round(cy - 10), 3, 3);
  ctx.fillRect(Math.round(cx + 2), Math.round(cy - 10), 3, 3);
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 3;
  for (let i = -1; i <= 1; i += 1) {
    const ly = cy - 3 + i * 6;
    ctx.beginPath();
    ctx.moveTo(cx - 7, ly);
    ctx.lineTo(cx - 17, ly + step + i * 2);
    ctx.moveTo(cx + 7, ly);
    ctx.lineTo(cx + 17, ly - step + i * 2);
    ctx.stroke();
  }
  if (h.life < 1) {
    ctx.globalAlpha = 1 - h.life;
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 2;
    ctx.strokeRect(Math.round(cx - 14), Math.round(cy - 14), 28, 28);
  }
  ctx.restore();
}

function drawBladeHazard(h) {
  const color = h.type === "blue" ? BLUE : h.type === "orange" ? ORANGE : "#fff";
  ctx.save();
  ctx.translate(h.x + h.w / 2, h.y + h.h / 2);
  ctx.rotate(h.angle || 0);
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(-h.w / 2), Math.round(-h.h / 2), Math.round(h.w), Math.round(h.h));
  ctx.fillStyle = "#000";
  if (h.w > h.h) {
    ctx.fillRect(Math.round(-h.w / 2 + 8), Math.round(-h.h / 2 + 4), Math.max(4, Math.round(h.w - 22)), Math.max(3, Math.round(h.h - 8)));
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(h.w / 2 - 18), Math.round(-h.h / 2), 18, Math.round(h.h));
  } else {
    ctx.fillRect(Math.round(-h.w / 2 + 4), Math.round(-h.h / 2 + 8), Math.max(3, Math.round(h.w - 8)), Math.max(4, Math.round(h.h - 22)));
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(-h.w / 2), Math.round(-h.h / 2), Math.round(h.w), 18);
  }
  ctx.strokeStyle = "rgba(255,255,255,0.55)";
  ctx.lineWidth = 2;
  ctx.strokeRect(Math.round(-h.w / 2), Math.round(-h.h / 2), Math.round(h.w), Math.round(h.h));
  ctx.restore();
}

function drawBoneHazard(h) {
  const color = h.type === "blue" ? BLUE : h.type === "orange" ? ORANGE : "#fff";
  drawExactBoneSprite(h, color);
}

function drawExactBoneSprite(h, color) {
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  drawCleanBone(h.x, h.y, h.w, h.h, color);
  ctx.restore();
}

function drawCleanBone(x, y, w, h, color) {
  if (h > w) {
    drawVerticalBone(x, y, w, h, color);
  } else {
    drawHorizontalBone(x, y, w, h, color);
  }
}

function drawVerticalBone(x, y, w, h, color) {
  const cx = x + w / 2;
  const shaftW = Math.max(7, Math.min(14, w * 0.42));
  const cap = Math.max(12, Math.min(24, w * 0.72));
  const top = y + cap * 0.55;
  const bottom = y + h - cap * 0.55;

  ctx.fillStyle = color;
  ctx.fillRect(Math.round(cx - shaftW / 2), Math.round(top), Math.round(shaftW), Math.round(bottom - top));
  drawBoneLump(cx, y + cap * 0.42, cap, color);
  drawBoneLump(cx, y + h - cap * 0.42, cap, color);
}

function drawHorizontalBone(x, y, w, h, color) {
  const cy = y + h / 2;
  const shaftH = Math.max(7, Math.min(14, h * 0.42));
  const cap = Math.max(12, Math.min(24, h * 0.72));
  const left = x + cap * 0.55;
  const right = x + w - cap * 0.55;

  ctx.fillStyle = color;
  ctx.fillRect(Math.round(left), Math.round(cy - shaftH / 2), Math.round(right - left), Math.round(shaftH));
  drawBoneLump(x + cap * 0.42, cy, cap, color);
  drawBoneLump(x + w - cap * 0.42, cy, cap, color);
}

function drawBoneLump(cx, cy, size, color) {
  const r = size * 0.26;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(cx - r * 0.65, cy - r * 0.65, r, 0, Math.PI * 2);
  ctx.arc(cx + r * 0.65, cy - r * 0.65, r, 0, Math.PI * 2);
  ctx.arc(cx - r * 0.65, cy + r * 0.65, r, 0, Math.PI * 2);
  ctx.arc(cx + r * 0.65, cy + r * 0.65, r, 0, Math.PI * 2);
  ctx.fill();
}

function drawImageLikeBone(width, height, color) {
  const grid = [
    "000111100000000000001111000",
    "001111110000000000011111100",
    "011100111000000000111001110",
    "111000011111111111110000111",
    "111000011111111111110000111",
    "111000011111111111110000111",
    "011100111000000000111001110",
    "001111110000000000011111100",
    "000111100000000000001111000",
  ];
  ctx.fillStyle = color;
  const cellX = width / grid[0].length;
  const cellY = Math.max(2, height / grid.length);
  const sx = -width / 2;
  const sy = -(cellY * grid.length) / 2;
  for (let row = 0; row < grid.length; row += 1) {
    for (let col = 0; col < grid[row].length; col += 1) {
      if (grid[row][col] === "1") {
        ctx.fillRect(
          Math.round(sx + col * cellX),
          Math.round(sy + row * cellY),
          Math.ceil(cellX),
          Math.ceil(cellY)
        );
      }
    }
  }
}

function drawBlaster(b) {
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.rotate(b.angle);
  drawExactBlasterHead();
  if (b.delay <= 0) {
    const alpha = clamp(b.life / 0.7, 0, 1);
    ctx.fillStyle = `rgba(38, 168, 255, ${0.26 + alpha * 0.38})`;
    ctx.fillRect(34, -20, 900, 40);
    ctx.fillStyle = "#fff";
    ctx.fillRect(34, -7, 900, 14);
  } else {
    ctx.strokeStyle = "rgba(38,168,255,0.55)";
    ctx.beginPath();
    ctx.moveTo(34, 0);
    ctx.lineTo(900, 0);
    ctx.stroke();
  }
  ctx.restore();
}

function drawExactBlasterHead() {
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  if (blasterSprite) {
    const drawH = 92;
    const drawW = Math.round(drawH * (blasterSprite.width / blasterSprite.height));
    ctx.rotate(-Math.PI / 2);
    ctx.drawImage(blasterSprite.canvas, -drawW / 2, -drawH / 2, drawW, drawH);
  } else if (blasterSource.complete && blasterSource.naturalWidth > 0) {
    const drawH = 92;
    const drawW = Math.round(drawH * (blasterSource.naturalWidth / blasterSource.naturalHeight));
    ctx.rotate(-Math.PI / 2);
    ctx.drawImage(blasterSource, -drawW / 2, -drawH / 2, drawW, drawH);
  } else {
    drawImageLikeBlaster();
  }
  ctx.restore();
}

function drawImageLikeBlaster() {
  ctx.rotate(Math.PI / 2);
  const grid = [
    "000000001100000000",
    "000000011110000000",
    "000001111111100000",
    "000111111111111000",
    "001111111111111100",
    "011110111111011110",
    "111100011110001111",
    "111000001100000111",
    "111001100001100111",
    "111011110011110111",
    "011011110011110110",
    "011001100001100110",
    "001100000000001100",
    "001110000000011100",
    "000111111111111000",
    "000011111111110000",
    "000001110011100000",
  ];
  const cell = 3;
  const sx = -Math.round((grid[0].length * cell) / 2);
  const sy = -Math.round((grid.length * cell) / 2);
  ctx.fillStyle = "#fff";
  for (let row = 0; row < grid.length; row += 1) {
    for (let col = 0; col < grid[row].length; col += 1) {
      if (grid[row][col] === "1") ctx.fillRect(sx + col * cell, sy + row * cell, cell, cell);
    }
  }
  ctx.fillStyle = "#000";
  ctx.fillRect(-5, -2, 10, 9);
  ctx.fillRect(-17, -12, 8, 10);
  ctx.fillRect(9, -12, 8, 10);
}

function drawSoul() {
  if (mode !== "attack") return;
  if (soul.iframes > 0 && Math.floor(blink * 18) % 2 === 0) return;
  drawHeartSprite(soul.x, soul.y, 21);
}

function drawFightTimingBar() {
  const x = BOX.x + 34;
  const y = BOX.y + 76;
  const w = BOX.w - 68;
  const h = 78;
  const centerX = x + w / 2;
  const cursorX = x + timingCursor * w;

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = "#030305";
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = "#d6ff38";
  ctx.lineWidth = 4;
  ctx.strokeRect(x, y, w, h);

  ctx.fillStyle = "#ef4b37";
  ctx.fillRect(x + 8, y + 12, 30, h - 24);
  ctx.fillRect(x + w - 38, y + 12, 30, h - 24);

  ctx.fillStyle = "#f3ff46";
  ctx.fillRect(centerX - 64, y + 4, 10, h - 8);
  ctx.fillRect(centerX + 54, y + 4, 10, h - 8);
  ctx.fillStyle = "#87ff60";
  ctx.fillRect(centerX - 18, y - 8, 36, h + 16);
  ctx.fillStyle = "#07100a";
  ctx.fillRect(centerX - 8, y + 4, 16, h - 8);

  ctx.strokeStyle = "rgba(214,255,56,0.9)";
  ctx.lineWidth = 3;
  for (let i = 0; i < 18; i += 1) {
    const px = x + 62 + i * 14;
    if (px > centerX - 72 && px < centerX + 72) continue;
    ctx.beginPath();
    ctx.moveTo(px, y + 18 + (i % 3) * 10);
    ctx.lineTo(px + 8, y + 18 + (i % 3) * 10);
    ctx.stroke();
  }

  ctx.fillStyle = timingStopped ? "#fff" : "#ff3131";
  ctx.fillRect(Math.round(cursorX - 4), y - 16, 8, h + 32);
  if (timingStopped) {
    const label = timingScore >= 0.9 ? "PERFECT" : timingScore >= 0.65 ? "NICE" : timingScore >= 0.35 ? "OK" : "MISS";
    drawPixelText(label, centerX, y + h + 34, 22, timingScore >= 0.65 ? "#fff15b" : "#b9b9c4", "center");
  } else {
    drawPixelText("PRESS Z", centerX, y + h + 34, 20, "#fff15b", "center");
  }
  ctx.restore();
}

function drawBottomPanel() {
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 4;
  ctx.strokeRect(70, 500, 820, 82);
  const bottomText = state === "ending" ? "* ..." : formatBattleMessage(message);
  drawPixelText(bottomText, 96, 518, 20, "#fff");
  drawStatsRow(558);

  if (mode === "menu") drawMenu();
  else if (mode === "attack") drawPixelText("* Survive.", 96, 594, 20, "#b9b9c4");
  else if (mode === "timing") drawPixelText("* Time the hit.", 96, 594, 20, "#b9b9c4");
  else drawPixelText("* Press Z.", 96, 594, 20, "#b9b9c4");
}

function drawCredits() {
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, W, H);
  const centerX = W / 2;
  const baseY = H - creditsTime * 54;
  for (let i = 0; i < creditsLines.length; i += 1) {
    const line = creditsLines[i];
    const y = baseY + i * 44;
    if (y < -80 || y > H + 80) continue;
    const color = i === 0 ? "#fff15b" : i === creditsLines.length - 1 ? "#26a8ff" : "#fff";
    drawPixelText(line, centerX, y, i === 0 ? 34 : 22, color, "center");
  }
  if (creditsDone) {
    drawPixelText("PRESS ENTER", centerX, 560, 22, "#fff15b", "center");
  }
}

function formatBattleMessage(text) {
  return `* ${String(text).replace(/^(\*\s*)+/, "")}`;
}

function drawStatsRow(y) {
  drawPixelText("CHARA", 96, y, 16, "#fff");
  drawPixelText("LV 19", 214, y, 16, "#fff");
  drawPixelText("HP", 334, y, 16, "#fff");
  drawHpBar(388, y + 2);
  drawPixelText(`${Math.ceil(soul.hp)} / ${soul.maxHp}`, 620, y, 16, "#fff");
  if (soul.kr > 0) drawPixelText("KR", 744, y, 16, "#c451ff");
}

function drawHpBar(x, y) {
  ctx.fillStyle = "#5e1a24";
  ctx.fillRect(x, y, 180, 18);
  ctx.fillStyle = "#fff15b";
  ctx.fillRect(x, y, 180 * (soul.hp / soul.maxHp), 18);
  if (soul.kr > 0) {
    ctx.fillStyle = "#c451ff";
    ctx.fillRect(x + 180 * (soul.hp / soul.maxHp), y, 180 * (soul.kr / soul.maxHp), 18);
  }
}

function drawMenu() {
  const list = submenu === "ACT" ? ACTS : submenu === "ITEM" ? ITEMS : MENU;
  const selected = submenu ? subIndex : menuIndex;
  if (!submenu) {
    const buttons = [
      { label: "FIGHT", x: 4 },
      { label: "ACT", x: 232 },
      { label: "ITEM", x: 460 },
      { label: "MERCY", x: 688 },
    ];
    for (let i = 0; i < buttons.length; i += 1) {
      drawCommandButton(buttons[i], i === selected);
    }
    if (mercy >= 4) drawPixelText("* MERCY IS YELLOW.", 610, 482, 18, "#fff15b");
    return;
  }

  const top = 594;
  for (let i = 0; i < list.length; i += 1) {
    const boxW = 198;
    const gap = 214;
    const x = 84 + i * gap;
    const y = top;
    const active = i === selected;
    ctx.strokeStyle = active ? "#fff15b" : "#ff9d28";
    ctx.lineWidth = 3;
    ctx.strokeRect(x, y - 2, boxW, 36);
    if (active) drawHeartSprite(x + 20, y + 17, 12);
    drawPixelText(list[i], x + 42, y + 6, 20, active ? "#fff15b" : "#ff9d28");
  }
  if (submenu) drawPixelText("X BACK", 786, 614, 16, "#b9b9c4");
}

function drawCommandButton(button, active) {
  const x = button.x;
  const y = 586;
  const w = 198;
  const h = 48;
  const color = active ? "#fff15b" : "#ff9d28";
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 4;
  ctx.strokeRect(x, y, w, h);
  drawPixelText(button.label, x + w / 2, y + 12, button.label === "MERCY" ? 24 : 26, color, "center");
  if (active) {
    ctx.fillStyle = color;
    ctx.fillRect(x + 8, y + 8, 6, h - 16);
  }
  ctx.restore();
}

function drawPixelText(text, x, y, size = 18, color = "#fff", align = "left") {
  const lines = String(text).split("\n");
  const scale = Math.max(2, Math.round(size / 9));
  const lineHeight = scale * 10;
  const upperLines = lines.map((line) => line.toUpperCase());

  for (let i = 0; i < lines.length; i += 1) {
    const line = upperLines[i];
    const width = measurePixelText(line, scale);
    const startX = align === "center" ? x - width / 2 : align === "right" ? x - width : x;
    const lineX = Math.round(startX);
    const lineY = Math.round(y + i * lineHeight);
    drawPixelLine(line, lineX, lineY, scale, color);
  }
}

function measurePixelText(text, scale) {
  let width = 0;
  for (const char of text) {
    const glyph = PIXEL_FONT[char] || PIXEL_FONT["?"];
    width += (glyph[0].length + 2) * scale;
  }
  return Math.max(0, width - scale * 2);
}

function drawPixelLine(text, x, y, scale, color) {
  ctx.fillStyle = color;
  let cursor = x;
  for (const char of text) {
    const glyph = PIXEL_FONT[char] || PIXEL_FONT["?"];
    for (let row = 0; row < glyph.length; row += 1) {
      for (let col = 0; col < glyph[row].length; col += 1) {
        if (glyph[row][col] === "1") {
          ctx.fillRect(cursor + col * scale, y + row * scale, scale, scale);
        }
      }
    }
    cursor += (glyph[0].length + 2) * scale;
  }
}

function drawHeartSprite(x, y, size) {
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  if (heartSprite) {
    const aspect = heartSprite.width / heartSprite.height;
    const drawW = Math.round(size * aspect);
    const drawH = Math.round(size);
    const drawX = Math.round(x - drawW / 2);
    const drawY = Math.round(y - drawH / 2);
    ctx.drawImage(heartSprite.canvas, drawX, drawY, drawW, drawH);
  } else if (heartSource.complete && heartSource.naturalWidth > 0) {
    drawFallbackHeart(x, y, size / 18);
  } else {
    drawFallbackHeart(x, y, size / 18);
  }
  ctx.restore();
}

function drawFallbackHeart(x, y, scale = 1) {
  const s = Math.max(1, scale);
  const grid = [
    "000111000111000",
    "001111101111100",
    "011111111111110",
    "111111111111111",
    "111111111111111",
    "111111111111111",
    "011111111111110",
    "001111111111100",
    "000111111111000",
    "000011111110000",
    "000001111100000",
    "000000111000000",
  ];
  const cell = Math.max(2, Math.round(s * 2));
  const startX = Math.round(x - (grid[0].length * cell) / 2);
  const startY = Math.round(y - (grid.length * cell) / 2);
  ctx.fillStyle = "#ff0000";
  for (let row = 0; row < grid.length; row += 1) {
    for (let col = 0; col < grid[row].length; col += 1) {
      if (grid[row][col] === "1") {
        ctx.fillRect(startX + col * cell, startY + row * cell, cell, cell);
      }
    }
  }
}

function frame(time) {
  if (!lastTime) lastTime = time;
  const dt = Math.min((time - lastTime) / 1000, 0.033);
  lastTime = time;
  update(dt);
  draw();
  pressed.clear();
  requestAnimationFrame(frame);
}

document.addEventListener("keydown", (event) => {
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(event.code)) event.preventDefault();
  if (!keys[event.code]) pressed.add(event.code);
  keys[event.code] = true;
});

document.addEventListener("keyup", (event) => {
  keys[event.code] = false;
});

document.addEventListener("pointerdown", () => {
  resumeAudioIfNeeded();
});

canvas.addEventListener("pointerdown", (event) => {
  if (state !== "device" && state !== "control") return;
  const rect = canvas.getBoundingClientRect();
  const x = ((event.clientX - rect.left) / rect.width) * W;
  const y = ((event.clientY - rect.top) / rect.height) * H;
  if (state === "device") {
    const picked = deviceOptionBoxes.find((box) => x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h);
    if (picked) selectDevice(picked.mode);
  } else {
    const picked = controlOptionBoxes.find((box) => x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h);
    if (picked) selectControlScheme(picked.scheme);
  }
});

function pressCode(code) {
  if (!keys[code]) pressed.add(code);
  keys[code] = true;
}

function releaseCode(code) {
  keys[code] = false;
}

function setTouchDirection(dx, dy) {
  const dead = 0.24;
  keys.ArrowLeft = dx < -dead;
  keys.ArrowRight = dx > dead;
  keys.ArrowUp = dy < -dead;
  keys.ArrowDown = dy > dead;
}

function resetTouchDirection() {
  keys.ArrowLeft = false;
  keys.ArrowRight = false;
  keys.ArrowUp = false;
  keys.ArrowDown = false;
}

function setupTouchControls() {
  const joystick = document.getElementById("touchJoystick");
  const stick = document.getElementById("touchStick");
  const buttons = Array.from(document.querySelectorAll(".touch-button"));
  if (!joystick || !stick) return;

  joystick.addEventListener("pointerdown", (event) => {
    if (!touch.mode || touch.joystickId !== null) return;
    joystick.setPointerCapture(event.pointerId);
    touch.joystickId = event.pointerId;
    const rect = joystick.getBoundingClientRect();
    touch.centerX = rect.left + rect.width / 2;
    touch.centerY = rect.top + rect.height / 2;
    updateJoystick(event, joystick, stick);
    resumeAudioIfNeeded();
  });

  joystick.addEventListener("pointermove", (event) => {
    if (event.pointerId !== touch.joystickId) return;
    updateJoystick(event, joystick, stick);
  });

  function endJoystick(event) {
    if (event.pointerId !== touch.joystickId) return;
    touch.joystickId = null;
    touch.dx = 0;
    touch.dy = 0;
    stick.style.transform = "translate(-50%, -50%)";
    resetTouchDirection();
  }

  joystick.addEventListener("pointerup", endJoystick);
  joystick.addEventListener("pointercancel", endJoystick);

  for (const button of buttons) {
    const code = button.dataset.code;
    button.addEventListener("pointerdown", (event) => {
      if (!touch.mode) return;
      button.setPointerCapture(event.pointerId);
      button.classList.add("is-held");
      pressCode(code);
      resumeAudioIfNeeded();
    });
    const release = () => {
      button.classList.remove("is-held");
      releaseCode(code);
    };
    button.addEventListener("pointerup", release);
    button.addEventListener("pointercancel", release);
    button.addEventListener("pointerleave", release);
  }
}

function updateJoystick(event, joystick, stick) {
  const rect = joystick.getBoundingClientRect();
  const radius = rect.width * 0.36;
  const rawX = event.clientX - touch.centerX;
  const rawY = event.clientY - touch.centerY;
  const dist = Math.hypot(rawX, rawY) || 1;
  const clamped = Math.min(radius, dist);
  const x = (rawX / dist) * clamped;
  const y = (rawY / dist) * clamped;
  touch.dx = x / radius;
  touch.dy = y / radius;
  stick.style.transform = `translate(calc(-50% + ${Math.round(x)}px), calc(-50% + ${Math.round(y)}px))`;
  setTouchDirection(touch.dx, touch.dy);
}

setupTouchControls();
setOverlay("");
requestAnimationFrame(frame);
