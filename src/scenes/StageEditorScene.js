// Stage builder: places props, solid obstacles, background layers (with
// per-layer parallax speeds and depth sorting), enemy wave markers and the
// player start along the scrolling street, and switches the stage weather
// (clear, rain, storm, snow, fog). The preview is drawn on a canvas so it
// matches the game rendering; PLAYTEST launches the brawl with the stage.

import {
  STAGE_WIDTH,
  GROUND_Y,
  LANE_MIN_Y,
  LANE_MAX_Y,
  MAX_WAVE_COUNT,
  MAX_WAVE_BOSSES,
  BREAKABLE,
  PROP_DROPS,
  PICKUP_KINDS,
  normalizePropDrop,
  normalizePickupKind
} from '../combat.js';
import { buildBuiltinProps } from '../props/imageProps.js';
import { ensureCharacterStore } from '../art/characterArt.js';
import { characterStore } from '../characters/characterStore.js';
import { enemyProfile } from '../characters/roster.js';
import { propStore } from '../props/propStore.js';
import { renderPropCanvas } from '../props/propRenderer.js';
import {
  stageStore,
  STAGE_EDIT_TOP,
  STAGE_EDIT_BOTTOM,
  LAYER_DEFS,
  laneDepth,
  obstacleFootprint,
  defaultScaleForProp,
  defaultDepthForProp
} from '../stage/stageStore.js';
import { WEATHER_ORDER, weatherDef, drawWeather } from '../stage/weatherFx.js';
import { layerFrameCanvas, isAnimatedLayerImage, importLayerImageFile } from '../stage/layerImages.js';
import { buildPropData } from '../props/imageImport.js';
import { saveProject, serializeProject } from '../project/projectStore.js';
import { playSfx } from '../audio/sfx.js';
import { haptic } from '../haptics.js';
import { isDesktopApp, invokeDesktop } from '../desktop/desktop.js';

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

const COL = {
  bg: 0x0b111d,
  panel: 0x131b2b,
  panel2: 0x1a2438,
  canvasBg: 0x0c1320,
  border: 0x2a3650,
  borderLight: 0x3b4a68,
  gold: 0xf2c14e,
  btn: 0x142033,
  btnActive: 0x263654,
  green: 0x14532d,
  greenStroke: 0x86efac,
  orange: 0xfb923c,
  red: 0xb91c1c
};

const TABS = [
  { id: 'props', label: 'PROPS' },
  { id: 'layers', label: 'LAYERS' },
  { id: 'events', label: 'EVENTS' },
  { id: 'weather', label: 'WEATHER' }
];

function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v));
}

function mod(v, m) {
  return ((v % m) + m) % m;
}

function shortName(name, max = 11) {
  const limit = Math.max(4, max);
  return name.length > limit ? `${name.slice(0, limit - 1)}.` : name;
}

function waveEnemyList(wave) {
  return wave && Array.isArray(wave.enemies) ? wave.enemies : [];
}

function waveBossCount(wave) {
  return waveEnemyList(wave).filter((id) => enemyProfile(id).boss).length;
}

function waveSummary(wave) {
  const list = waveEnemyList(wave);
  if (list.length === 0) {
    return `RANDOM x${wave.count}${wave.boss ? ' + BOSS' : ''}`;
  }
  return `${list.length} ENEMIES${waveBossCount(wave) > 0 ? ' + BOSS' : ''}`;
}

export class StageEditorScene extends Phaser.Scene {
  constructor() {
    super('StageEditor');
  }

  init() {
    ensureCharacterStore();
    if (!propStore.ready) propStore.init(buildBuiltinProps());
    if (!stageStore.ready) stageStore.init();
    if (this.tab === undefined) this.tab = 'props';
    if (this.tool === undefined) this.tool = 'move';
    if (this.wavePicker === undefined) this.wavePicker = false;
    if (this.pickupTool === undefined) this.pickupTool = 'chicken';
    if (this.pickerPage === undefined) this.pickerPage = 0;
    if (this.selectedPropId === undefined) {
      const ids = propStore.ids();
      this.selectedPropId = ids[0] || null;
    }
    if (this.libraryPage === undefined) this.libraryPage = 0;
    if (this.layerPage === undefined) this.layerPage = 0;
    if (this.wavePage === undefined) this.wavePage = 0;
    if (this.selection === undefined) this.selection = null;
    if (this.selectedLayerId === undefined) {
      const layers = stageStore.stage.layers;
      this.selectedLayerId = layers[0] ? layers[0].id : null;
    }
    if (this.panX === undefined) this.panX = 0;
  }

  create() {
    this.leaving = false;
    this.registry.set('waveTest', null);
    this.destroyed = false;
    this.root = null;
    this.exportModal = null;
    this.exportOpen = false;
    this.exportBusy = false;
    this.exportName = this.exportName || 'My Street Brawl';
    this.exportProgress = 0;
    this.exportStatus = '';
    this.exportError = '';
    this.exportInput = null;
    this.panelContent = null;
    this.viewCanvas = null;
    this.overviewCanvas = null;
    this.uiTextures = [];
    this.panelTextures = [];
    this.propCache = new Map();
    this.propPreviewCache = new Map();
    this.drag = null;
    this.overviewDrag = null;
    this.hoverWorld = null;
    this.undoStack = [];
    this.uiUndoBtn = null;
    this.viewDirty = true;
    this.lastDraw = -999;
    this.propsPageSize = 8;
    this.layerPageSize = 4;
    this.wavePageSize = 4;

    this.layerCanvases = {
      street: this.getTextureCanvas('street-strip')
    };

    this.cameras.main.setBackgroundColor(COL.bg);
    this.cameras.resize(this.scale.width, this.scale.height);

    this.input.on('pointerdown', this.onScenePointerDown, this);
    this.input.on('pointermove', this.onScenePointerMove, this);
    this.input.on('pointerup', this.onScenePointerUp, this);
    this.input.on('pointerupoutside', this.onScenePointerUp, this);
    this.input.keyboard.on('keydown-ESC', this.onEscape, this);
    this.input.keyboard.addCapture([27]);
    this.scale.on('resize', this.onResize, this);
    this.events.once('shutdown', this.cleanup, this);

    this.buildUI();
  }

  cleanup() {
    this.destroyed = true;
    this.closeExportInput();
    if (this.importInput && this.importInput.parentNode) {
      this.importInput.parentNode.removeChild(this.importInput);
    }
    this.importInput = null;
    this.exportOpen = false;
    this.exportBusy = false;
    this.input.off('pointerdown', this.onScenePointerDown, this);
    this.input.off('pointermove', this.onScenePointerMove, this);
    this.input.off('pointerup', this.onScenePointerUp, this);
    this.input.off('pointerupoutside', this.onScenePointerUp, this);
    this.input.keyboard.off('keydown-ESC', this.onEscape, this);
    this.scale.off('resize', this.onResize, this);
    this.destroyUI();
  }

  onResize() {
    if (this.leaving) return;
    this.cameras.resize(this.scale.width, this.scale.height);
    this.stopInteraction();
    this.buildUI();
  }

  onEscape() {
    if (this.exportOpen) {
      if (!this.exportBusy) this.closeExportDialog();
      return;
    }
    if (this.tool !== 'move') {
      this.tool = 'move';
      this.rebuildPanel();
      return;
    }
    this.finishEditor(false);
  }

  finishEditor(playtest) {
    if (this.leaving) return;
    this.leaving = true;
    this.stopInteraction();
    haptic('tick');
    saveProject();
    this.registry.set('waveTest', null);
    this.registry.set('stagePlaytest', playtest === true);
    this.scene.start('Brawl');
  }

  /// Playtest only the selected wave: the brawl starts beside the wave's
  /// trigger with the player at full health and only that wave's lineup and
  /// boss rules, leaving the stage start and high score untouched.
  testWave(wave) {
    if (!wave || this.leaving) return;
    this.leaving = true;
    this.stopInteraction();
    haptic('tick');
    saveProject();
    this.registry.set('waveTest', { waveId: wave.id });
    this.registry.set('stagePlaytest', true);
    this.scene.start('Brawl');
  }

  // --------------------------------------------------- Windows EXE export

  /// Open the EXPORT WINDOWS EXE dialog: name the game and pack this project
  /// into a standalone Windows executable (built by the desktop app itself).
  openExportDialog() {
    if (!isDesktopApp() || this.exportBusy) return;
    haptic('tick');
    this.exportOpen = true;
    this.exportProgress = 0;
    this.exportStatus = '';
    this.exportError = '';
    this.buildExportDialog();
  }

  closeExportDialog() {
    if (this.exportBusy || !this.exportOpen) return;
    haptic('tick');
    this.exportOpen = false;
    this.closeExportInput();
    if (this.exportModal) {
      this.exportModal.removeAll(true);
      this.exportModal.destroy();
      this.exportModal = null;
    }
  }

  closeExportInput() {
    if (this.exportInput && this.exportInput.parentNode) {
      this.exportInput.parentNode.removeChild(this.exportInput);
    }
    this.exportInput = null;
  }

  /// A native text field laid over the canvas for the exported game's name.
  openExportInput(x, y, w, h, value) {
    this.closeExportInput();
    const canvas = this.game.canvas;
    const rect = canvas.getBoundingClientRect();
    const sx = rect.width / Math.max(1, this.scale.width);
    const sy = rect.height / Math.max(1, this.scale.height);
    const input = document.createElement('input');
    input.type = 'text';
    input.maxLength = 48;
    input.value = value || '';
    input.placeholder = 'My Street Brawl';
    input.style.position = 'fixed';
    input.style.left = `${Math.round(rect.left + x * sx)}px`;
    input.style.top = `${Math.round(rect.top + y * sy)}px`;
    input.style.width = `${Math.round(w * sx)}px`;
    input.style.height = `${Math.round(h * sy)}px`;
    input.style.zIndex = '9999';
    input.style.background = '#0b1320';
    input.style.color = '#fde68a';
    input.style.border = '2px solid #f2c14e';
    input.style.borderRadius = '6px';
    input.style.textAlign = 'center';
    input.style.fontWeight = 'bold';
    input.style.fontSize = `${Math.round(13 * sy)}px`;
    input.style.outline = 'none';
    input.style.boxSizing = 'border-box';
    document.body.appendChild(input);
    this.exportInput = input;
    input.addEventListener('input', () => {
      this.exportName = input.value;
    });
    input.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' && !this.exportBusy) {
        ev.preventDefault();
        this.runExport();
      }
    });
  }

  buildExportDialog() {
    this.closeExportInput();
    if (this.exportModal) {
      this.exportModal.removeAll(true);
      this.exportModal.destroy();
      this.exportModal = null;
    }
    if (!this.exportOpen) return;
    const w = this.scale.width;
    const h = this.scale.height;
    const modal = this.add.container(0, 0).setDepth(50);
    this.exportModal = modal;

    const dim = this.add.rectangle(w / 2, h / 2, w, h, 0x050912, 0.84);
    dim.setInteractive(
      new Phaser.Geom.Rectangle(0, 0, w, h),
      Phaser.Geom.Rectangle.Contains
    );
    dim.on('pointerdown', () => {});
    modal.add(dim);

    const panelW = Math.min(w - 30, 440);
    const panelH = Math.min(h - 30, 286);
    const px = Math.round((w - panelW) / 2);
    const py = Math.round((h - panelH) / 2);
    modal.add(
      this.add
        .rectangle(px + panelW / 2, py + panelH / 2, panelW, panelH, COL.panel, 1)
        .setStrokeStyle(2, COL.gold, 1)
    );
    modal.add(
      this.makeText(w / 2, py + 24, 'EXPORT WINDOWS EXE', {
        fontStyle: 'bold',
        fontSize: '15px',
        color: '#fde68a'
      }).setOrigin(0.5)
    );
    modal.add(
      this.makeText(
        w / 2,
        py + 48,
        'Packs this project into a standalone Windows game that starts\nstraight in the brawl and runs completely offline.',
        {
          fontSize: '10px',
          color: '#94a3b8',
          align: 'center',
          lineSpacing: 3
        }
      ).setOrigin(0.5)
    );

    modal.add(
      this.makeText(px + 18, py + 82, 'GAME NAME', {
        fontStyle: 'bold',
        fontSize: '9px',
        color: '#fde68a'
      }).setOrigin(0, 0.5)
    );
    const fieldX = px + 18;
    const fieldY = py + 92;
    const fieldW = panelW - 36;
    const fieldH = 34;
    modal.add(
      this.add
        .rectangle(fieldX + fieldW / 2, fieldY + fieldH / 2, fieldW, fieldH, 0x0b1320, 1)
        .setStrokeStyle(1, this.exportBusy ? COL.border : COL.gold, 1)
    );

    // Progress bar and status line.
    const barX = px + 18;
    const barY = py + 146;
    const barW = panelW - 36;
    const showBar = this.exportBusy || this.exportProgress > 0;
    if (showBar) {
      modal.add(
        this.add
          .rectangle(barX + barW / 2, barY + 5, barW, 12, 0x1f2937, 1)
          .setStrokeStyle(1, COL.border, 1)
      );
      const fillW = Math.max(0, Math.min(1, this.exportProgress)) * (barW - 2);
      if (fillW > 0.5) {
        const fill = this.add
          .rectangle(barX + 1, barY + 5, fillW, 8, COL.greenStroke, 1)
          .setOrigin(0, 0.5);
        modal.add(fill);
      }
    }
    if (this.exportStatus) {
      modal.add(
        this.makeText(w / 2, barY + 26, this.exportStatus, {
          fontStyle: 'bold',
          fontSize: '9px',
          color: '#cbd5e1',
          align: 'center',
          wordWrap: { width: panelW - 30 }
        }).setOrigin(0.5)
      );
    }
    if (this.exportError) {
      modal.add(
        this.makeText(w / 2, barY + 26, this.exportError, {
          fontStyle: 'bold',
          fontSize: '10px',
          color: '#fecdd3',
          align: 'center',
          wordWrap: { width: panelW - 30 }
        }).setOrigin(0.5)
      );
    }

    const btnW = Math.floor((panelW - 36 - 10) / 2);
    const btnY = py + panelH - 48;
    this.addButton(
      px + 18,
      btnY,
      btnW,
      36,
      this.exportBusy ? 'EXPORTING...' : 'EXPORT GAME',
      () => this.runExport(),
      10,
      modal,
      { fill: COL.green, stroke: COL.greenStroke, text: '#dcfce7' }
    );
    this.addButton(
      px + 18 + btnW + 10,
      btnY,
      btnW,
      36,
      'CLOSE',
      () => this.closeExportDialog(),
      10,
      modal,
      { stroke: COL.borderLight, text: '#cbd5e1' }
    );

    if (!this.exportBusy) {
      this.openExportInput(fieldX + 6, fieldY + 4, fieldW - 12, fieldH - 8, this.exportName);
    }
  }

  /// Run the export: pack the live project, write it, and copy the desktop
  /// executable beside it so the exported game runs offline on its own.
  async runExport() {
    if (this.exportBusy) return;
    const name = String(this.exportName || '').trim();
    if (!name) {
      this.exportError = 'Type a name for the exported game.';
      this.exportStatus = '';
      this.buildExportDialog();
      return;
    }
    if (!isDesktopApp()) {
      this.exportError = 'Exporting works only in the Windows desktop app.';
      this.exportStatus = '';
      this.buildExportDialog();
      return;
    }
    this.exportBusy = true;
    this.exportError = '';
    this.exportStatus = 'Packing the project...';
    this.exportProgress = 0.1;
    haptic('tick');
    this.buildExportDialog();
    try {
      saveProject();
      const project = serializeProject();
      const doc = JSON.stringify({
        format: 'street-brawl-maker-export',
        version: 1,
        name,
        project
      });
      const dir = await invokeDesktop('export_game_prepare', { name });
      if (this.destroyed) return;
      this.exportProgress = 0.4;
      this.exportStatus = 'Writing the game data...';
      this.buildExportDialog();
      await invokeDesktop('export_game_write_data', { dir, data: doc });
      if (this.destroyed) return;
      this.exportProgress = 0.7;
      this.exportStatus = 'Copying the game executable...';
      this.buildExportDialog();
      const exePath = await invokeDesktop('export_game_finish', { dir, name });
      if (this.destroyed) return;
      this.exportBusy = false;
      this.exportProgress = 1;
      this.exportStatus = `Exported to ${exePath}`;
      playSfx('special');
      haptic('impact');
      this.buildExportDialog();
    } catch (err) {
      if (this.destroyed) return;
      this.exportBusy = false;
      this.exportProgress = 0;
      this.exportStatus = '';
      this.exportError = String(
        err && err.message ? err.message : err || 'The export failed.'
      );
      haptic('tick');
      this.buildExportDialog();
    }
  }

  // ---------------------------------------------------------------- helpers

  getTextureCanvas(key) {
    const tex = this.textures.get(key);
    if (!tex) return null;
    const src = tex.getSourceImage();
    return src && src.getContext ? src : null;
  }

  getPropCanvas(propId) {
    if (this.propCache.has(propId)) return this.propCache.get(propId);
    const prop = propStore.get(propId);
    if (!prop) return null;
    const canvas = renderPropCanvas(prop);
    this.propCache.set(propId, canvas);
    return canvas;
  }

  /// A screen-sized copy of a full-resolution picture prop for the live
  /// editor viewport, so redrawing the preview never rescales the huge source
  /// picture every frame. The game itself still draws the original canvas.
  getPropPreviewCanvas(propId) {
    const prop = propStore.get(propId);
    if (!prop) return null;
    if (!prop.imageBacked) return this.getPropCanvas(propId);
    if (this.propPreviewCache.has(propId)) return this.propPreviewCache.get(propId);
    const src = this.getPropCanvas(propId);
    if (!src) return null;
    const maxDim = 1024;
    const scale = Math.min(1, maxDim / Math.max(prop.width, prop.height));
    let canvas = src;
    if (scale < 1) {
      canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(prop.width * scale));
      canvas.height = Math.max(1, Math.round(prop.height * scale));
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(src, 0, 0, prop.width, prop.height, 0, 0, canvas.width, canvas.height);
    }
    this.propPreviewCache.set(propId, canvas);
    return canvas;
  }

  stopInteraction() {
    this.drag = null;
    this.overviewDrag = null;
    this.hoverWorld = null;
  }

  destroyUI() {
    if (this.exportModal) {
      this.exportModal.removeAll(true);
      this.exportModal.destroy();
      this.exportModal = null;
    }
    if (this.panelContent) {
      this.panelContent.removeAll(true);
      this.panelContent.destroy();
      this.panelContent = null;
    }
    if (this.root) {
      this.root.removeAll(true);
      this.root.destroy();
      this.root = null;
    }
    this.removeTextures(this.panelTextures);
    this.panelTextures = [];
    this.removeTextures(this.uiTextures);
    this.uiTextures = [];
  }

  removeTextures(list) {
    for (const key of list) {
      if (this.textures.exists(key)) this.textures.remove(key);
    }
  }

  createCanvasTexture(key, width, height, list) {
    if (this.textures.exists(key)) this.textures.remove(key);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width));
    canvas.height = Math.max(1, Math.round(height));
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    const texture = this.textures.addCanvas(key, canvas);
    if (list && !list.includes(key)) list.push(key);
    return { key, canvas, ctx, texture, width: canvas.width, height: canvas.height };
  }

  makeText(x, y, value, style, container = this.root) {
    const t = this.add
      .text(x, y, value, { fontFamily: FONT, ...style })
      .setResolution(2);
    if (container) container.add(t);
    return t;
  }

  addPanel(x, y, w, h, fill = COL.panel, stroke = COL.border, container = this.root) {
    const rect = this.add
      .rectangle(x + w / 2, y + h / 2, w, h, fill, 1)
      .setStrokeStyle(1, stroke, 1);
    if (container) container.add(rect);
    return rect;
  }

  addButton(x, y, w, h, label, onClick, fontSize = 10, container = this.root, opts = null) {
    const active = Boolean(opts && opts.active);
    const fill = opts && opts.fill !== undefined ? opts.fill : COL.btn;
    const stroke = opts && opts.stroke !== undefined ? opts.stroke : COL.border;
    const textColor = opts && opts.text !== undefined ? opts.text : '#cbd5e1';
    const rect = this.add
      .rectangle(x + w / 2, y + h / 2, w, h, fill, 1)
      .setStrokeStyle(active ? 2 : 1, active ? stroke : COL.border, 1);
    rect.setInteractive(
      new Phaser.Geom.Rectangle(0, 0, w, h),
      Phaser.Geom.Rectangle.Contains
    );
    rect.on('pointerdown', (pointer, lx, ly, event) => {
      if (event && event.stopPropagation) event.stopPropagation();
      playSfx('click');
      onClick();
    });
    const text = this.makeText(
      x + w / 2,
      y + h / 2,
      label,
      {
        fontStyle: 'bold',
        fontSize: `${fontSize}px`,
        color: active && opts && opts.activeText ? opts.activeText : textColor
      },
      null
    ).setOrigin(0.5);
    if (container) container.add([rect, text]);
    return { rect, text, x, y, w, h };
  }

  stylePanelButton(btn, active, stroke = COL.gold, activeText = '#fde68a') {
    if (!btn) return;
    btn.rect.setFillStyle(active ? COL.btnActive : COL.btn, 1);
    btn.rect.setStrokeStyle(active ? 2 : 1, active ? stroke : COL.border, 1);
    btn.text.setColor(active ? activeText : '#cbd5e1');
  }

  pointInRect(px, py, r) {
    return px >= r.x && py >= r.y && px <= r.x + r.w && py <= r.y + r.h;
  }

  // --------------------------------------------------------------- layout

  computeRegions(w, h) {
    const topH = 44;
    const margin = 6;
    const gap = 6;
    const overviewH = 22;
    this.regions = { top: { x: 0, y: 0, w, h: topH } };
    const wide = w >= 640 && w > h * 1.1;
    this.regions.wide = wide;
    if (wide) {
      const panelW = Phaser.Math.Clamp(Math.floor(w * 0.3), 220, 320);
      const bodyY = topH + gap;
      const bodyH = h - bodyY - margin;
      this.regions.panel = { x: margin, y: bodyY, w: panelW, h: bodyH };
      const vx = margin + panelW + gap;
      const vw = w - vx - margin;
      const viewH = bodyH - overviewH - 4;
      this.regions.view = { x: vx, y: bodyY, w: vw, h: viewH };
      this.regions.overview = { x: vx, y: bodyY + viewH + 4, w: vw, h: overviewH };
    } else {
      const bodyY = topH + gap;
      const available = h - bodyY - margin;
      const viewportH = Phaser.Math.Clamp(Math.round(available * 0.45), 170, 360);
      const viewH = viewportH - overviewH - 4;
      const vx = margin;
      const vw = w - margin * 2;
      this.regions.view = { x: vx, y: bodyY, w: vw, h: viewH };
      this.regions.overview = { x: vx, y: bodyY + viewH + 4, w: vw, h: overviewH };
      const panelY = bodyY + viewportH + gap;
      this.regions.panel = {
        x: margin,
        y: panelY,
        w: w - margin * 2,
        h: Math.max(140, h - panelY - margin)
      };
    }
  }

  buildUI() {
    this.destroyUI();
    const w = this.scale.width;
    const h = this.scale.height;
    this.computeRegions(w, h);
    this.root = this.add.container(0, 0).setDepth(10);

    const stage = stageStore.stage;
    const view = this.regions.view;
    this.zoom = view.h / (STAGE_EDIT_BOTTOM - STAGE_EDIT_TOP);
    this.zoom = clamp(this.zoom, 0.15, 1.6);
    this.viewWorldW = view.w / this.zoom;
    this.maxPan = Math.max(0, stage.width - this.viewWorldW);
    this.panX = clamp(this.panX, 0, this.maxPan);
    this.viewBox = { x: view.x, y: view.y, w: view.w, h: view.h };

    this.root.add(
      this.add.rectangle(0, 0, w, h, COL.bg, 1).setOrigin(0, 0)
    );

    this.viewCanvas = this.createCanvasTexture(
      'stageui-view',
      view.w,
      view.h,
      this.uiTextures
    );
    const viewImg = this.add
      .image(view.x, view.y, 'stageui-view')
      .setOrigin(0, 0);
    this.root.add(viewImg);
    const viewBorder = this.add
      .rectangle(view.x - 2, view.y - 2, view.w + 4, view.h + 4, 0x000000, 0)
      .setOrigin(0, 0)
      .setStrokeStyle(2, COL.borderLight, 1);
    this.root.add(viewBorder);

    const ov = this.regions.overview;
    this.overviewCanvas = this.createCanvasTexture(
      'stageui-overview',
      ov.w,
      ov.h,
      this.uiTextures
    );
    const ovImg = this.add.image(ov.x, ov.y, 'stageui-overview').setOrigin(0, 0);
    this.root.add(ovImg);
    const ovBorder = this.add
      .rectangle(ov.x - 1, ov.y - 1, ov.w + 2, ov.h + 2, 0x000000, 0)
      .setOrigin(0, 0)
      .setStrokeStyle(1, COL.border, 1);
    this.root.add(ovBorder);

    const p = this.regions.panel;
    this.addPanel(p.x, p.y, p.w, p.h, COL.panel, COL.border);

    this.buildTopBar();
    this.rebuildPanel();
    this.redrawView(this.time.now);
  }

  buildTopBar() {
    const w = this.scale.width;
    const topH = this.regions.top.h;
    this.root.add(this.add.rectangle(0, 0, w, topH, 0x101827, 1).setOrigin(0, 0));
    this.root.add(
      this.add.rectangle(0, topH - 2, w, 2, COL.gold, 0.9).setOrigin(0, 0)
    );

    const back = this.addButton(6, 6, 54, 32, 'BACK', () => this.finishEditor(false), 11);
    back.rect.setStrokeStyle(2, COL.gold, 0.9);
    back.text.setColor('#fde68a');

    if (w >= 360 && (!isDesktopApp() || w >= 560)) {
      this.makeText(66, topH / 2, w >= 480 ? 'STAGE EDITOR' : 'STAGE', {
        fontStyle: 'bold',
        fontSize: '12px',
        color: '#fde68a'
      }).setOrigin(0, 0.5);
    }

    const playW = 88;
    const playX = w - 6 - playW;
    const play = this.addButton(
      playX,
      6,
      playW,
      32,
      'PLAYTEST',
      () => this.finishEditor(true),
      10
    );
    play.rect.setFillStyle(COL.green, 1);
    play.rect.setStrokeStyle(2, COL.greenStroke, 1);
    play.text.setColor('#dcfce7');

    // Clear the whole level (everything but the road) and undo the last edit.
    const clearW = 78;
    const undoW = 52;
    const exportW = isDesktopApp() ? 84 : 0;
    const clearX = playX - 6 - clearW;
    const undoX = clearX - 4 - undoW;
    const exportX = undoX - 4 - exportW;
    if (exportW > 0) {
      const exportBtn = this.addButton(
        exportX,
        6,
        exportW,
        32,
        'EXPORT EXE',
        () => this.openExportDialog(),
        8
      );
      exportBtn.rect.setFillStyle(COL.orange, 0.55);
      exportBtn.rect.setStrokeStyle(2, COL.orange, 1);
      exportBtn.text.setColor('#ffedd5');
    }
    const clearBtn = this.addButton(
      clearX,
      6,
      clearW,
      32,
      'CLEAR LEVEL',
      () => this.clearLevel(),
      8
    );
    clearBtn.rect.setFillStyle(0x2b1418, 1);
    clearBtn.rect.setStrokeStyle(1, 0xfb7185, 0.9);
    clearBtn.text.setColor('#fecdd3');
    this.uiUndoBtn = this.addButton(undoX, 6, undoW, 32, 'UNDO', () => this.undoLastEdit(), 9);
    this.refreshUndoButton();

    if (w >= 720) {
      const stage = stageStore.stage;
      const info = this.makeText(
        exportW > 0 ? exportX - 8 : undoX - 10,
        topH / 2,
        `${stage.weather.toUpperCase()} | ${stage.layers.length} LAYERS | ${stage.props.length} PROPS | ${stage.waves.length} WAVES`,
        { fontStyle: 'bold', fontSize: '10px', color: '#94a3b8' }
      ).setOrigin(1, 0.5);
      this.root.add(info);
    }
  }

  // ------------------------------------------------------------ undo + clear

  /// Remember the stage as it is now so UNDO can come back to it.
  pushUndo() {
    if (!this.undoStack) this.undoStack = [];
    this.undoStack.push(JSON.parse(JSON.stringify(stageStore.stage)));
    if (this.undoStack.length > 25) this.undoStack.shift();
    this.refreshUndoButton();
  }

  refreshUndoButton() {
    const btn = this.uiUndoBtn;
    if (!btn) return;
    const can = this.undoStack && this.undoStack.length > 0;
    btn.rect.setFillStyle(can ? COL.btnActive : COL.btn, 1);
    btn.rect.setStrokeStyle(can ? 2 : 1, can ? COL.gold : COL.border, 1);
    btn.text.setColor(can ? '#fde68a' : '#64748b');
  }

  /// Put the stage back the way it was before the last edit.
  undoLastEdit() {
    if (!this.undoStack || this.undoStack.length === 0) return;
    const snapshot = this.undoStack.pop();
    if (!stageStore.restore(snapshot)) return;
    const stage = stageStore.stage;
    if (this.selection && this.selection.type === 'prop' && !this.selectedProp()) {
      this.selection = null;
    }
    if (this.selection && this.selection.type === 'wave' && !this.selectedWave()) {
      this.selection = null;
    }
    if (this.selection && this.selection.type === 'pickup' && !this.selectedPickup()) {
      this.selection = null;
    }
    if (!stage.layers.some((l) => l.id === this.selectedLayerId)) {
      this.selectedLayerId = stage.layers[0] ? stage.layers[0].id : null;
    }
    this.stopInteraction();
    haptic('tick');
    playSfx('click');
    this.rebuildPanel();
    this.refreshUndoButton();
    this.viewDirty = true;
    this.markDirty();
  }

  /// Clear the whole level apart from the road: no placed props, waves or
  /// background layers, the start back at its default spot and clear weather.
  clearLevel() {
    this.pushUndo();
    const stage = stageStore.stage;
    stage.props = [];
    stage.waves = [];
    stage.pickups = [];
    stage.layers = [];
    stage.weather = 'clear';
    stage.start = { x: 220, y: GROUND_Y };
    this.selection = null;
    this.selectedLayerId = null;
    this.tool = 'move';
    this.panX = 0;
    this.stopInteraction();
    haptic('impact');
    playSfx('click');
    this.rebuildPanel();
    this.viewDirty = true;
    this.markDirty();
  }

  setTab(tab) {
    if (this.tab === tab) return;
    this.tab = tab;
    this.tool = 'move';
    this.stopInteraction();
    haptic('tick');
    this.rebuildPanel();
  }

  // --------------------------------------------------------------- panel

  rebuildPanel() {
    this.removeTextures(this.panelTextures);
    this.panelTextures = [];
    if (this.panelContent) {
      this.panelContent.removeAll(true);
      this.panelContent.destroy();
      this.panelContent = null;
    }
    this.panelContent = this.add.container(0, 0);
    this.root.add(this.panelContent);

    const p = this.regions.panel;
    const pad = 8;
    const tabGap = 4;
    const tabH = 28;
    const tabW = Math.floor((p.w - pad * 2 - tabGap * 3) / 4);
    const tabFont = tabW < 64 ? 8 : 9;
    for (let i = 0; i < TABS.length; i++) {
      const t = TABS[i];
      const active = this.tab === t.id;
      const btn = this.addButton(
        p.x + pad + i * (tabW + tabGap),
        p.y + pad,
        tabW,
        tabH,
        t.label,
        () => this.setTab(t.id),
        tabFont,
        this.panelContent
      );
      this.stylePanelButton(btn, active);
    }

    const cx = p.x + pad;
    const cy = p.y + pad + tabH + 6;
    const cw = p.w - pad * 2;
    const ch = Math.max(40, p.y + p.h - pad - cy);
    this.panelBox = { x: cx, y: cy, w: cw, h: ch };

    if (this.tab === 'props') this.buildPropsPanel(cx, cy, cw, ch);
    else if (this.tab === 'layers') this.buildLayersPanel(cx, cy, cw, ch);
    else if (this.tab === 'events') this.buildEventsPanel(cx, cy, cw, ch);
    else this.buildWeatherPanel(cx, cy, cw, ch);
  }

  // props tab

  buildPropsPanel(cx, cy, cw, ch) {
    const ids = propStore.ids();
    const cols = Math.max(3, Math.min(6, Math.floor((cw + 4) / 58)));
    const rows = 2;
    const headerH = 20;
    const item = this.selection && this.selection.type === 'prop'
      ? stageStore.stage.props.find((p) => p.id === this.selection.id)
      : null;
    const controlsH = item && item.breakable ? 180 : 116;
    const gap = 4;
    const pageSize = Math.max(1, cols * rows);
    this.propsPageSize = pageSize;
    const pageCount = Math.max(1, Math.ceil(ids.length / pageSize));
    this.libraryPage = clamp(this.libraryPage, 0, pageCount - 1);

    this.makeText(cx, cy + headerH / 2, `PROPS ${ids.length}`, {
      fontStyle: 'bold',
      fontSize: '10px',
      color: '#fde68a'
    }, this.panelContent).setOrigin(0, 0.5);

    if (pageCount > 1) {
      const navW = 22;
      const nextX = cx + cw - navW;
      const pageW = 34;
      const pageX = nextX - pageW;
      const prevX = pageX - navW;
      this.addButton(prevX, cy, navW, headerH, '<', () => this.changePropPage(-1), 10, this.panelContent);
      this.addButton(nextX, cy, navW, headerH, '>', () => this.changePropPage(1), 10, this.panelContent);
      this.makeText(pageX + pageW / 2, cy + headerH / 2, `${this.libraryPage + 1}/${pageCount}`, {
        fontStyle: 'bold', fontSize: '9px', color: '#94a3b8'
      }, this.panelContent).setOrigin(0.5);
    }

    const gridY = cy + headerH + 2;
    const gridH = Math.max(50, Math.min(140, ch - headerH - controlsH - 8));
    const cellW = Math.floor((cw - gap * (cols - 1)) / cols);
    const cellH = Math.floor((gridH - gap * (rows - 1)) / rows);
    const start = this.libraryPage * pageSize;
    const pageIds = ids.slice(start, start + pageSize);

    for (let i = 0; i < pageIds.length; i++) {
      const prop = propStore.get(pageIds[i]);
      if (!prop) continue;
      const x = cx + (i % cols) * (cellW + gap);
      const y = gridY + Math.floor(i / cols) * (cellH + gap);
      const selected = prop.id === this.selectedPropId;
      const cell = this.add
        .rectangle(
          x + cellW / 2,
          y + cellH / 2,
          cellW,
          cellH,
          selected ? 0x263654 : 0x101827,
          1
        )
        .setStrokeStyle(selected ? 2 : 1, selected ? COL.gold : COL.border, 1);
      cell.setInteractive(
        new Phaser.Geom.Rectangle(0, 0, cellW, cellH),
        Phaser.Geom.Rectangle.Contains
      );
      cell.on('pointerdown', (pointer, lx, ly, event) => {
        if (event && event.stopPropagation) event.stopPropagation();
        this.chooseLibraryProp(prop.id);
      });
      this.panelContent.add(cell);

      const maxW = Math.max(8, cellW - 6);
      const maxH = Math.max(10, cellH - 16);
      const fit = Math.min(maxW / prop.width, maxH / prop.height);
      const dw = Math.max(4, prop.width * fit);
      const dh = Math.max(4, prop.height * fit);
      const src = this.getPropPreviewCanvas(prop.id);
      let tex;
      if (prop.imageBacked) {
        // Draw a full-resolution picture straight into a small smooth
        // thumbnail instead of allocating a full-size canvas for every cell.
        const tw = Math.max(2, Math.ceil(dw * 2));
        const th = Math.max(2, Math.ceil(dh * 2));
        tex = this.createCanvasTexture(`stageui-thumb-${i}`, tw, th, this.panelTextures);
        tex.ctx.imageSmoothingEnabled = true;
        tex.ctx.imageSmoothingQuality = 'high';
        if (src) tex.ctx.drawImage(src, 0, 0, src.width, src.height, 0, 0, tw, th);
        if (
          tex.texture &&
          tex.texture.setFilter &&
          typeof Phaser !== 'undefined' &&
          Phaser.Textures &&
          Phaser.Textures.FilterMode
        ) {
          tex.texture.setFilter(Phaser.Textures.FilterMode.LINEAR);
        }
      } else {
        tex = this.createCanvasTexture(
          `stageui-thumb-${i}`,
          prop.width,
          prop.height,
          this.panelTextures
        );
        if (src) tex.ctx.drawImage(src, 0, 0);
      }
      if (tex.texture.refresh) tex.texture.refresh();
      const img = this.add
        .image(x + cellW / 2, y + 2 + maxH / 2, tex.key)
        .setDisplaySize(dw, dh);
      this.panelContent.add(img);
      const label = this.makeText(
        x + cellW / 2,
        y + cellH - 2,
        shortName(prop.name),
        { fontStyle: 'bold', fontSize: '7px', color: selected ? '#fde68a' : '#94a3b8' },
        this.panelContent
      ).setOrigin(0.5, 1);
      label.setVisible(true);
    }

    const ctrlY = cy + ch - controlsH + 8;
    const bw = Math.floor((cw - 8) / 3);
    const bh = 28;

    if (item) {
      const prop = propStore.get(item.propId);
      const name = prop ? prop.name : item.propId;
      this.makeText(
        cx,
        ctrlY,
        `${shortName(name)}  x${Math.round(item.x)} y${Math.round(item.y)}  S${(item.scale || 1).toFixed(2)}  D${Math.round(item.depth)}`,
        { fontStyle: 'bold', fontSize: '8px', color: '#e5e7eb' },
        this.panelContent
      ).setOrigin(0, 0);
      const y1 = ctrlY + 14;
      this.addButton(cx, y1, bw, bh, 'SCALE -', () => this.adjustPropScale(-0.25), 9, this.panelContent);
      this.addButton(cx + bw + 4, y1, bw, bh, 'SCALE +', () => this.adjustPropScale(0.25), 9, this.panelContent);
      this.addButton(
        cx + (bw + 4) * 2,
        y1,
        bw,
        bh,
        item.solid ? 'SOLID: ON' : 'SOLID: OFF',
        () => this.togglePropSolid(),
        9,
        this.panelContent,
        { active: item.solid, stroke: 0xf59e0b, fill: item.solid ? 0x3b2606 : COL.btn, text: item.solid ? '#fde68a' : '#cbd5e1' }
      );
      const y2 = y1 + bh + 4;
      this.addButton(cx, y2, bw, bh, 'DEPTH -', () => this.adjustPropDepth(-5), 9, this.panelContent);
      this.addButton(cx + bw + 4, y2, bw, bh, 'DEPTH +', () => this.adjustPropDepth(5), 9, this.panelContent);
      this.addButton(cx + (bw + 4) * 2, y2, bw, bh, 'DELETE', () => this.deleteSelectedProp(), 9, this.panelContent, {
        fill: 0x2b1418, stroke: 0xfb7185, text: '#fecdd3'
      });
      // Breakable flag and its hit points: player attacks smash the prop.
      const y3 = y2 + bh + 4;
      this.addButton(
        cx,
        y3,
        cw,
        bh,
        item.breakable
          ? `BREAKABLE: ON  HP ${item.health || BREAKABLE.defaultHealth}`
          : 'BREAKABLE: OFF',
        () => this.togglePropBreakable(),
        9,
        this.panelContent,
        item.breakable
          ? { active: true, fill: 0x3b0f1a, stroke: 0xfb7185, text: '#fecdd3' }
          : null
      );
      if (item.breakable) {
        const y4 = y3 + bh + 4;
        this.addButton(cx, y4, bw, bh, 'HP -', () => this.adjustPropHealth(-BREAKABLE.step), 9, this.panelContent);
        this.addButton(cx + bw + 4, y4, bw, bh, 'HP +', () => this.adjustPropHealth(BREAKABLE.step), 9, this.panelContent);
        this.makeText(
          cx + (bw + 4) * 2,
          y4 + bh / 2,
          `HP ${item.health || BREAKABLE.defaultHealth}`,
          { fontStyle: 'bold', fontSize: '10px', color: '#fde68a' },
          this.panelContent
        ).setOrigin(0, 0.5);
        // What this prop drops when it breaks.
        const drop = normalizePropDrop(item.drop);
        const dropLabels = {
          random: 'RANDOM',
          nothing: 'NOTHING',
          medkit: 'MEDKIT',
          star: 'STAR'
        };
        const y5 = y4 + bh + 4;
        this.makeText(
          cx,
          y5 + 6,
          `DROPS: ${dropLabels[drop]}`,
          { fontStyle: 'bold', fontSize: '8px', color: '#fde68a' },
          this.panelContent
        ).setOrigin(0, 0.5);
        const dw = Math.floor((cw - 9) / 4);
        for (let i = 0; i < PROP_DROPS.length; i++) {
          const id = PROP_DROPS[i];
          this.addButton(
            cx + i * (dw + 3),
            y5 + 14,
            dw,
            bh - 2,
            dropLabels[id],
            () => this.setPropDrop(id),
            8,
            this.panelContent,
            drop === id ? { active: true, fill: 0x3b2606, stroke: COL.gold, text: '#fde68a' } : null
          );
        }
      }
    } else {
      const prop = propStore.get(this.selectedPropId);
      const placing = this.tool === 'place-prop';
      this.makeText(
        cx,
        ctrlY,
        prop ? `SELECTED: ${shortName(prop.name)}` : 'CHOOSE A PROP BELOW',
        { fontStyle: 'bold', fontSize: '8px', color: '#94a3b8' },
        this.panelContent
      ).setOrigin(0, 0);
      const halfW = Math.floor((cw - 4) / 2);
      this.addButton(
        cx,
        ctrlY + 14,
        halfW,
        bh,
        placing ? 'TAP THE STAGE...' : 'PLACE PROP',
        () => this.togglePlaceProp(),
        10,
        this.panelContent,
        placing ? { active: true, fill: 0x3b2606 } : { fill: COL.green, stroke: COL.greenStroke, text: '#dcfce7' }
      );
      this.addButton(
        cx + halfW + 4,
        ctrlY + 14,
        cw - halfW - 4,
        bh,
        'IMPORT PNG',
        () => this.importPropPng(),
        10,
        this.panelContent,
        { fill: 0x14324e, stroke: COL.orange, text: '#fdba74' }
      );
      this.makeText(
        cx,
        ctrlY + 46,
        'Tap a placed prop on the stage to move, scale, resize, make solid, make breakable or delete it.',
        { fontSize: '8px', color: '#64748b', wordWrap: { width: cw }, lineSpacing: 1 },
        this.panelContent
      ).setOrigin(0, 0);
    }
  }

  /// Import a PNG as a new prop in the library, ready to place on the stage:
  /// houses, shops, cars, street furniture — anything the stage needs.
  importPropPng() {
    if (this.importInput && this.importInput.parentNode) {
      this.importInput.parentNode.removeChild(this.importInput);
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/png,image/*,.png';
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    input.style.top = '0';
    document.body.appendChild(input);
    this.importInput = input;
    const cleanup = () => {
      if (input.parentNode) input.parentNode.removeChild(input);
      if (this.importInput === input) this.importInput = null;
    };
    input.addEventListener('change', () => {
      const file = input.files && input.files[0];
      cleanup();
      if (!file || this.destroyed || this.leaving) return;
      const reader = new FileReader();
      reader.onerror = () => haptic('tick');
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => haptic('tick');
        img.onload = () => {
          if (this.destroyed || this.leaving) return;
          const iw = img.naturalWidth || img.width;
          const ih = img.naturalHeight || img.height;
          if (!iw || !ih) return;
          const maxSrc = 1024;
          const scale = Math.min(1, maxSrc / Math.max(iw, ih));
          const w = Math.max(1, Math.round(iw * scale));
          const h = Math.max(1, Math.round(ih * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(img, 0, 0, w, h);
          const data = buildPropData(canvas, { x: 0, y: 0, w, h });
          const prop = propStore.addCustom(data);
          this.selectedPropId = prop.id;
          this.selection = null;
          this.tool = 'move';
          this.libraryPage = 999;
          this.propCache.clear();
          haptic('impact');
          playSfx('click');
          this.rebuildPanel();
          this.markDirty();
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
    input.click();
  }

  chooseLibraryProp(id) {
    playSfx('click');
    this.selectedPropId = id;
    this.selection = null;
    this.tool = 'move';
    haptic('tick');
    this.rebuildPanel();
    this.viewDirty = true;
  }

  changePropPage(delta) {
    const n = Math.ceil(propStore.ids().length / Math.max(1, this.propsPageSize));
    this.libraryPage = clamp(this.libraryPage + delta, 0, Math.max(0, n - 1));
    this.rebuildPanel();
  }

  togglePlaceProp() {
    this.tool = this.tool === 'place-prop' ? 'move' : 'place-prop';
    this.selection = null;
    haptic('tick');
    this.rebuildPanel();
  }

  adjustPropScale(delta) {
    const item = this.selectedProp();
    if (!item) return;
    const prop = propStore.get(item.propId);
    const current = item.scale || 1;
    const imageBacked = Boolean(prop && prop.imageBacked);
    const step = imageBacked ? Math.max(0.01, current * 0.1) : Math.abs(delta);
    const next = current + (delta < 0 ? -step : step);
    const min = imageBacked ? 0.01 : 0.5;
    const precision = imageBacked ? 1000 : 100;
    this.pushUndo();
    item.scale = clamp(Math.round(next * precision) / precision, min, 6);
    haptic('tick');
    this.rebuildPanel();
    this.viewDirty = true;
  }

  adjustPropDepth(delta) {
    const item = this.selectedProp();
    if (!item) return;
    this.pushUndo();
    item.depth = clamp(Math.round((item.depth || 0) + delta), -140, 40);
    haptic('tick');
    this.rebuildPanel();
    this.viewDirty = true;
  }

  togglePropSolid() {
    const item = this.selectedProp();
    if (!item) return;
    this.pushUndo();
    item.solid = !item.solid;
    if (item.solid) {
      item.y = clamp(Math.round(item.y), LANE_MIN_Y + 4, LANE_MAX_Y - 4);
      item.depth = laneDepth(item.y);
    } else {
      item.depth = defaultDepthForProp(item.propId);
    }
    haptic('tick');
    this.rebuildPanel();
    this.viewDirty = true;
  }

  /// Mark the selected prop breakable (or back to ordinary scenery). A
  /// breakable prop has its own health and is smashed by the player's attacks.
  togglePropBreakable() {
    const item = this.selectedProp();
    if (!item) return;
    this.pushUndo();
    item.breakable = !item.breakable;
    if (!(item.health > 0)) item.health = BREAKABLE.defaultHealth;
    haptic('tick');
    this.rebuildPanel();
    this.viewDirty = true;
  }

  adjustPropHealth(delta) {
    const item = this.selectedProp();
    if (!item) return;
    this.pushUndo();
    const base = item.health > 0 ? item.health : BREAKABLE.defaultHealth;
    item.health = clamp(base + delta, BREAKABLE.minHealth, BREAKABLE.maxHealth);
    haptic('tick');
    this.rebuildPanel();
    this.viewDirty = true;
  }

  /// Choose what the selected breakable prop drops when it breaks: Random
  /// keeps the usual odds, Nothing drops nothing, Medkit or Star drops that
  /// one item every time it is smashed.
  setPropDrop(drop) {
    const item = this.selectedProp();
    if (!item) return;
    const next = normalizePropDrop(drop);
    if (normalizePropDrop(item.drop) === next) return;
    this.pushUndo();
    item.drop = next;
    haptic('tick');
    this.rebuildPanel();
    this.viewDirty = true;
  }

  deleteSelectedProp() {
    if (!this.selection || this.selection.type !== 'prop') return;
    this.pushUndo();
    stageStore.stage.props = stageStore.stage.props.filter(
      (p) => p.id !== this.selection.id
    );
    this.selection = null;
    haptic('tick');
    this.rebuildPanel();
    this.viewDirty = true;
  }

  selectedProp() {
    if (!this.selection || this.selection.type !== 'prop') return null;
    return stageStore.stage.props.find((p) => p.id === this.selection.id) || null;
  }

  // layers tab

  buildLayersPanel(cx, cy, cw, ch) {
    const stage = stageStore.stage;
    const layers = [...stage.layers].sort((a, b) => a.depth - b.depth);
    if (!layers.some((l) => l.id === this.selectedLayerId)) {
      this.selectedLayerId = layers[0] ? layers[0].id : null;
    }

    const addRowH = 30;
    const controlsH = 82;
    const listH = Math.max(40, ch - addRowH - 6 - controlsH - 4);
    const rowH = 24;
    let rows = Math.max(2, Math.floor(listH / rowH));
    const pagerH = 20;
    let pageCount = Math.max(1, Math.ceil(layers.length / rows));
    if (pageCount > 1) {
      rows = Math.max(2, Math.floor((listH - pagerH) / rowH));
      pageCount = Math.max(1, Math.ceil(layers.length / rows));
    }
    this.layerPageSize = rows;
    this.layerPage = clamp(this.layerPage, 0, pageCount - 1);
    const listY = cy;

    if (pageCount > 1) {
      const navW = 22;
      const nextX = cx + cw - navW;
      const pageW = 34;
      const pageX = nextX - pageW;
      const prevX = pageX - navW;
      this.addButton(prevX, cy, navW, pagerH - 2, '<', () => this.changeLayerPage(-1), 9, this.panelContent);
      this.addButton(nextX, cy, navW, pagerH - 2, '>', () => this.changeLayerPage(1), 9, this.panelContent);
      this.makeText(pageX + pageW / 2, cy + (pagerH - 2) / 2, `${this.layerPage + 1}/${pageCount}`, {
        fontStyle: 'bold', fontSize: '8px', color: '#94a3b8'
      }, this.panelContent).setOrigin(0.5);
    }
    const rowsY = cy + (pageCount > 1 ? pagerH : 0);
    const start = this.layerPage * rows;
    const pageLayers = layers.slice(start, start + rows);
    for (let i = 0; i < pageLayers.length; i++) {
      const layer = pageLayers[i];
      const def = LAYER_DEFS[layer.kind] || { name: layer.kind.toUpperCase() };
      const selected = layer.id === this.selectedLayerId;
      const y = rowsY + i * rowH;
      const btn = this.addButton(
        cx,
        y,
        cw,
        rowH - 3,
        `${def.name}   P ${layer.parallax.toFixed(2)}   D ${Math.round(layer.depth)}${
          layer.image ? (isAnimatedLayerImage(layer.image) ? '   GIF' : '   IMG') : ''
        }`,
        () => this.selectLayer(layer.id),
        9,
        this.panelContent,
        selected ? { active: true, fill: COL.btnActive, stroke: COL.gold, text: '#fde68a' } : null
      );
      btn.text.setOrigin(0, 0.5).setX(cx + 8);
    }

    const addY = cy + ch - controlsH - addRowH - 2 + 4;
    const aw = Math.floor((cw - 4) / 2);
    this.addButton(cx, addY, aw, addRowH - 2, '+ SKY', () => this.addLayer('sky'), 9, this.panelContent);
    this.addButton(cx + aw + 4, addY, aw, addRowH - 2, '+ BACKDROP', () => this.addLayer('backdrop'), 9, this.panelContent);

    const ctrlY = cy + ch - controlsH + 4;
    const layer = stage.layers.find((l) => l.id === this.selectedLayerId);
    if (layer) {
      const def = LAYER_DEFS[layer.kind] || { name: layer.kind.toUpperCase() };
      this.makeText(
        cx,
        ctrlY,
        `${def.name}  PARALLAX ${layer.parallax.toFixed(2)}  DEPTH ${Math.round(layer.depth)}${
          layer.image ? (isAnimatedLayerImage(layer.image) ? '  GIF' : '  IMG') : ''
        }`,
        { fontStyle: 'bold', fontSize: '9px', color: '#e5e7eb' },
        this.panelContent
      ).setOrigin(0, 0);
      const bw = Math.floor((cw - 16) / 5);
      const by = ctrlY + 14;
      const bh = 24;
      this.addButton(cx, by, bw, bh, 'P -', () => this.adjustLayerParallax(-0.05), 9, this.panelContent);
      this.addButton(cx + (bw + 4), by, bw, bh, 'P +', () => this.adjustLayerParallax(0.05), 9, this.panelContent);
      this.addButton(cx + (bw + 4) * 2, by, bw, bh, 'D -', () => this.adjustLayerDepth(-5), 9, this.panelContent);
      this.addButton(cx + (bw + 4) * 3, by, bw, bh, 'D +', () => this.adjustLayerDepth(5), 9, this.panelContent);
      this.addButton(cx + (bw + 4) * 4, by, bw, bh, 'DEL', () => this.deleteSelectedLayer(), 9, this.panelContent, {
        fill: 0x2b1418, stroke: 0xfb7185, text: '#fecdd3'
      });
      const by2 = by + bh + 4;
      const iw = Math.floor((cw - 4) * 0.62);
      this.addButton(
        cx,
        by2,
        iw,
        bh,
        layer.image ? 'CHANGE PNG/GIF' : 'IMPORT PNG/GIF',
        () => this.importLayerPng(),
        9,
        this.panelContent,
        { fill: 0x14324e, stroke: COL.orange, text: '#fdba74' }
      );
      this.addButton(
        cx + iw + 4,
        by2,
        cw - iw - 4,
        bh,
        'CLEAR IMG',
        () => this.clearLayerImage(),
        9,
        this.panelContent,
        layer.image ? null : { text: '#64748b' }
      );
    } else {
      this.makeText(cx, ctrlY, 'ADD A BACKGROUND LAYER ABOVE', {
        fontStyle: 'bold', fontSize: '9px', color: '#94a3b8'
      }, this.panelContent);
    }
  }

  /// Import a PNG, GIF or other picture as the selected layer's graphic:
  /// a sky picture, a far backdrop, anything painted behind the street.
  /// Animated GIFs play in the editor and in the brawl.
  importLayerPng() {
    const layerId = this.selectedLayerId;
    if (!layerId) return;
    if (this.importInput && this.importInput.parentNode) {
      this.importInput.parentNode.removeChild(this.importInput);
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/png,image/gif,image/*,.png,.gif';
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    input.style.top = '0';
    document.body.appendChild(input);
    this.importInput = input;
    const cleanup = () => {
      if (input.parentNode) input.parentNode.removeChild(input);
      if (this.importInput === input) this.importInput = null;
    };
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      cleanup();
      if (!file || this.destroyed || this.leaving) return;
      const result = await importLayerImageFile(file);
      if (this.destroyed || this.leaving) return;
      if (!result.ok) {
        haptic('tick');
        return;
      }
      const target = stageStore.stage.layers.find((l) => l.id === layerId);
      if (!target) return;
      this.pushUndo();
      target.image = result.dataUrl;
      haptic('impact');
      playSfx('click');
      this.rebuildPanel();
      this.viewDirty = true;
      this.markDirty();
    });
    input.click();
  }

  clearLayerImage() {
    const layer = stageStore.stage.layers.find((l) => l.id === this.selectedLayerId);
    if (!layer || !layer.image) return;
    this.pushUndo();
    layer.image = null;
    haptic('tick');
    this.rebuildPanel();
    this.viewDirty = true;
    this.markDirty();
  }

  changeLayerPage(delta) {
    this.layerPage += delta;
    this.rebuildPanel();
  }

  selectLayer(id) {
    this.selectedLayerId = id;
    haptic('tick');
    this.rebuildPanel();
  }

  addLayer(kind) {
    const stage = stageStore.stage;
    this.pushUndo();
    const def = stageStore.layerDefaults(kind);
    const sameKind = stage.layers.filter((l) => l.kind === kind).length;
    const layer = {
      id: stageStore.newId('layer'),
      kind,
      parallax: def.parallax,
      depth: def.depth - Math.min(20, sameKind * 3),
      y: def.y,
      scale: def.scale
    };
    stage.layers.push(layer);
    this.selectedLayerId = layer.id;
    this.layerPage = 999;
    haptic('tick');
    this.rebuildPanel();
    this.viewDirty = true;
  }

  adjustLayerParallax(delta) {
    const layer = stageStore.stage.layers.find((l) => l.id === this.selectedLayerId);
    if (!layer) return;
    this.pushUndo();
    layer.parallax = clamp(Math.round((layer.parallax + delta) * 100) / 100, 0, 1.5);
    haptic('tick');
    this.rebuildPanel();
    this.viewDirty = true;
  }

  adjustLayerDepth(delta) {
    const layer = stageStore.stage.layers.find((l) => l.id === this.selectedLayerId);
    if (!layer) return;
    this.pushUndo();
    layer.depth = clamp(Math.round(layer.depth + delta), -160, -35);
    haptic('tick');
    this.rebuildPanel();
    this.viewDirty = true;
  }

  deleteSelectedLayer() {
    const stage = stageStore.stage;
    this.pushUndo();
    stage.layers = stage.layers.filter((l) => l.id !== this.selectedLayerId);
    this.selectedLayerId = stage.layers[0] ? stage.layers[0].id : null;
    this.layerPage = 0;
    haptic('tick');
    this.rebuildPanel();
    this.viewDirty = true;
  }

  // events tab

  buildEventsPanel(cx, cy, cw, ch) {
    const stage = stageStore.stage;
    const bh = 28;
    let y = cy;

    // Start row.
    this.makeText(
      cx,
      y + 14,
      `START  x ${Math.round(stage.start.x)}  y ${Math.round(stage.start.y)}`,
      { fontStyle: 'bold', fontSize: '9px', color: '#e5e7eb' },
      this.panelContent
    ).setOrigin(0, 0.5);
    const startW = 112;
    this.addButton(
      cx + cw - startW,
      y,
      startW,
      bh,
      this.tool === 'place-start' ? 'TAP STAGE...' : 'PLACE START',
      () => this.togglePlaceStart(),
      9,
      this.panelContent,
      this.tool === 'place-start' ? { active: true, fill: 0x3b2606 } : { fill: COL.green, stroke: COL.greenStroke, text: '#dcfce7' }
    );
    y += bh + 6;

    // Add wave row.
    this.makeText(
      cx,
      y + 14,
      `WAVES ${stage.waves.length}`,
      { fontStyle: 'bold', fontSize: '10px', color: '#fde68a' },
      this.panelContent
    ).setOrigin(0, 0.5);
    this.addButton(
      cx + cw - startW,
      y,
      startW,
      bh,
      this.tool === 'place-wave' ? 'TAP STAGE...' : '+ ADD WAVE',
      () => this.togglePlaceWave(),
      9,
      this.panelContent,
      this.tool === 'place-wave' ? { active: true, fill: 0x3b2606 } : null
    );
    y += bh + 6;

    // Pickups row: collectibles the player walks over (roast chickens and
    // medkits heal, stars pay bonus score).
    const pickups = stage.pickups || [];
    this.makeText(
      cx,
      y + 7,
      `PICKUPS ${pickups.length}`,
      { fontStyle: 'bold', fontSize: '9px', color: '#fde68a' },
      this.panelContent
    ).setOrigin(0, 0.5);
    y += 16;
    const pickupNames = { chicken: 'CHICKEN', medkit: 'MEDKIT', star: 'STAR' };
    const pw = Math.floor((cw - 8) / 3);
    for (let i = 0; i < PICKUP_KINDS.length; i++) {
      const kind = PICKUP_KINDS[i];
      const armed = this.tool === 'place-pickup' && this.pickupTool === kind;
      this.addButton(
        cx + i * (pw + 4),
        y,
        pw,
        bh,
        armed ? 'TAP STAGE' : `+ ${pickupNames[kind]}`,
        () => this.togglePlacePickup(kind),
        8,
        this.panelContent,
        armed ? { active: true, fill: 0x3b2606, stroke: COL.gold, text: '#fde68a' } : null
      );
    }
    y += bh + 6;

    const pickup = this.selectedPickup();
    if (pickup) {
      const kind = normalizePickupKind(pickup.kind);
      const fullNames = { chicken: 'ROAST CHICKEN', medkit: 'MEDKIT', star: 'STAR' };
      this.makeText(
        cx,
        y + 7,
        `${fullNames[kind]}  x ${Math.round(pickup.x)}  y ${Math.round(pickup.y)}`,
        { fontStyle: 'bold', fontSize: '9px', color: '#fde68a' },
        this.panelContent
      ).setOrigin(0, 0.5);
      y += 16;
      for (let i = 0; i < PICKUP_KINDS.length; i++) {
        const option = PICKUP_KINDS[i];
        this.addButton(
          cx + i * (pw + 4),
          y,
          pw,
          bh,
          pickupNames[option],
          () => this.setPickupKind(option),
          8,
          this.panelContent,
          kind === option
            ? { active: true, fill: 0x3b2606, stroke: COL.gold, text: '#fde68a' }
            : null
        );
      }
      y += bh + 4;
      this.addButton(
        cx,
        y,
        cw,
        bh,
        'DELETE PICKUP',
        () => this.deleteSelectedPickup(),
        9,
        this.panelContent,
        { fill: 0x2b1418, stroke: 0xfb7185, text: '#fecdd3' }
      );
      y += bh + 6;
    }

    const wave = this.selection && this.selection.type === 'wave'
      ? stage.waves.find((w) => w.id === this.selection.id)
      : null;
    if (wave && this.wavePicker) {
      this.buildWavePickerPanel(cx, cy, cw, ch, wave);
      return;
    }
    if (wave) {
      const picked = waveEnemyList(wave);
      this.makeText(
        cx,
        y + 7,
        `WAVE  x ${Math.round(wave.x)}  y ${Math.round(wave.y)}  ${waveSummary(wave)}`,
        { fontStyle: 'bold', fontSize: '9px', color: '#fde68a' },
        this.panelContent
      ).setOrigin(0, 0.5);
      y += 16;
      const bw = Math.floor((cw - 8) / 3);
      this.addButton(
        cx,
        y,
        bw * 2 + 4,
        bh,
        'CHOOSE ENEMIES',
        () => this.openWavePicker(),
        9,
        this.panelContent,
        { active: picked.length > 0, fill: 0x14324e, stroke: COL.orange, text: '#fdba74' }
      );
      this.addButton(
        cx + (bw + 4) * 2,
        y,
        bw,
        bh,
        'DELETE',
        () => this.deleteSelectedWave(),
        9,
        this.panelContent,
        { fill: 0x2b1418, stroke: 0xfb7185, text: '#fecdd3' }
      );
      y += bh + 6;
      if (picked.length > 0) {
        // A wave with chosen enemies spawns exactly those, in order: up to
        // nineteen street enemies and one boss.
        const half = Math.floor((cw - 4) / 2);
        this.addButton(cx, y, half, bh, 'REMOVE LAST', () => this.removeLastWaveEnemy(), 9, this.panelContent);
        this.addButton(cx + half + 4, y, cw - half - 4, bh, 'CLEAR LIST', () => this.clearWaveEnemies(), 9, this.panelContent);
        y += bh + 6;
      } else {
        // No enemies picked yet: the wave fills itself from the roster.
        this.addButton(cx, y, bw, bh, 'COUNT -', () => this.adjustWaveCount(-1), 9, this.panelContent);
        this.addButton(cx + bw + 4, y, bw, bh, 'COUNT +', () => this.adjustWaveCount(1), 9, this.panelContent);
        this.addButton(
          cx + (bw + 4) * 2,
          y,
          bw,
          bh,
          wave.boss ? 'BOSS: ON' : 'BOSS: OFF',
          () => this.toggleBossWave(),
          8,
          this.panelContent,
          wave.boss ? { active: true, fill: 0x3b0f1a, stroke: 0xfb7185, text: '#fecdd3' } : null
        );
        y += bh + 6;
      }
      // Playtest just this wave: the brawl opens beside the wave's trigger
      // with only this lineup and its boss rules.
      this.addButton(
        cx,
        y,
        cw,
        bh,
        'TEST WAVE',
        () => this.testWave(wave),
        10,
        this.panelContent,
        { fill: 0x14532d, stroke: 0x86efac, text: '#dcfce7' }
      );
      y += bh + 6;
    } else {
      this.makeText(
        cx,
        y + 7,
        'Select a wave marker or tap + ADD WAVE to place one.',
        { fontSize: '8px', color: '#64748b' },
        this.panelContent
      ).setOrigin(0, 0.5);
      y += 16;
    }

    const sorted = [...stage.waves].sort((a, b) => a.x - b.x);
    const listH = Math.max(24, cy + ch - y);
    const rowH = 24;
    let rows = Math.max(1, Math.floor(listH / rowH));
    const pagerH = 20;
    let pageCount = Math.max(1, Math.ceil(sorted.length / rows));
    if (pageCount > 1) {
      rows = Math.max(1, Math.floor((listH - pagerH) / rowH));
      pageCount = Math.max(1, Math.ceil(sorted.length / rows));
    }
    this.wavePageSize = rows;
    this.wavePage = clamp(this.wavePage, 0, pageCount - 1);
    if (pageCount > 1) {
      const navW = 22;
      const nextX = cx + cw - navW;
      const pageW = 34;
      const pageX = nextX - pageW;
      const prevX = pageX - navW;
      this.addButton(prevX, y, navW, pagerH - 2, '<', () => this.changeWavePage(-1), 9, this.panelContent);
      this.addButton(nextX, y, navW, pagerH - 2, '>', () => this.changeWavePage(1), 9, this.panelContent);
      this.makeText(pageX + pageW / 2, y + (pagerH - 2) / 2, `${this.wavePage + 1}/${pageCount}`, {
        fontStyle: 'bold', fontSize: '8px', color: '#94a3b8'
      }, this.panelContent).setOrigin(0.5);
      y += pagerH;
    }
    const start = this.wavePage * rows;
    const pageWaves = sorted.slice(start, start + rows);
    for (let i = 0; i < pageWaves.length; i++) {
      const w = pageWaves[i];
      const selected = this.selection && this.selection.type === 'wave' && this.selection.id === w.id;
      const rowY = y + i * rowH;
      const idx = sorted.indexOf(w) + 1;
      const btn = this.addButton(
        cx,
        rowY,
        cw,
        rowH - 3,
        `W${idx}   x ${Math.round(w.x)}   y ${Math.round(w.y)}   ${waveSummary(w)}`,
        () => this.selectWave(w.id),
        9,
        this.panelContent,
        selected ? { active: true, stroke: COL.orange, fill: 0x3b1d06, text: '#fdba74' } : null
      );
      btn.text.setOrigin(0, 0.5).setX(cx + 8);
    }
    if (sorted.length === 0) {
      this.makeText(cx, y + 10, 'No waves yet - add one above.', {
        fontSize: '9px', color: '#64748b'
      }, this.panelContent);
    }
  }

  /// Enemy picker for the selected wave: tap any of the street enemies to
  /// add it, or one of the bosses, up to twenty spawns in all (nineteen
  /// street enemies and one boss).
  buildWavePickerPanel(cx, cy, cw, ch, wave) {
    const list = waveEnemyList(wave);
    const bossCount = waveBossCount(wave);
    const entries = characterStore.enemyIds();
    const headerH = 20;
    const footerH = 30;
    this.makeText(
      cx,
      cy + headerH / 2 - 2,
      `CHOOSE ENEMIES  ${list.length}/${MAX_WAVE_COUNT}  BOSS ${bossCount}/${MAX_WAVE_BOSSES}`,
      { fontStyle: 'bold', fontSize: '9px', color: '#fde68a' },
      this.panelContent
    ).setOrigin(0, 0.5);

    const bh = 26;
    const gridTop = cy + headerH + 4;
    const footerY = cy + ch - footerH + 2;
    const cols = clamp(Math.floor((cw + 4) / 92), 2, 4);
    const rows = Math.max(1, Math.floor((footerY - 6 - gridTop + 4) / (bh + 4)));
    const pageSize = cols * rows;
    const pageCount = Math.max(1, Math.ceil(entries.length / pageSize));
    this.pickerPage = clamp(this.pickerPage, 0, pageCount - 1);
    if (pageCount > 1) {
      const navW = 22;
      const pageW = 30;
      const nextX = cx + cw - navW;
      const pageX = nextX - pageW;
      const prevX = pageX - navW;
      this.addButton(prevX, cy, navW, headerH - 2, '<', () => this.changePickerPage(-1), 9, this.panelContent);
      this.addButton(nextX, cy, navW, headerH - 2, '>', () => this.changePickerPage(1), 9, this.panelContent);
      this.makeText(pageX + pageW / 2, cy + (headerH - 2) / 2, `${this.pickerPage + 1}/${pageCount}`, {
        fontStyle: 'bold', fontSize: '8px', color: '#94a3b8'
      }, this.panelContent).setOrigin(0.5);
    }

    const bw = Math.floor((cw - 4 * (cols - 1)) / cols);
    const start = this.pickerPage * pageSize;
    const pageIds = entries.slice(start, start + pageSize);
    for (let i = 0; i < pageIds.length; i++) {
      const id = pageIds[i];
      const char = characterStore.get(id);
      const isBoss = Boolean(enemyProfile(id).boss);
      const count = list.filter((x) => x === id).length;
      const full = list.length >= MAX_WAVE_COUNT || (isBoss && bossCount >= MAX_WAVE_BOSSES);
      const name = shortName(char ? char.name : id.toUpperCase(), 12);
      const col = i % cols;
      const row = Math.floor(i / cols);
      this.addButton(
        cx + col * (bw + 4),
        gridTop + row * (bh + 4),
        bw,
        bh,
        count > 0 ? `${name} x${count}` : name,
        () => this.addWaveEnemy(id),
        cols > 2 ? 8 : 9,
        this.panelContent,
        count > 0
          ? {
              active: true,
              fill: isBoss ? 0x3b0f1a : 0x263654,
              stroke: isBoss ? 0xfb7185 : COL.gold,
              text: isBoss ? '#fecdd3' : '#fde68a'
            }
          : full
            ? { text: '#64748b' }
            : null
      );
    }

    const fw = Math.floor((cw - 8) / 3);
    this.addButton(cx, footerY, fw, footerH - 4, 'REMOVE LAST', () => this.removeLastWaveEnemy(), 8, this.panelContent);
    this.addButton(cx + fw + 4, footerY, fw, footerH - 4, 'CLEAR', () => this.clearWaveEnemies(), 8, this.panelContent);
    this.addButton(
      cx + (fw + 4) * 2,
      footerY,
      cw - (fw + 4) * 2,
      footerH - 4,
      'DONE',
      () => this.closeWavePicker(),
      9,
      this.panelContent,
      { active: true, fill: COL.green, stroke: COL.greenStroke, text: '#dcfce7' }
    );
  }

  openWavePicker() {
    if (!this.selectedWave()) return;
    this.wavePicker = true;
    this.pickerPage = 0;
    this.tool = 'move';
    haptic('tick');
    this.rebuildPanel();
  }

  closeWavePicker() {
    this.wavePicker = false;
    haptic('tick');
    this.rebuildPanel();
  }

  changePickerPage(delta) {
    this.pickerPage += delta;
    this.rebuildPanel();
  }

  /// Add one enemy to the selected wave's spawn list (up to twenty spawns:
  /// nineteen street enemies and one boss).
  addWaveEnemy(charId) {
    const wave = this.selectedWave();
    if (!wave) return;
    if (!Array.isArray(wave.enemies)) wave.enemies = [];
    const list = wave.enemies;
    const isBoss = Boolean(enemyProfile(charId).boss);
    if (list.length >= MAX_WAVE_COUNT) return;
    if (isBoss && waveBossCount(wave) >= MAX_WAVE_BOSSES) return;
    this.pushUndo();
    list.push(charId);
    wave.count = list.length;
    haptic('tick');
    this.rebuildPanel();
    this.viewDirty = true;
    this.markDirty();
  }

  removeLastWaveEnemy() {
    const wave = this.selectedWave();
    if (!wave || !Array.isArray(wave.enemies) || wave.enemies.length === 0) return;
    this.pushUndo();
    wave.enemies.pop();
    wave.count = Math.max(1, wave.enemies.length);
    haptic('tick');
    this.rebuildPanel();
    this.viewDirty = true;
    this.markDirty();
  }

  clearWaveEnemies() {
    const wave = this.selectedWave();
    if (!wave || !Array.isArray(wave.enemies) || wave.enemies.length === 0) return;
    this.pushUndo();
    wave.enemies = [];
    haptic('tick');
    this.rebuildPanel();
    this.viewDirty = true;
    this.markDirty();
  }

  togglePlaceStart() {
    this.tool = this.tool === 'place-start' ? 'move' : 'place-start';
    this.selection = null;
    haptic('tick');
    this.rebuildPanel();
  }

  togglePlaceWave() {
    this.tool = this.tool === 'place-wave' ? 'move' : 'place-wave';
    this.selection = null;
    haptic('tick');
    this.rebuildPanel();
  }

  /// Arm the pickup tool for one kind (roast chicken, medkit or star): the
  /// next tap on the street drops that pickup there.
  togglePlacePickup(kind) {
    const next = normalizePickupKind(kind);
    const same = this.tool === 'place-pickup' && this.pickupTool === next;
    this.tool = same ? 'move' : 'place-pickup';
    if (!same) this.pickupTool = next;
    this.selection = null;
    haptic('tick');
    this.rebuildPanel();
  }

  selectedPickup() {
    if (!this.selection || this.selection.type !== 'pickup') return null;
    return (stageStore.stage.pickups || []).find((p) => p.id === this.selection.id) || null;
  }

  placePickup(kind, wx, wy) {
    this.pushUndo();
    const stage = stageStore.stage;
    if (!Array.isArray(stage.pickups)) stage.pickups = [];
    const pickup = {
      id: stageStore.newId('pickup'),
      kind: normalizePickupKind(kind),
      x: clamp(Math.round(wx), 40, stage.width - 40),
      y: clamp(Math.round(wy), LANE_MIN_Y, LANE_MAX_Y)
    };
    stage.pickups.push(pickup);
    this.selection = { type: 'pickup', id: pickup.id };
    this.tab = 'events';
    this.tool = 'move';
    haptic('impact');
    this.rebuildPanel();
    this.markDirty();
  }

  /// Switch a placed pickup between Roast Chicken, Medkit and Star.
  setPickupKind(kind) {
    const pickup = this.selectedPickup();
    if (!pickup) return;
    const next = normalizePickupKind(kind);
    if (normalizePickupKind(pickup.kind) === next) return;
    this.pushUndo();
    pickup.kind = next;
    haptic('tick');
    this.rebuildPanel();
    this.markDirty();
  }

  deleteSelectedPickup() {
    const pickup = this.selectedPickup();
    if (!pickup) return;
    this.pushUndo();
    const stage = stageStore.stage;
    stage.pickups = (stage.pickups || []).filter((p) => p.id !== pickup.id);
    this.selection = null;
    haptic('tick');
    this.rebuildPanel();
    this.markDirty();
  }

  selectWave(id) {
    this.selection = { type: 'wave', id };
    this.tool = 'move';
    this.wavePicker = false;
    haptic('tick');
    this.rebuildPanel();
    this.viewDirty = true;
  }

  changeWavePage(delta) {
    this.wavePage += delta;
    this.rebuildPanel();
  }

  adjustWaveCount(delta) {
    const wave = this.selectedWave();
    if (!wave) return;
    this.pushUndo();
    wave.count = clamp((wave.count || 1) + delta, 1, MAX_WAVE_COUNT);
    haptic('tick');
    this.rebuildPanel();
    this.viewDirty = true;
  }

  /// Flag the selected wave as a boss wave (or back to a normal wave): the
  /// wave then spawns a boss on its first spawn.
  toggleBossWave() {
    const wave = this.selectedWave();
    if (!wave) return;
    this.pushUndo();
    wave.boss = !wave.boss;
    haptic('tick');
    this.rebuildPanel();
    this.viewDirty = true;
  }

  deleteSelectedWave() {
    const wave = this.selectedWave();
    if (!wave) return;
    this.pushUndo();
    stageStore.stage.waves = stageStore.stage.waves.filter((w) => w.id !== wave.id);
    this.selection = null;
    this.wavePicker = false;
    this.wavePage = 0;
    haptic('tick');
    this.rebuildPanel();
    this.viewDirty = true;
  }

  selectedWave() {
    if (!this.selection || this.selection.type !== 'wave') return null;
    return stageStore.stage.waves.find((w) => w.id === this.selection.id) || null;
  }

  // weather tab

  buildWeatherPanel(cx, cy, cw, ch) {
    const stage = stageStore.stage;
    const gap = 6;
    const bw = Math.floor((cw - gap) / 2);
    const bh = 34;
    for (let i = 0; i < WEATHER_ORDER.length; i++) {
      const id = WEATHER_ORDER[i];
      const def = weatherDef(id);
      const col = i % 2;
      const row = Math.floor(i / 2);
      const active = stage.weather === id;
      const btn = this.addButton(
        cx + col * (bw + gap),
        cy + row * (bh + gap),
        bw,
        bh,
        def.name,
        () => this.setWeather(id),
        10,
        this.panelContent,
        active
          ? { active: true, fill: 0x3b2f0b, stroke: COL.gold, activeText: '#fde68a' }
          : null
      );
    }
    const def = weatherDef(stage.weather);
    const infoY = cy + 3 * (bh + gap) + 2;
    this.makeText(
      cx,
      infoY,
      `WIND x${def.wind.toFixed(1)}`,
      { fontStyle: 'bold', fontSize: '9px', color: '#94a3b8' },
      this.panelContent
    );
    this.makeText(
      cx,
      infoY + 16,
      def.desc,
      {
        fontSize: '9px',
        color: '#cbd5e1',
        wordWrap: { width: cw },
        lineSpacing: 2
      },
      this.panelContent
    );
  }

  setWeather(id) {
    const next = weatherDef(id).id;
    if (stageStore.stage.weather === next) return;
    this.pushUndo();
    stageStore.stage.weather = next;
    haptic('tick');
    this.rebuildPanel();
    this.viewDirty = true;
  }

  // ------------------------------------------------------------ view draw

  worldToScreen(wx, wy) {
    return {
      x: (wx - this.panX) * this.zoom,
      y: (wy - STAGE_EDIT_TOP) * this.zoom
    };
  }

  screenToWorld(px, py) {
    return {
      x: this.panX + (px - this.viewBox.x) / this.zoom,
      y: STAGE_EDIT_TOP + (py - this.viewBox.y) / this.zoom
    };
  }

  redrawView(time) {
    if (!this.viewCanvas || !this.root) return;
    const stage = stageStore.stage;
    const ctx = this.viewCanvas.ctx;
    const W = this.viewCanvas.width;
    const H = this.viewCanvas.height;
    const zoom = this.zoom;
    const panX = this.panX;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#0b111d';
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.clip();
    ctx.imageSmoothingEnabled = false;

    const drawables = [];
    for (const layer of stage.layers || []) {
      drawables.push({ type: 'layer', item: layer, depth: layer.depth });
    }
    drawables.push({ type: 'street', depth: -30 });
    for (const prop of stage.props || []) {
      drawables.push({ type: 'prop', item: prop, depth: prop.depth });
    }
    drawables.sort((a, b) => a.depth - b.depth);

    for (const d of drawables) {
      if (d.type === 'street') {
        const src = this.layerCanvases.street;
        if (!src) continue;
        const pw = src.width * zoom;
        const ph = src.height * zoom;
        const top = (0 - STAGE_EDIT_TOP) * zoom;
        const shift = mod(panX * zoom, pw);
        for (let x = -shift - pw; x < W; x += pw) {
          ctx.drawImage(src, 0, 0, src.width, src.height, x, top, pw, ph);
        }
      } else if (d.type === 'layer') {
        const layer = d.item;
        const picture = layer.image
          ? layerFrameCanvas(
              layer.image,
              time,
              () => {
                this.viewDirty = true;
              }
            )
          : null;
        if (layer.kind === 'sky') {
          if (picture) {
            ctx.save();
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(picture, 0, 0, W, H);
            ctx.restore();
          } else {
            const g = ctx.createLinearGradient(0, 0, 0, H);
            g.addColorStop(0, '#14548f');
            g.addColorStop(0.55, '#3f9ad6');
            g.addColorStop(1, '#a7e2ff');
            ctx.fillStyle = g;
            ctx.fillRect(0, 0, W, H);
          }
        } else {
          const src = picture;
          if (!src) continue;
          const sc = layer.scale || 1;
          const pw = src.width * sc * zoom;
          const ph = src.height * sc * zoom;
          if (pw < 1 || ph < 1) continue;
          const bottom = (layer.y - STAGE_EDIT_TOP) * zoom;
          const top = bottom - ph;
          const offsetTex = panX * (layer.parallax || 0);
          const shift = mod(offsetTex * sc * zoom, pw);
          ctx.save();
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          for (let x = -shift - pw; x < W; x += pw) {
            ctx.drawImage(src, 0, 0, src.width, src.height, x, top, pw, ph);
          }
          ctx.restore();
        }
      } else if (d.type === 'prop') {
        const item = d.item;
        const prop = propStore.get(item.propId);
        if (!prop) continue;
        const src = this.getPropPreviewCanvas(prop.id);
        if (!src) continue;
        const sc = item.scale || 1;
        const sx = (item.x - panX) * zoom;
        const sy = (item.y - STAGE_EDIT_TOP) * zoom;
        const dw = prop.width * sc * zoom;
        const dh = prop.height * sc * zoom;
        if (prop.imageBacked) {
          // Full-resolution picture props scale smoothly so their detail shows.
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
        }
        ctx.drawImage(src, 0, 0, src.width, src.height, sx - dw / 2, sy - dh, dw, dh);
        if (prop.imageBacked) ctx.imageSmoothingEnabled = false;
      }
    }

    drawWeather(ctx, 0, 0, W, H, stage.weather, time);

    // Editor overlays: solid footprints, start and wave markers, selection.
    for (const item of stage.props || []) {
      if (!item.solid) continue;
      const prop = propStore.get(item.propId);
      if (!prop) continue;
      const fp = obstacleFootprint(prop, item);
      const sx = (fp.x - panX) * zoom;
      const sy = (fp.y - STAGE_EDIT_TOP) * zoom;
      const sw = fp.w * zoom;
      const sh = fp.h * zoom;
      ctx.fillStyle = 'rgba(251, 146, 60, 0.14)';
      ctx.fillRect(sx - sw / 2, sy - sh / 2, sw, sh);
      ctx.strokeStyle = 'rgba(251, 146, 60, 0.9)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(sx - sw / 2, sy - sh / 2, sw, sh);
    }

    // Breakable props are outlined and tagged with their hit points so they
    // stand out on the stage.
    for (const item of stage.props || []) {
      if (!item.breakable) continue;
      const prop = propStore.get(item.propId);
      if (!prop) continue;
      const sc = item.scale || 1;
      const sx = (item.x - panX) * zoom;
      const sy = (item.y - STAGE_EDIT_TOP) * zoom;
      const dw = prop.width * sc * zoom;
      const dh = prop.height * sc * zoom;
      const top = sy - dh;
      ctx.strokeStyle = '#fb7185';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(sx - dw / 2 - 1, top - 1, dw + 2, dh + 2);
      ctx.setLineDash([]);
      this.drawMarkerLabel(ctx, `HP ${item.health || BREAKABLE.defaultHealth}`, sx, top - 6, '#fecdd3');
    }

    const sel = this.selection;
    const start = stage.start;
    if (start) {
      const p = this.worldToScreen(start.x, start.y);
      if (sel && sel.type === 'start') {
        ctx.strokeStyle = COL.gold;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.x, p.y - 12, 14, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = '#14532d';
      ctx.strokeStyle = '#86efac';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y - 12, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#86efac';
      ctx.beginPath();
      ctx.moveTo(p.x - 1, p.y - 19);
      ctx.lineTo(p.x + 7, p.y - 15);
      ctx.lineTo(p.x - 1, p.y - 11);
      ctx.closePath();
      ctx.fill();
      this.drawMarkerLabel(ctx, 'START', p.x, p.y - 28, '#86efac');
    }

    for (let i = 0; i < stage.waves.length; i++) {
      const w = stage.waves[i];
      const p = this.worldToScreen(w.x, w.y);
      const selected = sel && sel.type === 'wave' && sel.id === w.id;
      const picked = waveEnemyList(w);
      const waveCount = picked.length > 0 ? picked.length : w.count;
      const bossWave = picked.length > 0 ? waveBossCount(w) > 0 : Boolean(w.boss);
      if (selected) {
        ctx.strokeStyle = COL.gold;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.x, p.y - 12, 14, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = bossWave ? '#3b0a1a' : '#3b1d06';
      ctx.strokeStyle = bossWave ? '#fb7185' : COL.orange;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y - 12, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = bossWave ? '#fecdd3' : '#fdba74';
      ctx.font = 'bold 8px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), p.x, p.y - 12);
      this.drawMarkerLabel(
        ctx,
        bossWave ? 'BOSS' : `x${waveCount}`,
        p.x + (bossWave ? 17 : 13),
        p.y - 12,
        bossWave ? '#fecdd3' : '#fdba74'
      );
    }

    for (const c of stage.pickups || []) {
      const p = this.worldToScreen(c.x, c.y);
      const selected = sel && sel.type === 'pickup' && sel.id === c.id;
      const kind = normalizePickupKind(c.kind);
      if (selected) {
        ctx.strokeStyle = COL.gold;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.x, p.y - 12, 14, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2;
      if (kind === 'medkit') {
        // A white medkit with a red cross, matching the pickup in play.
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(p.x - 9, p.y - 22, 18, 14);
        ctx.strokeRect(p.x - 9, p.y - 22, 18, 14);
        ctx.fillStyle = '#e11d48';
        ctx.fillRect(p.x - 2, p.y - 20, 4, 10);
        ctx.fillRect(p.x - 5, p.y - 17, 10, 4);
        this.drawMarkerLabel(ctx, 'MEDIC', p.x + 14, p.y - 15, '#fecdd3');
      } else if (kind === 'star') {
        // A gold star worth bonus score.
        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        for (let i = 0; i < 10; i++) {
          const r = i % 2 === 0 ? 9 : 4;
          const a = -Math.PI / 2 + (i * Math.PI) / 5;
          const px = p.x + Math.cos(a) * r;
          const py = p.y - 14 + Math.sin(a) * r;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        this.drawMarkerLabel(ctx, 'STAR', p.x + 13, p.y - 15, '#fde68a');
      } else {
        // A little roast chicken on a plate.
        ctx.fillStyle = '#fef3c7';
        ctx.beginPath();
        ctx.ellipse(p.x, p.y - 7, 9, 3, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#d97706';
        ctx.beginPath();
        ctx.ellipse(p.x, p.y - 14, 7, 5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = '#f8fafc';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(p.x - 5, p.y - 18);
        ctx.lineTo(p.x - 9, p.y - 22);
        ctx.moveTo(p.x + 5, p.y - 18);
        ctx.lineTo(p.x + 9, p.y - 22);
        ctx.stroke();
        this.drawMarkerLabel(ctx, 'FOOD', p.x + 13, p.y - 14, '#fcd34d');
      }
    }

    if (sel && sel.type === 'prop') {
      const item = stage.props.find((x) => x.id === sel.id);
      const prop = item && propStore.get(item.propId);
      if (item && prop) {
        const sc = item.scale || 1;
        const sx = (item.x - panX) * zoom;
        const sy = (item.y - STAGE_EDIT_TOP) * zoom;
        const dw = prop.width * sc * zoom;
        const dh = prop.height * sc * zoom;
        ctx.strokeStyle = COL.gold;
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(sx - dw / 2 - 2, sy - dh - 2, dw + 4, dh + 4);
        ctx.setLineDash([]);
      }
    }

    if (this.tool !== 'move' && this.hoverWorld) {
      const hw = this.hoverWorld;
      if (this.tool === 'place-prop' && this.selectedPropId) {
        const prop = propStore.get(this.selectedPropId);
        const src = this.getPropPreviewCanvas(this.selectedPropId);
        if (prop && src) {
          const sc = defaultScaleForProp(prop.id);
          const wx = clamp(hw.x, 0, stage.width);
          const wy = clamp(hw.y, 0, LANE_MAX_Y);
          const sx = (wx - panX) * zoom;
          const sy = (wy - STAGE_EDIT_TOP) * zoom;
          const dw = prop.width * sc * zoom;
          const dh = prop.height * sc * zoom;
          ctx.save();
          ctx.globalAlpha = 0.55;
          if (prop.imageBacked) {
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
          }
          ctx.drawImage(src, 0, 0, src.width, src.height, sx - dw / 2, sy - dh, dw, dh);
          ctx.restore();
        }
      } else {
        const wx = clamp(hw.x, 40, stage.width - 40);
        const wy = clamp(hw.y, LANE_MIN_Y, LANE_MAX_Y);
        const p = this.worldToScreen(wx, wy);
        ctx.strokeStyle = this.tool === 'place-start' ? '#86efac' : COL.orange;
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.arc(p.x, p.y - 12, 10, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    ctx.restore();
    if (this.viewCanvas.texture.refresh) this.viewCanvas.texture.refresh();
    this.redrawOverview();
  }

  drawMarkerLabel(ctx, text, x, y, color) {
    ctx.save();
    ctx.font = 'bold 9px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#0b111d';
    ctx.strokeText(text, x, y + 4);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y + 4);
    ctx.restore();
  }

  redrawOverview() {
    if (!this.overviewCanvas) return;
    const stage = stageStore.stage;
    const ctx = this.overviewCanvas.ctx;
    const W = this.overviewCanvas.width;
    const H = this.overviewCanvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#0b1220';
    ctx.fillRect(0, 0, W, H);
    const mapX = (x) => 4 + (x / stage.width) * (W - 8);
    const mapY = (y) => 4 + (clamp(y, 0, LANE_MAX_Y) / LANE_MAX_Y) * (H - 8);

    ctx.fillStyle = '#1f2937';
    ctx.fillRect(4, 4, W - 8, H - 8);

    for (const p of stage.props || []) {
      ctx.fillStyle = p.solid ? '#fb923c' : '#64748b';
      ctx.fillRect(mapX(p.x) - 1, mapY(p.y) - 1, p.solid ? 3 : 2, p.solid ? 3 : 2);
    }
    for (const w of stage.waves || []) {
      const picked = waveEnemyList(w);
      const bossWave = picked.length > 0 ? waveBossCount(w) > 0 : Boolean(w.boss);
      ctx.fillStyle = bossWave ? '#f43f5e' : '#fb923c';
      ctx.beginPath();
      ctx.arc(mapX(w.x), mapY(w.y), bossWave ? 3 : 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const c of stage.pickups || []) {
      const kind = normalizePickupKind(c.kind);
      ctx.fillStyle =
        kind === 'medkit' ? '#fca5a5' : kind === 'star' ? '#fde047' : '#fbbf24';
      ctx.beginPath();
      ctx.arc(mapX(c.x), mapY(c.y), 2, 0, Math.PI * 2);
      ctx.fill();
    }
    if (stage.start) {
      ctx.fillStyle = '#86efac';
      ctx.beginPath();
      ctx.arc(mapX(stage.start.x), mapY(stage.start.y), 3, 0, Math.PI * 2);
      ctx.fill();
    }

    const vx0 = mapX(this.panX);
    const vx1 = mapX(this.panX + this.viewWorldW);
    ctx.fillStyle = 'rgba(242, 193, 78, 0.16)';
    ctx.fillRect(vx0, 2, Math.max(4, vx1 - vx0), H - 4);
    ctx.strokeStyle = COL.gold;
    ctx.lineWidth = 1;
    ctx.strokeRect(vx0 + 0.5, 2.5, Math.max(4, vx1 - vx0) - 1, H - 5);
    if (this.overviewCanvas.texture.refresh) this.overviewCanvas.texture.refresh();
  }

  // -------------------------------------------------------- pointer input

  markDirty() {
    this.viewDirty = true;
  }

  update(time) {
    if (this.leaving) return;
    const stage = stageStore.stage;
    const animated =
      stage.weather !== 'clear' ||
      (stage.layers || []).some((l) => l.image && isAnimatedLayerImage(l.image));
    if (this.viewDirty || (animated && time - this.lastDraw >= 80)) {
      this.viewDirty = false;
      this.lastDraw = time;
      this.redrawView(time);
    }
  }

  panFromOverview(px) {
    const ov = this.regions.overview;
    const t = clamp((px - ov.x) / ov.w, 0, 1);
    const stageX = t * stageStore.stage.width;
    this.panX = clamp(stageX - this.viewWorldW / 2, 0, this.maxPan);
    this.markDirty();
  }

  hitTestViewport(pointer) {
    const stage = stageStore.stage;
    const p = pointer;

    // Markers first (start and waves).
    const markerDist = (wx, wy) => {
      const s = this.worldToScreen(wx, wy);
      return Math.hypot(p.x - (this.viewBox.x + s.x), p.y - (this.viewBox.y + s.y - 12));
    };
    let bestWave = null;
    let bestWaveD = 18;
    for (const w of stage.waves || []) {
      const d = markerDist(w.x, w.y);
      if (d < bestWaveD) {
        bestWaveD = d;
        bestWave = w;
      }
    }
    if (bestWave) return { type: 'wave', id: bestWave.id };
    let bestPickup = null;
    let bestPickupD = 16;
    for (const c of stage.pickups || []) {
      const d = markerDist(c.x, c.y);
      if (d < bestPickupD) {
        bestPickupD = d;
        bestPickup = c;
      }
    }
    if (bestPickup) return { type: 'pickup', id: bestPickup.id };
    if (stage.start && markerDist(stage.start.x, stage.start.y) < 18) {
      return { type: 'start', id: 'start' };
    }

    const world = this.screenToWorld(pointer.x, pointer.y);
    const props = [...(stage.props || [])].sort((a, b) => b.depth - a.depth);
    const slack = 4 / this.zoom;
    for (const item of props) {
      const prop = propStore.get(item.propId);
      if (!prop) continue;
      const sc = item.scale || 1;
      const halfW = (prop.width * sc) / 2 + slack;
      if (
        world.x >= item.x - halfW &&
        world.x <= item.x + halfW &&
        world.y >= item.y - prop.height * sc - slack &&
        world.y <= item.y + slack
      ) {
        return { type: 'prop', id: item.id };
      }
    }
    return null;
  }

  selectItem(hit) {
    this.selection = hit;
    this.tool = 'move';
    if (hit.type === 'prop') this.tab = 'props';
    else this.tab = 'events';
    haptic('tick');
    this.rebuildPanel();
    this.markDirty();
  }

  placeProp(wx, wy) {
    const prop = propStore.get(this.selectedPropId);
    if (!prop) return;
    this.pushUndo();
    const stage = stageStore.stage;
    const item = {
      id: stageStore.newId('prop'),
      propId: prop.id,
      x: clamp(Math.round(wx), 0, stage.width),
      y: clamp(Math.round(wy), 0, LANE_MAX_Y),
      scale: defaultScaleForProp(prop.id),
      depth: defaultDepthForProp(prop.id),
      solid: false,
      breakable: false,
      drop: 'random',
      health: BREAKABLE.defaultHealth
    };
    stage.props.push(item);
    this.selection = { type: 'prop', id: item.id };
    this.tab = 'props';
    this.tool = 'move';
    haptic('impact');
    this.rebuildPanel();
    this.markDirty();
  }

  placeWave(wx, wy) {
    this.pushUndo();
    const stage = stageStore.stage;
    const wave = {
      id: stageStore.newId('wave'),
      x: clamp(Math.round(wx), 40, stage.width - 40),
      y: clamp(Math.round(wy), LANE_MIN_Y, LANE_MAX_Y),
      count: 1,
      boss: false,
      enemies: []
    };
    stage.waves.push(wave);
    this.selection = { type: 'wave', id: wave.id };
    this.tab = 'events';
    this.tool = 'move';
    this.wavePage = 999;
    this.wavePicker = true;
    this.pickerPage = 0;
    haptic('impact');
    this.rebuildPanel();
    this.markDirty();
  }

  placeStart(wx, wy) {
    this.pushUndo();
    const stage = stageStore.stage;
    stage.start = {
      x: clamp(Math.round(wx), 40, stage.width - 40),
      y: clamp(Math.round(wy), LANE_MIN_Y, LANE_MAX_Y)
    };
    this.selection = { type: 'start', id: 'start' };
    this.tab = 'events';
    this.tool = 'move';
    haptic('impact');
    this.rebuildPanel();
    this.markDirty();
  }

  onScenePointerDown(pointer) {
    if (this.leaving) return;
    if (this.exportOpen) return;
    const ov = this.regions.overview;
    if (this.pointInRect(pointer.x, pointer.y, ov)) {
      this.overviewDrag = { pointerId: pointer.id };
      this.panFromOverview(pointer.x);
      return;
    }
    const vb = this.viewBox;
    if (!this.pointInRect(pointer.x, pointer.y, vb)) return;

    const world = this.screenToWorld(pointer.x, pointer.y);
    if (this.tool === 'place-prop') {
      this.placeProp(world.x, world.y);
      return;
    }
    if (this.tool === 'place-wave') {
      this.placeWave(world.x, world.y);
      return;
    }
    if (this.tool === 'place-start') {
      this.placeStart(world.x, world.y);
      return;
    }
    if (this.tool === 'place-pickup') {
      this.placePickup(this.pickupTool, world.x, world.y);
      return;
    }

    const hit = this.hitTestViewport(pointer);
    if (hit) {
      this.selectItem(hit);
      if (hit.type === 'prop') {
        const item = this.selectedProp();
        if (item) {
          this.drag = {
            pointerId: pointer.id,
            type: 'item',
            offsetX: world.x - item.x,
            offsetY: world.y - item.y
          };
        }
      } else if (hit.type === 'wave') {
        const wave = this.selectedWave();
        if (wave) {
          this.drag = {
            pointerId: pointer.id,
            type: 'item',
            offsetX: world.x - wave.x,
            offsetY: world.y - wave.y
          };
        }
      } else if (hit.type === 'start') {
        const start = stageStore.stage.start;
        this.drag = {
          pointerId: pointer.id,
          type: 'item',
          offsetX: world.x - start.x,
          offsetY: world.y - start.y
        };
      } else if (hit.type === 'pickup') {
        const pickup = this.selectedPickup();
        if (pickup) {
          this.drag = {
            pointerId: pointer.id,
            type: 'item',
            offsetX: world.x - pickup.x,
            offsetY: world.y - pickup.y
          };
        }
      }
      return;
    }

    this.selection = null;
    this.tool = 'move';
    this.drag = {
      pointerId: pointer.id,
      type: 'pan',
      startX: pointer.x,
      startPan: this.panX
    };
    this.rebuildPanel();
    this.markDirty();
  }

  onScenePointerMove(pointer) {
    if (this.leaving) return;
    if (this.overviewDrag && pointer.id === this.overviewDrag.pointerId && pointer.isDown) {
      this.panFromOverview(pointer.x);
      return;
    }

    if (this.drag && pointer.id === this.drag.pointerId && pointer.isDown) {
      if (this.drag.type === 'pan') {
        this.panX = clamp(
          this.drag.startPan - (pointer.x - this.drag.startX) / this.zoom,
          0,
          this.maxPan
        );
        this.markDirty();
        return;
      }
      // The first movement of a drag is the moment to remember the stage, so
      // the whole drag is undone in one step.
      if (!this.drag.undoSaved) {
        this.drag.undoSaved = true;
        this.pushUndo();
      }
      const world = this.screenToWorld(pointer.x, pointer.y);
      const stage = stageStore.stage;
      if (this.selection && this.selection.type === 'prop') {
        const item = this.selectedProp();
        if (!item) return;
        item.x = clamp(Math.round(world.x - this.drag.offsetX), 0, stage.width);
        if (item.solid) {
          item.y = clamp(
            Math.round(world.y - this.drag.offsetY),
            LANE_MIN_Y + 4,
            LANE_MAX_Y - 4
          );
          item.depth = laneDepth(item.y);
        } else {
          item.y = clamp(Math.round(world.y - this.drag.offsetY), 0, LANE_MAX_Y);
        }
        this.markDirty();
      } else if (this.selection && this.selection.type === 'wave') {
        const wave = this.selectedWave();
        if (!wave) return;
        wave.x = clamp(Math.round(world.x - this.drag.offsetX), 40, stage.width - 40);
        wave.y = clamp(Math.round(world.y - this.drag.offsetY), LANE_MIN_Y, LANE_MAX_Y);
        this.markDirty();
      } else if (this.selection && this.selection.type === 'start') {
        stage.start.x = clamp(Math.round(world.x - this.drag.offsetX), 40, stage.width - 40);
        stage.start.y = clamp(Math.round(world.y - this.drag.offsetY), LANE_MIN_Y, LANE_MAX_Y);
        this.markDirty();
      } else if (this.selection && this.selection.type === 'pickup') {
        const pickup = this.selectedPickup();
        if (!pickup) return;
        pickup.x = clamp(Math.round(world.x - this.drag.offsetX), 40, stage.width - 40);
        pickup.y = clamp(Math.round(world.y - this.drag.offsetY), LANE_MIN_Y, LANE_MAX_Y);
        this.markDirty();
      }
      return;
    }

    if (this.tool !== 'move' && this.pointInRect(pointer.x, pointer.y, this.viewBox)) {
      this.hoverWorld = this.screenToWorld(pointer.x, pointer.y);
      this.markDirty();
    } else if (this.hoverWorld) {
      this.hoverWorld = null;
      this.markDirty();
    }
  }

  onScenePointerUp(pointer) {
    if (this.overviewDrag && pointer.id === this.overviewDrag.pointerId) {
      this.overviewDrag = null;
    }
    if (this.drag && pointer.id === this.drag.pointerId) {
      const ended = this.drag;
      this.drag = null;
      if (
        ended.type === 'item' &&
        this.selection &&
        (this.selection.type === 'wave' ||
          this.selection.type === 'start' ||
          this.selection.type === 'pickup')
      ) {
        this.rebuildPanel();
      }
    }
  }
}
