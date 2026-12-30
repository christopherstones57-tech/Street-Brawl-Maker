// Character animation editor. Edits the two built-in fighters' indexed 256x512
// sheets (ten 64x128 frames in a 4x4 grid), their 256-slot palettes and the
// hit/hurt boxes on their punch, kick, flying kick and special frames. All
// changes stay in the character store and are picked up by the brawl when the
// editor hands back to the game.

import {
  characterStore,
  FRAME_W,
  FRAME_H,
  FRAME_COUNT,
  GRID_COLS,
  PALETTE_SIZE,
  FRAME_ROLES,
  ATTACK_BY_SLOT,
  SHAPE_VIEW,
  MIN_SHAPE,
  framePixelIndex,
  hexToRgb,
  rgbToHex,
  countPaletteColors,
  findFreePaletteSlot
} from '../characters/characterStore.js';
import { drawFrame } from '../characters/characterRenderer.js';
import { buildBuiltinCharacter } from '../art/characterArt.js';
import { saveProject } from '../project/projectStore.js';
import { playSfx } from '../audio/sfx.js';
import { haptic } from '../haptics.js';

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
const PAGE_SIZE = 32;
const PALETTE_PAGES = PALETTE_SIZE / PAGE_SIZE;

const PREVIEW_SEQUENCE = [0, 9, 1, 2, 1, 2, 3, 4, 5, 6, 7, 8];
const PREVIEW_STEP_MS = 150;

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
  hit: 0xfb7185,
  hurt: 0x38bdf8
};

const TOOL_NAMES = ['draw', 'erase', 'fill', 'pick'];

export class EditorScene extends Phaser.Scene {
  constructor() {
    super('Editor');
  }

  init() {
    if (this.selectedCharId === undefined) this.selectedCharId = 'player';
    if (this.selectedFrame === undefined) this.selectedFrame = 0;
    if (this.mode === undefined) this.mode = 'pixels';
    if (this.page === undefined) this.page = 0;
    if (this.selectedSlot === undefined) this.selectedSlot = 1;
    if (this.onion === undefined) this.onion = true;
    if (this.tool === undefined) this.tool = 'draw';
    if (this.brush === undefined) this.brush = 1;
    if (this.shapeTarget === undefined) this.shapeTarget = 'hitbox';
    if (!characterStore.ready) {
      characterStore.init({
        player: buildBuiltinCharacter('player'),
        enemy: buildBuiltinCharacter('enemy')
      });
    }
  }

  create() {
    this.leaving = false;
    this.root = null;
    this.ui = {};
    this.previewSeq = PREVIEW_SEQUENCE;
    this.previewClock = 0;
    this.previewStep = 0;
    this.previewOffset = 0;
    this.lastPreviewStep = -1;
    this.activeSlider = null;
    this.activeSliderPointer = null;
    this.paintPointer = null;
    this.lastPaint = null;
    this.shapeDrag = null;
    this.thumbsDirty = false;
    this.canvasRect = null;
    this.shapeStage = null;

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
    this.input.off('pointerdown', this.onScenePointerDown, this);
    this.input.off('pointermove', this.onScenePointerMove, this);
    this.input.off('pointerup', this.onScenePointerUp, this);
    this.input.off('pointerupoutside', this.onScenePointerUp, this);
    this.input.keyboard.off('keydown-ESC', this.onEscape, this);
    this.scale.off('resize', this.onResize, this);
    this.destroyRoot();
    this.removeEditorTextures();
  }

  onResize() {
    if (this.leaving) return;
    this.cameras.resize(this.scale.width, this.scale.height);
    this.stopInteraction();
    this.buildUI();
  }

  onEscape() {
    this.finishEditor();
  }

  finishEditor() {
    if (this.leaving) return;
    this.leaving = true;
    this.stopInteraction();
    haptic('tick');
    saveProject();
    this.scene.start('Brawl');
  }

  // ---------------------------------------------------------------- UI setup

  destroyRoot() {
    if (this.root) {
      this.root.removeAll(true);
      this.root.destroy();
      this.root = null;
    }
  }

  removeEditorTextures() {
    const keys = ['editor-view', 'editor-preview'];
    for (let i = 0; i < FRAME_COUNT; i++) keys.push(`editor-thumb-${i}`);
    for (const key of keys) {
      if (this.textures.exists(key)) this.textures.remove(key);
    }
  }

  createEditorCanvas(key, width, height) {
    if (this.textures.exists(key)) this.textures.remove(key);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    const texture = this.textures.addCanvas(key, canvas);
    return { key, canvas, ctx, texture, width, height };
  }

  stopInteraction() {
    this.activeSlider = null;
    this.activeSliderPointer = null;
    this.paintPointer = null;
    this.lastPaint = null;
    this.shapeDrag = null;
    this.thumbsDirty = false;
  }

  makeText(x, y, value, style) {
    return this.add
      .text(x, y, value, { fontFamily: FONT, ...style })
      .setResolution(2);
  }

  addPanel(x, y, w, h, fill = COL.panel, stroke = COL.border) {
    const rect = this.add
      .rectangle(x + w / 2, y + h / 2, w, h, fill, 1)
      .setStrokeStyle(1, stroke, 1);
    this.root.add(rect);
    return rect;
  }

  addButton(x, y, w, h, label, onClick, fontSize = 11) {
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
    this.root.add([rect, text]);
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
      const previewH = Phaser.Math.Clamp(Math.round(h * 0.17), 128, 146);
      const previewY = topH + gap;
      const toolsH = 38;
      const toolsY = previewY + previewH + gap;
      const paletteH = Phaser.Math.Clamp(Math.round(h * 0.215), 154, 184);
      const paletteY = h - paletteH - margin;
      const canvasY = toolsY + toolsH + gap;
      const canvasH = Math.max(100, paletteY - gap - canvasY);

      this.regions.wide = false;
      this.regions.previewRow = { x: margin, y: previewY, w: w - margin * 2, h: previewH };
      this.regions.tools = { x: margin, y: toolsY, w: w - margin * 2, h: toolsH };
      this.regions.center = { x: margin, y: canvasY, w: w - margin * 2, h: canvasH };
      this.regions.right = { x: margin, y: paletteY, w: w - margin * 2, h: paletteH };
    }
  }

  buildUI() {
    this.stopInteraction();
    this.destroyRoot();
    this.removeEditorTextures();

    this.root = this.add.container(0, 0).setDepth(10);
    this.ui = {
      thumbs: [],
      swatches: {},
      sliders: [],
      toolButtons: {}
    };
    this.canvasRect = null;
    this.shapeStage = null;

    const w = this.scale.width;
    const h = this.scale.height;
    this.computeRegions(w, h);

    const bg = this.add.rectangle(0, 0, w, h, COL.bg, 1).setOrigin(0, 0);
    this.root.add(bg);

    this.buildTopBar();
    this.buildPreviewAndFrames();
    this.buildTools();
    this.buildMainView();
    this.buildPalette();

    this.redrawThumbs();
    this.redrawPreview();
    if (this.mode === 'pixels') this.redrawPixelView();
    else this.redrawShapeView();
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

    const tabs = characterStore.ids();
    const infoReserve = w >= 720 ? 330 : w >= 430 ? 200 : 104;
    const tabGap = 6;
    const availTabW = Math.max(40, w - 66 - infoReserve - 8 - tabGap * Math.max(0, tabs.length - 1));
    const tabW = Math.max(36, Math.min(66, Math.floor(availTabW / Math.max(1, tabs.length))));
    const tabFont = tabW < 46 ? 8 : tabW < 58 ? 10 : 12;
    let x = 66;
    this.ui.charTabs = {};
    for (const id of tabs) {
      const char = characterStore.get(id);
      if (!char) continue;
      const selected = id === this.selectedCharId;
      const label = char.name.length > 8 ? char.name.slice(0, 8) : char.name;
      const btn = this.addButton(x, 6, tabW, 32, label, () => this.selectCharacter(id), tabFont);
      if (selected) {
        const fill = id === 'player' ? 0x8f1d2c : id === 'enemy' ? 0x4c1d95 : 0x115e59;
        const stroke = id === 'player' ? 0xfca5a5 : id === 'enemy' ? 0xc4b5fd : 0x99f6e4;
        btn.rect.setFillStyle(fill, 1);
        btn.rect.setStrokeStyle(2, stroke, 1);
        btn.text.setColor('#ffffff');
      }
      this.ui.charTabs[id] = btn;
      x += tabW + tabGap;
    }

    let info = '256x512 | 10F';
    if (w >= 720) info = 'CHARACTER EDITOR | 256x512 SHEET | 4x4 GRID | 10 FRAMES';
    else if (w >= 430) info = 'EDITOR | 256x512 | 4x4 | 10F';
    const infoText = this.makeText(w - 8, topH / 2, info, {
      fontStyle: 'bold',
      fontSize: w >= 720 ? '11px' : '10px',
      color: '#94a3b8'
    }).setOrigin(1, 0.5);
    this.root.add(infoText);
  }

  // -------------------------------------------- preview loop + frame rail

  buildPreviewAndFrames() {
    const wide = this.regions.wide;
    const pad = 8;
    let previewBox;
    let framesBox;
    let infoX;
    let infoY;
    let infoW = 56;
    let infoH;

    if (wide) {
      const box = this.regions.left;
      this.addPanel(box.x, box.y, box.w, box.h);
      const innerX = box.x + pad;
      const innerY = box.y + pad;
      const innerW = box.w - pad * 2;
      const ph = Phaser.Math.Clamp(Math.round(box.h * 0.3), 86, 150);
      previewBox = { x: innerX, y: innerY, w: innerW, h: ph };
      framesBox = {
        x: innerX,
        y: innerY + ph + 8,
        w: innerW,
        h: box.h - pad * 2 - ph - 8
      };
      infoW = 56;
      infoX = previewBox.x + previewBox.w - infoW;
      infoY = previewBox.y;
      infoH = previewBox.h;
    } else {
      const box = this.regions.previewRow;
      this.addPanel(box.x, box.y, box.w, box.h);
      const innerX = box.x + pad;
      const innerY = box.y + pad;
      const innerH = box.h - pad * 2;
      const innerW = box.w - pad * 2;
      const infoWLocal = 54;
      const previewW = Math.min(Math.floor(innerH * 0.56), 80);
      previewBox = { x: innerX, y: innerY, w: previewW, h: innerH };
      infoX = previewBox.x + previewW + 6;
      infoY = innerY;
      infoW = infoWLocal;
      infoH = innerH;
      const framesX = infoX + infoW + 6;
      framesBox = {
        x: framesX,
        y: innerY,
        w: Math.max(60, box.x + box.w - pad - framesX),
        h: innerH
      };
    }

    // Animated preview image (its own 128x256 canvas refreshed on each loop step).
    const imgAreaW = wide ? previewBox.w - infoW - 6 : previewBox.w;
    const imgAreaH = previewBox.h;
    let fitH = Math.min(imgAreaH, imgAreaW * 2);
    fitH = Math.max(40, fitH);
    let fitW = Math.floor(fitH / 2);
    if (fitW > imgAreaW) {
      fitW = imgAreaW;
      fitH = fitW * 2;
    }
    const pvX = Math.round(previewBox.x + (imgAreaW - fitW) / 2);
    const pvY = Math.round(previewBox.y + (imgAreaH - fitH) / 2);

    const preview = this.createEditorCanvas('editor-preview', FRAME_W, FRAME_H);
    this.ui.preview = preview;
    const previewImg = this.add
      .image(pvX, pvY, 'editor-preview')
      .setOrigin(0, 0)
      .setDisplaySize(fitW, fitH);
    this.root.add(previewImg);
    this.ui.previewImage = previewImg;
    const previewBorder = this.add
      .rectangle(pvX + fitW / 2, pvY + fitH / 2, fitW + 2, fitH + 2, 0x000000, 0)
      .setStrokeStyle(2, COL.borderLight, 1);
    this.root.add(previewBorder);

    const role = FRAME_ROLES[this.selectedFrame];
    const col = (this.selectedFrame % GRID_COLS) + 1;
    const row = Math.floor(this.selectedFrame / GRID_COLS) + 1;
    const loopLabel = this.makeText(infoX, infoY, 'LOOP', {
      fontStyle: 'bold',
      fontSize: '9px',
      color: '#fde68a'
    });
    const frameLabel = this.makeText(infoX, infoY + 12, `F${this.selectedFrame} ${role.label}`, {
      fontStyle: 'bold',
      fontSize: '10px',
      color: '#e5e7eb',
      wordWrap: { width: infoW },
      lineSpacing: 1
    });
    const onionY = infoY + infoH - 26;
    const gridLabel = this.makeText(infoX, onionY - 14, `R${row} C${col}`, {
      fontStyle: 'bold',
      fontSize: '8px',
      color: '#94a3b8'
    });
    this.root.add([loopLabel, frameLabel, gridLabel]);

    const onionBtn = this.addButton(
      infoX,
      onionY,
      infoW,
      26,
      'ONION ON',
      () => this.toggleOnion(),
      9
    );
    this.ui.onionBtn = onionBtn;
    this.refreshOnionButton();

    // Ten frame thumbnails, row-major slots 0..9 of the 4x4 sheet.
    for (let slot = 0; slot < FRAME_COUNT; slot++) {
      const tex = this.createEditorCanvas(`editor-thumb-${slot}`, FRAME_W, FRAME_H);
      this.ui.thumbs[slot] = tex;
    }

    const cols = framesBox.w >= 480 ? 10 : 5;
    const rows = FRAME_COUNT / cols;
    const gap = 4;
    const labelH = 11;
    const maxW = Math.floor((framesBox.w - gap * (cols - 1)) / cols);
    const maxH = Math.floor(
      (framesBox.h - gap * (rows - 1) - rows * labelH) / (rows * 2)
    );
    const cellW = Math.max(16, Math.min(maxW, maxH, 48));
    const cellH = cellW * 2 + labelH;
    const gridW = cols * cellW + gap * (cols - 1);
    const gridH = rows * cellH + gap;
    const gx = framesBox.x + Math.max(0, Math.floor((framesBox.w - gridW) / 2));
    const gy = framesBox.y + Math.max(0, Math.floor((framesBox.h - gridH) / 2));

    for (let slot = 0; slot < FRAME_COUNT; slot++) {
      const cc = slot % cols;
      const rr = Math.floor(slot / cols);
      const x = gx + cc * (cellW + gap);
      const y = gy + rr * (cellH + gap);
      const selected = slot === this.selectedFrame;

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
        this.selectFrame(slot);
      });
      this.root.add(cell);

      const imgW = Math.max(8, cellW - 6);
      const imgH = imgW * 2;
      const thumb = this.add
        .image(x + cellW / 2, y + 2 + imgH / 2, `editor-thumb-${slot}`)
        .setDisplaySize(imgW, imgH);
      this.root.add(thumb);

      const num = this.makeText(x + cellW / 2, y + cellH - 2, `${slot}`, {
        fontStyle: 'bold',
        fontSize: '9px',
        color: selected ? '#fde68a' : ATTACK_BY_SLOT[slot] ? '#fca5a5' : '#94a3b8'
      }).setOrigin(0.5, 1);
      this.root.add(num);
    }
  }

  refreshOnionButton() {
    const btn = this.ui.onionBtn;
    if (!btn) return;
    btn.rect.setFillStyle(this.onion ? 0x3b2f0b : COL.btn, 1);
    btn.rect.setStrokeStyle(this.onion ? 2 : 1, this.onion ? COL.gold : COL.border, 1);
    btn.text.setColor(this.onion ? '#fde68a' : '#94a3b8');
    btn.text.setText(this.onion ? 'ONION ON' : 'ONION OFF');
  }

  toggleOnion() {
    this.onion = !this.onion;
    this.refreshOnionButton();
    this.redrawPreview();
  }

  // ------------------------------------------------------------------ tools

  buildTools() {
    const region = this.regions.tools;
    const h = 32;
    const y = region.y + Math.floor((region.h - h) / 2);

    if (this.mode === 'shapes') {
      let x = region.x;
      this.addButton(x, y, 66, h, '< PIXELS', () => this.setMode('pixels'), 10);
      x += 66 + 6;
      const hitBtn = this.addButton(x, y, 74, h, 'HITBOX', () => this.setShapeTarget('hitbox'), 10);
      x += 74 + 6;
      const hurtBtn = this.addButton(x, y, 74, h, 'HURTBOX', () => this.setShapeTarget('hurtbox'), 10);
      this.ui.modeButtons = { hitbox: hitBtn, hurtbox: hurtBtn };
      this.refreshShapeTargetButtons();
      return;
    }

    const showBoxes = Boolean(ATTACK_BY_SLOT[this.selectedFrame]);
    const brushW = 26;
    const fixed = 9 + 8 + 6 + brushW * 3 + (showBoxes ? 8 + 66 : 0);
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

    if (showBoxes) {
      x += 5;
      const boxesBtn = this.addButton(x, y, 66, h, 'SHAPES', () => this.setMode('shapes'), 10);
      this.ui.boxesBtn = boxesBtn;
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

  refreshShapeTargetButtons() {
    const btns = this.ui.modeButtons;
    if (!btns) return;
    const hitActive = this.shapeTarget === 'hitbox';
    btns.hitbox.rect.setFillStyle(hitActive ? 0x4c1d24 : COL.btn, 1);
    btns.hitbox.rect.setStrokeStyle(hitActive ? 2 : 1, hitActive ? COL.hit : COL.border, 1);
    btns.hitbox.text.setColor(hitActive ? '#fecdd3' : '#cbd5e1');

    const hurtActive = this.shapeTarget === 'hurtbox';
    btns.hurtbox.rect.setFillStyle(hurtActive ? 0x0c4a6e : COL.btn, 1);
    btns.hurtbox.rect.setStrokeStyle(hurtActive ? 2 : 1, hurtActive ? COL.hurt : COL.border, 1);
    btns.hurtbox.text.setColor(hurtActive ? '#bae6fd' : '#cbd5e1');
  }

  setTool(name) {
    this.tool = name;
    this.refreshToolStyles();
  }

  setBrush(size) {
    this.brush = size;
    this.refreshToolStyles();
  }

  setShapeTarget(target) {
    if (this.shapeTarget === target) return;
    this.shapeTarget = target;
    this.refreshShapeTargetButtons();
    if (this.mode === 'shapes') this.redrawShapeView();
  }

  setMode(mode) {
    if (this.mode === mode) return;
    if (mode === 'shapes' && !ATTACK_BY_SLOT[this.selectedFrame]) return;
    this.mode = mode;
    this.stopInteraction();
    haptic('tick');
    this.buildUI();
  }

  selectFrame(slot) {
    if (slot < 0 || slot >= FRAME_COUNT) return;
    if (slot === this.selectedFrame) return;
    this.selectedFrame = slot;
    if (this.mode === 'shapes' && !ATTACK_BY_SLOT[slot]) this.mode = 'pixels';
    // Start the preview loop on the frame just selected so its pose (and its
    // onion-skin ghost) is the first thing shown.
    const seqIndex = PREVIEW_SEQUENCE.indexOf(slot);
    this.previewOffset = seqIndex >= 0 ? seqIndex : 0;
    this.previewStep = this.previewOffset;
    this.previewClock = 0;
    this.lastPreviewStep = -1;
    this.stopInteraction();
    haptic('tick');
    this.buildUI();
  }

  selectCharacter(id) {
    if (!characterStore.get(id) || id === this.selectedCharId) return;
    this.selectedCharId = id;
    this.selectedFrame = 0;
    this.mode = 'pixels';
    this.tool = 'draw';
    this.brush = 1;
    this.page = 0;
    this.shapeTarget = 'hitbox';
    this.previewOffset = 0;
    this.previewStep = 0;
    this.previewClock = 0;
    this.lastPreviewStep = -1;
    const char = characterStore.get(id);
    this.selectedSlot = 1;
    if (char.palette[1] === null) {
      char.palette[1] = this.firstPaletteHex(char) || '#ffffff';
    }
    this.stopInteraction();
    haptic('tick');
    this.buildUI();
  }

  // -------------------------------------------------------------- main view

  buildMainView() {
    const region = this.regions.center;
    this.addPanel(region.x, region.y, region.w, region.h, COL.canvasBg, COL.border);

    if (this.mode === 'pixels') {
      const availW = region.w - 8;
      const availH = region.h - 8;
      const zoom = Phaser.Math.Clamp(
        Math.floor(Math.min(availW / FRAME_W, availH / FRAME_H)),
        1,
        4
      );
      const w = FRAME_W * zoom;
      const h = FRAME_H * zoom;
      const x = Math.round(region.x + (region.w - w) / 2);
      const y = Math.round(region.y + (region.h - h) / 2);

      const view = this.createEditorCanvas('editor-view', w, h);
      this.ui.view = view;
      const img = this.add.image(x, y, 'editor-view').setOrigin(0, 0);
      this.root.add(img);
      this.ui.viewImage = img;

      const border = this.add
        .rectangle(x - 2, y - 2, w + 4, h + 4, 0x000000, 0)
        .setOrigin(0, 0)
        .setStrokeStyle(2, COL.borderLight, 1);
      this.root.add(border);

      this.canvasRect = { x, y, w, h, zoom };
      this.shapeStage = null;
    } else {
      const viewW = SHAPE_VIEW.maxX - SHAPE_VIEW.minX;
      const viewH = SHAPE_VIEW.maxY - SHAPE_VIEW.minY;
      const stripH = 20;
      const availW = region.w - 10;
      const availH = region.h - 10 - stripH;
      let scale = Math.min(availW / viewW, availH / viewH, 3);
      scale = Math.max(0.35, scale);
      const stageW = Math.max(100, Math.floor(viewW * scale));
      const drawH = Math.max(64, Math.floor(viewH * scale));
      const stageH = drawH + stripH;
      const x = Math.round(region.x + (region.w - stageW) / 2);
      const y = Math.round(region.y + (region.h - stageH) / 2);

      const view = this.createEditorCanvas('editor-view', stageW, stageH);
      this.ui.view = view;
      const img = this.add.image(x, y, 'editor-view').setOrigin(0, 0);
      this.root.add(img);
      this.ui.viewImage = img;

      const border = this.add
        .rectangle(x - 2, y - 2, stageW + 4, stageH + 4, 0x000000, 0)
        .setOrigin(0, 0)
        .setStrokeStyle(2, COL.borderLight, 1);
      this.root.add(border);

      this.shapeStage = {
        x,
        y,
        w: stageW,
        h: stageH,
        drawH,
        stripH,
        sx: stageW / viewW,
        sy: drawH / viewH
      };
      this.canvasRect = null;
    }
  }

  redrawPixelView() {
    if (!this.ui.view || !this.canvasRect) return;
    const { ctx, width, height, texture } = this.ui.view;
    const zoom = this.canvasRect.zoom;

    // Transparency checkerboard, then the indexed frame rendered with the
    // character's current palette.
    const c = 8;
    for (let y = 0; y < height; y += c) {
      for (let x = 0; x < width; x += c) {
        ctx.fillStyle = ((x / c + y / c) % 2 === 0) ? '#172033' : '#111827';
        ctx.fillRect(x, y, c, c);
      }
    }
    drawFrame(ctx, this.selectedCharId, this.selectedFrame, 0, 0, width, height, 1);

    if (zoom >= 3) {
      ctx.strokeStyle = 'rgba(255,255,255,0.075)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let gx = 0; gx <= FRAME_W; gx++) {
        const px = Math.round(gx * zoom) + 0.5;
        ctx.moveTo(px, 0);
        ctx.lineTo(px, height);
      }
      for (let gy = 0; gy <= FRAME_H; gy++) {
        const py = Math.round(gy * zoom) + 0.5;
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

  redrawThumbs() {
    if (!this.ui.thumbs) return;
    for (let slot = 0; slot < FRAME_COUNT; slot++) {
      this.redrawThumb(slot);
    }
  }

  redrawThumb(slot) {
    const tex = this.ui.thumbs && this.ui.thumbs[slot];
    if (!tex) return;
    const { ctx, texture } = tex;
    ctx.clearRect(0, 0, FRAME_W, FRAME_H);
    drawFrame(ctx, this.selectedCharId, slot, 0, 0, FRAME_W, FRAME_H, 1);
    if (texture.refresh) texture.refresh();
  }

  redrawPreview() {
    const preview = this.ui.preview;
    if (!preview) return;
    const { ctx, texture } = preview;
    const W = preview.width;
    const H = preview.height;

    const c = 8;
    for (let y = 0; y < H; y += c) {
      for (let x = 0; x < W; x += c) {
        ctx.fillStyle = ((x / c + y / c) % 2 === 0) ? '#1a2438' : '#131b2b';
        ctx.fillRect(x, y, c, c);
      }
    }
    ctx.imageSmoothingEnabled = false;

    const seq = this.previewSeq;
    const len = seq.length;
    const step = ((this.previewStep % len) + len) % len;
    const slot = seq[step];

    if (this.onion) {
      const prev = seq[(step - 1 + len) % len];
      drawFrame(ctx, this.selectedCharId, prev, 0, 0, W, H, 0.34);
    }
    drawFrame(ctx, this.selectedCharId, slot, 0, 0, W, H, 1);

    ctx.fillStyle = 'rgba(242,193,78,0.5)';
    ctx.fillRect(0, Math.round(H * 0.94), W, 2);
    if (texture.refresh) texture.refresh();
  }

  redrawShapeView() {
    if (this.mode !== 'shapes' || !this.shapeStage || !this.ui.view) return;
    const attackKey = ATTACK_BY_SLOT[this.selectedFrame];
    if (!attackKey) return;

    const stage = this.shapeStage;
    const ctx = this.ui.view.ctx;
    const W = this.ui.view.width;
    const H = this.ui.view.height;
    const drawH = stage.drawH;
    const stripH = stage.stripH;
    const char = characterStore.get(this.selectedCharId);
    const shapes = char.shapes.attacks[attackKey];

    const toScreenX = (lx) => (lx - SHAPE_VIEW.minX) * stage.sx;
    const toScreenY = (ly) => (ly - SHAPE_VIEW.minY) * stage.sy;

    ctx.fillStyle = '#0b111d';
    ctx.fillRect(0, 0, W, H);

    // Local 16px reference grid.
    ctx.strokeStyle = 'rgba(148,163,184,0.11)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let gx = Math.ceil(SHAPE_VIEW.minX / 16) * 16; gx <= SHAPE_VIEW.maxX; gx += 16) {
      const px = Math.round(toScreenX(gx)) + 0.5;
      ctx.moveTo(px, 0);
      ctx.lineTo(px, drawH);
    }
    for (let gy = Math.ceil(SHAPE_VIEW.minY / 16) * 16; gy <= SHAPE_VIEW.maxY; gy += 16) {
      const py = Math.round(toScreenY(gy)) + 0.5;
      ctx.moveTo(0, py);
      ctx.lineTo(W, py);
    }
    ctx.stroke();

    // The editable frame itself, in the same local coordinate space.
    const fx = toScreenX(-FRAME_W / 2);
    const fy = toScreenY(-FRAME_H);
    const fw = FRAME_W * stage.sx;
    const fh = FRAME_H * stage.sy;
    drawFrame(ctx, this.selectedCharId, this.selectedFrame, fx, fy, fw, fh, 1);

    ctx.strokeStyle = 'rgba(226,232,240,0.5)';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1;
    ctx.strokeRect(fx + 0.5, fy + 0.5, fw - 1, fh - 1);
    ctx.setLineDash([]);

    // Feet origin crosshair (0, 0).
    const ox = toScreenX(0);
    const oy = toScreenY(0);
    ctx.strokeStyle = 'rgba(242,193,78,0.7)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(ox - 9, oy + 0.5);
    ctx.lineTo(ox + 9, oy + 0.5);
    ctx.moveTo(ox + 0.5, oy - 9);
    ctx.lineTo(ox + 0.5, oy + 3);
    ctx.stroke();

    const drawShape = (target, rect, selected) => {
      const isHit = target === 'hitbox';
      const stroke = isHit ? '#fb7185' : '#38bdf8';
      const fill = isHit
        ? selected ? 'rgba(251,113,133,0.26)' : 'rgba(251,113,133,0.13)'
        : selected ? 'rgba(56,189,248,0.24)' : 'rgba(56,189,248,0.12)';
      const sx = toScreenX(rect.x);
      const sy = toScreenY(rect.y);
      const sw = rect.w * stage.sx;
      const sh = rect.h * stage.sy;

      ctx.fillStyle = fill;
      ctx.fillRect(sx, sy, sw, sh);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = selected ? 3 : 2;
      ctx.strokeRect(sx + 0.5, sy + 0.5, sw - 1, sh - 1);

      ctx.font = 'bold 9px system-ui, sans-serif';
      ctx.textBaseline = 'top';
      ctx.textAlign = 'left';
      ctx.fillStyle = stroke;
      ctx.fillText(isHit ? 'HIT' : 'HURT', sx + 4, sy + 3);

      if (selected) {
        // Resize handle tucked inside the bottom-right corner.
        ctx.fillStyle = '#fde047';
        ctx.strokeStyle = '#111827';
        ctx.lineWidth = 2;
        const hx = sx + sw - 16;
        const hy = sy + sh - 16;
        ctx.fillRect(hx, hy, 14, 14);
        ctx.strokeRect(hx, hy, 14, 14);
      }
    };

    const selectedTarget = this.shapeTarget;
    const otherTarget = selectedTarget === 'hitbox' ? 'hurtbox' : 'hitbox';
    drawShape(otherTarget, shapes[otherTarget], false);
    drawShape(selectedTarget, shapes[selectedTarget], true);

    // Readout + hint strip.
    const selRect = shapes[selectedTarget];
    ctx.font = 'bold 10px system-ui, sans-serif';
    ctx.textBaseline = 'bottom';
    ctx.textAlign = 'left';
    const label = `${selectedTarget === 'hitbox' ? 'HITBOX' : 'HURTBOX'} x${selRect.x} y${selRect.y} w${selRect.w} h${selRect.h}`;
    const hint = 'Drag to move - drag corner handle to resize';
    ctx.fillStyle = 'rgba(8,12,22,0.9)';
    ctx.fillRect(0, drawH, W, stripH);
    ctx.font = 'bold 10px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#e5e7eb';
    ctx.fillText(label, 6, drawH + stripH / 2 + 1);
    if (ctx.measureText(label).width + 160 < W) {
      ctx.fillStyle = '#94a3b8';
      ctx.textAlign = 'right';
      ctx.fillText(hint, W - 6, drawH + stripH / 2 + 1);
    }

    if (this.ui.view.texture.refresh) this.ui.view.texture.refresh();
  }

  // ---------------------------------------------------------------- palette

  buildPalette() {
    const r = this.regions.right;
    this.addPanel(r.x, r.y, r.w, r.h);
    const char = characterStore.get(this.selectedCharId);
    const pad = r.w >= 290 ? 8 : 7;
    const headerH = 22;
    const hx = r.x + pad;
    const hy = r.y + pad;

    this.ui.paletteCountText = this.makeText(
      hx,
      hy + headerH / 2,
      `PALETTE ${countPaletteColors(char)}/256`,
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

    // Swatch grid: 32 slots per page (slots 0..255 across eight pages).
    this.ui.swatches = {};
    for (let i = 0; i < PAGE_SIZE; i++) {
      const slot = this.page * PAGE_SIZE + i;
      if (slot >= PALETTE_SIZE) break;
      const cx = gridX + (i % cols) * (cell + sg);
      const cy = gridY + Math.floor(i / cols) * (cell + sg);
      const hex = slot === 0 ? null : char.palette[slot];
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

    // Color editor: preview chip, RGB sliders and an add-color button.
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

  firstPaletteHex(char) {
    for (let i = 1; i < PALETTE_SIZE; i++) {
      if (char.palette[i] !== null) return char.palette[i];
    }
    return null;
  }

  currentSelectedHex() {
    if (this.selectedSlot === 0) return null;
    const char = characterStore.get(this.selectedCharId);
    return char.palette[this.selectedSlot];
  }

  refreshPaletteSelection() {
    const char = characterStore.get(this.selectedCharId);
    const sel = this.selectedSlot;
    const hex = sel > 0 ? char.palette[sel] : null;
    const rgb = hex ? hexToRgb(hex) || [255, 255, 255] : [128, 128, 128];

    if (this.ui.swatches) {
      for (const key of Object.keys(this.ui.swatches)) {
        const slot = Number(key);
        const sw = this.ui.swatches[key];
        const active = slot === sel;
        sw.rect.setStrokeStyle(active ? 3 : 1, active ? COL.gold : COL.border, 1);

        const slotHex = slot === 0 ? null : char.palette[slot];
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
      this.ui.paletteCountText.setText(`PALETTE ${countPaletteColors(char)}/256`);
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
    const char = characterStore.get(this.selectedCharId);
    const fillHex = this.currentSelectedHex() || this.firstPaletteHex(char) || '#ffffff';
    this.selectedSlot = slot;
    if (slot > 0 && char.palette[slot] === null) {
      char.palette[slot] = fillHex;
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
    const char = characterStore.get(this.selectedCharId);
    const slot = this.selectedSlot;
    if (slot === 0) return;

    const rgb = hexToRgb(char.palette[slot] || '#ffffff') || [255, 255, 255];
    const t = Phaser.Math.Clamp((pointer.x - slider.x0) / slider.trackW, 0, 1);
    rgb[ch] = Math.round(t * 255);
    char.palette[slot] = rgbToHex(rgb[0], rgb[1], rgb[2]);

    this.refreshPaletteSelection();
    this.redrawThumb(this.selectedFrame);
    this.redrawPreview();
    this.thumbsDirty = true;
    if (this.mode === 'pixels') this.redrawPixelView();
    else this.redrawShapeView();
  }

  addNewColor() {
    const char = characterStore.get(this.selectedCharId);
    const free = findFreePaletteSlot(char);
    if (free < 0) {
      this.showToast('PALETTE FULL (256)');
      return;
    }
    const hex = this.currentSelectedHex() || this.firstPaletteHex(char) || '#ffffff';
    char.palette[free] = hex;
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
    const char = characterStore.get(this.selectedCharId);
    const first = next === 0 ? 1 : next * PAGE_SIZE;
    this.selectedSlot = first;
    if (char.palette[first] === null) {
      char.palette[first] = this.firstPaletteHex(char) || '#ffffff';
    }
    this.stopInteraction();
    haptic('tick');
    this.buildUI();
  }

  showToast(message) {
    const toast = this.makeText(this.scale.width / 2, 58, message, {
      fontStyle: 'bold',
      fontSize: '12px',
      color: '#ffffff',
      backgroundColor: '#b91c1c',
      padding: { x: 10, y: 5 }
    })
      .setOrigin(0.5)
      .setDepth(100);
    this.tweens.add({
      targets: toast,
      alpha: 0,
      delay: 900,
      duration: 300,
      onComplete: () => toast.destroy()
    });
  }

  // ---------------------------------------------------------- pixel editing

  applyBrushAt(px, py, index) {
    const char = characterStore.get(this.selectedCharId);
    const slot = this.selectedFrame;
    const brush = this.brush;
    const off = Math.floor((brush - 1) / 2);
    let changed = false;

    for (let oy = 0; oy < brush; oy++) {
      for (let ox = 0; ox < brush; ox++) {
        const fx = px - off + ox;
        const fy = py - off + oy;
        if (fx < 0 || fx >= FRAME_W || fy < 0 || fy >= FRAME_H) continue;
        const idx = framePixelIndex(slot, fx, fy);
        if (char.pixels[idx] !== index) {
          char.pixels[idx] = index;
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
    const char = characterStore.get(this.selectedCharId);
    const slot = this.selectedFrame;
    const start = framePixelIndex(slot, px, py);
    const target = char.pixels[start];
    if (target === index) return false;

    const seen = new Uint8Array(FRAME_W * FRAME_H);
    const stack = [px, py];
    let changed = false;

    while (stack.length > 0) {
      const y = stack.pop();
      const x = stack.pop();
      if (x < 0 || x >= FRAME_W || y < 0 || y >= FRAME_H) continue;
      const key = y * FRAME_W + x;
      if (seen[key]) continue;
      seen[key] = 1;
      const idx = framePixelIndex(slot, x, y);
      if (char.pixels[idx] !== target) continue;
      char.pixels[idx] = index;
      changed = true;
      stack.push(x + 1, y, x - 1, y, x, y + 1, x, y - 1);
    }
    return changed;
  }

  afterPixelEdit(changed) {
    if (!changed) return;
    this.redrawPixelView();
    this.redrawThumb(this.selectedFrame);
    this.redrawPreview();
  }

  paintIndexForTool() {
    if (this.tool === 'erase') return 0;
    return this.selectedSlot;
  }

  canvasPixelAt(pointer) {
    const c = this.canvasRect;
    const px = Math.floor((pointer.x - c.x) / c.zoom);
    const py = Math.floor((pointer.y - c.y) / c.zoom);
    return {
      x: Phaser.Math.Clamp(px, 0, FRAME_W - 1),
      y: Phaser.Math.Clamp(py, 0, FRAME_H - 1)
    };
  }

  pickColorAt(px, py) {
    const char = characterStore.get(this.selectedCharId);
    const idx = char.pixels[framePixelIndex(this.selectedFrame, px, py)];
    this.stopInteraction();
    if (idx === 0) {
      this.page = 0;
      this.selectedSlot = 0;
    } else {
      if (char.palette[idx] === null) {
        char.palette[idx] = this.firstPaletteHex(char) || '#ffffff';
      }
      this.selectedSlot = idx;
      this.page = Math.floor(idx / PAGE_SIZE);
    }
    this.tool = 'draw';
    this.buildUI();
  }

  // ----------------------------------------------------------- shape editing

  localToStage(lx, ly) {
    const s = this.shapeStage;
    return {
      x: (lx - SHAPE_VIEW.minX) * s.sx,
      y: (ly - SHAPE_VIEW.minY) * s.sy
    };
  }

  stageToLocal(sx, sy) {
    const s = this.shapeStage;
    return {
      x: SHAPE_VIEW.minX + sx / s.sx,
      y: SHAPE_VIEW.minY + sy / s.sy
    };
  }

  selectedAttackShapes() {
    const attackKey = ATTACK_BY_SLOT[this.selectedFrame];
    if (!attackKey) return null;
    const char = characterStore.get(this.selectedCharId);
    return { attackKey, shapes: char.shapes.attacks[attackKey] };
  }

  onShapePointerDown(pointer) {
    const stage = this.shapeStage;
    if (!stage || !this.pointInRect(pointer.x, pointer.y, stage)) return;
    const data = this.selectedAttackShapes();
    if (!data) return;

    const local = this.stageToLocal(pointer.x - stage.x, pointer.y - stage.y);
    const rect = data.shapes[this.shapeTarget];

    const nearHandle = (r) => {
      const h = this.localToStage(r.x + r.w, r.y + r.h);
      const hx = stage.x + h.x;
      const hy = stage.y + h.y;
      return (
        pointer.x >= hx - 20 &&
        pointer.x <= hx &&
        pointer.y >= hy - 20 &&
        pointer.y <= hy
      );
    };

    let mode = null;
    if (nearHandle(rect)) {
      mode = 'resize';
    } else if (local.x >= rect.x && local.x <= rect.x + rect.w && local.y >= rect.y && local.y <= rect.y + rect.h) {
      mode = 'move';
    } else {
      const otherTarget = this.shapeTarget === 'hitbox' ? 'hurtbox' : 'hitbox';
      const other = data.shapes[otherTarget];
      if (
        local.x >= other.x &&
        local.x <= other.x + other.w &&
        local.y >= other.y &&
        local.y <= other.y + other.h
      ) {
        this.shapeTarget = otherTarget;
        this.refreshShapeTargetButtons();
        mode = nearHandle(other) ? 'resize' : 'move';
        this.shapeDrag = {
          pointerId: pointer.id,
          mode,
          target: otherTarget,
          offsetX: local.x - other.x,
          offsetY: local.y - other.y
        };
        this.redrawShapeView();
        return;
      }
      return;
    }

    this.shapeDrag = {
      pointerId: pointer.id,
      mode,
      target: this.shapeTarget,
      offsetX: local.x - rect.x,
      offsetY: local.y - rect.y
    };
    this.redrawShapeView();
  }

  onShapeDragMove(pointer) {
    if (!this.shapeDrag || pointer.id !== this.shapeDrag.pointerId || !pointer.isDown) return;
    const stage = this.shapeStage;
    const data = this.selectedAttackShapes();
    if (!stage || !data) return;
    const rect = data.shapes[this.shapeDrag.target];
    const local = this.stageToLocal(pointer.x - stage.x, pointer.y - stage.y);

    if (this.shapeDrag.mode === 'move') {
      rect.x = Phaser.Math.Clamp(
        Math.round(local.x - this.shapeDrag.offsetX),
        SHAPE_VIEW.minX,
        SHAPE_VIEW.maxX - rect.w
      );
      rect.y = Phaser.Math.Clamp(
        Math.round(local.y - this.shapeDrag.offsetY),
        SHAPE_VIEW.minY,
        SHAPE_VIEW.maxY - rect.h
      );
    } else {
      rect.w = Phaser.Math.Clamp(
        Math.round(local.x - rect.x),
        MIN_SHAPE,
        SHAPE_VIEW.maxX - rect.x
      );
      rect.h = Phaser.Math.Clamp(
        Math.round(local.y - rect.y),
        MIN_SHAPE,
        SHAPE_VIEW.maxY - rect.y
      );
    }
    this.redrawShapeView();
  }

  // -------------------------------------------------------- pointer handlers

  onScenePointerDown(pointer) {
    if (this.leaving) return;

    if (this.mode === 'pixels') {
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
      return;
    }

    if (this.mode === 'shapes') {
      this.onShapePointerDown(pointer);
    }
  }

  onScenePointerMove(pointer) {
    if (this.leaving) return;

    if (
      this.activeSlider !== null &&
      pointer.id === this.activeSliderPointer &&
      pointer.isDown
    ) {
      this.updateSliderFromPointer(pointer);
      return;
    }

    if (
      this.mode === 'pixels' &&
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
      return;
    }

    if (this.mode === 'shapes') {
      this.onShapeDragMove(pointer);
    }
  }

  onScenePointerUp(pointer) {
    if (this.activeSlider !== null && pointer.id === this.activeSliderPointer) {
      this.activeSlider = null;
      this.activeSliderPointer = null;
      if (this.thumbsDirty) {
        this.thumbsDirty = false;
        this.redrawThumbs();
      }
    }
    if (this.paintPointer === pointer.id) {
      this.paintPointer = null;
      this.lastPaint = null;
    }
    if (this.shapeDrag && pointer.id === this.shapeDrag.pointerId) {
      this.shapeDrag = null;
    }
  }

  // -------------------------------------------------------------- main loop

  update(time, delta) {
    if (this.leaving) return;
    this.previewClock += delta;
    const step = Math.floor(this.previewClock / PREVIEW_STEP_MS);
    if (step !== this.lastPreviewStep) {
      this.lastPreviewStep = step;
      this.previewStep = (step + this.previewOffset) % this.previewSeq.length;
      this.redrawPreview();
    }
  }
}
