// Turns the indexed character sheets into canvases and in-game frame textures.
// Every frame drawn here comes from the current editable sheet + palette, so
// changes made in the character editor show up the next time a brawl starts.

import {
  characterStore,
  FRAME_W,
  FRAME_H,
  SHEET_W,
  GRID_COLS,
  PALETTE_SIZE,
  FRAME_COUNT,
  frameTextureKey,
  hexToRgb,
  clampFrameCount
} from './characterStore.js';

let sourceCanvas = null;
let sourceCtx = null;

function ensureSource() {
  if (!sourceCanvas) {
    sourceCanvas = document.createElement('canvas');
    sourceCanvas.width = FRAME_W;
    sourceCanvas.height = FRAME_H;
    sourceCtx = sourceCanvas.getContext('2d');
    sourceCtx.imageSmoothingEnabled = false;
  }
  return sourceCanvas;
}

/// Rebuild the 64x128 RGBA source canvas for one sheet frame.
function renderFrameSource(charId, slot) {
  const char = characterStore.get(charId);
  const canvas = ensureSource();
  const ctx = sourceCtx;
  if (!char || slot < 0 || slot >= FRAME_COUNT) {
    ctx.clearRect(0, 0, FRAME_W, FRAME_H);
    return canvas;
  }

  const image = ctx.createImageData(FRAME_W, FRAME_H);
  const data = image.data;
  const pixels = char.pixels;

  // Parse only the palette entries this character actually has.
  const rgb = new Array(PALETTE_SIZE);
  for (let i = 1; i < PALETTE_SIZE; i++) {
    const hex = char.palette[i];
    if (hex !== null) rgb[i] = hexToRgb(hex);
  }

  const col = slot % GRID_COLS;
  const row = Math.floor(slot / GRID_COLS);
  const sourceX = col * FRAME_W;
  const sourceY = row * FRAME_H;

  for (let fy = 0; fy < FRAME_H; fy++) {
    const sheetRow = (sourceY + fy) * SHEET_W + sourceX;
    const outRow = fy * FRAME_W * 4;
    for (let fx = 0; fx < FRAME_W; fx++) {
      const idx = pixels[sheetRow + fx];
      if (idx === 0) continue;
      const c = rgb[idx];
      if (!c) continue;
      const o = outRow + fx * 4;
      data[o] = c[0];
      data[o + 1] = c[1];
      data[o + 2] = c[2];
      data[o + 3] = 255;
    }
  }

  ctx.clearRect(0, 0, FRAME_W, FRAME_H);
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/// Draw one indexed frame into any 2D canvas at the requested rectangle.
export function drawFrame(ctx, charId, slot, dx, dy, dw, dh, alpha = 1) {
  const src = renderFrameSource(charId, slot);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(src, 0, 0, FRAME_W, FRAME_H, dx, dy, dw, dh);
  ctx.restore();
}

/// Register/replace the sixteen runtime frame textures for every character in
/// the project. Safe to call when no brawl sprites are alive (at boot and before
/// a new run).
export function refreshCharacterTextures(scene) {
  for (const charId of characterStore.ids()) {
    const char = characterStore.get(charId);
    const count = char ? clampFrameCount(char.frameCount) : FRAME_COUNT;
    for (let slot = 0; slot < FRAME_COUNT; slot++) {
      const key = frameTextureKey(charId, slot);
      if (scene.textures.exists(key)) scene.textures.remove(key);
      if (slot >= count) continue;
      const canvas = document.createElement('canvas');
      canvas.width = FRAME_W;
      canvas.height = FRAME_H;
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingEnabled = false;
      drawFrame(ctx, charId, slot, 0, 0, FRAME_W, FRAME_H, 1);
      scene.textures.addCanvas(key, canvas);
    }
  }
}
