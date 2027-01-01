// Project persistence and sharing. The whole editable project — every
// character sheet, prop, the stage and the audio/high-score settings — is
// serialised to a small JSON document (pixel buffers run-length encoded and
// base64 packed) that can be saved on the device, exported as a file and
// imported back to back up or share a custom game.

import {
  characterStore,
  SHEET_W,
  SHEET_H,
  PALETTE_SIZE,
  FRAME_COUNT,
  migrateLegacySheet,
  normalizeKoCry
} from '../characters/characterStore.js';
import { isBuiltinCharacterId } from '../characters/roster.js';
import { propStore, PROP_MAX_SIZE } from '../props/propStore.js';
import { buildBuiltinProps } from '../props/imageProps.js';
import { buildCharacterData, buildPropData, cellRect } from '../props/imageImport.js';
import { buildStripCharacter } from '../art/spriteSheets.js';
import { isRetiredDemoProp } from '../art/demoArt.js';
import { stageStore, isLegacyDemoStage, isDemoDefaultStage } from '../stage/stageStore.js';
import {
  getMusicVolume,
  musicEnabled,
  applyMusicSettings
} from '../audio/music.js';
import { getSfxVolume, setSfxVolume } from '../audio/sfx.js';
import { DIFFICULTY_ORDER } from '../combat.js';

export const PROJECT_STORAGE_KEY = 'street-brawl-maker.project.v1';
export const SLOTS_STORAGE_KEY = 'street-brawl-maker.slots.v1';
export const MAX_PROJECT_SLOTS = 6;
const SLOT_KEY_PREFIX = 'street-brawl-maker.slot.';
export const PROJECT_FORMAT = 'street-brawl-maker-project';
export const PROJECT_FILE_VERSION = 5;
export const PROJECT_FILE_NAME = 'street-brawl-maker-project.json';
export const DLC_FORMAT = 'street-brawl-maker-dlc';
export const DLC_FILE_VERSION = 1;

let highScore = 0;
let bestCombo = 0;
let playerFighter = 'player';
// True while running an exported standalone game: its baked project is loaded
// on start and nothing is written to the device, so playing an export never
// touches the editor app's own saved project on the same PC.
let standaloneMode = false;
// Personal bests kept for the RECORDS screen, each with the time it was set.
let runRecords = {
  highScoreAt: 0,
  bestComboAt: 0,
  clearTimeMs: 0,
  clearTimeAt: 0,
  enemies: 0,
  enemiesAt: 0,
  props: 0,
  propsAt: 0
};
let difficulty = 'medium';
let autoSaveEnabled = false;
let slotsState = null;

function clamp01(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

function bytesToBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const part = bytes.subarray(i, i + chunk);
    binary += String.fromCharCode.apply(null, part);
  }
  return btoa(binary);
}

function base64ToBytes(text) {
  const bin = atob(text);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i) & 255;
  }
  return out;
}

/// Run-length encode an indexed pixel buffer as 4-byte records (value, then a
/// 24-bit run length) packed into base64. Flat colour areas compress to a few
/// bytes, which keeps whole sprite sheets tiny in storage and project files.
export function encodePixels(pixels) {
  if (!pixels || typeof pixels.length !== 'number') return '';
  const records = [];
  let i = 0;
  while (i < pixels.length) {
    const value = pixels[i] & 255;
    let run = 1;
    while (
      i + run < pixels.length &&
      (pixels[i + run] & 255) === value &&
      run < 0xffffff
    ) {
      run += 1;
    }
    records.push(value, run & 255, (run >> 8) & 255, (run >> 16) & 255);
    i += run;
  }
  return bytesToBase64(Uint8Array.from(records));
}

export function decodePixels(text, expectedLength) {
  if (typeof text !== 'string' || !text) return null;
  let bytes;
  try {
    bytes = base64ToBytes(text);
  } catch {
    return null;
  }
  if (bytes.length % 4 !== 0) return null;
  const out = new Uint8Array(expectedLength);
  let offset = 0;
  for (let i = 0; i < bytes.length; i += 4) {
    const value = bytes[i];
    const run = bytes[i + 1] | (bytes[i + 2] << 8) | (bytes[i + 3] << 16);
    if (run < 1 || offset + run > expectedLength) return null;
    out.fill(value, offset, offset + run);
    offset += run;
  }
  return offset === expectedLength ? out : null;
}

function serializePalette(palette) {
  const out = new Array(PALETTE_SIZE).fill(null);
  if (!palette) return out;
  for (let i = 1; i < PALETTE_SIZE; i++) {
    const c = palette[i];
    out[i] = typeof c === 'string' ? c : null;
  }
  return out;
}

function restorePalette(saved) {
  const out = new Array(PALETTE_SIZE).fill(null);
  if (!Array.isArray(saved)) return out;
  for (let i = 1; i < PALETTE_SIZE && i < saved.length; i++) {
    const c = saved[i];
    out[i] = typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : null;
  }
  return out;
}

function cloneShapes(shapes) {
  if (!shapes || typeof shapes !== 'object') return undefined;
  const rect = (r) =>
    r && typeof r === 'object' ? { x: r.x, y: r.y, w: r.w, h: r.h } : undefined;
  // Per-frame attack boxes (slots 7..14) are the current form; older saves
  // and packs carry one box pair per attack move and are migrated on load.
  const frames = {};
  if (shapes.frames && typeof shapes.frames === 'object') {
    for (const slot of Object.keys(shapes.frames)) {
      const f = shapes.frames[slot];
      if (!f || typeof f !== 'object') continue;
      frames[slot] = { hitbox: rect(f.hitbox), hurtbox: rect(f.hurtbox) };
    }
  }
  const attacks = {};
  if (shapes.attacks && typeof shapes.attacks === 'object') {
    for (const key of Object.keys(shapes.attacks)) {
      const a = shapes.attacks[key];
      if (!a || typeof a !== 'object') continue;
      attacks[key] = { hitbox: rect(a.hitbox), hurtbox: rect(a.hurtbox) };
    }
  }
  const out = { baseHurtbox: rect(shapes.baseHurtbox), frames };
  if (Object.keys(attacks).length > 0) out.attacks = attacks;
  return out;
}

function cloneStage(stage) {
  return {
    width: stage.width,
    weather: stage.weather,
    start: { x: stage.start.x, y: stage.start.y },
    layers: (stage.layers || []).map((l) => ({ ...l })),
    props: (stage.props || []).map((p) => ({ ...p })),
    waves: (stage.waves || []).map((w) => ({ ...w })),
    pickups: (stage.pickups || []).map((p) => ({ ...p }))
  };
}

/// Build the portable project document from the live stores.
export function serializeProject() {
  const characters = characterStore.ids().map((id) => {
    const char = characterStore.get(id);
    if (characterStore.isDefaultBuiltin(id, char)) {
      return {
        id: char.id,
        name: char.name,
        role: char.role,
        default: true
      };
    }
    return {
      id: char.id,
      name: char.name,
      role: char.role,
      frameCount: char.frameCount,
      pixels: encodePixels(char.pixels),
      palette: serializePalette(char.palette),
      shapes: cloneShapes(char.shapes),
      koCry: normalizeKoCry(char.koCry)
    };
  });
  const props = propStore.ids().map((id) => {
    const prop = propStore.get(id);
    if (prop.imageBacked) {
      return {
        id: prop.id,
        name: prop.name,
        width: prop.width,
        height: prop.height,
        builtin: true,
        imageBacked: true,
        kind: prop.kind
      };
    }
    return {
      id: prop.id,
      name: prop.name,
      width: prop.width,
      height: prop.height,
      pixels: encodePixels(prop.pixels),
      palette: serializePalette(prop.palette),
      builtin: Boolean(prop.builtin)
    };
  });
  return {
    format: PROJECT_FORMAT,
    version: PROJECT_FILE_VERSION,
    savedAt: new Date().toISOString(),
    characters,
    removedCharacters: characterStore.removedBuiltinIds(),
    props,
    stage: cloneStage(stageStore.stage),
    settings: {
      musicVolume: getMusicVolume(),
      sfxVolume: getSfxVolume(),
      musicEnabled: musicEnabled(),
      difficulty,
      highScore,
      bestCombo,
      playerFighter: getPlayerFighter(),
      records: { ...runRecords }
    }
  };
}

function isCustomCharacterId(id) {
  return /^char-(custom|enemy)-\d+$/.test(id);
}

function prepareCharacters(list, legacy, refreshCast) {
  if (!Array.isArray(list)) return null;
  const out = [];
  let sawDefault = false;
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    if (!id || id.length > 60) continue;
    // Older saves hold the old cast (older sheets, painted fighters and
    // retired bosses): drop every non-custom character so the whole cast is
    // rebuilt fresh from the sprite sheets in characters/.
    if (refreshCast && !isCustomCharacterId(id)) continue;
    // Old saves keep the old ten-frame built-ins; refresh those with the new
    // sixteen-frame cast while carrying custom characters over.
    if (legacy && isBuiltinCharacterId(id)) continue;
    // An untouched built-in is rebuilt from its shipped sheet on load.
    if (!legacy && item.default === true && isBuiltinCharacterId(id)) {
      sawDefault = true;
      continue;
    }
    let pixels = decodePixels(item.pixels, SHEET_W * SHEET_H);
    if (!pixels) continue;
    if (legacy) pixels = migrateLegacySheet(pixels);
    out.push({
      id,
      name: typeof item.name === 'string' ? item.name : '',
      role: typeof item.role === 'string' ? item.role : undefined,
      koCry: normalizeKoCry(item.koCry),
      frameCount: item.frameCount,
      pixels,
      palette: restorePalette(item.palette),
      shapes: cloneShapes(item.shapes)
    });
  }
  if (legacy) return out;
  return out.length > 0 || sawDefault || refreshCast ? out : null;
}

function prepareProps(list) {
  if (!Array.isArray(list)) return null;
  const out = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    if (!id || id.length > 60) continue;
    // The old baked buildings, street props, the street dog and the retired
    // code-drawn props are no longer part of the built-in library; drop them
    // from older saves so only the high-resolution houses/ and props/ pictures
    // remain.
    if (isRetiredDemoProp(id)) continue;
    const width = Math.round(Number(item.width));
    const height = Math.round(Number(item.height));
    if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) {
      continue;
    }
    if (item.imageBacked) {
      out.push({
        id,
        name: typeof item.name === 'string' ? item.name : '',
        width,
        height,
        builtin: true,
        imageBacked: true,
        kind: item.kind === 'house' ? 'house' : 'prop'
      });
      continue;
    }
    if (width > PROP_MAX_SIZE || height > PROP_MAX_SIZE) continue;
    const pixels = decodePixels(item.pixels, width * height);
    if (!pixels) continue;
    out.push({
      id,
      name: typeof item.name === 'string' ? item.name : '',
      width,
      height,
      pixels,
      palette: restorePalette(item.palette),
      builtin: Boolean(item.builtin)
    });
  }
  return out;
}

/// Validate and apply a project document to the stores. Everything is decoded
/// before any store is touched so a malformed file cannot half-replace the
/// project. Returns { ok: true } or { ok: false, error }.
export function applyProject(data) {
  if (!data || typeof data !== 'object') {
    return { ok: false, error: 'That file is not a Street Brawl Maker project.' };
  }
  if (data.format !== PROJECT_FORMAT) {
    return { ok: false, error: 'That file is not a Street Brawl Maker project.' };
  }
  if (
    typeof data.version !== 'number' ||
    !Number.isFinite(data.version) ||
    data.version < 1
  ) {
    return { ok: false, error: 'That project file has an unknown format.' };
  }
  if (data.version > PROJECT_FILE_VERSION) {
    return {
      ok: false,
      error: 'That project was made with a newer version of the game.'
    };
  }
  const stage = data.stage;
  if (
    !stage ||
    typeof stage !== 'object' ||
    !Array.isArray(stage.layers) ||
    !Array.isArray(stage.props) ||
    !Array.isArray(stage.waves)
  ) {
    return { ok: false, error: 'That project file is missing its stage.' };
  }
  const legacy = data.version < 2;
  const refreshCast = data.version < 3;
  const characters = prepareCharacters(data.characters, legacy, refreshCast);
  if (!characters) {
    return { ok: false, error: 'That project file has no readable characters.' };
  }
  const props = prepareProps(data.props);
  if (!props) {
    return { ok: false, error: 'That project file has no readable props.' };
  }

  const removedCharacters = Array.isArray(data.removedCharacters)
    ? data.removedCharacters.filter((id) => typeof id === 'string')
    : [];
  if (!characterStore.restore(characters, removedCharacters)) {
    return { ok: false, error: 'Could not load the characters in that project.' };
  }
  if (!propStore.restore(props)) {
    return { ok: false, error: 'Could not load the props in that project.' };
  }
  if (!stageStore.restore(stage)) {
    return { ok: false, error: 'Could not load the stage in that project.' };
  }
  // The built-in demo street is gone from the app: an untouched demo (or
  // older) default street is swapped for the empty road a new project starts
  // from.
  if (isLegacyDemoStage(stage) || isDemoDefaultStage(stage)) {
    stageStore.init();
  }

  const settings =
    data.settings && typeof data.settings === 'object' ? data.settings : {};
  const musicSettings = {};
  if (settings.musicVolume !== undefined) {
    musicSettings.volume = clamp01(settings.musicVolume);
  }
  if (settings.musicEnabled !== undefined) {
    musicSettings.enabled = Boolean(settings.musicEnabled);
  }
  if (musicSettings.volume !== undefined || musicSettings.enabled !== undefined) {
    applyMusicSettings(musicSettings);
  }
  if (settings.sfxVolume !== undefined) {
    setSfxVolume(clamp01(settings.sfxVolume));
  }
  if (typeof settings.difficulty === 'string' && DIFFICULTY_ORDER.includes(settings.difficulty)) {
    difficulty = settings.difficulty;
  }
  const savedHigh = Number(settings.highScore);
  if (settings.highScore !== undefined) {
    highScore = Number.isFinite(savedHigh) ? Math.max(0, Math.floor(savedHigh)) : 0;
  }
  const savedCombo = Number(settings.bestCombo);
  if (settings.bestCombo !== undefined) {
    bestCombo = Number.isFinite(savedCombo) ? Math.max(0, Math.floor(savedCombo)) : 0;
  }
  const savedFighter = typeof settings.playerFighter === 'string' ? settings.playerFighter : '';
  playerFighter =
    savedFighter && characterStore.get(savedFighter) ? savedFighter : 'player';
  const savedRecords =
    settings.records && typeof settings.records === 'object' ? settings.records : {};
  const recNum = (value) => {
    const n = Number(value);
    return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
  };
  runRecords = {
    highScoreAt: recNum(savedRecords.highScoreAt),
    bestComboAt: recNum(savedRecords.bestComboAt),
    clearTimeMs: recNum(savedRecords.clearTimeMs),
    clearTimeAt: recNum(savedRecords.clearTimeAt),
    enemies: recNum(savedRecords.enemies),
    enemiesAt: recNum(savedRecords.enemiesAt),
    props: recNum(savedRecords.props),
    propsAt: recNum(savedRecords.propsAt)
  };
  return { ok: true };
}

// ------------------------------------------------------------ project slots
//
// Every saved game lives in its own slot: the slot index (ids, names, last
// save times and card stats) sits in one small key and each slot's project
// document in a key of its own, so a broken or huge project cannot take the
// others down with it.

function slotStorageKey(id) {
  return `${SLOT_KEY_PREFIX}${id}`;
}

/// Card numbers for a project document, read straight from its data without
/// loading it into the live stores.
function statsFromProject(data) {
  const stats = { highScore: 0, characters: 0, props: 0, waves: 0, weather: 'clear' };
  if (!data || typeof data !== 'object') return stats;
  const stage = data.stage && typeof data.stage === 'object' ? data.stage : {};
  const settings = data.settings && typeof data.settings === 'object' ? data.settings : {};
  const saved = Number(settings.highScore);
  stats.highScore = Number.isFinite(saved) ? Math.max(0, Math.floor(saved)) : 0;
  stats.characters = Array.isArray(data.characters) ? data.characters.length : 0;
  stats.props = Array.isArray(data.props) ? data.props.length : 0;
  stats.waves = Array.isArray(stage.waves) ? stage.waves.length : 0;
  stats.weather = typeof stage.weather === 'string' ? stage.weather : 'clear';
  return stats;
}

function cleanSlot(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = typeof raw.id === 'string' ? raw.id.trim().slice(0, 40) : '';
  if (!id) return null;
  const name =
    typeof raw.name === 'string' && raw.name.trim()
      ? raw.name.trim().slice(0, 24)
      : id.toUpperCase();
  const savedAt = Number(raw.savedAt);
  const src = raw.stats && typeof raw.stats === 'object' ? raw.stats : {};
  const hs = Number(src.highScore);
  return {
    id,
    name,
    savedAt: Number.isFinite(savedAt) ? savedAt : 0,
    stats: {
      highScore: Number.isFinite(hs) ? Math.max(0, Math.floor(hs)) : 0,
      characters: Math.max(0, Math.round(Number(src.characters) || 0)),
      props: Math.max(0, Math.round(Number(src.props) || 0)),
      waves: Math.max(0, Math.round(Number(src.waves) || 0)),
      weather: typeof src.weather === 'string' ? src.weather : 'clear'
    }
  };
}

function saveSlotsState() {
  try {
    if (slotsState) localStorage.setItem(SLOTS_STORAGE_KEY, JSON.stringify(slotsState));
  } catch {
    // Storage full or unavailable: the slot list is rebuilt from what is saved.
  }
}

/// Load the project slots index, creating it on first use and moving a
/// project saved by the old single-project version into the first slot.
function ensureSlots() {
  if (slotsState) return slotsState;
  try {
    const raw = localStorage.getItem(SLOTS_STORAGE_KEY);
    if (raw) {
      const data = JSON.parse(raw);
      if (data && Array.isArray(data.slots)) {
        const slots = data.slots.map(cleanSlot).filter(Boolean).slice(0, MAX_PROJECT_SLOTS);
        if (slots.length > 0) {
          const active = slots.some((s) => s.id === data.active) ? data.active : slots[0].id;
          const nextNumber = Number.isFinite(Number(data.nextNumber))
            ? Math.max(1, Math.floor(Number(data.nextNumber)))
            : slots.length + 1;
          slotsState = { version: 1, nextNumber, active, slots };
          return slotsState;
        }
      }
    }
  } catch {
    // Ignore a broken index and start fresh.
  }
  slotsState = {
    version: 1,
    nextNumber: 2,
    active: 'slot-1',
    slots: [{ id: 'slot-1', name: 'PROJECT 1', savedAt: 0, stats: statsFromProject(null) }]
  };
  try {
    const legacy = localStorage.getItem(PROJECT_STORAGE_KEY);
    if (legacy) {
      localStorage.setItem(slotStorageKey('slot-1'), legacy);
      slotsState.slots[0].savedAt = Date.now();
      slotsState.slots[0].stats = statsFromProject(JSON.parse(legacy));
    }
  } catch {
    // A corrupt old save simply leaves the first slot empty.
  }
  saveSlotsState();
  return slotsState;
}

/// A fresh slot id and name: the next number up, never reused.
function allocateSlot(state) {
  let n = Math.max(1, state.nextNumber || 1);
  while (state.slots.some((s) => s.id === `slot-${n}`)) n += 1;
  state.nextNumber = n + 1;
  return { id: `slot-${n}`, name: `PROJECT ${n}` };
}

/// Write the live project into a slot and refresh that slot's card stats.
function writeSlot(slot) {
  const data = serializeProject();
  localStorage.setItem(slotStorageKey(slot.id), JSON.stringify(data));
  slot.savedAt = Date.now();
  slot.stats = statsFromProject(data);
}

/// Put the live project back to a fresh default: the built-in cast and props,
/// the default stage and a zero high score.
function resetLiveProject() {
  characterStore.restore([]);
  propStore.init(buildBuiltinProps());
  stageStore.reset();
  highScore = 0;
  bestCombo = 0;
  playerFighter = 'player';
  runRecords = {
    highScoreAt: 0,
    bestComboAt: 0,
    clearTimeMs: 0,
    clearTimeAt: 0,
    enemies: 0,
    enemiesAt: 0,
    props: 0,
    propsAt: 0
  };
  difficulty = 'medium';
}

/// Every project slot for the projects screen: the active id, the slot limit
/// and each slot's card data (name, last save time and stats).
export function listProjectSlots() {
  const state = ensureSlots();
  return {
    active: state.active,
    max: MAX_PROJECT_SLOTS,
    slots: state.slots.map((s) => ({
      id: s.id,
      name: s.name,
      savedAt: s.savedAt,
      stats: { ...s.stats }
    }))
  };
}

/// Create a new project in a fresh slot and switch to it: the live project
/// goes back to the defaults and is saved into the new slot.
export function createProjectSlot() {
  const state = ensureSlots();
  if (state.slots.length >= MAX_PROJECT_SLOTS) {
    return { ok: false, error: 'All project slots are full.' };
  }
  saveProject();
  const { id, name } = allocateSlot(state);
  state.slots.push({ id, name, savedAt: 0, stats: statsFromProject(null) });
  state.active = id;
  resetLiveProject();
  saveProject();
  saveSlotsState();
  return { ok: true, id };
}

/// Copy the active project into a new slot, leaving the current one active.
export function duplicateProjectSlot() {
  const state = ensureSlots();
  if (state.slots.length >= MAX_PROJECT_SLOTS) {
    return { ok: false, error: 'All project slots are full.' };
  }
  saveProject();
  const current = state.slots.find((s) => s.id === state.active) || state.slots[0];
  if (!current) return { ok: false, error: 'There is no project to duplicate.' };
  let json = null;
  try {
    json = localStorage.getItem(slotStorageKey(current.id));
  } catch {
    json = null;
  }
  if (!json) return { ok: false, error: 'Save the project before duplicating it.' };
  const { id, name } = allocateSlot(state);
  try {
    localStorage.setItem(slotStorageKey(id), json);
  } catch {
    return { ok: false, error: 'Not enough room to duplicate this project.' };
  }
  state.slots.push({ id, name, savedAt: Date.now(), stats: { ...current.stats } });
  saveSlotsState();
  return { ok: true, id };
}

/// Give a slot a new name.
export function renameProjectSlot(id, name) {
  const state = ensureSlots();
  const slot = state.slots.find((s) => s.id === id);
  if (!slot) return { ok: false, error: 'That project is gone.' };
  const clean = typeof name === 'string' ? name.trim().slice(0, 24) : '';
  if (!clean) return { ok: false, error: 'Type a name for the project.' };
  slot.name = clean;
  saveSlotsState();
  return { ok: true };
}

/// Switch to another slot's project: the current one is saved first, then the
/// chosen slot is loaded into the live stores.
export function loadProjectSlot(id) {
  const state = ensureSlots();
  const slot = state.slots.find((s) => s.id === id);
  if (!slot) return { ok: false, error: 'That project is gone.' };
  if (state.active === id) return { ok: true };
  saveProject();
  let raw = null;
  try {
    raw = localStorage.getItem(slotStorageKey(id));
  } catch {
    raw = null;
  }
  if (raw) {
    try {
      const result = applyProject(JSON.parse(raw));
      if (!result.ok) {
        return { ok: false, error: result.error || 'Could not open that project.' };
      }
    } catch {
      return { ok: false, error: 'Could not open that project.' };
    }
  } else {
    resetLiveProject();
  }
  state.active = id;
  saveProject();
  saveSlotsState();
  return { ok: true };
}

/// Delete a slot and its saved project. Deleting the active project switches
/// to the first remaining slot; the last remaining slot cannot be deleted.
export function deleteProjectSlot(id) {
  const state = ensureSlots();
  if (state.slots.length <= 1) {
    return { ok: false, error: 'Keep at least one project.' };
  }
  const idx = state.slots.findIndex((s) => s.id === id);
  if (idx < 0) return { ok: false, error: 'That project is gone.' };
  state.slots.splice(idx, 1);
  try {
    localStorage.removeItem(slotStorageKey(id));
  } catch {
    // Nothing to clear.
  }
  if (state.active === id) {
    const next = state.slots[0];
    state.active = next.id;
    let applied = false;
    try {
      const raw = localStorage.getItem(slotStorageKey(next.id));
      if (raw) applied = applyProject(JSON.parse(raw)).ok;
    } catch {
      applied = false;
    }
    if (!applied) resetLiveProject();
    saveProject();
  }
  saveSlotsState();
  return { ok: true };
}

/// Save the live project to this device, in the active slot.
export function saveProject() {
  if (standaloneMode) return true;
  try {
    const state = ensureSlots();
    const slot = state.slots.find((s) => s.id === state.active) || state.slots[0];
    if (!slot) return false;
    writeSlot(slot);
    saveSlotsState();
    return true;
  } catch {
    return false;
  }
}

/// Switch the stores into exported-game mode (or back for the editor app).
export function setStandaloneMode(value) {
  standaloneMode = Boolean(value);
}

/// True while this copy is an exported standalone game.
export function isStandaloneMode() {
  return standaloneMode;
}

/// Load the active slot's project from this device, if it has been saved.
export function loadProject() {
  try {
    const state = ensureSlots();
    const slot = state.slots.find((s) => s.id === state.active) || state.slots[0];
    if (!slot) return false;
    const raw = localStorage.getItem(slotStorageKey(slot.id));
    if (!raw) return false;
    return applyProject(JSON.parse(raw)).ok;
  } catch {
    return false;
  }
}

/// Save whenever the page is hidden or closed, so edits made right before
/// leaving the app are not lost. Safe to call more than once.
export function enableAutoSave() {
  if (autoSaveEnabled || typeof window === 'undefined') return;
  autoSaveEnabled = true;
  const onPageHide = () => {
    saveProject();
  };
  const onVisibility = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      saveProject();
    }
  };
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('beforeunload', onPageHide);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibility);
  }
}

export function getHighScore() {
  return highScore;
}

/// The chosen difficulty id: easy, medium or hard.
export function getDifficulty() {
  return difficulty;
}

/// Pick a difficulty (easy, medium or "damn I'm good") and save it with the
/// project right away.
export function setDifficulty(value) {
  if (!DIFFICULTY_ORDER.includes(value) || difficulty === value) return false;
  difficulty = value;
  saveProject();
  return true;
}

/// Record a finished run's score. Returns the current best and whether this
/// run set a new one; a new best is saved to the device right away.
export function submitScore(score) {
  const value = Math.max(0, Math.floor(Number(score) || 0));
  if (value > highScore) {
    highScore = value;
    runRecords.highScoreAt = Date.now();
    saveProject();
    return { highScore, isNewBest: true };
  }
  return { highScore, isNewBest: false };
}

/// The character the player fights as in Play mode, falling back to Rex when
/// the chosen fighter has been deleted from the cast.
export function getPlayerFighter() {
  return characterStore.get(playerFighter) ? playerFighter : 'player';
}

/// Pick the character to fight as in Play mode and save it with the project.
export function setPlayerFighter(id) {
  if (typeof id !== 'string' || !characterStore.get(id)) return false;
  if (playerFighter === id) return true;
  playerFighter = id;
  saveProject();
  return true;
}

/// The longest hit chain ever recorded in this project.
export function getBestCombo() {
  return bestCombo;
}

/// Record a finished run's longest hit chain. Returns the current best and
/// whether this run set a new one; a new best is saved to the device right away.
export function submitBestCombo(combo) {
  const value = Math.max(0, Math.floor(Number(combo) || 0));
  if (value > bestCombo) {
    bestCombo = value;
    runRecords.bestComboAt = Date.now();
    saveProject();
    return { bestCombo, isNewBest: true };
  }
  return { bestCombo, isNewBest: false };
}

/// Record a finished run's other personal bests: fastest clear (only on a win)
/// and the most enemies defeated or props smashed in a single run.
export function submitRunRecords(run) {
  const r = run && typeof run === 'object' ? run : {};
  const now = Date.now();
  let changed = false;
  const timeMs = Math.max(0, Math.floor(Number(r.timeMs) || 0));
  if (r.won && timeMs > 0 && (runRecords.clearTimeMs === 0 || timeMs < runRecords.clearTimeMs)) {
    runRecords.clearTimeMs = timeMs;
    runRecords.clearTimeAt = now;
    changed = true;
  }
  const enemies = Math.max(0, Math.floor(Number(r.enemies) || 0));
  if (enemies > runRecords.enemies) {
    runRecords.enemies = enemies;
    runRecords.enemiesAt = now;
    changed = true;
  }
  const props = Math.max(0, Math.floor(Number(r.props) || 0));
  if (props > runRecords.props) {
    runRecords.props = props;
    runRecords.propsAt = now;
    changed = true;
  }
  if (changed) saveProject();
  return { ...runRecords };
}

/// The active project's personal bests, each with when it was set.
export function getRecords() {
  return {
    highScore,
    highScoreAt: runRecords.highScoreAt,
    bestCombo,
    bestComboAt: runRecords.bestComboAt,
    clearTimeMs: runRecords.clearTimeMs,
    clearTimeAt: runRecords.clearTimeAt,
    enemies: runRecords.enemies,
    enemiesAt: runRecords.enemiesAt,
    props: runRecords.props,
    propsAt: runRecords.propsAt
  };
}

/// Wipe every personal best for the active project.
export function resetRecords() {
  highScore = 0;
  bestCombo = 0;
  runRecords = {
    highScoreAt: 0,
    bestComboAt: 0,
    clearTimeMs: 0,
    clearTimeAt: 0,
    enemies: 0,
    enemiesAt: 0,
    props: 0,
    propsAt: 0
  };
  saveProject();
  return getRecords();
}

/// Download the current project as a JSON file.
export function exportProjectFile() {
  try {
    saveProject();
    const json = JSON.stringify(serializeProject());
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = PROJECT_FILE_NAME;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    return { ok: true };
  } catch {
    return { ok: false, error: 'Could not export the project on this device.' };
  }
}

/// Read a chosen file as JSON text and parse it. Returns { ok, data } or
/// { ok: false, error }.
async function readJsonFile(file) {
  if (!file) return { ok: false, error: 'No file chosen.' };
  if (file.size && file.size > 8 * 1024 * 1024) {
    return { ok: false, error: 'That file is too large.' };
  }
  let text;
  try {
    if (typeof file.text === 'function') {
      text = await file.text();
    } else {
      text = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(reader.error || new Error('read failed'));
        reader.readAsText(file);
      });
    }
  } catch {
    return { ok: false, error: 'Could not read that file.' };
  }
  try {
    return { ok: true, data: JSON.parse(text) };
  } catch {
    return { ok: false, error: 'That file is not valid project JSON.' };
  }
}

/// Read, apply and save a project JSON file chosen by the user.
export async function importProjectFile(file) {
  const read = await readJsonFile(file);
  if (!read.ok) return read;
  const result = applyProject(read.data);
  if (!result.ok) return result;
  saveProject();
  return { ok: true };
}

// ------------------------------------------------------------------ DLC packs
//
// A DLC pack is a small JSON file of extra graphics: character sheets and
// props in the same encoded form as a project file. A shared project file
// works too — its characters and props are added as new custom entries and
// nothing already in the current project is replaced. A DLC can also be a
// PNG picture or a whole folder of them: a sixteen-pose horizontal strip or
// a 256x512 character sheet becomes a new custom character, any other
// picture becomes a new custom prop, and a manifest.json naming its pictures
// gives them those names.

const DLC_PNG_SOURCE_MAX = 1024;

function decodeDlcCharacters(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const pixels = decodePixels(item.pixels, SHEET_W * SHEET_H);
    if (!pixels) continue;
    out.push({
      name: typeof item.name === 'string' ? item.name.trim().slice(0, 40) : '',
      frameCount: item.frameCount,
      pixels,
      palette: restorePalette(item.palette),
      shapes: cloneShapes(item.shapes),
      koCry: normalizeKoCry(item.koCry)
    });
  }
  return out;
}

function decodeDlcProps(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const item of list) {
    if (!item || typeof item !== 'object' || item.imageBacked) continue;
    const width = Math.round(Number(item.width));
    const height = Math.round(Number(item.height));
    if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) {
      continue;
    }
    if (width > PROP_MAX_SIZE || height > PROP_MAX_SIZE) continue;
    const pixels = decodePixels(item.pixels, width * height);
    if (!pixels) continue;
    out.push({
      name: typeof item.name === 'string' ? item.name.trim().slice(0, 40) : '',
      width,
      height,
      pixels,
      palette: restorePalette(item.palette)
    });
  }
  return out;
}

/// Add a decoded DLC pack (or shared project) to the live stores without
/// saving. Returns { ok: true, characters, props } or { ok: false, error }.
function mergeDlc(data) {
  if (!data || typeof data !== 'object') {
    return { ok: false, error: 'That file is not a Street Brawl Maker DLC pack.' };
  }
  const isDlc = data.format === DLC_FORMAT;
  const isProject = data.format === PROJECT_FORMAT;
  if (!isDlc && !isProject) {
    return { ok: false, error: 'That file is not a Street Brawl Maker DLC pack.' };
  }
  if (typeof data.version !== 'number' || !Number.isFinite(data.version) || data.version < 1) {
    return { ok: false, error: 'That DLC file has an unknown format.' };
  }
  if (isDlc && data.version > DLC_FILE_VERSION) {
    return { ok: false, error: 'That DLC pack was made with a newer version of the game.' };
  }
  if (isProject && data.version > PROJECT_FILE_VERSION) {
    return { ok: false, error: 'That project was made with a newer version of the game.' };
  }
  const characters = decodeDlcCharacters(data.characters);
  const props = decodeDlcProps(data.props);
  if (characters.length === 0 && props.length === 0) {
    return { ok: false, error: 'That DLC pack has no characters or props to import.' };
  }
  for (const char of characters) characterStore.addCustom(char);
  for (const prop of props) propStore.addCustom(prop);
  return { ok: true, characters: characters.length, props: props.length };
}

/// Merge a DLC pack (or a shared project file) into the current project and
/// save it. Returns { ok: true, characters, props } or { ok: false, error }.
export function applyDlc(data) {
  const result = mergeDlc(data);
  if (result.ok) saveProject();
  return result;
}

/// A readable name for a picture that did not come with one: the file name
/// without its extension, frame-count suffix or separators.
function dlcNameFromFile(fileName) {
  const base = String(fileName || '')
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/horizontal[\s_-]*16[\s_-]*frames?/gi, '')
    .replace(/16[\s_-]*frames?/gi, '')
    .replace(/\bcorrected\b/gi, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return (base || 'DLC').toUpperCase().slice(0, 28);
}

function loadImageFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read that file.'));
    reader.onload = () => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Could not read that picture.'));
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

/// Draw an image into a canvas no larger than maxSize on its longest side, so
/// huge pictures stay quick to inspect and import.
function scaledImageCanvas(img, maxSize) {
  const iw = Math.max(1, img.naturalWidth || img.width);
  const ih = Math.max(1, img.naturalHeight || img.height);
  const scale = Math.min(1, maxSize / Math.max(iw, ih));
  const w = Math.max(1, Math.round(iw * scale));
  const h = Math.max(1, Math.round(ih * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = scale < 1;
  ctx.drawImage(img, 0, 0, w, h);
  return canvas;
}

/// True when a region of the canvas holds drawn artwork rather than an empty
/// or plain white backdrop.
function regionHasArt(ctx, x0, y0, x1, y1) {
  const w = x1 - x0;
  const h = y1 - y0;
  if (w < 1 || h < 1) return false;
  let data;
  try {
    data = ctx.getImageData(x0, y0, w, h).data;
  } catch {
    return true;
  }
  let count = 0;
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a < 16) continue;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const min = Math.min(r, g, b);
    const max = Math.max(r, g, b);
    if (min >= 198 && max - min <= 34) continue;
    count++;
    if (count >= 16) return true;
  }
  return false;
}

/// Work out what kind of DLC a PNG picture is: a horizontal sixteen-pose
/// strip (the format in characters/), a 256x512 4x4 character sheet, or a
/// prop picture.
function detectPngLayout(canvas) {
  const w = canvas.width;
  const h = canvas.height;
  if (!w || !h) return 'prop';
  const ctx = canvas.getContext('2d');
  const fw = Math.floor(w / 16);
  if (fw >= 24 && fw * 1.6 >= h) {
    let frames = 0;
    for (let i = 0; i < FRAME_COUNT; i++) {
      if (regionHasArt(ctx, i * fw, 0, (i + 1) * fw, h)) frames++;
    }
    if (frames >= 8) return 'strip';
  }
  if (w === SHEET_W && h === SHEET_H) return 'grid';
  return 'prop';
}

/// Turn one PNG picture into DLC content: a character sheet joins the roster
/// as a new custom character, any other picture joins the prop library as a
/// new custom prop. Returns { ok: true, characters, props } or { ok: false }.
async function applyPngDlc(file, name) {
  let img;
  try {
    img = await loadImageFile(file);
  } catch (e) {
    return { ok: false, error: (e && e.message) || 'Could not read that picture.' };
  }
  const cleanName = name || dlcNameFromFile(file && file.name);
  const preview = scaledImageCanvas(img, DLC_PNG_SOURCE_MAX);
  const layout = detectPngLayout(preview);
  if (layout === 'strip') {
    let sheet;
    try {
      sheet = buildStripCharacter(img);
    } catch {
      return { ok: false, error: 'Could not read that sprite sheet.' };
    }
    characterStore.addCustom({
      name: cleanName,
      pixels: sheet.pixels,
      palette: sheet.palette,
      frameCount: FRAME_COUNT
    });
    return { ok: true, characters: 1, props: 0 };
  }
  if (layout === 'grid') {
    const regions = [];
    for (let i = 0; i < FRAME_COUNT; i++) {
      regions.push(cellRect(i, 4, 4, preview.width, preview.height));
    }
    const sheet = buildCharacterData(preview, regions);
    characterStore.addCustom({
      name: cleanName,
      pixels: sheet.pixels,
      palette: sheet.palette,
      frameCount: FRAME_COUNT
    });
    return { ok: true, characters: 1, props: 0 };
  }
  const data = buildPropData(preview, {
    x: 0,
    y: 0,
    w: preview.width,
    h: preview.height
  });
  propStore.addCustom({
    name: cleanName,
    width: data.width,
    height: data.height,
    pixels: data.pixels,
    palette: data.palette
  });
  return { ok: true, characters: 0, props: 1 };
}

function dlcPathOf(file) {
  return String((file && (file.webkitRelativePath || file.name)) || '');
}

function isIgnoredDlcPath(rel) {
  const lower = String(rel || '').toLowerCase();
  if (!lower) return true;
  if (/(^|\/)\./.test(lower)) return true;
  return lower.startsWith('__macosx/') || lower.includes('/__macosx/');
}

function collectManifestNames(list, map) {
  if (!Array.isArray(list)) return;
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const file = typeof item.file === 'string' ? item.file : '';
    const name = typeof item.name === 'string' ? item.name.trim() : '';
    if (!file || !name) continue;
    const base = file.toLowerCase().split('/').pop();
    map.set(base, name.toUpperCase().slice(0, 28));
  }
}

/// Import DLC from one or more chosen files or from a whole folder: JSON
/// packs and shared project files add their characters and props, and PNG
/// pictures become new characters (sprite sheets) or props (pictures). A
/// manifest.json listing picture names is used to name those pictures.
/// onProgress(done, total) is called as each file is handled.
export async function importDlcFiles(files, onProgress) {
  let list = [];
  const isList =
    files &&
    typeof files !== 'string' &&
    typeof files.length === 'number' &&
    typeof files.name !== 'string';
  if (isList) list = Array.from(files).filter(Boolean);
  else if (files) list = [files];
  if (list.length === 0) return { ok: false, error: 'No files chosen.' };
  const single = list.length === 1;
  list = list
    .slice()
    .sort((a, b) => dlcPathOf(a).localeCompare(dlcPathOf(b)));

  const isJsonFile = (file) => {
    const lower = dlcPathOf(file).toLowerCase();
    return file.type === 'application/json' || lower.endsWith('.json');
  };
  const isPngFile = (file) => {
    const lower = dlcPathOf(file).toLowerCase();
    return file.type === 'image/png' || lower.endsWith('.png');
  };
  const total = list.filter(
    (file) => !isIgnoredDlcPath(dlcPathOf(file)) && (isJsonFile(file) || isPngFile(file))
  ).length;
  let handled = 0;
  const progress = () => {
    handled++;
    if (typeof onProgress === 'function') onProgress(handled, total);
  };

  let firstError = null;
  const names = new Map();
  const jsonFiles = [];
  for (const file of list) {
    const rel = dlcPathOf(file);
    if (isIgnoredDlcPath(rel)) continue;
    if (isJsonFile(file)) {
      const read = await readJsonFile(file);
      if (!read.ok) {
        if (!firstError) firstError = read.error;
      } else {
        jsonFiles.push(read.data);
        if (Array.isArray(read.data)) {
          collectManifestNames(read.data, names);
        } else if (read.data && Array.isArray(read.data.items)) {
          collectManifestNames(read.data.items, names);
        }
      }
      progress();
    }
  }

  let characters = 0;
  let props = 0;
  let imported = 0;
  for (const data of jsonFiles) {
    // Manifest files name the pictures beside them; they are not DLC packs.
    if (Array.isArray(data) || (data && !data.format && Array.isArray(data.items))) continue;
    const result = mergeDlc(data);
    if (result.ok) {
      characters += result.characters;
      props += result.props;
      imported += 1;
    } else if (!firstError) {
      firstError = result.error;
    }
  }

  for (const file of list) {
    const rel = dlcPathOf(file);
    if (isIgnoredDlcPath(rel)) continue;
    if (!isPngFile(file)) continue;
    const base = String(file.name || '').toLowerCase();
    const name = names.get(base) || dlcNameFromFile(file.name);
    const result = await applyPngDlc(file, name);
    if (result.ok) {
      characters += result.characters;
      props += result.props;
      imported += 1;
    } else if (!firstError) {
      firstError = result.error;
    }
    progress();
  }

  if (imported === 0) {
    if (single) {
      return {
        ok: false,
        error: firstError || 'That file is not a Street Brawl Maker DLC pack or PNG picture.'
      };
    }
    return {
      ok: false,
      error: firstError || 'No DLC packs or PNG pictures found in that folder.'
    };
  }
  saveProject();
  return { ok: true, characters, props };
}

/// Small snapshot of what the project currently holds, for the project screen.
export function projectSummary() {
  const chars = characterStore.ids();
  const props = propStore.ids();
  const stage = stageStore.stage;
  return {
    characters: chars.length,
    customCharacters: chars.filter((id) => !characterStore.isBuiltin(id)).length,
    props: props.length,
    customProps: props.filter((id) => id.startsWith('prop-custom-')).length,
    waves: stage && Array.isArray(stage.waves) ? stage.waves.length : 0,
    stageProps: stage && Array.isArray(stage.props) ? stage.props.length : 0,
    layers: stage && Array.isArray(stage.layers) ? stage.layers.length : 0,
    weather: stage ? stage.weather : 'clear',
    highScore
  };
}
