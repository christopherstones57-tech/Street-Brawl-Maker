// Prop data shared by the prop editor and the brawl street. A prop is either
// an indexed pixel-art image (up to 128x128: a flat Uint8Array of palette
// slots plus a 256-slot palette, slot 0 transparent) or a high-quality image
// prop loaded at full resolution from the houses/ and props/ folders (it keeps
// its own canvas as drawn from the picture, with no resizing or palette
// reduction). Built-in props are registered at boot; imported props are added
// to the same store and stay with the project for the session.

import { PALETTE_SIZE } from '../characters/characterStore.js';

export const PROP_MAX_SIZE = 128;

const props = new Map();
let ready = false;
let customCounter = 0;

function makeProp(data) {
  const width = data.width;
  const height = data.height;
  if (data.imageBacked) {
    return {
      id: data.id,
      name: data.name,
      width,
      height,
      image: data.image || null,
      imageBacked: true,
      kind: data.kind === 'house' ? 'house' : 'prop',
      pixels: null,
      palette: null,
      builtin: Boolean(data.builtin)
    };
  }
  const pixels = new Uint8Array(width * height);
  if (data.pixels) {
    pixels.set(data.pixels.subarray(0, pixels.length));
  }
  const palette = new Array(PALETTE_SIZE).fill(null);
  if (data.palette) {
    for (let i = 1; i < PALETTE_SIZE; i++) {
      const c = data.palette[i];
      palette[i] = typeof c === 'string' && c ? c : null;
    }
  }
  return {
    id: data.id,
    name: data.name,
    width,
    height,
    image: null,
    imageBacked: false,
    kind: 'prop',
    pixels,
    palette,
    builtin: Boolean(data.builtin)
  };
}

export const propStore = {
  get ready() {
    return ready;
  },

  init(builtins) {
    props.clear();
    customCounter = 0;
    for (const builtin of builtins) {
      props.set(builtin.id, makeProp({ ...builtin, builtin: true }));
    }
    ready = true;
  },

  get(id) {
    return props.get(id) || null;
  },

  ids() {
    return [...props.keys()];
  },

  /// The props that can be edited on the pixel canvas: every imported or
  /// pixel-art prop, leaving out the full-resolution picture props.
  editableIds() {
    const out = [];
    for (const [id, prop] of props) {
      if (!prop.imageBacked) out.push(id);
    }
    return out;
  },

  count() {
    return props.size;
  },

  /// Replace the stored prop library with saved entries (pixels and palette
  /// already decoded), keeping any built-in prop the list does not include.
  /// Full-resolution image props are loaded from their folders at boot, so a
  /// saved entry for one keeps the loaded copy. Returns false when nothing
  /// usable was supplied, leaving the store as is.
  restore(list) {
    if (!Array.isArray(list)) return false;
    const next = new Map();
    let usable = 0;
    for (const entry of list) {
      if (!entry || typeof entry !== 'object') continue;
      const id = typeof entry.id === 'string' ? entry.id.trim() : '';
      if (!id || id.length > 60 || next.has(id)) continue;
      if (entry.imageBacked) {
        const loaded = props.get(id);
        if (loaded && loaded.imageBacked) {
          next.set(id, loaded);
          usable += 1;
        }
        continue;
      }
      const width = Math.round(Number(entry.width));
      const height = Math.round(Number(entry.height));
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
      const pixels = entry.pixels;
      if (!pixels || pixels.length !== width * height) continue;
      const name =
        typeof entry.name === 'string' && entry.name.trim()
          ? entry.name.trim().slice(0, 40)
          : id.toUpperCase();
      next.set(
        id,
        makeProp({
          id,
          name,
          width,
          height,
          pixels,
          palette: entry.palette,
          builtin: Boolean(entry.builtin)
        })
      );
      usable += 1;
    }
    for (const [id, prop] of props) {
      if (prop.builtin && !next.has(id)) next.set(id, prop);
    }
    if (usable === 0 && next.size === 0) return false;
    let maxCustom = 0;
    for (const id of next.keys()) {
      const m = /^prop-custom-(\d+)$/.exec(id);
      if (m) maxCustom = Math.max(maxCustom, Number(m[1]));
    }
    props.clear();
    for (const [id, prop] of next) props.set(id, prop);
    customCounter = maxCustom;
    ready = true;
    return true;
  },

  /// Add an imported prop to the project. Width and height must not exceed
  /// PROP_MAX_SIZE. Returns the stored prop.
  addCustom(data) {
    const width = Math.max(1, Math.min(PROP_MAX_SIZE, Math.round(data.width)));
    const height = Math.max(1, Math.min(PROP_MAX_SIZE, Math.round(data.height)));
    let id;
    do {
      customCounter += 1;
      id = `prop-custom-${customCounter}`;
    } while (props.has(id));
    const prop = makeProp({
      id,
      name: data.name || `PROP ${customCounter}`,
      width,
      height,
      pixels: data.pixels,
      palette: data.palette,
      builtin: false
    });
    props.set(id, prop);
    return prop;
  }
};
