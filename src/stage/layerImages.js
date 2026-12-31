// Imported pictures for the stage's background layers (sky, clouds, skyline).
// A layer keeps its picture as a data URL in the project save; imported files
// are scaled down first so they stay a sensible size. PNGs, JPEGs and other
// still pictures decode to one canvas; animated GIFs decode to a list of
// frames so backgrounds can move as you play. Decoded pictures are cached so
// the brawl and the stage editor can draw them at once.

import { decodeGif, dataUrlToBytes } from './gifDecoder.js';
import { getDemoLayerAsset, isDemoLayerKey } from '../art/demoArt.js';

export const LAYER_IMAGE_MAX_W = 800;
export const LAYER_IMAGE_MAX_H = 400;
export const LAYER_IMAGE_MAX_CHARS = 1500000;
export const GIF_MAX_FRAMES = 300;
export const GIF_MAX_W = 1600;
export const GIF_MAX_H = 1200;

const decoded = new Map();
const pending = new Map();
const gifs = new Map();

export function isGifDataUrl(dataUrl) {
  return typeof dataUrl === 'string' && dataUrl.indexOf('data:image/gif') === 0;
}

/// Whether a layer image value is one of the built-in demo pictures.
export function isBuiltinLayerImage(value) {
  return isDemoLayerKey(value);
}

/// Whether a layer image value (an imported GIF data URL or a built-in demo
/// animation) plays frame by frame.
export function isAnimatedLayerImage(value) {
  if (isGifDataUrl(value)) return true;
  if (isBuiltinLayerImage(value)) {
    const asset = getDemoLayerAsset(value, 'clear');
    return Boolean(asset && asset.type === 'animated');
  }
  return false;
}

/// The decoded canvas for a still layer picture, or null while it is still
/// loading. The optional callback fires once when the picture is ready.
export function getLayerImage(dataUrl, onReady, weatherId) {
  if (typeof dataUrl !== 'string' || !dataUrl) return null;
  if (isBuiltinLayerImage(dataUrl)) {
    const asset = getDemoLayerAsset(dataUrl, weatherId);
    return asset && asset.canvas ? asset.canvas : null;
  }
  const ready = decoded.get(dataUrl);
  if (ready) return ready;
  let waiters = pending.get(dataUrl);
  if (waiters) {
    if (onReady) waiters.push(onReady);
    return null;
  }
  waiters = [];
  if (onReady) waiters.push(onReady);
  pending.set(dataUrl, waiters);
  const img = new Image();
  img.decoding = 'async';
  img.onload = () => {
    const w = Math.max(1, img.naturalWidth || img.width);
    const h = Math.max(1, img.naturalHeight || img.height);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);
    decoded.set(dataUrl, canvas);
    pending.delete(dataUrl);
    for (const cb of waiters) {
      try {
        cb(canvas);
      } catch {
        // A stale scene callback is harmless.
      }
    }
  };
  img.onerror = () => {
    pending.delete(dataUrl);
  };
  img.src = dataUrl;
  return null;
}

/// Decode an animated GIF layer picture into its composited frames (cached
/// for the session). Returns { width, height, frames, delays, total } or null.
export function getLayerGif(dataUrl, weatherId) {
  if (isBuiltinLayerImage(dataUrl)) {
    const asset = getDemoLayerAsset(dataUrl, weatherId);
    return asset && asset.gif ? asset.gif : null;
  }
  if (!isGifDataUrl(dataUrl)) return null;
  const hit = gifs.get(dataUrl);
  if (hit) return hit;
  try {
    const parsed = decodeGif(dataUrlToBytes(dataUrl));
    if (!parsed) return null;
    const total = Math.max(
      1,
      parsed.delays.reduce((sum, d) => sum + d, 0)
    );
    const gif = { ...parsed, total };
    gifs.set(dataUrl, gif);
    return gif;
  } catch {
    return null;
  }
}

/// Which GIF frame is showing at a given time in milliseconds.
export function gifFrameIndex(gif, timeMs) {
  if (!gif || gif.frames.length <= 1) return 0;
  let t = ((timeMs % gif.total) + gif.total) % gif.total;
  for (let i = 0; i < gif.frames.length; i++) {
    if (t < gif.delays[i]) return i;
    t -= gif.delays[i];
  }
  return gif.frames.length - 1;
}

/// The canvas to draw for a layer picture at a given time: the right GIF
/// frame for an animation, or the decoded still picture.
export function layerFrameCanvas(dataUrl, timeMs, onReady, weatherId) {
  if (!dataUrl) return null;
  if (isBuiltinLayerImage(dataUrl)) {
    const asset = getDemoLayerAsset(dataUrl, weatherId);
    if (!asset) return null;
    if (asset.type === 'animated') {
      const gif = asset.gif;
      return gif.frames[gifFrameIndex(gif, timeMs)];
    }
    return asset.canvas;
  }
  if (isGifDataUrl(dataUrl)) {
    const gif = getLayerGif(dataUrl, weatherId);
    if (!gif) return null;
    return gif.frames[gifFrameIndex(gif, timeMs)];
  }
  return getLayerImage(dataUrl, onReady, weatherId);
}

/// Decode an image or animated GIF file picked for a layer, scale still
/// pictures down to a sensible size and return it as a data URL for the
/// layer to keep.
export function importLayerImageFile(file) {
  return new Promise((resolve) => {
    if (!file) {
      resolve({ ok: false, error: 'No picture chosen.' });
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => resolve({ ok: false, error: 'Could not read that file.' });
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      if (dataUrl.indexOf('data:image/gif') === 0) {
        if (dataUrl.length > LAYER_IMAGE_MAX_CHARS) {
          resolve({ ok: false, error: 'That GIF is too big to import.' });
          return;
        }
        try {
          const parsed = decodeGif(dataUrlToBytes(dataUrl));
          if (!parsed) {
            resolve({ ok: false, error: 'Could not read that GIF.' });
            return;
          }
          if (
            parsed.width > GIF_MAX_W ||
            parsed.height > GIF_MAX_H ||
            parsed.frames.length > GIF_MAX_FRAMES
          ) {
            resolve({ ok: false, error: 'That GIF is too big to import.' });
            return;
          }
          const total = Math.max(
            1,
            parsed.delays.reduce((sum, d) => sum + d, 0)
          );
          gifs.set(dataUrl, { ...parsed, total });
          resolve({ ok: true, dataUrl, animated: parsed.frames.length > 1 });
        } catch {
          resolve({ ok: false, error: 'Could not read that GIF.' });
        }
        return;
      }
      const img = new Image();
      img.onerror = () => resolve({ ok: false, error: 'Could not read that picture.' });
      img.onload = () => {
        const iw = img.naturalWidth || img.width;
        const ih = img.naturalHeight || img.height;
        if (!iw || !ih) {
          resolve({ ok: false, error: 'That picture is empty.' });
          return;
        }
        const scale = Math.min(1, LAYER_IMAGE_MAX_W / iw, LAYER_IMAGE_MAX_H / ih);
        const w = Math.max(1, Math.round(iw * scale));
        const h = Math.max(1, Math.round(ih * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, w, h);
        const stillUrl = canvas.toDataURL('image/png');
        if (stillUrl.length > LAYER_IMAGE_MAX_CHARS) {
          resolve({ ok: false, error: 'That picture is too detailed to import.' });
          return;
        }
        decoded.set(stillUrl, canvas);
        resolve({ ok: true, dataUrl: stillUrl });
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

/// Decode every layer picture the stage uses, so the brawl and the stage
/// editor can draw them straight away.
export function preloadLayerImages(layers, weatherId) {
  const list = Array.isArray(layers) ? layers : [];
  return Promise.all(
    list
      .filter((layer) => layer && typeof layer.image === 'string' && layer.image)
      .map(
        (layer) =>
          new Promise((resolve) => {
            if (isBuiltinLayerImage(layer.image)) {
              getLayerImage(layer.image, () => resolve(), weatherId);
              getLayerGif(layer.image, weatherId);
              resolve();
              return;
            }
            if (isGifDataUrl(layer.image)) {
              getLayerGif(layer.image);
              resolve();
              return;
            }
            const ready = getLayerImage(layer.image, () => resolve());
            if (ready) resolve();
          })
      )
  );
}
