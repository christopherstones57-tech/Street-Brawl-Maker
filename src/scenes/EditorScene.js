// Character animation editor. Edits every character's indexed 256x512 sheet
// (sixteen 64x128 frames in a 4x4 grid), its 256-slot palette and the attack
// hit/hurt boxes. A roster picker switches between the player, the nineteen
// enemies, the three bosses and any characters made or imported here. New
// enemies can be created, single sprites or whole sprite sheets can be
// imported into the sheet, frames can be rearranged by swapping them and the
// built-in cast can be restored to the art it shipped with.

import {
  characterStore,
  SHEET_W,
  SHEET_H,
  FRAME_W,
  FRAME_H,
  FRAME_COUNT,
  GRID_COLS,
  PALETTE_SIZE,
  FRAME_ROLES,
  KO_CRIES,
  normalizeKoCry,
  ATTACK_BY_SLOT,
  ATTACK_SLOTS,
  SHAPE_VIEW,
  MIN_SHAPE,
  framePixelIndex,
  frameTextureKey,
  swapCharacterFrames,
  deleteCharacterFrame,
  insertBlankFrameAfter,
  hexToRgb,
  rgbToHex,
  countPaletteColors,
  findFreePaletteSlot
} from '../characters/characterStore.js';
import { drawFrame } from '../characters/characterRenderer.js';
import { ensureCharacterStore } from '../art/characterArt.js';
import { stageStore } from '../stage/stageStore.js';
import { canvasToIndexed } from '../props/quantize.js';
import { cellRect } from '../props/imageImport.js';
import { saveProject } from '../project/projectStore.js';
import { playSfx, playKoCry } from '../audio/sfx.js';
import { haptic } from '../haptics.js';

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
const PAGE_SIZE = 32;
const PALETTE_PAGES = PALETTE_SIZE / PAGE_SIZE;

const PREVIEW_STEP_MS = 150;
const TOOLS_H = 68;

function previewSeqFor(char) {
  const count = char
    ? Math.max(1, Math.min(FRAME_COUNT, Math.round(Number(char.frameCount)) || FRAME_COUNT))
    : FRAME_COUNT;
  const seq = [];
  for (let i = 0; i < count; i++) seq.push(i);
  return seq;
}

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
    if (this.rosterOpen === undefined) this.rosterOpen = false;
    if (this.cryPickerOpen === undefined) this.cryPickerOpen = false;
    if (this.rosterPage === undefined) this.rosterPage = 0;
    if (this.rosterConfirm === undefined) this.rosterConfirm = null;
    if (this.arrangeMode === undefined) this.arrangeMode = false;
    if (this.swapSource === undefined) this.swapSource = null;
    if (this.sheetPending === undefined) this.sheetPending = null;
    ensureCharacterStore();
    if (!characterStore.get(this.selectedCharId)) this.selectedCharId = 'player';
  }

  create() {
    this.leaving = false;
    this.alive = true;
    this.root = null;
    this.modalRoot = null;
    this.extraTextureKeys = [];
    this.rosterOpen = false;
    this.rosterPage = 0;
    this.rosterConfirm = null;
    this.arrangeMode = false;
    this.swapSource = null;
    this.sheetPending = null;
    this.ui = {};
    this.frameInput = null;
    this.previewSeq = previewSeqFor(characterStore.get(this.selectedCharId));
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
    this.alive = false;
    this.input.off('pointerdown', this.onScenePointerDown, this);
    this.input.off('pointermove', this.onScenePointerMove, this);
    this.input.off('pointerup', this.onScenePointerUp, this);
    this.input.off('pointerupoutside', this.onScenePointerUp, this);
    this.input.keyboard.off('keydown-ESC', this.onEscape, this);
    this.scale.off('resize', this.onResize, this);
    if (this.frameInput && this.frameInput.parentNode) {
      this.frameInput.parentNode.removeChild(this.frameInput);
    }
    this.frameInput = null;
    if (this.importInput && this.importInput.parentNode) {
      this.importInput.parentNode.removeChild(this.importInput);
    }
    this.importInput = null;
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
    if (this.frameInput) return;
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

  removeEditorTextures() {
    const keys = ['editor-view', 'editor-preview', 'editor-sheet-src'];
    for (let i = 0; i < FRAME_COUNT; i++) keys.push(`editor-thumb-${i}`);
    for (const key of this.extraTextureKeys || []) keys.push(key);
    this.extraTextureKeys = [];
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
      color: '#cbd5e1',
      align: 'center'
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
      this.regions.tools = { x: centerX, y: bodyY, w: centerW, h: TOOLS_H };
      this.regions.center = {
        x: centerX,
        y: bodyY + TOOLS_H + 6,
        w: centerW,
        h: Math.max(100, bodyH - TOOLS_H - 6)
      };
      this.regions.right = { x: w - margin - rightW, y: bodyY, w: rightW, h: bodyH };
    } else {
      const previewH = Phaser.Math.Clamp(Math.round(h * 0.17), 108, 146);
      const previewY = topH + gap;
      const toolsH = TOOLS_H;
      const toolsY = previewY + previewH + gap;
      const paletteH = Phaser.Math.Clamp(Math.round(h * 0.2), 142, 184);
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

    const activeChar = characterStore.get(this.selectedCharId);
    this.previewSeq = previewSeqFor(activeChar);
    if (activeChar) {
      this.selectedFrame = Phaser.Math.Clamp(
        this.selectedFrame,
        0,
        Math.max(0, activeChar.frameCount - 1)
      );
    }
    if (this.previewStep >= this.previewSeq.length) {
      this.previewStep = 0;
      this.previewOffset = 0;
    }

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

    if (this.rosterOpen) this.buildRosterModal();
    else if (this.cryPickerOpen) this.buildCryPickerModal();
    else if (this.sheetPending) this.buildSheetImportModal();
  }

  // --------------------------------------------------------------- top bar

  buildTopBar() {
    const w = this.scale.width;
    const topH = this.regions.top.h;

    this.root.add(this.add.rectangle(0, 0, w, topH, 0x101827, 1).setOrigin(0, 0));
    this.root.add(this.add.rectangle(0, topH - 2, w, 2, COL.gold, 0.9).setOrigin(0, 0));

    const back = this.addButton(6, 6, 48, 32, 'BACK', () => this.finishEditor(), 10);
    back.rect.setStrokeStyle(2, COL.gold, 0.9);
    back.text.setColor('#fde68a');
    this.ui.backBtn = back;

    const infoReserve = w >= 720 ? 356 : 0;
    const controlsRight = w - 8 - infoReserve;
    const arrowW = 26;
    const prevBtn = this.addButton(60, 6, arrowW, 32, '<', () => this.cycleCharacter(-1), 13);
    const nextX = controlsRight - arrowW;
    const nextBtn = this.addButton(nextX, 6, arrowW, 32, '>', () => this.cycleCharacter(1), 13);

    // Per-character frame count: [ - ] [ count ] [ + ], tap the count to type it.
    const stepBtnW = 22;
    const stepValW = 34;
    const stepperW = stepBtnW * 2 + stepValW + 4;
    const stepX = nextX - 6 - stepperW;
    const char = characterStore.get(this.selectedCharId);
    const frameCount = char ? char.frameCount : FRAME_COUNT;
    const minusBtn = this.addButton(stepX, 6, stepBtnW, 32, '-', () => this.stepFrameCount(-1), 13);
    const valBtn = this.addButton(
      stepX + stepBtnW + 2,
      6,
      stepValW,
      32,
      `${frameCount}`,
      () => this.openFrameCountInput(),
      12
    );
    valBtn.rect.setFillStyle(0x1b2740, 1);
    valBtn.rect.setStrokeStyle(1, COL.borderLight, 1);
    valBtn.text.setColor('#fde68a');
    const plusBtn = this.addButton(
      stepX + stepBtnW + 2 + stepValW + 2,
      6,
      stepBtnW,
      32,
      '+',
      () => this.stepFrameCount(1),
      13
    );
    this.ui.frameMinusBtn = minusBtn;
    this.ui.frameValBtn = valBtn;
    this.ui.framePlusBtn = plusBtn;

    const nameX = 60 + arrowW + 4;
    const nameW = Math.max(48, stepX - 4 - nameX);
    const label = char ? char.name : 'CHARACTER';
    const shortLabel = label.length > 12 ? label.slice(0, 12) : label;
    const nameBtn = this.addButton(nameX, 6, nameW, 32, shortLabel, () => this.openRoster(), 11);
    nameBtn.rect.setFillStyle(0x1b2740, 1);
    nameBtn.rect.setStrokeStyle(1, COL.gold, 0.85);
    nameBtn.text.setColor('#fde68a');
    this.ui.charNameBtn = nameBtn;
    this.ui.charPrevBtn = prevBtn;
    this.ui.charNextBtn = nextBtn;

    let info = '256x512 | 4x4';
    if (w >= 720) info = '256x512 SHEET | 4x4 GRID';
    else if (w >= 520) info = 'EDITOR | 256x512';
    if (infoReserve > 0 || w >= 520) {
      const roleLabel = char
        ? char.role === 'player'
          ? 'PLAYER'
          : char.role === 'boss'
            ? 'BOSS'
            : 'ENEMY'
        : '';
      const infoText = this.makeText(w - 8, topH / 2, roleLabel ? `${roleLabel} | ${info}` : info, {
        fontStyle: 'bold',
        fontSize: w >= 720 ? '11px' : '10px',
        color: '#94a3b8'
      }).setOrigin(1, 0.5);
      this.root.add(infoText);
    }
  }

  stepFrameCount(delta) {
    const char = characterStore.get(this.selectedCharId);
    if (!char) return;
    this.setFrameCount(char.frameCount + delta);
  }

  setFrameCount(value) {
    const char = characterStore.get(this.selectedCharId);
    if (!char) return;
    if (value === '' || value === null || value === undefined) return;
    const n = Math.round(Number(value));
    if (!Number.isFinite(n)) return;
    const next = Phaser.Math.Clamp(n, 1, FRAME_COUNT);
    if (next === char.frameCount) return;
    char.frameCount = next;
    if (this.selectedFrame >= next) this.selectedFrame = next - 1;
    if (this.mode === 'shapes' && !ATTACK_BY_SLOT[this.selectedFrame]) this.mode = 'pixels';
    if (this.arrangeMode && this.swapSource !== null && this.swapSource >= next) {
      this.swapSource = null;
    }
    this.previewSeq = previewSeqFor(char);
    if (this.previewStep >= this.previewSeq.length) {
      this.previewStep = 0;
      this.previewOffset = 0;
    }
    this.stopInteraction();
    haptic('tick');
    this.buildUI();
    this.showToast(`${char.name} USES ${next} FRAME${next === 1 ? '' : 'S'}`);
  }

  /// Open a native number field over the frame-count button so the count can
  /// be typed directly (1 to 16) instead of only stepped.
  openFrameCountInput() {
    if (this.frameInput) return;
    const btn = this.ui.frameValBtn;
    const char = characterStore.get(this.selectedCharId);
    if (!btn || !char) return;
    const canvas = this.game.canvas;
    const rect = canvas.getBoundingClientRect();
    const sx = rect.width / Math.max(1, this.scale.width);
    const sy = rect.height / Math.max(1, this.scale.height);

    const input = document.createElement('input');
    input.type = 'number';
    input.min = '1';
    input.max = String(FRAME_COUNT);
    input.inputMode = 'numeric';
    input.value = String(char.frameCount);
    input.style.position = 'fixed';
    input.style.left = `${Math.round(rect.left + (btn.x - 10) * sx)}px`;
    input.style.top = `${Math.round(rect.top + (btn.y - 2) * sy)}px`;
    input.style.width = `${Math.round((btn.w + 20) * sx)}px`;
    input.style.height = `${Math.round((btn.h + 4) * sy)}px`;
    input.style.zIndex = '9999';
    input.style.background = '#0b1320';
    input.style.color = '#fde68a';
    input.style.border = '2px solid #f2c14e';
    input.style.borderRadius = '6px';
    input.style.textAlign = 'center';
    input.style.fontWeight = 'bold';
    input.style.fontSize = `${Math.round(14 * sy)}px`;
    input.style.outline = 'none';
    input.style.boxSizing = 'border-box';
    document.body.appendChild(input);
    this.frameInput = input;

    let done = false;
    const finish = (apply) => {
      if (done) return;
      done = true;
      const raw = input.value;
      if (input.parentNode) input.parentNode.removeChild(input);
      if (this.frameInput === input) this.frameInput = null;
      if (apply) this.setFrameCount(raw);
    };
    input.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        finish(true);
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        finish(false);
      }
    });
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('change', () => finish(true));
    window.setTimeout(() => {
      if (!this.frameInput) return;
      input.focus();
      input.select();
    }, 20);
  }

  /// Insert a blank frame right after the selected one and select it, so new
  /// frames can be painted or imported straight away (up to sixteen frames).
  addSelectedFrame() {
    const char = characterStore.get(this.selectedCharId);
    if (!char) return;
    if (char.frameCount >= FRAME_COUNT) {
      this.showToast('SHEET FULL - 16 FRAMES MAX');
      return;
    }
    const slot = insertBlankFrameAfter(char, this.selectedFrame);
    if (slot < 0) return;
    this.selectedFrame = slot;
    this.swapSource = null;
    if (this.mode === 'shapes' && !ATTACK_BY_SLOT[slot]) this.mode = 'pixels';
    this.previewSeq = previewSeqFor(char);
    this.previewOffset = slot;
    this.previewStep = slot;
    this.previewClock = 0;
    this.lastPreviewStep = -1;
    this.stopInteraction();
    playSfx('click');
    haptic('impact');
    this.buildUI();
    this.showToast(`ADDED BLANK F${slot} - ${char.frameCount} FRAMES`);
  }

  /// Delete the frame currently selected: later frames shift up one slot and
  /// the character's frame count drops by one (a character keeps at least one).
  deleteSelectedFrame() {
    const char = characterStore.get(this.selectedCharId);
    if (!char) return;
    if (char.frameCount <= 1) {
      this.showToast('KEEP AT LEAST 1 FRAME');
      return;
    }
    const slot = this.selectedFrame;
    if (!deleteCharacterFrame(char, slot)) return;
    this.swapSource = null;
    this.selectedFrame = Math.min(slot, char.frameCount - 1);
    if (this.mode === 'shapes' && !ATTACK_BY_SLOT[this.selectedFrame]) {
      this.mode = 'pixels';
    }
    this.previewSeq = previewSeqFor(char);
    this.previewOffset = 0;
    this.previewStep = 0;
    this.previewClock = 0;
    this.lastPreviewStep = -1;
    this.stopInteraction();
    playSfx('click');
    haptic('impact');
    this.buildUI();
    this.showToast(`DELETED F${slot} - ${char.frameCount} FRAME${char.frameCount === 1 ? '' : 'S'} LEFT`);
  }

  extraTexture(key, canvas) {
    if (this.textures.exists(key)) this.textures.remove(key);
    const texture = this.textures.addCanvas(key, canvas);
    this.extraTextureKeys.push(key);
    return texture;
  }

  openRoster() {
    this.rosterOpen = true;
    this.cryPickerOpen = false;
    this.sheetPending = null;
    this.stopInteraction();
    haptic('tick');
    this.buildUI();
  }

  closeRoster() {
    this.rosterOpen = false;
    this.cryPickerOpen = false;
    this.rosterConfirm = null;
    this.stopInteraction();
    this.buildUI();
  }

  cycleCharacter(delta) {
    const ids = characterStore.ids();
    if (ids.length === 0) return;
    const idx = Math.max(0, ids.indexOf(this.selectedCharId));
    const next = ids[(idx + delta + ids.length) % ids.length];
    this.rosterOpen = false;
    this.selectCharacter(next);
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

    // Up to sixteen frame thumbnails, row-major slots of the 4x4 sheet; only
    // the frames inside this character's own frame count are shown.
    for (let slot = 0; slot < FRAME_COUNT; slot++) {
      const tex = this.createEditorCanvas(`editor-thumb-${slot}`, FRAME_W, FRAME_H);
      this.ui.thumbs[slot] = tex;
    }

    const railChar = characterStore.get(this.selectedCharId);
    const frameTotal = railChar ? railChar.frameCount : FRAME_COUNT;
    const cols = frameTotal > 8 ? 8 : frameTotal > 4 ? 4 : Math.max(1, frameTotal);
    const rows = Math.max(1, Math.ceil(frameTotal / cols));
    const gap = 4;
    const labelH = 11;
    const maxW = Math.floor((framesBox.w - gap * (cols - 1)) / cols);
    const maxH = Math.floor(
      (framesBox.h - gap * (rows - 1) - rows * labelH) / (rows * 2)
    );
    const cellW = Math.max(11, Math.min(maxW, maxH, 48));
    const cellH = cellW * 2 + labelH;
    const gridW = cols * cellW + gap * (cols - 1);
    const gridH = rows * cellH + gap;
    const gx = framesBox.x + Math.max(0, Math.floor((framesBox.w - gridW) / 2));
    const gy = framesBox.y + Math.max(0, Math.floor((framesBox.h - gridH) / 2));

    for (let slot = 0; slot < frameTotal; slot++) {
      const cc = slot % cols;
      const rr = Math.floor(slot / cols);
      const x = gx + cc * (cellW + gap);
      const y = gy + rr * (cellH + gap);
      const selected = slot === this.selectedFrame;
      const swapPick = this.arrangeMode && this.swapSource === slot;

      const cell = this.add
        .rectangle(
          x + cellW / 2,
          y + cellH / 2,
          cellW,
          cellH,
          swapPick ? 0x0c4a6e : selected ? 0x263654 : 0x101827,
          1
        )
        .setStrokeStyle(
          swapPick || selected ? 2 : 1,
          swapPick ? COL.hurt : selected ? COL.gold : COL.border,
          1
        );
      cell.setInteractive(
        new Phaser.Geom.Rectangle(0, 0, cellW, cellH),
        Phaser.Geom.Rectangle.Contains
      );
      cell.on('pointerdown', (pointer, lx, ly, event) => {
        if (event && event.stopPropagation) event.stopPropagation();
        if (this.arrangeMode) this.onArrangeFrameTap(slot);
        else this.selectFrame(slot);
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
        color: swapPick ? '#bae6fd' : selected ? '#fde68a' : ATTACK_BY_SLOT[slot] ? '#fca5a5' : '#94a3b8'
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

  // --------------------------------------------------------------- KO cries

  openCryPicker() {
    const char = characterStore.get(this.selectedCharId);
    if (!char || char.role === 'player') return;
    this.cryPickerOpen = true;
    this.rosterOpen = false;
    this.sheetPending = null;
    this.stopInteraction();
    haptic('tick');
    this.buildUI();
  }

  closeCryPicker() {
    this.cryPickerOpen = false;
    this.stopInteraction();
    this.buildUI();
  }

  /// Choose the cry this character plays when it is knocked out, and preview
  /// it straight away at the current SFX volume.
  setKoCry(id) {
    const char = characterStore.get(this.selectedCharId);
    const cry = normalizeKoCry(id);
    if (!char || char.role === 'player') return;
    playKoCry(cry);
    haptic('tick');
    if (normalizeKoCry(char.koCry) === cry) return;
    char.koCry = cry;
    this.buildUI();
  }

  buildCryPickerModal() {
    const w = this.scale.width;
    const h = this.scale.height;
    const char = characterStore.get(this.selectedCharId);
    if (!char) return;
    const current = normalizeKoCry(char.koCry);
    const panelW = Math.min(w - 30, 330);
    const rowH = 34;
    const panelH = 110 + KO_CRIES.length * (rowH + 6);
    const px = Math.round((w - panelW) / 2);
    const py = Math.round((h - panelH) / 2);

    const modal = this.add.container(0, 0).setDepth(40);
    this.modalRoot = modal;
    const dim = this.add.rectangle(w / 2, h / 2, w, h, 0x050912, 0.82);
    dim.setInteractive(
      new Phaser.Geom.Rectangle(0, 0, w, h),
      Phaser.Geom.Rectangle.Contains
    );
    dim.on('pointerdown', (pointer, lx, ly, event) => {
      if (event && event.stopPropagation) event.stopPropagation();
    });
    modal.add(dim);
    modal.add(
      this.add
        .rectangle(px + panelW / 2, py + panelH / 2, panelW, panelH, COL.panel, 1)
        .setStrokeStyle(2, COL.gold, 1)
    );
    modal.add(
      this.makeText(px + 14, py + 24, 'KO CRY', {
        fontStyle: 'bold',
        fontSize: '13px',
        color: '#fde68a'
      }).setOrigin(0, 0.5)
    );
    modal.add(
      this.makeText(px + 14, py + 44, `${char.name.slice(0, 20)} - TAP ONE TO HEAR IT`, {
        fontSize: '9px',
        color: '#94a3b8'
      }).setOrigin(0, 0.5)
    );

    let rowY = py + 62;
    for (const cry of KO_CRIES) {
      const selected = cry.id === current;
      const btn = this.addModalButton(
        modal,
        px + 14,
        rowY,
        panelW - 28,
        rowH,
        cry.label,
        () => this.setKoCry(cry.id),
        10
      );
      if (selected) {
        btn.rect.setFillStyle(0x3b2f0b, 1);
        btn.rect.setStrokeStyle(2, COL.gold, 1);
        btn.text.setColor('#fde68a');
      }
      rowY += rowH + 6;
    }

    const close = this.addModalButton(
      modal,
      px + 14,
      py + panelH - 42,
      panelW - 28,
      30,
      'CLOSE',
      () => this.closeCryPicker(),
      10
    );
    close.rect.setStrokeStyle(1, COL.borderLight, 1);
  }

  // ------------------------------------------------------------------ tools

  buildTools() {
    const region = this.regions.tools;
    const h = 30;
    const y = region.y + 2;
    const row2Y = region.y + 36;

    if (this.mode === 'shapes') {
      let x = region.x;
      this.addButton(x, y, 66, h, '< PIXELS', () => this.setMode('pixels'), 10);
      x += 66 + 6;
      const hitBtn = this.addButton(x, y, 74, h, 'HITBOX', () => this.setShapeTarget('hitbox'), 10);
      x += 74 + 6;
      const hurtBtn = this.addButton(x, y, 74, h, 'HURTBOX', () => this.setShapeTarget('hurtbox'), 10);
      this.ui.modeButtons = { hitbox: hitBtn, hurtbox: hurtBtn };
      this.refreshShapeTargetButtons();
      // Second row picks which attack frame's boxes are being edited: every
      // frame of Punch, Kick, Fly Kick and Special has its own boxes.
      const gapM = 3;
      const mw = Math.floor(
        (region.w - gapM * (ATTACK_SLOTS.length - 1)) / ATTACK_SLOTS.length
      );
      let mx = region.x;
      for (const slot of ATTACK_SLOTS) {
        const role = FRAME_ROLES[slot];
        const label = role ? role.label.replace(' ', '\n') : `F${slot}`;
        const btn = this.addButton(mx, row2Y, mw, h, label, () => this.selectAttackSlot(slot), 8);
        this.styleButton(btn, this.selectedFrame === slot);
        mx += mw + gapM;
      }
      return;
    }

    const brushW = 24;
    const boxesW = 58;
    const fixed = 9 + 8 + 6 + brushW * 3 + 6 + boxesW;
    const toolW = Phaser.Math.Clamp(Math.floor((region.w - fixed) / 4), 26, 58);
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

    // Shapes are stored per attack frame, so the button stays on the row for
    // every frame and jumps to an attack frame when the current one is not.
    x += 3;
    const boxesBtn = this.addButton(x, y, boxesW, h, 'SHAPES', () => this.enterShapesMode(), 9);
    this.ui.boxesBtn = boxesBtn;

    // Second row: roster actions, imports, frame arranging, adding, deleting
    // and — for enemies and bosses — the cry they give when knocked out.
    const gap = 3;
    const actions = [
      { label: '+ NEW\nENEMY', fn: () => this.createNewEnemy() },
      { label: 'IMPORT\nSPRITE', fn: () => this.openImportSpritePicker() },
      { label: 'IMPORT\nSHEET', fn: () => this.openSheetImportPicker() },
      { label: this.arrangeMode ? 'SWAP\nON' : 'ARRANGE', fn: () => this.toggleArrangeMode() },
      { label: 'ADD\nFRAME', fn: () => this.addSelectedFrame() },
      { label: 'DEL\nFRAME', fn: () => this.deleteSelectedFrame() }
    ];
    const cryChar = characterStore.get(this.selectedCharId);
    if (cryChar && cryChar.role !== 'player') {
      const cryIndex = KO_CRIES.findIndex((entry) => entry.id === normalizeKoCry(cryChar.koCry));
      const cry = KO_CRIES[cryIndex >= 0 ? cryIndex : 0];
      actions.push({ label: `KO CRY\n${cry.label}`, fn: () => this.openCryPicker() });
    }
    const bw = Math.floor((region.w - gap * (actions.length - 1)) / actions.length);
    const bFont = bw < 50 ? 7 : bw < 72 ? 8 : 9;
    let bx = region.x;
    for (const a of actions) {
      const btn = this.addButton(bx, row2Y, bw, h, a.label, a.fn, bFont);
      if (a.label.startsWith('SWAP') || a.label === 'ARRANGE') this.ui.arrangeBtn = btn;
      if (a.label === 'ADD\nFRAME') this.ui.addFrameBtn = btn;
      if (a.label === 'DEL\nFRAME') this.ui.deleteFrameBtn = btn;
      bx += bw + gap;
    }
    if (this.ui.arrangeBtn) {
      const on = this.arrangeMode;
      this.ui.arrangeBtn.rect.setFillStyle(on ? 0x0c4a6e : COL.btn, 1);
      this.ui.arrangeBtn.rect.setStrokeStyle(on ? 2 : 1, on ? COL.hurt : COL.border, 1);
      this.ui.arrangeBtn.text.setColor(on ? '#bae6fd' : '#cbd5e1');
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

  /// Enter Shapes mode from any frame. Boxes are stored per attack frame, so
  /// a non-attack frame jumps to the character's first attack frame (F7).
  enterShapesMode() {
    if (ATTACK_BY_SLOT[this.selectedFrame]) {
      this.setMode('shapes');
      return;
    }
    const char = characterStore.get(this.selectedCharId);
    if (!char) return;
    const slot = ATTACK_SLOTS.find((s) => s < char.frameCount);
    if (slot === undefined) {
      this.showToast('NO ATTACK FRAMES - RAISE THE FRAME COUNT TO 8+');
      return;
    }
    this.selectedFrame = slot;
    this.setMode('shapes');
    const role = FRAME_ROLES[slot];
    this.showToast(`SHAPES: F${slot} ${role ? role.label : 'ATTACK'}`);
  }

  /// Pick which attack frame's boxes to edit while in Shapes mode.
  selectAttackSlot(slot) {
    const char = characterStore.get(this.selectedCharId);
    if (!char) return;
    if (slot >= char.frameCount) {
      this.showToast('RAISE THE FRAME COUNT TO EDIT THAT MOVE');
      return;
    }
    if (this.selectedFrame === slot) return;
    this.selectFrame(slot);
  }

  selectFrame(slot) {
    const char = characterStore.get(this.selectedCharId);
    const count = char ? char.frameCount : FRAME_COUNT;
    if (slot < 0 || slot >= count) return;
    if (slot === this.selectedFrame) return;
    this.selectedFrame = slot;
    if (this.mode === 'shapes' && !ATTACK_BY_SLOT[slot]) this.mode = 'pixels';
    // Start the preview loop on the frame just selected so its pose (and its
    // onion-skin ghost) is the first thing shown.
    const seq = previewSeqFor(char);
    const seqIndex = seq.indexOf(slot);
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
    this.rosterOpen = false;
    this.sheetPending = null;
    this.arrangeMode = false;
    this.swapSource = null;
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

  addModalButton(modal, x, y, w, h, label, onClick, fontSize = 11) {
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
    modal.add([rect, text]);
    return { rect, text, x, y, w, h };
  }

  // ----------------------------------------------------- roster + creation

  createNewEnemy() {
    const char = characterStore.createEnemyFrom(this.selectedCharId);
    this.rosterOpen = false;
    this.selectedCharId = '';
    this.selectCharacter(char.id);
    playSfx('special');
    haptic('impact');
    this.showToast(`${char.name} CREATED`);
  }

  pickFromRoster(id) {
    if (id === this.selectedCharId) {
      this.closeRoster();
      return;
    }
    this.rosterOpen = false;
    this.selectCharacter(id);
  }

  /// Ask before deleting a character from the whole game.
  askDeleteCharacter(id) {
    const char = characterStore.get(id);
    if (!char) return;
    if (id === 'player') {
      this.showToast('THE PLAYER CANNOT BE DELETED');
      return;
    }
    this.rosterConfirm = { type: 'delete', id };
    this.stopInteraction();
    haptic('tick');
    this.buildUI();
  }

  /// Ask before resetting the cast to the built-in characters only.
  askRestoreCharacters() {
    this.rosterConfirm = { type: 'restore' };
    this.stopInteraction();
    haptic('tick');
    this.buildUI();
  }

  cancelRosterConfirm() {
    this.rosterConfirm = null;
    this.stopInteraction();
    haptic('tick');
    this.buildUI();
  }

  confirmRosterAction() {
    const action = this.rosterConfirm;
    this.rosterConfirm = null;
    if (!action) return;
    if (action.type === 'delete') this.deleteCharacterById(action.id);
    else if (action.type === 'restore') this.restoreCharacters();
  }

  /// Drop a deleted character's runtime frame textures from the texture
  /// manager so nothing of it is left behind.
  removeCharacterTextures(id) {
    for (let slot = 0; slot < FRAME_COUNT; slot++) {
      const key = frameTextureKey(id, slot);
      if (this.textures.exists(key)) this.textures.remove(key);
    }
  }

  /// Delete a character from the entire game: it leaves the cast and the
  /// brawl roster and is removed from every stage wave that spawns it.
  deleteCharacterById(id) {
    const char = characterStore.get(id);
    if (!char) return;
    if (!characterStore.deleteCharacter(id)) {
      this.showToast('THE PLAYER CANNOT BE DELETED');
      return;
    }
    stageStore.removeCharacter(id);
    this.removeCharacterTextures(id);
    if (this.selectedCharId === id) {
      this.selectedCharId = 'player';
      this.selectedFrame = 0;
      this.mode = 'pixels';
      this.tool = 'draw';
      this.brush = 1;
      this.page = 0;
      this.selectedSlot = 1;
      this.arrangeMode = false;
      this.swapSource = null;
      this.previewOffset = 0;
      this.previewStep = 0;
      this.previewClock = 0;
      this.lastPreviewStep = -1;
    }
    const ids = characterStore.ids();
    const pages = Math.max(1, Math.ceil(ids.length / 8));
    this.rosterPage = Phaser.Math.Clamp(this.rosterPage, 0, pages - 1);
    this.stopInteraction();
    playSfx('ko');
    haptic('impact');
    this.buildUI();
    this.showToast(`${char.name} DELETED`);
  }

  /// Put the cast back to the default built-in characters only: every built-in
  /// is reset to its shipped art and every character made or imported in the
  /// editor is removed from the game.
  restoreCharacters() {
    const removedIds = characterStore.ids().filter((id) => !characterStore.isBuiltin(id));
    const count = characterStore.resetToDefaultBuiltins();
    for (const id of removedIds) {
      stageStore.removeCharacter(id);
      this.removeCharacterTextures(id);
    }
    if (!characterStore.get(this.selectedCharId)) {
      this.selectedCharId = 'player';
      this.selectedFrame = 0;
      this.mode = 'pixels';
      this.tool = 'draw';
      this.brush = 1;
      this.page = 0;
      this.selectedSlot = 1;
      this.previewOffset = 0;
      this.previewStep = 0;
      this.previewClock = 0;
      this.lastPreviewStep = -1;
    }
    this.rosterPage = 0;
    this.swapSource = null;
    this.arrangeMode = false;
    this.stopInteraction();
    playSfx('special');
    haptic('impact');
    this.buildUI();
    const extra =
      removedIds.length > 0 ? ` - ${removedIds.length} CUSTOM REMOVED` : '';
    this.showToast(`${count} DEFAULT CHARACTERS RESTORED${extra}`);
  }

  roleTag(char) {
    if (!characterStore.isBuiltin(char.id)) return 'CUSTOM';
    if (char.role === 'player') return 'PLAYER';
    if (char.role === 'boss') return 'BOSS';
    return 'ENEMY';
  }

  buildRosterModal() {
    const w = this.scale.width;
    const h = this.scale.height;
    const ids = characterStore.ids();
    const perPage = 8;
    const totalPages = Math.max(1, Math.ceil(ids.length / perPage));
    this.rosterPage = Phaser.Math.Clamp(this.rosterPage, 0, totalPages - 1);
    const panelW = Math.min(w - 12, 540);
    const panelH = Math.min(h - 30, 430);
    const px = Math.round((w - panelW) / 2);
    const py = Math.round((h - panelH) / 2);

    const modal = this.add.container(0, 0).setDepth(40);
    this.modalRoot = modal;
    const dim = this.add.rectangle(w / 2, h / 2, w, h, 0x050912, 0.82);
    dim.setInteractive(
      new Phaser.Geom.Rectangle(0, 0, w, h),
      Phaser.Geom.Rectangle.Contains
    );
    dim.on('pointerdown', () => {});
    modal.add(dim);
    modal.add(
      this.add
        .rectangle(px + panelW / 2, py + panelH / 2, panelW, panelH, COL.panel, 1)
        .setStrokeStyle(1, COL.borderLight, 1)
    );

    const title = this.makeText(px + 14, py + 22, `CHARACTERS  ${ids.length}`, {
      fontStyle: 'bold',
      fontSize: '13px',
      color: '#fde68a'
    }).setOrigin(0, 0.5);
    modal.add(title);
    this.addModalButton(modal, px + panelW - 10 - 64, py + 8, 64, 28, 'CLOSE', () => this.closeRoster(), 9);

    const cols = 4;
    const rows = 2;
    const gap = 6;
    const pageY = py + panelH - 40;
    const actionY = pageY - 34;
    const gridX = px + 10;
    const gridY = py + 42;
    const gridW = panelW - 20;
    const gridH = actionY - 8 - gridY;
    const cellW = Math.floor((gridW - gap * (cols - 1)) / cols);
    const cellH = Math.floor((gridH - gap * (rows - 1)) / rows);

    for (let i = 0; i < perPage; i++) {
      const idx = this.rosterPage * perPage + i;
      if (idx >= ids.length) break;
      const id = ids[idx];
      const char = characterStore.get(id);
      if (!char) continue;
      const cx = gridX + (i % cols) * (cellW + gap);
      const cy = gridY + Math.floor(i / cols) * (cellH + gap);
      const active = id === this.selectedCharId;

      const card = this.add
        .rectangle(
          cx + cellW / 2,
          cy + cellH / 2,
          cellW,
          cellH,
          active ? 0x263654 : 0x101827,
          1
        )
        .setStrokeStyle(active ? 2 : 1, active ? COL.gold : COL.border, 1);
      card.setInteractive(
        new Phaser.Geom.Rectangle(0, 0, cellW, cellH),
        Phaser.Geom.Rectangle.Contains
      );
      card.on('pointerdown', (pointer, lx, ly, event) => {
        if (event && event.stopPropagation) event.stopPropagation();
        playSfx('click');
        this.pickFromRoster(id);
      });
      modal.add(card);

      const key = `editor-roster-${i}`;
      const cnv = document.createElement('canvas');
      cnv.width = FRAME_W;
      cnv.height = FRAME_H;
      const cctx = cnv.getContext('2d');
      cctx.imageSmoothingEnabled = false;
      drawFrame(cctx, id, 0, 0, 0, FRAME_W, FRAME_H, 1);
      this.extraTexture(key, cnv);

      const availW = cellW - 8;
      const availH = cellH - 28;
      const s = Math.min(availW / FRAME_W, availH / FRAME_H);
      const dispW = Math.max(8, Math.floor(FRAME_W * s));
      const dispH = Math.max(16, Math.floor(FRAME_H * s));
      const img = this.add
        .image(cx + cellW / 2, cy + 4 + availH / 2, key)
        .setDisplaySize(dispW, dispH);
      modal.add(img);

      const nameLabel = char.name.length > 10 ? char.name.slice(0, 10) : char.name;
      const name = this.makeText(cx + cellW / 2, cy + cellH - 14, nameLabel, {
        fontStyle: 'bold',
        fontSize: '9px',
        color: active ? '#fde68a' : '#e5e7eb'
      }).setOrigin(0.5);
      const tag = this.roleTag(char);
      const tagColor = tag === 'BOSS' ? '#f2c14e' : tag === 'PLAYER' ? '#fca5a5' : tag === 'CUSTOM' ? '#99f6e4' : '#c4b5fd';
      const role = this.makeText(cx + cellW / 2, cy + cellH - 4, tag, {
        fontStyle: 'bold',
        fontSize: '7px',
        color: tagColor
      }).setOrigin(0.5);
      modal.add([name, role]);

      // Red X on the card deletes that character from the whole game.
      if (id !== 'player') {
        const delSize = Math.max(16, Math.min(20, Math.floor(cellW * 0.24)));
        const dx = cx + cellW - delSize - 3;
        const dy = cy + 3;
        const delRect = this.add
          .rectangle(dx + delSize / 2, dy + delSize / 2, delSize, delSize, 0x2b1418, 1)
          .setStrokeStyle(1, COL.hit, 0.95);
        delRect.setInteractive(
          new Phaser.Geom.Rectangle(0, 0, delSize, delSize),
          Phaser.Geom.Rectangle.Contains
        );
        delRect.on('pointerdown', (pointer, lx, ly, event) => {
          if (event && event.stopPropagation) event.stopPropagation();
          playSfx('click');
          this.askDeleteCharacter(id);
        });
        const delLabel = this.makeText(dx + delSize / 2, dy + delSize / 2, 'X', {
          fontStyle: 'bold',
          fontSize: '10px',
          color: '#fecdd3'
        }).setOrigin(0.5);
        modal.add([delRect, delLabel]);
      }
    }

    this.addModalButton(modal, px + 14, pageY, 34, 28, '<', () => {
      if (this.rosterPage <= 0) return;
      this.rosterPage -= 1;
      this.buildUI();
    }, 13);
    this.addModalButton(modal, px + panelW - 14 - 34, pageY, 34, 28, '>', () => {
      if (this.rosterPage >= totalPages - 1) return;
      this.rosterPage += 1;
      this.buildUI();
    }, 13);
    const pageText = this.makeText(
      px + panelW / 2,
      pageY + 14,
      `PAGE ${this.rosterPage + 1}/${totalPages}`,
      { fontStyle: 'bold', fontSize: '10px', color: '#94a3b8' }
    ).setOrigin(0.5);
    modal.add(pageText);

    // Reset the cast to the built-in defaults, removing every custom
    // character; the red X on a card deletes that character.
    const restoreW = Math.min(196, Math.floor((panelW - 28) * 0.6));
    const restoreBtn = this.addModalButton(
      modal,
      px + 14,
      actionY,
      restoreW,
      28,
      'RESTORE CHARACTERS',
      () => this.askRestoreCharacters(),
      8
    );
    restoreBtn.rect.setStrokeStyle(1, COL.gold, 0.85);
    restoreBtn.text.setColor('#fde68a');
    const hintX = px + 14 + restoreW + 8;
    if (hintX < px + panelW - 20) {
      const hint = this.makeText(
        hintX,
        actionY + 14,
        'TAP THE RED X ON A CARD\nTO DELETE THAT CHARACTER',
        {
          fontStyle: 'bold',
          fontSize: '7px',
          color: '#94a3b8',
          lineSpacing: 2
        }
      ).setOrigin(0, 0.5);
      modal.add(hint);
    }

    if (this.rosterConfirm) this.buildRosterConfirm(modal);
  }

  /// Confirmation panel over the roster for deleting a character or restoring
  /// the cast to the built-in characters only.
  buildRosterConfirm(modal) {
    const w = this.scale.width;
    const h = this.scale.height;
    const action = this.rosterConfirm;
    const char = action.type === 'delete' ? characterStore.get(action.id) : null;
    const danger = action.type === 'delete';
    const dim = this.add.rectangle(w / 2, h / 2, w, h, 0x050912, 0.78);
    dim.setInteractive(
      new Phaser.Geom.Rectangle(0, 0, w, h),
      Phaser.Geom.Rectangle.Contains
    );
    dim.on('pointerdown', (pointer, lx, ly, event) => {
      if (event && event.stopPropagation) event.stopPropagation();
    });
    modal.add(dim);

    const boxW = Math.min(w - 40, 330);
    const boxH = 158;
    const bx = Math.round((w - boxW) / 2);
    const by = Math.round((h - boxH) / 2);
    modal.add(
      this.add
        .rectangle(bx + boxW / 2, by + boxH / 2, boxW, boxH, COL.panel, 1)
        .setStrokeStyle(2, danger ? COL.hit : COL.gold, 1)
    );

    const name = char ? char.name.slice(0, 16) : 'CHARACTER';
    modal.add(
      this.makeText(w / 2, by + 28, danger ? `DELETE ${name}?` : 'RESTORE CHARACTERS?', {
        fontStyle: 'bold',
        fontSize: '14px',
        color: danger ? '#fecdd3' : '#fde68a'
      }).setOrigin(0.5)
    );
    const message = danger
      ? 'It is removed from the whole game,\nincluding every stage wave that spawns it.'
      : 'Built-ins go back to their defaults.\nEvery new or imported character is removed.';
    modal.add(
      this.makeText(w / 2, by + 68, message, {
        fontSize: '10px',
        color: '#cbd5e1',
        align: 'center',
        lineSpacing: 4
      }).setOrigin(0.5)
    );

    const btnW = Math.floor((boxW - 24 - 10) / 2);
    const btnY = by + boxH - 44;
    const cancel = this.addModalButton(
      modal,
      bx + 12,
      btnY,
      btnW,
      32,
      'CANCEL',
      () => this.cancelRosterConfirm(),
      10
    );
    cancel.rect.setStrokeStyle(1, COL.borderLight, 1);
    const confirm = this.addModalButton(
      modal,
      bx + 12 + btnW + 10,
      btnY,
      btnW,
      32,
      'CONFIRM',
      () => this.confirmRosterAction(),
      10
    );
    if (danger) {
      confirm.rect.setFillStyle(0x2b1418, 1);
      confirm.rect.setStrokeStyle(2, COL.hit, 1);
      confirm.text.setColor('#fecdd3');
    } else {
      confirm.rect.setFillStyle(0x3b2f0b, 1);
      confirm.rect.setStrokeStyle(2, COL.gold, 1);
      confirm.text.setColor('#fde68a');
    }
  }

  // -------------------------------------------------------- arrange frames

  toggleArrangeMode() {
    this.arrangeMode = !this.arrangeMode;
    this.swapSource = null;
    this.stopInteraction();
    haptic('tick');
    this.buildUI();
    if (this.arrangeMode) this.showToast('TAP TWO FRAMES TO SWAP THEM');
  }

  onArrangeFrameTap(slot) {
    if (this.swapSource === null) {
      this.swapSource = slot;
      haptic('tick');
      this.buildUI();
      this.showToast(`PICK ANOTHER FRAME TO SWAP WITH F${slot}`);
      return;
    }
    if (this.swapSource === slot) {
      this.swapSource = null;
      this.buildUI();
      return;
    }
    const a = this.swapSource;
    const b = slot;
    const char = characterStore.get(this.selectedCharId);
    if (char) swapCharacterFrames(char, a, b);
    this.swapSource = null;
    this.selectedFrame = b;
    playSfx('click');
    haptic('impact');
    this.buildUI();
    this.showToast(`SWAPPED F${a} & F${b}`);
  }

  // --------------------------------------------------------- sprite import

  openImagePicker(onImage) {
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
        if (!this.alive) return;
        const img = new Image();
        img.onload = () => {
          if (!this.alive) return;
          onImage(img);
        };
        img.onerror = () => {
          if (this.alive) this.showToast('COULD NOT READ THAT IMAGE');
        };
        img.src = reader.result;
      };
      reader.onerror = () => {
        if (this.alive) this.showToast('COULD NOT READ THAT FILE');
      };
      reader.readAsDataURL(file);
    });
    input.click();
  }

  openImportSpritePicker() {
    this.openImagePicker((img) => this.importSpriteIntoFrame(img));
  }

  /// Map a quantised source image's palette onto the character's palette,
  /// reusing matching or free slots and falling back to the nearest colour.
  /// Returns an index-to-index table from source palette slots to character
  /// palette slots.
  sourceToCharPalette(char, srcPalette) {
    const map = new Int16Array(PALETTE_SIZE);
    const byHex = new Map();
    const charRgb = new Array(PALETTE_SIZE).fill(null);
    for (let i = 1; i < PALETTE_SIZE; i++) {
      const hex = char.palette[i];
      if (typeof hex === 'string' && hex) {
        const low = hex.toLowerCase();
        if (!byHex.has(low)) byHex.set(low, i);
        charRgb[i] = hexToRgb(hex);
      }
    }
    const nearest = (hex) => {
      const rgb = hexToRgb(hex);
      if (!rgb) return 1;
      let best = 1;
      let bestD = Infinity;
      for (let i = 1; i < PALETTE_SIZE; i++) {
        const c = charRgb[i];
        if (!c) continue;
        const d =
          (c[0] - rgb[0]) * (c[0] - rgb[0]) +
          (c[1] - rgb[1]) * (c[1] - rgb[1]) +
          (c[2] - rgb[2]) * (c[2] - rgb[2]);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      return best;
    };
    for (let i = 1; i < PALETTE_SIZE; i++) {
      const hex = srcPalette[i];
      if (typeof hex !== 'string' || !hex) continue;
      const low = hex.toLowerCase();
      let slot = byHex.get(low);
      if (slot === undefined) {
        slot = findFreePaletteSlot(char);
        if (slot < 0) {
          slot = nearest(low);
        } else {
          char.palette[slot] = low;
          byHex.set(low, slot);
          charRgb[slot] = hexToRgb(low);
        }
      }
      map[i] = slot;
    }
    return map;
  }

  importSpriteIntoFrame(img) {
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    if (!iw || !ih) {
      this.showToast('EMPTY IMAGE');
      return;
    }
    const char = characterStore.get(this.selectedCharId);
    if (!char) return;

    const canvas = document.createElement('canvas');
    canvas.width = FRAME_W;
    canvas.height = FRAME_H;
    const ctx = canvas.getContext('2d');
    const scale = Math.min(FRAME_W / iw, FRAME_H / ih);
    const dw = Math.max(1, Math.min(FRAME_W, Math.round(iw * scale)));
    const dh = Math.max(1, Math.min(FRAME_H, Math.round(ih * scale)));
    const dx = Math.floor((FRAME_W - dw) / 2);
    const dy = FRAME_H - dh;
    ctx.imageSmoothingEnabled = scale < 1;
    ctx.clearRect(0, 0, FRAME_W, FRAME_H);
    ctx.drawImage(img, 0, 0, iw, ih, dx, dy, dw, dh);

    const { pixels, palette } = canvasToIndexed(canvas);
    const slotMap = this.sourceToCharPalette(char, palette);
    const slot = this.selectedFrame;
    for (let fy = 0; fy < FRAME_H; fy++) {
      for (let fx = 0; fx < FRAME_W; fx++) {
        const src = pixels[fy * FRAME_W + fx];
        char.pixels[framePixelIndex(slot, fx, fy)] = src ? slotMap[src] || 0 : 0;
      }
    }
    playSfx('impact');
    haptic('impact');
    this.buildUI();
    const role = FRAME_ROLES[slot];
    this.showToast(`SPRITE IMPORTED TO F${slot} ${role ? role.label : ''}`);
  }

  openSheetImportPicker() {
    this.openImagePicker((img) => this.beginSheetImport(img));
  }

  beginSheetImport(img) {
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
    ctx.imageSmoothingEnabled = scale < 1;
    ctx.drawImage(img, 0, 0, w, h);
    this.sheetPending = { canvas, width: w, height: h, cols: 4, rows: 4 };
    this.rosterOpen = false;
    this.cryPickerOpen = false;
    this.stopInteraction();
    haptic('tick');
    this.buildUI();
  }

  cancelSheetImport() {
    this.sheetPending = null;
    this.stopInteraction();
    this.buildUI();
  }

  changeSheetGrid(deltaCols, deltaRows) {
    const st = this.sheetPending;
    if (!st) return;
    if (deltaCols) st.cols = Phaser.Math.Clamp(st.cols + deltaCols, 1, 16);
    if (deltaRows) st.rows = Phaser.Math.Clamp(st.rows + deltaRows, 1, 16);
    haptic('tick');
    this.buildUI();
  }

  applySheetImport() {
    const st = this.sheetPending;
    if (!st) return;
    const char = characterStore.get(this.selectedCharId);
    if (!char) {
      this.sheetPending = null;
      this.buildUI();
      return;
    }
    const total = st.cols * st.rows;
    const count = Math.min(char.frameCount, total);
    const sheet = document.createElement('canvas');
    sheet.width = SHEET_W;
    sheet.height = SHEET_H;
    const sctx = sheet.getContext('2d');
    for (let i = 0; i < count; i++) {
      const r = cellRect(i, st.cols, st.rows, st.width, st.height);
      if (!r || r.w < 1 || r.h < 1) continue;
      const col = i % GRID_COLS;
      const row = Math.floor(i / GRID_COLS);
      const scale = Math.min(FRAME_W / r.w, FRAME_H / r.h);
      const dw = Math.max(1, Math.min(FRAME_W, Math.round(r.w * scale)));
      const dh = Math.max(1, Math.min(FRAME_H, Math.round(r.h * scale)));
      const dx = col * FRAME_W + Math.floor((FRAME_W - dw) / 2);
      const dy = row * FRAME_H + (FRAME_H - dh);
      sctx.imageSmoothingEnabled = scale < 1;
      sctx.drawImage(st.canvas, r.x, r.y, r.w, r.h, dx, dy, dw, dh);
    }
    const { pixels, palette } = canvasToIndexed(sheet);
    const slotMap = this.sourceToCharPalette(char, palette);
    for (let i = 0; i < pixels.length; i++) {
      const src = pixels[i];
      char.pixels[i] = src ? slotMap[src] || 0 : 0;
    }
    this.sheetPending = null;
    this.selectedFrame = 0;
    this.previewOffset = 0;
    this.previewStep = 0;
    this.previewClock = 0;
    this.lastPreviewStep = -1;
    playSfx('special');
    haptic('impact');
    this.buildUI();
    this.showToast(`IMPORTED ${count} FRAMES INTO ${char.name}`);
  }

  buildSheetImportModal() {
    const st = this.sheetPending;
    if (!st) return;
    const w = this.scale.width;
    const h = this.scale.height;
    const panelW = Math.min(w - 12, 620);
    const panelH = Math.min(h - 20, 560);
    const px = Math.round((w - panelW) / 2);
    const py = Math.round((h - panelH) / 2);

    const modal = this.add.container(0, 0).setDepth(40);
    this.modalRoot = modal;
    const dim = this.add.rectangle(w / 2, h / 2, w, h, 0x050912, 0.84);
    dim.setInteractive(
      new Phaser.Geom.Rectangle(0, 0, w, h),
      Phaser.Geom.Rectangle.Contains
    );
    dim.on('pointerdown', () => {});
    modal.add(dim);
    modal.add(
      this.add
        .rectangle(px + panelW / 2, py + panelH / 2, panelW, panelH, COL.panel, 1)
        .setStrokeStyle(1, COL.borderLight, 1)
    );

    const title = this.makeText(px + 14, py + 22, 'IMPORT SPRITE SHEET', {
      fontStyle: 'bold',
      fontSize: '13px',
      color: '#fde68a'
    }).setOrigin(0, 0.5);
    modal.add(title);
    this.addModalButton(modal, px + panelW - 10 - 64, py + 8, 64, 28, 'CANCEL', () => this.cancelSheetImport(), 9);

    const hint = this.makeText(
      px + 14,
      py + 48,
      'Line the grid up with the sprites. Cells fill the frames left to right, top to bottom, in the order listed below.',
      { fontSize: '9px', color: '#94a3b8', wordWrap: { width: panelW - 28 }, lineSpacing: 2 }
    ).setOrigin(0, 0.5);
    modal.add(hint);

    const importChar = characterStore.get(this.selectedCharId);
    const limit = importChar ? importChar.frameCount : FRAME_COUNT;
    const total = st.cols * st.rows;
    const count = Math.min(limit, total);

    const applyY = py + panelH - 44;
    const stepperY = applyY - 40;
    const readoutY = stepperY - 16;
    // Legend between the sheet preview and the readout naming the animation
    // every imported cell lands on, so a sheet can be arranged to suit it.
    const legendRowH = 12;
    const legendRows = Math.max(1, Math.ceil(count / 4));
    const legendH = 18 + legendRows * legendRowH;
    const legendTop = readoutY - 12 - legendH;
    const previewBox = {
      x: px + 12,
      y: py + 66,
      w: panelW - 24,
      h: Math.max(60, legendTop - 8 - (py + 66))
    };
    const previewBg = this.add
      .rectangle(
        previewBox.x + previewBox.w / 2,
        previewBox.y + previewBox.h / 2,
        previewBox.w,
        previewBox.h,
        0x0c1320,
        1
      )
      .setStrokeStyle(1, COL.border, 1);
    modal.add(previewBg);

    const fit = Math.min(previewBox.w / st.width, previewBox.h / st.height);
    const dispW = Math.max(1, st.width * fit);
    const dispH = Math.max(1, st.height * fit);
    const imgX = previewBox.x + (previewBox.w - dispW) / 2;
    const imgY = previewBox.y + (previewBox.h - dispH) / 2;
    this.extraTexture('editor-sheet-src', st.canvas);
    const srcImg = this.add
      .image(imgX, imgY, 'editor-sheet-src')
      .setOrigin(0, 0)
      .setDisplaySize(dispW, dispH);
    modal.add(srcImg);

    const grid = this.add.graphics();
    grid.lineStyle(1, 0xf2c14e, 0.85);
    for (let c = 1; c < st.cols; c++) {
      const gx = Math.round(imgX + (dispW * c) / st.cols) + 0.5;
      grid.lineBetween(gx, imgY, gx, imgY + dispH);
    }
    for (let r = 1; r < st.rows; r++) {
      const gy = Math.round(imgY + (dispH * r) / st.rows) + 0.5;
      grid.lineBetween(imgX, gy, imgX + dispW, gy);
    }
    grid.lineStyle(2, COL.gold, 0.9);
    grid.strokeRect(imgX, imgY, dispW, dispH);
    modal.add(grid);

    modal.add(
      this.add
        .rectangle(px + panelW / 2, legendTop + legendH / 2, panelW - 24, legendH, 0x0c1320, 1)
        .setStrokeStyle(1, COL.border, 1)
    );
    modal.add(
      this.makeText(px + 20, legendTop + 10, 'ANIMATION ORDER - CELLS FILL THESE FRAMES', {
        fontStyle: 'bold',
        fontSize: '8px',
        color: '#fde68a'
      }).setOrigin(0, 0.5)
    );
    const orderCols = 4;
    const orderW = (panelW - 24 - 16) / orderCols;
    for (let slot = 0; slot < count; slot++) {
      const role = FRAME_ROLES[slot];
      const col = slot % orderCols;
      const row = Math.floor(slot / orderCols);
      modal.add(
        this.makeText(
          px + 20 + col * orderW,
          legendTop + 18 + row * legendRowH + legendRowH / 2,
          `F${slot} ${role ? role.label : ''}`,
          {
            fontStyle: 'bold',
            fontSize: '8px',
            color: ATTACK_BY_SLOT[slot] ? '#fca5a5' : '#cbd5e1'
          }
        ).setOrigin(0, 0.5)
      );
    }

    const readout = this.makeText(
      px + panelW / 2,
      readoutY,
      total > limit
        ? `FIRST ${count} OF ${total} CELLS -> FRAMES 0-${count - 1}`
        : `${count} CELL${count === 1 ? '' : 'S'} -> FRAMES 0-${count - 1}`,
      { fontStyle: 'bold', fontSize: '10px', color: '#e5e7eb' }
    ).setOrigin(0.5);
    modal.add(readout);

    let sx = px + 14;
    const buildStepper = (label, value, x, kind) => {
      const lab = this.makeText(x, stepperY + 14, label, {
        fontStyle: 'bold',
        fontSize: '9px',
        color: '#94a3b8'
      }).setOrigin(0, 0.5);
      modal.add(lab);
      this.addModalButton(modal, x + 28, stepperY, 26, 28, '-', () =>
        this.changeSheetGrid(kind === 'cols' ? -1 : 0, kind === 'rows' ? -1 : 0), 13);
      const val = this.makeText(x + 68, stepperY + 14, String(value), {
        fontStyle: 'bold',
        fontSize: '11px',
        color: '#fde68a'
      }).setOrigin(0.5);
      modal.add(val);
      this.addModalButton(modal, x + 82, stepperY, 26, 28, '+', () =>
        this.changeSheetGrid(kind === 'cols' ? 1 : 0, kind === 'rows' ? 1 : 0), 13);
      return 110;
    };
    const w1 = buildStepper('COLS', st.cols, sx, 'cols');
    sx += w1 + 8;
    buildStepper('ROWS', st.rows, sx, 'rows');

    const applyBtn = this.addModalButton(
      modal,
      px + panelW - 12 - 170,
      applyY,
      170,
      32,
      `IMPORT ${count} FRAME${count === 1 ? '' : 'S'}`,
      () => this.applySheetImport(),
      10
    );
    applyBtn.rect.setFillStyle(0x3b2f0b, 1);
    applyBtn.rect.setStrokeStyle(2, COL.gold, 1);
    applyBtn.text.setColor('#fde68a');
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
    const char = characterStore.get(this.selectedCharId);
    const count = char ? char.frameCount : FRAME_COUNT;
    for (let slot = 0; slot < count; slot++) {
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
    const shapes = char.shapes.frames[this.selectedFrame];
    if (!shapes) return;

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
    const role = FRAME_ROLES[this.selectedFrame];
    const frameName = role ? role.label : `F${this.selectedFrame}`;
    const label = `${frameName} ${selectedTarget === 'hitbox' ? 'HITBOX' : 'HURTBOX'} x${selRect.x} y${selRect.y} w${selRect.w} h${selRect.h}`;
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
    const shapes = char.shapes.frames[this.selectedFrame];
    if (!shapes) return null;
    return { attackKey, shapes };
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
    if (this.rosterOpen || this.sheetPending || this.cryPickerOpen) return;

    if (this.mode === 'pixels') {
      if (this.arrangeMode) return;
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
    if (this.rosterOpen || this.sheetPending || this.cryPickerOpen) return;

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
