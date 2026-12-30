// Selectable weather for stages: clear, rain, storm, snow and fog. The same
// canvas drawing routine paints the editor preview and the full-screen weather
// overlay in the brawl (via a CanvasTexture), so both show identical effects:
// rain streaks, snowflakes, rolling fog, wind-driven drift and storm lightning.

export const WEATHER_DEFS = {
  clear: {
    id: 'clear',
    name: 'CLEAR',
    desc: 'Calm skies with slowly drifting clouds.',
    wind: 0.1,
    cloudSpeed: 1,
    tint: null,
    tintAlpha: 0
  },
  rain: {
    id: 'rain',
    name: 'RAIN',
    desc: 'Steady falling rain on a light breeze.',
    wind: 0.7,
    cloudSpeed: 1.9,
    tint: '#5d7894',
    tintAlpha: 0.1
  },
  storm: {
    id: 'storm',
    name: 'STORM',
    desc: 'Driving wind, heavy rain and lightning strikes.',
    wind: 1.8,
    cloudSpeed: 2.8,
    tint: '#0a1224',
    tintAlpha: 0.3
  },
  snow: {
    id: 'snow',
    name: 'SNOW',
    desc: 'Soft drifting snowflakes on a cold breeze.',
    wind: 0.5,
    cloudSpeed: 1.3,
    tint: '#dbe7f5',
    tintAlpha: 0.08
  },
  fog: {
    id: 'fog',
    name: 'FOG',
    desc: 'Thick fog banks rolling across the street.',
    wind: 0.15,
    cloudSpeed: 0.6,
    tint: '#c7d0da',
    tintAlpha: 0.32
  }
};

export const WEATHER_ORDER = ['clear', 'rain', 'storm', 'snow', 'fog'];

export function weatherDef(id) {
  return WEATHER_DEFS[id] || WEATHER_DEFS.clear;
}

function hash(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function mod(v, m) {
  return ((v % m) + m) % m;
}

function rgba(hex, alpha) {
  const s = hex.replace('#', '');
  const r = parseInt(s.slice(0, 2), 16);
  const g = parseInt(s.slice(2, 4), 16);
  const b = parseInt(s.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

let fogSprite = null;

function getFogSprite() {
  if (fogSprite) return fogSprite;
  const c = document.createElement('canvas');
  c.width = 160;
  c.height = 80;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(80, 40, 4, 80, 40, 76);
  g.addColorStop(0, 'rgba(240, 245, 250, 0.85)');
  g.addColorStop(0.55, 'rgba(225, 232, 240, 0.42)');
  g.addColorStop(1, 'rgba(220, 230, 240, 0)');
  x.save();
  x.translate(80, 40);
  x.scale(1, 0.5);
  x.translate(-80, -40);
  x.fillStyle = g;
  x.beginPath();
  x.arc(80, 40, 76, 0, Math.PI * 2);
  x.fill();
  x.restore();
  fogSprite = c;
  return fogSprite;
}

/// Paint the selected weather into a rectangle on a 2D canvas.
export function drawWeather(ctx, x, y, w, h, weatherId, timeMs) {
  const def = weatherDef(weatherId);
  if (def.id === 'clear' || w <= 0 || h <= 0) return;

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  if (def.tint && def.tintAlpha > 0) {
    ctx.fillStyle = rgba(def.tint, def.tintAlpha);
    ctx.fillRect(x, y, w, h);
  }

  const t = timeMs / 1000;

  if (def.id === 'rain' || def.id === 'storm') {
    const heavy = def.id === 'storm';
    const count = Math.min(260, Math.max(36, Math.floor((w * h) / 2300)));
    const speed = heavy ? 820 : 560;
    const wind = heavy ? 210 : 85;
    ctx.strokeStyle = heavy ? 'rgba(195, 220, 255, 0.55)' : 'rgba(190, 220, 255, 0.45)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      const seed = i * 7.13;
      const spanX = w + 200;
      const spanY = h + 60;
      const bx = hash(seed) * spanX;
      const by = hash(seed + 3.7) * spanY;
      const px = x + mod(bx - wind * t, spanX) - 100;
      const py = y + mod(by + speed * t, spanY) - 30;
      const len = 10 + hash(seed + 9.1) * (heavy ? 16 : 10);
      const dx = (-wind / speed) * len;
      ctx.moveTo(px, py);
      ctx.lineTo(px + dx, py + len);
    }
    ctx.stroke();
  }

  if (def.id === 'snow') {
    const count = Math.min(160, Math.max(36, Math.floor((w * h) / 3800)));
    const wind = 55;
    for (let i = 0; i < count; i++) {
      const seed = i * 5.77;
      const size = 1.5 + hash(seed + 2.2) * 2.5;
      const spanX = w + 120;
      const spanY = h + 40;
      const bx = hash(seed) * spanX;
      const by = hash(seed + 3.3) * spanY;
      const sway = Math.sin(t * 1.3 + i * 0.9) * 12;
      const fall = 85 * (0.7 + hash(seed + 4.4) * 0.6);
      const px = x + mod(bx + wind * t + sway, spanX) - 60;
      const py = y + mod(by + fall * t, spanY) - 20;
      ctx.fillStyle = `rgba(245, 250, 255, ${0.55 + hash(seed + 6.1) * 0.4})`;
      ctx.beginPath();
      ctx.arc(px, py, size, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  if (def.id === 'fog') {
    const blob = getFogSprite();
    for (let i = 0; i < 9; i++) {
      const seed = i * 8.41;
      const bw = w * (0.55 + hash(seed) * 0.5);
      const bh = h * (0.18 + hash(seed + 1.9) * 0.2);
      const speed = (10 + hash(seed + 2.8) * 18) * (def.wind + 0.4);
      const span = w + bw;
      const px = x + mod(hash(seed + 4.2) * span + speed * t, span) - bw;
      const py = y + hash(seed + 6.5) * (h - bh * 0.5);
      ctx.globalAlpha = 0.55 + hash(seed + 7.3) * 0.3;
      ctx.drawImage(blob, px, py, bw, bh);
    }
    ctx.globalAlpha = 1;
  }

  if (def.id === 'storm') {
    const cycle = 3600;
    const cycleIndex = Math.floor(timeMs / cycle);
    const phase = timeMs - cycleIndex * cycle;
    const strikeAt = 700 + hash(cycleIndex * 9.31) * 2200;
    const age = phase - strikeAt;
    if (age >= 0 && age < 420) {
      const flash = Math.max(0, 1 - age / 220);
      const flicker = age < 60 ? 1 : Math.floor(age / 45) % 2 === 0 ? 0.45 : 0.2;
      const a = flash * flicker;
      ctx.fillStyle = `rgba(225, 238, 255, ${0.6 * a})`;
      ctx.fillRect(x, y, w, h);
      if (age < 200) {
        const bx = x + w * (0.2 + hash(cycleIndex * 3.77) * 0.6);
        const bottomY = y + h * (0.45 + hash(cycleIndex * 5.19) * 0.2);
        ctx.beginPath();
        let cx = bx;
        ctx.moveTo(cx, y);
        const segs = 7;
        for (let s = 1; s <= segs; s++) {
          cx += (hash(cycleIndex * 11.3 + s * 4.7) - 0.5) * w * 0.08;
          const cy = y + (bottomY - y) * (s / segs);
          ctx.lineTo(cx, cy);
          if (s === 4) {
            ctx.lineTo(
              cx + (hash(cycleIndex + 2.3) - 0.5) * w * 0.12,
              cy + (bottomY - y) * 0.18
            );
            ctx.moveTo(cx, cy);
          }
        }
        ctx.strokeStyle = `rgba(140, 190, 255, ${0.5 * a})`;
        ctx.lineWidth = 6;
        ctx.stroke();
        ctx.strokeStyle = `rgba(235, 245, 255, ${0.55 + 0.4 * a})`;
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }
    }
  }

  ctx.restore();
}

/// A screen-space weather overlay for a Phaser scene (the HUD scene). It owns
/// one CanvasTexture covering the screen and only redraws when the weather is
/// not clear, capped at roughly 30 redraws per second.
export function createWeatherFx(scene) {
  const key = 'weather-fx';
  let canvas = null;
  let ctx = null;
  let texture = null;
  let image = null;
  let width = 0;
  let height = 0;
  let weatherId = 'clear';
  let active = false;
  let lastDraw = -999;

  function build(w, h) {
    width = Math.max(1, Math.round(w));
    height = Math.max(1, Math.round(h));
    canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    ctx = canvas.getContext('2d');
    if (scene.textures.exists(key)) scene.textures.remove(key);
    texture = scene.textures.addCanvas(key, canvas);
    image = scene.add.image(0, 0, key).setOrigin(0, 0).setDepth(5);
    image.setDisplaySize(width, height);
    image.setVisible(active);
  }

  build(scene.scale.width, scene.scale.height);

  return {
    setWeather(id) {
      weatherId = weatherDef(id).id;
      active = weatherId !== 'clear';
      if (image) image.setVisible(active);
      lastDraw = -999;
    },

    resize(w, h) {
      if (Math.round(w) === width && Math.round(h) === height) return;
      if (image) {
        image.destroy();
        image = null;
      }
      build(w, h);
      lastDraw = -999;
    },

    update(time) {
      if (!active || !ctx || !texture) return;
      if (time - lastDraw < 32) return;
      lastDraw = time;
      ctx.clearRect(0, 0, width, height);
      drawWeather(ctx, 0, 0, width, height, weatherId, time);
      if (texture.refresh) texture.refresh();
    },

    destroy() {
      if (image) {
        image.destroy();
        image = null;
      }
      if (scene.textures.exists(key)) scene.textures.remove(key);
      texture = null;
      ctx = null;
    }
  };
}
