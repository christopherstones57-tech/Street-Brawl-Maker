// Synthesised sound effects for combat and menus. Every sound is generated
// with Web Audio oscillators and noise on the shared audio context, through a
// dedicated SFX bus whose volume is controlled separately from the music.

import { getAudioContext } from './music.js';

const SFX_MASTER = 0.9;
let sfxVolume = 0.8;
let sfxCtx = null;
let sfxBus = null;
let noiseBuffer = null;

function ensureBus() {
  const ctx = getAudioContext();
  if (!ctx) return null;
  if (!sfxBus || sfxCtx !== ctx) {
    sfxCtx = ctx;
    sfxBus = ctx.createGain();
    sfxBus.gain.value = sfxVolume * SFX_MASTER;
    sfxBus.connect(ctx.destination);
    noiseBuffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate), ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  return ctx;
}

function makeTone(ctx, t, type, f0, f1, duration, peak, attack = 0.004) {
  const osc = ctx.createOscillator();
  osc.type = type;
  const a = Math.max(20, f0);
  const b = Math.max(20, f1);
  osc.frequency.setValueAtTime(a, t);
  if (b !== a) osc.frequency.exponentialRampToValueAtTime(b, t + duration);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(
    Math.max(0.0002, peak),
    t + Math.min(attack, duration * 0.5)
  );
  gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  osc.connect(gain);
  gain.connect(sfxBus);
  osc.start(t);
  osc.stop(t + duration + 0.03);
}

function makeNoise(ctx, t, filterType, f0, f1, q, duration, peak, attack = 0.003) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;
  const filter = ctx.createBiquadFilter();
  filter.type = filterType;
  const a = Math.max(30, f0);
  const b = Math.max(30, f1);
  filter.frequency.setValueAtTime(a, t);
  if (b !== a) filter.frequency.exponentialRampToValueAtTime(b, t + duration);
  filter.Q.value = q;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(
    Math.max(0.0002, peak),
    t + Math.min(attack, duration * 0.4)
  );
  gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  src.connect(filter);
  filter.connect(gain);
  gain.connect(sfxBus);
  src.start(t, Math.random() * 0.25, duration + 0.03);
}

const SOUNDS = {
  click(ctx, t) {
    makeTone(ctx, t, 'triangle', 900, 620, 0.055, 0.14, 0.002);
    makeNoise(ctx, t, 'highpass', 2600, 2600, 0.7, 0.025, 0.05, 0.002);
  },
  jump(ctx, t) {
    makeTone(ctx, t, 'sine', 280, 640, 0.14, 0.14, 0.006);
    makeNoise(ctx, t, 'bandpass', 500, 1500, 1.2, 0.11, 0.045, 0.01);
  },
  punch(ctx, t) {
    const j = 0.94 + Math.random() * 0.12;
    makeNoise(ctx, t, 'bandpass', 900 * j, 480 * j, 1.1, 0.075, 0.18, 0.003);
    makeTone(ctx, t, 'sine', 150 * j, 68 * j, 0.1, 0.22, 0.004);
  },
  kick(ctx, t) {
    const j = 0.94 + Math.random() * 0.12;
    makeNoise(ctx, t, 'bandpass', 520 * j, 240 * j, 1.0, 0.12, 0.21, 0.004);
    makeTone(ctx, t, 'sine', 130 * j, 46 * j, 0.17, 0.27, 0.004);
  },
  flyingKick(ctx, t) {
    makeNoise(ctx, t, 'bandpass', 1800, 360, 1.4, 0.24, 0.2, 0.008);
    makeTone(ctx, t, 'triangle', 560, 190, 0.22, 0.12, 0.008);
  },
  hit(ctx, t) {
    const j = 0.94 + Math.random() * 0.12;
    makeNoise(ctx, t, 'highpass', 1150 * j, 900 * j, 0.8, 0.055, 0.24, 0.002);
    makeTone(ctx, t, 'square', 200 * j, 92 * j, 0.085, 0.16, 0.003);
    makeTone(ctx, t, 'sine', 105 * j, 58 * j, 0.125, 0.22, 0.003);
  },
  ko(ctx, t) {
    makeTone(ctx, t, 'sine', 185, 38, 0.4, 0.42, 0.005);
    makeNoise(ctx, t, 'lowpass', 1600, 180, 0.7, 0.38, 0.25, 0.004);
    makeTone(ctx, t, 'square', 70, 42, 0.3, 0.1, 0.005);
  },
  death(ctx, t) {
    // A rough, descending, voice-like cry built from a filtered sawtooth.
    makeTone(ctx, t, 'sawtooth', 520, 150, 0.48, 0.19, 0.025);
    makeTone(ctx, t + 0.04, 'triangle', 410, 85, 0.52, 0.16, 0.035);
    makeNoise(ctx, t + 0.06, 'bandpass', 1050, 320, 1.1, 0.38, 0.055, 0.02);
  },
  cryGruff(ctx, t) {
    // A low, heavy bellow that breaks up into a growl.
    makeTone(ctx, t, 'sawtooth', 260, 78, 0.6, 0.22, 0.02);
    makeTone(ctx, t + 0.05, 'square', 150, 58, 0.55, 0.13, 0.04);
    makeNoise(ctx, t + 0.03, 'lowpass', 720, 190, 1.6, 0.5, 0.16, 0.02);
  },
  cryHigh(ctx, t) {
    // A thin, panicky shriek sliding down at the end.
    makeTone(ctx, t, 'triangle', 1180, 520, 0.34, 0.14, 0.01);
    makeTone(ctx, t + 0.08, 'sine', 1560, 700, 0.3, 0.1, 0.02);
    makeNoise(ctx, t + 0.04, 'highpass', 2600, 1400, 1.1, 0.32, 0.09, 0.015);
  },
  cryRaspy(ctx, t) {
    // A torn, buzzing yell: a slow saw plus a bare noise band.
    makeTone(ctx, t, 'sawtooth', 700, 210, 0.42, 0.16, 0.03);
    makeTone(ctx, t + 0.06, 'sawtooth', 430, 128, 0.4, 0.11, 0.05);
    makeNoise(ctx, t, 'bandpass', 1700, 640, 3.2, 0.46, 0.2, 0.025);
  },
  special(ctx, t) {
    makeTone(ctx, t, 'sawtooth', 180, 900, 0.3, 0.09, 0.02);
    makeNoise(ctx, t + 0.14, 'lowpass', 1800, 150, 0.9, 0.34, 0.3, 0.004);
    makeTone(ctx, t + 0.14, 'sine', 95, 44, 0.28, 0.28, 0.005);
  },
  specialReady(ctx, t) {
    // A short two-note chime when a special stock comes back.
    makeTone(ctx, t, 'triangle', 660, 880, 0.12, 0.16, 0.01);
    makeTone(ctx, t + 0.11, 'sine', 990, 1320, 0.2, 0.14, 0.012);
  },
  bossCharge(ctx, t) {
    makeTone(ctx, t, 'sawtooth', 70, 420, 0.55, 0.16, 0.05);
    makeTone(ctx, t, 'square', 46, 180, 0.6, 0.1, 0.06);
    makeNoise(ctx, t, 'bandpass', 300, 1900, 1.4, 0.55, 0.1, 0.08);
  },
  bossDash(ctx, t) {
    makeNoise(ctx, t, 'bandpass', 2400, 260, 1.2, 0.36, 0.3, 0.01);
    makeTone(ctx, t, 'sine', 150, 52, 0.3, 0.26, 0.005);
  },
  bossSlam(ctx, t) {
    makeTone(ctx, t, 'sine', 130, 32, 0.5, 0.48, 0.004);
    makeNoise(ctx, t, 'lowpass', 1500, 110, 0.8, 0.55, 0.32, 0.004);
    makeTone(ctx, t, 'square', 62, 28, 0.36, 0.14, 0.005);
  }
};

export function playSfx(name) {
  const ctx = ensureBus();
  if (!ctx) return false;
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  const fn = SOUNDS[name];
  if (!fn) return false;
  try {
    fn(ctx, ctx.currentTime + 0.006);
    return true;
  } catch {
    return false;
  }
}

// Knock-out cries are real speech: the device's own voice shouts one of
// three interjections ("aargh", "ooh", "uff"), pitched and paced by the cry
// style chosen for the character in the editor. If speech is not available
// the synthesised cries below are played instead.
const KO_INTERJECTIONS = ['Aargh!', 'Ooh!', 'Uff!'];
const KO_CRY_STYLES = {
  default: { pitch: 1, rate: 1 },
  gruff: { pitch: 0.35, rate: 0.85 },
  high: { pitch: 1.8, rate: 1.15 },
  raspy: { pitch: 0.7, rate: 0.7 }
};

function speakKoCry(style) {
  try {
    const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
    if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return false;
    const voiceCfg = KO_CRY_STYLES[style] || KO_CRY_STYLES.default;
    const utterance = new SpeechSynthesisUtterance(
      KO_INTERJECTIONS[Math.floor(Math.random() * KO_INTERJECTIONS.length)]
    );
    utterance.pitch = voiceCfg.pitch;
    utterance.rate = voiceCfg.rate * (0.92 + Math.random() * 0.2);
    utterance.volume = Math.max(0, Math.min(1, sfxVolume));
    const voices = typeof synth.getVoices === 'function' ? synth.getVoices() : [];
    const english = (voices || []).find((v) => /^en/i.test(v && v.lang ? v.lang : ''));
    if (english) {
      utterance.voice = english;
      utterance.lang = english.lang;
    } else {
      utterance.lang = 'en-US';
    }
    // Drop whatever is still being shouted so cries never pile up.
    if (synth.speaking || synth.pending) synth.cancel();
    synth.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

export function playKoCry(style = 'default') {
  if (style === 'silent') return true;
  if (speakKoCry(style)) return true;
  const sound =
    style === 'gruff'
      ? 'cryGruff'
      : style === 'high'
        ? 'cryHigh'
        : style === 'raspy'
          ? 'cryRaspy'
          : 'death';
  return playSfx(sound);
}

export function getSfxVolume() {
  return sfxVolume;
}

export function setSfxVolume(value) {
  const n = Number(value);
  sfxVolume = Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0;
  if (sfxBus && sfxCtx) {
    sfxBus.gain.setTargetAtTime(sfxVolume * SFX_MASTER, sfxCtx.currentTime, 0.02);
  }
  return sfxVolume;
}

export function sfxStatus() {
  return {
    hasBus: Boolean(sfxBus),
    volume: sfxVolume,
    names: Object.keys(SOUNDS)
  };
}
