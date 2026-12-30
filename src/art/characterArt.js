// Code-drawn pixel art for the two built-in fighters. Every frame is a 64x128
// canvas rendered from a small 32x64 pixel grid (2 canvas pixels per art pixel)
// and then quantised into an editable indexed 256x512 character sheet.

import {
  SHEET_W,
  SHEET_H,
  FRAME_W,
  FRAME_H,
  FRAME_COUNT,
  GRID_COLS,
  PALETTE_SIZE,
  frameTextureKey
} from '../characters/characterStore.js';

const B = 2;

const STYLES = {
  player: {
    outline: '#1b1420',
    skin: '#f2b279',
    skinShade: '#c97e54',
    hair: '#241a24',
    hairHi: '#44303d',
    headgear: 'bandana',
    band: '#e63946',
    bandHi: '#ff7b7b',
    top: '#f5f0e4',
    topShade: '#c7c0b3',
    vest: '#d7263d',
    vestShade: '#961a2d',
    belt: '#2b2430',
    buckle: '#f2c14e',
    pants: '#2b3552',
    pantsShade: '#1b2238',
    shoe: '#f7f3ea',
    shoeAccent: '#e63946',
    glove: '#d7263d',
    shades: false
  },
  enemy: {
    outline: '#140f1c',
    skin: '#d49a6a',
    skinShade: '#a56c46',
    hair: '#39d353',
    hairHi: '#8cf59b',
    headgear: 'mohawk',
    band: '#39d353',
    bandHi: '#8cf59b',
    top: '#6d28d9',
    topShade: '#4c1d95',
    vest: '#2e1065',
    vestShade: '#1e0a45',
    belt: '#17131f',
    buckle: '#f2c14e',
    pants: '#1d1d27',
    pantsShade: '#111118',
    shoe: '#f2c14e',
    shoeAccent: '#c2410c',
    glove: '#2b2b38',
    shades: true
  }
};

// Joint layout: shoulders and hips anchor the torso; arm/leg arrays are
// [start, joint, end] in 32x64 art pixels. All poses face right.
const POSE_DEFS = {
  'idle-0': {
    shoulder: [16, 27], hip: [16, 41], head: [16, 17],
    armB: [[14, 28], [10, 33], [12, 36]],
    armF: [[19, 28], [24, 31], [26, 34]],
    legB: [[14, 41], [11, 49], [11, 57]],
    legF: [[18, 41], [21, 49], [22, 57]]
  },
  'idle-1': {
    shoulder: [16, 28], hip: [16, 42], head: [16, 18],
    armB: [[14, 29], [10, 34], [12, 37]],
    armF: [[19, 29], [24, 32], [26, 35]],
    legB: [[14, 42], [11, 50], [11, 57]],
    legF: [[18, 42], [21, 50], [22, 57]]
  },
  'run-0': {
    shoulder: [17, 27], hip: [15, 41], head: [18, 17],
    armB: [[14, 29], [10, 31], [7, 34]],
    armF: [[20, 28], [24, 32], [27, 29]],
    legB: [[14, 41], [10, 47], [8, 54]],
    legF: [[17, 41], [21, 47], [24, 55]]
  },
  'run-1': {
    shoulder: [17, 27], hip: [16, 40], head: [18, 17],
    armB: [[14, 29], [11, 34], [10, 38]],
    armF: [[20, 29], [23, 33], [25, 36]],
    legB: [[15, 41], [13, 49], [13, 57]],
    legF: [[18, 41], [20, 47], [22, 53]]
  },
  'run-2': {
    shoulder: [15, 27], hip: [17, 41], head: [14, 17],
    armB: [[13, 29], [18, 33], [22, 32]],
    armF: [[18, 29], [14, 31], [10, 35]],
    legB: [[18, 41], [22, 47], [25, 55]],
    legF: [[14, 41], [10, 48], [7, 54]]
  },
  'run-3': {
    shoulder: [16, 27], hip: [16, 40], head: [16, 17],
    armB: [[14, 29], [16, 33], [18, 36]],
    armF: [[18, 29], [14, 33], [12, 37]],
    legB: [[17, 41], [19, 47], [21, 53]],
    legF: [[15, 41], [13, 49], [12, 57]]
  },
  'jump-0': {
    shoulder: [16, 25], hip: [16, 39], head: [16, 15],
    armB: [[14, 27], [10, 22], [7, 24]],
    armF: [[19, 27], [24, 23], [27, 20]],
    legB: [[14, 39], [11, 46], [14, 51]],
    legF: [[18, 39], [22, 44], [21, 50]]
  },
  'punch-0': {
    shoulder: [15, 27], hip: [15, 41], head: [16, 17],
    armB: [[13, 29], [19, 32], [24, 33]],
    armF: [[18, 29], [14, 33], [11, 34]],
    legB: [[14, 41], [11, 49], [11, 57]],
    legF: [[18, 41], [21, 49], [22, 57]]
  },
  'punch-1': {
    shoulder: [18, 27], hip: [16, 41], head: [19, 17],
    armB: [[14, 29], [11, 34], [12, 37]],
    armF: [[20, 28], [25, 28], [29, 28]],
    legB: [[13, 41], [10, 49], [9, 57]],
    legF: [[19, 41], [22, 49], [24, 57]]
  },
  'kick-0': {
    shoulder: [15, 27], hip: [15, 41], head: [16, 17],
    armB: [[13, 29], [10, 33], [12, 36]],
    armF: [[18, 28], [22, 31], [23, 35]],
    legB: [[14, 41], [13, 49], [13, 57]],
    legF: [[18, 40], [23, 41], [22, 47]]
  },
  'kick-1': {
    shoulder: [13, 25], hip: [15, 41], head: [13, 15],
    armB: [[11, 27], [6, 32], [8, 36]],
    armF: [[16, 26], [20, 31], [22, 35]],
    legB: [[13, 41], [12, 50], [12, 57]],
    legF: [[17, 40], [23, 38], [28, 36]]
  },
  'flyingKick-0': {
    shoulder: [12, 27], hip: [17, 35], head: [10, 18],
    armB: [[10, 29], [5, 33], [4, 36]],
    armF: [[15, 28], [20, 31], [23, 34]],
    legF: [[19, 37], [24, 39], [28, 42]],
    legB: [[14, 36], [10, 42], [12, 47]]
  },
  'flyingKick-1': {
    shoulder: [12, 28], hip: [17, 36], head: [10, 19],
    armB: [[10, 30], [5, 34], [4, 38]],
    armF: [[15, 29], [20, 32], [24, 34]],
    legF: [[19, 38], [24, 40], [28, 43]],
    legB: [[14, 37], [11, 43], [14, 48]]
  },
  'special-0': {
    shoulder: [16, 29], hip: [16, 42], head: [16, 19],
    armB: [[13, 30], [18, 33], [12, 35]],
    armF: [[19, 30], [14, 34], [21, 36]],
    legB: [[13, 42], [9, 50], [8, 57]],
    legF: [[19, 42], [23, 50], [25, 57]]
  },
  'special-1': {
    shoulder: [16, 30], hip: [16, 40], head: [16, 20],
    armB: [[12, 31], [6, 31], [2, 31]],
    armF: [[20, 31], [25, 31], [29, 30]],
    legB: [[14, 41], [11, 49], [9, 57]],
    legF: [[18, 40], [24, 39], [28, 38]]
  },
  'hurt-0': {
    shoulder: [13, 27], hip: [16, 41], head: [11, 17],
    armB: [[11, 29], [7, 25], [5, 22]],
    armF: [[16, 29], [21, 26], [24, 23]],
    legB: [[14, 41], [10, 49], [8, 57]],
    legF: [[18, 41], [22, 48], [24, 57]]
  }
};

// The ten sheet cells each built-in starts with. Slot numbers are row-major
// positions in the 4x4 sheet grid (cells 10-15 stay empty).
export const BUILTIN_POSE_BY_SLOT = [
  'idle-0',
  'run-0',
  'run-2',
  'jump-0',
  'punch-1',
  'kick-1',
  'flyingKick-0',
  'special-1',
  'hurt-0',
  'idle-1'
];

function frameKeysFor(kind) {
  const f = (slot) => frameTextureKey(kind, slot);
  return {
    idle: [f(0), f(9)],
    run: [f(1), f(2)],
    jump: [f(3)],
    punch: [f(4)],
    kick: [f(5)],
    flyingKick: [f(6)],
    special: [f(7)],
    hurt: [f(8)],
    ko: [f(8)],
    windup: [f(0)],
    strike: [f(4)]
  };
}

export const PLAYER_FRAMES = frameKeysFor('player');
export const ENEMY_FRAMES = frameKeysFor('enemy');

function rect(ctx, x, y, w, h, color) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x * B), Math.round(y * B), Math.round(w * B), Math.round(h * B));
}

function stamp(ctx, cx, cy, size, color) {
  const s = Math.max(1, Math.round(size));
  rect(ctx, Math.round(cx - s / 2), Math.round(cy - s / 2), s, s, color);
}

function line(ctx, a, b, thickness, color) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) * 2));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    stamp(ctx, a[0] + dx * t, a[1] + dy * t, thickness, color);
  }
}

function drawLimb(ctx, pts, outline, main, thick) {
  for (let i = 0; i < pts.length - 1; i++) {
    line(ctx, pts[i], pts[i + 1], thick + 2, outline);
  }
  for (let i = 0; i < pts.length - 1; i++) {
    line(ctx, pts[i], pts[i + 1], thick, main);
  }
}

function drawShoe(ctx, style, foot, accent) {
  const [fx, fy] = foot;
  rect(ctx, fx - 2, fy - 1, 6, 3, style.outline);
  rect(ctx, fx - 1, fy - 1, 4, 1, style.shoe);
  rect(ctx, fx + 1, fy, 3, 1, accent || style.shoeAccent);
}

function drawArm(ctx, style, pts, back) {
  drawLimb(ctx, pts, style.outline, back ? style.skinShade : style.skin, 2);
  const fist = pts[pts.length - 1];
  stamp(ctx, fist[0], fist[1], 5, style.outline);
  stamp(ctx, fist[0], fist[1], 3, style.glove);
}

function drawLeg(ctx, style, pts, back) {
  drawLimb(ctx, pts, style.outline, back ? style.pantsShade : style.pants, 3);
  drawShoe(ctx, style, pts[pts.length - 1], back ? style.buckle : style.shoeAccent);
}

function drawTorso(ctx, style, shoulder, hip) {
  const [sx, sy] = shoulder;
  const [hx, hy] = hip;
  // Short neck bridges the head and shoulders; the head is drawn over it.
  rect(ctx, sx - 2, sy - 4, 4, 5, style.outline);
  rect(ctx, sx - 1, sy - 4, 2, 5, style.skinShade);
  const rows = Math.max(2, hy - sy);
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    const cx = sx + (hx - sx) * t;
    const w = 11.5 - t * 2;
    rect(ctx, cx - w / 2 - 1, sy + i, w + 2, 1, style.outline);
    rect(ctx, cx - w / 2, sy + i, w, 1, style.top);
    rect(ctx, cx - w / 2, sy + i, 3, 1, style.vest);
    rect(ctx, cx + w / 2 - 3, sy + i, 3, 1, style.vest);
    if (i === Math.floor(rows * 0.42)) {
      rect(ctx, cx - w / 2 + 3, sy + i, w - 6, 1, style.vestShade);
    }
  }
  rect(ctx, hx - 6, hy - 1, 12, 3, style.outline);
  rect(ctx, hx - 5, hy - 1, 10, 1, style.belt);
  rect(ctx, hx - 1, hy - 1, 2, 1, style.buckle);
}

function drawHead(ctx, style, hx, hy) {
  // Rounded blocky head outline, then skin.
  rect(ctx, hx - 5, hy - 4, 10, 10, style.outline);
  rect(ctx, hx - 4, hy - 5, 8, 12, style.outline);
  rect(ctx, hx - 4, hy - 4, 9, 9, style.skin);
  rect(ctx, hx - 4, hy - 3, 2, 7, style.skinShade);
  rect(ctx, hx - 1, hy + 4, 4, 1, style.skinShade);

  if (style.headgear === 'bandana') {
    // Spiky hair silhouette, then the red headband and trailing knot.
    rect(ctx, hx - 5, hy - 6, 9, 3, style.outline);
    rect(ctx, hx - 4, hy - 5, 8, 2, style.hair);
    rect(ctx, hx - 5, hy - 8, 3, 3, style.outline);
    rect(ctx, hx - 5, hy - 8, 2, 2, style.hairHi);
    rect(ctx, hx - 1, hy - 8, 3, 3, style.outline);
    rect(ctx, hx - 1, hy - 8, 2, 2, style.hairHi);
    rect(ctx, hx + 2, hy - 7, 2, 2, style.outline);
    rect(ctx, hx - 5, hy - 3, 10, 2, style.band);
    rect(ctx, hx - 3, hy - 3, 4, 1, style.bandHi);
    rect(ctx, hx - 8, hy - 2, 4, 2, style.band);
    rect(ctx, hx - 9, hy, 3, 1, style.band);
  } else {
    // Green mohawk with studded bangs.
    rect(ctx, hx - 4, hy - 5, 10, 3, style.outline);
    rect(ctx, hx - 4, hy - 4, 2, 2, style.skinShade);
    rect(ctx, hx - 3, hy - 7, 6, 3, style.outline);
    rect(ctx, hx - 2, hy - 9, 3, 5, style.outline);
    rect(ctx, hx - 2, hy - 8, 2, 4, style.hair);
    rect(ctx, hx, hy - 7, 2, 3, style.hairHi);
  }

  if (style.shades) {
    rect(ctx, hx - 2, hy - 2, 7, 2, style.outline);
    rect(ctx, hx, hy - 2, 2, 1, style.hairHi);
    rect(ctx, hx + 3, hy - 2, 2, 1, style.hairHi);
  } else {
    rect(ctx, hx + 1, hy - 2, 3, 2, '#ffffff');
    rect(ctx, hx + 2, hy - 2, 1, 2, style.outline);
    rect(ctx, hx, hy - 4, 4, 1, style.hair);
  }
  rect(ctx, hx + 1, hy + 2, 3, 1, style.outline);
}

function drawFrame(ctx, style, pose) {
  drawLeg(ctx, style, pose.legB, true);
  drawArm(ctx, style, pose.armB, true);
  drawTorso(ctx, style, pose.shoulder, pose.hip);
  drawLeg(ctx, style, pose.legF, false);
  drawHead(ctx, style, pose.head[0], pose.head[1]);
  drawArm(ctx, style, pose.armF, false);
}

function hexFromRgb(r, g, b) {
  const to2 = (v) => v.toString(16).padStart(2, '0');
  return `#${to2(r)}${to2(g)}${to2(b)}`;
}

/// Draw the ten built-in poses for one fighter and quantise them into an
/// indexed 256x512 sheet with a compact palette (well under the 256 limit).
export function buildBuiltinCharacter(kind) {
  const style = STYLES[kind];
  const pixels = new Uint8Array(SHEET_W * SHEET_H);
  const palette = [null];
  const colorToIndex = new Map();

  for (let slot = 0; slot < FRAME_COUNT; slot++) {
    const pose = POSE_DEFS[BUILTIN_POSE_BY_SLOT[slot]];
    const canvas = document.createElement('canvas');
    canvas.width = FRAME_W;
    canvas.height = FRAME_H;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    drawFrame(ctx, style, pose);

    const data = ctx.getImageData(0, 0, FRAME_W, FRAME_H).data;
    const col = slot % GRID_COLS;
    const row = Math.floor(slot / GRID_COLS);
    const ox = col * FRAME_W;
    const oy = row * FRAME_H;

    for (let fy = 0; fy < FRAME_H; fy++) {
      for (let fx = 0; fx < FRAME_W; fx++) {
        const i = (fy * FRAME_W + fx) * 4;
        if (data[i + 3] < 8) continue;
        const hex = hexFromRgb(data[i], data[i + 1], data[i + 2]);
        let idx = colorToIndex.get(hex);
        if (idx === undefined) {
          if (palette.length >= PALETTE_SIZE) {
            idx = 1;
          } else {
            idx = palette.length;
            palette.push(hex);
            colorToIndex.set(hex, idx);
          }
        }
        pixels[(oy + fy) * SHEET_W + (ox + fx)] = idx;
      }
    }
  }

  while (palette.length < PALETTE_SIZE) palette.push(null);
  return { pixels, palette };
}
