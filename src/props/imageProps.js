// High-quality built-in props loaded straight from the PNG pictures in the
// houses/, props/ and my props/ folders. Pictures keep their original
// resolution and colours: they are never resized or reduced to a palette.
// When a picture has an opaque white backdrop, just that backdrop is cleared
// to transparent so the artwork sits cleanly on the street; every other pixel
// is left as it is. Each folder's manifest.json lists the pictures to load,
// so new high-quality pictures can be added without touching the code.

const FOLDERS = [
  {
    dir: 'houses/',
    manifest: 'houses/manifest.json',
    idPrefix: 'house-png-',
    kind: 'house',
    // Used only when the manifest file cannot be fetched.
    fallback: [
      { file: 'arcade_fruit_and_veg_shop.png', name: 'FRUIT & VEG' },
      { file: 'arcade_house_variation_01_peach_gable.png', name: 'PEACH HOUSE' },
      { file: 'arcade_launderette.png', name: 'LAUNDERETTE' },
      { file: 'arcade_mobile_phone_shop.png', name: 'PHONE SHOP' },
      { file: 'arcade_pawn_shop.png', name: 'PAWN SHOP' },
      { file: 'arcade_video_game_arcade.png', name: 'GAME ARCADE' }
    ]
  },
  {
    dir: 'props/',
    manifest: 'props/manifest.json',
    idPrefix: 'prop-png-',
    kind: 'prop',
    fallback: []
  },
  {
    dir: 'my%20props/',
    manifest: 'my%20props/manifest.json',
    idPrefix: 'prop-png-',
    kind: 'prop',
    fallback: [
      { file: 'arcade_metal_extension_ladder.png', name: 'METAL LADDER' },
      { file: 'arcade_red_stepladder.png', name: 'RED STEPLADDER' },
      { file: 'arcade_red_telephone_box_prop.png', name: 'RED PHONE BOX' },
      { file: 'arcade_street_bench.png', name: 'STREET BENCH' },
      { file: 'arcade_tree_autumn_maple.png', name: 'AUTUMN MAPLE' },
      { file: 'arcade_tree_cherry_blossom.png', name: 'CHERRY BLOSSOM' },
      { file: 'arcade_tree_evergreen_pine.png', name: 'EVERGREEN PINE' },
      { file: 'arcade_wooden_ladder.png', name: 'WOODEN LADDER' }
    ]
  }
];

let loadedProps = null;
let loadPromise = null;

function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

function nameFromFile(file) {
  const base = file.replace(/\.[a-z0-9]+$/i, '');
  const clean = base.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return (clean || 'PROP').toUpperCase().slice(0, 40);
}

function isImageFile(file) {
  return (
    typeof file === 'string' &&
    file.length > 0 &&
    /^[A-Za-z0-9._ -]+$/.test(file) &&
    /\.(png|jpe?g|webp|gif|bmp)$/i.test(file)
  );
}

function normalizeEntry(entry) {
  if (typeof entry === 'string') {
    return { file: entry.trim(), name: '' };
  }
  if (entry && typeof entry === 'object' && typeof entry.file === 'string') {
    return {
      file: entry.file.trim(),
      name: typeof entry.name === 'string' ? entry.name.trim() : ''
    };
  }
  return null;
}

async function readManifest(folder) {
  try {
    const res = await fetch(folder.manifest, { cache: 'no-cache' });
    if (!res.ok) throw new Error('manifest missing');
    const data = await res.json();
    const list = Array.isArray(data)
      ? data
      : data && Array.isArray(data.items)
        ? data.items
        : null;
    if (list) return list;
  } catch {
    // Fall back to the pictures known to ship with this folder.
  }
  return folder.fallback || [];
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Could not load ${src}`));
    img.src = src;
  });
}

function isBackdrop(data, o) {
  const a = data[o + 3];
  if (a < 16) return true;
  const r = data[o];
  const g = data[o + 1];
  const b = data[o + 2];
  const min = Math.min(r, g, b);
  const max = Math.max(r, g, b);
  return min >= 198 && max - min <= 34;
}

/// Clear the near-white backdrop connected to the picture's border, leaving
/// everything inside the artwork untouched.
function clearWhiteBackdrop(data, w, h) {
  const total = w * h;
  const visited = new Uint8Array(total);
  const stack = new Int32Array(total);
  let top = 0;
  const push = (i) => {
    if (visited[i]) return;
    if (!isBackdrop(data, i * 4)) return;
    visited[i] = 1;
    stack[top++] = i;
  };
  for (let x = 0; x < w; x++) {
    push(x);
    push((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    push(y * w);
    push(y * w + w - 1);
  }
  while (top > 0) {
    const i = stack[--top];
    const o = i * 4;
    data[o] = 0;
    data[o + 1] = 0;
    data[o + 2] = 0;
    data[o + 3] = 0;
    const x = i % w;
    const y = (i - x) / w;
    if (x > 0) push(i - 1);
    if (x < w - 1) push(i + 1);
    if (y > 0) push(i - w);
    if (y < h - 1) push(i + w);
  }
}

/// Keep the picture at its full native resolution. A picture that already
/// has a transparent edge is left exactly as it is; one with an opaque white
/// border gets only that white border cleared.
function prepareSource(img) {
  const w = Math.max(1, img.naturalWidth || img.width);
  const h = Math.max(1, img.naturalHeight || img.height);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0, w, h);
  let image;
  try {
    image = ctx.getImageData(0, 0, w, h);
  } catch {
    return canvas;
  }
  const data = image.data;
  const edgePoints = [
    [0, 0],
    [w - 1, 0],
    [0, h - 1],
    [w - 1, h - 1],
    [Math.floor(w / 2), 0],
    [Math.floor(w / 2), h - 1],
    [0, Math.floor(h / 2)],
    [w - 1, Math.floor(h / 2)]
  ];
  let transparentEdge = false;
  for (const [x, y] of edgePoints) {
    if (data[(y * w + x) * 4 + 3] < 16) {
      transparentEdge = true;
      break;
    }
  }
  if (!transparentEdge) {
    clearWhiteBackdrop(data, w, h);
    ctx.putImageData(image, 0, 0);
  }
  return canvas;
}

async function loadAllFolders() {
  const props = [];
  const used = new Set();
  for (const folder of FOLDERS) {
    const list = await readManifest(folder);
    for (const raw of list) {
      const entry = normalizeEntry(raw);
      if (!entry || !isImageFile(entry.file)) continue;
      const base = entry.file.replace(/\.[a-z0-9]+$/i, '');
      const slug = slugify(base) || 'image';
      const id = `${folder.idPrefix}${slug}`.slice(0, 60);
      if (used.has(id)) continue;
      let img;
      try {
        img = await loadImage(`${folder.dir}${encodeURIComponent(entry.file)}`);
      } catch {
        continue;
      }
      const canvas = prepareSource(img);
      const width = canvas.width;
      const height = canvas.height;
      if (width < 1 || height < 1) continue;
      used.add(id);
      props.push({
        id,
        name: (entry.name || nameFromFile(entry.file)).slice(0, 40),
        width,
        height,
        image: canvas,
        imageBacked: true,
        kind: folder.kind,
        builtin: true
      });
    }
  }
  return props;
}

/// Load every picture listed in the houses/ and props/ manifests once, before
/// the prop store is filled. Resolves the loaded list (possibly empty).
export function ensureBuiltinPropsLoaded() {
  if (loadedProps) return Promise.resolve(loadedProps);
  if (!loadPromise) {
    loadPromise = loadAllFolders()
      .then((props) => {
        loadedProps = props;
        return props;
      })
      .catch(() => {
        loadedProps = loadedProps || [];
        return loadedProps;
      });
  }
  return loadPromise;
}

/// The loaded high-quality built-in props, ready for propStore.init().
export function buildBuiltinProps() {
  return (loadedProps || []).map((prop) => ({ ...prop }));
}
