// Code-drawn pixel art for the built-in props the baked demo artwork does not
// cover (streetlight, trash can, parked car and street sign). The houses and
// the rest of the street furniture come from the demo artwork in demoArt.js.
// Each prop is drawn once onto its own small canvas, then quantised into an
// indexed prop (pixels + 256-slot palette) so it can be edited and recoloured
// in the prop editor.

import { canvasToIndexed } from '../props/quantize.js';
import { buildDemoProps } from './demoArt.js';

const OUTLINE = '#17121c';

function makeCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function put(ctx, x, y, w, h, color) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

function pixCircle(ctx, cx, cy, r, color) {
  const rr = r * r;
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
    let x0 = null;
    let x1 = null;
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy <= rr) {
        if (x0 === null) x0 = x;
        x1 = x;
      }
    }
    if (x0 !== null) put(ctx, x0, y, x1 - x0 + 1, 1, color);
  }
}

// ------------------------------------------------------------- street objects

function drawStreetlight(ctx) {
  const O = '#0e131b';
  const M = '#2b3440';
  const ML = '#4b5563';
  const Y = '#ffe066';
  const YL = '#fff3b0';

  put(ctx, 3, 82, 12, 5, O);
  put(ctx, 4, 82, 10, 3, M);
  put(ctx, 5, 82, 8, 1, ML);
  put(ctx, 6, 74, 6, 9, O);
  put(ctx, 7, 74, 4, 8, M);
  put(ctx, 7, 74, 1, 8, ML);
  put(ctx, 7, 14, 4, 61, O);
  put(ctx, 8, 14, 2, 61, M);
  put(ctx, 8, 14, 1, 61, ML);
  put(ctx, 8, 9, 4, 6, O);
  put(ctx, 10, 7, 4, 5, O);
  put(ctx, 9, 10, 3, 3, M);
  put(ctx, 11, 8, 3, 2, M);
  put(ctx, 12, 7, 6, 8, O);
  put(ctx, 13, 8, 4, 2, M);
  put(ctx, 13, 11, 4, 3, Y);
  put(ctx, 14, 12, 2, 2, YL);
  put(ctx, 12, 14, 1, 1, Y);
  put(ctx, 16, 15, 1, 1, Y);
}

function drawTrashCan(ctx) {
  const O = OUTLINE;
  const M = '#6b7280';
  const ML = '#9ca3af';
  const MH = '#cbd5e1';
  const MD = '#374151';

  put(ctx, 7, 1, 4, 2, O);
  put(ctx, 8, 1, 2, 1, MD);
  put(ctx, 3, 3, 12, 4, O);
  put(ctx, 4, 4, 10, 2, ML);
  put(ctx, 4, 4, 10, 1, MH);
  put(ctx, 4, 7, 10, 17, O);
  put(ctx, 5, 7, 8, 16, M);
  put(ctx, 5, 7, 2, 16, ML);
  put(ctx, 11, 7, 2, 16, MD);
  for (const y of [10, 14, 18, 22]) put(ctx, 5, y, 8, 1, MD);
  put(ctx, 2, 10, 2, 5, O);
  put(ctx, 2, 11, 2, 3, MD);
  put(ctx, 14, 10, 2, 5, O);
  put(ctx, 14, 11, 2, 3, MD);
  put(ctx, 4, 24, 10, 2, O);
  put(ctx, 5, 24, 8, 1, MD);
}

function drawCar(ctx) {
  const O = OUTLINE;
  const B = '#2f6fb3';
  const BD = '#1d4b80';
  const BL = '#63a4e0';
  const GL = '#bfe6ff';
  const GD = '#6bb7dd';
  const T = '#111827';
  const TL = '#1f2937';
  const HUB = '#9ca3af';
  const Y = '#ffd166';
  const RD = '#ef4444';
  const BUMP = '#cbd5e1';

  // Lower body and hood/trunk block.
  put(ctx, 3, 19, 72, 14, O);
  put(ctx, 4, 20, 70, 12, B);
  put(ctx, 4, 20, 70, 2, BL);
  put(ctx, 4, 29, 70, 3, BD);
  put(ctx, 1, 24, 3, 6, O);
  put(ctx, 2, 25, 2, 4, BD);
  put(ctx, 75, 24, 3, 6, O);
  put(ctx, 75, 25, 2, 4, B);

  // Cabin and windows.
  put(ctx, 24, 6, 34, 3, O);
  put(ctx, 20, 9, 42, 11, O);
  put(ctx, 22, 8, 37, 2, B);
  put(ctx, 21, 10, 40, 10, B);
  put(ctx, 21, 10, 40, 1, BL);
  put(ctx, 23, 11, 15, 8, O);
  put(ctx, 24, 12, 13, 6, GL);
  put(ctx, 25, 13, 4, 1, '#e8f7ff');
  put(ctx, 27, 15, 4, 1, '#e8f7ff');
  put(ctx, 40, 11, 17, 8, O);
  put(ctx, 41, 12, 15, 6, GD);
  put(ctx, 42, 13, 5, 1, '#e8f7ff');
  put(ctx, 45, 15, 4, 1, '#e8f7ff');
  put(ctx, 38, 12, 2, 18, BD);
  put(ctx, 34, 21, 3, 1, O);
  put(ctx, 41, 21, 3, 1, O);

  // Lights and bumpers.
  put(ctx, 3, 21, 2, 3, RD);
  put(ctx, 4, 21, 1, 1, '#ffb3b3');
  put(ctx, 75, 21, 2, 3, Y);
  put(ctx, 75, 21, 1, 1, '#fff6cf');
  put(ctx, 1, 29, 3, 3, O);
  put(ctx, 2, 29, 1, 2, BUMP);
  put(ctx, 76, 29, 3, 3, O);
  put(ctx, 77, 29, 1, 2, BUMP);

  // Wheel wells and wheels.
  for (const wx of [18, 62]) {
    pixCircle(ctx, wx, 29, 8, O);
    pixCircle(ctx, wx, 29, 7, T);
    pixCircle(ctx, wx, 29, 5, TL);
    pixCircle(ctx, wx, 29, 3, HUB);
    pixCircle(ctx, wx, 29, 1, '#4b5563');
  }
}

function drawSign(ctx) {
  const O = OUTLINE;
  const P = '#9ca3af';
  const PD = '#6b7280';
  const PL = '#cbd5e1';
  const GREEN = '#1d8a3a';
  const GD = '#0f5f27';
  const WHITE = '#f0fff4';
  const RED = '#d7263d';

  put(ctx, 13, 10, 3, 38, O);
  put(ctx, 14, 10, 1, 38, P);
  put(ctx, 9, 46, 10, 4, O);
  put(ctx, 10, 46, 8, 2, PD);
  put(ctx, 11, 46, 6, 1, PL);

  put(ctx, 1, 3, 26, 10, O);
  put(ctx, 2, 4, 24, 8, GREEN);
  put(ctx, 2, 4, 24, 1, '#2ea34d');
  put(ctx, 2, 11, 24, 1, GD);
  put(ctx, 5, 6, 12, 2, WHITE);
  put(ctx, 5, 9, 7, 1, WHITE);
  put(ctx, 20, 6, 2, 2, WHITE);

  pixCircle(ctx, 14, 29, 8, O);
  pixCircle(ctx, 14, 29, 7, WHITE);
  pixCircle(ctx, 14, 29, 5, RED);
  pixCircle(ctx, 14, 29, 4, WHITE);
  put(ctx, 10, 29, 8, 1, O);

  put(ctx, 6, 40, 16, 4, O);
  put(ctx, 7, 41, 14, 2, '#f2c14e');
  put(ctx, 9, 41, 10, 1, '#b8862b');
}

// ------------------------------------------------------------------ exports

const PROP_DEFS = [
  {
    id: 'streetlight',
    name: 'STREETLIGHT',
    width: 18,
    height: 88,
    draw: drawStreetlight
  },
  {
    id: 'trash-can',
    name: 'TRASH CAN',
    width: 18,
    height: 26,
    draw: drawTrashCan
  },
  {
    id: 'parked-car',
    name: 'PARKED CAR',
    width: 80,
    height: 38,
    draw: drawCar
  },
  {
    id: 'sign',
    name: 'STREET SIGN',
    width: 28,
    height: 50,
    draw: drawSign
  }
];

export const ROADSIDE_PROP_IDS = ['streetlight', 'trash-can', 'sign', 'parked-car'];

/// Build the full built-in prop library: the baked artwork props first (when
/// their data decoded), then one indexed prop per remaining code-drawn
/// definition.
export function buildBuiltinProps() {
  const drawn = PROP_DEFS.map((def) => {
    const canvas = makeCanvas(def.width, def.height);
    def.draw(canvas.getContext('2d'));
    const { pixels, palette } = canvasToIndexed(canvas);
    return {
      id: def.id,
      name: def.name,
      width: def.width,
      height: def.height,
      pixels,
      palette,
      builtin: true
    };
  });
  return [...buildDemoProps(), ...drawn];
}
