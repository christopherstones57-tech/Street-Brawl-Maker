// Default fighter sprites shipped as PNG sprite sheets in characters/. Every
// sheet is a horizontal strip of sixteen poses (one per game frame, left to
// right, 320x512 each). Each pose is cut out, its white backdrop removed,
// scaled into the game's 64x128 frame cell on the shared feet line and
// quantised into the editable 256-colour indexed 256x512 sheet.

import {
  SHEET_W,
  SHEET_H,
  FRAME_W,
  FRAME_H,
  GRID_COLS,
  FRAME_COUNT
} from '../characters/characterStore.js';
import { canvasToIndexed } from '../props/quantize.js';

const SHEET_DIR = 'characters/';

// Roster character id -> sprite sheet file in characters/. Rex, the nineteen
// street enemies and the three bosses all use the imported sheets.
export const CHARACTER_SHEET_FILES = {
  player: 'red_bandana_fighter_horizontal_16_frames.png',
  enemy: 'union_jack_punk_horizontal_16_frames_corrected.png',
  'enemy-skater': 'hip_check_wrestler_horizontal_16_frames.png',
  'enemy-dancer': 'bunny_kick_heroine_horizontal_16_frames.png',
  'enemy-biker': 'heavyweight_headbutter_horizontal_16_frames.png',
  'enemy-thug': 'evil_street_enforcer_horizontal_16_frames.png',
  'enemy-guard': 'masked_chainsaw_villain_horizontal_16_frames.png',
  'enemy-gangster': 'sad_custard_pie_clown_horizontal_16_frames.png',
  'enemy-boxer': 'champion_boxer_horizontal_16_frames.png',
  'enemy-soldier': 'tartan_brawler_horizontal_16_frames.png',
  'enemy-punkette': 'punk_dropkick_villain_horizontal_16_frames.png',
  'enemy-ninja': 'silver_knife_villain_horizontal_16_frames.png',
  'enemy-cyborg': 'dark_sword_knight_horizontal_16_frames.png',
  'enemy-warden': 'violet_villain_horizontal_16_frames.png',
  'enemy-baller': 'home_run_brawler_horizontal_16_frames.png',
  'enemy-bruiser': 'giant_fist_combo_brawler_horizontal_16_frames.png',
  'enemy-rival': 'nightmare_claw_villain_horizontal_16_frames.png',
  'enemy-foreman': 'foreman_demolition_brawler_horizontal_16_frames.png',
  'enemy-neon': 'neon_fury_horizontal_16_frames.png',
  'enemy-vip': 'viper_gangster_horizontal_16_frames.png',
  'boss-dragon': 'black_dragon_boss_horizontal_16_frames.png',
  'boss-ironjaw': 'ironjaw_cyborg_boss_horizontal_16_frames.png',
  'boss-crusher': 'crusher_king_boss_horizontal_16_frames.png'
};

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Could not load sprite sheet ${src}`));
    img.src = src;
  });
}

// A pixel counts as backdrop when it is already transparent or a light,
// near-neutral white/grey. Only backdrop connected to the frame border is
// cleared, so white clothes and faces inside the dark outline stay intact.
function isBackdrop(data, o) {
  const a = data[o + 3];
  if (a < 16) return true;
  const r = data[o];
  const g = data[o + 1];
  const b = data[o + 2];
  const min = Math.min(r, g, b);
  const max = Math.max(r, g, b);
  return min >= 198 && max - min <= 34;
}

/// Flood-fill the white backdrop out from the frame's border, leaving the
/// sprite and everything enclosed by its outline untouched.
function stripWhiteBackdrop(data, w, h) {
  const total = w * h;
  const visited = new Uint8Array(total);
  const stack = new Int32Array(total);
  let top = 0;
  const push = (i) => {
    if (visited[i]) return;
    if (!isBackdrop(data, i * 4)) return;
    visited[i] = 1;
    stack[top++] = i;
  };
  for (let x = 0; x < w; x++) {
    push(x);
    push((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    push(y * w);
    push(y * w + w - 1);
  }
  while (top > 0) {
    const i = stack[--top];
    const o = i * 4;
    data[o] = 0;
    data[o + 1] = 0;
    data[o + 2] = 0;
    data[o + 3] = 0;
    const x = i % w;
    const y = (i - x) / w;
    if (x > 0) push(i - 1);
    if (x < w - 1) push(i + 1);
    if (y > 0) push(i - w);
    if (y < h - 1) push(i + w);
  }
}

function alphaBounds(data, w, h) {
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if (data[(row + x) * 4 + 3] <= 48) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return x1 >= x0 && y1 >= y0 ? { x0, y0, x1, y1 } : null;
}

/// Cut the sixteen poses out of one horizontal strip, removing each pose's
/// white backdrop, and return the pose canvases plus their shared content
/// bounds (so every frame is scaled and stood on the same feet line).
function cutFrames(img) {
  const width = img.naturalWidth || img.width;
  const height = img.naturalHeight || img.height;
  if (!width || !height) throw new Error('Sprite sheet is empty');
  const fw = Math.floor(width / FRAME_COUNT);
  const fh = height;
  // The sheets are sixteen tall frames side by side; anything else is not a
  // sheet this game can slice safely and falls back to the painted art.
  if (fw < 24 || fw * 1.6 < fh) {
    throw new Error('Unexpected sprite sheet layout');
  }

  const frames = [];
  const bounds = [];
  let shared = null;
  for (let i = 0; i < FRAME_COUNT; i++) {
    const canvas = document.createElement('canvas');
    canvas.width = fw;
    canvas.height = fh;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, i * fw, 0, fw, fh, 0, 0, fw, fh);
    const image = ctx.getImageData(0, 0, fw, fh);
    stripWhiteBackdrop(image.data, fw, fh);
    const b = alphaBounds(image.data, fw, fh);
    ctx.putImageData(image, 0, 0);
    frames.push(canvas);
    bounds.push(b);
    if (b) {
      if (!shared) {
        shared = { ...b };
      } else {
        shared.x0 = Math.min(shared.x0, b.x0);
        shared.y0 = Math.min(shared.y0, b.y0);
        shared.x1 = Math.max(shared.x1, b.x1);
        shared.y1 = Math.max(shared.y1, b.y1);
      }
    }
  }
  if (!shared) throw new Error('Sprite sheet has no visible frames');
  return { frames, bounds, shared, fw, fh };
}

/// Draw the sixteen cleaned poses into the game's 256x512 sheet, bottom
/// aligned on the feet line and keeping the idle pose centred on the feet
/// origin so left/right flipping and attack boxes line up with the art.
function composeSheet({ frames, bounds, shared }) {
  const sheet = document.createElement('canvas');
  sheet.width = SHEET_W;
  sheet.height = SHEET_H;
  const ctx = sheet.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const bw = shared.x1 - shared.x0 + 1;
  const bh = shared.y1 - shared.y0 + 1;
  const scale = Math.min((FRAME_W - 2) / bw, (FRAME_H - 4) / bh);
  const dw = bw * scale;
  const dh = bh * scale;

  const idle = bounds[0] || shared;
  const idleCx = (idle.x0 + idle.x1) / 2;
  let offX = FRAME_W / 2 - (idleCx - shared.x0) * scale;
  offX = Math.max(0, Math.min(FRAME_W - dw, offX));
  if (!Number.isFinite(offX)) offX = (FRAME_W - dw) / 2;
  const offY = FRAME_H - 3 - dh;

  for (let slot = 0; slot < FRAME_COUNT; slot++) {
    if (!bounds[slot]) continue;
    const col = slot % GRID_COLS;
    const row = Math.floor(slot / GRID_COLS);
    ctx.drawImage(
      frames[slot],
      shared.x0,
      shared.y0,
      bw,
      bh,
      col * FRAME_W + offX,
      row * FRAME_H + offY,
      dw,
      dh
    );
  }
  return sheet;
}

/// Build one character's indexed sheet from an already loaded horizontal
/// sixteen-pose strip, using the same backdrop removal, fitting and
/// quantising as the built-in sheets. Returns { pixels, palette }.
export function buildStripCharacter(img) {
  const cut = cutFrames(img);
  const sheet = composeSheet(cut);
  return canvasToIndexed(sheet);
}

/// Build one character's indexed sheet (pixels + 256-colour palette) from its
/// PNG sprite sheet in characters/. Rejects when the image cannot be loaded or
/// does not look like a sixteen-frame strip.
export async function buildSheetCharacter(file) {
  const img = await loadImage(`${SHEET_DIR}${file}`);
  return buildStripCharacter(img);
}
