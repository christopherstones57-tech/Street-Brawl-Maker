// Projects screen: every saved game side by side on this device. Each slot is
// a rounded card with a small skyline banner for its stage weather, its name
// and stats and LOAD / RENAME / DELETE buttons; the active project is
// highlighted. NEW PROJECT and DUPLICATE CURRENT sit along the bottom bar.

import {
  listProjectSlots,
  createProjectSlot,
  duplicateProjectSlot,
  renameProjectSlot,
  loadProjectSlot,
  deleteProjectSlot,
  saveProject
} from '../project/projectStore.js';
import { playSfx } from '../audio/sfx.js';
import { haptic } from '../haptics.js';

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

const COL = {
  bg: 0x0b111d,
  panel: 0x131b2b,
  panelActive: 0x1b2740,
  border: 0x2a3650,
  borderLight: 0x3b4a68,
  gold: 0xf2c14e,
  btn: 0x142033,
  btnActive: 0x263654,
  green: 0x14532d,
  greenStroke: 0x86efac,
  blue: 0x1e3a5f,
  blueStroke: 0x7dd3fc,
  orange: 0x3b2606,
  orangeStroke: 0xfb923c,
  red: 0x2b1216,
  redStroke: 0xfb7185
};

const WEATHER_LABELS = {
  clear: 'Clear',
  rain: 'Rain',
  storm: 'Storm',
  snow: 'Snow',
  fog: 'Fog'
};

const SKY_COLORS = {
  clear: ['#1d4ed8', '#60a5fa'],
  rain: ['#1e293b', '#475569'],
  storm: ['#0f172a', '#334155'],
  snow: ['#64748b', '#cbd5e1'],
  fog: ['#475569', '#94a3b8']
};

/// "just now", "5m ago", "2h ago", "3d ago" for a slot's last save time.
function savedAgo(ms) {
  if (!ms || ms <= 0) return 'not saved yet';
  const diff = Math.max(0, Date.now() - ms);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export class ProjectSlotsScene extends Phaser.Scene {
  constructor() {
    super('ProjectSlots');
  }

  create() {
    this.leaving = false;
    this.destroyed = false;
    this.bgRect = null;
    this.root = null;
    this.overlay = null;
    this.listContainer = null;
    this.buttonRects = [];
    this.listButtonRects = [];
    this.scrollY = 0;
    this.maxScroll = 0;
    this.drag = null;
    this.dialog = null;
    this.renameInput = null;
    this.bannerKeys = [];
    this.bannerSeq = 0;
    this.topH = 44;
    this.bottomH = 56;

    this.cameras.main.setBackgroundColor(COL.bg);
    this.cameras.resize(this.scale.width, this.scale.height);

    this.input.keyboard.on('keydown-ESC', this.onEscape, this);
    this.input.keyboard.addCapture([27]);
    this.scale.on('resize', this.onResize, this);
    this.input.on('pointerdown', this.onPointerDown, this);
    this.input.on('pointermove', this.onPointerMove, this);
    this.input.on('pointerup', this.onPointerUp, this);
    this.input.on('pointerupoutside', this.onPointerUp, this);
    this.input.on('wheel', this.onWheel, this);
    this.events.once('shutdown', this.cleanup, this);

    this.buildUI();
  }

  cleanup() {
    this.destroyed = true;
    this.input.keyboard.off('keydown-ESC', this.onEscape, this);
    this.scale.off('resize', this.onResize, this);
    this.input.off('pointerdown', this.onPointerDown, this);
    this.input.off('pointermove', this.onPointerMove, this);
    this.input.off('pointerup', this.onPointerUp, this);
    this.input.off('pointerupoutside', this.onPointerUp, this);
    this.input.off('wheel', this.onWheel, this);
    this.closeRenameInput();
    this.removeBannerTextures();
    for (const obj of [this.listContainer, this.root, this.overlay, this.bgRect]) {
      if (obj) obj.destroy();
    }
    this.listContainer = null;
    this.root = null;
    this.overlay = null;
    this.bgRect = null;
  }

  removeBannerTextures() {
    for (const key of this.bannerKeys) {
      if (this.textures.exists(key)) this.textures.remove(key);
    }
    this.bannerKeys = [];
  }

  onResize() {
    if (this.leaving) return;
    this.cameras.resize(this.scale.width, this.scale.height);
    this.buildUI();
  }

  onEscape() {
    if (this.dialog) {
      this.closeDialog();
      return;
    }
    if (this.leaving) return;
    this.goBack();
  }

  goBack() {
    if (this.leaving) return;
    this.leaving = true;
    haptic('tick');
    saveProject();
    this.scene.start('Project');
  }

  makeText(x, y, value, style, container = this.root) {
    const t = this.add
      .text(x, y, value, { fontFamily: FONT, ...style })
      .setResolution(2);
    if (container) container.add(t);
    return t;
  }

  addButton(x, y, w, h, label, onClick, fontSize, opts = {}, container = this.root) {
    const fill = opts.fill !== undefined ? opts.fill : COL.btn;
    const stroke = opts.stroke !== undefined ? opts.stroke : COL.border;
    const color = opts.text !== undefined ? opts.text : '#cbd5e1';
    const disabled = Boolean(opts.disabled);
    const rect = this.add
      .rectangle(x + w / 2, y + h / 2, w, h, fill, 1)
      .setStrokeStyle(opts.active ? 2 : 1, stroke, 1);
    if (!disabled) {
      rect.setInteractive(
        new Phaser.Geom.Rectangle(0, 0, w, h),
        Phaser.Geom.Rectangle.Contains
      );
      rect.on('pointerdown', (pointer, lx, ly, event) => {
        if (event && event.stopPropagation) event.stopPropagation();
        playSfx('click');
        onClick();
      });
    }
    const text = this.makeText(
      x + w / 2,
      y + h / 2,
      label,
      {
        fontStyle: 'bold',
        fontSize: `${fontSize}px`,
        color: disabled ? '#64748b' : color
      },
      null
    ).setOrigin(0.5);
    container.add([rect, text]);
    const list = container === this.listContainer ? this.listButtonRects : this.buttonRects;
    list.push({ x, y, w, h });
    return { rect, text, x, y, w, h };
  }

  showToast(message, tone = 'ok') {
    const toast = this.add
      .text(this.scale.width / 2, 62, message, {
        fontFamily: FONT,
        fontStyle: 'bold',
        fontSize: '12px',
        color: '#ffffff',
        backgroundColor: tone === 'bad' ? '#b91c1c' : '#14532d',
        padding: { x: 10, y: 5 }
      })
      .setOrigin(0.5)
      .setDepth(40);
    this.tweens.add({
      targets: toast,
      alpha: 0,
      delay: 1300,
      duration: 300,
      onComplete: () => toast.destroy()
    });
  }

  // ---------------------------------------------------------------- layout

  buildUI() {
    this.closeRenameInput();
    this.buttonRects = [];
    this.listButtonRects = [];
    this.removeBannerTextures();
    for (const obj of [this.listContainer, this.root, this.overlay, this.bgRect]) {
      if (obj) obj.destroy();
    }
    this.listContainer = null;
    this.root = null;
    this.overlay = null;

    const w = this.scale.width;
    const h = this.scale.height;
    this.w = w;
    this.h = h;

    this.bgRect = this.add.rectangle(0, 0, w, h, COL.bg, 1).setOrigin(0, 0).setDepth(0);

    const bodyTop = this.topH;
    const bodyH = Math.max(60, h - this.topH - this.bottomH);
    this.listContainer = this.add.container(0, bodyTop).setDepth(5);

    const info = listProjectSlots();
    const cards = [];
    for (const slot of info.slots) {
      cards.push({ kind: 'slot', slot, active: slot.id === info.active });
    }
    for (let i = info.slots.length; i < info.max; i++) {
      cards.push({ kind: 'empty', index: i });
    }

    const wide = w >= 760;
    const cols = wide ? 2 : 1;
    const margin = 10;
    const gap = 8;
    const cardW = cols === 2 ? Math.floor((w - margin * 2 - gap) / 2) : Math.min(w - margin * 2, 560);
    this.sideButtons = cardW >= 430;
    const cardH = this.sideButtons ? 78 : 118;

    const placed = [];
    for (let i = 0; i < cards.length; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = cols === 2 ? margin + col * (cardW + gap) : Math.round((w - cardW) / 2);
      const y = 8 + row * (cardH + gap);
      placed.push({ card: cards[i], x, y, w: cardW, h: cardH });
    }
    const rows = Math.max(1, Math.ceil(cards.length / cols));
    const contentH = 8 + rows * (cardH + gap) + 4;
    this.maxScroll = Math.max(0, contentH - bodyH);
    this.scrollY = Phaser.Math.Clamp(this.scrollY, 0, this.maxScroll);
    this.listContainer.y = bodyTop - this.scrollY;
    this.bodyTop = bodyTop;
    this.bodyH = bodyH;

    for (const entry of placed) {
      if (entry.card.kind === 'slot') this.buildSlotCard(entry);
      else this.buildEmptyCard(entry);
    }

    // Top bar: BACK and the MY PROJECTS title.
    this.root = this.add.container(0, 0).setDepth(10);
    this.root.add(this.add.rectangle(0, 0, w, this.topH, 0x101827, 1).setOrigin(0, 0));
    this.root.add(
      this.add.rectangle(0, this.topH - 2, w, 2, COL.gold, 0.9).setOrigin(0, 0)
    );
    const back = this.addButton(6, 6, 58, 32, 'BACK', () => this.goBack(), 11, {
      stroke: COL.gold,
      text: '#fde68a'
    });
    back.rect.setStrokeStyle(2, COL.gold, 0.9);
    this.makeText(76, this.topH / 2, 'MY PROJECTS', {
      fontStyle: 'bold',
      fontSize: '13px',
      color: '#fde68a'
    }).setOrigin(0, 0.5);

    // Bottom bar: NEW PROJECT and DUPLICATE CURRENT.
    const barY = h - this.bottomH;
    this.root.add(this.add.rectangle(0, barY, w, this.bottomH, 0x101827, 1).setOrigin(0, 0));
    this.root.add(this.add.rectangle(0, barY, w, 2, COL.gold, 0.9).setOrigin(0, 0));
    const bw = Math.min(260, Math.floor((w - margin * 2 - gap) / 2));
    const bx = Math.round((w - bw * 2 - gap) / 2);
    const by = barY + 12;
    this.addButton(bx, by, bw, 32, 'NEW PROJECT', () => this.onCreate(), 11, {
      fill: COL.green,
      stroke: COL.greenStroke,
      text: '#dcfce7'
    });
    this.addButton(bx + bw + gap, by, bw, 32, 'DUPLICATE CURRENT', () => this.onDuplicate(), 10, {
      stroke: COL.blueStroke,
      text: '#bae6fd'
    });

    this.overlay = this.add.container(0, 0).setDepth(20);
    if (this.dialog) this.buildDialog();
  }

  /// Small skyline banner for a slot card, tinted by its stage weather.
  makeBannerTexture(weather) {
    const bw = 96;
    const bh = 28;
    const canvas = document.createElement('canvas');
    canvas.width = bw;
    canvas.height = bh;
    const ctx = canvas.getContext('2d');
    const sky = SKY_COLORS[weather] || SKY_COLORS.clear;
    const grad = ctx.createLinearGradient(0, 0, 0, bh);
    grad.addColorStop(0, sky[0]);
    grad.addColorStop(1, sky[1]);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, bw, bh);

    // Skyline: blocky buildings of varying height along the bottom.
    ctx.fillStyle = weather === 'snow' || weather === 'fog' ? '#334155' : '#0f172a';
    const heights = [10, 16, 8, 13, 18, 9, 14, 11, 17, 7, 12, 15];
    let x = 0;
    let i = 0;
    while (x < bw) {
      const w = 8 + ((i * 5) % 7);
      ctx.fillRect(x, bh - heights[i % heights.length], w, heights[i % heights.length]);
      x += w + 1;
      i += 1;
    }

    if (weather === 'rain' || weather === 'storm') {
      ctx.strokeStyle = 'rgba(191, 219, 254, 0.8)';
      ctx.lineWidth = 1;
      for (let k = 0; k < 12; k++) {
        const rx = (k * 11 + 4) % bw;
        const ry = (k * 7 + 2) % (bh - 9);
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 2, ry + 5);
        ctx.stroke();
      }
      if (weather === 'storm') {
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(66, 2);
        ctx.lineTo(59, 11);
        ctx.lineTo(66, 11);
        ctx.lineTo(58, 20);
        ctx.stroke();
      }
    } else if (weather === 'snow') {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
      for (let k = 0; k < 14; k++) {
        ctx.beginPath();
        ctx.arc((k * 9 + 5) % bw, (k * 13 + 4) % (bh - 6), 1.2, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (weather === 'fog') {
      ctx.fillStyle = 'rgba(226, 232, 240, 0.45)';
      ctx.fillRect(0, 8, bw, 5);
      ctx.fillRect(0, 17, bw, 5);
    } else {
      ctx.fillStyle = 'rgba(253, 224, 71, 0.9)';
      ctx.beginPath();
      ctx.arc(14, 9, 5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.strokeStyle = 'rgba(42, 54, 80, 1)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, bw - 2, bh - 2);

    this.bannerSeq += 1;
    const key = `slots-banner-${this.bannerSeq}`;
    this.textures.addCanvas(key, canvas);
    this.bannerKeys.push(key);
    return key;
  }

  buildSlotCard(entry) {
    const { slot, active } = entry.card;
    const { x, y, w, h } = entry;
    const container = this.listContainer;
    const pad = 10;

    const g = this.add.graphics();
    g.fillStyle(active ? COL.panelActive : COL.panel, 1);
    g.fillRoundedRect(x, y, w, h, 10);
    g.lineStyle(active ? 3 : 1, active ? COL.gold : COL.border, 1);
    g.strokeRoundedRect(x, y, w, h, 10);
    container.add(g);

    // Banner strip drawn from the slot's stage skyline and weather.
    const key = this.makeBannerTexture(slot.stats.weather);
    const banner = this.add
      .image(x + pad, y + pad, key)
      .setOrigin(0, 0)
      .setDisplaySize(96, 28);
    container.add(banner);

    const nameX = x + pad + 96 + 8;
    const shownName = slot.name.length > 16 ? `${slot.name.slice(0, 15)}…` : slot.name;
    const name = this.makeText(
      nameX,
      y + pad + 3,
      shownName,
      { fontStyle: 'bold', fontSize: '13px', color: active ? '#fde68a' : '#e5e7eb' },
      container
    ).setOrigin(0, 0);
    if (active) {
      const bx = Math.min(nameX + name.width + 8, x + w - pad - 48);
      const badge = this.add.graphics();
      badge.fillStyle(0x3b2f0b, 1);
      badge.fillRoundedRect(bx, y + pad + 1, 46, 15, 4);
      badge.lineStyle(1, COL.gold, 1);
      badge.strokeRoundedRect(bx, y + pad + 1, 46, 15, 4);
      container.add(badge);
      this.makeText(
        bx + 23,
        y + pad + 8.5,
        'ACTIVE',
        { fontStyle: 'bold', fontSize: '8px', color: '#fde68a' },
        container
      ).setOrigin(0.5);
    }

    const weather = WEATHER_LABELS[slot.stats.weather] || slot.stats.weather || 'Clear';
    const statsLine = `HI ${String(slot.stats.highScore).padStart(6, '0')}  \u00b7  ${slot.stats.characters} CHARS  \u00b7  ${slot.stats.props} PROPS  \u00b7  ${slot.stats.waves} WAVES  \u00b7  ${weather.toUpperCase()}  \u00b7  SAVED ${savedAgo(slot.savedAt).toUpperCase()}`;

    const side = this.sideButtons;
    const buttonsW = side ? 196 : w - pad * 2;
    const statsX = side ? x + pad : x + pad;
    const statsY = side ? y + pad + 36 : y + pad + 34;
    this.makeText(
      statsX,
      statsY,
      statsLine,
      {
        fontStyle: 'bold',
        fontSize: '8px',
        color: '#94a3b8',
        wordWrap: { width: side ? w - pad * 2 - buttonsW - 10 : w - pad * 2 },
        lineSpacing: 2
      },
      container
    ).setOrigin(0, 0);

    const bh = 26;
    if (side) {
      const bx = x + w - pad - 196;
      const by = y + Math.round((h - bh) / 2);
      this.addButton(bx, by, 54, bh, 'LOAD', () => this.onLoad(slot.id, active), 9, {
        fill: active ? COL.panel : COL.green,
        stroke: active ? COL.border : COL.greenStroke,
        text: active ? '#94a3b8' : '#dcfce7',
        disabled: active
      }, container);
      this.addButton(bx + 58, by, 72, bh, 'RENAME', () => this.openDialog('rename', slot), 9, {
        stroke: COL.gold,
        text: '#fde68a'
      }, container);
      this.addButton(bx + 134, by, 62, bh, 'DELETE', () => this.openDialog('delete', slot), 9, {
        fill: COL.red,
        stroke: COL.redStroke,
        text: '#fecdd3'
      }, container);
    } else {
      const bw = Math.floor((w - pad * 2 - 12) / 3);
      const by = y + h - pad - bh + 2;
      this.addButton(x + pad, by, bw, bh, 'LOAD', () => this.onLoad(slot.id, active), 9, {
        fill: active ? COL.panel : COL.green,
        stroke: active ? COL.border : COL.greenStroke,
        text: active ? '#94a3b8' : '#dcfce7',
        disabled: active
      }, container);
      this.addButton(x + pad + bw + 6, by, bw, bh, 'RENAME', () => this.openDialog('rename', slot), 9, {
        stroke: COL.gold,
        text: '#fde68a'
      }, container);
      this.addButton(x + pad + (bw + 6) * 2, by, bw, bh, 'DELETE', () => this.openDialog('delete', slot), 9, {
        fill: COL.red,
        stroke: COL.redStroke,
        text: '#fecdd3'
      }, container);
    }
  }

  buildEmptyCard(entry) {
    const { x, y, w, h } = entry;
    const container = this.listContainer;
    const g = this.add.graphics();
    g.fillStyle(0x0f1626, 1);
    g.fillRoundedRect(x, y, w, h, 10);
    g.lineStyle(1, COL.border, 1);
    g.strokeRoundedRect(x, y, w, h, 10);
    container.add(g);

    const hit = this.add
      .rectangle(x + w / 2, y + h / 2, w, h, 0x000000, 0)
      .setInteractive(new Phaser.Geom.Rectangle(0, 0, w, h), Phaser.Geom.Rectangle.Contains);
    hit.on('pointerdown', (pointer, lx, ly, event) => {
      if (event && event.stopPropagation) event.stopPropagation();
      playSfx('click');
      this.onCreate();
    });
    container.add(hit);

    this.makeText(
      x + w / 2,
      y + h / 2,
      'EMPTY SLOT - tap to create',
      { fontStyle: 'bold', fontSize: '11px', color: '#64748b' },
      container
    ).setOrigin(0.5);
  }

  // -------------------------------------------------------------- scrolling

  isOverButton(pointer) {
    for (const r of this.buttonRects) {
      if (pointer.x >= r.x && pointer.x <= r.x + r.w && pointer.y >= r.y && pointer.y <= r.y + r.h) {
        return true;
      }
    }
    return false;
  }

  /// Buttons in the scrolling list move with it, so translate before testing.
  isOverListButton(pointer) {
    const y = pointer.y + this.scrollY - this.bodyTop;
    for (const r of this.listButtonRects || []) {
      if (pointer.x >= r.x && pointer.x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return true;
    }
    return false;
  }

  onPointerDown(pointer) {
    if (this.dialog) return;
    if (pointer.y < this.topH || pointer.y > this.topH + this.bodyH) return;
    if (this.isOverButton(pointer) || this.isOverListButton(pointer)) return;
    this.drag = { pointerId: pointer.id, startY: pointer.y, startScroll: this.scrollY };
  }

  onPointerMove(pointer) {
    if (!this.drag || pointer.id !== this.drag.pointerId || !pointer.isDown) return;
    this.setScroll(this.drag.startScroll - (pointer.y - this.drag.startY));
  }

  onPointerUp(pointer) {
    if (this.drag && pointer.id === this.drag.pointerId) this.drag = null;
  }

  onWheel(pointer, gameObjects, deltaX, deltaY) {
    if (this.dialog) return;
    this.setScroll(this.scrollY + (deltaY || 0) * 0.6);
  }

  setScroll(value) {
    this.scrollY = Phaser.Math.Clamp(value, 0, this.maxScroll);
    if (this.listContainer) this.listContainer.y = this.bodyTop - this.scrollY;
  }

  // ---------------------------------------------------------------- actions

  onLoad(id, active) {
    if (active) return;
    const result = loadProjectSlot(id);
    if (!result.ok) {
      this.showToast(result.error || 'Could not load that project.', 'bad');
      return;
    }
    haptic('impact');
    playSfx('special');
    this.scrollY = 0;
    this.buildUI();
    this.showToast('Project loaded.');
  }

  onCreate() {
    const result = createProjectSlot();
    if (!result.ok) {
      this.showToast(result.error || 'Could not create a project.', 'bad');
      return;
    }
    haptic('impact');
    playSfx('special');
    this.buildUI();
    this.showToast('New project created.');
  }

  onDuplicate() {
    const result = duplicateProjectSlot();
    if (!result.ok) {
      this.showToast(result.error || 'Could not duplicate the project.', 'bad');
      return;
    }
    haptic('impact');
    this.buildUI();
    this.showToast('Project duplicated.');
  }

  // ---------------------------------------------------------------- dialogs

  openDialog(type, slot) {
    this.dialog = { type, id: slot.id, name: slot.name };
    haptic('tick');
    this.buildDialog();
  }

  closeDialog() {
    if (this.renameInput) this.closeRenameInput();
    this.dialog = null;
    if (this.overlay) {
      this.overlay.removeAll(true);
    }
  }

  closeRenameInput() {
    if (this.renameInput) {
      if (this.renameInput.parentNode) this.renameInput.parentNode.removeChild(this.renameInput);
      this.renameInput = null;
    }
  }

  confirmDialog() {
    const dialog = this.dialog;
    if (!dialog) return;
    if (dialog.type === 'rename') {
      const value = this.renameInput ? this.renameInput.value : '';
      const result = renameProjectSlot(dialog.id, value);
      if (!result.ok) {
        this.showToast(result.error || 'Could not rename the project.', 'bad');
        return;
      }
      this.closeDialog();
      haptic('tick');
      this.buildUI();
      this.showToast('Project renamed.');
      return;
    }
    if (dialog.type === 'delete') {
      const result = deleteProjectSlot(dialog.id);
      if (!result.ok) {
        this.showToast(result.error || 'Could not delete the project.', 'bad');
        return;
      }
      this.closeDialog();
      haptic('impact');
      this.buildUI();
      this.showToast('Project deleted.');
    }
  }

  buildDialog() {
    const dialog = this.dialog;
    if (!dialog || !this.overlay) return;
    this.overlay.removeAll(true);
    this.closeRenameInput();

    const w = this.scale.width;
    const h = this.scale.height;
    const overlay = this.overlay;

    const dim = this.add.rectangle(w / 2, h / 2, w, h, 0x050912, 0.82);
    dim.setInteractive(new Phaser.Geom.Rectangle(0, 0, w, h), Phaser.Geom.Rectangle.Contains);
    dim.on('pointerdown', () => {});
    overlay.add(dim);

    const panelW = Math.min(w - 40, 340);
    const panelH = dialog.type === 'rename' ? 176 : 168;
    const px = Math.round((w - panelW) / 2);
    const py = Math.round((h - panelH) / 2);

    const panel = this.add
      .rectangle(px + panelW / 2, py + panelH / 2, panelW, panelH, COL.panel, 1)
      .setStrokeStyle(2, COL.gold, 1);
    overlay.add(panel);

    this.makeText(
      w / 2,
      py + 24,
      dialog.type === 'rename' ? 'RENAME PROJECT' : 'DELETE PROJECT',
      { fontStyle: 'bold', fontSize: '14px', color: '#fde68a' },
      overlay
    ).setOrigin(0.5);

    if (dialog.type === 'rename') {
      this.makeText(
        w / 2,
        py + 46,
        'Give this project a new name.',
        { fontSize: '10px', color: '#94a3b8' },
        overlay
      ).setOrigin(0.5);
      this.openRenameInput(px + 24, py + 62, panelW - 48, 34, dialog.name);
    } else {
      this.makeText(
        w / 2,
        py + 58,
        `Delete "${dialog.name.length > 18 ? `${dialog.name.slice(0, 17)}…` : dialog.name}"?`,
        { fontStyle: 'bold', fontSize: '12px', color: '#e5e7eb', align: 'center' },
        overlay
      ).setOrigin(0.5);
      this.makeText(
        w / 2,
        py + 78,
        'This cannot be undone.',
        { fontSize: '10px', color: '#94a3b8' },
        overlay
      ).setOrigin(0.5);
    }

    const bw = Math.floor((panelW - 24 - 12) / 2);
    const by = py + panelH - 22 - 34;
    this.addButton(px + 24, by, bw, 34, 'CANCEL', () => this.closeDialog(), 10, {
      stroke: COL.borderLight,
      text: '#cbd5e1'
    }, overlay);
    if (dialog.type === 'rename') {
      const confirm = this.addButton(px + 24 + bw + 12, by, bw, 34, 'CONFIRM', () => this.confirmDialog(), 10, {
        fill: 0x3b2f0b,
        stroke: COL.gold,
        text: '#fde68a'
      }, overlay);
      confirm.rect.setStrokeStyle(2, COL.gold, 1);
    } else {
      const confirm = this.addButton(px + 24 + bw + 12, by, bw, 34, 'CONFIRM', () => this.confirmDialog(), 10, {
        fill: COL.red,
        stroke: COL.redStroke,
        text: '#fecdd3'
      }, overlay);
      confirm.rect.setStrokeStyle(2, COL.redStroke, 1);
    }
  }

  openRenameInput(x, y, w, h, value) {
    const canvas = this.game.canvas;
    const rect = canvas.getBoundingClientRect();
    const sx = rect.width / Math.max(1, this.scale.width);
    const sy = rect.height / Math.max(1, this.scale.height);

    const input = document.createElement('input');
    input.type = 'text';
    input.maxLength = 24;
    input.value = value;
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
    input.style.fontSize = `${Math.round(14 * sy)}px`;
    input.style.outline = 'none';
    input.style.boxSizing = 'border-box';
    document.body.appendChild(input);
    this.renameInput = input;
    input.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        this.confirmDialog();
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        this.closeDialog();
      }
    });
    window.setTimeout(() => {
      if (!this.renameInput) return;
      input.focus();
      input.select();
    }, 20);
  }
}
