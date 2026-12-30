// Procedural happy hardcore soundtrack. Everything is synthesised with the
// Web Audio API — four-on-the-floor kick, claps, bright offbeat hats, a bouncy
// donk bass, rave stabs, acid arps and a euphoric 8-bar lead — arranged in a
// 64-bar loop at 172 BPM so the whole tune needs no audio files.

const BPM = 172;
const STEP_DURATION = 60 / BPM / 4;
const STEPS_PER_BAR = 16;
const BARS = 64;
const MASTER_LEVEL = 0.5;
const PAUSED_DUCK = 0.35;

const CHORDS = [
  { root: 45, notes: [57, 60, 64, 69] }, // A minor
  { root: 41, notes: [53, 57, 60, 65] }, // F major
  { root: 48, notes: [55, 60, 64, 67] }, // C major
  { root: 43, notes: [55, 59, 62, 67] } // G major
];

// One bar per phrase line: [sixteenth step, MIDI note].
const MELODY = [
  [[0, 76], [2, 76], [4, 79], [6, 76], [8, 74], [10, 72], [12, 74], [14, 76]],
  [[0, 77], [2, 77], [4, 81], [6, 77], [8, 76], [10, 72], [12, 76], [14, 77]],
  [[0, 79], [2, 79], [4, 76], [6, 79], [8, 81], [10, 79], [12, 76], [14, 74]],
  [[0, 74], [2, 74], [4, 79], [6, 74], [8, 71], [10, 74], [12, 76], [14, 74]],
  [[0, 81], [2, 79], [4, 76], [6, 79], [8, 76], [10, 74], [12, 72], [14, 74]],
  [[0, 72], [2, 76], [4, 77], [6, 81], [8, 79], [10, 77], [12, 76], [14, 74]],
  [[0, 76], [2, 79], [4, 84], [6, 79], [8, 76], [10, 72], [12, 76], [14, 79]],
  [[0, 74], [2, 79], [4, 83], [6, 79], [8, 74], [10, 71], [12, 74], [14, 79]]
];

const STAB_STEPS = new Set([0, 3, 6, 8, 11, 14]);

let ctx = null;
let master = null;
let musicBus = null;
let echoSend = null;
let noiseBuffer = null;
let schedulerId = null;
let enabled = true;
let paused = false;
let musicVolume = 0.8;
let nextNoteTime = 0;
let currentBar = 0;
let currentStep = 0;

function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function ensureContext() {
  if (ctx) return ctx;
  if (typeof window === 'undefined') return null;
  const AudioCtor = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtor) return null;

  ctx = new AudioCtor();

  master = ctx.createGain();
  master.gain.value = 0.0001;
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -14;
  compressor.knee.value = 18;
  compressor.ratio.value = 6;
  compressor.attack.value = 0.003;
  compressor.release.value = 0.24;
  master.connect(compressor);
  compressor.connect(ctx.destination);

  musicBus = ctx.createGain();
  musicBus.gain.value = 1;
  musicBus.connect(master);

  // A short tempo-synced echo for the lead and arps.
  const delay = ctx.createDelay(1.2);
  delay.delayTime.value = STEP_DURATION * 3;
  const feedback = ctx.createGain();
  feedback.gain.value = 0.26;
  const wet = ctx.createGain();
  wet.gain.value = 0.18;
  echoSend = ctx.createGain();
  echoSend.gain.value = 1;
  echoSend.connect(delay);
  delay.connect(feedback);
  feedback.connect(delay);
  delay.connect(wet);
  wet.connect(musicBus);

  noiseBuffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 2), ctx.sampleRate);
  const data = noiseBuffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

  return ctx;
}

function updateGain() {
  if (!ctx || !master) return;
  const active = MASTER_LEVEL * musicVolume;
  const target = enabled ? (paused ? active * PAUSED_DUCK : active) : 0.0001;
  master.gain.setTargetAtTime(target, ctx.currentTime, 0.05);
}

function noiseSource(time, duration) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;
  src.start(time, Math.random() * 0.4, duration + 0.02);
  return src;
}

function playKick(time, velocity) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(158, time);
  osc.frequency.exponentialRampToValueAtTime(44, time + 0.12);
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.exponentialRampToValueAtTime(0.55 * velocity, time + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.2);
  osc.connect(gain);
  gain.connect(musicBus);
  osc.start(time);
  osc.stop(time + 0.22);

  const click = noiseSource(time, 0.025);
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 2200;
  const clickGain = ctx.createGain();
  clickGain.gain.setValueAtTime(0.0001, time);
  clickGain.gain.exponentialRampToValueAtTime(0.09 * velocity, time + 0.002);
  clickGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.03);
  click.connect(hp);
  hp.connect(clickGain);
  clickGain.connect(musicBus);
}

function playClap(time, velocity) {
  const src = noiseSource(time, 0.17);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 1700;
  bp.Q.value = 0.9;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.exponentialRampToValueAtTime(0.28 * velocity, time + 0.003);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.17);
  src.connect(bp);
  bp.connect(gain);
  gain.connect(musicBus);

  const body = ctx.createOscillator();
  body.type = 'triangle';
  body.frequency.setValueAtTime(190, time);
  body.frequency.exponentialRampToValueAtTime(120, time + 0.08);
  const bodyGain = ctx.createGain();
  bodyGain.gain.setValueAtTime(0.0001, time);
  bodyGain.gain.exponentialRampToValueAtTime(0.12 * velocity, time + 0.003);
  bodyGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.11);
  body.connect(bodyGain);
  bodyGain.connect(musicBus);
  body.start(time);
  body.stop(time + 0.12);
}

function playHat(time, velocity, open) {
  const duration = open ? 0.13 : 0.035;
  const src = noiseSource(time, duration);
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = open ? 7000 : 8500;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.exponentialRampToValueAtTime((open ? 0.075 : 0.038) * velocity, time + 0.002);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
  src.connect(hp);
  hp.connect(gain);
  gain.connect(musicBus);
}

function playCrash(time, velocity) {
  const src = noiseSource(time, 1.2);
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 4800;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.exponentialRampToValueAtTime(0.11 * velocity, time + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + 1.1);
  src.connect(hp);
  hp.connect(gain);
  gain.connect(musicBus);
}

function playBass(time, midi, duration, velocity, bright) {
  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(midiToFreq(midi), time);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.Q.value = 5;
  lp.frequency.setValueAtTime(bright ? 1300 : 460, time);
  lp.frequency.exponentialRampToValueAtTime(170, time + duration);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.exponentialRampToValueAtTime(0.2 * velocity, time + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
  osc.connect(lp);
  lp.connect(gain);
  gain.connect(musicBus);
  osc.start(time);
  osc.stop(time + duration + 0.03);
}

function playStab(time, notes, velocity) {
  const duration = 0.13;
  for (const note of notes) {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(midiToFreq(note), time);
    osc.detune.setValueAtTime((Math.random() * 8) - 4, time);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2800, time);
    lp.frequency.exponentialRampToValueAtTime(950, time + duration);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(0.042 * velocity, time + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    osc.connect(lp);
    lp.connect(gain);
    gain.connect(musicBus);
    osc.start(time);
    osc.stop(time + duration + 0.03);
  }
}

function playLead(time, midi, duration, velocity) {
  const freq = midiToFreq(midi);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(3400, time);
  lp.Q.value = 1;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.exponentialRampToValueAtTime(0.055 * velocity, time + 0.008);
  gain.gain.setValueAtTime(0.044 * velocity, time + duration * 0.55);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);

  for (const spec of [
    { type: 'square', detune: 0 },
    { type: 'sawtooth', detune: 7 }
  ]) {
    const osc = ctx.createOscillator();
    osc.type = spec.type;
    osc.frequency.setValueAtTime(freq, time);
    osc.detune.setValueAtTime(spec.detune, time);
    osc.connect(lp);
    osc.start(time);
    osc.stop(time + duration + 0.05);
  }
  lp.connect(gain);
  gain.connect(musicBus);
  gain.connect(echoSend);
}

function playPad(time, notes, duration) {
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 900;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.linearRampToValueAtTime(0.028, time + 0.22);
  gain.gain.setValueAtTime(0.028, time + duration * 0.75);
  gain.gain.linearRampToValueAtTime(0.0001, time + duration);
  lp.connect(gain);
  gain.connect(musicBus);

  for (const note of notes) {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(midiToFreq(note), time);
    osc.connect(lp);
    osc.start(time);
    osc.stop(time + duration + 0.08);
  }
}

function playArp(time, midi, velocity) {
  const osc = ctx.createOscillator();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(midiToFreq(midi), time);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 2600;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.exponentialRampToValueAtTime(0.034 * velocity, time + 0.003);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.115);
  osc.connect(lp);
  lp.connect(gain);
  gain.connect(musicBus);
  gain.connect(echoSend);
  osc.start(time);
  osc.stop(time + 0.13);
}

function scheduleStep(bar, step, time) {
  const chord = CHORDS[bar % 4];
  const intro = bar < 8;
  const breakdown = bar >= 32 && bar < 40;
  const build = bar >= 36 && bar < 40;
  const phraseEnd = bar % 8 === 7;

  if (step === 0 && (bar === 8 || bar === 24 || bar === 40 || bar === 56)) {
    playCrash(time, bar === 40 ? 1 : 0.8);
  }

  if (!breakdown) {
    if (step % 4 === 0) playKick(time, 1);
    if (!(intro && bar < 4) && (step === 4 || step === 12)) playClap(time, 1);
    if (step === 2 || step === 6 || step === 10 || step === 14) playHat(time, 1, true);
    else if (step % 2 === 1) playHat(time, 0.55, false);
    if (phraseEnd && step >= 12) playClap(time, 0.5 + (step - 12) * 0.12);
  } else if (step === 2 || step === 6 || step === 10 || step === 14) {
    playHat(time, 0.45, false);
  }

  if (build) {
    const level = Math.min(1.3, 0.3 + (bar - 36) * 0.14 + step * 0.016);
    if (step % 2 === 0 || bar >= 38) playClap(time, level);
    if (bar === 39 && step % 4 === 0) playKick(time, 0.9);
  }

  if (!breakdown) {
    if (step % 4 === 0) playBass(time, chord.root, 0.26, 1, false);
    else if (step % 4 === 2) playBass(time, chord.root + 12, 0.12, 0.9, true);
  } else if (step === 0) {
    playBass(time, chord.root, STEP_DURATION * 15, 0.55, false);
  }

  if ((breakdown || intro) && step === 0) {
    playPad(time, chord.notes, STEP_DURATION * 15.6);
  }

  if (breakdown || (bar >= 24 && bar < 32)) {
    const note = chord.notes[step % chord.notes.length] + 12;
    playArp(time, note, breakdown ? 1 : 0.65);
  }

  if (!breakdown && !intro && STAB_STEPS.has(step)) {
    playStab(time, chord.notes, 1);
  } else if (intro && (step === 2 || step === 6 || step === 10 || step === 14)) {
    playStab(time, chord.notes, 0.55);
  }

  if (!breakdown && !intro) {
    const phrase = MELODY[bar % 8];
    for (const [noteStep, midi] of phrase) {
      if (noteStep === step) {
        playLead(time, midi, STEP_DURATION * 1.75, 1);
      }
    }
  }
}

function scheduleTick() {
  if (!ctx || !enabled || schedulerId === null) return;
  if (ctx.state !== 'running') return;
  if (nextNoteTime < ctx.currentTime - 0.2) nextNoteTime = ctx.currentTime + 0.05;
  const horizon = ctx.currentTime + 0.14;
  while (nextNoteTime < horizon) {
    scheduleStep(currentBar, currentStep, nextNoteTime);
    nextNoteTime += STEP_DURATION;
    currentStep += 1;
    if (currentStep >= STEPS_PER_BAR) {
      currentStep = 0;
      currentBar = (currentBar + 1) % BARS;
    }
  }
}

/// Create or resume the audio context. Safe to call from any user gesture.
export function primeMusic() {
  const c = ensureContext();
  if (!c) return;
  if (c.state === 'suspended') c.resume().catch(() => {});
}

/// The shared game audio context, used by music and sfx.
export function getAudioContext() {
  const c = ensureContext();
  if (!c) return null;
  if (c.state === 'suspended') c.resume().catch(() => {});
  return c;
}

export function startMusic() {
  const c = ensureContext();
  if (!c) return false;
  if (c.state === 'suspended') c.resume().catch(() => {});
  if (!enabled) {
    updateGain();
    return true;
  }
  if (schedulerId === null) {
    nextNoteTime = c.currentTime + 0.08;
    schedulerId = setInterval(scheduleTick, 25);
  }
  updateGain();
  return true;
}

export function setMusicPaused(value) {
  paused = Boolean(value);
  updateGain();
}

export function setMusicEnabled(value) {
  enabled = Boolean(value);
  if (enabled) {
    startMusic();
  } else {
    if (schedulerId !== null) {
      clearInterval(schedulerId);
      schedulerId = null;
    }
    updateGain();
  }
  return enabled;
}

export function toggleMusic() {
  return setMusicEnabled(!enabled);
}

export function musicEnabled() {
  return enabled;
}

export function getMusicVolume() {
  return musicVolume;
}

export function setMusicVolume(value) {
  const n = Number(value);
  musicVolume = Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0;
  updateGain();
  return musicVolume;
}

/// Restore saved volume/mute settings without creating an audio context or
/// starting playback (used when a saved project loads at boot).
export function applyMusicSettings(settings = {}) {
  if (settings && settings.volume !== undefined) {
    setMusicVolume(settings.volume);
  }
  if (settings && settings.enabled !== undefined) {
    enabled = Boolean(settings.enabled);
    if (!enabled && schedulerId !== null) {
      clearInterval(schedulerId);
      schedulerId = null;
    }
    updateGain();
  }
  return { volume: musicVolume, enabled };
}

/// Small diagnostic snapshot used while checking audio in the browser.
export function musicStatus() {
  return {
    hasContext: Boolean(ctx),
    state: ctx ? ctx.state : null,
    enabled,
    paused,
    volume: musicVolume,
    scheduling: schedulerId !== null,
    bar: currentBar,
    step: currentStep
  };
}

/// Stop scheduling new notes and fade out (used when leaving the brawl).
export function stopMusic() {
  enabled = false;
  if (schedulerId !== null) {
    clearInterval(schedulerId);
    schedulerId = null;
  }
  updateGain();
}

if (typeof window !== 'undefined') {
  const unlock = () => primeMusic();
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock);
}
