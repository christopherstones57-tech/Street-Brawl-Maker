// Stage data shared by the stage builder and the brawl. A stage owns its
// background layers (each with its own parallax speed and depth), the props
// placed along the street, solid versions of those props, enemy wave markers
// and the player start point. Changes stay in this store for the session, like
// the character and prop stores.

import {
  STAGE_WIDTH,
  GROUND_Y,
  LANE_MIN_Y,
  LANE_MAX_Y
} from '../combat.js';
import { propStore } from '../props/propStore.js';
import { BUILDING_PROP_IDS, ROADSIDE_PROP_IDS } from '../art/propArt.js';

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
  return 2;
}

export function defaultDepthForProp(propId) {
  return BUILDING_PROP_IDS.includes(propId) ? -50 : -24;
}

function createDefaultStage() {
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
      solid: false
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
          solid: false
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
      solid: true
    });
  };
  addSolid('trash-can', 840, 98);
  addSolid('parked-car', 1560, 176);
  addSolid('trash-can', 2280, 174);

  const waveX = [400, 900, 1420, 1940, 2460];
  for (let k = 0; k < waveX.length; k++) {
    stage.waves.push({
      id: `wave-${k + 1}`,
      x: waveX[k],
      y: GROUND_Y,
      count: 1
    });
  }
  return stage;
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
