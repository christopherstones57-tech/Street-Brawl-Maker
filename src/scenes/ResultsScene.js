// Results screen shown when a run ends: STAGE CLEAR or GAME OVER, the run's
// final score and high score (with a NEW RECORD tag when beaten), enemies
// defeated, props smashed and clear time, with RETRY and PROJECT buttons.
// Styled like the MY PROJECTS screen: full-screen dark navy with gold accents.

import { playSfx } from '../audio/sfx.js';
import { setMusicPaused } from '../audio/music.js';
import { haptic } from '../haptics.js';

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

const COL = {
  bg: 0x0b111d,
  bar: 0x101827,
  panel: 0x131b2b,
  rowLine: 0x223049,
  gold: 0xf2c14e,
  border: 0x2a3650,
  btn: 0x142033,
  green: 0x14532d,
  greenStroke: 0x86efac
};

/// "1:07" for a run's clear time.
function formatTime(ms) {
  const total = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function cleanResult(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const num = (value) => {
    const n = Number(value);
    return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
  };
  return {
    won: Boolean(r.won),
    waveTest: Boolean(r.waveTest),
    score: num(r.score),
    highScore: num(r.highScore),
    newRecord: Boolean(r.newRecord),
    bestCombo: num(r.bestCombo),
    comboRecord: Boolean(r.comboRecord),
    enemies: num(r.enemies),
    props: num(r.props),
    timeMs: num(r.timeMs)
  };
}

export class ResultsScene extends Phaser.Scene {
  constructor() {
    super('Results');
  }

  create(data) {
    this.leaving = false;
    this.result = cleanResult(data);
    this.root = null;

    this.cameras.main.setBackgroundColor(COL.bg);
    this.cameras.resize(this.scale.width, this.scale.height);

    this.input.keyboard.on('keydown-ESC', this.onEscape, this);
    this.input.keyboard.on('keydown-ENTER', this.onRetryKey, this);
    this.input.keyboard.on('keydown-SPACE', this.onRetryKey, this);
    this.input.keyboard.on('keydown-R', this.onRetryKey, this);
    this.input.keyboard.addCapture([13, 27, 32, 82]);
    this.scale.on('resize', this.onResize, this);
    this.events.once('shutdown', this.cleanup, this);

    this.buildUI();
  }

  cleanup() {
    this.input.keyboard.off('keydown-ESC', this.onEscape, this);
    this.input.keyboard.off('keydown-ENTER', this.onRetryKey, this);
    this.input.keyboard.off('keydown-SPACE', this.onRetryKey, this);
    this.input.keyboard.off('keydown-R', this.onRetryKey, this);
    this.scale.off('resize', this.onResize, this);
    if (this.root) {
      this.root.removeAll(true);
      this.root.destroy();
      this.root = null;
    }
  }

  onResize() {
    if (this.leaving) return;
    this.cameras.resize(this.scale.width, this.scale.height);
    this.buildUI();
  }

  onEscape() {
    if (this.result.waveTest) this.backToEditor();
    else this.toProject();
  }

  onRetryKey() {
    this.retry();
  }

  /// Start the brawl again from the top.
  retry() {
    if (this.leaving) return;
    this.leaving = true;
    haptic('tick');
    this.registry.set('stagePlaytest', true);
    this.scene.start('Brawl');
  }

  /// Return to the project menu (Save / Share).
  toProject() {
    if (this.leaving) return;
    this.leaving = true;
    haptic('tick');
    setMusicPaused(true);
    this.scene.start('Project');
  }

  /// Return to the stage editor from a wave playtest, with the tested wave
  /// still selected.
  backToEditor() {
    if (this.leaving) return;
    this.leaving = true;
    haptic('tick');
    setMusicPaused(true);
    this.registry.set('waveTest', null);
    this.scene.start('StageEditor');
  }

  makeText(x, y, value, style) {
    const t = this.add
      .text(x, y, value, { fontFamily: FONT, ...style })
      .setResolution(2);
    this.root.add(t);
    return t;
  }

  addButton(x, y, w, h, label, onClick, fontSize, opts = {}) {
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
    this.root.add([rect, text]);
    return { rect, text, x, y, w, h };
  }

  buildUI() {
    if (this.root) {
      this.root.removeAll(true);
      this.root.destroy();
    }
    const w = this.scale.width;
    const h = this.scale.height;
    const r = this.result;
    const won = r.won;

    this.root = this.add.container(0, 0).setDepth(10);
    this.root.add(this.add.rectangle(0, 0, w, h, COL.bg, 1).setOrigin(0, 0));

    // Top bar with the STAGE CLEAR or GAME OVER title.
    const topH = 46;
    this.root.add(this.add.rectangle(0, 0, w, topH, COL.bar, 1).setOrigin(0, 0));
    this.root.add(
      this.add.rectangle(0, topH - 2, w, 2, COL.gold, 0.9).setOrigin(0, 0)
    );
    const titleSize = Phaser.Math.Clamp(Math.floor(w * 0.058), 16, 28);
    this.makeText(w / 2, topH / 2 - 1, won ? 'STAGE CLEAR' : 'GAME OVER', {
      fontStyle: 'bold',
      fontSize: `${titleSize}px`,
      color: won ? '#86efac' : '#fca5a5',
      stroke: '#05070d',
      strokeThickness: 4
    }).setOrigin(0.5);

    const rows = [
      { label: 'FINAL SCORE', value: String(r.score).padStart(6, '0') },
      {
        label: 'HIGH SCORE',
        value: String(r.highScore).padStart(6, '0'),
        gold: true,
        tag: r.newRecord ? 'NEW RECORD' : null
      },
      {
        label: 'BEST COMBO',
        value: String(r.bestCombo),
        gold: r.comboRecord,
        tag: r.comboRecord ? 'NEW RECORD' : null
      },
      { label: 'ENEMIES DEFEATED', value: String(r.enemies) },
      { label: 'PROPS SMASHED', value: String(r.props) },
      { label: won ? 'CLEAR TIME' : 'RUN TIME', value: formatTime(r.timeMs) }
    ];

    const stacked = w < 560;
    const btnH = 44;
    const btnGap = 8;
    const edge = 14;
    const buttonsH = stacked ? btnH * 2 + btnGap : btnH;
    const panelW = Math.min(w - 28, 420);
    const px = Math.round((w - panelW) / 2);

    const availTop = topH + 10;
    const availBottom = h - edge - buttonsH - 12;
    const availH = Math.max(120, availBottom - availTop);
    const rowH = Phaser.Math.Clamp(
      Math.floor((availH - 20) / rows.length),
      26,
      38
    );
    const panelH = rows.length * rowH + 20;
    const py = Math.round(availTop + Math.max(0, (availH - panelH) / 2));

    const panel = this.add
      .rectangle(px + panelW / 2, py + panelH / 2, panelW, panelH, COL.panel, 1)
      .setStrokeStyle(2, COL.gold, 1);
    this.root.add(panel);

    const labelSize = w < 400 ? 11 : 12;
    const valueSize = w < 400 ? 13 : 15;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const cy = py + 10 + i * rowH + rowH / 2;
      if (i > 0) {
        this.root.add(
          this.add
            .rectangle(px + 12, cy - rowH / 2, panelW - 24, 1, COL.rowLine, 0.8)
            .setOrigin(0.5, 0.5)
        );
      }
      const label = this.makeText(px + 16, cy, row.label, {
        fontStyle: 'bold',
        fontSize: `${labelSize}px`,
        color: row.gold ? '#fde68a' : '#94a3b8'
      }).setOrigin(0, 0.5);
      if (row.tag) {
        this.makeText(px + 16 + label.width + 8, cy, row.tag, {
          fontStyle: 'bold',
          fontSize: '8px',
          color: '#1a1204',
          backgroundColor: '#f2c14e',
          padding: { x: 5, y: 3 }
        }).setOrigin(0, 0.5);
      }
      this.makeText(px + panelW - 16, cy, row.value, {
        fontStyle: 'bold',
        fontSize: `${row.gold ? valueSize + 1 : valueSize}px`,
        color: row.gold ? '#fde68a' : '#f8fafc'
      }).setOrigin(1, 0.5);
    }

    // RETRY and PROJECT: stacked full width on phones, side by side on wide screens.
    // A wave playtest offers RETRY WAVE and BACK TO EDITOR instead.
    const primaryLabel = r.waveTest ? 'RETRY WAVE' : 'RETRY';
    const secondaryLabel = r.waveTest ? 'BACK TO EDITOR' : 'PROJECT';
    const primaryFn = () => this.retry();
    const secondaryFn = r.waveTest ? () => this.backToEditor() : () => this.toProject();
    const by = h - edge - buttonsH;
    if (stacked) {
      this.addButton(px, by, panelW, btnH, primaryLabel, primaryFn, 13, {
        fill: COL.green,
        stroke: COL.greenStroke,
        text: '#dcfce7'
      });
      this.addButton(
        px,
        by + btnH + btnGap,
        panelW,
        btnH,
        secondaryLabel,
        secondaryFn,
        13,
        { stroke: COL.gold, text: '#fde68a' }
      );
    } else {
      const half = Math.floor((panelW - btnGap) / 2);
      this.addButton(px, by, half, btnH, primaryLabel, primaryFn, 13, {
        fill: COL.green,
        stroke: COL.greenStroke,
        text: '#dcfce7'
      });
      this.addButton(
        px + half + btnGap,
        by,
        panelW - half - btnGap,
        btnH,
        secondaryLabel,
        secondaryFn,
        13,
        { stroke: COL.gold, text: '#fde68a' }
      );
    }
  }
}
