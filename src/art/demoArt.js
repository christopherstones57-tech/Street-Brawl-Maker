// The baked demo artwork: the cloud strips and animated skyline layers, plus
// the dimensions of the old baked props kept only to recognise and upgrade
// older saves. Houses and street props now come from the high-resolution
// pictures in houses/ and props/ (see src/props/imageProps.js). Decoding is
// asynchronous (gzip), so BootScene awaits ensureDemoArtLoaded() before the
// stage layers are used.

import { PALETTE_SIZE, hexToRgb } from '../characters/characterStore.js';
import { DEMO_ART_CHUNKS } from './demoArtData.js';

export const DEMO_BUILDING_IDS = [
  'shop-fruit',
  'house-peach',
  'video-arcade',
  'highrise',
  'house-coral',
  'shop-tv',
  'garage',
  'house-residents',
  'shop-launderette',
  'shop-phone',
  'baths',
  'shop-pawn',
  'house-ochre'
];

export const DEMO_ROADSIDE_IDS = [
  'tree-oak',
  'tree-maple',
  'street-bench',
  'tree-cherry',
  'hydrant',
  'tree-pine',
  'bin-wheelie',
  'phone-box',
  'tree-poplar',
  'bin-litter',
  'ladder-wood',
  'ladder-metal',
  'ladder-red'
];

/// The old baked buildings and street props that were retired when the game
/// moved to the high-resolution pictures in houses/ and props/. Saved projects
/// drop them from the prop library, and placed old buildings are swapped for
/// the houses in houses/ so older streets keep their houses.
export const OLD_BUILDING_PROP_IDS = [
  ...DEMO_BUILDING_IDS,
  'brick-house',
  'storefront',
  'hotel',
  'arcade',
  'office'
];

export const OLD_ROADSIDE_PROP_IDS = [
  ...DEMO_ROADSIDE_IDS,
  'streetlight',
  'trash-can',
  'parked-car',
  'sign',
  'bench',
  'tree',
  'fire-hydrant',
  'telephone-box'
];

export function isRetiredBuildingProp(id) {
  return OLD_BUILDING_PROP_IDS.includes(id);
}

export function isRetiredRoadsideProp(id) {
  return OLD_ROADSIDE_PROP_IDS.includes(id);
}

export function isRetiredDemoProp(id) {
  return id === 'dog' || isRetiredBuildingProp(id) || isRetiredRoadsideProp(id);
}

export const DEMO_LAYER_KEYS = {
  clouds: 'builtin:clouds',
  skyline: 'builtin:skyline'
};

const demoProps = [];
const demoScales = new Map();
const demoLayers = new Map();

let loaded = false;
let loadPromise = null;

function base64ToBytes(text) {
  const bin = atob(text);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function gunzip(bytes) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('DecompressionStream is not available');
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

function expandPalette(list) {
  const palette = new Array(PALETTE_SIZE).fill(null);
  if (Array.isArray(list)) {
    for (let i = 0; i < list.length && i + 1 < PALETTE_SIZE; i++) {
      if (typeof list[i] === 'string' && list[i]) palette[i + 1] = list[i];
    }
  }
  return palette;
}

/// Decode a compact run-length stream (value byte, then a varint run length)
/// back into one palette slot per pixel.
function decodeRle(bytes, expectedLength) {
  const out = new Uint8Array(expectedLength);
  let offset = 0;
  let i = 0;
  while (i < bytes.length && offset < expectedLength) {
    const value = bytes[i++];
    let run = 0;
    let shift = 0;
    let b = 0;
    do {
      if (i >= bytes.length) return out;
      b = bytes[i++];
      run |= (b & 127) << shift;
      shift += 7;
    } while (b & 128);
    const end = Math.min(expectedLength, offset + run);
    out.fill(value, offset, end);
    offset = end;
  }
  return out;
}

function readPixels(block, item) {
  const size = item.w * item.h;
  if (item.mode === 'raw') {
    const out = new Uint8Array(size);
    out.set(block.subarray(0, Math.min(block.length, size)));
    return out;
  }
  return decodeRle(block, size);
}

function indexedCanvas(width, height, pixels, palette) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(width, height);
  const rgb = new Array(PALETTE_SIZE);
  for (let i = 1; i < PALETTE_SIZE; i++) {
    const hex = palette[i];
    if (hex) {
      const c = hexToRgb(hex);
      if (c) rgb[i] = c;
    }
  }
  const total = width * height;
  for (let i = 0; i < total; i++) {
    const idx = pixels[i];
    if (!idx) continue;
    const c = rgb[idx];
    if (!c) continue;
    const o = i * 4;
    image.data[o] = c[0];
    image.data[o + 1] = c[1];
    image.data[o + 2] = c[2];
    image.data[o + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

function parseChunk(bytes) {
  if (bytes.length < 4) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerLength = view.getUint32(0, true);
  if (4 + headerLength > bytes.length) return null;
  const headerText = new TextDecoder().decode(bytes.subarray(4, 4 + headerLength));
  const header = JSON.parse(headerText);
  let offset = 4 + headerLength;
  const nextBlock = (length) => {
    const block = bytes.subarray(offset, offset + length);
    offset += length;
    return block;
  };
  return { header, nextBlock };
}

function takeStill(item, nextBlock) {
  if (!item) return null;
  const block = nextBlock(item.len);
  const pixels = readPixels(block, item);
  const palette = expandPalette(item.pal);
  const canvas = indexedCanvas(item.w, item.h, pixels, palette);
  return { width: item.w, height: item.h, canvas };
}

function takeAnimation(item, nextBlock) {
  if (!item) return null;
  const frames = [];
  for (const frame of item.frames || []) {
    const block = nextBlock(frame.len);
    const pixels = readPixels(block, { ...frame, w: item.w, h: item.h });
    const palette = expandPalette(frame.pal || item.pal);
    frames.push(indexedCanvas(item.w, item.h, pixels, palette));
  }
  if (frames.length === 0) return null;
  const delays = Array.isArray(item.delays) && item.delays.length === frames.length
    ? item.delays.map((d) => Math.max(20, Number(d) || 100))
    : frames.map(() => 100);
  const total = delays.reduce((sum, d) => sum + d, 0);
  return {
    width: item.w,
    height: item.h,
    frames,
    delays,
    total,
    animated: frames.length > 1
  };
}

async function decodeAllChunks() {
  const props = [];
  const scales = new Map();
  const layers = new Map();
  for (const encoded of DEMO_ART_CHUNKS) {
    if (typeof encoded !== 'string' || !encoded) continue;
    const raw = await gunzip(base64ToBytes(encoded));
    const parsed = parseChunk(raw);
    if (!parsed) continue;
    const { header, nextBlock } = parsed;

    for (const item of header.props || []) {
      const block = nextBlock(item.len);
      // The street dog was dropped from the game; skip its baked prop.
      if (item.id === 'dog') continue;
      const pixels = readPixels(block, item);
      // The demo bench is kept as street-bench so it cannot clash with the
      // retired code-drawn bench id.
      const id = item.id === 'bench' ? 'street-bench' : item.id;
      props.push({
        id,
        name: item.name,
        width: item.w,
        height: item.h,
        pixels,
        palette: expandPalette(item.pal),
        builtin: true
      });
      scales.set(id, Math.round((Number(item.scale) || 1) * 10) / 10);
    }

    const cloudsFair = takeStill(header.cloudsFair, nextBlock);
    if (cloudsFair) layers.set('cloudsFair', cloudsFair);
    const cloudsStorm = takeStill(header.cloudsStorm, nextBlock);
    if (cloudsStorm) layers.set('cloudsStorm', cloudsStorm);

    const skyline = takeAnimation(header.skyline, nextBlock);
    if (skyline) layers.set('skyline', skyline);
  }
  return { props, scales, layers };
}

/// Decode the baked artwork once so the clouds, skyline and old-save
/// metadata are ready. Resolves true when the art is ready, false when
/// decompression failed.
export function ensureDemoArtLoaded() {
  if (loaded) return Promise.resolve(demoProps.length > 0 || demoLayers.size > 0);
  if (!loadPromise) {
    loadPromise = decodeAllChunks()
      .then((data) => {
        for (const prop of data.props) {
          if (!demoProps.some((p) => p.id === prop.id)) demoProps.push(prop);
        }
        for (const [id, scale] of data.scales) demoScales.set(id, scale);
        for (const [key, asset] of data.layers) demoLayers.set(key, asset);
        loaded = true;
        return demoProps.length > 0 || demoLayers.size > 0;
      })
      .catch(() => {
        loaded = true;
        return false;
      });
  }
  return loadPromise;
}

export function isDemoArtLoaded() {
  return loaded;
}

/// The stored size of an old baked demo prop, used to recognise untouched
/// demo stages saved before the houses/ and props/ pictures replaced them.
export function demoArtDimensions(propId) {
  const prop = demoProps.find((p) => p.id === propId);
  return prop ? { width: prop.width, height: prop.height } : null;
}

export function demoArtScale(propId) {
  return demoScales.get(propId) || 0;
}

/// Resolve a built-in demo layer picture: the clouds (fair or storm by the
/// stage weather) or the animated skyline with its flapping flags.
export function getDemoLayerAsset(value, weatherId) {
  if (value === DEMO_LAYER_KEYS.clouds) {
    const stormy = weatherId === 'rain' || weatherId === 'storm';
    const asset = demoLayers.get(stormy ? 'cloudsStorm' : 'cloudsFair');
    return asset ? { type: 'still', canvas: asset.canvas, width: asset.width, height: asset.height } : null;
  }
  if (value === DEMO_LAYER_KEYS.skyline) {
    const asset = demoLayers.get('skyline');
    if (!asset || !asset.frames[0]) return null;
    if (asset.frames.length > 1) {
      return {
        type: 'animated',
        gif: {
          width: asset.width,
          height: asset.height,
          frames: asset.frames,
          delays: asset.delays,
          total: asset.total
        }
      };
    }
    return { type: 'still', canvas: asset.frames[0], width: asset.width, height: asset.height };
  }
  return null;
}

export function isDemoLayerKey(value) {
  return typeof value === 'string' && value.indexOf('builtin:') === 0;
}
