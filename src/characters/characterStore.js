// Character data shared by the editor and the brawl. Every character is a
// 256x512 indexed sheet: a 4x4 grid of 64x128 cells, with the first ten cells
// holding the character's ten animation frames. Each character owns a 256-slot
// palette (slot 0 is transparent) and editable attack hit/hurt boxes.

export const SHEET_W = 256;
export const SHEET_H = 512;
export const FRAME_W = 64;
export const FRAME_H = 128;
export const GRID_COLS = 4;
export const GRID_ROWS = 4;
export const FRAME_COUNT = 10;
export const PALETTE_SIZE = 256;

export const FRAME_ROLES = [
  { slot: 0, key: 'idleA', label: 'IDLE A' },
  { slot: 1, key: 'stepA', label: 'STEP A' },
  { slot: 2, key: 'stepB', label: 'STEP B' },
  { slot: 3, key: 'jump', label: 'JUMP' },
  { slot: 4, key: 'punch', label: 'PUNCH', attack: 'punch' },
  { slot: 5, key: 'kick', label: 'KICK', attack: 'kick' },
  { slot: 6, key: 'flyingKick', label: 'FLY KICK', attack: 'flyingKick' },
  { slot: 7, key: 'special', label: 'SPECIAL', attack: 'special' },
  { slot: 8, key: 'hurt', label: 'HURT' },
  { slot: 9, key: 'idleB', label: 'IDLE B' }
];

export const ATTACK_KEYS = ['punch', 'kick', 'flyingKick', 'special'];
export const ATTACK_BY_SLOT = { 4: 'punch', 5: 'kick', 6: 'flyingKick', 7: 'special' };
export const SLOT_BY_ATTACK = { punch: 4, kick: 5, flyingKick: 6, special: 7 };

// Local coordinate window used by the shape editor, measured from the feet
// origin (0, 0) at the bottom-centre of the 64x128 frame, facing right.
export const SHAPE_VIEW = { minX: -100, maxX: 132, minY: -172, maxY: 28 };
export const MIN_SHAPE = 8;

export const DEFAULT_HURTBOX = { x: -15, y: -88, w: 30, h: 88 };

const DEFAULT_HITBOXES = {
  punch: { x: 9, y: -74, w: 42, h: 30 },
  kick: { x: 9, y: -64, w: 54, h: 34 },
  flyingKick: { x: 8, y: -86, w: 56, h: 52 },
  special: { x: -88, y: -92, w: 176, h: 104 }
};

export function cloneRect(r) {
  return { x: r.x, y: r.y, w: r.w, h: r.h };
}

export function frameTextureKey(charId, slot) {
  return `${charId}-frame-${slot}`;
}

export function framePixelIndex(slot, fx, fy) {
  const col = slot % GRID_COLS;
  const row = Math.floor(slot / GRID_COLS);
  return (row * FRAME_H + fy) * SHEET_W + col * FRAME_W + fx;
}

export function normalizeHex(hex) {
  if (typeof hex !== 'string') return null;
  let s = hex.trim().toLowerCase();
  if (s[0] !== '#') s = '#' + s;
  if (/^#[0-9a-f]{3}$/.test(s)) {
    s = '#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3];
  }
  return /^#[0-9a-f]{6}$/.test(s) ? s : null;
}

export function hexToRgb(hex) {
  const s = normalizeHex(hex);
  if (!s) return null;
  return [
    parseInt(s.slice(1, 3), 16),
    parseInt(s.slice(3, 5), 16),
    parseInt(s.slice(5, 7), 16)
  ];
}

export function rgbToHex(r, g, b) {
  const to2 = (v) =>
    Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${to2(r)}${to2(g)}${to2(b)}`;
}

export function countPaletteColors(char) {
  // All 256 indexed slots count: slot 0 is the transparent entry, 1..255 are
  // opaque colours. A fresh built-in starts in the low twenties.
  let n = 1;
  for (let i = 1; i < PALETTE_SIZE; i++) {
    if (char.palette[i] !== null) n++;
  }
  return n;
}

export function findFreePaletteSlot(char) {
  for (let i = 1; i < PALETTE_SIZE; i++) {
    if (char.palette[i] === null) return i;
  }
  return -1;
}

function makeCharacter(id, name, builtin) {
  const pixels = new Uint8Array(SHEET_W * SHEET_H);
  if (builtin && builtin.pixels) {
    pixels.set(builtin.pixels.subarray(0, pixels.length));
  }

  const palette = new Array(PALETTE_SIZE).fill(null);
  if (builtin && builtin.palette) {
    for (let i = 1; i < PALETTE_SIZE; i++) {
      palette[i] = builtin.palette[i] || null;
    }
  }

  const attacks = {};
  for (const key of ATTACK_KEYS) {
    attacks[key] = {
      hitbox: cloneRect(DEFAULT_HITBOXES[key]),
      hurtbox: cloneRect(DEFAULT_HURTBOX)
    };
  }

  return {
    id,
    name,
    pixels,
    palette,
    shapes: {
      baseHurtbox: cloneRect(DEFAULT_HURTBOX),
      attacks
    }
  };
}

const characters = new Map();
let ready = false;
let customCounter = 0;

export const characterStore = {
  get ready() {
    return ready;
  },

  init(builtins) {
    characters.clear();
    customCounter = 0;
    characters.set('player', makeCharacter('player', 'REX', builtins.player));
    characters.set('enemy', makeCharacter('enemy', 'PUNK', builtins.enemy));
    ready = true;
  },

  get(id) {
    return characters.get(id) || null;
  },

  ids() {
    return [...characters.keys()];
  },

  /// Add an imported character sheet to the project. It gets the same 256x512
  /// sheet, 256-slot palette and editable shapes as the built-in fighters, and
  /// appears in the character editor alongside them.
  addCustom(data) {
    let id;
    let n;
    do {
      customCounter += 1;
      n = customCounter;
      id = `char-custom-${n}`;
    } while (characters.has(id));
    const char = makeCharacter(id, data.name || `CUSTOM ${n}`, {
      pixels: data.pixels,
      palette: data.palette
    });
    characters.set(id, char);
    return char;
  }
};
