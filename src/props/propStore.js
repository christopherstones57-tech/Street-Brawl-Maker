// Prop data shared by the prop editor and the brawl street. Every prop is an
// indexed image of arbitrary size up to 128x128 pixels: a flat Uint8Array of
// palette slots plus a 256-slot palette (slot 0 transparent, 1..255 colours).
// Built-in roadside props are registered at boot; imported props are added to
// the same store and stay with the project for the session.

import { PALETTE_SIZE } from '../characters/characterStore.js';

export const PROP_MAX_SIZE = 128;

const props = new Map();
let ready = false;
let customCounter = 0;

function makeProp(data) {
  const width = data.width;
  const height = data.height;
  const pixels = new Uint8Array(width * height);
  if (data.pixels) {
    pixels.set(data.pixels.subarray(0, pixels.length));
  }
  const palette = new Array(PALETTE_SIZE).fill(null);
  if (data.palette) {
    for (let i = 1; i < PALETTE_SIZE; i++) {
      palette[i] = data.palette[i] || null;
    }
  }
  return {
    id: data.id,
    name: data.name,
    width,
    height,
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

  count() {
    return props.size;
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
