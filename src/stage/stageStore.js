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
  BREAKABLE
} from '../combat.js';
import { propStore } from '../props/propStore.js';
import { BUILDING_PROP_IDS, ROADSIDE_PROP_IDS } from '../art/propArt.js';
import {
  DEMO_BUILDING_IDS,
  DEMO_ROADSIDE_IDS,
  DEMO_LAYER_KEYS,
  demoArtScale,
  isDemoBuildingProp
} from '../art/demoArt.js';

export const STAGE_EDIT_TOP = -350;
export const STAGE_EDIT_BOTTOM = 240;
export const WEATHER_ORDER = ['clear', 'rain', 'storm', 'snow', 'fog'];

export const LAYER_DEFS = {
  sky: { name: 'SKY', parallax: 0, depth: -100, y: 0, scale: 1 },
  clouds: { name: 'CLOUDS', parallax: 0.12, depth: -95, y: -180, scale: 2 },
  skyline: { name: 'SKYLINE', parallax: 0.25, depth: -90, y: 10, scale: 4 }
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
  const artScale = demoArtScale(propId);
  return artScale > 0 ? artScale : 2;
}

export function defaultDepthForProp(propId) {
  return BUILDING_PROP_IDS.includes(propId) || isDemoBuildingProp(propId) ? -50 : -24;
}

function createDefaultStage() {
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
        image: DEMO_LAYER_KEYS.clouds
      },
      {
        id: 'layer-skyline-1',
        kind: 'skyline',
        parallax: 0.25,
        depth: -90,
        y: 10,
        scale: 4,
        image: DEMO_LAYER_KEYS.skyline
      },
      {
        id: 'layer-windmill-1',
        kind: 'skyline',
        parallax: 0.25,
        depth: -88,
        y: 10,
        scale: 4,
        image: DEMO_LAYER_KEYS.windmill
      }
    ],
    props: [],
    waves: []
  };

  let buildingIds = DEMO_BUILDING_IDS.filter((id) => propStore.get(id));
  if (buildingIds.length === 0) {
    buildingIds = BUILDING_PROP_IDS.filter((id) => propStore.get(id));
  }
  let cursor = -44;
  let i = 0;
  while (buildingIds.length > 0 && cursor < STAGE_WIDTH + 80) {
    const prop = propStore.get(buildingIds[i % buildingIds.length]);
    const scale = defaultScaleForProp(prop.id);
    const w = prop.width * scale;
    stage.props.push({
      id: `prop-b-${i + 1}`,
      propId: prop.id,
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

  let roadsideIds = DEMO_ROADSIDE_IDS.filter((id) => propStore.get(id));
  if (roadsideIds.length === 0) {
    roadsideIds = ROADSIDE_PROP_IDS.filter((id) => propStore.get(id));
  }
  if (roadsideIds.length > 0) {
    let rx = 96;
    let n = 0;
    while (rx < STAGE_WIDTH - 40) {
      const prop = propStore.get(roadsideIds[n % roadsideIds.length]);
      if (prop) {
        stage.props.push({
          id: `prop-r-${n + 1}`,
          propId: prop.id,
          x: Math.round(rx),
          y: 22,
          scale: defaultScaleForProp(prop.id),
          depth: -24,
          solid: false,
          breakable: false,
          health: BREAKABLE.defaultHealth
        });
      }
      n++;
      rx += 150 + (n % 3) * 28;
    }
  }

  if (propStore.get('dog')) {
    const dogScale = defaultScaleForProp('dog');
    for (const [idx, x] of [[1, 360], [2, 4380]]) {
      stage.props.push({
        id: `prop-d-${idx}`,
        propId: 'dog',
        x,
        y: 24,
        scale: dogScale,
        depth: -23,
        solid: false,
        breakable: false,
        health: BREAKABLE.defaultHealth
      });
    }
  }

  const addSolid = (propId, x, y) => {
    if (!propStore.get(propId)) return;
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
  const buildingIds = BUILDING_PROP_IDS.filter((id) => propStore.get(id));
  let cursor = -44;
  let i = 0;
  while (buildingIds.length > 0 && cursor < STAGE_WIDTH + 80) {
    const prop = propStore.get(buildingIds[i % buildingIds.length]);
    const w = prop.width * 2;
    stage.props.push({
      id: `prop-b-${i + 1}`,
      propId: prop.id,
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
  const roadsideIds = ROADSIDE_PROP_IDS.filter((id) => propStore.get(id));
  if (roadsideIds.length > 0) {
    let rx = 96;
    let n = 0;
    while (rx < STAGE_WIDTH - 40) {
      const prop = propStore.get(roadsideIds[n % roadsideIds.length]);
      if (prop) {
        const isCar = prop.id === 'parked-car';
        stage.props.push({
          id: `prop-r-${n + 1}`,
          propId: prop.id,
          x: Math.round(rx),
          y: isCar ? 62 : 22,
          scale: 2,
          depth: isCar ? -22 : -24,
          solid: false,
          breakable: false,
          health: BREAKABLE.defaultHealth
        });
      }
      n++;
      rx += 150 + (n % 3) * 28;
    }
  }
  const addSolid = (propId, x, y) => {
    if (!propStore.get(propId)) return;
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

/// True when a saved stage is still the untouched original default street,
/// so loading an older project can swap it for the built-in demo artwork.
export function isLegacyDemoStage(saved) {
  if (!saved || typeof saved !== 'object') return false;
  const expected = buildLegacyDefaultStage();
  const layerKey = (list) =>
    (list || [])
      .map((l) => [l.id, l.kind, l.parallax, l.depth, l.y, l.scale, l.image || null].join(':'))
      .join('|');
  const propKey = (list) =>
    (list || [])
      .map((p) =>
        [p.id, p.propId, p.x, p.y, p.scale, p.depth, !!p.solid, !!p.breakable, p.health].join(':')
      )
      .join('|');
  const waveKey = (list) =>
    (list || [])
      .map((w) =>
        [w.id, w.x, w.y, w.count, !!w.boss, Array.isArray(w.enemies) ? w.enemies.join(',') : ''].join(':')
      )
      .join('|');
  const startKey = (s) => (s && s.start ? `${s.start.x}:${s.start.y}` : '');
  return (
    saved.weather === expected.weather &&
    startKey(saved) === startKey(expected) &&
    layerKey(saved.layers) === layerKey(expected.layers) &&
    propKey(saved.props) === propKey(expected.props) &&
    waveKey(saved.waves) === waveKey(expected.waves)
  );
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
      if (!LAYER_DEFS[item.kind]) continue;
      const def = LAYER_DEFS[item.kind];
      let id = typeof item.id === 'string' ? item.id.trim().slice(0, 60) : '';
      if (!id || used.has(id)) id = makeRestoreId('layer', used);
      else used.add(id);
      layers.push({
        id,
        kind: item.kind,
        parallax: Math.max(0, Math.min(1.5, finiteNumber(item.parallax, def.parallax))),
        depth: Math.max(-160, Math.min(-35, finiteNumber(item.depth, def.depth))),
        y: Math.max(-600, Math.min(400, finiteNumber(item.y, def.y))),
        scale: Math.max(0.25, Math.min(8, finiteNumber(item.scale, def.scale))),
        image:
          typeof item.image === 'string' &&
          (item.image.startsWith('data:image/') || item.image.startsWith('builtin:')) &&
          item.image.length <= 1500000
            ? item.image
            : null
      });
    }

    const propsList = [];
    for (const item of saved.props) {
      if (!item || typeof item !== 'object') continue;
      const propId =
        typeof item.propId === 'string' ? item.propId.trim().slice(0, 60) : '';
      if (!propId) continue;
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
      propsList.push({
        id,
        propId,
        x: Math.max(0, Math.min(STAGE_WIDTH, Math.round(rawX))),
        y,
        scale: Math.max(0.5, Math.min(6, finiteNumber(item.scale, 1))),
        depth: Math.max(-140, Math.min(40, finiteNumber(item.depth, -24))),
        solid,
        breakable: Boolean(item.breakable),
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
      waves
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

  newId(prefix) {
    let id;
    do {
      idCounter += 1;
      id = `${prefix}-${idCounter}`;
    } while (stageHasId(id));
    return id;
  },

  layerDefaults(kind) {
    return { ...(LAYER_DEFS[kind] || LAYER_DEFS.skyline) };
  }
};
