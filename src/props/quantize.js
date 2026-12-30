// Turns RGBA image data into indexed pixel art: a flat Uint8Array of palette
// slots plus a 256-entry palette (slot 0 transparent, 1..255 opaque colours).
// Small pixel-art images keep their exact colours; images with more than 255
// colours are reduced to a fixed 3-3-2 colour cube so imports always fit.

import { PALETTE_SIZE, rgbToHex } from '../characters/characterStore.js';

export function quantizeRgba(data, width, height) {
  const total = width * height;
  const pixels = new Uint8Array(total);
  const palette = new Array(PALETTE_SIZE).fill(null);

  const exact = new Map();
  const bucketR = new Float64Array(255);
  const bucketG = new Float64Array(255);
  const bucketB = new Float64Array(255);
  const bucketN = new Float64Array(255);
  let exactMode = true;

  for (let i = 0; i < total; i++) {
    const o = i * 4;
    if (data[o + 3] < 8) continue;
    const r = data[o];
    const g = data[o + 1];
    const b = data[o + 2];

    let bucket = ((r >> 5) << 5) | ((g >> 5) << 2) | (b >> 6);
    if (bucket === 255) bucket = 254;
    bucketR[bucket] += r;
    bucketG[bucket] += g;
    bucketB[bucket] += b;
    bucketN[bucket] += 1;

    if (exactMode) {
      const key = (r << 16) | (g << 8) | b;
      if (!exact.has(key)) {
        if (exact.size >= 255) exactMode = false;
        else exact.set(key, 0);
      }
    }
  }

  if (exactMode) {
    let idx = 1;
    for (const key of exact.keys()) {
      const r = (key >> 16) & 255;
      const g = (key >> 8) & 255;
      const b = key & 255;
      palette[idx] = rgbToHex(r, g, b);
      exact.set(key, idx);
      idx++;
    }
    for (let i = 0; i < total; i++) {
      const o = i * 4;
      if (data[o + 3] < 8) continue;
      const key = (data[o] << 16) | (data[o + 1] << 8) | data[o + 2];
      pixels[i] = exact.get(key) || 0;
    }
    return { pixels, palette };
  }

  const slotByBucket = new Int16Array(255);
  let idx = 1;
  for (let b = 0; b < 255; b++) {
    if (bucketN[b] === 0) continue;
    const r = Math.round(bucketR[b] / bucketN[b]);
    const g = Math.round(bucketG[b] / bucketN[b]);
    const bl = Math.round(bucketB[b] / bucketN[b]);
    palette[idx] = rgbToHex(r, g, bl);
    slotByBucket[b] = idx;
    idx++;
  }
  for (let i = 0; i < total; i++) {
    const o = i * 4;
    if (data[o + 3] < 8) continue;
    let bucket =
      ((data[o] >> 5) << 5) | ((data[o + 1] >> 5) << 2) | (data[o + 2] >> 6);
    if (bucket === 255) bucket = 254;
    pixels[i] = slotByBucket[bucket];
  }
  return { pixels, palette };
}

/// Quantise a canvas as drawn by the built-in art routines or an import.
export function canvasToIndexed(canvas) {
  const ctx = canvas.getContext('2d');
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  return quantizeRgba(data, canvas.width, canvas.height);
}
