// Stage data shared by the stage builder and the brawl. A stage owns its
// background layers (each with its own parallax speed and depth), the props
// placed along the street, solid versions of those props, enemy wave markers
// and the player start point. Changes stay in this store for the session, like
// the character and prop stores.

import {
  STAGE_WIDTH,
  GROUND_Y,
  LANE_MIN_Y,
  LANE_MAX_Y,
  MAX_WAVE_COUNT,
  BREAKABLE,
  normalizePropDrop
} from '../combat.js';
import { propStore } from '../props/propStore.js';
import {
  DEMO_BUILDING_IDS,
  DEMO_ROADSIDE_IDS,
  OLD_BUILDING_PROP_IDS,
  OLD_ROADSIDE_PROP_IDS,
  demoArtScale,
  demoArtDimensions
} from '../art/demoArt.js';

// Default world size of a high-resolution picture prop (its longest side),
// so a large source picture is placed at a sensible size on the street and
// the scale buttons can then adjust it from there.
const HOUSE_TARGET_SIZE = 256;
const PROP_TARGET_SIZE = 160;

export const STAGE_EDIT_TOP = -350;
export const STAGE_EDIT_BOTTOM = 240;
export const WEATHER_ORDER = ['clear', 'rain', 'storm', 'snow', 'fog'];

export const LAYER_DEFS = {
  sky: { name: 'SKY', parallax: 0, depth: -100, y: 0, scale: 1 },
  backdrop: { name: 'BACKDROP', parallax: 0.25, depth: -90, y: 10, scale: 4 }
};

/// Older saves named their tiled picture layers clouds and skyline. They are
/// read back as plain backdrop layers (or dropped when they held the removed
/// built-in blocky artwork).
const LAYER_KIND_ALIASES = {
  sky: 'sky',
  backdrop: 'backdrop',
  clouds: 'backdrop',
  skyline: 'backdrop'
};

export function laneDepth(y) {
  const t = Math.max(0, Math.min(1, (y - LANE_MIN_Y) / (LANE_MAX_Y - LANE_MIN_Y)));
  return 19.5 + t * 0.9;
}

/// The solid footprint of a placed prop, in world pixels, centred on its base.
export function obstacleFootprint(prop, item) {
  const s = item.scale || 1;
  const w = Math.max(16, prop.width * s * 0.72);
  const d = Math.max(18, Math.min(48, prop.width * s * 0.32));
  return { x: item.x, y: item.y, w, h: d };
}

export function defaultScaleForProp(propId) {
  const prop = propStore.get(propId);
  if (prop && prop.imageBacked) {
    const target = prop.kind === 'house' ? HOUSE_TARGET_SIZE : PROP_TARGET_SIZE;
    const scale = target / Math.max(1, Math.max(prop.width, prop.height));
    return Math.round(Math.max(0.01, Math.min(6, scale)) * 1000) / 1000;
  }
  const artScale = demoArtScale(propId);
  return artScale > 0 ? artScale : 2;
}

export function defaultDepthForProp(propId) {
  const prop = propStore.get(propId);
  return prop && prop.kind === 'house' ? -50 : -24;
}

/// A brand-new project is just the road: no sky, clouds, props, houses or
/// enemies until the user builds their own street.
function createDefaultStage() {
  return {
    width: STAGE_WIDTH,
    weather: 'clear',
    start: { x: 220, y: GROUND_Y },
    layers: [],
    props: [],
    waves: [],
    pickups: []
  };
}

/// The built-in demo street that used to be the default project, kept here
/// only to recognise an untouched demo save so it can be swapped for the
/// empty road above.
function buildDemoDefaultStage() {
  const stage = {
    width: STAGE_WIDTH,
    weather: 'clear',
    start: { x: 220, y: GROUND_Y },
    layers: [
      { id: 'layer-sky-1', kind: 'sky', parallax: 0, depth: -100, y: 0, scale: 1 },
      {
        id: 'layer-clouds-1',
        kind: 'clouds',
        parallax: 0.12,
        depth: -95,
        y: -180,
        scale: 2,
        image: 'builtin:clouds'
      },
      {
        id: 'layer-skyline-1',
        kind: 'skyline',
        parallax: 0.25,
        depth: -90,
        y: 10,
        scale: 4,
        image: 'builtin:skyline'
      }
    ],
    props: [],
    waves: []
  };

  const buildingIds = DEMO_BUILDING_IDS.filter((id) => demoArtDimensions(id));
  let cursor = -44;
  let i = 0;
  while (buildingIds.length > 0 && cursor < STAGE_WIDTH + 80) {
    const propId = buildingIds[i % buildingIds.length];
    const dims = demoArtDimensions(propId);
    const scale = defaultScaleForProp(propId);
    const w = dims.width * scale;
    stage.props.push({
      id: `prop-b-${i + 1}`,
      propId,
      x: Math.round(cursor + w / 2),
      y: 10,
      scale,
      depth: -50 - (i % 2),
      solid: false,
      breakable: false,
      health: BREAKABLE.defaultHealth
    });
    cursor += w - 12;
    i++;
  }

  const roadsideIds = DEMO_ROADSIDE_IDS.filter((id) => demoArtDimensions(id));
  if (roadsideIds.length > 0) {
    let rx = 96;
    let n = 0;
    while (rx < STAGE_WIDTH - 40) {
      const propId = roadsideIds[n % roadsideIds.length];
      stage.props.push({
        id: `prop-r-${n + 1}`,
        propId,
        x: Math.round(rx),
        y: 22,
        scale: defaultScaleForProp(propId),
        depth: -24,
        solid: false,
        breakable: false,
        health: BREAKABLE.defaultHealth
      });
      n++;
      rx += 150 + (n % 3) * 28;
    }
  }

  const addSolid = (propId, x, y) => {
    stage.props.push({
      id: `prop-o-${stage.props.length + 1}`,
      propId,
      x,
      y,
      scale: 2,
      depth: laneDepth(y),
      solid: true,
      breakable: false,
      health: BREAKABLE.defaultHealth
    });
  };
  addSolid('trash-can', 2500, 98);
  addSolid('parked-car', 4700, 176);
  addSolid('trash-can', 6900, 174);

  const waveX = [400, 2200, 4000, 5800, 7600];
  for (let k = 0; k < waveX.length; k++) {
    stage.waves.push({
      id: `wave-${k + 1}`,
      x: waveX[k],
      y: GROUND_Y,
      count: 1,
      boss: false,
      enemies: []
    });
  }
  return stage;
}

/// The default stage as it was built before the demo artwork was added, used
/// to recognise untouched saves that can be upgraded to the new demo street.
/// The old code-drawn houses and props are listed here by id and width so the
/// check still works now that those props have been retired from the library.
const LEGACY_BUILDINGS = [
  ['brick-house', 88],
  ['storefront', 96],
  ['hotel', 90],
  ['arcade', 84],
  ['office', 88]
];
const LEGACY_ROADSIDE_IDS = [
  'streetlight',
  'tree',
  'bench',
  'fire-hydrant',
  'trash-can',
  'sign',
  'telephone-box',
  'parked-car'
];

function buildLegacyDefaultStage() {
  const stage = {
    width: STAGE_WIDTH,
    weather: 'clear',
    start: { x: 220, y: GROUND_Y },
    layers: [
      { id: 'layer-sky-1', kind: 'sky', parallax: 0, depth: -100, y: 0, scale: 1 },
      { id: 'layer-clouds-1', kind: 'clouds', parallax: 0.12, depth: -95, y: -180, scale: 2 },
      { id: 'layer-skyline-1', kind: 'skyline', parallax: 0.25, depth: -90, y: 10, scale: 4 }
    ],
    props: [],
    waves: []
  };
  let cursor = -44;
  let i = 0;
  while (cursor < STAGE_WIDTH + 80) {
    const [propId, propW] = LEGACY_BUILDINGS[i % LEGACY_BUILDINGS.length];
    const w = propW * 2;
    stage.props.push({
      id: `prop-b-${i + 1}`,
      propId,
      x: Math.round(cursor + w / 2),
      y: 10,
      scale: 2,
      depth: -50 - (i % 2),
      solid: false,
      breakable: false,
      health: BREAKABLE.defaultHealth
    });
    cursor += w - 10;
    i++;
  }
  let rx = 96;
  let n = 0;
  while (rx < STAGE_WIDTH - 40) {
    const propId = LEGACY_ROADSIDE_IDS[n % LEGACY_ROADSIDE_IDS.length];
    const isCar = propId === 'parked-car';
    stage.props.push({
      id: `prop-r-${n + 1}`,
      propId,
      x: Math.round(rx),
      y: isCar ? 62 : 22,
      scale: 2,
      depth: isCar ? -22 : -24,
      solid: false,
      breakable: false,
      health: BREAKABLE.defaultHealth
    });
    n++;
    rx += 150 + (n % 3) * 28;
  }
  const addSolid = (propId, x, y) => {
    stage.props.push({
      id: `prop-o-${stage.props.length + 1}`,
      propId,
      x,
      y,
      scale: 2,
      depth: laneDepth(y),
      solid: true,
      breakable: false,
      health: BREAKABLE.defaultHealth
    });
  };
  addSolid('trash-can', 2500, 98);
  addSolid('parked-car', 4700, 176);
  addSolid('trash-can', 6900, 174);
  const waveX = [400, 2200, 4000, 5800, 7600];
  for (let k = 0; k < waveX.length; k++) {
    stage.waves.push({
      id: `wave-${k + 1}`,
      x: waveX[k],
      y: GROUND_Y,
      count: 1,
      boss: false,
      enemies: []
    });
  }
  return stage;
}

function stageShape(stage, dropDemoExtras) {
  const layers = (stage.layers || []).filter(
    (l) => l && (!dropDemoExtras || l.image !== 'builtin:windmill')
  );
  const props = (stage.props || []).filter(
    (p) => p && (!dropDemoExtras || p.propId !== 'dog')
  );
  return {
    weather: stage.weather,
    start: stage.start ? `${stage.start.x}:${stage.start.y}` : '',
    layers: layers
      .map((l) => [l.id, l.kind, l.parallax, l.depth, l.y, l.scale, l.image || null].join(':'))
      .join('|'),
    props: props
      .map((p) =>
        [
          p.id,
          p.propId,
          p.x,
          p.y,
          p.scale,
          p.depth,
          !!p.solid,
          !!p.breakable,
          p.health,
          normalizePropDrop(p.drop)
        ].join(':')
      )
      .join('|'),
    waves: (stage.waves || [])
      .map((w) =>
        [w.id, w.x, w.y, w.count, !!w.boss, Array.isArray(w.enemies) ? w.enemies.join(',') : ''].join(':')
      )
      .join('|'),
    pickups: (stage.pickups || [])
      .map((p) => [p.id, p.kind, p.x, p.y].join(':'))
      .join('|')
  };
}

function sameStageShape(saved, expected, dropDemoExtras) {
  if (!saved || typeof saved !== 'object') return false;
  const a = stageShape(saved, dropDemoExtras);
  const b = stageShape(expected, false);
  return (
    a.weather === b.weather &&
    a.start === b.start &&
    a.layers === b.layers &&
    a.props === b.props &&
    a.waves === b.waves &&
    a.pickups === b.pickups
  );
}

/// True when a saved stage is still the untouched original default street.
export function isLegacyDemoStage(saved) {
  return sameStageShape(saved, buildLegacyDefaultStage(), false);
}

/// True when a saved stage is still the untouched built-in demo street (the
/// houses and props version, with or without the old dog and windmill), so
/// loading it can swap it for the empty road a new project starts from.
export function isDemoDefaultStage(saved) {
  return sameStageShape(saved, buildDemoDefaultStage(), true);
}

function finiteNumber(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function makeRestoreId(prefix, used) {
  let n = 1;
  let id;
  do {
    id = `${prefix}-${n++}`;
  } while (used.has(id));
  used.add(id);
  return id;
}

let stage = null;
let ready = false;
let idCounter = 0;

function stageHasId(id) {
  if (!stage) return false;
  if (stage.layers.some((l) => l.id === id)) return true;
  if (stage.props.some((p) => p.id === id)) return true;
  if (stage.waves.some((w) => w.id === id)) return true;
  if ((stage.pickups || []).some((p) => p.id === id)) return true;
  return false;
}

export const stageStore = {
  get ready() {
    return ready;
  },

  init() {
    stage = createDefaultStage();
    idCounter = 0;
    ready = true;
  },

  get stage() {
    return stage;
  },

  reset() {
    stage = createDefaultStage();
    idCounter = 0;
  },

  /// Replace the stage with a saved stage object, sanitising every field and
  /// falling back to defaults for anything missing or invalid. Returns false
  /// when the saved data is too broken to use, leaving the current stage as is.
  restore(saved) {
    if (!saved || typeof saved !== 'object') return false;
    if (
      !Array.isArray(saved.layers) ||
      !Array.isArray(saved.props) ||
      !Array.isArray(saved.waves)
    ) {
      return false;
    }

    const used = new Set();
    const layers = [];
    for (const item of saved.layers) {
      if (!item || typeof item !== 'object') continue;
      const kind = LAYER_KIND_ALIASES[item.kind];
      if (!kind) continue;
      const image =
        typeof item.image === 'string' &&
        item.image.startsWith('data:image/') &&
        item.image.length <= 1500000
          ? item.image
          : null;
      // The built-in blocky cloud and skyline pictures are gone: an old
      // cloud/skyline layer without its own imported picture is dropped.
      if (kind === 'backdrop' && !image) continue;
      const def = LAYER_DEFS[kind];
      let id = typeof item.id === 'string' ? item.id.trim().slice(0, 60) : '';
      if (!id || used.has(id)) id = makeRestoreId('layer', used);
      else used.add(id);
      layers.push({
        id,
        kind,
        parallax: Math.max(0, Math.min(1.5, finiteNumber(item.parallax, def.parallax))),
        depth: Math.max(-160, Math.min(-35, finiteNumber(item.depth, def.depth))),
        y: Math.max(-600, Math.min(400, finiteNumber(item.y, def.y))),
        scale: Math.max(0.25, Math.min(8, finiteNumber(item.scale, def.scale))),
        image
      });
    }

    // The houses available now. An old stage's buildings are swapped for
    // these so it keeps its houses, while the retired roadside props go.
    const houseIds = propStore.ids().filter((id) => {
      const p = propStore.get(id);
      return p && p.kind === 'house';
    });
    const oldHouseMatch = {
      'shop-fruit': 'arcade-fruit-and-veg-shop',
      'house-peach': 'arcade-house-variation-01-peach-gable',
      'video-arcade': 'arcade-video-game-arcade',
      'shop-launderette': 'arcade-launderette',
      'shop-phone': 'arcade-mobile-phone-shop',
      'shop-pawn': 'arcade-pawn-shop'
    };

    const propsList = [];
    for (const item of saved.props) {
      if (!item || typeof item !== 'object') continue;
      let propId =
        typeof item.propId === 'string' ? item.propId.trim().slice(0, 60) : '';
      if (!propId) continue;
      // The street dog was removed and the old built-in props were retired
      // when the high-resolution pictures in houses/ and props/ took over.
      if (propId === 'dog') continue;
      if (OLD_ROADSIDE_PROP_IDS.includes(propId)) continue;
      let swapped = false;
      const oldBuildingIndex = OLD_BUILDING_PROP_IDS.indexOf(propId);
      if (oldBuildingIndex >= 0) {
        if (houseIds.length === 0) continue;
        const matched = oldHouseMatch[propId];
        const direct = matched ? houseIds.find((id) => id.endsWith(matched)) : null;
        propId = direct || houseIds[oldBuildingIndex % houseIds.length];
        swapped = true;
      }
      const rawX = finiteNumber(item.x, NaN);
      const rawY = finiteNumber(item.y, NaN);
      if (!Number.isFinite(rawX) || !Number.isFinite(rawY)) continue;
      let id = typeof item.id === 'string' ? item.id.trim().slice(0, 60) : '';
      if (!id || used.has(id)) id = makeRestoreId('prop', used);
      else used.add(id);
      const solid = Boolean(item.solid);
      const y = solid
        ? Math.max(LANE_MIN_Y + 4, Math.min(LANE_MAX_Y - 4, Math.round(rawY)))
        : Math.max(0, Math.min(LANE_MAX_Y, Math.round(rawY)));
      const prop = propStore.get(propId);
      const minScale = prop && prop.imageBacked ? 0.01 : 0.5;
      const scale = swapped
        ? defaultScaleForProp(propId)
        : Math.max(minScale, Math.min(6, finiteNumber(item.scale, 1)));
      propsList.push({
        id,
        propId,
        x: Math.max(0, Math.min(STAGE_WIDTH, Math.round(rawX))),
        y,
        scale,
        depth: Math.max(-140, Math.min(40, finiteNumber(item.depth, -24))),
        solid,
        breakable: Boolean(item.breakable),
        drop: normalizePropDrop(item.drop),
        health: Math.max(
          BREAKABLE.minHealth,
          Math.min(
            BREAKABLE.maxHealth,
            Math.round(finiteNumber(item.health, BREAKABLE.defaultHealth))
          )
        )
      });
    }

    const waves = [];
    for (const item of saved.waves) {
      if (!item || typeof item !== 'object') continue;
      const rawX = finiteNumber(item.x, NaN);
      if (!Number.isFinite(rawX)) continue;
      let id = typeof item.id === 'string' ? item.id.trim().slice(0, 60) : '';
      if (!id || used.has(id)) id = makeRestoreId('wave', used);
      else used.add(id);
      const chosen = [];
      if (Array.isArray(item.enemies)) {
        for (const raw of item.enemies) {
          if (typeof raw !== 'string') continue;
          const charId = raw.trim().slice(0, 60);
          if (!charId) continue;
          chosen.push(charId);
          if (chosen.length >= MAX_WAVE_COUNT) break;
        }
      }
      waves.push({
        id,
        x: Math.max(40, Math.min(STAGE_WIDTH - 40, Math.round(rawX))),
        y: Math.max(
          LANE_MIN_Y,
          Math.min(LANE_MAX_Y, Math.round(finiteNumber(item.y, GROUND_Y)))
        ),
        count:
          chosen.length > 0
            ? chosen.length
            : Math.max(1, Math.min(MAX_WAVE_COUNT, Math.round(finiteNumber(item.count, 1)))),
        boss: Boolean(item.boss),
        enemies: chosen
      });
    }

    const start = saved.start && typeof saved.start === 'object' ? saved.start : {};
    const pickups = [];
    for (const item of Array.isArray(saved.pickups) ? saved.pickups : []) {
      if (!item || typeof item !== 'object') continue;
      if (item.kind !== undefined && item.kind !== 'chicken') continue;
      const rawX = finiteNumber(item.x, NaN);
      const rawY = finiteNumber(item.y, NaN);
      if (!Number.isFinite(rawX) || !Number.isFinite(rawY)) continue;
      let id = typeof item.id === 'string' ? item.id.trim().slice(0, 60) : '';
      if (!id || used.has(id)) id = makeRestoreId('pickup', used);
      else used.add(id);
      pickups.push({
        id,
        kind: 'chicken',
        x: Math.max(40, Math.min(STAGE_WIDTH - 40, Math.round(rawX))),
        y: Math.max(
          LANE_MIN_Y,
          Math.min(LANE_MAX_Y, Math.round(rawY))
        )
      });
    }
    const nextStage = {
      width: STAGE_WIDTH,
      weather: WEATHER_ORDER.includes(saved.weather) ? saved.weather : 'clear',
      start: {
        x: Math.max(40, Math.min(STAGE_WIDTH - 40, Math.round(finiteNumber(start.x, 220)))),
        y: Math.max(
          LANE_MIN_Y,
          Math.min(LANE_MAX_Y, Math.round(finiteNumber(start.y, GROUND_Y)))
        )
      },
      layers,
      props: propsList,
      waves,
      pickups
    };

    let maxId = 0;
    for (const id of used) {
      const m = /-(\d+)$/.exec(id);
      if (m) maxId = Math.max(maxId, Number(m[1]));
    }
    stage = nextStage;
    idCounter = maxId;
    ready = true;
    return true;
  },

  /// Drop every spawn of a deleted character from the stage's enemy waves,
  /// keeping each wave's count in step with the enemies still picked.
  removeCharacter(id) {
    if (!stage || !Array.isArray(stage.waves)) return;
    for (const wave of stage.waves) {
      if (!wave || !Array.isArray(wave.enemies) || wave.enemies.length === 0) continue;
      const kept = wave.enemies.filter((enemyId) => enemyId !== id);
      if (kept.length === wave.enemies.length) continue;
      wave.enemies = kept;
      wave.count = Math.max(1, kept.length);
    }
  },

  newId(prefix) {
    let id;
    do {
      idCounter += 1;
      id = `${prefix}-${idCounter}`;
    } while (stageHasId(id));
    return id;
  },

  layerDefaults(kind) {
    return { ...(LAYER_DEFS[kind] || LAYER_DEFS.backdrop) };
  }
};
