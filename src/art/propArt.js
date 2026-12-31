// Code-drawn pixel art for the built-in prop library: roadside buildings and
// street furniture. Each prop is drawn once onto its own small canvas, then
// quantised into an indexed prop (pixels + 256-slot palette) so it can be
// edited and recoloured in the prop editor.

import { canvasToIndexed } from '../props/quantize.js';
import { buildDemoProps } from './demoArt.js';

const OUTLINE = '#17121c';

function hash(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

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

// ------------------------------------------------------------------ buildings

function drawHouse(ctx, spec) {
  const w = spec.width;
  const h = spec.height;

  // Chimney behind the roof slope.
  put(ctx, w - 34, 2, 12, 28, OUTLINE);
  put(ctx, w - 32, 4, 8, 24, spec.wall);
  put(ctx, w - 33, 2, 10, 3, OUTLINE);
  put(ctx, w - 32, 3, 8, 1, '#d9d1c2');

  // Stepped gable roof with shingle rows.
  for (let y = 0; y < 30; y++) {
    const inset = Math.round((1 - y / 29) * (w / 2 - 6));
    put(ctx, inset, y, w - inset * 2, 1, OUTLINE);
  }
  for (let y = 3; y < 30; y++) {
    const inset = Math.round((1 - y / 29) * (w / 2 - 6)) + 2;
    const ww = w - inset * 2;
    put(ctx, inset, y, ww, 1, y % 6 < 3 ? spec.roof : spec.roofDark);
    if (y % 6 === 5) {
      for (let sx = inset + 2; sx < inset + ww - 3; sx += 7) {
        put(ctx, sx, y, 4, 1, spec.roofDark);
      }
    }
  }
  put(ctx, 2, 27, w - 4, 2, OUTLINE);
  put(ctx, 3, 27, w - 6, 1, spec.roofDark);

  // Brick wall with outline and shaded edge.
  put(ctx, 1, 29, w - 2, h - 30, OUTLINE);
  put(ctx, 2, 29, w - 4, h - 31, spec.wall);
  put(ctx, w - 6, 29, 4, h - 31, spec.shade);
  for (let y = 35; y < h - 4; y += 6) {
    put(ctx, 3, y, w - 8, 1, spec.shade);
    const offset = ((y - 35) / 6) % 2 === 0 ? 5 : 11;
    for (let x = offset; x < w - 8; x += 12) {
      put(ctx, x, y, 1, 5, spec.shade);
    }
  }

  const drawWindow = (wx, wy, ww, wh, lit) => {
    put(ctx, wx - 2, wy - 2, ww + 4, wh + 4, OUTLINE);
    put(ctx, wx, wy, ww, wh, spec.trim);
    put(ctx, wx + 2, wy + 2, ww - 4, wh - 4, lit ? spec.lit : spec.glass);
    put(ctx, wx + Math.floor(ww / 2) - 1, wy + 2, 2, wh - 4, spec.trim);
    put(ctx, wx + 2, wy + Math.floor(wh / 2) - 1, ww - 4, 2, spec.trim);
    if (lit) {
      put(ctx, wx + 4, wy + 4, 3, 4, '#fff6cf');
    } else {
      put(ctx, wx + 4, wy + 4, 2, 6, '#3f6b8c');
    }
    put(ctx, wx - 3, wy + wh + 2, ww + 6, 2, OUTLINE);
    put(ctx, wx - 2, wy + wh + 2, ww + 4, 1, spec.shade);
  };

  drawWindow(12, 42, 16, 22, hash(w) > 0.4);
  drawWindow(w - 30, 42, 16, 22, hash(w + 5) > 0.7);

  // Front door with transom window, knob, and step.
  const doorX = Math.floor(w / 2) - 11;
  put(ctx, doorX, 68, 22, 38, OUTLINE);
  put(ctx, doorX + 2, 70, 18, 36, spec.doorDark);
  put(ctx, doorX + 4, 72, 14, 34, spec.door);
  put(ctx, doorX + 6, 74, 10, 8, spec.glass);
  put(ctx, doorX + 8, 76, 3, 2, '#5b93b5');
  put(ctx, doorX + 15, 90, 2, 3, spec.knob);
  put(ctx, doorX + 4, 94, 14, 1, spec.doorDark);
  put(ctx, doorX - 3, 104, 28, 3, OUTLINE);
  put(ctx, doorX - 1, 104, 24, 2, '#a8a5a0');
}

function drawShopBuilding(ctx, spec) {
  const { width: w, height: h } = spec;

  // Wall, outer outline and roof cornice.
  put(ctx, 0, 0, w, h, OUTLINE);
  put(ctx, 1, 3, w - 2, h - 4, spec.wall);
  put(ctx, w - 5, 3, 4, h - 4, spec.shade);
  put(ctx, 1, 0, w - 2, 5, OUTLINE);
  put(ctx, 2, 2, w - 4, 2, spec.trim);
  put(ctx, 2, 4, w - 4, 1, spec.shade);

  const shopTop = h - 26;
  const signTop = shopTop - 12;
  for (let y = 10; y < signTop; y += 5) {
    for (let x = 4 + ((y / 5) % 2) * 4; x < w - 6; x += 9) {
      put(ctx, x, y, 5, 1, spec.shade);
    }
  }

  // Upper-floor windows.
  const cols = Math.max(2, Math.floor((w - 8) / 12));
  const cell = (w - 4) / cols;
  for (let row = 0, y = 10; y + 12 < signTop; row++, y += 16) {
    for (let c = 0; c < cols; c++) {
      const wx = Math.round(2 + cell * c + (cell - 8) / 2);
      const lit = hash(row * 5.3 + c * 9.1 + w) > 0.58;
      put(ctx, wx, y, 8, 11, spec.trim);
      put(ctx, wx + 1, y + 1, 6, 9, lit ? spec.lit : spec.glass);
      if (lit) {
        put(ctx, wx + 2, y + 2, 2, 3, '#fff6cf');
        put(ctx, wx + 4, y + 5, 2, 2, '#e6a93c');
      } else {
        put(ctx, wx + 2, y + 2, 1, 5, '#3f6b8c');
      }
      put(ctx, wx, y + 5, 8, 1, spec.trim);
      put(ctx, wx - 1, y + 11, 10, 1, spec.shade);
    }
  }

  // Sign band with blocky lettering.
  put(ctx, 3, signTop, w - 8, 8, OUTLINE);
  put(ctx, 4, signTop + 1, w - 10, 6, spec.sign);
  for (let sx = 7; sx < w - 10; sx += 7) {
    const lw = 2 + Math.floor(hash(sx) * 3);
    put(ctx, sx, signTop + 3, lw, 2, spec.signInk);
  }

  // Striped awning.
  put(ctx, 2, shopTop - 4, w - 6, 1, OUTLINE);
  for (let sx = 3, i = 0; sx < w - 5; sx += 5, i++) {
    put(ctx, sx, shopTop - 3, Math.min(5, w - 5 - sx), 5, i % 2 ? spec.awningB : spec.awningA);
  }
  put(ctx, 2, shopTop + 2, w - 6, 2, OUTLINE);
  for (let sx = 3, i = 0; sx < w - 5; sx += 5, i++) {
    put(ctx, sx, shopTop + 3, Math.min(5, w - 5 - sx), 1, i % 2 ? spec.awningA : spec.awningB);
  }

  // Ground-floor shop window and door.
  put(ctx, 3, shopTop + 5, w - 7, 19, spec.shade);
  put(ctx, 6, shopTop + 8, Math.round(w * 0.38), 13, OUTLINE);
  put(ctx, 7, shopTop + 9, Math.round(w * 0.38) - 2, 11, '#2b5877');
  put(ctx, 8, shopTop + 10, 3, 5, '#5b93b5');
  put(ctx, 12, shopTop + 13, 5, 2, '#f7d774');
  put(ctx, w - 19, shopTop + 6, 12, 18, OUTLINE);
  put(ctx, w - 18, shopTop + 7, 10, 17, spec.door);
  put(ctx, w - 10, shopTop + 15, 2, 2, spec.buckle);
  put(ctx, 4, h - 2, w - 8, 1, spec.shade);
}

// ------------------------------------------------------------- street objects

function drawHydrant(ctx) {
  const O = OUTLINE;
  const R = '#d7263d';
  const RD = '#8f1d2c';
  const RL = '#ff7b7b';
  const G = '#f2c14e';
  const GD = '#b8862b';

  put(ctx, 2, 21, 10, 3, O);
  put(ctx, 3, 21, 8, 2, RD);
  put(ctx, 4, 19, 6, 2, O);
  put(ctx, 5, 19, 4, 1, R);
  put(ctx, 4, 8, 6, 11, O);
  put(ctx, 5, 8, 4, 11, R);
  put(ctx, 5, 8, 1, 11, RL);
  put(ctx, 8, 8, 1, 11, RD);
  put(ctx, 2, 11, 2, 4, O);
  put(ctx, 10, 11, 2, 4, O);
  put(ctx, 2, 12, 2, 2, RD);
  put(ctx, 10, 12, 2, 2, RD);
  put(ctx, 3, 12, 1, 2, G);
  put(ctx, 10, 12, 1, 2, GD);
  put(ctx, 4, 5, 6, 4, O);
  put(ctx, 5, 6, 4, 3, R);
  put(ctx, 5, 6, 2, 1, RL);
  put(ctx, 6, 3, 2, 2, O);
  put(ctx, 6, 3, 1, 2, G);
  put(ctx, 7, 3, 1, 2, GD);
  put(ctx, 5, 10, 4, 1, RD);
  put(ctx, 5, 16, 4, 1, RD);
}

function drawPhoneBox(ctx) {
  const O = OUTLINE;
  const R = '#d7263d';
  const RD = '#8f1d2c';
  const RL = '#ff8a8a';
  const GL = '#bfe6ff';
  const GD = '#6bb7dd';
  const SIGN = '#ffe9a8';

  put(ctx, 2, 1, 18, 5, O);
  put(ctx, 3, 2, 16, 3, RD);
  put(ctx, 4, 2, 14, 1, R);

  put(ctx, 1, 5, 20, 7, O);
  put(ctx, 2, 6, 18, 5, R);
  put(ctx, 2, 6, 2, 5, RL);
  put(ctx, 4, 8, 14, 2, SIGN);
  for (let sx = 5; sx < 17; sx += 3) put(ctx, sx, 8, 2, 2, '#7f1d1d');

  put(ctx, 2, 12, 18, 29, O);
  put(ctx, 3, 12, 16, 29, R);
  put(ctx, 3, 12, 2, 29, RL);
  put(ctx, 17, 12, 2, 29, RD);

  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 3; col++) {
      const x = 5 + col * 4;
      const y = 14 + row * 5;
      put(ctx, x, y, 4, 4, '#3b1a20');
      put(ctx, x + 1, y + 1, 2, 2, row === 0 ? GL : GD);
      put(ctx, x + 1, y + 1, 1, 1, GL);
    }
  }
  put(ctx, 17, 31, 1, 3, '#f2c14e');
  put(ctx, 4, 37, 14, 1, RD);
  put(ctx, 1, 41, 20, 3, O);
  put(ctx, 2, 41, 18, 2, RD);
}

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

function drawBench(ctx) {
  const O = OUTLINE;
  const W = '#a8643c';
  const WL = '#c98a57';
  const I = '#222a35';
  const IL = '#4b5563';

  for (const y of [2, 6, 10]) {
    put(ctx, 5, y, 36, 3, O);
    put(ctx, 6, y, 34, 2, W);
    put(ctx, 6, y, 34, 1, WL);
  }
  put(ctx, 2, 15, 42, 4, O);
  put(ctx, 3, 15, 40, 2, W);
  put(ctx, 3, 15, 40, 1, WL);
  for (const x of [4, 38]) {
    put(ctx, x, 2, 4, 14, O);
    put(ctx, x + 1, 3, 2, 12, I);
    put(ctx, x + 1, 3, 1, 8, IL);
  }
  put(ctx, 2, 12, 6, 2, O);
  put(ctx, 3, 12, 4, 1, IL);
  put(ctx, 38, 12, 6, 2, O);
  put(ctx, 39, 12, 4, 1, IL);
  put(ctx, 4, 18, 4, 4, O);
  put(ctx, 5, 18, 2, 4, I);
  put(ctx, 5, 21, 2, 1, IL);
  put(ctx, 38, 18, 4, 4, O);
  put(ctx, 39, 18, 2, 4, I);
  put(ctx, 39, 21, 2, 1, IL);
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

function drawTree(ctx) {
  const O = OUTLINE;
  const TR = '#6e4527';
  const TRL = '#9a6a3b';
  const TRD = '#4a2b17';
  const D = '#1d5b3a';
  const M = '#2f8a4e';
  const L = '#58b368';
  const H = '#8fd17a';

  put(ctx, 18, 46, 8, 30, O);
  put(ctx, 20, 46, 4, 30, TR);
  put(ctx, 20, 46, 1, 30, TRL);
  put(ctx, 23, 46, 1, 30, TRD);
  put(ctx, 15, 74, 14, 4, O);
  put(ctx, 17, 74, 10, 2, TR);
  put(ctx, 18, 74, 3, 1, TRL);
  put(ctx, 15, 48, 4, 2, O);
  put(ctx, 16, 48, 3, 1, TR);
  put(ctx, 25, 50, 4, 2, O);
  put(ctx, 25, 50, 3, 1, TR);

  const clusters = [
    { x: 22, y: 17, r: 13 },
    { x: 13, y: 27, r: 10 },
    { x: 31, y: 28, r: 10 },
    { x: 22, y: 35, r: 11 }
  ];
  for (const c of clusters) pixCircle(ctx, c.x, c.y, c.r + 2, O);
  for (const c of clusters) pixCircle(ctx, c.x, c.y, c.r, D);
  pixCircle(ctx, 21, 16, 10, M);
  pixCircle(ctx, 13, 26, 7, M);
  pixCircle(ctx, 31, 27, 7, M);
  pixCircle(ctx, 22, 34, 8, M);
  pixCircle(ctx, 17, 15, 5, L);
  pixCircle(ctx, 12, 24, 4, L);
  pixCircle(ctx, 31, 24, 4, L);
  pixCircle(ctx, 24, 32, 4, L);
  pixCircle(ctx, 14, 11, 2, H);
  pixCircle(ctx, 27, 25, 2, H);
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

const BUILDING_COLORS = {
  house: {
    wall: '#b9543b',
    shade: '#8b382d',
    trim: '#f3ddb3',
    glass: '#1d3850',
    lit: '#ffd166',
    roof: '#7f2d33',
    roofDark: '#5a1e24',
    door: '#5d352c',
    doorDark: '#40231d',
    knob: '#f2c14e'
  },
  storefront: {
    wall: '#2f7f7b',
    shade: '#205b58',
    trim: '#f6e8c8',
    glass: '#173447',
    lit: '#ffd166',
    sign: '#f2c14e',
    signInk: '#4a2c12',
    awningA: '#f2c14e',
    awningB: '#c2410c',
    door: '#3f2a1d',
    buckle: '#f2c14e'
  },
  hotel: {
    wall: '#e0c28a',
    shade: '#b3915b',
    trim: '#6b4f3a',
    glass: '#21374f',
    lit: '#ffd166',
    sign: '#b91c1c',
    signInk: '#ffe4a3',
    awningA: '#7a1f1f',
    awningB: '#e6c073',
    door: '#4a2d1b',
    buckle: '#f2c14e'
  },
  arcade: {
    wall: '#5b3a8c',
    shade: '#3f2766',
    trim: '#f0d9ff',
    glass: '#161032',
    lit: '#22d3ee',
    sign: '#ec4899',
    signInk: '#fff0fb',
    awningA: '#22d3ee',
    awningB: '#7b2cbf',
    door: '#241a3d',
    buckle: '#f2c14e'
  },
  office: {
    wall: '#6c7a89',
    shade: '#4a5663',
    trim: '#dfe6ec',
    glass: '#1b3347',
    lit: '#ffe08a',
    sign: '#2563eb',
    signInk: '#dbeafe',
    awningA: '#334155',
    awningB: '#94a3b8',
    door: '#2b3642',
    buckle: '#f2c14e'
  }
};

const PROP_DEFS = [
  {
    id: 'brick-house',
    name: 'BRICK HOUSE',
    width: 88,
    height: 108,
    draw: (ctx) => drawHouse(ctx, { ...BUILDING_COLORS.house, width: 88, height: 108 })
  },
  {
    id: 'storefront',
    name: 'CORNER STORE',
    width: 96,
    height: 96,
    draw: (ctx) => drawShopBuilding(ctx, { ...BUILDING_COLORS.storefront, width: 96, height: 96 })
  },
  {
    id: 'hotel',
    name: 'HOTEL',
    width: 90,
    height: 116,
    draw: (ctx) => drawShopBuilding(ctx, { ...BUILDING_COLORS.hotel, width: 90, height: 116 })
  },
  {
    id: 'arcade',
    name: 'ARCADE',
    width: 84,
    height: 100,
    draw: (ctx) => drawShopBuilding(ctx, { ...BUILDING_COLORS.arcade, width: 84, height: 100 })
  },
  {
    id: 'office',
    name: 'OFFICE',
    width: 88,
    height: 110,
    draw: (ctx) => drawShopBuilding(ctx, { ...BUILDING_COLORS.office, width: 88, height: 110 })
  },
  {
    id: 'fire-hydrant',
    name: 'FIRE HYDRANT',
    width: 14,
    height: 24,
    draw: drawHydrant
  },
  {
    id: 'telephone-box',
    name: 'TELEPHONE BOX',
    width: 22,
    height: 44,
    draw: drawPhoneBox
  },
  {
    id: 'streetlight',
    name: 'STREETLIGHT',
    width: 18,
    height: 88,
    draw: drawStreetlight
  },
  {
    id: 'bench',
    name: 'BENCH',
    width: 46,
    height: 22,
    draw: drawBench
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
    id: 'tree',
    name: 'STREET TREE',
    width: 44,
    height: 80,
    draw: drawTree
  },
  {
    id: 'sign',
    name: 'STREET SIGN',
    width: 28,
    height: 50,
    draw: drawSign
  }
];

export const BUILDING_PROP_IDS = ['brick-house', 'storefront', 'hotel', 'arcade', 'office'];
export const ROADSIDE_PROP_IDS = [
  'streetlight',
  'tree',
  'bench',
  'fire-hydrant',
  'trash-can',
  'sign',
  'telephone-box',
  'parked-car'
];

/// Build the full built-in prop library: the demo's baked artwork props first
/// (when their data decoded), then one indexed prop per code-drawn definition.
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
