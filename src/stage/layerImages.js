// Imported pictures for the stage's background layers (sky, clouds, skyline).
// A layer keeps its picture as a data URL in the project save; imported files
// are scaled down first so they stay a sensible size. Decoded pictures are
// cached as canvases so the brawl and the stage editor can draw them at once.

export const LAYER_IMAGE_MAX_W = 800;
export const LAYER_IMAGE_MAX_H = 400;
export const LAYER_IMAGE_MAX_CHARS = 1500000;

const decoded = new Map();
const pending = new Map();

/// The decoded canvas for a layer picture, or null while it is still loading.
/// The optional callback fires once when the picture is ready.
export function getLayerImage(dataUrl, onReady) {
  if (typeof dataUrl !== 'string' || !dataUrl) return null;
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

/// Decode an image file picked for a layer, scale it down to a sensible size
/// and return it as a PNG data URL for the layer to keep.
export function importLayerImageFile(file) {
  return new Promise((resolve) => {
    if (!file) {
      resolve({ ok: false, error: 'No picture chosen.' });
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => resolve({ ok: false, error: 'Could not read that file.' });
    reader.onload = () => {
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
        const dataUrl = canvas.toDataURL('image/png');
        if (dataUrl.length > LAYER_IMAGE_MAX_CHARS) {
          resolve({ ok: false, error: 'That picture is too detailed to import.' });
          return;
        }
        decoded.set(dataUrl, canvas);
        resolve({ ok: true, dataUrl });
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

/// Decode every layer picture the stage uses, so the brawl and the stage
/// editor can draw them straight away.
export function preloadLayerImages(layers) {
  const list = Array.isArray(layers) ? layers : [];
  return Promise.all(
    list
      .filter((layer) => layer && typeof layer.image === 'string' && layer.image)
      .map(
        (layer) =>
          new Promise((resolve) => {
            const ready = getLayerImage(layer.image, () => resolve());
            if (ready) resolve();
          })
      )
  );
}
