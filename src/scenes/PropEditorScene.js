// Prop editor. Edits the built-in and imported roadside props: a library of
// indexed pixel-art props, a painting canvas with 256-slot palette controls,
// and a PNG import dialog that crops or slices a picture into a new prop or a
// new character sheet stored with the project.

import {
  characterStore,
  FRAME_COUNT,
  PALETTE_SIZE,
  countPaletteColors,
  findFreePaletteSlot,
  hexToRgb,
  rgbToHex
} from '../characters/characterStore.js';
import { ensureCharacterStore } from '../art/characterArt.js';
import { buildBuiltinProps } from '../props/imageProps.js';
import { saveProject } from '../project/projectStore.js';
import { propStore } from '../props/propStore.js';
import { drawPropModel } from '../props/propRenderer.js';
import {
  buildCharacterData,
  buildPropData,
  cellRect
} from '../props/imageImport.js';
import { playSfx } from '../audio/sfx.js';
import { haptic } from '../haptics.js';

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
const PAGE_SIZE = 32;
const PALETTE_PAGES = PALETTE_SIZE / PAGE_SIZE;
const LIB_GAP = 4;
const TOOL_NAMES = ['draw', 'erase', 'fill', 'pick'];

const COL = {
  bg: 0x0b111d,
  panel: 0x131b2b,
  panel2: 0x1a2438,
  canvasBg: 0x0c1320,
  border: 0x2a3650,
  borderLight: 0x3b4a68,
  gold: 0xf2c14e,
  btn: 0x142033,
  btnActive: 0x263654
};

function wrapPropName(name, cellW) {
  const max = Math.max(4, Math.floor((cellW - 4) / 4.4));
  if (name.length <= max) return name;
  const words = name.split(' ');
  if (words.length >= 2) {
    const first = words[0].length > max ? `${words[0].slice(0, max - 1)}.` : words[0];
    const rest = words.slice(1).join(' ');
    return `${first}\n${rest.length > max ? `${rest.slice(0, max - 1)}.` : rest}`;
  }
  return `${name.slice(0, max - 1)}.`;
}

export class PropEditorScene extends Phaser.Scene {
  constructor() {
    super('PropEditor');
  }

  init() {
    if (!propStore.ready) propStore.init(buildBuiltinProps());
    if (!characterStore.ready) {
      ensureCharacterStore();
    }
    const ids = propStore.editableIds();
    if (this.selectedPropId === undefined || ids.indexOf(this.selectedPropId) < 0) {
      this.selectedPropId = ids[0];
    }
    if (this.tool === undefined) this.tool = 'draw';
    if (this.brush === undefined) this.brush = 1;
    if (this.page === undefined) this.page = 0;
    if (this.selectedSlot === undefined) this.selectedSlot = 1;
    if (this.libraryPage === undefined) this.libraryPage = 0;
  }

  create() {
    this.leaving = false;
    this.destroyed = false;
    this.root = null;
    this.modalRoot = null;
    this.ui = {};
    this.uiTextures = [];
    this.activeSlider = null;
    this.activeSliderPointer = null;
    this.paintPointer = null;
    this.lastPaint = null;
    this.canvasRect = null;
    this.importState = null;
    this.importDrag = null;
    this.importInput = null;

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
    this.input.off('pointerdown', this.onScenePointerDown, this);
    this.input.off('pointermove', this.onScenePointerMove, this);
    this.input.off('pointerup', this.onScenePointerUp, this);
    this.input.off('pointerupoutside', this.onScenePointerUp, this);
    this.input.keyboard.off('keydown-ESC', this.onEscape, this);
    this.scale.off('resize', this.onResize, this);
    if (this.importInput && this.importInput.parentNode) {
      this.importInput.parentNode.removeChild(this.importInput);
    }
    this.importInput = null;
    this.destroyRoot();
    this.removeUiTextures();
  }

  onResize() {
    if (this.leaving) return;
    this.cameras.resize(this.scale.width, this.scale.height);
    this.stopInteraction();
    this.buildUI();
  }

  onEscape() {
    if (this.importState) {
      this.cancelImport();
      return;
    }
    this.finishEditor();
  }

  finishEditor() {
    if (this.leaving) return;
    this.leaving = true;
    this.stopInteraction();
    haptic('tick');
    saveProject();
    this.registry.set('waveTest', null);
    this.scene.start('Brawl');
  }

  // ---------------------------------------------------------------- UI setup

  destroyRoot() {
    if (this.root) {
      this.root.removeAll(true);
      this.root.destroy();
      this.root = null;
    }
    if (this.modalRoot) {
      this.modalRoot.removeAll(true);
      this.modalRoot.destroy();
      this.modalRoot = null;
    }
  }

  removeUiTextures() {
    for (const key of this.uiTextures) {
      if (this.textures.exists(key)) this.textures.remove(key);
    }
    this.uiTextures = [];
  }

  createEditorCanvas(key, width, height) {
    if (this.textures.exists(key)) this.textures.remove(key);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, width);
    canvas.height = Math.max(1, height);
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    const texture = this.textures.addCanvas(key, canvas);
    if (!this.uiTextures.includes(key)) this.uiTextures.push(key);
    return { key, canvas, ctx, texture, width: canvas.width, height: canvas.height };
  }

  stopInteraction() {
    this.activeSlider = null;
    this.activeSliderPointer = null;
    this.paintPointer = null;
    this.lastPaint = null;
    this.importDrag = null;
  }

  makeText(x, y, value, style) {
    return this.add
      .text(x, y, value, { fontFamily: FONT, ...style })
      .setResolution(2);
  }

  addPanel(x, y, w, h, fill = COL.panel, stroke = COL.border, container = this.root) {
    const rect = this.add
      .rectangle(x + w / 2, y + h / 2, w, h, fill, 1)
      .setStrokeStyle(1, stroke, 1);
    container.add(rect);
    return rect;
  }

  addButton(x, y, w, h, label, onClick, fontSize = 11, container = this.root) {
    const rect = this.add
      .rectangle(x + w / 2, y + h / 2, w, h, COL.btn, 1)
      .setStrokeStyle(1, COL.border, 1);
    rect.setInteractive(
      new Phaser.Geom.Rectangle(0, 0, w, h),
      Phaser.Geom.Rectangle.Contains
    );
    rect.on('pointerdown', (pointer, lx, ly, event) => {
      if (event && event.stopPropagation) event.stopPropagation();
      playSfx('click');
      onClick();
    });
    const text = this.makeText(x + w / 2, y + h / 2, label, {
      fontStyle: 'bold',
      fontSize: `${fontSize}px`,
      color: '#cbd5e1'
    }).setOrigin(0.5);
    container.add([rect, text]);
    return { rect, text, x, y, w, h };
  }

  styleButton(btn, active, activeStroke = COL.gold) {
    if (!btn) return;
    btn.rect.setFillStyle(active ? COL.btnActive : COL.btn, 1);
    btn.rect.setStrokeStyle(active ? 2 : 1, active ? activeStroke : COL.border, 1);
    btn.text.setColor(active ? '#fde68a' : '#cbd5e1');
  }

  pointInRect(x, y, r) {
    return x >= r.x && y >= r.y && x <= r.x + r.w && y <= r.y + r.h;
  }

  computeRegions(w, h) {
    const topH = 44;
    const margin = 6;
    const gap = 6;

    this.regions = { top: { x: 0, y: 0, w, h: topH } };

    if (w >= 640 && w > h * 1.1) {
      const bodyY = topH + gap;
      const bodyH = h - bodyY - margin;
      const leftW = Phaser.Math.Clamp(Math.floor(w * 0.19), 136, 224);
      const rightW = Phaser.Math.Clamp(Math.floor(w * 0.25), 190, 272);
      const centerX = margin + leftW + gap;
      const centerW = w - rightW - centerX - gap - margin;

      this.regions.wide = true;
      this.regions.left = { x: margin, y: bodyY, w: leftW, h: bodyH };
      this.regions.tools = { x: centerX, y: bodyY, w: centerW, h: 38 };
      this.regions.center = {
        x: centerX,
        y: bodyY + 44,
        w: centerW,
        h: Math.max(100, bodyH - 44)
      };
      this.regions.right = { x: w - margin - rightW, y: bodyY, w: rightW, h: bodyH };
    } else {
      const libH = Phaser.Math.Clamp(Math.round(h * 0.15), 96, 118);
      const libY = topH + gap;
      const toolsH = 38;
      const toolsY = libY + libH + gap;
      const paletteH = Phaser.Math.Clamp(Math.round(h * 0.215), 154, 184);
      const paletteY = h - paletteH - margin;
      const canvasY = toolsY + toolsH + gap;
      const canvasH = Math.max(100, paletteY - gap - canvasY);

      this.regions.wide = false;
      this.regions.libraryRow = { x: margin, y: libY, w: w - margin * 2, h: libH };
      this.regions.tools = { x: margin, y: toolsY, w: w - margin * 2, h: toolsH };
      this.regions.center = { x: margin, y: canvasY, w: w - margin * 2, h: canvasH };
      this.regions.right = { x: margin, y: paletteY, w: w - margin * 2, h: paletteH };
    }
  }

  buildUI() {
    this.stopInteraction();
    this.destroyRoot();
    this.removeUiTextures();

    this.root = this.add.container(0, 0).setDepth(10);
    this.modalRoot = null;
    this.ui = {
      swatches: {},
      sliders: [],
      toolButtons: {},
      selectedThumb: null,
      importOverlay: null,
      importReadout: null
    };
    this.canvasRect = null;

    const w = this.scale.width;
    const h = this.scale.height;
    this.computeRegions(w, h);

    const bg = this.add.rectangle(0, 0, w, h, COL.bg, 1).setOrigin(0, 0);
    this.root.add(bg);

    this.buildTopBar();
    this.buildLibrary();
    this.buildTools();
    this.buildMainView();
    this.buildPalette();

    if (this.importState) {
      this.modalRoot = this.add.container(0, 0).setDepth(50);
      this.buildImportModal();
    }
  }

  // --------------------------------------------------------------- top bar

  buildTopBar() {
    const w = this.scale.width;
    const topH = this.regions.top.h;

    this.root.add(this.add.rectangle(0, 0, w, topH, 0x101827, 1).setOrigin(0, 0));
    this.root.add(this.add.rectangle(0, topH - 2, w, 2, COL.gold, 0.9).setOrigin(0, 0));

    const back = this.addButton(6, 6, 54, 32, 'BACK', () => this.finishEditor(), 11);
    back.rect.setStrokeStyle(2, COL.gold, 0.9);
    back.text.setColor('#fde68a');
    this.ui.backBtn = back;

    const title = this.makeText(66, topH / 2, 'PROP EDITOR', {
      fontStyle: 'bold',
      fontSize: '12px',
      color: '#fde68a'
    }).setOrigin(0, 0.5);
    this.root.add(title);

    const importW = 88;
    const importX = w - 6 - importW;
    const importBtn = this.addButton(importX, 6, importW, 32, 'IMPORT PNG', () => this.openFilePicker(), 10);
    importBtn.rect.setStrokeStyle(2, COL.gold, 0.9);
    importBtn.text.setColor('#fde68a');
    this.ui.importBtn = importBtn;

    if (w >= 760) {
      const info = this.makeText(
        importX - 10,
        topH / 2,
        `${propStore.editableIds().length} PROPS | 256-COLOR PALETTE`,
        { fontStyle: 'bold', fontSize: '10px', color: '#94a3b8' }
      ).setOrigin(1, 0.5);
      this.root.add(info);
    }
  }

  // ---------------------------------------------------------------- library

  buildLibrary() {
    const wide = this.regions.wide;
    const box = wide ? this.regions.left : this.regions.libraryRow;
    this.addPanel(box.x, box.y, box.w, box.h);
    const pad = 7;
    const innerX = box.x + pad;
    const innerY = box.y + pad;
    const innerW = box.w - pad * 2;
    const innerH = box.h - pad * 2;
    const headerH = 18;

    const ids = propStore.editableIds();
    const cols = wide
      ? Math.max(1, Math.min(2, Math.floor((innerW + LIB_GAP) / 56)))
      : Math.max(2, Math.min(6, Math.floor((innerW + LIB_GAP) / 62)));

    let rows;
    let cellH;
    let cellW;
    if (wide) {
      rows = Math.max(1, Math.floor((innerH - headerH - 2 + LIB_GAP) / (64 + LIB_GAP)));
      cellH = Math.max(34, Math.min(66, Math.floor((innerH - headerH - 2 - LIB_GAP * (rows - 1)) / rows)));
      cellW = Math.max(28, Math.floor((innerW - LIB_GAP * (cols - 1)) / cols));
    } else {
      rows = 1;
      cellH = Math.max(44, Math.min(66, innerH - headerH - 2));
      cellW = Math.max(28, Math.floor((innerW - LIB_GAP * (cols - 1)) / cols));
    }
    const pageSize = Math.max(1, cols * rows);
    this.libraryPageSize = pageSize;
    const pageCount = Math.max(1, Math.ceil(ids.length / pageSize));
    if (this.libraryPage >= pageCount) this.libraryPage = pageCount - 1;
    if (this.libraryPage < 0) this.libraryPage = 0;

    const countText = this.makeText(innerX, innerY + headerH / 2, `LIBRARY ${ids.length}`, {
      fontStyle: 'bold',
      fontSize: '10px',
      color: '#fde68a'
    }).setOrigin(0, 0.5);
    this.root.add(countText);

    if (pageCount > 1) {
      const navW = 20;
      const labelW = 32;
      const nextX = innerX + innerW - navW;
      const labelX = nextX - 3 - labelW;
      const prevX = labelX - 3 - navW;
      const prevBtn = this.addButton(prevX, innerY, navW, headerH, '<', () => this.changeLibraryPage(-1), 10, this.root);
      const nextBtn = this.addButton(nextX, innerY, navW, headerH, '>', () => this.changeLibraryPage(1), 10, this.root);
      this.styleButton(prevBtn, false);
      this.styleButton(nextBtn, false);
      const pageText = this.makeText(labelX + labelW / 2, innerY + headerH / 2, `${this.libraryPage + 1}/${pageCount}`, {
        fontStyle: 'bold',
        fontSize: '9px',
        color: '#94a3b8'
      }).setOrigin(0.5);
      this.root.add(pageText);
    }

    const gridY = wide
      ? innerY + headerH + 2
      : innerY + headerH + Math.max(2, Math.floor((innerH - headerH - cellH) / 2));
    const start = this.libraryPage * pageSize;
    const pageIds = ids.slice(start, start + pageSize);
    const labelH = 16;
    const gap = LIB_GAP;

    for (let i = 0; i < pageIds.length; i++) {
      const id = pageIds[i];
      const prop = propStore.get(id);
      if (!prop) continue;
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = innerX + col * (cellW + gap);
      const y = gridY + row * (cellH + gap);
      const selected = id === this.selectedPropId;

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
        this.selectProp(id);
      });
      this.root.add(cell);

      const tex = this.createEditorCanvas(`propui-thumb-${i}`, prop.width, prop.height);
      drawPropModel(tex.ctx, prop, 0, 0, prop.width, prop.height, 1);
      if (tex.texture.refresh) tex.texture.refresh();

      const maxThumbW = Math.max(8, cellW - 8);
      const maxThumbH = Math.max(10, cellH - labelH - 4);
      const fit = Math.min(maxThumbW / prop.width, maxThumbH / prop.height);
      const dw = Math.max(4, prop.width * fit);
      const dh = Math.max(4, prop.height * fit);
      const img = this.add
        .image(x + cellW / 2, y + 3 + maxThumbH / 2, tex.key)
        .setDisplaySize(dw, dh);
      this.root.add(img);

      const label = this.makeText(
        x + cellW / 2,
        y + cellH - 2,
        wrapPropName(prop.name, cellW),
        {
          fontStyle: 'bold',
          fontSize: '7px',
          color: selected ? '#fde68a' : '#94a3b8',
          align: 'center',
          lineSpacing: 0
        }
      ).setOrigin(0.5, 1);
      this.root.add(label);

      if (selected) this.ui.selectedThumb = { propId: id, tex };
    }
  }

  changeLibraryPage(delta) {
    this.libraryPage += delta;
    this.stopInteraction();
    this.buildUI();
  }

  selectProp(id) {
    const chosen = propStore.get(id);
    if (!chosen || chosen.imageBacked || id === this.selectedPropId) return;
    playSfx('click');
    this.selectedPropId = id;
    this.page = 0;
    this.selectedSlot = 1;
    const prop = this.activeProp();
    if (prop && prop.palette[1] === null) {
      prop.palette[1] = this.firstPaletteHex(prop) || '#ffffff';
    }
    this.stopInteraction();
    haptic('tick');
    this.buildUI();
  }

  // ------------------------------------------------------------------ tools

  buildTools() {
    const region = this.regions.tools;
    const h = 32;
    const y = region.y + Math.floor((region.h - h) / 2);
    const brushW = 26;
    const fixed = 9 + 8 + 6 + brushW * 3;
    const toolW = Phaser.Math.Clamp(Math.floor((region.w - fixed) / 4), 28, 60);
    const toolFont = toolW < 36 ? 8 : 10;
    let x = region.x;

    for (const name of TOOL_NAMES) {
      const label = name === 'draw' ? 'PEN' : name === 'pick' ? 'PICK' : name.toUpperCase();
      const btn = this.addButton(x, y, toolW, h, label, () => this.setTool(name), toolFont);
      this.ui.toolButtons[name] = btn;
      x += toolW + 3;
    }

    x += 5;
    for (const size of [1, 2, 4]) {
      const btn = this.addButton(
        x,
        y,
        brushW,
        h,
        `${size}px`,
        () => this.setBrush(size),
        8
      );
      this.ui.toolButtons[`brush${size}`] = btn;
      x += brushW + 3;
    }

    this.refreshToolStyles();
  }

  refreshToolStyles() {
    if (!this.ui.toolButtons) return;
    for (const name of TOOL_NAMES) {
      this.styleButton(this.ui.toolButtons[name], this.tool === name);
    }
    for (const size of [1, 2, 4]) {
      this.styleButton(this.ui.toolButtons[`brush${size}`], this.brush === size);
    }
  }

  setTool(name) {
    this.tool = name;
    this.refreshToolStyles();
    haptic('tick');
  }

  setBrush(size) {
    this.brush = size;
    this.refreshToolStyles();
    haptic('tick');
  }

  // -------------------------------------------------------------- main view

  buildMainView() {
    const region = this.regions.center;
    this.addPanel(region.x, region.y, region.w, region.h, COL.canvasBg, COL.border);
    const prop = this.activeProp();
    if (!prop) {
      const msg = this.makeText(
        region.x + region.w / 2,
        region.y + region.h / 2,
        'NO EDITABLE PIXEL PROPS\nTAP IMPORT PNG TO ADD ONE\n\nHOUSES & PROPS ARE IN STAGE EDITOR',
        {
          fontStyle: 'bold',
          fontSize: '11px',
          color: '#94a3b8',
          align: 'center',
          lineSpacing: 3
        }
      ).setOrigin(0.5);
      this.root.add(msg);
      return;
    }

    const availW = region.w - 8;
    const availH = region.h - 8;
    let zoom = Math.min(availW / prop.width, availH / prop.height, 10);
    if (zoom >= 1) zoom = Math.floor(zoom);
    zoom = Math.max(0.25, zoom);
    const w = Math.max(1, Math.round(prop.width * zoom));
    const h = Math.max(1, Math.round(prop.height * zoom));
    const x = Math.round(region.x + (region.w - w) / 2);
    const y = Math.round(region.y + (region.h - h) / 2);

    const view = this.createEditorCanvas('propui-view', w, h);
    this.ui.view = view;
    const img = this.add.image(x, y, 'propui-view').setOrigin(0, 0);
    this.root.add(img);
    this.ui.viewImage = img;

    const border = this.add
      .rectangle(x - 2, y - 2, w + 4, h + 4, 0x000000, 0)
      .setOrigin(0, 0)
      .setStrokeStyle(2, COL.borderLight, 1);
    this.root.add(border);

    this.canvasRect = { x, y, w, h, zoom };
    this.redrawPixelView();
  }

  redrawPixelView() {
    if (!this.ui.view || !this.canvasRect) return;
    const prop = this.activeProp();
    if (!prop) return;
    const { ctx, width, height, texture } = this.ui.view;
    const c = 8;
    for (let y = 0; y < height; y += c) {
      for (let x = 0; x < width; x += c) {
        ctx.fillStyle = (x / c + y / c) % 2 === 0 ? '#172033' : '#111827';
        ctx.fillRect(x, y, Math.min(c, width - x), Math.min(c, height - y));
      }
    }
    drawPropModel(ctx, prop, 0, 0, width, height, 1);

    const stepX = width / prop.width;
    const stepY = height / prop.height;
    if (stepX >= 3 && stepY >= 3) {
      ctx.strokeStyle = 'rgba(255,255,255,0.075)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let gx = 0; gx <= prop.width; gx++) {
        const px = Math.round(gx * stepX) + 0.5;
        ctx.moveTo(px, 0);
        ctx.lineTo(px, height);
      }
      for (let gy = 0; gy <= prop.height; gy++) {
        const py = Math.round(gy * stepY) + 0.5;
        ctx.moveTo(0, py);
        ctx.lineTo(width, py);
      }
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(242,193,78,0.6)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, width - 2, height - 2);
    if (texture.refresh) texture.refresh();
  }

  refreshSelectedThumb() {
    const t = this.ui.selectedThumb;
    if (!t) return;
    const prop = this.activeProp();
    if (!prop || t.propId !== this.selectedPropId) return;
    t.tex.ctx.clearRect(0, 0, t.tex.width, t.tex.height);
    drawPropModel(t.tex.ctx, prop, 0, 0, t.tex.width, t.tex.height, 1);
    if (t.tex.texture.refresh) t.tex.texture.refresh();
  }

  // ---------------------------------------------------------------- palette

  activeProp() {
    return propStore.get(this.selectedPropId);
  }

  firstPaletteHex(model) {
    for (let i = 1; i < PALETTE_SIZE; i++) {
      if (model.palette[i] !== null) return model.palette[i];
    }
    return null;
  }

  currentSelectedHex() {
    if (this.selectedSlot === 0) return null;
    const prop = this.activeProp();
    return prop ? prop.palette[this.selectedSlot] : null;
  }

  buildPalette() {
    const r = this.regions.right;
    this.addPanel(r.x, r.y, r.w, r.h);
    const prop = this.activeProp();
    if (!prop) return;
    const pad = r.w >= 290 ? 8 : 7;
    const headerH = 22;
    const hx = r.x + pad;
    const hy = r.y + pad;

    this.ui.paletteCountText = this.makeText(
      hx,
      hy + headerH / 2,
      `PALETTE ${countPaletteColors(prop)}/256`,
      { fontStyle: 'bold', fontSize: '11px', color: '#fde68a' }
    ).setOrigin(0, 0.5);
    this.root.add(this.ui.paletteCountText);

    const navW = 24;
    const pageLabelW = 38;
    const nextX = r.x + r.w - pad - navW;
    const pageX = nextX - 4 - pageLabelW;
    const prevX = pageX - 4 - navW;

    const prevBtn = this.addButton(prevX, hy, navW, headerH, '<', () => this.changePage(-1), 11);
    const nextBtn = this.addButton(nextX, hy, navW, headerH, '>', () => this.changePage(1), 11);
    this.styleButton(prevBtn, false);
    this.styleButton(nextBtn, false);
    const pageText = this.makeText(pageX + pageLabelW / 2, hy + headerH / 2, `${this.page + 1}/${PALETTE_PAGES}`, {
      fontStyle: 'bold',
      fontSize: '10px',
      color: '#94a3b8'
    }).setOrigin(0.5);
    this.root.add(pageText);

    const contentY = hy + headerH + 2;
    const contentH = Math.max(40, r.y + r.h - pad - contentY);
    const sideBySide = r.w >= 290;
    const cols = 8;
    const rows = 4;
    const sg = 4;

    let cell;
    let gridX;
    let gridY;
    let gridW;
    let gridH;
    let colorX;
    let colorY;
    let colorW;
    let colorH;

    if (sideBySide) {
      const gridAreaW = Math.min(236, Math.floor((r.w - pad * 3) * 0.61));
      cell = Math.max(
        13,
        Math.min(
          26,
          Math.floor((gridAreaW - sg * (cols - 1)) / cols),
          Math.floor((contentH - sg * (rows - 1)) / rows)
        )
      );
      gridW = cols * cell + sg * (cols - 1);
      gridH = rows * cell + sg * (rows - 1);
      gridX = hx + Math.floor((gridAreaW - gridW) / 2);
      gridY = contentY + Math.floor((contentH - gridH) / 2);
      colorX = hx + gridAreaW + pad;
      colorY = contentY;
      colorW = Math.max(60, r.x + r.w - pad - colorX);
      colorH = contentH;
    } else {
      const gridAreaW = r.w - pad * 2;
      const gridAreaH = Math.min(120, Math.floor(contentH * 0.48));
      cell = Math.max(
        12,
        Math.min(
          26,
          Math.floor((gridAreaW - sg * (cols - 1)) / cols),
          Math.floor((gridAreaH - sg * (rows - 1)) / rows)
        )
      );
      gridW = cols * cell + sg * (cols - 1);
      gridH = rows * cell + sg * (rows - 1);
      gridX = hx + Math.floor((gridAreaW - gridW) / 2);
      gridY = contentY + Math.max(0, Math.floor((gridAreaH - gridH) / 2));
      colorX = hx;
      colorY = contentY + Math.max(gridAreaH, gridH) + 6;
      colorW = r.w - pad * 2;
      colorH = Math.max(46, r.y + r.h - pad - colorY);
    }

    this.ui.swatches = {};
    for (let i = 0; i < PAGE_SIZE; i++) {
      const slot = this.page * PAGE_SIZE + i;
      if (slot >= PALETTE_SIZE) break;
      const cx = gridX + (i % cols) * (cell + sg);
      const cy = gridY + Math.floor(i / cols) * (cell + sg);
      const hex = slot === 0 ? null : prop.palette[slot];
      const fillColor = slot === 0
        ? 0x1f2937
        : hex !== null
          ? parseInt(hex.slice(1), 16)
          : 0x0d1524;

      const rect = this.add
        .rectangle(cx + cell / 2, cy + cell / 2, cell, cell, fillColor, 1)
        .setStrokeStyle(1, COL.border, 1);
      rect.setInteractive(
        new Phaser.Geom.Rectangle(0, 0, cell, cell),
        Phaser.Geom.Rectangle.Contains
      );
      rect.on('pointerdown', (pointer, lx, ly, event) => {
        if (event && event.stopPropagation) event.stopPropagation();
        this.selectSlot(slot);
      });
      this.root.add(rect);

      let label = null;
      if (slot === 0 || hex === null) {
        label = this.makeText(
          cx + cell / 2,
          cy + cell / 2,
          slot === 0 ? '0' : '+',
          {
            fontStyle: 'bold',
            fontSize: `${Math.max(9, Math.min(12, cell - 8))}px`,
            color: slot === 0 ? '#cbd5e1' : '#475569'
          }
        ).setOrigin(0.5);
        this.root.add(label);
      }

      this.ui.swatches[slot] = { rect, label, cx, cy, cell };
    }

    const row1H = Phaser.Math.Clamp(Math.floor(colorH * 0.24), 24, 34);
    const bottomH = Phaser.Math.Clamp(Math.floor(colorH * 0.2), 22, 30);
    let sliderH = Math.floor((colorH - row1H - bottomH - 10) / 3);
    sliderH = Phaser.Math.Clamp(sliderH, 15, 26);

    const swSize = Math.max(16, row1H - 4);
    this.ui.colorPreview = this.add
      .rectangle(colorX + swSize / 2, colorY + swSize / 2, swSize, swSize, 0x1f2937, 1)
      .setStrokeStyle(2, COL.borderLight, 1);
    this.root.add(this.ui.colorPreview);

    this.ui.colorSlotText = this.makeText(
      colorX + swSize + 7,
      colorY + 1,
      `SLOT ${this.selectedSlot}`,
      { fontStyle: 'bold', fontSize: '11px', color: '#e5e7eb' }
    );
    this.ui.hexText = this.makeText(
      colorX + swSize + 7,
      colorY + Math.min(18, Math.max(13, swSize - 12)),
      '#ffffff',
      { fontStyle: 'bold', fontSize: '10px', color: '#94a3b8' }
    );
    this.root.add([this.ui.colorSlotText, this.ui.hexText]);

    const channels = [
      { label: 'R', color: 0xef4444 },
      { label: 'G', color: 0x22c55e },
      { label: 'B', color: 0x3b82f6 }
    ];
    const trackX = colorX + 15;
    const trackW = Math.max(24, colorW - 15 - 2);
    const trackH = Math.min(10, Math.max(6, sliderH - 11));

    for (let ch = 0; ch < 3; ch++) {
      const y = colorY + row1H + 4 + ch * sliderH;
      const cy = y + sliderH / 2;

      const chLabel = this.makeText(colorX, cy, channels[ch].label, {
        fontStyle: 'bold',
        fontSize: '10px',
        color: '#94a3b8'
      }).setOrigin(0, 0.5);
      this.root.add(chLabel);

      const track = this.add
        .rectangle(trackX, cy, trackW, trackH, 0x0b1320, 1)
        .setOrigin(0, 0.5)
        .setStrokeStyle(1, COL.border, 1);
      const fillBar = this.add
        .rectangle(trackX, cy, trackW, Math.max(2, trackH - 4), channels[ch].color, 0.85)
        .setOrigin(0, 0.5);
      const knob = this.add
        .circle(trackX + trackW / 2, cy, 8, 0xfef3c7, 1)
        .setStrokeStyle(2, 0x0b0f19, 1);
      this.root.add([track, fillBar, knob]);

      const hit = this.add
        .rectangle(trackX + trackW / 2, cy, trackW + 6, sliderH, 0x000000, 0.001);
      hit.setInteractive(
        new Phaser.Geom.Rectangle(0, 0, trackW + 6, sliderH),
        Phaser.Geom.Rectangle.Contains
      );
      hit.on('pointerdown', (pointer, lx, ly, event) => {
        if (event && event.stopPropagation) event.stopPropagation();
        this.onSliderDown(ch, pointer);
      });
      this.root.add(hit);

      this.ui.sliders.push({
        x0: trackX,
        trackW,
        y: cy,
        fillBar,
        knob,
        value: 128
      });
    }

    const bottomY = colorY + colorH - bottomH;
    this.ui.newColorBtn = this.addButton(
      colorX,
      bottomY,
      Math.min(140, colorW),
      bottomH,
      '+ NEW COLOR',
      () => this.addNewColor(),
      10
    );

    this.refreshPaletteSelection();
  }

  refreshPaletteSelection() {
    const prop = this.activeProp();
    if (!prop) return;
    const sel = this.selectedSlot;
    const hex = sel > 0 ? prop.palette[sel] : null;
    const rgb = hex ? hexToRgb(hex) || [255, 255, 255] : [128, 128, 128];

    if (this.ui.swatches) {
      for (const key of Object.keys(this.ui.swatches)) {
        const slot = Number(key);
        const sw = this.ui.swatches[key];
        const active = slot === sel;
        sw.rect.setStrokeStyle(active ? 3 : 1, active ? COL.gold : COL.border, 1);

        const slotHex = slot === 0 ? null : prop.palette[slot];
        const fill = slot === 0
          ? 0x1f2937
          : slotHex !== null
            ? parseInt(slotHex.slice(1), 16)
            : 0x0d1524;
        sw.rect.setFillStyle(fill, 1);

        if (sw.label) {
          if (slot === 0 || slotHex === null) {
            sw.label.setText(slot === 0 ? '0' : '+');
            sw.label.setVisible(true);
          } else {
            sw.label.setVisible(false);
          }
        }
      }
    }

    if (this.ui.paletteCountText) {
      this.ui.paletteCountText.setText(`PALETTE ${countPaletteColors(prop)}/256`);
    }

    if (this.ui.colorPreview) {
      const pvFill = sel === 0 || hex === null
        ? 0x1f2937
        : parseInt(hex.slice(1), 16);
      this.ui.colorPreview.setFillStyle(pvFill, 1);
    }

    if (this.ui.colorSlotText) {
      this.ui.colorSlotText.setText(sel === 0 ? 'SLOT 0 | CLEAR' : `SLOT ${sel}`);
    }
    if (this.ui.hexText) {
      this.ui.hexText.setText(sel === 0 ? 'TRANSPARENT' : hex ? hex.toUpperCase() : 'EMPTY');
    }

    if (this.ui.sliders) {
      for (let ch = 0; ch < this.ui.sliders.length; ch++) {
        const slider = this.ui.sliders[ch];
        const disabled = sel === 0;
        slider.value = rgb[ch];
        const x = slider.x0 + slider.trackW * (rgb[ch] / 255);
        slider.knob.setPosition(x, slider.y);
        slider.fillBar.displayWidth = Math.max(1, slider.trackW * (rgb[ch] / 255));
        slider.knob.setAlpha(disabled ? 0.35 : 1);
        slider.fillBar.setAlpha(disabled ? 0.25 : 0.85);
      }
    }
  }

  selectSlot(slot) {
    if (slot < 0 || slot >= PALETTE_SIZE) return;
    const prop = this.activeProp();
    if (!prop) return;
    const fillHex = this.currentSelectedHex() || this.firstPaletteHex(prop) || '#ffffff';
    this.selectedSlot = slot;
    if (slot > 0 && prop.palette[slot] === null) {
      prop.palette[slot] = fillHex;
    }
    this.refreshPaletteSelection();
    haptic('tick');
  }

  onSliderDown(ch, pointer) {
    if (this.selectedSlot === 0) return;
    const slider = this.ui.sliders && this.ui.sliders[ch];
    if (!slider) return;
    this.activeSlider = ch;
    this.activeSliderPointer = pointer.id;
    this.updateSliderFromPointer(pointer);
  }

  updateSliderFromPointer(pointer) {
    if (this.activeSlider === null) return;
    const ch = this.activeSlider;
    const slider = this.ui.sliders && this.ui.sliders[ch];
    if (!slider) return;
    const prop = this.activeProp();
    if (!prop) return;
    const slot = this.selectedSlot;
    if (slot === 0) return;

    const rgb = hexToRgb(prop.palette[slot] || '#ffffff') || [255, 255, 255];
    const t = Phaser.Math.Clamp((pointer.x - slider.x0) / slider.trackW, 0, 1);
    rgb[ch] = Math.round(t * 255);
    prop.palette[slot] = rgbToHex(rgb[0], rgb[1], rgb[2]);

    this.refreshPaletteSelection();
    this.redrawPixelView();
    this.refreshSelectedThumb();
  }

  addNewColor() {
    const prop = this.activeProp();
    if (!prop) return;
    const free = findFreePaletteSlot(prop);
    if (free < 0) {
      this.showToast('PALETTE FULL (256)');
      return;
    }
    const hex = this.currentSelectedHex() || this.firstPaletteHex(prop) || '#ffffff';
    prop.palette[free] = hex;
    this.selectedSlot = free;
    this.page = Math.floor(free / PAGE_SIZE);
    this.stopInteraction();
    haptic('tick');
    this.buildUI();
  }

  changePage(delta) {
    const next = Phaser.Math.Clamp(this.page + delta, 0, PALETTE_PAGES - 1);
    if (next === this.page) return;
    this.page = next;
    const prop = this.activeProp();
    if (!prop) return;
    const first = next === 0 ? 1 : next * PAGE_SIZE;
    this.selectedSlot = first;
    if (prop.palette[first] === null) {
      prop.palette[first] = this.firstPaletteHex(prop) || '#ffffff';
    }
    this.stopInteraction();
    haptic('tick');
    this.buildUI();
  }

  // ---------------------------------------------------------- pixel editing

  applyBrushAt(px, py, index) {
    const prop = this.activeProp();
    if (!prop) return false;
    const brush = this.brush;
    const off = Math.floor((brush - 1) / 2);
    let changed = false;

    for (let oy = 0; oy < brush; oy++) {
      for (let ox = 0; ox < brush; ox++) {
        const fx = px - off + ox;
        const fy = py - off + oy;
        if (fx < 0 || fx >= prop.width || fy < 0 || fy >= prop.height) continue;
        const i = fy * prop.width + fx;
        if (prop.pixels[i] !== index) {
          prop.pixels[i] = index;
          changed = true;
        }
      }
    }
    return changed;
  }

  drawPixelLine(x0, y0, x1, y1, index) {
    let changed = false;
    let x = x0;
    let y = y0;
    const dx = Math.abs(x1 - x0);
    const sx = x0 < x1 ? 1 : -1;
    const dy = -Math.abs(y1 - y0);
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;

    for (;;) {
      if (this.applyBrushAt(x, y, index)) changed = true;
      if (x === x1 && y === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        x += sx;
      }
      if (e2 <= dx) {
        err += dx;
        y += sy;
      }
    }
    return changed;
  }

  floodFill(px, py, index) {
    const prop = this.activeProp();
    if (!prop) return false;
    if (px < 0 || px >= prop.width || py < 0 || py >= prop.height) return false;
    const start = py * prop.width + px;
    const target = prop.pixels[start];
    if (target === index) return false;

    const seen = new Uint8Array(prop.width * prop.height);
    const stack = [px, py];
    let changed = false;

    while (stack.length > 0) {
      const y = stack.pop();
      const x = stack.pop();
      if (x < 0 || x >= prop.width || y < 0 || y >= prop.height) continue;
      const key = y * prop.width + x;
      if (seen[key]) continue;
      seen[key] = 1;
      if (prop.pixels[key] !== target) continue;
      prop.pixels[key] = index;
      changed = true;
      stack.push(x + 1, y, x - 1, y, x, y + 1, x, y - 1);
    }
    return changed;
  }

  afterPixelEdit(changed) {
    if (!changed) return;
    this.redrawPixelView();
    this.refreshSelectedThumb();
  }

  paintIndexForTool() {
    if (this.tool === 'erase') return 0;
    return this.selectedSlot;
  }

  canvasPixelAt(pointer) {
    const c = this.canvasRect;
    const prop = this.activeProp();
    const scaleX = c.w / prop.width;
    const scaleY = c.h / prop.height;
    const px = Math.floor((pointer.x - c.x) / scaleX);
    const py = Math.floor((pointer.y - c.y) / scaleY);
    return {
      x: Phaser.Math.Clamp(px, 0, prop.width - 1),
      y: Phaser.Math.Clamp(py, 0, prop.height - 1)
    };
  }

  pickColorAt(px, py) {
    const prop = this.activeProp();
    if (!prop) return;
    const idx = prop.pixels[py * prop.width + px];
    this.stopInteraction();
    if (idx === 0) {
      this.page = 0;
      this.selectedSlot = 0;
    } else {
      if (prop.palette[idx] === null) {
        prop.palette[idx] = this.firstPaletteHex(prop) || '#ffffff';
      }
      this.selectedSlot = idx;
      this.page = Math.floor(idx / PAGE_SIZE);
    }
    this.tool = 'draw';
    this.buildUI();
  }

  // ------------------------------------------------------------ PNG import

  openFilePicker() {
    if (this.importState) return;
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

    const cleanupInput = () => {
      if (input.parentNode) input.parentNode.removeChild(input);
      if (this.importInput === input) this.importInput = null;
    };

    input.addEventListener('change', () => {
      const file = input.files && input.files[0];
      cleanupInput();
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (this.destroyed) return;
        const img = new Image();
        img.onload = () => {
          if (this.destroyed) return;
          this.beginImport(img);
        };
        img.onerror = () => {
          if (this.destroyed) return;
          this.showToast('COULD NOT READ THAT IMAGE');
        };
        img.src = reader.result;
      };
      reader.onerror = () => {
        if (this.destroyed) return;
        this.showToast('COULD NOT READ THAT FILE');
      };
      reader.readAsDataURL(file);
    });
    input.click();
  }

  beginImport(img) {
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    if (!iw || !ih) {
      this.showToast('EMPTY IMAGE');
      return;
    }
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

    this.importState = {
      canvas,
      width: w,
      height: h,
      mode: 'single',
      crop: { x: 0, y: 0, w, h },
      cols: 4,
      rows: 4,
      selectedFrame: 0,
      view: null
    };
    this.importDrag = null;
    haptic('tick');
    this.buildUI();
  }

  cancelImport() {
    this.importState = null;
    this.importDrag = null;
    this.buildUI();
  }

  clampedCrop() {
    const st = this.importState;
    const crop = st.crop;
    const x = Phaser.Math.Clamp(Math.round(crop.x), 0, st.width - 1);
    const y = Phaser.Math.Clamp(Math.round(crop.y), 0, st.height - 1);
    const w = Phaser.Math.Clamp(Math.round(crop.w), 1, st.width - x);
    const h = Phaser.Math.Clamp(Math.round(crop.h), 1, st.height - y);
    return { x, y, w, h };
  }

  makePropFromImport() {
    const st = this.importState;
    if (!st) return;
    const region = st.mode === 'single'
      ? this.clampedCrop()
      : cellRect(st.selectedFrame, st.cols, st.rows, st.width, st.height);
    const data = buildPropData(st.canvas, region);
    const prop = propStore.addCustom(data);
    this.importState = null;
    this.importDrag = null;
    this.selectedPropId = prop.id;
    this.page = 0;
    this.selectedSlot = 1;
    if (prop.palette[1] === null) {
      prop.palette[1] = this.firstPaletteHex(prop) || '#ffffff';
    }
    const pageSize = this.libraryPageSize || 8;
    const total = propStore.editableIds().length;
    this.libraryPage = Math.max(0, Math.floor((total - 1) / pageSize));
    haptic('impact');
    this.buildUI();
    this.showToast('NEW PROP ADDED');
  }

  makeCharacterFromImport() {
    const st = this.importState;
    if (!st) return;
    const regions = [];
    if (st.mode === 'single') {
      regions.push(this.clampedCrop());
    } else {
      const total = Math.min(FRAME_COUNT, st.cols * st.rows);
      for (let i = 0; i < total; i++) {
        regions.push(cellRect(i, st.cols, st.rows, st.width, st.height));
      }
    }
    const data = buildCharacterData(st.canvas, regions);
    data.frameCount = Math.min(FRAME_COUNT, regions.length);
    const char = characterStore.addCustom(data);
    this.importState = null;
    this.importDrag = null;
    haptic('impact');
    this.buildUI();
    this.showToast(`ADDED ${char.name} TO CHARACTERS`);
  }

  setImportMode(mode) {
    const st = this.importState;
    if (!st || st.mode === mode) return;
    st.mode = mode;
    this.importDrag = null;
    haptic('tick');
    this.buildUI();
  }

  changeImportGrid(deltaCols, deltaRows) {
    const st = this.importState;
    if (!st) return;
    if (deltaCols) st.cols = Phaser.Math.Clamp(st.cols + deltaCols, 1, 16);
    if (deltaRows) st.rows = Phaser.Math.Clamp(st.rows + deltaRows, 1, 16);
    const total = st.cols * st.rows;
    if (st.selectedFrame >= total) st.selectedFrame = total - 1;
    this.stopInteraction();
    haptic('tick');
    this.buildUI();
  }

  importCellViewRect(index) {
    const st = this.importState;
    const v = st.view;
    const col = index % st.cols;
    const row = Math.floor(index / st.cols);
    return {
      x: v.imgX + (v.dispW * col) / st.cols,
      y: v.imgY + (v.dispH * row) / st.rows,
      w: v.dispW / st.cols,
      h: v.dispH / st.rows
    };
  }

  refreshImportLabels() {
    const st = this.importState;
    const readout = this.ui.importReadout;
    if (!st || !readout) return;
    if (st.mode === 'single') {
      const crop = this.clampedCrop();
      readout.setText(`CROP ${crop.w} x ${crop.h} px`);
    } else {
      readout.setText(`FRAME ${st.selectedFrame + 1}/${st.cols * st.rows}`);
    }
  }

  buildImportModal() {
    const st = this.importState;
    const w = this.scale.width;
    const h = this.scale.height;
    const panelW = Math.min(w - 16, 860);
    const panelH = Math.min(h - 20, 720);
    const panelX = Math.round((w - panelW) / 2);
    const panelY = Math.round((h - panelH) / 2);

    const dim = this.add.rectangle(w / 2, h / 2, w, h, 0x050912, 0.82);
    dim.setInteractive(
      new Phaser.Geom.Rectangle(0, 0, w, h),
      Phaser.Geom.Rectangle.Contains
    );
    dim.on('pointerdown', () => {});
    this.modalRoot.add(dim);

    this.addPanel(panelX, panelY, panelW, panelH, COL.panel, COL.borderLight, this.modalRoot);

    const title = this.makeText(panelX + 14, panelY + 24, 'IMPORT PNG', {
      fontStyle: 'bold',
      fontSize: '14px',
      color: '#fde68a'
    }).setOrigin(0, 0.5);
    this.modalRoot.add(title);

    this.addButton(
      panelX + panelW - 10 - 72,
      panelY + 10,
      72,
      28,
      'CANCEL',
      () => this.cancelImport(),
      10,
      this.modalRoot
    );

    // Mode tabs + source size.
    const tabY = panelY + 44;
    const singleBtn = this.addButton(
      panelX + 12,
      tabY,
      82,
      28,
      'SINGLE',
      () => this.setImportMode('single'),
      10,
      this.modalRoot
    );
    const sheetBtn = this.addButton(
      panelX + 12 + 86,
      tabY,
      104,
      28,
      'SPRITE SHEET',
      () => this.setImportMode('sheet'),
      10,
      this.modalRoot
    );
    if (st.mode === 'single') {
      singleBtn.rect.setFillStyle(COL.btnActive, 1);
      singleBtn.rect.setStrokeStyle(2, COL.gold, 1);
      singleBtn.text.setColor('#fde68a');
    } else {
      sheetBtn.rect.setFillStyle(COL.btnActive, 1);
      sheetBtn.rect.setStrokeStyle(2, COL.gold, 1);
      sheetBtn.text.setColor('#fde68a');
    }
    const sizeText = this.makeText(
      panelX + panelW - 14,
      tabY + 14,
      `${st.width} x ${st.height} px`,
      { fontStyle: 'bold', fontSize: '10px', color: '#94a3b8' }
    ).setOrigin(1, 0.5);
    this.modalRoot.add(sizeText);

    const hintText = st.mode === 'single'
      ? 'Drag the crop frame to move it; drag the yellow corner to resize. Make Prop uses the crop; Make Character uses it as frame 0.'
      : 'Tap a cell to pick the frame for a new prop. Make Character turns the first 16 cells into a new 256x512 sheet.';
    const hint = this.makeText(panelX + 14, panelY + 86, hintText, {
      fontSize: '9px',
      color: '#94a3b8',
      wordWrap: { width: panelW - 28 },
      lineSpacing: 2
    }).setOrigin(0, 0.5);
    this.modalRoot.add(hint);

    const actionY = panelY + panelH - 12 - 36;
    const rowY = actionY - 8 - 30;
    const previewY = panelY + 108;
    const previewBottom = rowY - 8;
    const previewBox = {
      x: panelX + 12,
      y: previewY,
      w: panelW - 24,
      h: Math.max(60, previewBottom - previewY)
    };

    const previewBg = this.add.rectangle(
      previewBox.x + previewBox.w / 2,
      previewBox.y + previewBox.h / 2,
      previewBox.w,
      previewBox.h,
      0x0c1320,
      1
    ).setStrokeStyle(1, COL.border, 1);
    this.modalRoot.add(previewBg);

    const fit = Math.min(previewBox.w / st.width, previewBox.h / st.height);
    const dispW = Math.max(1, st.width * fit);
    const dispH = Math.max(1, st.height * fit);
    const imgX = previewBox.x + (previewBox.w - dispW) / 2;
    const imgY = previewBox.y + (previewBox.h - dispH) / 2;

    const srcKey = 'propui-import-src';
    if (this.textures.exists(srcKey)) this.textures.remove(srcKey);
    this.textures.addCanvas(srcKey, st.canvas);
    this.uiTextures.push(srcKey);
    const srcImg = this.add
      .image(imgX, imgY, srcKey)
      .setOrigin(0, 0)
      .setDisplaySize(dispW, dispH);
    this.modalRoot.add(srcImg);

    const overlay = this.add.graphics();
    this.modalRoot.add(overlay);
    this.ui.importOverlay = overlay;

    st.view = { imgX, imgY, dispW, dispH, scale: fit };
    this.redrawImportOverlay();

    // Bottom row: sprite-sheet grid steppers or single-crop readout.
    if (st.mode === 'sheet') {
      let sx = panelX + 14;
      const buildStepper = (label, value, x, delta) => {
        const lab = this.makeText(x, rowY + 15, label, {
          fontStyle: 'bold',
          fontSize: '9px',
          color: '#94a3b8'
        }).setOrigin(0, 0.5);
        this.modalRoot.add(lab);
        this.addButton(x + 26, rowY, 24, 26, '-', () => this.changeImportGrid(delta === 'cols' ? -1 : 0, delta === 'rows' ? -1 : 0), 13, this.modalRoot);
        const val = this.makeText(x + 62, rowY + 13, String(value), {
          fontStyle: 'bold',
          fontSize: '11px',
          color: '#fde68a'
        }).setOrigin(0.5);
        this.modalRoot.add(val);
        this.addButton(x + 74, rowY, 24, 26, '+', () => this.changeImportGrid(delta === 'cols' ? 1 : 0, delta === 'rows' ? 1 : 0), 13, this.modalRoot);
        return 98;
      };
      const w1 = buildStepper('COLS', st.cols, sx, 'cols');
      sx += w1 + 8;
      buildStepper('ROWS', st.rows, sx, 'rows');

      this.ui.importReadout = this.makeText(
        panelX + panelW - 14,
        rowY + 13,
        `FRAME ${st.selectedFrame + 1}/${st.cols * st.rows}`,
        { fontStyle: 'bold', fontSize: '10px', color: '#e5e7eb' }
      ).setOrigin(1, 0.5);
      this.modalRoot.add(this.ui.importReadout);
    } else {
      this.ui.importReadout = this.makeText(
        panelX + 14,
        rowY + 15,
        'CROP',
        { fontStyle: 'bold', fontSize: '11px', color: '#e5e7eb' }
      ).setOrigin(0, 0.5);
      this.modalRoot.add(this.ui.importReadout);
      const tip = this.makeText(
        panelX + panelW - 14,
        rowY + 15,
        'CROP OR USE THE WHOLE PICTURE',
        { fontStyle: 'bold', fontSize: '9px', color: '#64748b' }
      ).setOrigin(1, 0.5);
      this.modalRoot.add(tip);
    }
    this.refreshImportLabels();

    const actionW = Math.floor((panelW - 24 - 10) / 2);
    const propBtn = this.addButton(
      panelX + 12,
      actionY,
      actionW,
      36,
      'MAKE PROP',
      () => this.makePropFromImport(),
      12,
      this.modalRoot
    );
    propBtn.rect.setFillStyle(0x14532d, 1);
    propBtn.rect.setStrokeStyle(2, 0x86efac, 1);
    propBtn.text.setColor('#dcfce7');

    const charBtn = this.addButton(
      panelX + 12 + actionW + 10,
      actionY,
      actionW,
      36,
      'MAKE CHARACTER',
      () => this.makeCharacterFromImport(),
      12,
      this.modalRoot
    );
    charBtn.rect.setFillStyle(0x1e3a5f, 1);
    charBtn.rect.setStrokeStyle(2, 0x93c5fd, 1);
    charBtn.text.setColor('#dbeafe');
  }

  redrawImportOverlay() {
    const st = this.importState;
    const g = this.ui.importOverlay;
    if (!st || !st.view || !g) return;
    const v = st.view;
    g.clear();

    if (st.mode === 'single') {
      const crop = this.clampedCrop();
      const rx = v.imgX + crop.x * v.scale;
      const ry = v.imgY + crop.y * v.scale;
      const rw = crop.w * v.scale;
      const rh = crop.h * v.scale;
      const right = v.imgX + v.dispW;
      const bottom = v.imgY + v.dispH;

      g.fillStyle(0x050912, 0.55);
      g.fillRect(v.imgX, v.imgY, v.dispW, Math.max(0, ry - v.imgY));
      g.fillRect(v.imgX, ry + rh, v.dispW, Math.max(0, bottom - (ry + rh)));
      g.fillRect(v.imgX, ry, Math.max(0, rx - v.imgX), rh);
      g.fillRect(rx + rw, ry, Math.max(0, right - (rx + rw)), rh);

      g.lineStyle(2, COL.gold, 1);
      g.strokeRect(rx + 0.5, ry + 0.5, Math.max(1, rw - 1), Math.max(1, rh - 1));
      g.fillStyle(0xfde047, 1);
      g.fillRect(rx + rw - 14, ry + rh - 14, 14, 14);
      g.lineStyle(2, 0x111827, 1);
      g.strokeRect(rx + rw - 14, ry + rh - 14, 14, 14);
    } else {
      g.lineStyle(1, 0xf8fafc, 0.55);
      for (let c = 1; c < st.cols; c++) {
        const x = v.imgX + (v.dispW * c) / st.cols;
        g.lineBetween(x, v.imgY, x, v.imgY + v.dispH);
      }
      for (let r = 1; r < st.rows; r++) {
        const y = v.imgY + (v.dispH * r) / st.rows;
        g.lineBetween(v.imgX, y, v.imgX + v.dispW, y);
      }
      const cell = this.importCellViewRect(st.selectedFrame);
      g.fillStyle(COL.gold, 0.24);
      g.fillRect(cell.x, cell.y, cell.w, cell.h);
      g.lineStyle(2, COL.gold, 1);
      g.strokeRect(cell.x + 0.5, cell.y + 0.5, Math.max(1, cell.w - 1), Math.max(1, cell.h - 1));
    }
    g.lineStyle(1, COL.borderLight, 1);
    g.strokeRect(v.imgX + 0.5, v.imgY + 0.5, Math.max(1, v.dispW - 1), Math.max(1, v.dispH - 1));
  }

  onImportPointerDown(pointer) {
    const st = this.importState;
    if (!st || !st.view) return;
    const v = st.view;
    if (
      pointer.x < v.imgX ||
      pointer.y < v.imgY ||
      pointer.x > v.imgX + v.dispW ||
      pointer.y > v.imgY + v.dispH
    ) {
      return;
    }

    if (st.mode === 'sheet') {
      const sx = (pointer.x - v.imgX) / v.scale;
      const sy = (pointer.y - v.imgY) / v.scale;
      const col = Phaser.Math.Clamp(Math.floor((sx / st.width) * st.cols), 0, st.cols - 1);
      const row = Phaser.Math.Clamp(Math.floor((sy / st.height) * st.rows), 0, st.rows - 1);
      st.selectedFrame = row * st.cols + col;
      this.redrawImportOverlay();
      this.refreshImportLabels();
      haptic('tick');
      return;
    }

    const crop = st.crop;
    const rx = v.imgX + crop.x * v.scale;
    const ry = v.imgY + crop.y * v.scale;
    const rw = crop.w * v.scale;
    const rh = crop.h * v.scale;
    const handleSize = 22;
    const inHandle =
      pointer.x >= rx + rw - handleSize &&
      pointer.x <= rx + rw + 4 &&
      pointer.y >= ry + rh - handleSize &&
      pointer.y <= ry + rh + 4;
    const inside =
      pointer.x >= rx &&
      pointer.x <= rx + rw &&
      pointer.y >= ry &&
      pointer.y <= ry + rh;

    if (inHandle) {
      this.importDrag = { pointerId: pointer.id, mode: 'resize' };
    } else if (inside) {
      const sx = (pointer.x - v.imgX) / v.scale;
      const sy = (pointer.y - v.imgY) / v.scale;
      this.importDrag = {
        pointerId: pointer.id,
        mode: 'move',
        offsetX: sx - crop.x,
        offsetY: sy - crop.y
      };
    }
  }

  onImportPointerMove(pointer) {
    const st = this.importState;
    const drag = this.importDrag;
    if (!st || !st.view || !drag || pointer.id !== drag.pointerId || !pointer.isDown) return;
    if (st.mode !== 'single') return;
    const v = st.view;
    const sx = (pointer.x - v.imgX) / v.scale;
    const sy = (pointer.y - v.imgY) / v.scale;
    const crop = st.crop;
    if (drag.mode === 'move') {
      crop.x = Phaser.Math.Clamp(Math.round(sx - drag.offsetX), 0, st.width - crop.w);
      crop.y = Phaser.Math.Clamp(Math.round(sy - drag.offsetY), 0, st.height - crop.h);
    } else {
      crop.w = Phaser.Math.Clamp(Math.round(sx - crop.x), 4, st.width - crop.x);
      crop.h = Phaser.Math.Clamp(Math.round(sy - crop.y), 4, st.height - crop.y);
    }
    this.redrawImportOverlay();
    this.refreshImportLabels();
  }

  // -------------------------------------------------------- pointer handlers

  onScenePointerDown(pointer) {
    if (this.leaving) return;
    if (this.importState) {
      this.onImportPointerDown(pointer);
      return;
    }

    const c = this.canvasRect;
    if (!c || !this.ui.view) return;
    if (!this.pointInRect(pointer.x, pointer.y, c)) return;

    const p = this.canvasPixelAt(pointer);
    if (this.tool === 'pick') {
      this.pickColorAt(p.x, p.y);
      return;
    }
    if (this.tool === 'fill') {
      this.afterPixelEdit(this.floodFill(p.x, p.y, this.paintIndexForTool()));
      return;
    }

    this.paintPointer = pointer.id;
    this.lastPaint = p;
    this.afterPixelEdit(this.applyBrushAt(p.x, p.y, this.paintIndexForTool()));
  }

  onScenePointerMove(pointer) {
    if (this.leaving) return;
    if (this.importState) {
      this.onImportPointerMove(pointer);
      return;
    }

    if (
      this.activeSlider !== null &&
      pointer.id === this.activeSliderPointer &&
      pointer.isDown
    ) {
      this.updateSliderFromPointer(pointer);
      return;
    }

    if (
      this.paintPointer === pointer.id &&
      pointer.isDown &&
      this.lastPaint
    ) {
      const p = this.canvasPixelAt(pointer);
      const index = this.paintIndexForTool();
      const changed = this.drawPixelLine(
        this.lastPaint.x,
        this.lastPaint.y,
        p.x,
        p.y,
        index
      );
      this.lastPaint = p;
      this.afterPixelEdit(changed);
    }
  }

  onScenePointerUp(pointer) {
    if (this.activeSlider !== null && pointer.id === this.activeSliderPointer) {
      this.activeSlider = null;
      this.activeSliderPointer = null;
    }
    if (this.paintPointer === pointer.id) {
      this.paintPointer = null;
      this.lastPaint = null;
    }
    if (this.importDrag && pointer.id === this.importDrag.pointerId) {
      this.importDrag = null;
    }
  }

  showToast(message) {
    const toast = this.makeText(this.scale.width / 2, 58, message, {
      fontStyle: 'bold',
      fontSize: '12px',
      color: '#ffffff',
      backgroundColor: '#14532d',
      padding: { x: 10, y: 5 }
    })
      .setOrigin(0.5)
      .setDepth(100);
    this.tweens.add({
      targets: toast,
      alpha: 0,
      delay: 1100,
      duration: 300,
      onComplete: () => toast.destroy()
    });
  }
}
