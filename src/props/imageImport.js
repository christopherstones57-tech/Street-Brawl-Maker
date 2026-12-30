// Helpers for turning an imported picture or sprite sheet into project data:
// crop/slice regions, fit them into props (up to 128x128) or the sixteen 64x128
// frames of a new character sheet, and quantise the result.

import {
  FRAME_W,
  FRAME_H,
  SHEET_W,
  SHEET_H,
  FRAME_COUNT,
  GRID_COLS
} from '../characters/characterStore.js';
import { PROP_MAX_SIZE } from './propStore.js';
import { canvasToIndexed } from './quantize.js';

/// One cell of a cols x rows sprite-sheet grid, in source pixels. Boundaries
/// are floored so adjacent cells never overlap or leave gaps.
export function cellRect(index, cols, rows, srcW, srcH) {
  const col = index % cols;
  const row = Math.floor(index / cols);
  const x0 = Math.floor((col * srcW) / cols);
  const x1 = Math.floor(((col + 1) * srcW) / cols);
  const y0 = Math.floor((row * srcH) / rows);
  const y1 = Math.floor(((row + 1) * srcH) / rows);
  return {
    x: x0,
    y: y0,
    w: Math.max(1, x1 - x0),
    h: Math.max(1, y1 - y0)
  };
}

/// Build an indexed prop from a region of the source image. Large regions are
/// scaled down to stay inside PROP_MAX_SIZE; small pixel art keeps its size.
export function buildPropData(sourceCanvas, region) {
  const w = Math.max(1, Math.round(region.w));
  const h = Math.max(1, Math.round(region.h));
  const scale = Math.min(1, PROP_MAX_SIZE / w, PROP_MAX_SIZE / h);
  const outW = Math.max(1, Math.round(w * scale));
  const outH = Math.max(1, Math.round(h * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(sourceCanvas, region.x, region.y, region.w, region.h, 0, 0, outW, outH);
  const { pixels, palette } = canvasToIndexed(canvas);
  return { width: outW, height: outH, pixels, palette };
}

/// Build a full 256x512 indexed character sheet (and its palette) from up to
/// sixteen regions. Each region is scaled to fit a 64x128 cell and bottom-aligned
/// so an imported figure stands on the same feet line as the built-in art.
export function buildCharacterData(sourceCanvas, regions) {
  const sheet = document.createElement('canvas');
  sheet.width = SHEET_W;
  sheet.height = SHEET_H;
  const ctx = sheet.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  const count = Math.min(FRAME_COUNT, regions.length);
  for (let i = 0; i < count; i++) {
    const r = regions[i];
    if (!r || r.w < 1 || r.h < 1) continue;
    const slot = i;
    const col = slot % GRID_COLS;
    const row = Math.floor(slot / GRID_COLS);
    const scale = Math.min(FRAME_W / r.w, FRAME_H / r.h);
    const dw = Math.max(1, Math.min(FRAME_W, Math.round(r.w * scale)));
    const dh = Math.max(1, Math.min(FRAME_H, Math.round(r.h * scale)));
    const dx = col * FRAME_W + Math.floor((FRAME_W - dw) / 2);
    const dy = row * FRAME_H + (FRAME_H - dh);
    ctx.drawImage(sourceCanvas, r.x, r.y, r.w, r.h, dx, dy, dw, dh);
  }

  const { pixels, palette } = canvasToIndexed(sheet);
  return { pixels, palette };
}
