// The side-scrolling street fight. Owns the world, the player, the enemy wave,
// the camera, combat hit resolution and all run states (title, playing, won,
// lost, paused). The HUD scene reads this scene's public fields and listens
// for its 'hud' and 'state' events.

import {
  ATTACKS,
  ENEMY,
  GROUND_Y,
  MAX_ACTIVE_ENEMIES,
  SCORE_KO,
  STAGE_WIDTH,
  WAVE_SIZE,
  boxesOverlap,
  hurtBox
} from '../combat.js';
import { BUILDING_PROP_IDS, ROADSIDE_PROP_IDS, buildBuiltinProps } from '../art/propArt.js';
import { buildBuiltinCharacter } from '../art/characterArt.js';
import { refreshCharacterTextures } from '../characters/characterRenderer.js';
import { characterStore } from '../characters/characterStore.js';
import { propStore } from '../props/propStore.js';
import { propTextureKey, refreshPropTextures } from '../props/propRenderer.js';
import { readGamepad } from '../gamepad.js';
import { computeLayout } from '../layout.js';
import { Enemy } from '../entities/Enemy.js';
import { Player } from '../entities/Player.js';
import { haptic } from '../haptics.js';

export class BrawlScene extends Phaser.Scene {
  constructor() {
    super('Brawl');
  }

  create() {
    if (!characterStore.ready) {
      characterStore.init({
        player: buildBuiltinCharacter('player'),
        enemy: buildBuiltinCharacter('enemy')
      });
    }
    if (!propStore.ready) {
      propStore.init(buildBuiltinProps());
    }
    // Rebuild the runtime frames from the latest character sheets so edits
    // made in the character editor take effect in play mode.
    refreshCharacterTextures(this);
    refreshPropTextures(this);

    this.phase = 'title';
    this.paused = false;
    this.padPrev = {};
    this.score = 0;
    this.killed = 0;
    this.pendingSpawns = 0;
    this.runToken = 0;
    this.enemies = [];
    this.ignoreActionsUntil = 0;
    this.keyLeft = false;
    this.keyRight = false;

    this.intent = {
      axis: 0,
      touchAxis: 0,
      jump: false,
      punch: false,
      kick: false,
      flying: false,
      special: false
    };
    this.registry.set('brawlIntent', this.intent);

    this.buildStreet();

    this.physics.world.setBounds(
      48,
      -1000,
      STAGE_WIDTH - 96,
      2000,
      true,
      true,
      false,
      false
    );

    this.player = new Player(this, 220, GROUND_Y);
    this.enemyGroup = this.physics.add.group();
    this.physics.add.collider(this.player, this.enemyGroup);
    this.physics.add.collider(this.enemyGroup, this.enemyGroup);

    this.cameras.main.setBackgroundColor(0x14548f);

    this.setupKeyboard();
    this.applyLayout(this.scale.width, this.scale.height);
    this.scale.on('resize', this.onResize, this);
    this.events.once('shutdown', () => {
      this.scale.off('resize', this.onResize, this);
    });

    this.physics.world.pause();
    this.scene.launch('Hud');
    this.events.emit('state');
    this.emitHud();
  }

  buildStreet() {
    // Sky gradient covers everything above the street.
    this.add
      .image(0, -1600, 'sky-grad')
      .setOrigin(0, 0)
      .setDisplaySize(STAGE_WIDTH, 1600)
      .setDepth(-100);

    // Far skyline repeated along the street.
    for (let x = 0; x < STAGE_WIDTH; x += 384) {
      this.add
        .image(x, 10, 'skyline')
        .setOrigin(0, 1)
        .setScale(3)
        .setDepth(-90);
    }

    // Continuous sidewalk, curb and road strip.
    this.add
      .tileSprite(0, 0, STAGE_WIDTH, 512, 'street-strip')
      .setOrigin(0, 0)
      .setDepth(-30);
    this.add
      .rectangle(0, 512, STAGE_WIDTH, 1400, 0x393e4a)
      .setOrigin(0, 0)
      .setDepth(-31);

    // Storefront row, overlapped edge to edge. Buildings come from the
    // editable prop library so palette and pixel edits show up here.
    const buildingIds = BUILDING_PROP_IDS.filter((id) => propStore.get(id));
    let cursor = -44;
    let i = 0;
    while (buildingIds.length > 0 && cursor < STAGE_WIDTH + 80) {
      const prop = propStore.get(buildingIds[i % buildingIds.length]);
      const w = prop.width * 3;
      this.add
        .image(cursor + w / 2, 10, propTextureKey(prop.id))
        .setOrigin(0.5, 1)
        .setScale(3)
        .setDepth(-50 - (i % 2));
      cursor += w - 10;
      i++;
    }

    // Decorative roadside furniture along the curb, behind the fighters.
    const roadsideIds = ROADSIDE_PROP_IDS.filter((id) => propStore.get(id));
    if (roadsideIds.length > 0) {
      let rx = 96;
      let n = 0;
      while (rx < STAGE_WIDTH - 40) {
        const prop = propStore.get(roadsideIds[n % roadsideIds.length]);
        if (prop) {
          if (prop.id === 'parked-car') {
            this.add
              .image(rx, 62, propTextureKey(prop.id))
              .setOrigin(0.5, 1)
              .setScale(2)
              .setDepth(-22);
          } else {
            this.add
              .image(rx, 22, propTextureKey(prop.id))
              .setOrigin(0.5, 1)
              .setScale(2)
              .setDepth(-24);
          }
        }
        n++;
        rx += 150 + (n % 3) * 28;
      }
    }
  }

  setupKeyboard() {
    const K = Phaser.Input.Keyboard.KeyCodes;
    this.cursors = this.input.keyboard.createCursorKeys();
    this.wasd = this.input.keyboard.addKeys('W,A,S,D');
    this.actions = this.input.keyboard.addKeys({
      punch: K.J,
      kick: K.K,
      flying: K.L,
      special: K.E
    });
    this.input.keyboard.addCapture([
      K.SPACE,
      K.LEFT,
      K.RIGHT,
      K.UP,
      K.DOWN,
      K.W,
      K.A,
      K.S,
      K.D,
      K.J,
      K.K,
      K.L,
      K.E
    ]);
  }

  pollKeyboard() {
    this.keyLeft = this.cursors.left.isDown || this.wasd.A.isDown;
    this.keyRight = this.cursors.right.isDown || this.wasd.D.isDown;

    const JustDown = Phaser.Input.Keyboard.JustDown;
    if (
      JustDown(this.cursors.space) ||
      JustDown(this.wasd.W) ||
      JustDown(this.cursors.up)
    ) {
      this.intent.jump = true;
    }
    if (JustDown(this.actions.punch)) this.intent.punch = true;
    if (JustDown(this.actions.kick)) this.intent.kick = true;
    if (JustDown(this.actions.flying)) this.intent.flying = true;
    if (JustDown(this.actions.special)) this.intent.special = true;
  }

  clearActions() {
    this.intent.jump = false;
    this.intent.punch = false;
    this.intent.kick = false;
    this.intent.flying = false;
    this.intent.special = false;
  }

  applyLayout(width, height) {
    const layout = computeLayout(width, height);
    this.layout = layout;

    const cam = this.cameras.main;
    cam.setViewport(0, 0, layout.playW, layout.playH);
    cam.setZoom(layout.zoom);

    // Keep the horizon around 38% down at the minimum view and let the tall
    // sky and upper storeys fill a portrait phone's extra height.
    const horizon = Phaser.Math.Clamp(
      0.38 + (layout.viewH - 360) * 0.00036,
      0.36,
      0.7
    );
    this.camTopY = -horizon * layout.viewH;
    cam.setBounds(0, this.camTopY, STAGE_WIDTH, layout.viewH);

    if (this.player) {
      cam.startFollow(this.player, true, 0.12, 0.12);
    }
  }

  onResize() {
    this.applyLayout(this.scale.width, this.scale.height);
  }

  emitHud() {
    this.events.emit('hud');
  }

  aliveCount() {
    let n = 0;
    for (const enemy of this.enemies) {
      if (enemy.state !== 'dead') n++;
    }
    return n;
  }

  enemiesLeft() {
    return this.pendingSpawns + this.aliveCount();
  }

  requestStart() {
    if (this.paused) {
      this.setPaused(false);
      return;
    }
    if (this.phase !== 'playing') this.startRun();
  }

  setPaused(value) {
    if (this.phase !== 'playing' || this.paused === value) return;
    this.paused = value;
    if (value) {
      this.physics.world.pause();
      this.time.paused = true;
      this.tweens.pauseAll();
    } else {
      this.physics.world.resume();
      this.time.paused = false;
      this.tweens.resumeAll();
      this.ignoreActionsUntil = this.time.now + 170;
      this.clearActions();
    }
    this.events.emit('state');
  }

  startRun() {
    this.runToken += 1;
    this.time.paused = false;
    this.tweens.resumeAll();

    for (const enemy of this.enemies) {
      this.tweens.killTweensOf(enemy);
      if (enemy.body) enemy.body.enable = false;
      if (this.enemyGroup.contains(enemy)) this.enemyGroup.remove(enemy);
      if (!enemy.isDestroyed) enemy.destroy();
    }
    this.enemies = [];

    this.score = 0;
    this.killed = 0;
    this.pendingSpawns = WAVE_SIZE;
    this.phase = 'playing';
    this.paused = false;
    this.ignoreActionsUntil = this.time.now + 200;

    this.physics.world.resume();
    this.player.reset(220, GROUND_Y);

    const cam = this.cameras.main;
    cam.startFollow(this.player, true, 1, 1);
    cam.setLerp(0.12, 0.12);

    this.clearActions();
    this.intent.touchAxis = 0;
    this.emitHud();
    this.events.emit('state');
    this.scheduleSpawns(500);
  }

  endRun(phase) {
    if (this.phase !== 'playing') return;
    this.phase = phase;
    this.paused = false;
    this.time.paused = false;
    this.physics.world.pause();
    this.clearActions();

    if (phase === 'won' && this.player.state !== 'dead') {
      this.tweens.killTweensOf(this.player);
      this.player.grounded = true;
      this.player.body.allowGravity = false;
      this.player.body.reset(this.player.x, GROUND_Y);
      this.player.state = 'idle';
      this.player.stateTime = 0;
      this.player.setAngle(0).setAlpha(1);
      this.player.updateShadow();
    }

    this.events.emit('state');
    this.emitHud();
  }

  scheduleSpawns(delay) {
    const token = this.runToken;
    this.time.delayedCall(delay, () => {
      if (token !== this.runToken || this.phase !== 'playing' || this.paused) return;
      this.spawnOne();
      if (this.pendingSpawns > 0 && this.aliveCount() < MAX_ACTIVE_ENEMIES) {
        this.scheduleSpawns(620);
      }
    });
  }

  pickSpawnX() {
    const offsets = [340, 405, 280, -340, -405, -280];
    const options = [];
    for (const dx of offsets) {
      const x = Math.round(this.player.x + dx);
      if (x < 64 || x > STAGE_WIDTH - 64) continue;
      if (
        this.enemies.some(
          (e) => e.state !== 'dead' && Math.abs(e.x - x) < 64
        )
      ) {
        continue;
      }
      options.push(x);
    }
    if (options.length === 0) {
      return Phaser.Math.Clamp(
        Math.round(
          this.player.x + (this.player.x < STAGE_WIDTH / 2 ? 360 : -360)
        ),
        64,
        STAGE_WIDTH - 64
      );
    }
    if (this.player.x < STAGE_WIDTH * 0.3) return Math.max(...options);
    if (this.player.x > STAGE_WIDTH * 0.7) return Math.min(...options);
    return options[Phaser.Math.Between(0, options.length - 1)];
  }

  spawnOne() {
    if (this.pendingSpawns <= 0) return;
    if (this.aliveCount() >= MAX_ACTIVE_ENEMIES) return;

    const x = this.pickSpawnX();
    const enemy = new Enemy(this, x, GROUND_Y);
    this.enemyGroup.add(enemy);

    // Re-assert the collision shape in case the physics group touched it.
    enemy.body.setSize(ENEMY.bodyWidth, ENEMY.bodyHeight);
    enemy.body.setOffset(
      Math.round((64 - ENEMY.bodyWidth) / 2),
      128 - ENEMY.bodyHeight
    );
    enemy.body.collideWorldBounds = true;
    enemy.body.allowGravity = false;

    enemy.setAlpha(0);
    this.tweens.add({
      targets: enemy,
      alpha: 1,
      duration: 240,
      ease: 'Quad.easeOut'
    });

    this.enemies.push(enemy);
    this.pendingSpawns -= 1;
    enemy.updateShadow();
    this.emitHud();
  }

  update(time, delta) {
    const pad = readGamepad();
    if (this.phase !== 'playing') {
      this.padPrev = pad ? { ...pad } : {};
      if (this.player.state !== 'dead') {
        this.player.setVelocityX(0);
        this.player.idleAnimate(delta);
      }
      return;
    }
    if (this.paused) {
      this.padPrev = pad ? { ...pad } : {};
      return;
    }

    const intent = this.intent;
    this.pollKeyboard();

    if (pad) {
      if (pad.jump && !this.padPrev.jump) intent.jump = true;
      if (pad.punch && !this.padPrev.punch) intent.punch = true;
      if (pad.kick && !this.padPrev.kick) intent.kick = true;
      if (pad.flying && !this.padPrev.flying) intent.flying = true;
      if (pad.special && !this.padPrev.special) intent.special = true;
    }
    this.padPrev = pad ? { ...pad } : {};

    let axis = intent.touchAxis;
    if (this.keyLeft) axis -= 1;
    if (this.keyRight) axis += 1;
    if (pad && pad.axis) axis += pad.axis;
    intent.axis = Phaser.Math.Clamp(axis, -1, 1);

    if (time < this.ignoreActionsUntil) this.clearActions();

    this.player.update(time, delta, intent);
    this.clearActions();

    for (const enemy of this.enemies) {
      enemy.update(time, delta, this.player);
    }

    this.resolveAttacks(time);
  }

  resolveAttacks(time) {
    const playerAttack = this.player.currentAttackBox();

    if (playerAttack) {
      for (const enemy of this.enemies) {
        if (enemy.state === 'dead' || playerAttack.hitSet.has(enemy)) continue;
        if (!boxesOverlap(playerAttack.box, hurtBox(enemy))) continue;

        playerAttack.hitSet.add(enemy);
        const result = enemy.takeHit(playerAttack.def, this.player);
        if (!result.hit) continue;

        const heavy =
          this.player.state === 'special' ||
          playerAttack.def === ATTACKS.flyingKick;

        this.spawnHit(
          enemy.x - this.player.facing * 8,
          enemy.y - 62,
          heavy || result.ko
        );
        haptic(result.ko || heavy ? 'impact' : 'tick');
        this.addScore(
          playerAttack.def.score + (result.ko ? SCORE_KO : 0),
          enemy.x,
          enemy.y - 112,
          result.ko
        );
        if (result.ko) this.onEnemyKO(enemy, heavy);
        if (this.player.state === 'dead') break;
      }
    }

    if (this.player.state === 'dead') return;

    for (const enemy of this.enemies) {
      if (enemy.state === 'dead') continue;
      const enemyAttack = enemy.currentAttackBox();
      if (!enemyAttack || enemyAttack.hitSet.has(this.player)) continue;
      if (!boxesOverlap(enemyAttack.box, hurtBox(this.player))) continue;

      enemyAttack.hitSet.add(this.player);
      const hit = this.player.takeHit(
        enemyAttack.def.damage,
        enemy.x,
        enemyAttack.def.knockback,
        enemyAttack.def.stun,
        time
      );
      if (!hit) continue;

      this.spawnHit(
        this.player.x - enemy.facing * 6,
        this.player.y - 64,
        true
      );
      haptic('impact');
      this.emitHud();
      if (this.player.state === 'dead') {
        this.handlePlayerKO(time);
        break;
      }
    }
  }

  addScore(points, x, y, big) {
    this.score += points;
    const popup = this.add
      .text(x, y, `+${points}`, {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontStyle: 'bold',
        fontSize: big ? '22px' : '16px',
        color: big ? '#fde047' : '#ffffff',
        stroke: '#1b1420',
        strokeThickness: 4
      })
      .setOrigin(0.5)
      .setDepth(60);
    this.tweens.add({
      targets: popup,
      y: y - 34,
      alpha: 0,
      duration: 720,
      ease: 'Quad.easeOut',
      onComplete: () => popup.destroy()
    });
    this.emitHud();
  }

  spawnHit(x, y, big) {
    const spark = this.add
      .image(x, y, 'fx-hit')
      .setDepth(56)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setScale(big ? 0.75 : 0.45)
      .setAngle(Phaser.Math.Between(-25, 25));
    this.tweens.add({
      targets: spark,
      scale: big ? 1.9 : 1.25,
      alpha: 0,
      angle: spark.angle + 35,
      duration: big ? 240 : 170,
      ease: 'Cubic.easeOut',
      onComplete: () => spark.destroy()
    });
    this.cameras.main.shake(big ? 220 : 95, big ? 0.012 : 0.004);
  }

  onPlayerSpecial(player) {
    if (this.phase !== 'playing') return;
    this.emitHud();

    const ring = this.add
      .image(player.x, player.y - 48, 'fx-ring')
      .setDepth(45)
      .setScale(0.35)
      .setAlpha(0.95)
      .setBlendMode(Phaser.BlendModes.ADD);
    this.tweens.add({
      targets: ring,
      scale: 1.45,
      alpha: 0,
      angle: 110,
      duration: 520,
      ease: 'Cubic.easeOut',
      onComplete: () => ring.destroy()
    });

    this.cameras.main.flash(130, 255, 224, 130);

    const token = this.runToken;
    this.time.delayedCall(150, () => {
      if (token !== this.runToken || this.phase !== 'playing' || this.paused) return;
      const ring2 = this.add
        .image(player.x, player.y - 48, 'fx-ring')
        .setDepth(45)
        .setScale(0.5)
        .setAlpha(0.85)
        .setBlendMode(Phaser.BlendModes.ADD);
      this.tweens.add({
        targets: ring2,
        scale: 1.75,
        alpha: 0,
        angle: -110,
        duration: 460,
        ease: 'Cubic.easeOut',
        onComplete: () => ring2.destroy()
      });
      this.cameras.main.shake(220, 0.012);
      haptic('impact');
    });
  }

  onEnemyWindup(enemy) {
    if (this.phase !== 'playing' || this.paused) return;
    const warn = this.add
      .text(enemy.x, enemy.y - 108, '!', {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontStyle: 'bold',
        fontSize: '28px',
        color: '#ff4d4d',
        stroke: '#1b1420',
        strokeThickness: 5
      })
      .setOrigin(0.5)
      .setDepth(55);
    this.tweens.add({
      targets: warn,
      y: warn.y - 12,
      alpha: 0,
      duration: 430,
      ease: 'Quad.easeOut',
      onComplete: () => warn.destroy()
    });
  }

  onEnemyKO(enemy, heavy) {
    this.killed += 1;
    haptic('impact');
    if (enemy.shadow) enemy.shadow.setVisible(false);

    const dir = enemy.x >= this.player.x ? 1 : -1;
    this.tweens.add({
      targets: enemy,
      x: enemy.x + dir * (heavy ? 96 : 58),
      y: enemy.y - (heavy ? 55 : 26),
      angle: dir * 82,
      alpha: 0.12,
      duration: 640,
      ease: 'Cubic.easeOut',
      onComplete: () => this.removeEnemy(enemy)
    });

    if (this.killed >= WAVE_SIZE) {
      const token = this.runToken;
      this.time.delayedCall(1050, () => {
        if (token === this.runToken && this.phase === 'playing') {
          this.endRun('won');
        }
      });
    } else if (this.pendingSpawns > 0) {
      this.scheduleSpawns(680);
    }
  }

  removeEnemy(enemy) {
    if (!enemy) return;
    const idx = this.enemies.indexOf(enemy);
    if (idx >= 0) this.enemies.splice(idx, 1);
    if (enemy.body) enemy.body.enable = false;
    if (this.enemyGroup.contains(enemy)) this.enemyGroup.remove(enemy);
    if (!enemy.isDestroyed) enemy.destroy();
    this.emitHud();
  }

  handlePlayerKO(time) {
    haptic('impact');
    this.cameras.main.shake(320, 0.016);
    this.tweens.add({
      targets: this.player,
      angle: this.player.facing > 0 ? -78 : 78,
      y: this.player.y - 28,
      alpha: 0.4,
      duration: 620,
      ease: 'Cubic.easeOut'
    });

    const token = this.runToken;
    this.time.delayedCall(1150, () => {
      if (token === this.runToken && this.phase === 'playing') {
        this.endRun('lost');
      }
    });
  }
}
