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
  migrateLegacySheet
} from '../characters/characterStore.js';
import { isBuiltinCharacterId } from '../characters/roster.js';
import { propStore, PROP_MAX_SIZE } from '../props/propStore.js';
import { stageStore } from '../stage/stageStore.js';
import {
  getMusicVolume,
  musicEnabled,
  applyMusicSettings
} from '../audio/music.js';
import { getSfxVolume, setSfxVolume } from '../audio/sfx.js';

export const PROJECT_STORAGE_KEY = 'street-brawl-maker.project.v1';
export const PROJECT_FORMAT = 'street-brawl-maker-project';
export const PROJECT_FILE_VERSION = 2;
export const PROJECT_FILE_NAME = 'street-brawl-maker-project.json';

let highScore = 0;
let autoSaveEnabled = false;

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
  const attacks = {};
  if (shapes.attacks && typeof shapes.attacks === 'object') {
    for (const key of Object.keys(shapes.attacks)) {
      const a = shapes.attacks[key];
      if (!a || typeof a !== 'object') continue;
      attacks[key] = { hitbox: rect(a.hitbox), hurtbox: rect(a.hurtbox) };
    }
  }
  return { baseHurtbox: rect(shapes.baseHurtbox), attacks };
}

function cloneStage(stage) {
  return {
    width: stage.width,
    weather: stage.weather,
    start: { x: stage.start.x, y: stage.start.y },
    layers: (stage.layers || []).map((l) => ({ ...l })),
    props: (stage.props || []).map((p) => ({ ...p })),
    waves: (stage.waves || []).map((w) => ({ ...w }))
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
      shapes: cloneShapes(char.shapes)
    };
  });
  const props = propStore.ids().map((id) => {
    const prop = propStore.get(id);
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
    props,
    stage: cloneStage(stageStore.stage),
    settings: {
      musicVolume: getMusicVolume(),
      sfxVolume: getSfxVolume(),
      musicEnabled: musicEnabled(),
      highScore
    }
  };
}

function prepareCharacters(list, legacy) {
  if (!Array.isArray(list)) return null;
  const out = [];
  let sawDefault = false;
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    if (!id || id.length > 60) continue;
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
      frameCount: item.frameCount,
      pixels,
      palette: restorePalette(item.palette),
      shapes: cloneShapes(item.shapes)
    });
  }
  if (legacy) return out;
  return out.length > 0 || sawDefault ? out : null;
}

function prepareProps(list) {
  if (!Array.isArray(list)) return null;
  const out = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    if (!id || id.length > 60) continue;
    const width = Math.round(Number(item.width));
    const height = Math.round(Number(item.height));
    if (
      !Number.isFinite(width) ||
      !Number.isFinite(height) ||
      width < 1 ||
      height < 1 ||
      width > PROP_MAX_SIZE ||
      height > PROP_MAX_SIZE
    ) {
      continue;
    }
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
  return out.length > 0 ? out : null;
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
  const characters = prepareCharacters(data.characters, legacy);
  if (!characters) {
    return { ok: false, error: 'That project file has no readable characters.' };
  }
  const props = prepareProps(data.props);
  if (!props) {
    return { ok: false, error: 'That project file has no readable props.' };
  }

  if (!characterStore.restore(characters)) {
    return { ok: false, error: 'Could not load the characters in that project.' };
  }
  if (!propStore.restore(props)) {
    return { ok: false, error: 'Could not load the props in that project.' };
  }
  if (!stageStore.restore(stage)) {
    return { ok: false, error: 'Could not load the stage in that project.' };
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
  const savedHigh = Number(settings.highScore);
  if (settings.highScore !== undefined) {
    highScore = Number.isFinite(savedHigh) ? Math.max(0, Math.floor(savedHigh)) : 0;
  }
  return { ok: true };
}

/// Save the live project to this device's local storage.
export function saveProject() {
  try {
    const data = serializeProject();
    localStorage.setItem(PROJECT_STORAGE_KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

/// Load the project saved on this device, if there is one.
export function loadProject() {
  try {
    const raw = localStorage.getItem(PROJECT_STORAGE_KEY);
    if (!raw) return false;
    const data = JSON.parse(raw);
    return applyProject(data).ok;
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

/// Record a finished run's score. Returns the current best and whether this
/// run set a new one; a new best is saved to the device right away.
export function submitScore(score) {
  const value = Math.max(0, Math.floor(Number(score) || 0));
  if (value > highScore) {
    highScore = value;
    saveProject();
    return { highScore, isNewBest: true };
  }
  return { highScore, isNewBest: false };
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

/// Read, apply and save a project JSON file chosen by the user.
export async function importProjectFile(file) {
  if (!file) return { ok: false, error: 'No file chosen.' };
  if (file.size && file.size > 8 * 1024 * 1024) {
    return { ok: false, error: 'That project file is too large.' };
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
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: 'That file is not valid project JSON.' };
  }
  const result = applyProject(data);
  if (!result.ok) return result;
  saveProject();
  return { ok: true };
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
