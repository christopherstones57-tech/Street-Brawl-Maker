// Draws props: indexed pixel-art props with their current palette, and the
// full-resolution picture props loaded from houses/ and props/ straight from
// their canvases with smooth scaling so their detail is kept. Edits made in
// the prop editor are picked up the next time the textures are refreshed.

import { propStore } from './propStore.js';
import { PALETTE_SIZE, hexToRgb } from '../characters/characterStore.js';

let scratchCanvas = null;
let scratchCtx = null;

function ensureScratch() {
  if (!scratchCanvas) {
    scratchCanvas = document.createElement('canvas');
    scratchCanvas.width = 128;
    scratchCanvas.height = 128;
    scratchCtx = scratchCanvas.getContext('2d');
    scratchCtx.imageSmoothingEnabled = false;
  }
}

function buildImageData(ctx, prop) {
  const image = ctx.createImageData(prop.width, prop.height);
  const data = image.data;
  const pixels = prop.pixels;
  const rgb = new Array(PALETTE_SIZE);
  for (let i = 1; i < PALETTE_SIZE; i++) {
    const hex = prop.palette[i];
    if (hex !== null) {
      const c = hexToRgb(hex);
      if (c) rgb[i] = c;
    }
  }
  const total = prop.width * prop.height;
  for (let i = 0; i < total; i++) {
    const idx = pixels[i];
    if (idx === 0) continue;
    const c = rgb[idx];
    if (!c) continue;
    const o = i * 4;
    data[o] = c[0];
    data[o + 1] = c[1];
    data[o + 2] = c[2];
    data[o + 3] = 255;
  }
  return image;
}

export function propTextureKey(id) {
  return `prop-${id}`;
}

/// Draw one prop model at the requested rectangle on any 2D canvas.
export function drawPropModel(ctx, prop, dx, dy, dw, dh, alpha = 1) {
  if (!prop) return;
  if (prop.imageBacked) {
    if (!prop.image) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(prop.image, 0, 0, prop.width, prop.height, dx, dy, dw, dh);
    ctx.restore();
    return;
  }
  ensureScratch();
  if (scratchCanvas.width < prop.width || scratchCanvas.height < prop.height) {
    scratchCanvas.width = Math.max(scratchCanvas.width, prop.width);
    scratchCanvas.height = Math.max(scratchCanvas.height, prop.height);
    scratchCtx = scratchCanvas.getContext('2d');
    scratchCtx.imageSmoothingEnabled = false;
  }
  scratchCtx.clearRect(0, 0, prop.width, prop.height);
  scratchCtx.putImageData(buildImageData(scratchCtx, prop), 0, 0);

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(scratchCanvas, 0, 0, prop.width, prop.height, dx, dy, dw, dh);
  ctx.restore();
}

/// Draw a stored prop by id.
export function drawProp(ctx, propId, dx, dy, dw, dh, alpha = 1) {
  const prop = propStore.get(propId);
  if (prop) drawPropModel(ctx, prop, dx, dy, dw, dh, alpha);
}

/// Flatten one indexed prop into an RGBA canvas at its native size. A
/// full-resolution picture prop already is its own native canvas.
export function renderPropCanvas(prop) {
  if (prop.imageBacked) {
    if (prop.image) return prop.image;
    const empty = document.createElement('canvas');
    empty.width = Math.max(1, prop.width);
    empty.height = Math.max(1, prop.height);
    return empty;
  }
  const canvas = document.createElement('canvas');
  canvas.width = prop.width;
  canvas.height = prop.height;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.putImageData(buildImageData(ctx, prop), 0, 0);
  return canvas;
}

/// Register/replace a texture for every prop in the store. Call at boot and
/// whenever the street is rebuilt so palette edits show up in the game.
/// Picture props keep their full-resolution texture with smooth filtering.
export function refreshPropTextures(scene) {
  for (const id of propStore.ids()) {
    const prop = propStore.get(id);
    if (!prop) continue;
    const key = propTextureKey(id);
    if (prop.imageBacked) {
      let tex = scene.textures.exists(key) ? scene.textures.get(key) : null;
      if (!tex) {
        tex = scene.textures.addCanvas(key, renderPropCanvas(prop));
      }
      if (
        tex &&
        tex.setFilter &&
        typeof Phaser !== 'undefined' &&
        Phaser.Textures &&
        Phaser.Textures.FilterMode
      ) {
        tex.setFilter(Phaser.Textures.FilterMode.LINEAR);
      }
      continue;
    }
    if (scene.textures.exists(key)) scene.textures.remove(key);
    scene.textures.addCanvas(key, renderPropCanvas(prop));
  }
}
