// HUD, touch controls and menu overlays. This scene runs in parallel with the
// brawl on its own unzoomed camera, so its UI stays pixel-crisp while the
// street camera zooms and scrolls underneath.

import { registerIcons } from '../icons.js';
import { computeControlLayout, computeLayout, HAS_TOUCH } from '../layout.js';
import { readGamepad } from '../gamepad.js';
import {
  toggleMusic,
  musicEnabled,
  setMusicPaused,
  getMusicVolume,
  setMusicVolume,
  setMusicEnabled
} from '../audio/music.js';
import { playSfx, getSfxVolume, setSfxVolume } from '../audio/sfx.js';
import { saveProject, getHighScore } from '../project/projectStore.js';
import { createWeatherFx } from '../stage/weatherFx.js';
import { stageStore } from '../stage/stageStore.js';
import { haptic } from '../haptics.js';

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

const BUTTON_DEFS = [
  { key: 'punch', icon: 'hand', color: 0xe63946, rim: 0xff9b9b },
  { key: 'kick', icon: 'footprints', color: 0xf97316, rim: 0xffc07a },
  { key: 'jump', icon: 'arrow-up', color: 0x0ea5e9, rim: 0x7dd3fc },
  { key: 'flying', icon: 'arrow-up-right', color: 0x8b5cf6, rim: 0xc4b5fd },
  { key: 'special', icon: 'flame', color: 0xf2c14e, rim: 0xfff3b0, iconTint: 0x3b2606 }
];

export class HudScene extends Phaser.Scene {
  constructor() {
    super('Hud');
  }

  create() {
    this.brawl = this.scene.get('Brawl');
    this.intent = this.registry.get('brawlIntent');
    this.padPrev = {};
    this.editorButton = null;
    this.propButton = null;
    this.stageButton = null;
    this.saveButton = null;
    this.musicOn = musicEnabled();
    this.musicVolText = null;
    this.sfxVolText = null;
    this.joyPointerId = null;
    this.root = null;
    this.overlay = null;
    this.joy = null;
    this.joyKnob = null;
    this.buttons = {};
    this.pips = [];
    this.rootInteractives = [];
    this.cameras.resize(this.scale.width, this.scale.height);
    this.weatherFx = createWeatherFx(this);
    this.weatherFx.setWeather(
      stageStore.ready ? stageStore.stage.weather : 'clear'
    );

    registerIcons(this, [
      'flame',
      'pause',
      'hand',
      'footprints',
      'arrow-up',
      'arrow-up-right',
      'chevron-left',
      'chevron-right',
      'chevron-up',
      'chevron-down',
      'rotate-ccw'
    ]);

    this.scale.on('resize', this.onResize, this);
    this.brawl.events.on('hud', this.refreshHud, this);
    this.brawl.events.on('state', this.refreshOverlay, this);

    this.input.keyboard.addCapture([13, 27, 66, 67, 71, 77, 80, 82, 84]);
    this.input.keyboard.on('keydown-ENTER', this.onConfirmKey, this);
    this.input.keyboard.on('keydown-SPACE', this.onConfirmKey, this);
    this.input.keyboard.on('keydown-R', this.onRestartKey, this);
    this.input.keyboard.on('keydown-ESC', this.onPauseKey, this);
    this.input.keyboard.on('keydown-P', this.onPauseKey, this);
    this.input.keyboard.on('keydown-C', this.onEditorKey, this);
    this.input.keyboard.on('keydown-B', this.onPropEditorKey, this);
    this.input.keyboard.on('keydown-T', this.onStageEditorKey, this);
    this.input.keyboard.on('keydown-G', this.onProjectKey, this);
    this.input.keyboard.on('keydown-M', this.onMusicKey, this);

    this.input.on('pointermove', this.onPointerMove, this);
    this.input.on('pointerup', this.onPointerUp, this);

    this.events.once('shutdown', this.cleanup, this);
    this.build();
  }

  cleanup() {
    this.scale.off('resize', this.onResize, this);
    if (this.brawl) {
      this.brawl.events.off('hud', this.refreshHud, this);
      this.brawl.events.off('state', this.refreshOverlay, this);
    }
    this.input.keyboard.off('keydown-ENTER', this.onConfirmKey, this);
    this.input.keyboard.off('keydown-SPACE', this.onConfirmKey, this);
    this.input.keyboard.off('keydown-R', this.onRestartKey, this);
    this.input.keyboard.off('keydown-ESC', this.onPauseKey, this);
    this.input.keyboard.off('keydown-P', this.onPauseKey, this);
    this.input.keyboard.off('keydown-C', this.onEditorKey, this);
    this.input.keyboard.off('keydown-B', this.onPropEditorKey, this);
    this.input.keyboard.off('keydown-T', this.onStageEditorKey, this);
    this.input.keyboard.off('keydown-G', this.onProjectKey, this);
    this.input.keyboard.off('keydown-M', this.onMusicKey, this);
    this.input.off('pointermove', this.onPointerMove, this);
    this.input.off('pointerup', this.onPointerUp, this);
    if (this.weatherFx) {
      this.weatherFx.destroy();
      this.weatherFx = null;
    }
  }

  update(time) {
    if (this.weatherFx) this.weatherFx.update(time || 0);
    if (this.moveOnText && this.moveOnText.visible) {
      this.moveOnText.setAlpha(0.55 + 0.45 * Math.abs(Math.sin((time || 0) * 0.008)));
    }
    const pad = readGamepad();
    if (!pad) {
      this.padPrev = {};
      return;
    }
    const just = (key) => Boolean(pad[key]) && !this.padPrev[key];
    const startPressed = just('start');
    const confirmPressed = just('confirm');

    if (this.brawl) {
      if (this.brawl.paused) {
        if (startPressed || confirmPressed) {
          this.releaseJoystick();
          this.brawl.setPaused(false);
        }
      } else if (this.brawl.phase === 'playing') {
        if (startPressed) this.togglePause();
      } else if (startPressed || confirmPressed) {
        this.releaseJoystick();
        this.brawl.requestStart();
      }
    }
    this.padPrev = { ...pad };
  }

  onResize() {
    this.cameras.resize(this.scale.width, this.scale.height);
    if (this.weatherFx) this.weatherFx.resize(this.scale.width, this.scale.height);
    this.build();
  }

  makeText(x, y, value, style) {
    return this.add
      .text(x, y, value, {
        fontFamily: FONT,
        ...style
      })
      .setResolution(2);
  }

  build() {
    if (this.root) {
      this.root.removeAll(true);
      this.root.destroy();
    }
    if (this.overlay) {
      this.overlay.removeAll(true);
      this.overlay.destroy();
    }

    this.root = this.add.container(0, 0).setDepth(10);
    this.overlay = this.add.container(0, 0).setDepth(20);
    this.buttons = {};
    this.pips = [];
    this.rootInteractives = [];
    this.joy = null;
    this.joyKnob = null;
    this.joyPointerId = null;
    if (this.comboFadeTween) {
      this.comboFadeTween.stop();
      this.comboFadeTween = null;
    }
    if (this.comboPopTween) {
      this.comboPopTween.stop();
      this.comboPopTween = null;
    }
    this.comboText = null;
    if (this.intent) {
      this.intent.touchAxis = 0;
      this.intent.touchAxisY = 0;
    }

    this.layout = computeLayout(this.scale.width, this.scale.height);
    this.control = computeControlLayout(this.layout);

    this.buildTopBar();
    if (HAS_TOUCH) {
      this.buildBand();
      this.buildControls();
    } else {
      this.buildKeyLegend();
    }

    this.refreshHud();
    this.refreshOverlay();
  }

  buildTopBar() {
    const { width } = this.layout;
    const topH = 64;

    this.root.add(this.add.rectangle(0, 0, width, topH, 0x0f172a, 0.88).setOrigin(0, 0));
    this.root.add(this.add.rectangle(0, topH - 3, width, 3, 0xf2c14e, 1).setOrigin(0, 0));
    this.root.add(this.add.rectangle(0, topH, width, 2, 0x05070d, 0.85).setOrigin(0, 0));

    const name = this.makeText(14, 5, 'REX', {
      fontStyle: 'bold',
      fontSize: '13px',
      color: '#fde68a',
      stroke: '#05070d',
      strokeThickness: 3
    });
    this.root.add(name);

    const hpX = 14;
    const hpY = 27;
    const barW = Phaser.Math.Clamp(Math.floor(width * 0.33), 120, 230);
    const innerW = barW - 4;

    const hpBack = this.add
      .rectangle(hpX + barW / 2, hpY + 7, barW, 15, 0x1f2937, 1)
      .setStrokeStyle(2, 0x05070d, 1);
    this.hpFill = this.add
      .rectangle(hpX + 2, hpY + 7, innerW, 11, 0x22c55e, 1)
      .setOrigin(0, 0.5);
    this.hpMaxW = innerW;
    this.hpFillH = 11;
    this.hpText = this.makeText(hpX + barW + 8, hpY - 2, '100', {
      fontStyle: 'bold',
      fontSize: '12px',
      color: '#e5e7eb',
      stroke: '#05070d',
      strokeThickness: 3
    });
    this.root.add([hpBack, this.hpFill, this.hpText]);

    for (let i = 0; i < 3; i++) {
      const px = hpX + 9 + i * 21;
      const py = 54;
      const slot = this.add
        .circle(px, py, 8, 0x0b1220, 1)
        .setStrokeStyle(1, 0x334155, 1);
      const icon = this.add
        .image(px, py, 'icon-flame')
        .setDisplaySize(14, 14)
        .setTint(0xfde047);
      this.pips.push(icon);
      this.root.add([slot, icon]);
    }

    this.scoreText = this.makeText(width - 56, 6, 'SCORE 000000', {
      fontStyle: 'bold',
      fontSize: '15px',
      color: '#fef3c7',
      stroke: '#05070d',
      strokeThickness: 3
    }).setOrigin(1, 0);

    this.enemyText = this.makeText(width - 56, 30, 'ENEMIES 0', {
      fontStyle: 'bold',
      fontSize: '12px',
      color: '#fca5a5',
      stroke: '#05070d',
      strokeThickness: 3
    }).setOrigin(1, 0);

    this.hiText = this.makeText(width - 56, 46, 'HI 000000', {
      fontStyle: 'bold',
      fontSize: '11px',
      color: '#fbbf24',
      stroke: '#05070d',
      strokeThickness: 3
    }).setOrigin(1, 0);

    const pauseR = 19;
    const pauseBase = this.add
      .circle(width - 28, 32, pauseR, 0x1f2937, 1)
      .setStrokeStyle(2, 0xf2c14e, 0.95);
    pauseBase.setInteractive(
      new Phaser.Geom.Circle(pauseR, pauseR, pauseR + 4),
      Phaser.Geom.Circle.Contains
    );
    pauseBase.on('pointerdown', (pointer, lx, ly, event) => {
      if (event && event.stopPropagation) event.stopPropagation();
      this.togglePause();
    });
    this.rootInteractives.push(pauseBase);
    const pauseIcon = this.add
      .image(width - 28, 32, 'icon-pause')
      .setDisplaySize(20, 20)
      .setTint(0xfef3c7);

    this.root.add([this.scoreText, this.enemyText, this.hiText, pauseBase, pauseIcon]);

    // Boss health bar: a wide bar under the top bar with the boss's name,
    // shown while a boss is alive on the street.
    this.comboBaseY = 74;
    this.comboBossY = 116;
    const bossNameY = topH + 16;
    const bossBarY = topH + 38;
    const bossBarW = Math.max(160, width - 24);
    const bossBarH = 18;
    this.bossNameText = this.makeText(width / 2, bossNameY, '', {
      fontStyle: 'bold',
      fontSize: '13px',
      color: '#fde68a',
      stroke: '#05070d',
      strokeThickness: 4
    })
      .setOrigin(0.5)
      .setVisible(false);
    this.bossBarBack = this.add
      .rectangle(width / 2, bossBarY, bossBarW, bossBarH, 0x1f2937, 0.96)
      .setStrokeStyle(2, 0xf2c14e, 1)
      .setVisible(false);
    this.bossBarFill = this.add
      .rectangle(12 + 3, bossBarY, bossBarW - 6, bossBarH - 6, 0xef4444, 1)
      .setOrigin(0, 0.5)
      .setVisible(false);
    this.bossBarMaxW = bossBarW - 6;
    this.root.add([this.bossBarBack, this.bossBarFill, this.bossNameText]);

    // Combo counter, shown under the bar while a hit chain is running.
    this.comboText = this.makeText(width / 2, this.comboBaseY, '', {
      fontStyle: 'bold',
      fontSize: `${Phaser.Math.Clamp(Math.floor(width * 0.062), 20, 34)}px`,
      color: '#fde047',
      stroke: '#1b1420',
      strokeThickness: 6
    })
      .setOrigin(0.5, 0)
      .setVisible(false);
    this.root.add(this.comboText);

    // MOVE ON notice: shown while the player hangs about with no enemies left.
    this.moveOnText = this.makeText(width / 2, this.layout.height * 0.3, 'MOVE ON!', {
      fontStyle: 'bold',
      fontSize: `${Phaser.Math.Clamp(Math.floor(width * 0.11), 28, 48)}px`,
      color: '#fde047',
      stroke: '#7f1d1d',
      strokeThickness: 8
    })
      .setOrigin(0.5)
      .setVisible(false);
    this.root.add(this.moveOnText);
  }

  buildKeyLegend() {
    const { width, height } = this.layout;
    const legend = this.makeText(
      width / 2,
      height - 8,
      'A/D or \u2190/\u2192 Move  \u00b7  W/S or \u2191/\u2193 Move up/down  \u00b7  Space Jump  \u00b7  J Punch  \u00b7  K Kick  \u00b7  L Flying Kick  \u00b7  E Special  \u00b7  P Pause  \u00b7  M Music  \u00b7  G Save/Share\nGamepad: Stick/D-pad Move  \u00b7  A Jump  \u00b7  X Punch  \u00b7  B Kick  \u00b7  Y Flying Kick  \u00b7  LB/RB Special  \u00b7  Start Pause',
      {
        fontSize: '11px',
        color: '#e5e7eb',
        align: 'center',
        backgroundColor: 'rgba(10, 14, 25, 0.74)',
        padding: { x: 10, y: 6 },
        wordWrap: { width: Math.max(180, width - 24) }
      }
    ).setOrigin(0.5, 1);
    this.root.add(legend);
  }

  buildBand() {
    const { width, height, bandH } = this.layout;
    const by = height - bandH;

    const g = this.add.graphics();
    g.fillStyle(0x121622, 1);
    g.fillRect(0, by, width, bandH);
    g.fillStyle(0x0b0f19, 1);
    g.fillRect(0, by, width, 4);
    g.fillStyle(0xf2c14e, 1);
    g.fillRect(0, by + 4, width, 3);
    g.fillStyle(0x070a12, 1);
    g.fillRect(0, height - 6, width, 6);

    g.lineStyle(3, 0x1c2438, 0.8);
    for (let x = -bandH; x < width + bandH; x += 30) {
      g.lineBetween(x, by + bandH, x + bandH, by + 9);
    }
    this.root.add(g);
  }

  buildControls() {
    const { joy, buttons } = this.control;

    // Joystick base, direction chevrons and thumb knob.
    const base = this.add
      .circle(joy.x, joy.y, joy.r, 0x0f1524, 0.94)
      .setStrokeStyle(3, 0xf2c14e, 0.95);
    const inner = this.add
      .circle(joy.x, joy.y, joy.r * 0.64, 0x1e293b, 0.8)
      .setStrokeStyle(2, 0x475569, 1);
    const leftIcon = this.add
      .image(joy.x - joy.r * 0.46, joy.y, 'icon-chevron-left')
      .setDisplaySize(22, 22)
      .setTint(0xf2c14e)
      .setAlpha(0.75);
    const rightIcon = this.add
      .image(joy.x + joy.r * 0.46, joy.y, 'icon-chevron-right')
      .setDisplaySize(22, 22)
      .setTint(0xf2c14e)
      .setAlpha(0.75);
    const upIcon = this.add
      .image(joy.x, joy.y - joy.r * 0.46, 'icon-chevron-up')
      .setDisplaySize(22, 22)
      .setTint(0xf2c14e)
      .setAlpha(0.75);
    const downIcon = this.add
      .image(joy.x, joy.y + joy.r * 0.46, 'icon-chevron-down')
      .setDisplaySize(22, 22)
      .setTint(0xf2c14e)
      .setAlpha(0.75);
    // Small dots on the diagonals show the stick moves in all eight ways.
    const diagR = joy.r * 0.64 * 0.72;
    const diagDots = [];
    for (const [sx, sy] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1]
    ]) {
      diagDots.push(
        this.add
          .circle(joy.x + sx * diagR, joy.y + sy * diagR, 2.5, 0xf2c14e, 0.55)
      );
    }
    const knob = this.add
      .circle(joy.x, joy.y, joy.r * 0.4, 0xe63946, 1)
      .setStrokeStyle(3, 0xfff1d6, 1);

    this.root.add([base, inner, leftIcon, rightIcon, upIcon, downIcon, ...diagDots, knob]);
    this.joy = joy;
    this.joyKnob = knob;

    base.setInteractive(
      new Phaser.Geom.Circle(joy.r, joy.r, joy.r * 1.08),
      Phaser.Geom.Circle.Contains
    );
    base.on('pointerdown', (pointer, lx, ly, event) => {
      if (this.brawl.phase !== 'playing' || this.brawl.paused) return;
      this.joyPointerId = pointer.id;
      this.updateJoystick(pointer);
      if (event && event.stopPropagation) event.stopPropagation();
    });
    this.rootInteractives.push(base);

    // Action buttons: punch, kick, jump, flying kick and special.
    for (const def of BUTTON_DEFS) {
      const pos = buttons[def.key];
      const shadow = this.add.circle(pos.x, pos.y + 3, pos.r + 2, 0x05070d, 0.85);
      const baseBtn = this.add
        .circle(pos.x, pos.y, pos.r, def.color, 1)
        .setStrokeStyle(3, 0x0b0f19, 1);
      const rim = this.add
        .circle(pos.x, pos.y, pos.r - 5, def.color, 0)
        .setStrokeStyle(2, def.rim, 0.55);
      const icon = this.add
        .image(pos.x, pos.y, `icon-${def.icon}`)
        .setDisplaySize(pos.r * 1.18, pos.r * 1.18)
        .setTint(def.iconTint || 0xffffff);

      this.root.add([shadow, baseBtn, rim, icon]);
      this.buttons[def.key] = { base: baseBtn, icon, rim };

      baseBtn.setInteractive(
        new Phaser.Geom.Circle(pos.r, pos.r, pos.r * 1.05),
        Phaser.Geom.Circle.Contains
      );
      baseBtn.on('pointerdown', (pointer, lx, ly, event) => {
        if (event && event.stopPropagation) event.stopPropagation();
        this.pressAction(def.key, baseBtn);
      });
      this.rootInteractives.push(baseBtn);
    }
  }

  pressAction(key, base) {
    if (this.brawl.phase !== 'playing' || this.brawl.paused) return;
    this.intent[key] = true;
    haptic('tick');
    this.tweens.killTweensOf(base);
    base.setScale(1);
    this.tweens.add({
      targets: base,
      scale: 0.86,
      duration: 55,
      yoyo: true,
      ease: 'Quad.easeOut'
    });
  }

  updateJoystick(pointer) {
    if (!this.joy || !this.joyKnob) return;
    const dx = pointer.x - this.joy.x;
    const dy = pointer.y - this.joy.y;
    const max = this.joy.r * 0.52;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const k = dist > max ? max / dist : 1;
    const ox = dx * k;
    const oy = dy * k;
    this.joyKnob.setPosition(this.joy.x + ox, this.joy.y + oy);
    // Per-axis values let a diagonal drag push both axes at full strength, so
    // walking diagonally is as quick as walking straight.
    let value = Phaser.Math.Clamp(dx / max, -1, 1);
    if (Math.abs(value) < 0.14) value = 0;
    let valueY = Phaser.Math.Clamp(dy / max, -1, 1);
    if (Math.abs(valueY) < 0.18) valueY = 0;
    this.intent.touchAxis = value;
    this.intent.touchAxisY = valueY;
  }

  releaseJoystick() {
    this.joyPointerId = null;
    if (this.joyKnob && this.joy) this.joyKnob.setPosition(this.joy.x, this.joy.y);
    if (this.intent) {
      this.intent.touchAxis = 0;
      this.intent.touchAxisY = 0;
    }
  }

  onPointerMove(pointer) {
    if (
      this.joyPointerId !== null &&
      pointer.id === this.joyPointerId &&
      pointer.isDown
    ) {
      this.updateJoystick(pointer);
    }
  }

  onPointerUp(pointer) {
    if (
      this.joyPointerId !== null &&
      pointer.id === this.joyPointerId
    ) {
      this.releaseJoystick();
    }
  }

  onConfirmKey() {
    if (!this.brawl) return;
    if (this.brawl.phase !== 'playing') {
      playSfx('click');
      this.releaseJoystick();
      this.brawl.requestStart();
      return;
    }
    if (this.brawl.paused) {
      playSfx('click');
      this.releaseJoystick();
      this.brawl.setPaused(false);
    }
  }

  onRestartKey() {
    if (!this.brawl) return;
    if (this.brawl.phase === 'won' || this.brawl.phase === 'lost' || this.brawl.phase === 'title') {
      playSfx('click');
      this.releaseJoystick();
      this.brawl.requestStart();
      return;
    }
    if (this.brawl.paused) {
      playSfx('click');
      this.releaseJoystick();
      this.brawl.setPaused(false);
      this.brawl.startRun();
    }
  }

  onPauseKey() {
    if (!this.brawl) return;
    this.togglePause();
  }

  togglePause() {
    if (!this.brawl || this.brawl.phase !== 'playing') return;
    playSfx('click');
    haptic('tick');
    this.brawl.setPaused(!this.brawl.paused);
  }

  pointInRect(pointer, r) {
    return (
      pointer.x >= r.x &&
      pointer.y >= r.y &&
      pointer.x <= r.x + r.w &&
      pointer.y <= r.y + r.h
    );
  }

  onEditorKey() {
    if (!this.brawl) return;
    if (this.brawl.phase !== 'playing' && !this.brawl.paused) {
      this.openEditor();
    }
  }

  onPropEditorKey() {
    if (!this.brawl) return;
    if (this.brawl.phase !== 'playing' && !this.brawl.paused) {
      this.openPropEditor();
    }
  }

  onStageEditorKey() {
    if (!this.brawl) return;
    if (this.brawl.phase !== 'playing' && !this.brawl.paused) {
      this.openStageEditor();
    }
  }

  onProjectKey() {
    if (!this.brawl) return;
    if (this.brawl.phase !== 'playing' && !this.brawl.paused) {
      this.openProject();
    }
  }

  openEditor() {
    if (!this.brawl || this.brawl.phase === 'playing' || this.brawl.paused) return;
    playSfx('click');
    this.releaseJoystick();
    setMusicPaused(true);
    haptic('tick');
    this.scene.stop('Brawl');
    this.scene.start('Editor');
  }

  openPropEditor() {
    if (!this.brawl || this.brawl.phase === 'playing' || this.brawl.paused) return;
    playSfx('click');
    this.releaseJoystick();
    setMusicPaused(true);
    haptic('tick');
    this.scene.stop('Brawl');
    this.scene.start('PropEditor');
  }

  openStageEditor() {
    if (!this.brawl || this.brawl.phase === 'playing' || this.brawl.paused) return;
    playSfx('click');
    this.releaseJoystick();
    setMusicPaused(true);
    haptic('tick');
    this.scene.stop('Brawl');
    this.scene.start('StageEditor');
  }

  openProject() {
    if (!this.brawl || this.brawl.phase === 'playing' || this.brawl.paused) return;
    playSfx('click');
    this.releaseJoystick();
    setMusicPaused(true);
    haptic('tick');
    this.scene.stop('Brawl');
    this.scene.start('Project');
  }

  onMusicKey() {
    this.toggleMusicSetting();
  }

  toggleMusicSetting() {
    const on = toggleMusic();
    this.musicOn = on;
    haptic('tick');
    playSfx('click');
    saveProject();
    this.refreshVolumeLabels();
    return on;
  }

  adjustVolume(kind, delta) {
    if (kind === 'music') {
      const next = Phaser.Math.Clamp(
        Math.round((getMusicVolume() + delta) * 10) / 10,
        0,
        1
      );
      if (!musicEnabled() && next > 0) setMusicEnabled(true);
      setMusicVolume(next);
      this.musicOn = musicEnabled();
    } else {
      const next = Phaser.Math.Clamp(
        Math.round((getSfxVolume() + delta) * 10) / 10,
        0,
        1
      );
      setSfxVolume(next);
    }
    haptic('tick');
    playSfx('click');
    saveProject();
    this.refreshVolumeLabels();
  }

  refreshVolumeLabels() {
    if (this.musicVolText) {
      const pct = Math.round(getMusicVolume() * 100);
      this.musicVolText.setText(musicEnabled() ? `MUSIC ${pct}%` : 'MUSIC MUTED');
    }
    if (this.sfxVolText) {
      this.sfxVolText.setText(`SFX ${Math.round(getSfxVolume() * 100)}%`);
    }
  }

  refreshHud() {
    if (!this.hpFill || !this.brawl || !this.brawl.player) return;
    const b = this.brawl;
    const p = b.player;

    const ratio = Phaser.Math.Clamp(p.health / p.maxHealth, 0, 1);
    this.hpFill.displayWidth = Math.max(1, this.hpMaxW * ratio);
    const color = ratio > 0.5 ? 0x22c55e : ratio > 0.25 ? 0xf59e0b : 0xef4444;
    this.hpFill.setFillStyle(color, 1);
    this.hpText.setText(String(Math.ceil(p.health)));

    this.scoreText.setText(`SCORE ${String(b.score).padStart(6, '0')}`);
    this.enemyText.setText(`ENEMIES ${b.enemiesLeft()}`);
    const best = Math.max(getHighScore(), b.score);
    this.hiText.setText(`HI ${String(best).padStart(6, '0')}`);

    this.pips.forEach((icon, i) => {
      const on = i < p.specials;
      icon.setTint(on ? 0xfde047 : 0x475569);
      icon.setAlpha(on ? 1 : 0.55);
    });

    if (this.buttons.special) {
      const on = p.specials > 0;
      this.buttons.special.base.setAlpha(on ? 1 : 0.45);
      this.buttons.special.icon.setAlpha(on ? 1 : 0.45);
    }

    // Boss health bar: a wide bar with the boss's name at the top of the HUD,
    // shown only while a boss is alive and the run is in play.
    const boss = b.phase === 'playing' && b.activeBoss ? b.activeBoss() : null;
    if (this.bossBarBack) {
      const showBoss = Boolean(boss);
      this.bossBarBack.setVisible(showBoss);
      this.bossBarFill.setVisible(showBoss);
      this.bossNameText.setVisible(showBoss);
      if (boss) {
        this.bossNameText.setText((boss.profile && boss.profile.name) || 'BOSS');
        const bossRatio = Phaser.Math.Clamp(
          boss.health / Math.max(1, boss.maxHealth),
          0,
          1
        );
        this.bossBarFill.displayWidth = Math.max(2, this.bossBarMaxW * bossRatio);
        this.bossBarFill.setFillStyle(bossRatio > 0.35 ? 0xef4444 : 0xf59e0b, 1);
      }
    }

    if (this.moveOnText) {
      this.moveOnText.setVisible(b.phase === 'playing' && Boolean(b.moveOnNotice));
    }

    if (this.comboText) {
      const comboY = boss ? this.comboBossY : this.comboBaseY;
      if (this.comboText.y !== comboY) this.comboText.setY(comboY);
      const combo = b.phase === 'playing' ? b.combo || 0 : 0;
      if (combo >= 2) {
        if (this.comboFadeTween) {
          this.comboFadeTween.stop();
          this.comboFadeTween = null;
        }
        if (this.comboPopTween) {
          this.comboPopTween.stop();
          this.comboPopTween = null;
        }
        this.comboText.setText(`COMBO x${combo}`);
        this.comboText.setVisible(true).setAlpha(1).setScale(1.22);
        this.comboPopTween = this.tweens.add({
          targets: this.comboText,
          scale: 1,
          duration: 130,
          ease: 'Back.easeOut'
        });
      } else if (this.comboText.visible && !this.comboFadeTween) {
        if (b.phase !== 'playing') {
          this.comboText.setVisible(false).setAlpha(1).setScale(1);
        } else {
          this.comboText.setScale(1);
          this.comboFadeTween = this.tweens.add({
            targets: this.comboText,
            alpha: 0,
            duration: 340,
            ease: 'Quad.easeIn',
            onComplete: () => {
              this.comboFadeTween = null;
              if (this.comboText) this.comboText.setVisible(false).setAlpha(1);
            }
          });
        }
      }
    }
  }

  handleOverlayTap(pointer) {
    if (!this.brawl) return;
    if (
      !this.brawl.paused &&
      this.brawl.phase !== 'playing' &&
      this.editorButton &&
      pointer &&
      this.pointInRect(pointer, this.editorButton)
    ) {
      this.openEditor();
      return;
    }
    if (
      !this.brawl.paused &&
      this.brawl.phase !== 'playing' &&
      this.propButton &&
      pointer &&
      this.pointInRect(pointer, this.propButton)
    ) {
      this.openPropEditor();
      return;
    }
    if (
      !this.brawl.paused &&
      this.brawl.phase !== 'playing' &&
      this.stageButton &&
      pointer &&
      this.pointInRect(pointer, this.stageButton)
    ) {
      this.openStageEditor();
      return;
    }
    if (
      !this.brawl.paused &&
      this.brawl.phase !== 'playing' &&
      this.saveButton &&
      pointer &&
      this.pointInRect(pointer, this.saveButton)
    ) {
      this.openProject();
      return;
    }
    this.releaseJoystick();
    playSfx('click');
    if (this.brawl.paused) {
      this.brawl.setPaused(false);
    } else if (this.brawl.phase !== 'playing') {
      this.brawl.requestStart();
    }
  }

  addDim(alpha) {
    const { width, height } = this.layout;
    const dim = this.add.rectangle(width / 2, height / 2, width, height, 0x070b14, alpha);
    dim.setInteractive(
      new Phaser.Geom.Rectangle(0, 0, width, height),
      Phaser.Geom.Rectangle.Contains
    );
    dim.on('pointerdown', (pointer, lx, ly, event) => {
      if (event && event.stopPropagation) event.stopPropagation();
      this.handleOverlayTap(pointer);
    });
    this.overlay.add(dim);
    return dim;
  }

  addOverlayButton(label, cx, cy, w, h, fill, stroke, textColor, onClick) {
    const rect = this.add
      .rectangle(cx, cy, w, h, fill, 1)
      .setStrokeStyle(3, stroke, 1);
    rect.setInteractive(
      new Phaser.Geom.Rectangle(0, 0, w, h),
      Phaser.Geom.Rectangle.Contains
    );
    rect.on('pointerover', () => rect.setFillStyle(fill, 0.82));
    rect.on('pointerout', () => rect.setFillStyle(fill, 1));
    rect.on('pointerdown', (pointer, lx, ly, event) => {
      if (event && event.stopPropagation) event.stopPropagation();
      playSfx('click');
      onClick();
    });
    const text = this.makeText(cx, cy, label, {
      fontStyle: 'bold',
      fontSize: '18px',
      color: textColor,
      stroke: '#05070d',
      strokeThickness: 3
    }).setOrigin(0.5);
    this.overlay.add([rect, text]);
    return text;
  }

  setRootInteractive(enabled) {
    for (const obj of this.rootInteractives) {
      if (obj.input) obj.input.enabled = enabled;
    }
  }

  refreshOverlay() {
    if (!this.overlay || !this.brawl) return;
    this.overlay.removeAll(true);
    this.releaseJoystick();
    this.editorButton = null;
    this.propButton = null;
    this.stageButton = null;
    this.saveButton = null;
    this.musicVolText = null;
    this.sfxVolText = null;

    let overlayVisible = false;
    if (this.brawl.paused) {
      overlayVisible = true;
      this.buildPauseOverlay();
    } else if (this.brawl.phase === 'title') {
      overlayVisible = true;
      this.buildTitleOverlay();
    } else if (this.brawl.phase === 'won' || this.brawl.phase === 'lost') {
      overlayVisible = true;
      this.buildEndOverlay(this.brawl.phase);
    }
    this.setRootInteractive(!overlayVisible);
  }

  buildEditorButtons(y, h) {
    const { width } = this.layout;
    const rowW = Math.min(width - 24, 620);
    const gap = 6;
    const btnW = Math.floor((rowW - gap * 3) / 4);
    const leftX = Math.round(width / 2 - rowW / 2);
    const fontSize = btnW < 84 ? 8 : btnW < 110 ? 9 : btnW < 150 ? 10 : 13;
    const defs = [
      { label: HAS_TOUCH ? 'CHAR EDITOR' : 'CHAR EDITOR (C)', slot: 'editorButton' },
      { label: HAS_TOUCH ? 'PROP EDITOR' : 'PROP EDITOR (B)', slot: 'propButton' },
      { label: HAS_TOUCH ? 'STAGE EDITOR' : 'STAGE EDITOR (T)', slot: 'stageButton' },
      { label: HAS_TOUCH ? 'SAVE / SHARE' : 'SAVE / SHARE (G)', slot: 'saveButton' }
    ];

    for (let i = 0; i < defs.length; i++) {
      const x = leftX + i * (btnW + gap);
      const rect = this.add
        .rectangle(x + btnW / 2, y + h / 2, btnW, h, 0x131b2c, 0.96)
        .setStrokeStyle(2, 0xf2c14e, 0.95);
      const label = this.makeText(
        x + btnW / 2,
        y + h / 2,
        defs[i].label,
        {
          fontStyle: 'bold',
          fontSize: `${fontSize}px`,
          color: '#fde68a'
        }
      ).setOrigin(0.5);
      this[defs[i].slot] = { x, y, w: btnW, h };
      this.overlay.add([rect, label]);
    }
  }

  buildTitleOverlay() {
    const { width, height } = this.layout;
    this.addDim(0.66);

    const maxByHeight = Math.max(28, Math.floor(height * 0.12));
    const titleSize = Phaser.Math.Clamp(
      Math.min(Math.floor(width * 0.115), maxByHeight),
      28,
      58
    );
    const titleH = titleSize * 1.12;
    const subH = 18;
    const hintSize = height < 430 ? 11 : 14;
    const hintText = HAS_TOUCH
      ? 'Joystick \u2192 move in any direction  \u00b7  Hand \u2192 punch  \u00b7  Boots \u2192 kick\nUp arrow \u2192 jump  \u00b7  Diagonal arrow \u2192 flying kick\nFlame \u2192 special (3 per run). Clear all waves to win.'
      : 'A / D or \u2190 / \u2192  move  \u00b7  W / S or \u2191 / \u2193  depth (hold both to walk diagonally)\nSpace  jump  \u00b7  J  punch  \u00b7  K  kick  \u00b7  L  flying kick  \u00b7  E  special\nP  pause  \u00b7  M  music. Clear all waves to win. You have 3 specials.\nGamepad: stick/D-pad move in all 8 ways \u00b7 A jump \u00b7 X punch \u00b7 B kick \u00b7 Y flying kick \u00b7 LB/RB special \u00b7 Start pause';
    const hintH = (HAS_TOUCH ? 3 : 4) * hintSize * 1.55 + 16;
    const hiH = 22;
    const promptH = 44;
    const editorH = 40;
    const total =
      titleH + 8 + subH + 6 + hiH + 10 + hintH + 20 + promptH + 10 + editorH;
    const top = Math.max(8, height / 2 - total / 2);

    const title = this.makeText(width / 2, top + titleH / 2, 'STREET BRAWL', {
      fontStyle: 'bold italic',
      fontSize: `${titleSize}px`,
      color: '#ffe066',
      stroke: '#7f1d1d',
      strokeThickness: Math.max(5, Math.round(titleSize * 0.14)),
      shadow: { offsetX: 0, offsetY: 5, color: '#3b0a0a', blur: 0, fill: true, stroke: true }
    }).setOrigin(0.5);

    const sub = this.makeText(
      width / 2,
      top + titleH + 8 + subH / 2,
      "BACK-ALLEY BEAT 'EM UP",
      {
        fontStyle: 'bold',
        fontSize: '12px',
        color: '#fca5a5',
        stroke: '#05070d',
        strokeThickness: 3
      }
    ).setOrigin(0.5);

    const hiScore = this.makeText(
      width / 2,
      top + titleH + 8 + subH + 6 + hiH / 2,
      `HI SCORE ${String(getHighScore()).padStart(6, '0')}`,
      {
        fontStyle: 'bold',
        fontSize: '13px',
        color: '#fde047',
        stroke: '#05070d',
        strokeThickness: 3
      }
    ).setOrigin(0.5);

    const hint = this.makeText(
      width / 2,
      top + titleH + 8 + subH + 6 + hiH + 10 + hintH / 2,
      hintText,
      {
        fontSize: `${hintSize}px`,
        color: '#e5e7eb',
        align: 'center',
        lineSpacing: 5,
        backgroundColor: 'rgba(10, 15, 28, 0.6)',
        padding: { x: 12, y: 8 },
        wordWrap: { width: Math.min(width - 32, 560) }
      }
    ).setOrigin(0.5);

    const promptY =
      top + titleH + 8 + subH + 6 + hiH + 10 + hintH + 20 + promptH / 2;
    const prompt = this.makeText(
      width / 2,
      promptY,
      HAS_TOUCH ? 'TAP TO START' : 'PRESS ENTER TO START',
      {
        fontStyle: 'bold',
        fontSize: '19px',
        color: '#ffffff',
        backgroundColor: '#d7263d',
        padding: { x: 18, y: 9 }
      }
    ).setOrigin(0.5);

    this.buildEditorButtons(top + total - editorH, editorH);
    this.overlay.add([title, sub, hiScore, hint, prompt]);
    this.tweens.add({
      targets: prompt,
      alpha: 0.58,
      duration: 650,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut'
    });
  }

  buildEndOverlay(phase) {
    const { width, height } = this.layout;
    const won = phase === 'won';
    this.addDim(0.72);

    const maxByHeight = Math.max(28, Math.floor(height * 0.13));
    const titleSize = Phaser.Math.Clamp(
      Math.min(Math.floor(width * 0.1), maxByHeight),
      28,
      54
    );
    const titleH = titleSize * 1.12;
    const subH = 18;
    const scoreBlockH = 92;
    const promptH = 44;
    const editorH = 40;
    const total =
      titleH + 6 + subH + 16 + scoreBlockH + 18 + promptH + 10 + editorH;
    const top = Math.max(8, height / 2 - total / 2);

    const title = this.makeText(
      width / 2,
      top + titleH / 2,
      won ? 'BLOCK CLEARED!' : 'KNOCKED OUT!',
      {
        fontStyle: 'bold italic',
        fontSize: `${titleSize}px`,
        color: won ? '#86efac' : '#fca5a5',
        stroke: won ? '#14532d' : '#7f1d1d',
        strokeThickness: Math.max(5, Math.round(titleSize * 0.14)),
        shadow: { offsetX: 0, offsetY: 5, color: '#05070d', blur: 0, fill: true, stroke: true }
      }
    ).setOrigin(0.5);

    const sub = this.makeText(
      width / 2,
      top + titleH + 6 + subH / 2,
      won ? 'The street is yours.' : 'The punks took the block... this time.',
      {
        fontSize: '13px',
        color: '#e5e7eb',
        stroke: '#05070d',
        strokeThickness: 3
      }
    ).setOrigin(0.5);

    const scoreLabelY = top + titleH + 6 + subH + 16;
    const scoreLabel = this.makeText(width / 2, scoreLabelY + 10, 'FINAL SCORE', {
      fontStyle: 'bold',
      fontSize: '12px',
      color: '#fca5a5',
      stroke: '#05070d',
      strokeThickness: 3
    }).setOrigin(0.5);

    const scoreValue = this.makeText(
      width / 2,
      scoreLabelY + 42,
      String(this.brawl.score).padStart(6, '0'),
      {
        fontStyle: 'bold',
        fontSize: '36px',
        color: '#fde047',
        stroke: '#3b0a0a',
        strokeThickness: 6
      }
    ).setOrigin(0.5);

    const highScore = Math.max(this.brawl.highScore || 0, getHighScore());
    const newBest = Boolean(this.brawl.newHighScore);
    const hiText = this.makeText(
      width / 2,
      scoreLabelY + 76,
      newBest
        ? `NEW BEST!  HI ${String(highScore).padStart(6, '0')}`
        : `HI ${String(highScore).padStart(6, '0')}`,
      {
        fontStyle: 'bold',
        fontSize: newBest ? '14px' : '13px',
        color: newBest ? '#86efac' : '#fbbf24',
        stroke: '#05070d',
        strokeThickness: 3
      }
    ).setOrigin(0.5);

    const promptText = HAS_TOUCH
      ? won
        ? 'TAP TO PLAY AGAIN'
        : 'TAP TO TRY AGAIN'
      : won
        ? 'PRESS ENTER OR R TO PLAY AGAIN'
        : 'PRESS ENTER OR R TO TRY AGAIN';

    const promptY = top + titleH + 6 + subH + 16 + scoreBlockH + 18 + promptH / 2;
    const prompt = this.makeText(
      width / 2,
      promptY,
      promptText,
      {
        fontStyle: 'bold',
        fontSize: HAS_TOUCH ? '18px' : '16px',
        color: '#ffffff',
        backgroundColor: '#d7263d',
        padding: { x: 16, y: 9 }
      }
    ).setOrigin(0.5);

    this.buildEditorButtons(top + total - editorH, editorH);
    this.overlay.add([title, sub, scoreLabel, scoreValue, hiText, prompt]);
    this.tweens.add({
      targets: prompt,
      alpha: 0.58,
      duration: 650,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut'
    });
  }

  buildVolumeRow(cy, h, rowW, kind) {
    const { width } = this.layout;
    const cx = width / 2;
    const left = cx - rowW / 2;
    const right = cx + rowW / 2;
    const box = Math.max(34, h);
    const step = (x, label, delta) => {
      const rect = this.add
        .rectangle(x + box / 2, cy, box, h, 0x1f2937, 1)
        .setStrokeStyle(2, 0xf2c14e, 0.9);
      rect.setInteractive(
        new Phaser.Geom.Rectangle(0, 0, box, h),
        Phaser.Geom.Rectangle.Contains
      );
      rect.on('pointerdown', (pointer, lx, ly, event) => {
        if (event && event.stopPropagation) event.stopPropagation();
        this.adjustVolume(kind, delta);
      });
      const t = this.makeText(x + box / 2, cy, label, {
        fontStyle: 'bold',
        fontSize: '20px',
        color: '#fde68a',
        stroke: '#05070d',
        strokeThickness: 3
      }).setOrigin(0.5);
      this.overlay.add([rect, t]);
    };
    step(left, '-', -0.1);
    step(right - box, '+', 0.1);
    const text = this.makeText(
      cx,
      cy,
      kind === 'music' ? 'MUSIC' : 'SFX',
      {
        fontStyle: 'bold',
        fontSize: '15px',
        color: kind === 'music' ? '#fde68a' : '#fdba74',
        stroke: '#05070d',
        strokeThickness: 3
      }
    ).setOrigin(0.5);
    this.overlay.add(text);
    if (kind === 'music') this.musicVolText = text;
    else this.sfxVolText = text;
    this.refreshVolumeLabels();
  }

  buildPauseOverlay() {
    const { width, height } = this.layout;
    this.overlay.add(
      this.add.rectangle(width / 2, height / 2, width, height, 0x070b14, 0.62)
    );

    const titleH = 56;
    const hintH = 20;
    const resumeH = 48;
    const volH = 40;
    const restartH = 46;
    const total =
      titleH + 8 + hintH + 18 + resumeH + 10 + volH + 8 + volH + 10 + restartH;
    const top = Math.max(8, height / 2 - total / 2);
    const btnW = Math.min(280, width - 56);

    const title = this.makeText(width / 2, top + titleH / 2, 'PAUSED', {
      fontStyle: 'bold italic',
      fontSize: '48px',
      color: '#ffe066',
      stroke: '#7f1d1d',
      strokeThickness: 7,
      shadow: { offsetX: 0, offsetY: 4, color: '#05070d', blur: 0, fill: true, stroke: true }
    }).setOrigin(0.5);

    const hint = this.makeText(
      width / 2,
      top + titleH + 8 + hintH / 2,
      HAS_TOUCH ? 'Take a breather. Tap RESUME to get back in.' : 'P or Esc to resume.',
      {
        fontSize: '13px',
        color: '#e5e7eb',
        stroke: '#05070d',
        strokeThickness: 3
      }
    ).setOrigin(0.5);

    this.overlay.add([title, hint]);

    const resumeY = top + titleH + 8 + hintH + 18 + resumeH / 2;
    this.addOverlayButton(
      'RESUME',
      width / 2,
      resumeY,
      btnW,
      resumeH,
      0x16a34a,
      0xbbf7d0,
      '#ffffff',
      () => {
        this.releaseJoystick();
        this.brawl.setPaused(false);
      }
    );

    const musicY = resumeY + resumeH / 2 + 10 + volH / 2;
    this.buildVolumeRow(musicY, volH, btnW, 'music');

    const sfxY = musicY + volH / 2 + 8 + volH / 2;
    this.buildVolumeRow(sfxY, volH, btnW, 'sfx');

    const restartY = sfxY + volH / 2 + 10 + restartH / 2;
    this.addOverlayButton(
      'RESTART RUN',
      width / 2,
      restartY,
      btnW,
      restartH,
      0x1f2937,
      0xf2c14e,
      '#fde68a',
      () => {
        this.releaseJoystick();
        this.brawl.setPaused(false);
        this.brawl.startRun();
      }
    );
  }
}
