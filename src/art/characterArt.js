// Vector-drawn fighters for the whole built-in cast: Rex, nineteen enemies,
// five bosses and the boss punk of a boss wave. Every character is painted
// with smooth canvas shapes (gradients, tapered limbs, faces, hair, clothes
// and accessories) at a supersampled resolution, finished with a dark contour,
// a soft top-to-bottom shade and a rim light, then quantised into the editable
// indexed 256x512 sheet: a 4x4 grid of 64x128 cells holding sixteen frames.
// The finished cast is saved on the device as the default characters.

import {
  SHEET_W,
  SHEET_H,
  FRAME_W,
  FRAME_H,
  GRID_COLS,
  FRAME_COUNT,
  characterStore
} from '../characters/characterStore.js';
import { BUILTIN_ROSTER } from '../characters/roster.js';
import { canvasToIndexed } from '../props/quantize.js';
import { encodePixels, decodePixels } from '../project/projectStore.js';
import { CHARACTER_SHEET_FILES, buildSheetCharacter } from './spriteSheets.js';

const SS = 2.5;
// Contour colour drawn around every finished frame and the tint of the rim
// light on its top-left edge.
const OUTLINE_COLOR = '#150e1c';
const RIM_COLOR = 'rgba(255, 246, 224, 0.55)';

// (16 poses below cover idle, walk, jump, punch, kick, fly kick, special and hurt.)

// ------------------------------------------------------------------ colours

function parseHex(hex) {
  const s = hex.replace('#', '');
  return [
    parseInt(s.slice(0, 2), 16),
    parseInt(s.slice(2, 4), 16),
    parseInt(s.slice(4, 6), 16)
  ];
}

function toHex(c) {
  const to2 = (v) =>
    Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${to2(c[0])}${to2(c[1])}${to2(c[2])}`;
}

function mix(a, b, t) {
  const ca = parseHex(a);
  const cb = parseHex(b);
  return toHex([
    ca[0] + (cb[0] - ca[0]) * t,
    ca[1] + (cb[1] - ca[1]) * t,
    ca[2] + (cb[2] - ca[2]) * t
  ]);
}

function lighten(hex, t) {
  return mix(hex, '#ffffff', t);
}

function darken(hex, t) {
  return mix(hex, '#000000', t);
}

// ------------------------------------------------------------------ themes

const SKIN = {
  light: '#f2c49c',
  tan: '#dfa377',
  pale: '#f4d3b8',
  brown: '#b87a52',
  dark: '#8c5c3e',
  metal: '#a9b5c8'
};

function cloth(raw) {
  if (!raw) return null;
  const main = raw.main;
  return {
    kind: raw.kind || 'tee',
    main,
    shade: raw.shade || darken(main, 0.3),
    hi: raw.hi || lighten(main, 0.26),
    accent: raw.accent || null,
    accentShade: raw.accent ? raw.accentShade || darken(raw.accent, 0.3) : null,
    accentHi: raw.accent ? lighten(raw.accent, 0.3) : null,
    trim: raw.trim || null,
    sleeves: raw.sleeves || 'none'
  };
}

function buildTheme(raw) {
  const skinBase = raw.skin;
  const skin = {
    base: skinBase,
    shade: raw.skinShade || darken(skinBase, 0.3),
    hi: raw.skinHi || lighten(skinBase, 0.32),
    line: raw.line || darken(skinBase, 0.72),
    metal: Boolean(raw.metal)
  };
  const hairColor = raw.hair.color || '#2b2230';
  const hair = {
    style: raw.hair.style || 'short',
    color: hairColor,
    hi: raw.hair.hi || lighten(hairColor, 0.28),
    shade: darken(hairColor, 0.3),
    band: raw.hair.band || null,
    bandHi: raw.hair.band ? raw.hair.bandHi || lighten(raw.hair.band, 0.3) : null,
    accent: raw.hair.accent || null,
    tie: raw.hair.tie || null
  };
  return {
    skin,
    line: skin.line,
    build: {
      w: (raw.build && raw.build.w) || 1,
      h: (raw.build && raw.build.h) || 1,
      arm: (raw.build && raw.build.arm) || 1,
      leg: (raw.build && raw.build.leg) || 1,
      head: (raw.build && raw.build.head) || 1
    },
    hair,
    facial: {
      shades: false,
      beard: null,
      goatee: null,
      mustache: false,
      facepaint: null,
      eyeGlow: null,
      ...raw.facial
    },
    top: cloth(raw.top),
    gloves: raw.gloves ? cloth(raw.gloves) : null,
    pants: cloth(raw.pants),
    shoes: raw.shoes
      ? raw.shoes.kind === 'bare'
        ? { kind: 'bare' }
        : {
            kind: raw.shoes.kind || 'sneaker',
            main: raw.shoes.main,
            shade: raw.shoes.shade || darken(raw.shoes.main, 0.3),
            hi: lighten(raw.shoes.main, 0.3),
            sole: raw.shoes.sole || '#1b1420',
            accent: raw.shoes.accent || null
          }
      : { kind: 'bare' },
    chain: raw.chain || null,
    energy: raw.energy || raw.top.accent || raw.hair.band || '#fde047'
  };
}

const STYLES = {
  player: {
    skin: SKIN.tan,
    build: { w: 1.02, h: 1.02, arm: 1.05, leg: 1.03, head: 1 },
    hair: { style: 'spiky', color: '#241a24', hi: '#4b3340', band: '#e63946', bandHi: '#ff8b8b' },
    top: { kind: 'vest', main: '#f4efe2', shade: '#c9c2b2', accent: '#d7263d', accentShade: '#8f1526', trim: '#2b2430' },
    gloves: { main: '#d7263d', shade: '#8f1526' },
    pants: { kind: 'long', main: '#2b3552', shade: '#1a2238' },
    shoes: { main: '#f7f3ea', sole: '#2b2430', accent: '#e63946' }
  },
  enemy: {
    skin: SKIN.tan,
    hair: { style: 'mohawk', color: '#39d353', hi: '#9cf7ab' },
    facial: { shades: true },
    top: { kind: 'vest', main: '#7c3aed', shade: '#5b21b6', accent: '#2e1065', accentShade: '#1a0a3d' },
    gloves: { main: '#2b2b38', shade: '#15151d' },
    pants: { kind: 'long', main: '#1d1d27', shade: '#101017' },
    shoes: { main: '#f2c14e', sole: '#1b1420', accent: '#c2410c' }
  },
  'enemy-skater': {
    skin: SKIN.pale,
    build: { w: 0.9, h: 0.97, arm: 0.9, leg: 0.94, head: 1.02 },
    hair: { style: 'beanie', color: '#ff7b00', hi: '#ffb35c' },
    top: { kind: 'hoodie', main: '#1fb6a6', shade: '#0d7d72', accent: '#f7f3ea', trim: '#0d7d72', sleeves: 'long' },
    pants: { kind: 'long', main: '#3b3f4a', shade: '#242730' },
    shoes: { main: '#f7f3ea', sole: '#1f2937', accent: '#ff7b00' }
  },
  'enemy-dancer': {
    skin: SKIN.tan,
    build: { w: 0.94, h: 1, arm: 0.95, leg: 1.02, head: 1 },
    hair: { style: 'ponytail', color: '#f4b41a', hi: '#ffe07a', tie: '#e63946' },
    top: { kind: 'jacket', main: '#ff3d81', shade: '#b81d5a', accent: '#f7f3ea', trim: '#f7f3ea', sleeves: 'long' },
    pants: { kind: 'long', main: '#2b2b3a', shade: '#171722', trim: '#ffd23f' },
    shoes: { main: '#f7f3ea', sole: '#2b2b3a', accent: '#ff3d81' }
  },
  'enemy-biker': {
    skin: SKIN.brown,
    build: { w: 1.14, h: 1.04, arm: 1.15, leg: 1.07, head: 1.02 },
    hair: { style: 'bald', color: '#2b1d14', band: '#26262e', bandHi: '#4b4b5a' },
    facial: { beard: '#2b1d14', shades: true },
    top: { kind: 'jacket', main: '#26262e', shade: '#131318', accent: '#8e8e9c', trim: '#8e8e9c', sleeves: 'long' },
    gloves: { main: '#3b2b1f', shade: '#1f1610' },
    pants: { kind: 'long', main: '#2b3552', shade: '#1a2238' },
    shoes: { kind: 'boot', main: '#2b1d14', sole: '#0d0d10', accent: '#8e8e9c' },
    chain: '#b8bcc8'
  },
  'enemy-thug': {
    skin: SKIN.light,
    build: { w: 1.04, h: 0.99, arm: 1.04, leg: 1, head: 1 },
    hair: { style: 'short', color: '#6b3f1d', hi: '#9a6233' },
    facial: { goatee: '#6b3f1d' },
    top: { kind: 'tee', main: '#e07a1f', shade: '#a55210', accent: '#7a3a0a', sleeves: 'short' },
    pants: { kind: 'long', main: '#4b5563', shade: '#2f3640' },
    shoes: { main: '#2b2b38', sole: '#f5f0e4', accent: '#e07a1f' }
  },
  'enemy-guard': {
    skin: SKIN.dark,
    build: { w: 1.1, h: 1.03, arm: 1.13, leg: 1.04, head: 1 },
    hair: { style: 'cap', color: '#1f2a44', hi: '#3a4d7d' },
    facial: { shades: true },
    top: { kind: 'tee', main: '#161b26', shade: '#0a0d14', accent: '#374151', trim: '#374151', sleeves: 'short' },
    gloves: { main: '#111827', shade: '#070b14' },
    pants: { kind: 'long', main: '#1f2937', shade: '#111827' },
    shoes: { kind: 'boot', main: '#111827', sole: '#000000', accent: '#4b5563' },
    chain: '#c7ccd6'
  },
  'enemy-gangster': {
    skin: SKIN.pale,
    build: { w: 1, h: 1.03, arm: 1, leg: 1.03, head: 1 },
    hair: { style: 'fedora', color: '#2b2430', hi: '#514561', band: '#e63946' },
    facial: { goatee: '#2b2430', mustache: true },
    top: { kind: 'suit', main: '#3a3f5c', shade: '#23273d', accent: '#f5f0e4', trim: '#e63946', sleeves: 'long' },
    pants: { kind: 'long', main: '#3a3f5c', shade: '#23273d' },
    shoes: { kind: 'boot', main: '#1a1622', sole: '#000000', accent: '#c9c2b2' }
  },
  'enemy-boxer': {
    skin: SKIN.dark,
    build: { w: 1.05, h: 1, arm: 1.12, leg: 1, head: 1 },
    hair: { style: 'flat', color: '#141414', hi: '#3c3c3c' },
    top: { kind: 'tank', main: '#f5f0e4', shade: '#c9c2b2', accent: '#d7263d', sleeves: 'none' },
    gloves: { main: '#d7263d', shade: '#8f1526' },
    pants: { kind: 'shorts', main: '#1f3b8f', shade: '#13255e', trim: '#f5f0e4' },
    shoes: { main: '#f5f0e4', sole: '#1f3b8f', accent: '#d7263d' }
  },
  'enemy-soldier': {
    skin: SKIN.brown,
    build: { w: 1.08, h: 1.03, arm: 1.1, leg: 1.04, head: 1 },
    hair: { style: 'bald', color: '#2c2218', band: '#3d5a2a', bandHi: '#628c46' },
    facial: { facepaint: '#3d5a2a' },
    top: { kind: 'tank', main: '#4b6b35', shade: '#2f4720', accent: '#c9b458', trim: '#2f4720', sleeves: 'none' },
    gloves: { main: '#2b2b38', shade: '#15151d' },
    pants: { kind: 'long', main: '#3f4a2a', shade: '#262e18', trim: '#5a6b3a' },
    shoes: { kind: 'boot', main: '#3b3327', sole: '#12100c', accent: '#5a6b3a' },
    chain: '#d9c873'
  },
  'enemy-punkette': {
    skin: SKIN.pale,
    build: { w: 0.9, h: 0.99, arm: 0.92, leg: 1.02, head: 1 },
    hair: { style: 'ponytail', color: '#ff2d7a', hi: '#ff8ab5', tie: '#2b2430' },
    top: { kind: 'jacket', main: '#2b2430', shade: '#15111b', accent: '#ff2d7a', trim: '#ff2d7a', sleeves: 'long' },
    pants: { kind: 'long', main: '#2b2430', shade: '#15111b' },
    shoes: { kind: 'boot', main: '#2b2430', sole: '#f5f0e4', accent: '#ff2d7a' }
  },
  'enemy-ninja': {
    skin: SKIN.tan,
    build: { w: 0.96, h: 1, arm: 0.98, leg: 1.02, head: 1 },
    hair: { style: 'mask', color: '#151a2e', hi: '#2e3860' },
    facial: { eyeGlow: '#9fb4ff' },
    top: { kind: 'gi', main: '#1b2238', shade: '#0f1424', accent: '#c9c2b2', trim: '#c9c2b2', sleeves: 'long' },
    gloves: { main: '#0f1424', shade: '#070a14' },
    pants: { kind: 'long', main: '#1b2238', shade: '#0f1424' },
    shoes: { kind: 'boot', main: '#151a2e', sole: '#000000', accent: '#c9c2b2' }
  },
  'enemy-cyborg': {
    skin: SKIN.metal,
    metal: true,
    build: { w: 1.1, h: 1.04, arm: 1.14, leg: 1.05, head: 1.02 },
    hair: { style: 'helmet', color: '#8f9bb0', hi: '#dbe6f5', accent: '#e63946' },
    facial: { eyeGlow: '#ff5f6d' },
    top: { kind: 'armor', main: '#6f7c92', shade: '#46505f', accent: '#e63946', trim: '#dbe6f5', sleeves: 'long' },
    gloves: { main: '#8f9bb0', shade: '#55617a' },
    pants: { kind: 'long', main: '#4b5566', shade: '#2d3440' },
    shoes: { kind: 'boot', main: '#55617a', sole: '#12161d', accent: '#e63946' }
  },
  'enemy-warden': {
    skin: SKIN.pale,
    build: { w: 1.06, h: 1.03, arm: 1.1, leg: 1.03, head: 1 },
    hair: { style: 'cap', color: '#1d4ed8', hi: '#4b74f0' },
    facial: { shades: true },
    top: { kind: 'jacket', main: '#1e3a8a', shade: '#0f2254', accent: '#f2c14e', trim: '#f2c14e', sleeves: 'long' },
    gloves: { main: '#111827', shade: '#070b14' },
    pants: { kind: 'long', main: '#1f2937', shade: '#0f172a', trim: '#f2c14e' },
    shoes: { kind: 'boot', main: '#111827', sole: '#000000', accent: '#f2c14e' }
  },
  'enemy-baller': {
    skin: SKIN.dark,
    build: { w: 1, h: 1.05, arm: 1.02, leg: 1.06, head: 1 },
    hair: { style: 'afro', color: '#161616', hi: '#3e3e3e' },
    top: { kind: 'jersey', main: '#f5f0e4', shade: '#c9c2b2', accent: '#d7263d', trim: '#d7263d', sleeves: 'none' },
    pants: { kind: 'shorts', main: '#d7263d', shade: '#8f1526', trim: '#f5f0e4' },
    shoes: { main: '#f5f0e4', sole: '#d7263d', accent: '#1f2937' }
  },
  'enemy-bruiser': {
    skin: SKIN.tan,
    build: { w: 1.2, h: 1.06, arm: 1.2, leg: 1.08, head: 1.02 },
    hair: { style: 'short', color: '#2b1d14', hi: '#513622' },
    facial: { beard: '#2b1d14' },
    top: { kind: 'tank', main: '#9ca3af', shade: '#6b7280', accent: '#374151', trim: '#374151', sleeves: 'none' },
    gloves: { main: '#3b2b1f', shade: '#1f1610' },
    pants: { kind: 'long', main: '#3b3f4a', shade: '#242730' },
    shoes: { kind: 'boot', main: '#2b1d14', sole: '#0d0d10', accent: '#9ca3af' }
  },
  'enemy-rival': {
    skin: SKIN.light,
    build: { w: 1.02, h: 1.03, arm: 1.04, leg: 1.03, head: 1 },
    hair: { style: 'topknot', color: '#141414', hi: '#3a3a3a', tie: '#f5f0e4' },
    top: { kind: 'gi', main: '#f5f0e4', shade: '#c9c2b2', accent: '#1b1b22', trim: '#d7263d', sleeves: 'long' },
    pants: { kind: 'long', main: '#f5f0e4', shade: '#c9c2b2' },
    shoes: { kind: 'bare' }
  },
  'boss-titan': {
    skin: SKIN.tan,
    build: { w: 1.24, h: 1.07, arm: 1.25, leg: 1.11, head: 1.03 },
    hair: { style: 'crown', color: '#f2c14e', hi: '#ffe79a', accent: '#d7263d' },
    facial: { beard: '#2b1d14' },
    top: { kind: 'bare', main: '#b91c1c', shade: '#7f1220', accent: '#f2c14e', trim: '#f2c14e', sleeves: 'none' },
    gloves: { main: '#f2c14e', shade: '#a87b1f' },
    pants: { kind: 'long', main: '#7f1d1d', shade: '#4c0f12', trim: '#f2c14e' },
    shoes: { kind: 'boot', main: '#2b1d14', sole: '#f2c14e', accent: '#f2c14e' }
  },
  'boss-viper': {
    skin: SKIN.pale,
    build: { w: 0.95, h: 1.05, arm: 0.98, leg: 1.06, head: 1 },
    hair: { style: 'ponytail', color: '#111111', hi: '#3c3c3c', tie: '#2ecc71' },
    top: { kind: 'coat', main: '#14532d', shade: '#0a2e19', accent: '#2ecc71', trim: '#2ecc71', sleeves: 'long' },
    gloves: { main: '#0a2e19', shade: '#05160c' },
    pants: { kind: 'long', main: '#0a2e19', shade: '#05160c' },
    shoes: { kind: 'boot', main: '#0a2e19', sole: '#2ecc71', accent: '#2ecc71' }
  },
  'boss-ironjaw': {
    skin: SKIN.brown,
    build: { w: 1.22, h: 1.05, arm: 1.2, leg: 1.09, head: 1.04 },
    hair: { style: 'bald', color: '#2b2b2b', band: '#4b5563', bandHi: '#8a94a6' },
    facial: { beard: '#6b7280', shades: true },
    top: { kind: 'jacket', main: '#3b3f4a', shade: '#1f2229', accent: '#c0c6d4', trim: '#c0c6d4', sleeves: 'long' },
    gloves: { main: '#4b5563', shade: '#2b313c' },
    pants: { kind: 'long', main: '#262a33', shade: '#14161b' },
    shoes: { kind: 'boot', main: '#1b1d23', sole: '#000000', accent: '#c0c6d4' },
    chain: '#c0c6d4'
  },
  'boss-wolf': {
    skin: SKIN.tan,
    build: { w: 0.98, h: 1.06, arm: 1, leg: 1.06, head: 1 },
    hair: { style: 'mask', color: '#1e2a5a', hi: '#3f55a8', accent: '#c9d4f0' },
    facial: { eyeGlow: '#7fd0ff' },
    top: { kind: 'gi', main: '#141c3d', shade: '#0a1027', accent: '#7fd0ff', trim: '#7fd0ff', sleeves: 'long' },
    gloves: { main: '#0a1027', shade: '#050817' },
    pants: { kind: 'long', main: '#141c3d', shade: '#0a1027' },
    shoes: { kind: 'boot', main: '#141c3d', sole: '#000000', accent: '#7fd0ff' }
  },
  'boss-chaos': {
    skin: SKIN.metal,
    metal: true,
    build: { w: 1.18, h: 1.07, arm: 1.2, leg: 1.09, head: 1.03 },
    hair: { style: 'helmet', color: '#5a6b3a', hi: '#8ea35c', accent: '#e63946' },
    facial: { eyeGlow: '#ff4d4d' },
    top: { kind: 'armor', main: '#3f4a2a', shade: '#222a15', accent: '#e63946', trim: '#f2c14e', sleeves: 'long' },
    gloves: { main: '#222a15', shade: '#12160b' },
    pants: { kind: 'long', main: '#2b3320', shade: '#151a0e', trim: '#e63946' },
    shoes: { kind: 'boot', main: '#222a15', sole: '#000000', accent: '#e63946' }
  },
  // The boss wave's punk: the same street punk build in its own colours, with
  // a burning red mohawk and black-and-gold gear so it stands apart from the
  // green-haired punks around it.
  'boss-punk': {
    skin: SKIN.tan,
    build: { w: 1.1, h: 1.04, arm: 1.1, leg: 1.06, head: 1.02 },
    hair: { style: 'mohawk', color: '#e11d48', hi: '#fda4af' },
    facial: { shades: true, beard: '#2b1d14' },
    top: { kind: 'vest', main: '#1f2937', shade: '#111827', accent: '#f2c14e', accentShade: '#a87b1f' },
    gloves: { main: '#f2c14e', shade: '#a87b1f' },
    pants: { kind: 'long', main: '#1b1b27', shade: '#0d0d15', trim: '#f2c14e' },
    shoes: { kind: 'boot', main: '#2b1d14', sole: '#f2c14e', accent: '#e11d48' }
  }
};

const THEMES = {};
for (const id of Object.keys(STYLES)) THEMES[id] = buildTheme(STYLES[id]);

// ------------------------------------------------------------------- poses

// Sixteen poses in 64x128 frame pixels, facing right, feet on y = 122-124.
// arm arrays are [shoulder, elbow, wrist]; leg arrays are [hip, knee, ankle, toe].
const POSES = {
  idleA: {
    pelvis: [32, 66], chest: [32, 45], head: [32, 24],
    armB: [[23.5, 42], [18.5, 55], [22, 66]],
    armF: [[40.5, 42], [45, 55], [42, 66]],
    legB: [[27, 67], [23.5, 93], [23.5, 116], [29, 122]],
    legF: [[37, 67], [41, 93], [42, 116], [48, 122]]
  },
  idleB: {
    pelvis: [32, 67], chest: [32, 47], head: [32, 26],
    armB: [[23.5, 44], [19, 57], [22.5, 68]],
    armF: [[40.5, 44], [45, 57], [42.5, 68]],
    legB: [[27, 68], [24, 94], [24, 116], [29, 122]],
    legF: [[37, 68], [41, 94], [42, 116], [48, 122]]
  },
  walkA: {
    pelvis: [32, 65], chest: [34, 44], head: [35, 23],
    armB: [[25, 41], [32, 52], [39, 58]],
    armF: [[42, 42], [37, 54], [34, 66]],
    legB: [[27, 66], [21, 91], [16, 114], [22, 121]],
    legF: [[36, 66], [43, 89], [48, 112], [54, 120]]
  },
  walkB: {
    pelvis: [32, 63], chest: [33, 42], head: [34, 21],
    armB: [[25, 40], [25, 53], [27, 65]],
    armF: [[42, 41], [44, 53], [42, 65]],
    legB: [[27, 64], [31, 87], [25, 104], [30, 109]],
    legF: [[36, 64], [37, 91], [37, 115], [43, 121]]
  },
  walkC: {
    pelvis: [32, 65], chest: [30, 44], head: [29, 23],
    armB: [[24, 41], [18, 53], [15, 65]],
    armF: [[41, 42], [46, 53], [51, 59]],
    legB: [[27, 66], [34, 88], [40, 109], [46, 115]],
    legF: [[36, 66], [31, 91], [25, 113], [31, 120]]
  },
  walkD: {
    pelvis: [32, 63], chest: [31, 42], head: [30, 21],
    armB: [[24, 40], [23, 53], [26, 65]],
    armF: [[41, 41], [43, 53], [41, 65]],
    legB: [[27, 64], [26, 91], [26, 115], [32, 121]],
    legF: [[36, 64], [41, 87], [37, 104], [43, 110]]
  },
  jump: {
    pelvis: [32, 58], chest: [33, 38], head: [34, 17],
    armB: [[25, 36], [19, 29], [14, 24]],
    armF: [[41, 36], [46, 30], [51, 26]],
    legB: [[28, 59], [22, 74], [18, 90], [24, 95]],
    legF: [[36, 59], [43, 72], [40, 90], [46, 94]]
  },
  punchA: {
    pelvis: [31, 66], chest: [30, 45], head: [31, 24],
    armB: [[21, 42], [17, 55], [24, 58]],
    armF: [[39, 42], [44, 52], [40, 60]],
    legB: [[26, 67], [23, 93], [23, 116], [29, 122]],
    legF: [[36, 67], [40, 93], [42, 116], [48, 122]]
  },
  punchB: {
    pelvis: [32, 66], chest: [36, 45], head: [37, 24],
    armB: [[26, 43], [22, 55], [27, 60]],
    armF: [[44, 42], [50, 43], [57, 44]],
    legB: [[27, 67], [22, 92], [20, 115], [26, 121]],
    legF: [[37, 67], [42, 92], [45, 115], [51, 121]]
  },
  kickA: {
    pelvis: [31, 66], chest: [31, 45], head: [32, 24],
    armB: [[22, 42], [17, 53], [20, 63]],
    armF: [[40, 42], [44, 52], [40, 61]],
    legB: [[27, 67], [26, 93], [26, 116], [32, 122]],
    legF: [[36, 66], [45, 76], [39, 88], [45, 92]]
  },
  kickB: {
    pelvis: [30, 65], chest: [28, 44], head: [29, 23],
    armB: [[20, 41], [14, 46], [9, 50]],
    armF: [[37, 41], [42, 50], [37, 58]],
    legB: [[26, 66], [24, 92], [24, 115], [30, 121]],
    legF: [[35, 65], [44, 68], [53, 70], [58, 71]]
  },
  flyA: {
    pelvis: [30, 56], chest: [27, 37], head: [26, 17],
    armB: [[19, 35], [13, 38], [8, 41]],
    armF: [[34, 35], [39, 42], [35, 49]],
    legF: [[35, 56], [44, 59], [52, 63], [58, 65]],
    legB: [[27, 58], [22, 72], [26, 86], [32, 90]]
  },
  flyB: {
    pelvis: [30, 57], chest: [27, 38], head: [26, 18],
    armB: [[19, 36], [13, 39], [8, 42]],
    armF: [[34, 36], [39, 43], [35, 50]],
    legF: [[35, 57], [44, 61], [52, 66], [58, 68]],
    legB: [[27, 59], [23, 74], [28, 88], [34, 92]]
  },
  specialA: {
    pelvis: [32, 68], chest: [32, 49], head: [32, 28],
    armB: [[23, 46], [16, 50], [12, 58]],
    armF: [[41, 46], [46, 52], [48, 60]],
    legB: [[26, 69], [20, 94], [19, 116], [25, 122]],
    legF: [[38, 69], [44, 94], [46, 116], [52, 122]]
  },
  specialB: {
    pelvis: [32, 66], chest: [32, 45], head: [32, 24],
    armB: [[23, 42], [14, 40], [6, 38]],
    armF: [[41, 42], [50, 40], [58, 38]],
    legB: [[26, 67], [20, 93], [18, 115], [24, 121]],
    legF: [[38, 67], [44, 93], [47, 115], [53, 121]],
    energy: true
  },
  hurt: {
    pelvis: [30, 67], chest: [27, 46], head: [25, 26],
    armB: [[19, 44], [13, 40], [9, 36]],
    armF: [[35, 44], [40, 40], [44, 36]],
    legB: [[25, 68], [21, 93], [19, 115], [25, 121]],
    legF: [[35, 68], [40, 92], [43, 113], [49, 119]]
  }
};

const SLOT_POSES = [
  'idleA', 'idleB', 'walkA', 'walkB', 'walkC', 'walkD', 'jump',
  'punchA', 'punchB', 'kickA', 'kickB', 'flyA', 'flyB',
  'specialA', 'specialB', 'hurt'
];

// --------------------------------------------------------- drawing helpers

function rr(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function fillStroke(ctx, fill, stroke, lineWidth) {
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth || 1;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
}

function hGrad(ctx, x0, x1, c0, c1) {
  const g = ctx.createLinearGradient(x0, 0, x1, 0);
  g.addColorStop(0, c0);
  g.addColorStop(1, c1);
  return g;
}

function vGrad(ctx, y0, y1, c0, c1, c2) {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, c0);
  if (c2) {
    g.addColorStop(0.55, c1);
    g.addColorStop(1, c2);
  } else {
    g.addColorStop(1, c1);
  }
  return g;
}

function seg(ctx, a, b, width, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(a[0], a[1]);
  ctx.lineTo(b[0], b[1]);
  ctx.stroke();
}

function offsetPts(pts, dx, dy) {
  return pts.map((p) => [p[0] + dx, p[1] + dy]);
}

function drawLimb(ctx, pts, widths, base, shade, hi, line, outline = 1.15) {
  for (let i = 0; i < pts.length - 1; i++) {
    seg(ctx, pts[i], pts[i + 1], (widths[i] + widths[i + 1]) / 2 + outline * 2, line);
  }
  for (let i = 0; i < pts.length - 1; i++) {
    seg(ctx, pts[i], pts[i + 1], (widths[i] + widths[i + 1]) / 2, base);
  }
  const shaded = offsetPts(pts, 0.45, 0.4);
  for (let i = 0; i < shaded.length - 1; i++) {
    seg(ctx, shaded[i], shaded[i + 1], ((widths[i] + widths[i + 1]) / 2) * 0.4, shade);
  }
  const lit = offsetPts(pts, -0.5, -0.45);
  for (let i = 0; i < lit.length - 1; i++) {
    seg(ctx, lit[i], lit[i + 1], Math.max(0.5, ((widths[i] + widths[i + 1]) / 2) * 0.2), hi);
  }
}

// ------------------------------------------------------------------ torso

function torsoPath(ctx, chest, pelvis, w) {
  const sw = 10.2 * w;
  const ww = 6.6 * w;
  const hw = 8.8 * w;
  const cx = chest[0];
  const cy = chest[1];
  const px = pelvis[0];
  const py = pelvis[1];
  ctx.beginPath();
  ctx.moveTo(cx - sw, cy + 1.5);
  ctx.bezierCurveTo(cx - sw, cy - 2.5, cx - sw * 0.55, cy - 4.6, cx, cy - 4.2);
  ctx.bezierCurveTo(cx + sw * 0.55, cy - 4.6, cx + sw, cy - 2.5, cx + sw, cy + 1.5);
  ctx.bezierCurveTo(cx + sw * 0.96, cy + (py - cy) * 0.45, px + ww * 1.05, py - (py - cy) * 0.35, px + ww, py - 1.5);
  ctx.bezierCurveTo(px + ww + 0.6, py + 1.5, px + hw, py + 2.4, px + hw, py + 5.4);
  ctx.bezierCurveTo(px + hw * 0.5, py + 7.6, px - hw * 0.5, py + 7.6, px - hw, py + 5.4);
  ctx.bezierCurveTo(px - hw, py + 2.4, px - ww - 0.6, py + 1.5, px - ww, py - 1.5);
  ctx.bezierCurveTo(px - ww * 1.05, py - (py - cy) * 0.35, cx - sw * 0.96, cy + (py - cy) * 0.45, cx - sw, cy + 1.5);
  ctx.closePath();
}

function drawBelt(ctx, theme, pelvis, w) {
  const hw = 8.6 * w;
  const px = pelvis[0];
  const py = pelvis[1] + 2.4;
  const pants = theme.pants;
  const top = theme.top;
  rr(ctx, px - hw, py - 1.8, hw * 2, 4.2, 1.3);
  fillStroke(ctx, '#241d2c', theme.line, 0.9);
  const buckle = (pants && pants.trim) || (top && top.accent) || '#f2c14e';
  rr(ctx, px - 1.7, py - 2.1, 3.4, 4.1, 0.9);
  fillStroke(ctx, buckle, theme.line, 0.7);
  ctx.fillStyle = lighten(buckle, 0.45);
  ctx.fillRect(px - 0.8, py - 1.2, 1.6, 1);
}

function drawTorso(ctx, theme, pose, w) {
  const chest = pose.chest;
  const pelvis = pose.pelvis;
  const top = theme.top;
  const cx = chest[0];
  const cy = chest[1];
  const px = pelvis[0];
  const py = pelvis[1];
  const sw = 10.2 * w;
  const line = theme.line;
  const kind = top.kind;

  torsoPath(ctx, chest, pelvis, w);
  ctx.save();
  ctx.clip();

  if (kind === 'bare') {
    ctx.fillStyle = vGrad(ctx, cy - 5, py + 6, theme.skin.hi, theme.skin.base, theme.skin.shade);
    ctx.fillRect(cx - sw - 2, cy - 6, sw * 2 + 4, py - cy + 16);
    ctx.strokeStyle = theme.skin.shade;
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(px - 3.5, cy + 4);
    ctx.quadraticCurveTo(px - 2, cy + 8, px - 0.5, cy + 8.5);
    ctx.moveTo(px + 3.5, cy + 4);
    ctx.quadraticCurveTo(px + 2, cy + 8, px + 0.5, cy + 8.5);
    ctx.moveTo(px, cy + 10);
    ctx.lineTo(px, py - 2);
    ctx.moveTo(px - 2.6, cy + 15);
    ctx.lineTo(px + 2.6, cy + 15);
    ctx.stroke();
    ctx.strokeStyle = top.main;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(cx - sw * 0.62, cy - 4);
    ctx.lineTo(px + 2, py + 4);
    ctx.moveTo(cx + sw * 0.62, cy - 4);
    ctx.lineTo(px - 2, py + 4);
    ctx.stroke();
    ctx.strokeStyle = top.shade;
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(cx - sw * 0.62, cy - 4);
    ctx.lineTo(px + 2, py + 4);
    ctx.moveTo(cx + sw * 0.62, cy - 4);
    ctx.lineTo(px - 2, py + 4);
    ctx.stroke();
    rr(ctx, px - 9.6 * w, py - 3.4, 19.2 * w, 7.6, 2);
    fillStroke(
      ctx,
      vGrad(ctx, py - 4, py + 5, lighten(top.accent, 0.4), top.accent, top.accentShade),
      line,
      0.9
    );
    rr(ctx, px - 3.6, py - 2.6, 7.2, 6, 1.4);
    fillStroke(ctx, top.trim, line, 0.7);
    ctx.fillStyle = top.accent;
    ctx.beginPath();
    ctx.arc(px, py + 0.4, 1.5, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = vGrad(ctx, cy - 5, py + 6, top.hi, top.main, top.shade);
    ctx.fillRect(cx - sw - 2, cy - 6, sw * 2 + 4, py - cy + 16);

    if (kind === 'vest') {
      ctx.fillStyle = vGrad(
        ctx,
        cy - 5,
        py + 6,
        top.accentHi || lighten(top.accent, 0.25),
        top.accent,
        top.accentShade
      );
      ctx.fillRect(cx - sw - 2, cy - 6, sw * 2 + 4, py - cy + 16);
      ctx.beginPath();
      ctx.moveTo(cx - 2.2, cy - 4.4);
      ctx.lineTo(cx + 2.2, cy - 4.4);
      ctx.lineTo(px + 3.4, py + 7);
      ctx.lineTo(px - 3.4, py + 7);
      ctx.closePath();
      ctx.fillStyle = vGrad(ctx, cy - 4, py + 6, top.hi, top.main, top.shade);
      ctx.fill();
      ctx.strokeStyle = top.trim || darken(top.accent, 0.5);
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(cx - 2.2, cy - 4.4);
      ctx.lineTo(px - 3.4, py + 7);
      ctx.moveTo(cx + 2.2, cy - 4.4);
      ctx.lineTo(px + 3.4, py + 7);
      ctx.stroke();
    } else if (kind === 'jacket' || kind === 'coat') {
      ctx.fillStyle = top.accent || theme.skin.base;
      ctx.beginPath();
      ctx.moveTo(cx - 4.4 * w, cy - 4.2);
      ctx.lineTo(cx + 4.4 * w, cy - 4.2);
      ctx.lineTo(cx + 1.6, cy + 8);
      ctx.closePath();
      ctx.fill();
      if (top.accent && kind === 'jacket') {
        ctx.fillStyle = lighten(top.main, 0.16);
        ctx.beginPath();
        ctx.moveTo(cx - 4.8 * w, cy - 4.2);
        ctx.lineTo(cx - 1.2, cy - 4.2);
        ctx.lineTo(cx - 2.4, cy + 7);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(cx + 4.8 * w, cy - 4.2);
        ctx.lineTo(cx + 1.2, cy - 4.2);
        ctx.lineTo(cx + 2.4, cy + 7);
        ctx.closePath();
        ctx.fill();
      }
      ctx.strokeStyle = top.trim || top.shade;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(px, cy + 3);
      ctx.lineTo(px, py + 6);
      ctx.stroke();
      if (kind === 'coat') {
        ctx.fillStyle = top.accent;
        ctx.beginPath();
        ctx.moveTo(cx - 5.2 * w, cy - 4.4);
        ctx.lineTo(cx - 6.4 * w, cy - 8);
        ctx.lineTo(cx - 2.6, cy - 3.6);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(cx + 5.2 * w, cy - 4.4);
        ctx.lineTo(cx + 6.4 * w, cy - 8);
        ctx.lineTo(cx + 2.6, cy - 3.6);
        ctx.closePath();
        ctx.fill();
      }
      rr(ctx, px - 9.2 * w, py - 2.4, 18.4 * w, 3.6, 1.2);
      ctx.fillStyle = top.shade;
      ctx.fill();
    } else if (kind === 'suit') {
      ctx.fillStyle = top.accent;
      ctx.beginPath();
      ctx.moveTo(cx - 4.6 * w, cy - 4.3);
      ctx.lineTo(cx + 4.6 * w, cy - 4.3);
      ctx.lineTo(cx, cy + 12);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = top.trim;
      ctx.beginPath();
      ctx.moveTo(cx - 1.2, cy - 3.6);
      ctx.lineTo(cx + 1.2, cy - 3.6);
      ctx.lineTo(cx + 1.7, cy + 9);
      ctx.lineTo(cx, cy + 11.4);
      ctx.lineTo(cx - 1.7, cy + 9);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = lighten(top.main, 0.22);
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(cx - 5.4 * w, cy - 3.8);
      ctx.lineTo(cx - 2.8, cy + 6);
      ctx.moveTo(cx + 5.4 * w, cy - 3.8);
      ctx.lineTo(cx + 2.8, cy + 6);
      ctx.stroke();
      ctx.fillStyle = top.hi;
      ctx.beginPath();
      ctx.arc(px, cy + 15, 0.9, 0, Math.PI * 2);
      ctx.fill();
    } else if (kind === 'tank') {
      ctx.fillStyle = vGrad(ctx, cy - 5, cy + 14, theme.skin.hi, theme.skin.base, theme.skin.shade);
      ctx.fillRect(cx - sw - 2, cy - 6, sw * 2 + 4, 26);
      ctx.beginPath();
      ctx.moveTo(cx - sw - 2, cy + 7);
      ctx.quadraticCurveTo(cx - 3.4, cy + 6, cx - 1.8, cy + 1);
      ctx.lineTo(cx + 1.8, cy + 1);
      ctx.quadraticCurveTo(cx + 3.4, cy + 6, cx + sw + 2, cy + 7);
      ctx.lineTo(cx + sw + 2, py + 8);
      ctx.lineTo(cx - sw - 2, py + 8);
      ctx.closePath();
      ctx.fillStyle = vGrad(ctx, cy + 1, py + 6, top.hi, top.main, top.shade);
      ctx.fill();
      ctx.strokeStyle = top.accent || top.shade;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx - sw - 1, cy + 7);
      ctx.quadraticCurveTo(cx - 3.4, cy + 6, cx - 1.8, cy + 1);
      ctx.lineTo(cx + 1.8, cy + 1);
      ctx.quadraticCurveTo(cx + 3.4, cy + 6, cx + sw + 1, cy + 7);
      ctx.stroke();
    } else if (kind === 'hoodie') {
      ctx.beginPath();
      ctx.ellipse(px, py + 2.4, 5.6, 4.2, 0, 0, Math.PI * 2);
      ctx.fillStyle = top.shade;
      ctx.fill();
      rr(ctx, px - 6.4 * w, py - 3.4, 12.8 * w, 4.6, 1.4);
      ctx.fillStyle = darken(top.shade, 0.16);
      ctx.fill();
      ctx.strokeStyle = top.accent || '#ffffff';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(cx - 1.6, cy - 3.4);
      ctx.lineTo(cx - 1.8, cy + 4.6);
      ctx.moveTo(cx + 1.6, cy - 3.4);
      ctx.lineTo(cx + 1.8, cy + 4.6);
      ctx.stroke();
    } else if (kind === 'gi') {
      ctx.strokeStyle = top.trim || top.hi;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(cx - 4.6 * w, cy - 4.4);
      ctx.lineTo(px + 2.4, py - 3);
      ctx.moveTo(cx + 4.6 * w, cy - 4.4);
      ctx.lineTo(px - 2.4, py - 2);
      ctx.stroke();
      rr(ctx, px - 9 * w, py - 4.4, 18 * w, 5.2, 1.3);
      fillStroke(ctx, top.accent, line, 0.8);
      ctx.strokeStyle = top.accent;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(px + 1, py);
      ctx.lineTo(px + 3.6, py + 7.4);
      ctx.moveTo(px - 0.6, py + 0.4);
      ctx.lineTo(px - 2.4, py + 7);
      ctx.stroke();
    } else if (kind === 'jersey') {
      ctx.fillStyle = top.trim || top.accent;
      ctx.beginPath();
      ctx.moveTo(cx - 4.4 * w, cy - 4.2);
      ctx.lineTo(cx + 4.4 * w, cy - 4.2);
      ctx.lineTo(cx + 1.6, cy + 3.6);
      ctx.lineTo(cx - 1.6, cy + 3.6);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = top.accent;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx - sw, cy + 9);
      ctx.lineTo(cx + sw, cy + 9);
      ctx.stroke();
      rr(ctx, px - 8.2 * w, py - 2.6, 16.4 * w, 3.2, 1);
      ctx.fillStyle = top.accent;
      ctx.fill();
    } else if (kind === 'armor') {
      ctx.fillStyle = hGrad(ctx, cx - sw, cx + sw, lighten(top.main, 0.28), top.shade);
      ctx.fillRect(cx - sw - 2, cy - 6, sw * 2 + 4, py - cy + 16);
      ctx.strokeStyle = top.accentShade;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(cx - sw, cy + 6);
      ctx.lineTo(cx + sw, cy + 6);
      ctx.moveTo(px, cy - 2);
      ctx.lineTo(px, py + 5);
      ctx.stroke();
      ctx.fillStyle = top.accent;
      ctx.beginPath();
      ctx.arc(px, cy + 11, 2.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = lighten(top.accent, 0.5);
      ctx.beginPath();
      ctx.arc(px - 0.7, cy + 10.2, 0.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = top.trim;
      for (const dx of [-8, 8]) {
        ctx.beginPath();
        ctx.arc(cx + dx * w, cy - 0.8, 0.7, 0, Math.PI * 2);
        ctx.fill();
      }
      rr(ctx, px - 9 * w, py - 3, 18 * w, 3.4, 1.1);
      ctx.fillStyle = top.trim;
      ctx.fill();
    } else {
      ctx.strokeStyle = top.accent || top.shade;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(cx, cy - 4.2, 3.6, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
      ctx.fillStyle = top.shade;
      ctx.fillRect(px - 9 * w, py + 3.6, 18 * w, 1.2);
    }

    const shadeGrad = ctx.createLinearGradient(cx - sw, cy, cx + sw, cy + 12);
    shadeGrad.addColorStop(0, 'rgba(0,0,0,0)');
    shadeGrad.addColorStop(0.62, 'rgba(0,0,0,0)');
    shadeGrad.addColorStop(1, 'rgba(0,0,0,0.28)');
    ctx.fillStyle = shadeGrad;
    ctx.fillRect(cx - sw - 2, cy - 6, sw * 2 + 4, py - cy + 16);
  }

  ctx.restore();

  torsoPath(ctx, chest, pelvis, w);
  ctx.strokeStyle = line;
  ctx.lineWidth = 1.15;
  ctx.lineJoin = 'round';
  ctx.stroke();

  if (kind !== 'bare' && kind !== 'gi') {
    drawBelt(ctx, theme, pelvis, w);
  }

  if (theme.chain) {
    ctx.strokeStyle = theme.chain;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(cx, cy - 2.6, 4.4 * w, 0.1 * Math.PI, 0.9 * Math.PI);
    ctx.stroke();
    ctx.fillStyle = lighten(theme.chain, 0.5);
    ctx.beginPath();
    ctx.arc(cx, cy - 2.6 + 4.4 * w, 1, 0, Math.PI * 2);
    ctx.fill();
  }

  if (kind === 'coat') {
    ctx.beginPath();
    ctx.moveTo(px - 9 * w, py + 3);
    ctx.lineTo(px - 10.4 * w, py + 15);
    ctx.lineTo(px - 2, py + 12.4);
    ctx.lineTo(px - 1.4, py + 4);
    ctx.closePath();
    fillStroke(ctx, vGrad(ctx, py + 2, py + 15, top.main, top.shade), line, 1);
    ctx.beginPath();
    ctx.moveTo(px + 9 * w, py + 3);
    ctx.lineTo(px + 10.4 * w, py + 15);
    ctx.lineTo(px + 2, py + 12.4);
    ctx.lineTo(px + 1.4, py + 4);
    ctx.closePath();
    fillStroke(ctx, vGrad(ctx, py + 2, py + 15, top.main, top.shade), line, 1);
  }
}

// ------------------------------------------------------------------- head

function headPath(ctx, hx, hy, rx, ry) {
  ctx.beginPath();
  ctx.moveTo(hx - rx * 0.92, hy - ry * 0.15);
  ctx.bezierCurveTo(hx - rx * 0.95, hy - ry * 0.72, hx - rx * 0.35, hy - ry * 1.02, hx + rx * 0.22, hy - ry * 1.02);
  ctx.bezierCurveTo(hx + rx * 0.72, hy - ry * 1.0, hx + rx * 0.98, hy - ry * 0.62, hx + rx * 1.0, hy - ry * 0.22);
  ctx.lineTo(hx + rx * 1.02, hy - ry * 0.02);
  ctx.lineTo(hx + rx * 1.2, hy + ry * 0.2);
  ctx.lineTo(hx + rx * 0.98, hy + ry * 0.34);
  ctx.quadraticCurveTo(hx + rx * 1.0, hy + ry * 0.5, hx + rx * 0.86, hy + ry * 0.62);
  ctx.quadraticCurveTo(hx + rx * 0.8, hy + ry * 0.9, hx + rx * 0.42, hy + ry * 0.98);
  ctx.bezierCurveTo(hx + rx * 0.05, hy + ry * 1.02, hx - rx * 0.55, hy + ry * 0.9, hx - rx * 0.82, hy + ry * 0.55);
  ctx.bezierCurveTo(hx - rx * 0.98, hy + ry * 0.25, hx - rx * 0.96, hy + ry * 0.02, hx - rx * 0.92, hy - ry * 0.15);
  ctx.closePath();
}

function drawHairBack(ctx, theme, hx, hy, rx, ry) {
  const hair = theme.hair;
  const hc = hair.color;
  const hh = hair.hi;
  const hs = hair.shade;
  const line = theme.line;

  if (hair.style === 'ponytail') {
    ctx.beginPath();
    ctx.moveTo(hx - rx * 0.8, hy - ry * 0.52);
    ctx.bezierCurveTo(hx - rx * 1.7, hy - ry * 0.95, hx - rx * 2.5, hy - ry * 0.5, hx - rx * 2.25, hy + ry * 0.25);
    ctx.bezierCurveTo(hx - rx * 2.05, hy + ry * 0.75, hx - rx * 1.55, hy + ry * 0.5, hx - rx * 1.35, hy + ry * 0.1);
    ctx.bezierCurveTo(hx - rx * 1.25, hy - ry * 0.15, hx - rx * 1.05, hy - ry * 0.3, hx - rx * 0.8, hy - ry * 0.34);
    ctx.closePath();
    fillStroke(ctx, vGrad(ctx, hy - ry, hy + ry * 0.7, hh, hc, hs), line, 1.05);
    rr(ctx, hx - rx * 1.22, hy - ry * 0.62, 3.2, 4.2, 1.2);
    fillStroke(ctx, hair.tie || hair.band || hc, line, 0.8);
  } else if (hair.style === 'afro') {
    ctx.fillStyle = hc;
    ctx.strokeStyle = line;
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    const puffs = [
      [-0.55, -0.75, 0.66], [-1.15, -0.25, 0.55], [-0.95, 0.35, 0.5],
      [-0.2, -1.08, 0.56], [0.42, -0.95, 0.46], [-0.5, -0.1, 0.72]
    ];
    for (const [ox, oy, r] of puffs) {
      ctx.moveTo(hx + rx * (ox + r), hy + ry * oy);
      ctx.arc(hx + rx * ox, hy + ry * oy, rx * r, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = hh;
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.arc(hx - rx * 0.5, hy - ry * 0.85, rx * 0.28, 0, Math.PI * 2);
    ctx.arc(hx - rx * 1.05, hy - ry * 0.4, rx * 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  } else if (hair.style === 'mask' && hair.accent) {
    // Wolf ears on the hood (NIGHT WOLF).
    ctx.fillStyle = hair.color;
    ctx.strokeStyle = line;
    ctx.lineWidth = 1;
    for (const side of [-0.45, 0.45]) {
      ctx.beginPath();
      ctx.moveTo(hx + rx * side - rx * 0.28, hy - ry * 0.72);
      ctx.lineTo(hx + rx * side, hy - ry * 1.55);
      ctx.lineTo(hx + rx * side + rx * 0.3, hy - ry * 0.72);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = hair.accent;
      ctx.beginPath();
      ctx.moveTo(hx + rx * side - rx * 0.12, hy - ry * 0.8);
      ctx.lineTo(hx + rx * side, hy - ry * 1.3);
      ctx.lineTo(hx + rx * side + rx * 0.12, hy - ry * 0.8);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = hair.color;
    }
  } else if (hair.style === 'hood') {
    ctx.beginPath();
    ctx.arc(hx - rx * 0.15, hy - ry * 0.1, rx * 1.32, 0, Math.PI * 2);
    fillStroke(ctx, vGrad(ctx, hy - ry * 1.4, hy + ry * 1.1, lighten(theme.top.main, 0.1), theme.top.shade), line, 1.1);
  }
}

function drawHairFront(ctx, theme, hx, hy, rx, ry) {
  const hair = theme.hair;
  const hc = hair.color;
  const hh = hair.hi;
  const hs = hair.shade;
  const line = theme.line;
  const st = hair.style;

  if (st === 'spiky' || st === 'short' || st === 'ponytail' || st === 'topknot') {
    ctx.beginPath();
    ctx.moveTo(hx - rx * 0.98, hy + ry * 0.08);
    ctx.bezierCurveTo(hx - rx * 1.02, hy - ry * 0.78, hx - rx * 0.3, hy - ry * 1.12, hx + rx * 0.3, hy - ry * 1.1);
    ctx.bezierCurveTo(hx + rx * 0.82, hy - ry * 1.06, hx + rx * 1.02, hy - ry * 0.66, hx + rx * 0.98, hy - ry * 0.34);
    ctx.quadraticCurveTo(hx + rx * 0.5, hy - ry * 0.62, hx + rx * 0.08, hy - ry * 0.42);
    ctx.quadraticCurveTo(hx - rx * 0.42, hy - ry * 0.25, hx - rx * 0.82, hy + ry * 0.12);
    ctx.closePath();
    fillStroke(ctx, vGrad(ctx, hy - ry * 1.1, hy + ry * 0.1, hh, hc, hs), line, 1.05);

    if (st === 'spiky') {
      const spikes = [
        [-0.62, -0.94, -0.92, -1.5, -0.3, -1.02],
        [-0.18, -1.02, -0.28, -1.62, 0.2, -1.04],
        [0.34, -1.0, 0.52, -1.52, 0.72, -0.88],
        [0.74, -0.82, 1.06, -1.18, 0.94, -0.62]
      ];
      ctx.fillStyle = hc;
      ctx.strokeStyle = line;
      ctx.lineWidth = 0.95;
      for (const [ax, ay, bx, by, cx2, cy2] of spikes) {
        ctx.beginPath();
        ctx.moveTo(hx + rx * ax, hy + ry * ay);
        ctx.lineTo(hx + rx * bx, hy + ry * by);
        ctx.lineTo(hx + rx * cx2, hy + ry * cy2);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = hh;
        ctx.lineWidth = 0.6;
        ctx.beginPath();
        ctx.moveTo(hx + rx * (ax * 0.6 + bx * 0.4), hy + ry * (ay * 0.6 + by * 0.4));
        ctx.lineTo(hx + rx * bx * 0.9, hy + ry * by * 0.9);
        ctx.stroke();
        ctx.strokeStyle = line;
        ctx.lineWidth = 0.95;
      }
    } else if (st === 'topknot') {
      ctx.beginPath();
      ctx.arc(hx - rx * 0.22, hy - ry * 1.22, rx * 0.44, 0, Math.PI * 2);
      fillStroke(ctx, vGrad(ctx, hy - ry * 1.7, hy - ry * 0.8, hh, hc, hs), line, 1);
      rr(ctx, hx - rx * 0.42, hy - ry * 1.02, rx * 0.42, 2.6, 1);
      fillStroke(ctx, hair.tie || hair.band || hc, line, 0.7);
    }
  } else if (st === 'mohawk') {
    ctx.fillStyle = hs;
    ctx.globalAlpha = 0.28;
    ctx.beginPath();
    ctx.ellipse(hx - rx * 0.15, hy - ry * 0.5, rx * 0.9, ry * 0.55, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    ctx.beginPath();
    ctx.moveTo(hx + rx * 0.92, hy - ry * 0.42);
    ctx.lineTo(hx + rx * 0.78, hy - ry * 1.12);
    ctx.lineTo(hx + rx * 0.42, hy - ry * 0.9);
    ctx.lineTo(hx + rx * 0.24, hy - ry * 1.68);
    ctx.lineTo(hx - rx * 0.08, hy - ry * 1.02);
    ctx.lineTo(hx - rx * 0.42, hy - ry * 1.58);
    ctx.lineTo(hx - rx * 0.6, hy - ry * 0.92);
    ctx.lineTo(hx - rx * 0.96, hy - ry * 1.16);
    ctx.lineTo(hx - rx * 0.88, hy - ry * 0.34);
    ctx.quadraticCurveTo(hx - rx * 0.2, hy - ry * 0.78, hx + rx * 0.92, hy - ry * 0.42);
    ctx.closePath();
    fillStroke(ctx, vGrad(ctx, hy - ry * 1.6, hy - ry * 0.3, hh, hc, hs), line, 1.05);
    ctx.strokeStyle = hh;
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(hx + rx * 0.22, hy - ry * 1.45);
    ctx.lineTo(hx + rx * 0.12, hy - ry * 0.8);
    ctx.moveTo(hx - rx * 0.4, hy - ry * 1.36);
    ctx.lineTo(hx - rx * 0.44, hy - ry * 0.78);
    ctx.stroke();
  } else if (st === 'cap') {
    ctx.fillStyle = hc;
    ctx.beginPath();
    ctx.ellipse(hx - rx * 0.62, hy - ry * 0.2, rx * 0.34, ry * 0.42, 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(hx - rx * 0.96, hy - ry * 0.38);
    ctx.bezierCurveTo(hx - rx * 0.96, hy - ry * 1.12, hx - rx * 0.25, hy - ry * 1.34, hx + rx * 0.3, hy - ry * 1.28);
    ctx.bezierCurveTo(hx + rx * 0.8, hy - ry * 1.24, hx + rx * 1.0, hy - ry * 0.86, hx + rx * 0.98, hy - ry * 0.46);
    ctx.closePath();
    fillStroke(ctx, vGrad(ctx, hy - ry * 1.3, hy - ry * 0.4, hh, hc, hs), line, 1.05);
    ctx.strokeStyle = theme.top.accent || hs;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(hx - rx * 0.5, hy - ry * 0.72);
    ctx.quadraticCurveTo(hx - rx * 0.1, hy - ry * 1.0, hx + rx * 0.3, hy - ry * 0.84);
    ctx.stroke();
    ctx.fillStyle = hh;
    ctx.beginPath();
    ctx.arc(hx + rx * 0.16, hy - ry * 1.24, 0.9, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(hx + rx * 0.3, hy - ry * 0.62);
    ctx.quadraticCurveTo(hx + rx * 1.4, hy - ry * 0.7, hx + rx * 1.72, hy - ry * 0.4);
    ctx.quadraticCurveTo(hx + rx * 1.2, hy - ry * 0.36, hx + rx * 0.42, hy - ry * 0.42);
    ctx.closePath();
    fillStroke(ctx, hGrad(ctx, hx + rx * 0.3, hx + rx * 1.72, hc, hs), line, 1);
  } else if (st === 'beanie') {
    ctx.beginPath();
    ctx.moveTo(hx - rx * 0.98, hy - ry * 0.3);
    ctx.bezierCurveTo(hx - rx * 1.0, hy - ry * 1.15, hx - rx * 0.3, hy - ry * 1.42, hx + rx * 0.22, hy - ry * 1.4);
    ctx.bezierCurveTo(hx + rx * 0.82, hy - ry * 1.36, hx + rx * 1.02, hy - ry * 0.86, hx + rx * 0.98, hy - ry * 0.34);
    ctx.closePath();
    fillStroke(ctx, vGrad(ctx, hy - ry * 1.4, hy - ry * 0.3, hh, hc, hs), line, 1.05);
    rr(ctx, hx - rx * 1.0, hy - ry * 0.56, rx * 1.98, ry * 0.36, 1.4);
    fillStroke(ctx, vGrad(ctx, hy - ry * 0.56, hy - ry * 0.2, lighten(hc, 0.14), hs), line, 1);
    ctx.strokeStyle = hs;
    ctx.lineWidth = 0.6;
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath();
      ctx.moveTo(hx + i * rx * 0.34, hy - ry * 0.52);
      ctx.lineTo(hx + i * rx * 0.34, hy - ry * 0.24);
      ctx.stroke();
    }
  } else if (st === 'flat') {
    ctx.beginPath();
    ctx.moveTo(hx - rx * 0.98, hy - ry * 0.4);
    ctx.lineTo(hx - rx * 0.94, hy - ry * 1.26);
    ctx.quadraticCurveTo(hx - rx * 0.05, hy - ry * 1.38, hx + rx * 0.86, hy - ry * 1.22);
    ctx.lineTo(hx + rx * 0.95, hy - ry * 0.46);
    ctx.quadraticCurveTo(hx + rx * 0.4, hy - ry * 0.66, hx - rx * 0.2, hy - ry * 0.52);
    ctx.closePath();
    fillStroke(ctx, vGrad(ctx, hy - ry * 1.36, hy - ry * 0.4, hh, hc, hs), line, 1.05);
    ctx.strokeStyle = hh;
    ctx.lineWidth = 0.55;
    ctx.beginPath();
    ctx.moveTo(hx - rx * 0.7, hy - ry * 1.14);
    ctx.lineTo(hx + rx * 0.66, hy - ry * 1.1);
    ctx.stroke();
  } else if (st === 'fedora') {
    ctx.beginPath();
    ctx.ellipse(hx - rx * 0.05, hy - ry * 0.5, rx * 1.62, ry * 0.2, -0.03, 0, Math.PI * 2);
    fillStroke(ctx, hGrad(ctx, hx - rx * 1.6, hx + rx * 1.6, hc, hs), line, 1.05);
    ctx.beginPath();
    ctx.moveTo(hx - rx * 0.86, hy - ry * 0.58);
    ctx.quadraticCurveTo(hx - rx * 0.8, hy - ry * 1.42, hx - rx * 0.3, hy - ry * 1.5);
    ctx.quadraticCurveTo(hx + rx * 0.36, hy - ry * 1.56, hx + rx * 0.56, hy - ry * 1.36);
    ctx.lineTo(hx + rx * 0.86, hy - ry * 0.6);
    ctx.closePath();
    fillStroke(ctx, vGrad(ctx, hy - ry * 1.5, hy - ry * 0.55, hh, hc, hs), line, 1.05);
    rr(ctx, hx - rx * 0.82, hy - ry * 0.8, rx * 1.66, ry * 0.26, 0.8);
    ctx.fillStyle = hair.band || '#e63946';
    ctx.fill();
  } else if (st === 'helmet') {
    ctx.beginPath();
    ctx.moveTo(hx - rx * 1.0, hy + ry * 0.08);
    ctx.bezierCurveTo(hx - rx * 1.06, hy - ry * 0.9, hx - rx * 0.4, hy - ry * 1.3, hx + rx * 0.24, hy - ry * 1.28);
    ctx.bezierCurveTo(hx + rx * 0.86, hy - ry * 1.26, hx + rx * 1.06, hy - ry * 0.74, hx + rx * 1.02, hy - ry * 0.2);
    ctx.lineTo(hx + rx * 0.96, hy + ry * 0.16);
    ctx.quadraticCurveTo(hx + rx * 0.36, hy - ry * 0.46, hx - rx * 0.24, hy - ry * 0.3);
    ctx.quadraticCurveTo(hx - rx * 0.66, hy - ry * 0.14, hx - rx * 0.92, hy + ry * 0.14);
    ctx.closePath();
    fillStroke(ctx, hGrad(ctx, hx - rx, hx + rx, hh, hc), line, 1.1);
    ctx.strokeStyle = theme.hair.accent || hs;
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.moveTo(hx - rx * 0.12, hy - ry * 1.26);
    ctx.quadraticCurveTo(hx + rx * 0.02, hy - ry * 0.7, hx + rx * 0.12, hy - ry * 0.36);
    ctx.stroke();
    rr(ctx, hx - rx * 0.72, hy - ry * 0.04, rx * 1.24, ry * 0.2, 0.8);
    ctx.fillStyle = '#0b1220';
    ctx.fill();
    ctx.fillStyle = theme.facial.eyeGlow || '#ff5f6d';
    ctx.fillRect(hx + rx * 0.04, hy + ry * 0.01, rx * 0.34, ry * 0.11);
  } else if (st === 'mask') {
    ctx.beginPath();
    ctx.moveTo(hx - rx * 1.0, hy - ry * 0.08);
    ctx.bezierCurveTo(hx - rx * 1.0, hy - ry * 0.9, hx - rx * 0.32, hy - ry * 1.16, hx + rx * 0.24, hy - ry * 1.14);
    ctx.bezierCurveTo(hx + rx * 0.78, hy - ry * 1.1, hx + rx * 1.0, hy - ry * 0.66, hx + rx * 0.98, hy - ry * 0.34);
    ctx.quadraticCurveTo(hx + rx * 0.44, hy - ry * 0.56, hx - rx * 0.04, hy - ry * 0.42);
    ctx.quadraticCurveTo(hx - rx * 0.56, hy - ry * 0.24, hx - rx * 0.94, hy + ry * 0.06);
    ctx.closePath();
    fillStroke(ctx, vGrad(ctx, hy - ry * 1.14, hy + ry * 0.05, hh, hc, hs), line, 1.05);
    ctx.beginPath();
    ctx.moveTo(hx - rx * 0.86, hy + ry * 0.18);
    ctx.quadraticCurveTo(hx - rx * 0.1, hy + ry * 0.08, hx + rx * 0.98, hy + ry * 0.1);
    ctx.lineTo(hx + rx * 0.92, hy + ry * 0.4);
    ctx.quadraticCurveTo(hx + rx * 0.6, hy + ry * 0.95, hx + rx * 0.2, hy + ry * 1.02);
    ctx.quadraticCurveTo(hx - rx * 0.42, hy + ry * 0.96, hx - rx * 0.8, hy + ry * 0.56);
    ctx.closePath();
    fillStroke(ctx, vGrad(ctx, hy + ry * 0.1, hy + ry * 1, hc, hs), line, 1.05);
    ctx.strokeStyle = hs;
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(hx - rx * 0.2, hy + ry * 0.3);
    ctx.quadraticCurveTo(hx + rx * 0.2, hy + ry * 0.52, hx + rx * 0.6, hy + ry * 0.46);
    ctx.stroke();
  } else if (st === 'crown') {
    ctx.fillStyle = hh;
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.ellipse(hx - rx * 0.3, hy - ry * 0.68, rx * 0.36, ry * 0.16, -0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    const baseY = hy - ry * 0.78;
    ctx.beginPath();
    ctx.moveTo(hx - rx * 0.9, baseY + ry * 0.1);
    ctx.lineTo(hx - rx * 0.98, baseY - ry * 0.62);
    ctx.lineTo(hx - rx * 0.52, baseY - ry * 0.2);
    ctx.lineTo(hx - rx * 0.22, baseY - ry * 0.82);
    ctx.lineTo(hx + rx * 0.1, baseY - ry * 0.24);
    ctx.lineTo(hx + rx * 0.44, baseY - ry * 0.78);
    ctx.lineTo(hx + rx * 0.72, baseY - ry * 0.16);
    ctx.lineTo(hx + rx * 0.98, baseY - ry * 0.54);
    ctx.lineTo(hx + rx * 0.9, baseY + ry * 0.1);
    ctx.closePath();
    fillStroke(ctx, vGrad(ctx, baseY - ry * 0.82, baseY + ry * 0.1, hh, hc, hs), line, 1);
    ctx.fillStyle = theme.hair.accent || '#d7263d';
    ctx.beginPath();
    ctx.arc(hx + rx * 0.02, baseY - ry * 0.12, 1.3, 0, Math.PI * 2);
    ctx.fill();
  } else if (st === 'bald') {
    ctx.fillStyle = hh;
    ctx.globalAlpha = 0.5;
    ctx.beginPath();
    ctx.ellipse(hx - rx * 0.25, hy - ry * 0.62, rx * 0.4, ry * 0.17, -0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  if (hair.band && st !== 'helmet' && st !== 'mask' && st !== 'crown' && st !== 'fedora') {
    ctx.beginPath();
    ctx.moveTo(hx - rx * 0.98, hy - ry * 0.4);
    ctx.quadraticCurveTo(hx, hy - ry * 0.62, hx + rx * 0.98, hy - ry * 0.44);
    ctx.lineTo(hx + rx * 0.96, hy - ry * 0.16);
    ctx.quadraticCurveTo(hx, hy - ry * 0.34, hx - rx * 0.96, hy - ry * 0.12);
    ctx.closePath();
    fillStroke(ctx, hGrad(ctx, hx - rx, hx + rx, hair.bandHi || hair.band, hair.band), line, 0.95);
    ctx.beginPath();
    ctx.moveTo(hx - rx * 0.96, hy - ry * 0.24);
    ctx.quadraticCurveTo(hx - rx * 1.6, hy - ry * 0.52, hx - rx * 2.05, hy - ry * 0.18);
    ctx.lineTo(hx - rx * 1.85, hy - ry * 0.02);
    ctx.quadraticCurveTo(hx - rx * 1.4, hy - ry * 0.22, hx - rx * 0.94, hy - ry * 0.04);
    ctx.closePath();
    fillStroke(ctx, hair.band, line, 0.9);
    ctx.beginPath();
    ctx.moveTo(hx - rx * 0.98, hy - ry * 0.1);
    ctx.quadraticCurveTo(hx - rx * 1.5, hy + ry * 0.02, hx - rx * 1.86, hy + ry * 0.34);
    ctx.lineTo(hx - rx * 1.66, hy + ry * 0.46);
    ctx.quadraticCurveTo(hx - rx * 1.3, hy + ry * 0.18, hx - rx * 0.92, hy + ry * 0.1);
    ctx.closePath();
    fillStroke(ctx, hair.band, line, 0.9);
  }
}

function drawFace(ctx, theme, hx, hy, rx, ry) {
  const f = theme.facial;
  const skin = theme.skin;
  const line = theme.line;
  const hair = theme.hair;

  ctx.fillStyle = skin.shade;
  ctx.globalAlpha = 0.35;
  ctx.beginPath();
  ctx.ellipse(hx + rx * 0.18, hy + ry * 0.3, rx * 0.42, ry * 0.34, 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  const eyeX = hx + rx * 0.5;
  const eyeY = hy - ry * 0.08;
  const covered = f.shades || hair.style === 'helmet' || hair.style === 'mask';

  if (f.shades) {
    rr(ctx, hx + rx * 0.02, hy - ry * 0.28, rx * 1.06, ry * 0.36, 1.1);
    fillStroke(ctx, '#161b28', line, 0.85);
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(hx + rx * 0.34, hy - ry * 0.22);
    ctx.lineTo(hx + rx * 0.62, hy - ry * 0.02);
    ctx.stroke();
    ctx.strokeStyle = line;
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(hx + rx * 0.02, hy - ry * 0.14);
    ctx.lineTo(hx - rx * 0.5, hy - ry * 0.18);
    ctx.stroke();
  } else if (!covered) {
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.ellipse(eyeX, eyeY, rx * 0.26, ry * 0.14, -0.12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = f.eyeGlow || '#3a2418';
    ctx.beginPath();
    ctx.arc(eyeX + rx * 0.04, eyeY + 0.1, rx * 0.13, 0, Math.PI * 2);
    ctx.fill();
    if (!f.eyeGlow) {
      ctx.fillStyle = '#120c0a';
      ctx.beginPath();
      ctx.arc(eyeX + rx * 0.05, eyeY + 0.1, rx * 0.06, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(eyeX + rx * 0.01, eyeY - ry * 0.02, 0.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = line;
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(eyeX - rx * 0.26, eyeY - ry * 0.02);
    ctx.quadraticCurveTo(eyeX, eyeY - ry * 0.2, eyeX + rx * 0.28, eyeY - ry * 0.02);
    ctx.stroke();
  } else if (f.eyeGlow) {
    ctx.fillStyle = f.eyeGlow;
    ctx.beginPath();
    ctx.ellipse(eyeX, eyeY, rx * 0.2, ry * 0.1, -0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.beginPath();
    ctx.arc(eyeX - rx * 0.04, eyeY, 0.4, 0, Math.PI * 2);
    ctx.fill();
  }

  if (!f.shades && hair.style !== 'helmet') {
    ctx.strokeStyle = f.eyeGlow ? darken(f.eyeGlow, 0.35) : hair.color;
    ctx.lineWidth = 1.05;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(hx + rx * 0.16, hy - ry * 0.42);
    ctx.lineTo(hx + rx * 0.84, hy - ry * 0.3);
    ctx.stroke();
  }

  // Nose, lips and face paint.
  ctx.strokeStyle = line;
  ctx.lineWidth = 0.7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(hx + rx * 1.06, hy + ry * 0.1);
  ctx.lineTo(hx + rx * 0.96, hy + ry * 0.22);
  ctx.stroke();

  if (hair.style !== 'mask' && !f.shades) {
    ctx.beginPath();
    ctx.moveTo(hx + rx * 0.62, hy + ry * 0.52);
    ctx.quadraticCurveTo(hx + rx * 0.78, hy + ry * 0.47, hx + rx * 0.94, hy + ry * 0.52);
    ctx.stroke();
  }

  if (f.facepaint) {
    ctx.strokeStyle = f.facepaint;
    ctx.lineWidth = 1.3;
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    ctx.moveTo(hx + rx * 0.18, hy + ry * 0.2);
    ctx.lineTo(hx + rx * 0.52, hy + ry * 0.42);
    ctx.moveTo(hx + rx * 0.5, hy + ry * 0.12);
    ctx.lineTo(hx + rx * 0.84, hy + ry * 0.34);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
}

function drawBeard(ctx, theme, hx, hy, rx, ry) {
  const f = theme.facial;
  const line = theme.line;
  if (f.beard) {
    ctx.beginPath();
    ctx.moveTo(hx - rx * 0.6, hy + ry * 0.3);
    ctx.quadraticCurveTo(hx - rx * 0.25, hy + ry * 0.75, hx + rx * 0.12, hy + ry * 0.86);
    ctx.quadraticCurveTo(hx + rx * 0.52, hy + ry * 0.98, hx + rx * 0.7, hy + ry * 1.2);
    ctx.quadraticCurveTo(hx + rx * 0.98, hy + ry * 0.86, hx + rx * 1.0, hy + ry * 0.42);
    ctx.quadraticCurveTo(hx + rx * 0.6, hy + ry * 0.64, hx + rx * 0.2, hy + ry * 0.6);
    ctx.quadraticCurveTo(hx - rx * 0.2, hy + ry * 0.55, hx - rx * 0.6, hy + ry * 0.3);
    ctx.closePath();
    fillStroke(
      ctx,
      vGrad(
        ctx,
        hy + ry * 0.3,
        hy + ry * 1.2,
        lighten(f.beard, 0.16),
        f.beard,
        darken(f.beard, 0.34)
      ),
      line,
      1
    );
    ctx.strokeStyle = lighten(f.beard, 0.3);
    ctx.lineWidth = 0.55;
    ctx.beginPath();
    ctx.moveTo(hx + rx * 0.16, hy + ry * 0.78);
    ctx.quadraticCurveTo(hx + rx * 0.38, hy + ry * 1.0, hx + rx * 0.58, hy + ry * 1.06);
    ctx.stroke();
    ctx.fillStyle = theme.skin.shade;
    ctx.beginPath();
    ctx.ellipse(hx + rx * 0.76, hy + ry * 0.58, rx * 0.14, ry * 0.06, 0.1, 0, Math.PI * 2);
    ctx.fill();
  }
  if (f.mustache) {
    ctx.strokeStyle = f.beard || f.goatee || theme.hair.color;
    ctx.lineWidth = 1.3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(hx + rx * 0.6, hy + ry * 0.44);
    ctx.quadraticCurveTo(hx + rx * 0.8, hy + ry * 0.34, hx + rx * 1.0, hy + ry * 0.44);
    ctx.stroke();
  }
  if (f.goatee && !f.beard) {
    ctx.beginPath();
    ctx.moveTo(hx + rx * 0.56, hy + ry * 0.72);
    ctx.lineTo(hx + rx * 0.88, hy + ry * 0.68);
    ctx.lineTo(hx + rx * 0.68, hy + ry * 1.16);
    ctx.closePath();
    fillStroke(ctx, f.goatee, line, 0.85);
  }
}

function drawHead(ctx, theme, pose, build) {
  const hx = pose.head[0];
  const hy = pose.head[1];
  const rx = 6.5 * build.head;
  const ry = 7.6 * build.head;
  const skin = theme.skin;
  const line = theme.line;

  drawHairBack(ctx, theme, hx, hy, rx, ry);

  rr(ctx, hx - 2.7, hy + ry * 0.58, 5.4, 6.4, 2);
  fillStroke(ctx, vGrad(ctx, hy + ry * 0.5, hy + ry * 0.5 + 7, skin.hi, skin.shade), line, 1);

  headPath(ctx, hx, hy, rx, ry);
  ctx.fillStyle = vGrad(ctx, hy - ry, hy + ry, skin.hi, skin.base, skin.shade);
  ctx.fill();
  ctx.strokeStyle = line;
  ctx.lineWidth = 1.15;
  ctx.lineJoin = 'round';
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(hx - rx * 0.3, hy + ry * 0.08, rx * 0.2, ry * 0.24, -0.15, 0, Math.PI * 2);
  fillStroke(ctx, skin.base, line, 0.8);
  ctx.strokeStyle = skin.shade;
  ctx.lineWidth = 0.5;
  ctx.beginPath();
  ctx.arc(hx - rx * 0.3, hy + ry * 0.08, rx * 0.09, 0.4, Math.PI * 1.2);
  ctx.stroke();

  drawFace(ctx, theme, hx, hy, rx, ry);
  drawHairFront(ctx, theme, hx, hy, rx, ry);
  drawBeard(ctx, theme, hx, hy, rx, ry);

  if (theme.hair.style === 'hood') {
    ctx.beginPath();
    ctx.moveTo(hx - rx * 1.1, hy - ry * 0.1);
    ctx.quadraticCurveTo(hx - rx * 1.2, hy - ry * 1.36, hx + rx * 0.1, hy - ry * 1.36);
    ctx.quadraticCurveTo(hx + rx * 1.2, hy - ry * 1.3, hx + rx * 1.14, hy + ry * 0.1);
    ctx.quadraticCurveTo(hx + rx * 1.1, hy + ry * 1.2, hx + rx * 0.1, hy + ry * 1.24);
    ctx.quadraticCurveTo(hx - rx * 1.08, hy + ry * 1.16, hx - rx * 1.1, hy - ry * 0.1);
    ctx.closePath();
    ctx.strokeStyle = theme.top.shade;
    ctx.lineWidth = 1.8;
    ctx.stroke();
  }
}

// ------------------------------------------------------------------ limbs

function drawArm(ctx, theme, pts, build, back, isFront) {
  const widths = [4.6 * build.arm, 3.7 * build.arm, 3.3 * build.arm];
  const skin = theme.skin;
  const top = theme.top;
  const line = theme.line;
  const shoulder = pts[0];
  const elbow = pts[1];
  const wrist = pts[2];
  const sleeveLong =
    top.sleeves === 'long' && top.kind !== 'vest' && top.kind !== 'bare';
  const sleeveShort =
    top.sleeves === 'short' && top.kind !== 'vest' && top.kind !== 'bare';

  const skinBase = back ? skin.shade : skin.base;
  const skinShade = back ? darken(skin.shade, 0.16) : skin.shade;
  const skinHi = back ? lighten(skin.shade, 0.12) : skin.hi;

  const clothMain = back ? top.shade : top.main;
  const clothShade = back ? darken(top.shade, 0.18) : top.shade;
  const clothHi = back ? lighten(top.shade, 0.12) : top.hi;

  // Upper arm (sleeve for long or short sleeves, skin otherwise).
  if (sleeveLong || sleeveShort) {
    drawLimb(ctx, [shoulder, elbow], [widths[0], widths[1]], clothMain, clothShade, clothHi, line);
  } else {
    drawLimb(ctx, [shoulder, elbow], [widths[0], widths[1]], skinBase, skinShade, skinHi, line);
  }

  // Forearm.
  if (sleeveLong) {
    drawLimb(ctx, [elbow, wrist], [widths[1], widths[2]], clothMain, clothShade, clothHi, line);
    const cuff = [
      wrist[0] - (wrist[0] - elbow[0]) * 0.22,
      wrist[1] - (wrist[1] - elbow[1]) * 0.22
    ];
    seg(ctx, cuff, wrist, widths[2] + 1.4, top.trim || darken(clothMain, 0.28));
  } else {
    drawLimb(ctx, [elbow, wrist], [widths[1], widths[2]], skinBase, skinShade, skinHi, line);
  }

  // Shoulder pad for armour.
  if (top.kind === 'armor') {
    ctx.beginPath();
    ctx.arc(shoulder[0], shoulder[1], widths[0] * 0.82, 0, Math.PI * 2);
    fillStroke(ctx, hGrad(ctx, shoulder[0] - 5, shoulder[0] + 5, top.hi, top.shade), line, 1);
  }

  // Fist or glove.
  const g = theme.gloves;
  const fistR = (g ? 3.5 : 3.25) * build.arm;
  const fistMain = g ? (back ? g.shade : g.main) : skinBase;
  const fistShade = g ? darken(g.shade, 0.2) : darken(skin.shade, 0.15);
  const fistHi = g ? (back ? lighten(g.shade, 0.12) : g.hi) : skinHi;

  ctx.beginPath();
  ctx.arc(wrist[0], wrist[1], fistR + 1.15, 0, Math.PI * 2);
  ctx.fillStyle = line;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(wrist[0], wrist[1], fistR, 0, Math.PI * 2);
  ctx.fillStyle = fistMain;
  ctx.fill();
  ctx.fillStyle = fistShade;
  ctx.globalAlpha = 0.65;
  ctx.beginPath();
  ctx.arc(wrist[0] + fistR * 0.28, wrist[1] + fistR * 0.3, fistR * 0.62, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = fistHi;
  ctx.globalAlpha = 0.7;
  ctx.beginPath();
  ctx.arc(wrist[0] - fistR * 0.3, wrist[1] - fistR * 0.34, fistR * 0.34, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  if (isFront && g) {
    ctx.strokeStyle = fistShade;
    ctx.lineWidth = 0.55;
    ctx.beginPath();
    ctx.moveTo(wrist[0] - fistR * 0.55, wrist[1] + 0.4);
    ctx.lineTo(wrist[0] + fistR * 0.5, wrist[1] + 0.4);
    ctx.stroke();
  }
  return wrist;
}

function drawLeg(ctx, theme, pts, build, back) {
  const [hip, knee, ankle, toe] = pts;
  const pants = theme.pants;
  const skin = theme.skin;
  const line = theme.line;
  const shorts = pants.kind === 'shorts';
  const widths = [5.4 * build.leg, 4.4 * build.leg, 3.6 * build.leg];

  const pantsMain = back ? pants.shade : pants.main;
  const pantsShade = back ? darken(pants.shade, 0.2) : pants.shade;
  const pantsHi = back ? lighten(pants.shade, 0.1) : pants.hi;
  const skinBase = back ? skin.shade : skin.base;
  const skinShade = back ? darken(skin.shade, 0.18) : skin.shade;
  const skinHi = back ? lighten(skin.shade, 0.12) : skin.hi;

  drawLimb(ctx, [hip, knee], [widths[0], widths[1]], pantsMain, pantsShade, pantsHi, line);

  if (shorts) {
    drawLimb(ctx, [knee, ankle], [widths[1], widths[2] - 0.4], skinBase, skinShade, skinHi, line);
    const hem = [
      knee[0] - (knee[0] - hip[0]) * 0.4,
      knee[1] - (knee[1] - hip[1]) * 0.4
    ];
    seg(ctx, hem, knee, widths[1] + 1.7, pantsMain);
    if (pants.trim) seg(ctx, hem, knee, widths[1] + 0.7, pants.trim);
  } else {
    drawLimb(ctx, [knee, ankle], [widths[1], widths[2]], pantsMain, pantsShade, pantsHi, line);
    if (pants.trim) {
      const midKnee = [knee[0] - 1.1, knee[1]];
      const midAnkle = [ankle[0] - 1.0, ankle[1]];
      seg(ctx, [hip[0] - 1.2, hip[1] + 4], midKnee, 0.7, pants.trim);
      seg(ctx, midKnee, midAnkle, 0.7, pants.trim);
    }
  }

  const shoe = theme.shoes;
  if (shoe.kind === 'bare') {
    drawLimb(
      ctx,
      [ankle, toe],
      [widths[2] - 0.6, widths[2] - 1],
      skinBase,
      skinShade,
      skinHi,
      line
    );
    return;
  }

  const dx = toe[0] - ankle[0];
  const dy = toe[1] - ankle[1];
  const ang = Math.atan2(dy, dx);
  const len = Math.max(6.2, Math.hypot(dx, dy)) + 2.6;

  ctx.save();
  ctx.translate(ankle[0], ankle[1]);
  ctx.rotate(ang);

  if (shoe.kind === 'boot') {
    rr(ctx, -3.1, -5.4, 6.2, 8.6, 1.8);
    fillStroke(ctx, hGrad(ctx, -3, 3, lighten(shoe.main, 0.15), shoe.shade), line, 1);
  }

  ctx.beginPath();
  ctx.moveTo(-2.6, -2.1);
  ctx.quadraticCurveTo(len * 0.45, -3.5, len - 0.4, -1.4);
  ctx.quadraticCurveTo(len + 1.4, 0.2, len - 0.2, 2.1);
  ctx.lineTo(-2.4, 2.4);
  ctx.quadraticCurveTo(-3.9, 0.4, -2.6, -2.1);
  ctx.closePath();
  ctx.fillStyle = vGrad(ctx, -3.5, 2.5, shoe.hi, shoe.main, shoe.shade);
  ctx.fill();
  ctx.strokeStyle = line;
  ctx.lineWidth = 1.05;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(-2.6, 1.5);
  ctx.lineTo(len - 0.6, 1.3);
  ctx.quadraticCurveTo(len + 0.6, 1.5, len - 0.2, 2.3);
  ctx.lineTo(-2.4, 2.6);
  ctx.quadraticCurveTo(-3.4, 2.1, -2.6, 1.5);
  ctx.closePath();
  ctx.fillStyle = shoe.sole;
  ctx.fill();

  if (shoe.accent) {
    ctx.strokeStyle = shoe.accent;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(len * 0.28, -2.7);
    ctx.quadraticCurveTo(len * 0.5, 0.2, len * 0.32, 1.2);
    ctx.stroke();
  }
  ctx.strokeStyle = shoe.hi;
  ctx.lineWidth = 0.5;
  ctx.beginPath();
  ctx.moveTo(len * 0.56, -2.2);
  ctx.lineTo(len * 0.7, -0.8);
  ctx.moveTo(len * 0.72, -2);
  ctx.lineTo(len * 0.86, -0.7);
  ctx.stroke();

  ctx.restore();
}

// ------------------------------------------------------------------ frame

function layoutPose(pose, build) {
  const h = build.h;
  const xs = 1 + (build.w - 1) * 0.55;
  const pt = (p) => [
    Math.max(5, Math.min(59, 32 + (p[0] - 32) * xs)),
    124 - (124 - p[1]) * h
  ];
  const shiftY = (p) => [p[0], 124 - (124 - p[1]) * h];
  const arr = (a) => a.map(pt);
  return {
    pelvis: pt(pose.pelvis),
    chest: pt(pose.chest),
    head: shiftY(pose.head),
    armB: arr(pose.armB),
    armF: arr(pose.armF),
    legB: arr(pose.legB),
    legF: arr(pose.legF),
    energy: Boolean(pose.energy)
  };
}

function drawEnergy(ctx, theme, pose) {
  const glow = theme.energy;
  for (const hand of [pose.armF[2], pose.armB[2]]) {
    ctx.save();
    ctx.strokeStyle = glow;
    ctx.lineCap = 'round';
    ctx.globalAlpha = 0.9;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(hand[0], hand[1], 4.6, -0.6, 1.9);
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(hand[0], hand[1], 6.8, 0.2, 1.6);
    ctx.stroke();
    ctx.globalAlpha = 0.75;
    ctx.fillStyle = lighten(glow, 0.4);
    for (let i = 0; i < 3; i++) {
      const a = i * 2.1 + 0.4;
      ctx.beginPath();
      ctx.arc(hand[0] + Math.cos(a) * 7.6, hand[1] + Math.sin(a) * 7.6, 0.75, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

function paintFrame(ctx, theme, pose) {
  const build = theme.build;
  const p = layoutPose(pose, build);

  ctx.save();
  ctx.scale(SS, SS);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  drawArm(ctx, theme, p.armB, build, true, false);
  drawLeg(ctx, theme, p.legB, build, true);
  drawTorso(ctx, theme, p, build.w);
  drawLeg(ctx, theme, p.legF, build, false);
  drawHead(ctx, theme, p, build);
  drawArm(ctx, theme, p.armF, build, false, true);

  if (p.energy) drawEnergy(ctx, theme, p);

  ctx.restore();
}

// ------------------------------------------------------------- sheet build

function themeFor(id) {
  return THEMES[id] || THEMES.enemy;
}

/// Draw one character's sixteen frames and quantise them into an indexed
/// 256x512 sheet. Returns { pixels, palette }.
export function buildBuiltinCharacter(id) {
  const theme = themeFor(id);
  const sheet = document.createElement('canvas');
  sheet.width = SHEET_W;
  sheet.height = SHEET_H;
  const sheetCtx = sheet.getContext('2d');
  sheetCtx.imageSmoothingEnabled = true;
  sheetCtx.imageSmoothingQuality = 'high';

  const paint = document.createElement('canvas');
  paint.width = Math.round(FRAME_W * SS);
  paint.height = Math.round(FRAME_H * SS);
  const paintCtx = paint.getContext('2d');

  // Finishing pass scratch canvases: the painted frame's silhouette (for the
  // dark contour), the rim light cut from that silhouette, and the finished
  // frame the outline, sprite, shade and rim light are layered onto.
  const sil = document.createElement('canvas');
  sil.width = paint.width;
  sil.height = paint.height;
  const silCtx = sil.getContext('2d');
  const rim = document.createElement('canvas');
  rim.width = paint.width;
  rim.height = paint.height;
  const rimCtx = rim.getContext('2d');
  const frame = document.createElement('canvas');
  frame.width = paint.width;
  frame.height = paint.height;
  const frameCtx = frame.getContext('2d');
  const edge = Math.max(2, Math.round(SS * 1.1));
  const outline = Math.max(2, Math.round(SS * 0.8));

  for (let slot = 0; slot < FRAME_COUNT; slot++) {
    paintCtx.setTransform(1, 0, 0, 1, 0, 0);
    paintCtx.clearRect(0, 0, paint.width, paint.height);
    paintFrame(paintCtx, theme, POSES[SLOT_POSES[slot]] || POSES.idleA);

    // Silhouette of the painted frame in the contour colour.
    silCtx.setTransform(1, 0, 0, 1, 0, 0);
    silCtx.globalCompositeOperation = 'source-over';
    silCtx.clearRect(0, 0, sil.width, sil.height);
    silCtx.drawImage(paint, 0, 0);
    silCtx.globalCompositeOperation = 'source-in';
    silCtx.fillStyle = OUTLINE_COLOR;
    silCtx.fillRect(0, 0, sil.width, sil.height);
    silCtx.globalCompositeOperation = 'source-over';

    // Rim light: the top-left edge of the silhouette, where the street light
    // catches each fighter.
    rimCtx.setTransform(1, 0, 0, 1, 0, 0);
    rimCtx.globalCompositeOperation = 'source-over';
    rimCtx.clearRect(0, 0, rim.width, rim.height);
    rimCtx.drawImage(sil, 0, 0);
    rimCtx.globalCompositeOperation = 'destination-out';
    rimCtx.drawImage(sil, edge, edge);
    rimCtx.globalCompositeOperation = 'source-in';
    rimCtx.fillStyle = RIM_COLOR;
    rimCtx.fillRect(0, 0, rim.width, rim.height);
    rimCtx.globalCompositeOperation = 'source-over';

    // Layer it all together: contour around the sprite, the painted frame,
    // a soft top-to-bottom shade over the sprite and the rim light on top.
    frameCtx.setTransform(1, 0, 0, 1, 0, 0);
    frameCtx.globalCompositeOperation = 'source-over';
    frameCtx.clearRect(0, 0, frame.width, frame.height);
    for (let a = 0; a < 8; a++) {
      const ang = (Math.PI / 4) * a;
      frameCtx.drawImage(sil, Math.cos(ang) * outline, Math.sin(ang) * outline);
    }
    frameCtx.drawImage(paint, 0, 0);
    frameCtx.globalCompositeOperation = 'source-atop';
    const shade = frameCtx.createLinearGradient(0, frame.height * 0.08, 0, frame.height);
    shade.addColorStop(0, 'rgba(255, 255, 255, 0.14)');
    shade.addColorStop(0.45, 'rgba(255, 255, 255, 0)');
    shade.addColorStop(1, 'rgba(18, 8, 32, 0.22)');
    frameCtx.fillStyle = shade;
    frameCtx.fillRect(0, 0, frame.width, frame.height);
    frameCtx.globalCompositeOperation = 'source-over';
    frameCtx.drawImage(rim, 0, 0);

    const col = slot % GRID_COLS;
    const row = Math.floor(slot / GRID_COLS);
    sheetCtx.drawImage(
      frame,
      0,
      0,
      frame.width,
      frame.height,
      col * FRAME_W,
      row * FRAME_H,
      FRAME_W,
      FRAME_H
    );
  }

  return canvasToIndexed(sheet);
}

/// Build the full built-in cast in roster order for characterStore.init().
export function buildAllBuiltinCharacters() {
  return BUILTIN_ROSTER.map((def) => {
    const built = buildBuiltinCharacter(def.id);
    return {
      id: def.id,
      name: def.name,
      role: def.role,
      pixels: built.pixels,
      palette: built.palette
    };
  });
}

/// Build the full built-in cast using the PNG sprite sheets in characters/
/// for every character that has one, painting the rest. Returns the cast and
/// whether every mapped sprite sheet loaded so a failed image never replaces
/// the cached default cast with painted stand-ins.
async function buildAllBuiltinCharactersFromSheets() {
  const cast = [];
  let sheetsExpected = 0;
  let sheetsLoaded = 0;
  for (const def of BUILTIN_ROSTER) {
    let built = null;
    const file = CHARACTER_SHEET_FILES[def.id];
    if (file) {
      sheetsExpected += 1;
      try {
        built = await buildSheetCharacter(file);
        sheetsLoaded += 1;
      } catch {
        built = null;
      }
    }
    if (!built) built = buildBuiltinCharacter(def.id);
    cast.push({
      id: def.id,
      name: def.name,
      role: def.role,
      pixels: built.pixels,
      palette: built.palette
    });
  }
  return { cast, complete: sheetsLoaded === sheetsExpected };
}

// The default cast is saved on the device and remembered for later launches:
// it is rebuilt only when this version changes with the art.
const DEFAULTS_VERSION = 3;
const DEFAULTS_STORAGE_KEY = 'street-brawl-maker.defaults.v1';

function saveDefaultCast(cast) {
  try {
    const saved = cast.map((char) => ({
      id: char.id,
      name: char.name,
      role: char.role,
      pixels: encodePixels(char.pixels),
      palette: char.palette
    }));
    localStorage.setItem(
      DEFAULTS_STORAGE_KEY,
      JSON.stringify({ version: DEFAULTS_VERSION, cast: saved })
    );
  } catch {
    // No storage or it is full: the default cast is painted again next launch.
  }
}

function loadDefaultCast() {
  try {
    const raw = localStorage.getItem(DEFAULTS_STORAGE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || data.version !== DEFAULTS_VERSION || !Array.isArray(data.cast)) {
      return null;
    }
    const cast = [];
    for (const item of data.cast) {
      if (!item || typeof item.id !== 'string' || !item.id) return null;
      const pixels = decodePixels(item.pixels, SHEET_W * SHEET_H);
      if (!pixels) return null;
      cast.push({
        id: item.id,
        name: typeof item.name === 'string' ? item.name : item.id.toUpperCase(),
        role: item.role,
        pixels,
        palette: item.palette
      });
    }
    return cast.length > 0 ? cast : null;
  } catch {
    return null;
  }
}

/// Make sure the character store holds the built-in cast before a scene uses
/// it (boot, brawl or any of the editors). Synchronous fallback used by the
/// scenes: the boot scene loads the sprite-sheet cast ahead of them, so this
/// only paints when the store was not prepared yet.
export function ensureCharacterStore() {
  if (!characterStore.ready) {
    const saved = loadDefaultCast();
    if (saved) {
      characterStore.init(saved);
    } else {
      characterStore.init(buildAllBuiltinCharacters());
    }
  }
  return characterStore;
}

/// Async version used at boot: builds the default cast from the PNG sprite
/// sheets in characters/ (falling back to painted fighters for any missing
/// sheet), saves it on the device as the remembered default cast and seeds the
/// character store before the brawl or editors start.
export async function ensureCharacterStoreLoaded() {
  if (!characterStore.ready) {
    const saved = loadDefaultCast();
    if (saved) {
      characterStore.init(saved);
    } else {
      const { cast, complete } = await buildAllBuiltinCharactersFromSheets();
      characterStore.init(cast);
      if (complete) saveDefaultCast(cast);
    }
  }
  return characterStore;
}
