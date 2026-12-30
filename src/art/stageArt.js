// Code-drawn pixel art for the street: sky gradient, far skyline, storefront
// buildings, the road surface and a few combat effect textures. Nothing here
// is loaded from disk; every texture is generated once when the game boots.

export const BUILDING_SPECS = [
  {
    key: 'bldg-brick', width: 66, height: 96,
    wall: '#b9543b', shade: '#8b382d', trim: '#f3ddb3', glass: '#1d3850',
    lit: '#ffd166', sign: '#1d8a8a', signInk: '#b9f5e8',
    awningA: '#f8f1e0', awningB: '#d7263d', door: '#5d352c'
  },
  {
    key: 'bldg-shop', width: 74, height: 86,
    wall: '#2f7f7b', shade: '#205b58', trim: '#f6e8c8', glass: '#173447',
    lit: '#ffd166', sign: '#f2c14e', signInk: '#4a2c12',
    awningA: '#f2c14e', awningB: '#c2410c', door: '#3f2a1d'
  },
  {
    key: 'bldg-hotel', width: 82, height: 114,
    wall: '#e0c28a', shade: '#b3915b', trim: '#6b4f3a', glass: '#21374f',
    lit: '#ffd166', sign: '#b91c1c', signInk: '#ffe4a3',
    awningA: '#7a1f1f', awningB: '#e6c073', door: '#4a2d1b'
  },
  {
    key: 'bldg-arcade', width: 70, height: 92,
    wall: '#5b3a8c', shade: '#3f2766', trim: '#f0d9ff', glass: '#161032',
    lit: '#22d3ee', sign: '#ec4899', signInk: '#fff0fb',
    awningA: '#22d3ee', awningB: '#7b2cbf', door: '#241a3d'
  },
  {
    key: 'bldg-office', width: 76, height: 106,
    wall: '#6c7a89', shade: '#4a5663', trim: '#dfe6ec', glass: '#1b3347',
    lit: '#ffe08a', sign: '#2563eb', signInk: '#dbeafe',
    awningA: '#334155', awningB: '#94a3b8', door: '#2b3642'
  }
];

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

function addTexture(scene, key, canvas) {
  if (!scene.textures.exists(key)) scene.textures.addCanvas(key, canvas);
}

function buildSky(scene) {
  const canvas = makeCanvas(8, 256);
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#14548f');
  grad.addColorStop(0.55, '#3f9ad6');
  grad.addColorStop(1, '#a7e2ff');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 8, 256);
  addTexture(scene, 'sky-grad', canvas);
}

function buildSkyline(scene) {
  const W = 128;
  const H = 84;
  const canvas = makeCanvas(W, H);
  const ctx = canvas.getContext('2d');
  let x = -4;
  let i = 0;
  while (x < W) {
    const w = 12 + Math.floor(hash(i * 3.1) * 12);
    const top = 22 + Math.floor(hash(i * 7.7 + 2) * 34);
    put(ctx, x, top, w, H - top, '#2a5b8c');
    put(ctx, x, top, w, 2, '#3b75aa');
    put(ctx, x + w - 2, top, 2, H - top, '#224b75');
    if (hash(i + 11) > 0.55) {
      put(ctx, x + Math.floor(w / 2), top - 8, 1, 8, '#2a5b8c');
      put(ctx, x + Math.floor(w / 2) - 1, top - 9, 3, 2, '#ff6b6b');
    }
    for (let wy = top + 5; wy < H - 6; wy += 7) {
      for (let wx = x + 3; wx < x + w - 3; wx += 6) {
        const lit = hash(wx * 0.9 + wy * 1.7 + i) > 0.72;
        put(ctx, wx, wy, 2, 3, lit ? '#ffd77a' : '#356b9c');
      }
    }
    x += w - 1;
    i++;
  }
  addTexture(scene, 'skyline', canvas);
}

function drawBuilding(canvas, spec) {
  const { width: w, height: h } = spec;
  const ctx = canvas.getContext('2d');

  // Wall, outer outline and roof cornice.
  put(ctx, 0, 0, w, h, '#17121c');
  put(ctx, 1, 3, w - 2, h - 4, spec.wall);
  put(ctx, w - 5, 3, 4, h - 4, spec.shade);
  put(ctx, 1, 0, w - 2, 5, '#17121c');
  put(ctx, 2, 2, w - 4, 2, spec.trim);
  put(ctx, 2, 4, w - 4, 1, spec.shade);

  // Faint brick courses on the upper wall.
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

  // Sign band with blocky "lettering".
  put(ctx, 3, signTop, w - 8, 8, '#17121c');
  put(ctx, 4, signTop + 1, w - 10, 6, spec.sign);
  for (let sx = 7; sx < w - 10; sx += 7) {
    const lw = 2 + Math.floor(hash(sx) * 3);
    put(ctx, sx, signTop + 3, lw, 2, spec.signInk);
  }

  // Striped awning.
  put(ctx, 2, shopTop - 4, w - 6, 1, '#17121c');
  for (let sx = 3, i = 0; sx < w - 5; sx += 5, i++) {
    put(ctx, sx, shopTop - 3, Math.min(5, w - 5 - sx), 5, i % 2 ? spec.awningB : spec.awningA);
  }
  put(ctx, 2, shopTop + 2, w - 6, 2, '#17121c');
  for (let sx = 3, i = 0; sx < w - 5; sx += 5, i++) {
    put(ctx, sx, shopTop + 3, Math.min(5, w - 5 - sx), 1, i % 2 ? spec.awningA : spec.awningB);
  }

  // Ground-floor shop window and door.
  put(ctx, 3, shopTop + 5, w - 7, 19, spec.shade);
  put(ctx, 6, shopTop + 8, Math.round(w * 0.38), 13, '#17121c');
  put(ctx, 7, shopTop + 9, Math.round(w * 0.38) - 2, 11, '#2b5877');
  put(ctx, 8, shopTop + 10, 3, 5, '#5b93b5');
  put(ctx, 12, shopTop + 13, 5, 2, '#f7d774');
  put(ctx, w - 19, shopTop + 6, 12, 18, '#17121c');
  put(ctx, w - 18, shopTop + 7, 10, 17, spec.door);
  put(ctx, w - 10, shopTop + 15, 2, 2, spec.buckle);
  put(ctx, 4, h - 2, w - 8, 1, spec.shade);
}

function buildBuildings(scene) {
  for (const spec of BUILDING_SPECS) {
    if (scene.textures.exists(spec.key)) continue;
    const canvas = makeCanvas(spec.width, spec.height);
    drawBuilding(canvas, spec);
    addTexture(scene, spec.key, canvas);
  }
}

function buildStreet(scene) {
  const W = 128;
  const H = 512;
  const canvas = makeCanvas(W, H);
  const ctx = canvas.getContext('2d');

  // Sidewalk and curb at the top of the strip.
  put(ctx, 0, 0, W, 24, '#a8a5a0');
  put(ctx, 0, 0, W, 3, '#d4d0c8');
  put(ctx, 0, 3, W, 1, '#77736e');
  for (let x = 0; x < W; x += 32) put(ctx, x, 3, 1, 21, '#8d8984');
  for (let x = 8; x < W; x += 32) {
    put(ctx, x, 10, 12, 1, '#96928c');
    put(ctx, x + 6, 16, 8, 1, '#b9b5ae');
  }
  put(ctx, 0, 24, W, 7, '#17121c');
  put(ctx, 0, 25, W, 4, '#8c8882');
  put(ctx, 0, 25, W, 1, '#d4d0c8');

  // Gutter and asphalt.
  put(ctx, 0, 31, W, H - 31, '#393e4a');
  put(ctx, 0, 31, W, 10, '#2f343f');
  put(ctx, 0, 41, W, 2, '#454b59');
  for (let i = 0; i < 190; i++) {
    const x = Math.floor(hash(i * 2.3) * W);
    const y = 46 + Math.floor(hash(i * 5.7 + 4) * (H - 54));
    const c = hash(i * 9.1) > 0.5 ? '#323743' : '#434957';
    put(ctx, x, y, 1 + (i % 2), 1, c);
  }
  // Drain grates along the gutter.
  for (const gx of [20, 84]) {
    put(ctx, gx, 33, 18, 5, '#1c2029');
    for (let g = 0; g < 5; g++) put(ctx, gx + 2 + g * 3, 34, 1, 3, '#5b6272');
  }
  // Cracks and tar patches.
  for (let i = 0; i < 5; i++) {
    const cx = Math.floor(hash(i * 13.7 + 1) * (W - 20)) + 8;
    const cy = 70 + Math.floor(hash(i * 17.3 + 2) * 380);
    put(ctx, cx, cy, 8, 1, '#2c313b');
    put(ctx, cx + 8, cy + 1, 5, 1, '#2c313b');
    put(ctx, cx + 4, cy + 2, 4, 1, '#2c313b');
  }
  // Broken yellow lane dashes well below the fighting line.
  for (const dy of [196, 330, 464]) {
    put(ctx, 42, dy, 48, 6, '#c99a2e');
    put(ctx, 46, dy + 1, 18, 2, '#f1c651');
  }
  addTexture(scene, 'street-strip', canvas);
}

function buildEffects(scene) {
  if (!scene.textures.exists('fx-hit')) {
    const c = makeCanvas(64, 64);
    const ctx = c.getContext('2d');
    ctx.translate(32, 32);
    const spikes = 12;
    ctx.beginPath();
    for (let i = 0; i < spikes * 2; i++) {
      const r = i % 2 === 0 ? (i % 4 === 0 ? 30 : 22) : 11;
      const a = (i / (spikes * 2)) * Math.PI * 2;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = '#ff9f1c';
    ctx.fill();
    ctx.beginPath();
    for (let i = 0; i < spikes * 2; i++) {
      const r = i % 2 === 0 ? (i % 4 === 0 ? 20 : 15) : 7;
      const a = (i / (spikes * 2)) * Math.PI * 2;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = '#fff3b0';
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, 7, 0, Math.PI * 2);
    ctx.fill();
    addTexture(scene, 'fx-hit', c);
  }

  if (!scene.textures.exists('fx-ring')) {
    const c = makeCanvas(160, 160);
    const ctx = c.getContext('2d');
    ctx.strokeStyle = '#ffe066';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(80, 80, 68, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(80, 80, 68, 0, Math.PI * 2);
    ctx.stroke();
    addTexture(scene, 'fx-ring', c);
  }
}

export function buildStageTextures(scene) {
  buildSky(scene);
  buildSkyline(scene);
  buildBuildings(scene);
  buildStreet(scene);
  buildEffects(scene);
}
