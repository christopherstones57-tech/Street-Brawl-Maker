// Turns RGBA image data into indexed pixel art: a flat Uint8Array of palette
// slots plus a 256-entry palette (slot 0 transparent, 1..255 opaque colours).
// Images with up to 255 distinct colours keep them exactly; richer images
// (antialiased sprites, photos) are reduced with median-cut colour reduction
// so smooth shading survives inside the 255-colour budget.

import { PALETTE_SIZE, rgbToHex } from '../characters/characterStore.js';

const BUCKET_COUNT = 1 << 15; // 5 bits per channel

function makeBox(colors, indices) {
  let minR = 255;
  let maxR = 0;
  let minG = 255;
  let maxG = 0;
  let minB = 255;
  let maxB = 0;
  let count = 0;
  for (const i of indices) {
    const c = colors[i];
    if (c.r < minR) minR = c.r;
    if (c.r > maxR) maxR = c.r;
    if (c.g < minG) minG = c.g;
    if (c.g > maxG) maxG = c.g;
    if (c.b < minB) minB = c.b;
    if (c.b > maxB) maxB = c.b;
    count += c.count;
  }
  const dr = maxR - minR;
  const dg = maxG - minG;
  const db = maxB - minB;
  let channel = 0;
  let range = dr;
  if (dg > range) {
    channel = 1;
    range = dg;
  }
  if (db > range) {
    channel = 2;
    range = db;
  }
  return { indices, count, channel, range };
}

function splitBox(colors, box) {
  const ch = box.channel;
  const chKey = ch === 0 ? 'r' : ch === 1 ? 'g' : 'b';
  const sorted = box.indices.slice().sort((a, b) => colors[a][chKey] - colors[b][chKey]);
  const half = box.count / 2;
  let acc = 0;
  let cut = 0;
  for (let i = 0; i < sorted.length - 1; i++) {
    acc += colors[sorted[i]].count;
    cut = i + 1;
    if (acc >= half) break;
  }
  cut = Math.max(1, Math.min(sorted.length - 1, cut));
  return [sorted.slice(0, cut), sorted.slice(cut)];
}

function medianCut(data, total, pixels, palette, maxColors) {
  const sumsR = new Float64Array(BUCKET_COUNT);
  const sumsG = new Float64Array(BUCKET_COUNT);
  const sumsB = new Float64Array(BUCKET_COUNT);
  const counts = new Float64Array(BUCKET_COUNT);
  for (let i = 0; i < total; i++) {
    const o = i * 4;
    if (data[o + 3] < 8) continue;
    const bucket =
      ((data[o] >> 3) << 10) | ((data[o + 1] >> 3) << 5) | (data[o + 2] >> 3);
    sumsR[bucket] += data[o];
    sumsG[bucket] += data[o + 1];
    sumsB[bucket] += data[o + 2];
    counts[bucket] += 1;
  }

  const colors = [];
  const allIndices = [];
  for (let b = 0; b < BUCKET_COUNT; b++) {
    const n = counts[b];
    if (n === 0) continue;
    allIndices.push(colors.length);
    colors.push({
      r: sumsR[b] / n,
      g: sumsG[b] / n,
      b: sumsB[b] / n,
      count: n,
      bucket: b
    });
  }

  let boxes = [makeBox(colors, allIndices)];
  while (boxes.length < maxColors) {
    let best = -1;
    let bestScore = -1;
    for (let i = 0; i < boxes.length; i++) {
      const box = boxes[i];
      if (box.indices.length < 2 || box.range <= 0) continue;
      const score = box.range * Math.sqrt(box.count);
      if (score > bestScore) {
        bestScore = score;
        best = i;
      }
    }
    if (best < 0) break;
    const box = boxes[best];
    const [left, right] = splitBox(colors, box);
    boxes.splice(best, 1, makeBox(colors, left), makeBox(colors, right));
  }

  const bucketSlot = new Int16Array(BUCKET_COUNT);
  let idx = 1;
  for (const box of boxes) {
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    for (const i of box.indices) {
      const c = colors[i];
      r += c.r * c.count;
      g += c.g * c.count;
      b += c.b * c.count;
      n += c.count;
    }
    if (n <= 0) continue;
    palette[idx] = rgbToHex(r / n, g / n, b / n);
    for (const i of box.indices) bucketSlot[colors[i].bucket] = idx;
    idx++;
  }

  for (let i = 0; i < total; i++) {
    const o = i * 4;
    if (data[o + 3] < 8) continue;
    const bucket =
      ((data[o] >> 3) << 10) | ((data[o + 1] >> 3) << 5) | (data[o + 2] >> 3);
    pixels[i] = bucketSlot[bucket];
  }
  return { pixels, palette };
}

export function quantizeRgba(data, width, height) {
  const total = width * height;
  const pixels = new Uint8Array(total);
  const palette = new Array(PALETTE_SIZE).fill(null);

  const exact = new Map();
  let tooMany = false;
  for (let i = 0; i < total; i++) {
    const o = i * 4;
    if (data[o + 3] < 8) continue;
    const key = (data[o] << 16) | (data[o + 1] << 8) | data[o + 2];
    if (!exact.has(key)) {
      if (exact.size >= PALETTE_SIZE - 1) {
        tooMany = true;
        break;
      }
      exact.set(key, 0);
    }
  }

  if (!tooMany) {
    let idx = 1;
    for (const key of exact.keys()) {
      palette[idx] = rgbToHex((key >> 16) & 255, (key >> 8) & 255, key & 255);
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

  return medianCut(data, total, pixels, palette, PALETTE_SIZE - 1);
}

/// Quantise a canvas as drawn by the built-in art routines or an import.
export function canvasToIndexed(canvas) {
  const ctx = canvas.getContext('2d');
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  return quantizeRgba(data, canvas.width, canvas.height);
}
