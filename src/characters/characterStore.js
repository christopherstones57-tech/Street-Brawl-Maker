// Character data shared by the editor and the brawl. Every character is a
// 256x512 indexed sheet: a 4x4 grid of 64x128 cells, with all sixteen cells
// holding the character's sixteen animation frames. Each character owns a
// 256-slot palette (slot 0 is transparent), editable attack hit/hurt boxes
// and a role (player, enemy or boss).

export const SHEET_W = 256;
export const SHEET_H = 512;
export const FRAME_W = 64;
export const FRAME_H = 128;
export const GRID_COLS = 4;
export const GRID_ROWS = 4;
export const FRAME_COUNT = 16;
export const PALETTE_SIZE = 256;
export const LEGACY_FRAME_COUNT = 10;

export const FRAME_ROLES = [
  { slot: 0, key: 'idleA', label: 'IDLE A' },
  { slot: 1, key: 'idleB', label: 'IDLE B' },
  { slot: 2, key: 'walkA', label: 'WALK A' },
  { slot: 3, key: 'walkB', label: 'WALK B' },
  { slot: 4, key: 'walkC', label: 'WALK C' },
  { slot: 5, key: 'walkD', label: 'WALK D' },
  { slot: 6, key: 'jump', label: 'JUMP' },
  { slot: 7, key: 'punchA', label: 'PUNCH A', attack: 'punch' },
  { slot: 8, key: 'punchB', label: 'PUNCH B', attack: 'punch' },
  { slot: 9, key: 'kickA', label: 'KICK A', attack: 'kick' },
  { slot: 10, key: 'kickB', label: 'KICK B', attack: 'kick' },
  { slot: 11, key: 'flyA', label: 'FLY A', attack: 'flyingKick' },
  { slot: 12, key: 'flyB', label: 'FLY B', attack: 'flyingKick' },
  { slot: 13, key: 'specialA', label: 'SPECIAL A', attack: 'special' },
  { slot: 14, key: 'specialB', label: 'SPECIAL B', attack: 'special' },
  { slot: 15, key: 'hurt', label: 'HURT' }
];

export const ATTACK_KEYS = ['punch', 'kick', 'flyingKick', 'special'];
export const ATTACK_BY_SLOT = {
  7: 'punch',
  8: 'punch',
  9: 'kick',
  10: 'kick',
  11: 'flyingKick',
  12: 'flyingKick',
  13: 'special',
  14: 'special'
};
export const SLOT_BY_ATTACK = { punch: 7, kick: 9, flyingKick: 11, special: 13 };
// The two animation frames of every attack move (Punch A/B, Kick A/B, Fly
// A/B, Special A/B). Each frame carries its own hitbox and hurtbox.
export const ATTACK_SLOTS = [7, 8, 9, 10, 11, 12, 13, 14];

// How the ten frames of the old sheet (before the 16-frame update) map onto
// the new sixteen-frame layout, for upgrading saves and custom characters.
const LEGACY_SLOT_MAP = {
  0: 0, // idle A
  9: 1, // idle B
  1: 2, // step A -> walk A
  2: 3, // step B -> walk B
  3: 6, // jump
  4: 7, // punch -> punch A
  5: 9, // kick -> kick A
  6: 11, // flying kick -> fly A
  7: 13, // special -> special A
  8: 15 // hurt
};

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

/// Clamp any frame-count value into the 1..FRAME_COUNT range the sheet holds.
export function clampFrameCount(value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return FRAME_COUNT;
  return Math.max(1, Math.min(FRAME_COUNT, n));
}

/// True when a sheet frame has at least one drawn pixel, so swapping to that
/// frame shows the fighter instead of an empty cell.
function frameHasPixels(char, slot) {
  if (!char || !char.pixels) return true;
  const col = slot % GRID_COLS;
  const row = Math.floor(slot / GRID_COLS);
  const px = char.pixels;
  for (let fy = 0; fy < FRAME_H; fy++) {
    const start = (row * FRAME_H + fy) * SHEET_W + col * FRAME_W;
    for (let fx = 0; fx < FRAME_W; fx++) {
      if (px[start + fx]) return true;
    }
  }
  return false;
}

/// Runtime animation frames for any character, as texture keys per action.
/// Each character can use fewer than the full sixteen frames, and a frame
/// left empty (never painted or imported) would draw nothing at all, so an
/// action whose slots fall past the character's frame count or onto an empty
/// frame falls back to its first drawn frame: a fighter never turns invisible.
export function framesForCharacter(charId) {
  const char = characters.get(charId) || null;
  const count = char ? clampFrameCount(char.frameCount) : FRAME_COUNT;
  const f = (slot) => frameTextureKey(charId, Math.min(Math.max(0, slot), count - 1));
  let firstDrawn = 0;
  for (let slot = 0; slot < count; slot++) {
    if (!char || frameHasPixels(char, slot)) {
      firstDrawn = slot;
      break;
    }
  }
  const drawn = (slot) =>
    slot >= 0 && slot < count && (!char || frameHasPixels(char, slot));
  const pick = (slots) => {
    const ok = slots.filter(drawn);
    if (ok.length === 0) return [f(firstDrawn)];
    return ok.map(f);
  };
  const punch = pick([7, 8]);
  const strike = punch.length > 1 ? [punch[1]] : [punch[0]];
  return {
    idle: pick([0, 1]),
    run: pick([2, 3, 4, 5]),
    jump: pick([6]),
    punch,
    kick: pick([9, 10]),
    flyingKick: pick([11, 12]),
    special: pick([13, 14]),
    hurt: pick([15]),
    ko: pick([15]),
    windup: [punch[0]],
    strike
  };
}

export function framePixelIndex(slot, fx, fy) {
  const col = slot % GRID_COLS;
  const row = Math.floor(slot / GRID_COLS);
  return (row * FRAME_H + fy) * SHEET_W + col * FRAME_W + fx;
}

/// Swap the pixels of two frames on one character sheet (used by the
/// editor's arrange mode to reorder imported sprites).
export function swapCharacterFrames(char, slotA, slotB) {
  if (slotA === slotB) return;
  if (slotA < 0 || slotA >= FRAME_COUNT || slotB < 0 || slotB >= FRAME_COUNT) return;
  const pixels = char.pixels;
  for (let fy = 0; fy < FRAME_H; fy++) {
    for (let fx = 0; fx < FRAME_W; fx++) {
      const a = framePixelIndex(slotA, fx, fy);
      const b = framePixelIndex(slotB, fx, fy);
      const tmp = pixels[a];
      pixels[a] = pixels[b];
      pixels[b] = tmp;
    }
  }
}

/// Delete one frame from a character: every later frame shifts up one slot,
/// the last slot is cleared and the character's frame count drops by one.
/// Returns false when the character only has a single frame left.
export function deleteCharacterFrame(char, slot) {
  if (!char) return false;
  const count = clampFrameCount(char.frameCount);
  if (count <= 1) return false;
  if (slot < 0 || slot >= count) return false;
  const px = char.pixels;
  for (let s = slot; s < count - 1; s++) {
    for (let fy = 0; fy < FRAME_H; fy++) {
      const srcRow = framePixelIndex(s + 1, 0, fy);
      const dstRow = framePixelIndex(s, 0, fy);
      for (let fx = 0; fx < FRAME_W; fx++) {
        px[dstRow + fx] = px[srcRow + fx];
      }
    }
  }
  for (let fy = 0; fy < FRAME_H; fy++) {
    const row = framePixelIndex(count - 1, 0, fy);
    px.fill(0, row, row + FRAME_W);
  }
  char.frameCount = count - 1;
  return true;
}

/// Insert a blank frame after the given slot: every later frame shifts down
/// one slot, the new slot is cleared and the character's frame count grows by
/// one. Returns the slot of the new blank frame, or -1 when the sheet is full.
export function insertBlankFrameAfter(char, slot) {
  if (!char) return -1;
  const count = clampFrameCount(char.frameCount);
  if (count >= FRAME_COUNT) return -1;
  const n = Number(slot);
  const insertAt = Number.isFinite(n)
    ? Math.max(0, Math.min(count, Math.round(n) + 1))
    : count;
  const px = char.pixels;
  for (let s = count - 1; s >= insertAt; s--) {
    for (let fy = 0; fy < FRAME_H; fy++) {
      const srcRow = framePixelIndex(s, 0, fy);
      const dstRow = framePixelIndex(s + 1, 0, fy);
      for (let fx = 0; fx < FRAME_W; fx++) {
        px[dstRow + fx] = px[srcRow + fx];
      }
    }
  }
  for (let fy = 0; fy < FRAME_H; fy++) {
    const row = framePixelIndex(insertAt, 0, fy);
    px.fill(0, row, row + FRAME_W);
  }
  char.frameCount = count + 1;
  return insertAt;
}

/// Re-pack a ten-frame sheet saved by an older version into the sixteen-frame
/// layout, copying each old role to its new slot and leaving the extra frames
/// empty. The sheet dimensions did not change, only the slot meaning.
export function migrateLegacySheet(pixels) {
  const out = new Uint8Array(SHEET_W * SHEET_H);
  if (!pixels || typeof pixels.length !== 'number') return out;
  for (const oldSlotKey of Object.keys(LEGACY_SLOT_MAP)) {
    const oldSlot = Number(oldSlotKey);
    const newSlot = LEGACY_SLOT_MAP[oldSlot];
    for (let fy = 0; fy < FRAME_H; fy++) {
      for (let fx = 0; fx < FRAME_W; fx++) {
        out[framePixelIndex(newSlot, fx, fy)] =
          pixels[framePixelIndex(oldSlot, fx, fy)] || 0;
      }
    }
  }
  return out;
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
  // opaque colours.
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

function sanitizeRect(r, fallback) {
  if (!r || typeof r !== 'object') return cloneRect(fallback);
  const x = Number(r.x);
  const y = Number(r.y);
  const w = Number(r.w);
  const h = Number(r.h);
  if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) {
    return cloneRect(fallback);
  }
  return { x, y, w, h };
}

function sanitizePalette(src) {
  const palette = new Array(PALETTE_SIZE).fill(null);
  if (!src) return palette;
  for (let i = 1; i < PALETTE_SIZE; i++) {
    const c = src[i];
    palette[i] = typeof c === 'string' && c ? c : null;
  }
  return palette;
}

const KO_CRY_OPTIONS = new Set(['default', 'gruff', 'high', 'raspy', 'silent']);

/// The KO cry each character can be set to: the growth of a knock-out yell.
/// `default` is the cry the game has always played, `silent` is no voice.
export const KO_CRIES = [
  { id: 'default', label: 'DEFAULT' },
  { id: 'gruff', label: 'GRUFF' },
  { id: 'high', label: 'HIGH' },
  { id: 'raspy', label: 'RASPY' },
  { id: 'silent', label: 'SILENT' }
];

export const DEFAULT_KO_CRY = 'default';

/// The KO cry a fighter plays when it is knocked out, falling back to the
/// default cry for any character that cannot be found.
export function koCryForCharacter(charId) {
  const char = characters.get(charId) || null;
  return char ? normalizeKoCry(char.koCry) : DEFAULT_KO_CRY;
}

export function normalizeKoCry(value) {
  return KO_CRY_OPTIONS.has(value) ? value : 'default';
}

function normalizeRole(id, role) {
  if (role === 'player' || role === 'enemy' || role === 'boss') return role;
  if (id === 'player') return 'player';
  if (id.startsWith('boss')) return 'boss';
  return 'enemy';
}

/// Per-frame attack boxes for slots 7..14 (Punch A/B, Kick A/B, Fly A/B,
/// Special A/B). Older saves store one box pair per attack move instead of
/// per frame: both frames of that move inherit the saved pair.
function buildAttackFrames(srcShapes, baseHurtbox) {
  const frames = {};
  for (const slot of ATTACK_SLOTS) {
    const key = ATTACK_BY_SLOT[slot];
    const legacy = srcShapes && srcShapes.attacks ? srcShapes.attacks[key] : null;
    const saved = srcShapes && srcShapes.frames ? srcShapes.frames[slot] : null;
    const hitFallback = sanitizeRect(legacy && legacy.hitbox, DEFAULT_HITBOXES[key]);
    const hurtFallback = sanitizeRect(legacy && legacy.hurtbox, baseHurtbox);
    frames[slot] = {
      hitbox: sanitizeRect(saved && saved.hitbox, hitFallback),
      hurtbox: sanitizeRect(saved && saved.hurtbox, hurtFallback)
    };
  }
  return frames;
}

function makeCharacter(id, name, builtin, role) {
  const pixels = new Uint8Array(SHEET_W * SHEET_H);
  if (builtin && builtin.pixels) {
    pixels.set(builtin.pixels.subarray(0, pixels.length));
  }

  const palette = sanitizePalette(builtin && builtin.palette);

  const srcShapes = builtin && builtin.shapes ? builtin.shapes : null;
  const baseHurtbox = sanitizeRect(
    srcShapes && srcShapes.baseHurtbox,
    DEFAULT_HURTBOX
  );
  const frames = buildAttackFrames(srcShapes, baseHurtbox);

  return {
    id,
    name,
    role: normalizeRole(id, role),
    frameCount: clampFrameCount(builtin && builtin.frameCount),
    koCry: normalizeKoCry(builtin && builtin.koCry),
    pixels,
    palette,
    shapes: {
      baseHurtbox,
      frames
    }
  };
}

const characters = new Map();
let builtinTemplates = new Map();
let ready = false;
let customCounter = 0;
let enemyCounter = 0;

function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/// Fingerprint of a character's editable state (pixels, palette, shapes and
/// KO cry), used to tell whether a built-in still matches the sheet it ships with.
export function characterFingerprint(char) {
  let h = 2166136261;
  const px = char.pixels;
  for (let i = 0; i < px.length; i++) {
    h ^= px[i];
    h = Math.imul(h, 16777619);
  }
  let pal = '';
  for (let i = 1; i < PALETTE_SIZE; i++) {
    pal += (char.palette[i] || '') + ',';
  }
  h ^= hashString(pal);
  h = Math.imul(h, 16777619);
  h ^= hashString(JSON.stringify(char.shapes));
  h = Math.imul(h, 16777619);
  h ^= hashString(normalizeKoCry(char.koCry));
  h = Math.imul(h, 16777619);
  h ^= clampFrameCount(char.frameCount);
  h = Math.imul(h, 16777619);
  return h >>> 0;
}

export const characterStore = {
  get ready() {
    return ready;
  },

  /// Seed the store with the built-in cast, in roster order: the player
  /// first, then every enemy from the first punk to the rival, then the
  /// bosses. Each entry carries id, name, role, pixels and palette.
  init(list) {
    characters.clear();
    builtinTemplates = new Map();
    customCounter = 0;
    enemyCounter = 0;
    const items = Array.isArray(list)
      ? list
      : Object.keys(list || {}).map((id) => ({
          id,
          name: id === 'player' ? 'REX' : 'PUNK',
          role: id === 'player' ? 'player' : 'enemy',
          ...list[id]
        }));
    for (const def of items) {
      if (!def || typeof def.id !== 'string' || !def.id) continue;
      const role = normalizeRole(def.id, def.role);
      const name = def.name || def.id.toUpperCase();
      const char = makeCharacter(def.id, name, def, role);
      builtinTemplates.set(def.id, {
        name,
        role,
        pixels: def.pixels,
        palette: def.palette,
        hash: characterFingerprint(char)
      });
      characters.set(def.id, char);
    }
    ready = true;
  },

  get(id) {
    return characters.get(id) || null;
  },

  ids() {
    return [...characters.keys()];
  },

  /// Every character that can be fought, built-in enemies and bosses first
  /// and any enemies made in the editor or imported after them.
  enemyIds() {
    const out = [];
    for (const [id, char] of characters) {
      if (char.role === 'enemy' || char.role === 'boss') out.push(id);
    }
    return out;
  },

  isBuiltin(id) {
    return builtinTemplates.has(id);
  },

  /// True when a built-in character is still exactly as shipped (untouched
  /// pixels, palette, shapes and name), so a save can leave it out.
  isDefaultBuiltin(id, char) {
    const template = builtinTemplates.get(id);
    if (!template || !char) return false;
    if (char.name !== template.name) return false;
    return template.hash === characterFingerprint(char);
  },

  /// Put the cast back to the built-in characters only: every built-in is
  /// reset to the sheet, palette, shapes, name and frame count it shipped
  /// with and every character made or imported in the editor is removed.
  /// Returns how many built-in characters are in the restored cast.
  resetToDefaultBuiltins() {
    characterStore.restore([]);
    return builtinTemplates.size;
  },

  /// Remove a character from the whole game. The playable fighter cannot be
  /// deleted so the brawl always has its hero. Returns true when it was
  /// removed.
  deleteCharacter(id) {
    if (!characters.has(id) || id === 'player') return false;
    characters.delete(id);
    return true;
  },

  /// The built-in characters that have been deleted from the cast, so a save
  /// can leave them out instead of bringing them back on load.
  removedBuiltinIds() {
    const out = [];
    for (const id of builtinTemplates.keys()) {
      if (id !== 'player' && !characters.has(id)) out.push(id);
    }
    return out;
  },

  /// Replace the stored characters with saved entries (pixels and palette
  /// already decoded). Built-in characters missing from the list are rebuilt
  /// from the current templates, except any listed as deleted, so the cast is
  /// always complete and in roster order. Returns false when nothing usable
  /// was supplied.
  restore(list, removedBuiltinIds) {
    if (!Array.isArray(list)) return false;
    const next = new Map();
    for (const entry of list) {
      if (!entry || typeof entry !== 'object') continue;
      const id = typeof entry.id === 'string' ? entry.id.trim() : '';
      if (!id || id.length > 60 || next.has(id)) continue;
      const pixels = entry.pixels;
      if (!pixels || typeof pixels.length !== 'number') continue;
      const template = builtinTemplates.get(id);
      const name =
        typeof entry.name === 'string' && entry.name.trim()
          ? entry.name.trim().slice(0, 40)
          : template
            ? template.name
            : id === 'player'
              ? 'REX'
              : id === 'enemy'
                ? 'PUNK'
                : id.toUpperCase();
      next.set(
        id,
        makeCharacter(id, name, {
          pixels: pixels.length >= SHEET_W * SHEET_H ? pixels : null,
          palette: entry.palette,
          shapes: entry.shapes,
          frameCount: entry.frameCount,
          koCry: entry.koCry
        }, entry.role !== undefined ? entry.role : template && template.role)
      );
    }
    if (next.size === 0 && builtinTemplates.size === 0) return false;

    const removed = new Set(
      Array.isArray(removedBuiltinIds)
        ? removedBuiltinIds.filter((id) => typeof id === 'string' && id !== 'player')
        : []
    );

    const ordered = new Map();
    for (const [id, template] of builtinTemplates) {
      if (removed.has(id)) continue;
      if (next.has(id)) ordered.set(id, next.get(id));
      else ordered.set(id, makeCharacter(id, template.name, template, template.role));
    }
    for (const [id, char] of next) {
      if (!ordered.has(id)) ordered.set(id, char);
    }

    let maxCustom = 0;
    let maxEnemy = 0;
    for (const id of ordered.keys()) {
      const mc = /^char-custom-(\d+)$/.exec(id);
      if (mc) maxCustom = Math.max(maxCustom, Number(mc[1]));
      const me = /^char-enemy-(\d+)$/.exec(id);
      if (me) maxEnemy = Math.max(maxEnemy, Number(me[1]));
    }
    characters.clear();
    for (const [id, char] of ordered) characters.set(id, char);
    customCounter = maxCustom;
    enemyCounter = maxEnemy;
    ready = true;
    return true;
  },

  /// Add an imported character sheet to the project. It gets the same 256x512
  /// sheet, 256-slot palette and editable shapes as the built-in fighters, and
  /// joins the enemy roster in the brawl.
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
      palette: data.palette,
      frameCount: data.frameCount,
      shapes: data.shapes,
      koCry: data.koCry
    }, 'enemy');
    characters.set(id, char);
    return char;
  },

  /// Create a new enemy in the character editor by copying another character
  /// sheet (the one being edited), so it starts fully animated and can be
  /// recoloured, repainted or imported over. Joins the brawl's enemy roster.
  createEnemyFrom(sourceId) {
    const source = characters.get(sourceId) || characters.get('enemy') || null;
    let id;
    let n;
    do {
      enemyCounter += 1;
      n = enemyCounter;
      id = `char-enemy-${n}`;
    } while (characters.has(id));

    const pixels = new Uint8Array(SHEET_W * SHEET_H);
    const palette = new Array(PALETTE_SIZE).fill(null);
    const shapes = {
      baseHurtbox: cloneRect(DEFAULT_HURTBOX),
      frames: {}
    };
    for (const slot of ATTACK_SLOTS) {
      const key = ATTACK_BY_SLOT[slot];
      shapes.frames[slot] = {
        hitbox: cloneRect(DEFAULT_HITBOXES[key]),
        hurtbox: cloneRect(DEFAULT_HURTBOX)
      };
    }
    if (source) {
      pixels.set(source.pixels);
      for (let i = 1; i < PALETTE_SIZE; i++) palette[i] = source.palette[i];
      shapes.baseHurtbox = cloneRect(source.shapes.baseHurtbox);
      for (const slot of ATTACK_SLOTS) {
        shapes.frames[slot] = {
          hitbox: cloneRect(source.shapes.frames[slot].hitbox),
          hurtbox: cloneRect(source.shapes.frames[slot].hurtbox)
        };
      }
    }
    const char = {
      id,
      name: `NEW ENEMY ${n}`,
      role: 'enemy',
      frameCount: source ? clampFrameCount(source.frameCount) : FRAME_COUNT,
      koCry: normalizeKoCry(source && source.koCry),
      pixels,
      palette,
      shapes
    };
    characters.set(id, char);
    return char;
  }
};
