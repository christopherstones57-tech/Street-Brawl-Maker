// Code-drawn pixel art for the street: sky gradient, far skyline, the road
// surface and combat effect textures. Houses and props live in the prop
// library (src/props/imageProps.js and src/props/propStore.js) instead.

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

function buildClouds(scene) {
  const W = 256;
  const H = 64;
  const canvas = makeCanvas(W, H);
  const ctx = canvas.getContext('2d');
  const cloud = (cx, baseY, s) => {
    const blocks = [
      [-30, 4, 60, 7, '#bcd6ee'],
      [-24, -3, 48, 8, '#e6f2ff'],
      [-14, -10, 28, 8, '#ffffff'],
      [2, -8, 24, 8, '#f4faff'],
      [16, -2, 18, 7, '#e6f2ff'],
      [-34, 8, 68, 5, '#9fc3e0']
    ];
    for (const [bx, by, bw, bh, color] of blocks) {
      put(ctx, cx + bx * s, baseY + by * s, bw * s, bh * s, color);
    }
  };
  ctx.globalAlpha = 0.9;
  cloud(48, 34, 1);
  cloud(140, 24, 1.2);
  cloud(216, 40, 0.9);
  ctx.globalAlpha = 1;
  addTexture(scene, 'clouds', canvas);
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
  buildClouds(scene);
  buildStreet(scene);
  buildEffects(scene);
}
