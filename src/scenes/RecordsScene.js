// RECORDS screen: the active project's personal bests gathered in one place —
// high score, best combo, fastest clear time, most enemies defeated and most
// props smashed in a single run — each with the date it was set and a gold
// crown while it holds a best. A RESET RECORDS button clears them after a
// confirm panel. Styled like the MY PROJECTS screen.

import { getRecords, resetRecords } from '../project/projectStore.js';
import { playSfx } from '../audio/sfx.js';
import { haptic } from '../haptics.js';

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

const COL = {
  bg: 0x0b111d,
  bar: 0x101827,
  panel: 0x131b2b,
  border: 0x2a3650,
  borderLight: 0x3b4a68,
  gold: 0xf2c14e,
  btn: 0x142033,
  red: 0x2b1216,
  redStroke: 0xfb7185
};

/// "1:07" for a run's clear time.
function formatTime(ms) {
  const total = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/// "SET 1 JAN 2027" for the day a record was made.
function formatSetDate(ms) {
  if (!ms || ms <= 0) return 'NOT SET YET';
  try {
    const d = new Date(ms);
    const date = d.toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    });
    return `SET ${date.toUpperCase()}`;
  } catch {
    return `SET ${new Date(ms).toDateString().toUpperCase()}`;
  }
}

export class RecordsScene extends Phaser.Scene {
  constructor() {
    super('Records');
  }

  create() {
    this.leaving = false;
    this.root = null;
    this.listContainer = null;
    this.overlay = null;
    this.confirmOpen = false;
    this.scrollY = 0;
    this.maxScroll = 0;
    this.drag = null;
    this.topH = 44;
    this.bottomH = 68;
    this.bodyTop = 0;
    this.bodyH = 0;
    this.cardRects = [];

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
    this.input.keyboard.off('keydown-ESC', this.onEscape, this);
    this.scale.off('resize', this.onResize, this);
    this.input.off('pointerdown', this.onPointerDown, this);
    this.input.off('pointermove', this.onPointerMove, this);
    this.input.off('pointerup', this.onPointerUp, this);
    this.input.off('pointerupoutside', this.onPointerUp, this);
    this.input.off('wheel', this.onWheel, this);
    for (const obj of [this.listContainer, this.root, this.overlay]) {
      if (obj) obj.destroy();
    }
    this.listContainer = null;
    this.root = null;
    this.overlay = null;
  }

  onResize() {
    if (this.leaving) return;
    this.cameras.resize(this.scale.width, this.scale.height);
    this.buildUI();
  }

  onEscape() {
    if (this.confirmOpen) {
      this.closeConfirm();
      return;
    }
    this.goBack();
  }

  goBack() {
    if (this.leaving) return;
    this.leaving = true;
    haptic('tick');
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
    const rect = this.add
      .rectangle(x + w / 2, y + h / 2, w, h, fill, 1)
      .setStrokeStyle(2, stroke, 1);
    rect.setInteractive(
      new Phaser.Geom.Rectangle(0, 0, w, h),
      Phaser.Geom.Rectangle.Contains
    );
    rect.on('pointerdown', (pointer, lx, ly, event) => {
      if (event && event.stopPropagation) event.stopPropagation();
      playSfx('click');
      onClick();
    });
    const text = this.add
      .text(x + w / 2, y + h / 2, label, {
        fontFamily: FONT,
        fontStyle: 'bold',
        fontSize: `${fontSize}px`,
        color
      })
      .setResolution(2)
      .setOrigin(0.5);
    container.add([rect, text]);
    return { rect, text, x, y, w, h };
  }

  // ------------------------------------------------------------------- cards

  recordList() {
    const r = getRecords();
    return [
      {
        name: 'HIGH SCORE',
        value: String(r.highScore).padStart(6, '0'),
        at: r.highScoreAt,
        set: r.highScore > 0,
        icon: 'trophy'
      },
      {
        name: 'BEST COMBO',
        value: String(r.bestCombo),
        at: r.bestComboAt,
        set: r.bestCombo > 0,
        icon: 'links'
      },
      {
        name: 'FASTEST CLEAR',
        value: r.clearTimeMs > 0 ? formatTime(r.clearTimeMs) : '--:--',
        at: r.clearTimeAt,
        set: r.clearTimeMs > 0,
        icon: 'stopwatch'
      },
      {
        name: 'MOST ENEMIES DEFEATED',
        value: String(r.enemies),
        at: r.enemiesAt,
        set: r.enemies > 0,
        icon: 'skull'
      },
      {
        name: 'MOST PROPS SMASHED',
        value: String(r.props),
        at: r.propsAt,
        set: r.props > 0,
        icon: 'brick'
      }
    ];
  }

  /// A small line icon drawn inside the record card's circular badge.
  drawGlyph(g, kind, cx, cy, color) {
    g.lineStyle(2, color, 1);
    if (kind === 'trophy') {
      g.fillStyle(color, 1);
      g.fillRoundedRect(cx - 5, cy - 8, 10, 8, 2);
      g.fillRect(cx - 1, cy, 2, 4);
      g.fillRect(cx - 4, cy + 4, 8, 2);
      g.strokeCircle(cx - 6, cy - 5, 2.5);
      g.strokeCircle(cx + 6, cy - 5, 2.5);
    } else if (kind === 'links') {
      g.strokeCircle(cx - 3, cy, 3.5);
      g.strokeCircle(cx + 3, cy, 3.5);
    } else if (kind === 'stopwatch') {
      g.strokeCircle(cx, cy + 1, 6);
      g.fillStyle(color, 1);
      g.fillRect(cx - 1.5, cy - 9, 3, 2);
      g.beginPath();
      g.moveTo(cx, cy + 1);
      g.lineTo(cx, cy - 4);
      g.moveTo(cx, cy + 1);
      g.lineTo(cx + 4, cy + 1);
      g.strokePath();
    } else if (kind === 'skull') {
      g.fillStyle(color, 1);
      g.fillCircle(cx, cy - 1, 6);
      g.fillRect(cx - 3, cy + 3, 6, 4);
      g.fillStyle(COL.panel, 1);
      g.fillCircle(cx - 2.3, cy - 1, 1.6);
      g.fillCircle(cx + 2.3, cy - 1, 1.6);
      g.fillRect(cx - 2, cy + 4, 1, 3);
      g.fillRect(cx + 1, cy + 4, 1, 3);
    } else if (kind === 'brick') {
      g.fillStyle(color, 1);
      g.fillRect(cx - 7, cy - 4, 14, 8);
      g.lineStyle(1.5, COL.panel, 1);
      g.beginPath();
      g.moveTo(cx - 7, cy);
      g.lineTo(cx + 7, cy);
      g.moveTo(cx - 2, cy - 4);
      g.lineTo(cx - 2, cy);
      g.moveTo(cx + 2, cy);
      g.lineTo(cx + 2, cy + 4);
      g.strokePath();
    }
  }

  drawCrown(g, x, y, color) {
    g.fillStyle(color, 1);
    g.fillTriangle(x - 8, y + 7, x - 8, y - 2, x - 3, y + 3);
    g.fillTriangle(x - 5, y + 7, x, y - 5, x + 5, y + 7);
    g.fillTriangle(x + 3, y + 3, x + 8, y - 2, x + 8, y + 7);
    g.fillRect(x - 8, y + 6, 16, 3);
  }

  drawCard(card, x, y, w, h) {
    const container = this.listContainer;
    const g = this.add.graphics();
    g.fillStyle(COL.panel, 1);
    g.fillRoundedRect(x, y, w, h, 12);
    g.lineStyle(card.set ? 2 : 1, card.set ? COL.borderLight : COL.border, 1);
    g.strokeRoundedRect(x, y, w, h, 12);

    // Circular badge with the record's subject icon.
    const bx = x + 34;
    const by = y + h / 2;
    g.fillStyle(0x0b1220, 1);
    g.fillCircle(bx, by, 19);
    g.lineStyle(1.5, card.set ? COL.gold : COL.borderLight, 1);
    g.strokeCircle(bx, by, 19);
    this.drawGlyph(g, card.icon, bx, by, card.set ? COL.gold : 0x64748b);
    if (card.set) this.drawCrown(g, x + w - 24, y + 14, COL.gold);
    container.add(g);

    this.makeText(
      x + 64,
      y + 14,
      card.name,
      { fontStyle: 'bold', fontSize: w < 280 ? '10px' : '12px', color: '#e5e7eb' },
      container
    ).setOrigin(0, 0.5);

    this.makeText(
      x + 64,
      y + 40,
      card.value,
      {
        fontStyle: 'bold',
        fontSize: w < 280 ? '20px' : '24px',
        color: '#fde047',
        stroke: '#3b0a0a',
        strokeThickness: 4
      },
      container
    ).setOrigin(0, 0.5);

    this.makeText(
      x + 66,
      y + h - 13,
      formatSetDate(card.at),
      { fontStyle: 'bold', fontSize: '9px', color: '#94a3b8' },
      container
    ).setOrigin(0, 0.5);
  }

  // --------------------------------------------------------------------- UI

  buildUI() {
    for (const obj of [this.listContainer, this.root, this.overlay]) {
      if (obj) obj.destroy();
    }
    const w = this.scale.width;
    const h = this.scale.height;

    this.root = this.add.container(0, 0).setDepth(10);
    this.overlay = this.add.container(0, 0).setDepth(30);
    this.root.add(this.add.rectangle(0, 0, w, h, COL.bg, 1).setOrigin(0, 0));

    // Top bar: BACK and the RECORDS title.
    this.root.add(this.add.rectangle(0, 0, w, this.topH, COL.bar, 1).setOrigin(0, 0));
    this.root.add(
      this.add.rectangle(0, this.topH - 2, w, 2, COL.gold, 0.9).setOrigin(0, 0)
    );
    const back = this.addButton(6, 6, 58, 32, 'BACK', () => this.goBack(), 10, {
      stroke: COL.gold,
      text: '#fde68a'
    });
    back.rect.setStrokeStyle(2, COL.gold, 0.9);
    this.makeText(w / 2, this.topH / 2 - 1, 'RECORDS', {
      fontStyle: 'bold',
      fontSize: `${Phaser.Math.Clamp(Math.floor(w * 0.045), 15, 22)}px`,
      color: '#fde68a',
      stroke: '#05070d',
      strokeThickness: 4
    }).setOrigin(0.5);

    this.bodyTop = this.topH + 10;
    this.bodyH = Math.max(80, h - this.bodyTop - this.bottomH);
    this.listContainer = this.add.container(0, this.bodyTop).setDepth(12);

    const cards = this.recordList();
    const wide = w >= 700;
    const margin = 12;
    const gap = 10;
    const cols = wide ? 2 : 1;
    const cardW = Math.floor((w - margin * 2 - gap * (cols - 1)) / cols);
    const cardH = wide ? 92 : 86;
    let contentH = 0;
    for (let i = 0; i < cards.length; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = margin + col * (cardW + gap);
      const y = row * (cardH + gap) + (wide ? 0 : 4);
      this.drawCard(cards[i], x, y, cardW, cardH);
      contentH = Math.max(contentH, y + cardH);
    }
    this.maxScroll = Math.max(0, contentH + 14 - this.bodyH);

    // Bottom bar with the RESET RECORDS button above the safe area.
    const barY = h - this.bottomH;
    this.root.add(this.add.rectangle(0, barY, w, this.bottomH, COL.bar, 1).setOrigin(0, 0));
    this.root.add(
      this.add.rectangle(0, barY, w, 2, COL.gold, 0.9).setOrigin(0, 0)
    );
    const panelW = Math.min(w - 28, 420);
    const btnW = Math.min(w - 40, 260);
    this.addButton(
      Math.round((w - btnW) / 2),
      barY + 12,
      btnW,
      40,
      'RESET RECORDS',
      () => this.openConfirm(),
      12,
      { fill: COL.red, stroke: COL.redStroke, text: '#fecdd3' }
    );

    this.setScroll(this.scrollY);
    if (this.confirmOpen) this.buildConfirm();
  }

  // ---------------------------------------------------------------- scrolling

  onPointerDown(pointer) {
    if (this.confirmOpen) return;
    if (pointer.y < this.bodyTop || pointer.y > this.bodyTop + this.bodyH) return;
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
    if (this.confirmOpen) return;
    this.setScroll(this.scrollY + (deltaY || 0) * 0.6);
  }

  setScroll(value) {
    this.scrollY = Phaser.Math.Clamp(value, 0, this.maxScroll);
    if (this.listContainer) {
      this.listContainer.y = this.bodyTop - this.scrollY;
    }
  }

  // --------------------------------------------------------- reset confirm

  openConfirm() {
    if (this.confirmOpen) return;
    haptic('tick');
    this.confirmOpen = true;
    this.buildConfirm();
  }

  closeConfirm() {
    if (!this.confirmOpen) return;
    haptic('tick');
    this.confirmOpen = false;
    this.overlay.removeAll(true);
  }

  confirmReset() {
    resetRecords();
    haptic('impact');
    this.confirmOpen = false;
    this.overlay.removeAll(true);
    this.scrollY = 0;
    this.buildUI();
  }

  buildConfirm() {
    const overlay = this.overlay;
    if (!overlay) return;
    overlay.removeAll(true);
    const w = this.scale.width;
    const h = this.scale.height;

    const dim = this.add.rectangle(w / 2, h / 2, w, h, 0x050912, 0.82);
    dim.setInteractive(
      new Phaser.Geom.Rectangle(0, 0, w, h),
      Phaser.Geom.Rectangle.Contains
    );
    dim.on('pointerdown', () => {});
    overlay.add(dim);

    const panelW = Math.min(w - 40, 330);
    const panelH = 164;
    const px = Math.round((w - panelW) / 2);
    const py = Math.round((h - panelH) / 2);
    overlay.add(
      this.add
        .rectangle(px + panelW / 2, py + panelH / 2, panelW, panelH, COL.panel, 1)
        .setStrokeStyle(2, COL.gold, 1)
    );
    this.makeText(
      w / 2,
      py + 28,
      'RESET RECORDS?',
      { fontStyle: 'bold', fontSize: '14px', color: '#fde68a' },
      overlay
    ).setOrigin(0.5);
    this.makeText(
      w / 2,
      py + 62,
      'Every personal best for this project\ngoes back to zero.',
      { fontSize: '10px', color: '#cbd5e1', align: 'center', lineSpacing: 4 },
      overlay
    ).setOrigin(0.5);

    const bw = Math.floor((panelW - 24 - 10) / 2);
    const by = py + panelH - 22 - 32;
    this.addButton(px + 12, by, bw, 32, 'CANCEL', () => this.closeConfirm(), 10, {
      stroke: COL.borderLight,
      text: '#cbd5e1'
    }, overlay);
    const confirm = this.addButton(
      px + 12 + bw + 10,
      by,
      bw,
      32,
      'RESET',
      () => this.confirmReset(),
      10,
      { fill: COL.red, stroke: COL.redStroke, text: '#fecdd3' },
      overlay
    );
    confirm.rect.setStrokeStyle(2, COL.redStroke, 1);
  }
}
