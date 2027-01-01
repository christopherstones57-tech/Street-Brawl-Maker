// The side-scrolling street fight. Owns the world, the player, the enemy wave,
// the camera, combat hit resolution and all run states (title, playing, won,
// lost, paused). The HUD scene reads this scene's public fields and listens
// for its 'hud' and 'state' events.

import {
  ATTACKS,
  BOSS_SPECIAL,
  BREAKABLE,
  PROP_DROPS,
  WEAPON,
  COMBO,
  DAWDLE,
  ENEMY,
  GROUND_Y,
  LANE_MIN_Y,
  LANE_MAX_Y,
  DEPTH_TOLERANCE,
  MAX_ACTIVE_ENEMIES,
  MAX_WAVE_COUNT,
  SCORE_BOSS,
  SCORE_KO,
  STAGE_WIDTH,
  THROW,
  difficultyDef,
  boxesOverlap,
  hurtBox,
  normalizePropDrop,
  normalizePickupKind
} from '../combat.js';
import { buildBuiltinProps } from '../props/imageProps.js';
import { ensureCharacterStore } from '../art/characterArt.js';
import { refreshCharacterTextures } from '../characters/characterRenderer.js';
import { characterStore } from '../characters/characterStore.js';
import { enemyProfile } from '../characters/roster.js';
import { propStore } from '../props/propStore.js';
import { propTextureKey, refreshPropTextures } from '../props/propRenderer.js';
import { stageStore, obstacleFootprint } from '../stage/stageStore.js';
import { getLayerImage, getLayerGif, gifFrameIndex } from '../stage/layerImages.js';
import { readGamepad } from '../gamepad.js';
import { startMusic, setMusicPaused } from '../audio/music.js';
import { playSfx, playKoCry } from '../audio/sfx.js';
import {
  submitScore,
  getHighScore,
  getDifficulty,
  getBestCombo,
  submitBestCombo,
  submitRunRecords,
  getPlayerFighter
} from '../project/projectStore.js';
import {
  rememberPlayerAction,
  rememberPlayerHit,
  rememberPlayerMiss,
  readSkill
} from '../ai/playerMemory.js';
import { computeLayout } from '../layout.js';
import { Enemy } from '../entities/Enemy.js';
import { Player } from '../entities/Player.js';
import { haptic } from '../haptics.js';

const WAVE_TRIGGER_AHEAD = 190;

// The player actions the enemies watch and remember, and the subset that are
// attacks (whose landing or missing is remembered too).
const LEARNED_PLAYER_ACTIONS = new Set([
  'punch',
  'kick',
  'flyingKick',
  'special',
  'grab',
  'throw',
  'jump'
]);
const LEARNED_PLAYER_ATTACKS = new Set(['punch', 'kick', 'flyingKick', 'special']);

/// Pickup textures for breakable props: a white medkit with a red cross, a
/// roast chicken on a plate and a gold star. Drawn once and reused for every run.
function ensurePickupTextures(scene) {
  if (!scene.textures.exists('pickup-medkit')) {
    const canvas = document.createElement('canvas');
    canvas.width = 26;
    canvas.height = 26;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(3, 6, 20, 17);
    ctx.fillStyle = '#e11d48';
    ctx.fillRect(11, 9, 4, 11);
    ctx.fillRect(8, 12, 10, 5);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2;
    ctx.strokeRect(3, 6, 20, 17);
    scene.textures.addCanvas('pickup-medkit', canvas);
  }
  if (!scene.textures.exists('pickup-chicken')) {
    const canvas = document.createElement('canvas');
    canvas.width = 26;
    canvas.height = 26;
    const ctx = canvas.getContext('2d');
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2;
    // Plate under the bird.
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.ellipse(13, 21, 11, 3.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Drumstick bones poking out either side.
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(8, 9);
    ctx.lineTo(4, 5);
    ctx.moveTo(18, 9);
    ctx.lineTo(22, 5);
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(4, 5, 2, 0, Math.PI * 2);
    ctx.arc(22, 5, 2, 0, Math.PI * 2);
    ctx.fill();
    // Roast body and its crispy highlight.
    ctx.fillStyle = '#c2741f';
    ctx.beginPath();
    ctx.ellipse(13, 14, 8, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#e8a948';
    ctx.beginPath();
    ctx.ellipse(11, 12, 4, 2.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#a85f17';
    ctx.beginPath();
    ctx.arc(8, 9, 3, 0, Math.PI * 2);
    ctx.arc(18, 9, 3, 0, Math.PI * 2);
    ctx.fill();
    scene.textures.addCanvas('pickup-chicken', canvas);
  }
  if (!scene.textures.exists('pickup-star')) {
    const canvas = document.createElement('canvas');
    canvas.width = 26;
    canvas.height = 26;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fde047';
    ctx.strokeStyle = '#7c2d12';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 11 : 5;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const px = 13 + Math.cos(a) * r;
      const py = 14 + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    scene.textures.addCanvas('pickup-star', canvas);
  }
}

/// Textures for the throwable street weapons a broken prop can leave behind:
/// a green glass bottle and a wooden street crate.
function ensureWeaponTextures(scene) {
  if (!scene.textures.exists('weapon-bottle')) {
    const canvas = document.createElement('canvas');
    canvas.width = 22;
    canvas.height = 22;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#16a34a';
    ctx.strokeStyle = '#052e16';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(7, 8, 8, 12, 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillRect(9, 3, 4, 6);
    ctx.strokeRect(9, 3, 4, 6);
    ctx.fillStyle = '#86efac';
    ctx.fillRect(8, 11, 2, 7);
    scene.textures.addCanvas('weapon-bottle', canvas);
  }
  if (!scene.textures.exists('weapon-crate')) {
    const canvas = document.createElement('canvas');
    canvas.width = 22;
    canvas.height = 22;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#a16207';
    ctx.strokeStyle = '#3b1d06';
    ctx.lineWidth = 2;
    ctx.fillRect(3, 4, 16, 14);
    ctx.strokeRect(3, 4, 16, 14);
    ctx.strokeStyle = '#713f12';
    ctx.beginPath();
    ctx.moveTo(4, 5);
    ctx.lineTo(18, 17);
    ctx.moveTo(18, 5);
    ctx.lineTo(4, 17);
    ctx.stroke();
    scene.textures.addCanvas('weapon-crate', canvas);
  }
}

/// Shockwave texture for boss ground slams: a jagged crest of golden fire
/// that travels out along the street and has to be jumped over.
function ensureBossTextures(scene) {
  if (scene.textures.exists('boss-shockwave')) return;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 40;
  const ctx = canvas.getContext('2d');
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(4, 36);
  for (let i = 0; i <= 8; i++) {
    const x = 4 + i * 7;
    const y = i % 2 === 0 ? 30 : 8 + (i % 4 === 0 ? 6 : 0);
    ctx.lineTo(x, y);
  }
  ctx.lineTo(60, 36);
  ctx.closePath();
  ctx.fillStyle = '#ff9f1c';
  ctx.fill();
  ctx.strokeStyle = '#ffe066';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(14, 32);
  for (let i = 0; i <= 4; i++) {
    const x = 14 + i * 9;
    const y = i % 2 === 0 ? 26 : 16;
    ctx.lineTo(x, y);
  }
  ctx.strokeStyle = '#fff7cc';
  ctx.lineWidth = 2;
  ctx.stroke();
  scene.textures.addCanvas('boss-shockwave', canvas);
}

export class BrawlScene extends Phaser.Scene {
  constructor() {
    super('Brawl');
  }

  create() {
    ensureCharacterStore();
    if (!propStore.ready) {
      propStore.init(buildBuiltinProps());
    }
    if (!stageStore.ready) {
      stageStore.init();
    }
    // Rebuild the runtime frames from the latest character sheets so edits
    // made in the character editor take effect in play mode.
    refreshCharacterTextures(this);
    refreshPropTextures(this);

    this.stage = stageStore.stage;
    this.weatherId = this.stage.weather || 'clear';
    const sortedWaves = [...(this.stage.waves || [])].sort((a, b) => a.x - b.x);
    this.stageWaves = sortedWaves;
    this.waves = sortedWaves;
    // A single-wave playtest started from the stage editor: only that wave
    // spawns, the player starts beside its trigger and the stage start and
    // high score are left as they are.
    this.waveTest = null;
    const waveTest = this.registry.get('waveTest');
    if (waveTest && typeof waveTest === 'object' && typeof waveTest.waveId === 'string') {
      const target = (this.stage.waves || []).find(
        (w) => w && w.id === waveTest.waveId
      );
      if (target) {
        this.waveTest = { waveId: target.id };
        this.waves = [target];
      }
    }
    this.waveIndex = 0;
    this.spawnQueue = [];
    this.phase = 'title';
    this.paused = false;
    this.padPrev = {};
    this.score = 0;
    this.killed = 0;
    this.combo = 0;
    this.bestCombo = 0;
    this.comboExpireAt = 0;
    this.dawdleMs = 0;
    this.moveOnNotice = false;
    this.difficulty = difficultyDef(getDifficulty());
    this.highScore = getHighScore();
    this.newHighScore = false;
    this.runTimeMs = 0;
    this.propsSmashed = 0;
    this.runToken = 0;
    this.lastPlayerState = null;
    this.enemies = [];
    this.ignoreActionsUntil = 0;
    this.keyLeft = false;
    this.keyRight = false;
    this.keyUp = false;
    this.keyDown = false;

    this.intent = {
      axis: 0,
      axisY: 0,
      touchAxis: 0,
      touchAxisY: 0,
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
    // Fighters share the lane plane, so collisions separate sideways first:
    // bodies touching on the same lane must never be pushed forward off it.
    this.physics.world.forceX = true;

    const start = this.playerSpawn();
    this.player = new Player(this, start.x, start.y, getPlayerFighter());
    this.enemyGroup = this.physics.add.group();
    // The player can walk into an enemy but never shove it: mid-attack the
    // hitbox does the work, and any other time the collider separates the two
    // the enemy is put back exactly where it was so only the player gives way.
    this.physics.add.collider(
      this.player,
      this.enemyGroup,
      (player, enemy) => {
        const snap = enemy && enemy.pushSnap;
        if (!snap || !enemy.body || enemy.isDestroyed) return;
        enemy.pushSnap = null;
        enemy.groundY = snap.groundY;
        enemy.body.reset(snap.x, snap.groundY);
        enemy.setVelocityX(snap.vx);
        enemy.syncDepth();
        enemy.updateShadow();
      },
      (player, enemy) => {
        if (this.player.attacking()) return false;
        if (enemy && enemy.body && enemy.body.enable) {
          enemy.pushSnap = {
            x: enemy.x,
            groundY: enemy.groundY,
            vx: enemy.body.velocity ? enemy.body.velocity.x : 0
          };
        }
        return true;
      },
      this
    );
    this.physics.add.collider(this.enemyGroup, this.enemyGroup);
    if (this.obstacleGroup) {
      this.physics.add.collider(this.player, this.obstacleGroup);
      this.physics.add.collider(this.enemyGroup, this.obstacleGroup);
    }

    // A dark backdrop when the stage has no sky layer of its own.
    this.cameras.main.setBackgroundColor(0x0b111d);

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

    const wantsPlaytest = this.registry.get('stagePlaytest') === true;
    this.registry.set('stagePlaytest', false);
    if (wantsPlaytest) {
      this.time.delayedCall(90, () => {
        if (this.phase === 'title') this.startRun();
      });
    }
  }

  buildStreet() {
    const stage = this.stage;
    this.parallaxLayers = [];
    this.solidRects = [];
    this.obstacleGroup = this.physics.add.staticGroup();

    // Background layers with their own parallax speeds and depths. A layer
    // draws an imported picture — a still PNG or an animated GIF. A sky layer
    // without a picture falls back to the smooth sky gradient; a backdrop
    // without a picture draws nothing.
    const layers = [...(stage.layers || [])].sort((a, b) => a.depth - b.depth);
    for (const layer of layers) {
      const depth = layer.depth;
      const scale = Number.isFinite(layer.scale) ? layer.scale : 1;
      const gif = layer.image ? getLayerGif(layer.image) : null;
      const picture = !gif && layer.image ? getLayerImage(layer.image, null) : null;
      let key = 'sky-grad';
      let gifState = null;
      const weatherTag = this.weatherId;
      if (gif) {
        // An animated background: one canvas texture whose picture is swapped
        // for the GIF's current frame as the clock runs.
        key = `layer-gif-${layer.id}-${layer.image ? layer.image.length : 0}-${weatherTag}`;
        if (this.textures.exists(key)) this.textures.remove(key);
        const canvas = document.createElement('canvas');
        canvas.width = gif.width;
        canvas.height = gif.height;
        const gifCtx = canvas.getContext('2d');
        const tex = this.textures.addCanvas(key, canvas);
        gifCtx.drawImage(gif.frames[0], 0, 0);
        if (tex && tex.refresh) tex.refresh();
        gifState = { gif, canvas, ctx: gifCtx, tex, frame: 0, start: this.time.now };
      } else if (picture) {
        key = `layer-img-${layer.id}-${layer.image ? layer.image.length : 0}-${weatherTag}`;
        if (this.textures.exists(key)) this.textures.remove(key);
        this.textures.addCanvas(key, picture);
      }
      if (layer.kind === 'sky') {
        const sprite = this.add
          .image(0, 0, key)
          .setOrigin(0, 0)
          .setDepth(depth);
        this.parallaxLayers.push({ kind: 'sky', layer, sprite, gifState });
      } else if (gif || picture) {
        const naturalH = gif ? gif.height || 64 : picture.height || 64;
        const sprite = this.add
          .tileSprite(0, layer.y, STAGE_WIDTH + 128, naturalH * scale, key)
          .setOrigin(0, 1)
          .setTileScale(scale, scale)
          .setDepth(depth);
        this.parallaxLayers.push({
          kind: layer.kind,
          layer,
          sprite,
          naturalH,
          scale,
          gifState
        });
      }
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

    // Placed street props and solid obstacles, rendered by depth.
    this.breakables = [];
    this.pickups = [];
    this.weapons = [];
    this.flyingWeapons = [];
    this.heldWeapon = null;
    this.shockwaves = [];
    const props = [...(stage.props || [])].sort((a, b) => a.depth - b.depth);
    for (const item of props) {
      const prop = propStore.get(item.propId);
      if (!prop) continue;
      const scale = item.scale || 1;
      const depth = item.depth;
      const sprite = this.add
        .image(item.x, item.y, propTextureKey(prop.id))
        .setOrigin(0.5, 1)
        .setScale(scale)
        .setDepth(depth);
      let fp = null;
      let zone = null;
      if (item.solid) {
        fp = obstacleFootprint(prop, item);
        zone = this.add.rectangle(fp.x, fp.y, fp.w, fp.h, 0x000000, 0);
        this.physics.add.existing(zone, true);
        this.obstacleGroup.add(zone);
        this.solidRects.push(fp);
      }
      sprite.setData('stageItemId', item.id);
      if (item.breakable) {
        const w = prop.width * scale;
        const h = prop.height * scale;
        const maxHealth = Math.max(1, Math.round(item.health || BREAKABLE.defaultHealth));
        this.breakables.push({
          item,
          prop,
          sprite,
          zone,
          footprint: fp,
          box: { x: item.x - w / 2, y: item.y - h, w, h },
          maxHealth,
          health: maxHealth,
          broken: false,
          dropGiven: false
        });
      }
    }
  }

  layoutParallaxLayers() {
    if (!this.parallaxLayers) return;
    const cam = this.cameras.main;
    const view = cam.worldView;
    for (const item of this.parallaxLayers) {
      if (!item.sprite) continue;
      if (item.kind === 'sky') {
        item.sprite.setPosition(view.x - 8, view.y - 8);
        item.sprite.setDisplaySize(view.width + 16, view.height + 16);
      } else {
        item.sprite.x = view.x - 16;
      }
    }
  }

  updateParallax(time, delta) {
    if (!this.parallaxLayers) return;
    const cam = this.cameras.main;
    const view = cam.worldView;
    for (const item of this.parallaxLayers) {
      if (!item.sprite) continue;
      if (item.gifState) {
        // Animated GIF layer: swap the canvas texture to the current frame.
        const state = item.gifState;
        const idx = gifFrameIndex(state.gif, time - state.start);
        if (idx !== state.frame) {
          state.frame = idx;
          state.ctx.clearRect(0, 0, state.canvas.width, state.canvas.height);
          state.ctx.drawImage(state.gif.frames[idx], 0, 0);
          if (state.tex && state.tex.refresh) state.tex.refresh();
        }
      }
      if (item.kind === 'sky') {
        item.sprite.setPosition(view.x - 8, view.y - 8);
        item.sprite.setDisplaySize(view.width + 16, view.height + 16);
      } else {
        item.sprite.x = view.x - 16;
        const parallax = item.layer.parallax || 0;
        item.sprite.tilePositionX = cam.scrollX * parallax;
      }
    }
  }

  obstacleAt(x, y) {
    if (!this.solidRects) return null;
    for (const r of this.solidRects) {
      if (x < r.x - r.w / 2 - 14 || x > r.x + r.w / 2 + 14) continue;
      if (y > r.y - r.h / 2 - 1 && y < r.y + r.h / 2 + 23) return r;
    }
    return null;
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
    this.keyUp = this.cursors.up.isDown || this.wasd.W.isDown;
    this.keyDown = this.cursors.down.isDown || this.wasd.S.isDown;

    const JustDown = Phaser.Input.Keyboard.JustDown;
    if (JustDown(this.cursors.space)) {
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

    // Keep the horizon around 58% down so the sky and backdrop layers are
    // visible above the street on both portrait and wide screens.
    const horizon = 0.58;
    this.camTopY = -horizon * layout.viewH;
    cam.setBounds(0, this.camTopY, STAGE_WIDTH, layout.viewH);

    if (this.player) {
      cam.startFollow(this.player, true, 0.12, 0.12);
    }
    this.layoutParallaxLayers();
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

  /// The boss on the street right now, or null when none is alive. A boss
  /// wave's boss and the bosses of the final wave both count, and the HUD
  /// shows the boss health bar for whichever is fighting.
  activeBoss() {
    for (const enemy of this.enemies) {
      if (!enemy || enemy.isDestroyed) continue;
      if (enemy.isBoss && enemy.state !== 'dead') return enemy;
    }
    return null;
  }

  enemiesLeft() {
    return this.aliveCount() + this.spawnQueue.length + this.remainingUnactivated();
  }

  remainingUnactivated() {
    let n = 0;
    for (let i = this.waveIndex; i < this.waves.length; i++) {
      const wave = this.waves[i];
      const chosen = Array.isArray(wave.enemies) ? wave.enemies.length : 0;
      n +=
        chosen > 0
          ? Math.min(MAX_WAVE_COUNT, chosen)
          : Phaser.Math.Clamp(Math.round(wave.count || 1), 1, MAX_WAVE_COUNT);
    }
    return n;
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
    setMusicPaused(value);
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

  /// Where the player starts this run: the stage's own start point, or in a
  /// wave playtest, right beside that wave's trigger on its lane.
  playerSpawn() {
    if (this.waveTest) {
      const wave = this.waves[0];
      if (wave) {
        return {
          x: Phaser.Math.Clamp(wave.x - WAVE_TRIGGER_AHEAD + 8, 60, STAGE_WIDTH - 60),
          y: Phaser.Math.Clamp(wave.y ?? GROUND_Y, LANE_MIN_Y, LANE_MAX_Y)
        };
      }
    }
    return this.stage.start || { x: 220, y: GROUND_Y };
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
    this.combo = 0;
    this.bestCombo = 0;
    this.comboExpireAt = 0;
    this.dawdleMs = 0;
    this.moveOnNotice = false;
    this.difficulty = difficultyDef(getDifficulty());
    this.highScore = getHighScore();
    this.newHighScore = false;
    this.runTimeMs = 0;
    this.propsSmashed = 0;
    this.waveIndex = 0;
    this.spawnQueue = [];
    this.lastPlayerState = null;
    this.phase = 'playing';
    this.paused = false;
    this.ignoreActionsUntil = this.time.now + 200;
    this.resetBreakables();
    this.clearShockwaves();

    this.physics.world.resume();
    const start = this.playerSpawn();
    this.player.reset(start.x, start.y);

    const cam = this.cameras.main;
    cam.startFollow(this.player, true, 1, 1);
    cam.setLerp(0.12, 0.12);

    this.clearActions();
    this.intent.touchAxis = 0;
    this.intent.touchAxisY = 0;
    setMusicPaused(false);
    startMusic();
    this.emitHud();
    this.events.emit('state');
    this.activateDueWaves();
  }

  endRun(phase) {
    if (this.phase !== 'playing') return;
    this.phase = phase;
    this.paused = false;
    this.time.paused = false;
    this.physics.world.pause();
    setMusicPaused(false);
    this.clearActions();

    if (phase === 'won' && this.player.state !== 'dead') {
      this.tweens.killTweensOf(this.player);
      this.player.grounded = true;
      this.player.body.allowGravity = false;
      this.player.body.reset(this.player.x, this.player.groundY);
      this.player.state = 'idle';
      this.player.stateTime = 0;
      this.player.setAngle(0).setAlpha(1);
      this.player.syncDepth();
      this.player.updateShadow();
    }

    // A wave playtest never touches the saved high score or combo record.
    let best;
    let comboBest;
    if (this.waveTest) {
      best = { highScore: getHighScore(), isNewBest: false };
      comboBest = { bestCombo: getBestCombo(), isNewBest: false };
    } else {
      best = submitScore(this.score);
      comboBest = submitBestCombo(this.bestCombo);
      submitRunRecords({
        won: phase === 'won',
        timeMs: this.runTimeMs,
        enemies: this.killed,
        props: this.propsSmashed
      });
    }
    this.highScore = best.highScore;
    this.newHighScore = best.isNewBest;

    const result = {
      won: phase === 'won',
      waveTest: Boolean(this.waveTest),
      score: Math.max(0, Math.floor(this.score)),
      highScore: Math.max(0, Math.floor(this.highScore)),
      newRecord: Boolean(this.newHighScore),
      bestCombo: Math.max(0, Math.floor(this.bestCombo || 0)),
      savedBestCombo: Math.max(0, Math.floor(comboBest.bestCombo || 0)),
      comboRecord: Boolean(comboBest.isNewBest),
      enemies: Math.max(0, Math.floor(this.killed)),
      props: Math.max(0, Math.floor(this.propsSmashed)),
      timeMs: Math.max(0, Math.round(this.runTimeMs))
    };

    this.scene.stop('Hud');
    this.scene.start('Results', result);
  }

  scheduleSpawns(delay) {
    const token = this.runToken;
    this.time.delayedCall(delay, () => {
      if (token !== this.runToken || this.phase !== 'playing' || this.paused) return;
      this.spawnNextFromQueue();
      if (this.spawnQueue.length > 0 && this.aliveCount() < MAX_ACTIVE_ENEMIES) {
        this.scheduleSpawns(620);
      }
    });
  }

  activateDueWaves() {
    let activated = false;
    while (this.waveIndex < this.waves.length) {
      const wave = this.waves[this.waveIndex];
      if (this.player.x >= wave.x - WAVE_TRIGGER_AHEAD) {
        const stageIndex = this.stageWaves.indexOf(wave);
        this.enqueueWave(wave, stageIndex >= 0 ? stageIndex : this.waveIndex);
        this.waveIndex += 1;
        activated = true;
      } else {
        break;
      }
    }
    if (activated) {
      this.emitHud();
      if (this.spawnQueue.length > 0 && this.aliveCount() < MAX_ACTIVE_ENEMIES) {
        this.scheduleSpawns(320);
      }
    }
  }

  /// One of the bosses in the roster, or null when it has none: a boss wave
  /// brings a boss out first and the final wave ends with one.
  pickBossType() {
    const bosses = [];
    for (const id of characterStore.enemyIds()) {
      if (enemyProfile(id).boss) bosses.push(id);
    }
    if (bosses.length === 0) return null;
    return bosses[Math.floor(Math.random() * bosses.length)];
  }

  /// Choose which character in the enemy roster spawns for one slot of a
  /// wave: regular enemies unlock as the stage goes on, and the last spawn
  /// of the final wave is one of the bosses.
  pickEnemyType(waveNumber, spawnIndex, count) {
    const regular = [];
    for (const id of characterStore.enemyIds()) {
      if (!enemyProfile(id).boss) regular.push(id);
    }
    const totalWaves = Math.max(1, (this.stageWaves || this.waves).length);
    const waveNum = Math.max(0, Math.min(totalWaves - 1, waveNumber || 0));
    const isLastWave = waveNum >= totalWaves - 1;
    if (isLastWave && spawnIndex === count - 1) {
      const boss = this.pickBossType();
      if (boss) return boss;
    }
    if (regular.length === 0) return characterStore.enemyIds()[0] || null;
    const topTier = regular.reduce(
      (high, id) => Math.max(high, enemyProfile(id).tier),
      1
    );
    const progress = totalWaves > 1 ? waveNum / (totalWaves - 1) : 1;
    const maxTier = 1 + progress * (topTier - 1);
    const unlocked = regular.filter((id) => enemyProfile(id).tier <= maxTier);
    const pool = unlocked.length > 0 ? unlocked : [regular[0]];
    return pool[Math.floor(Math.random() * pool.length)];
  }

  enqueueWave(wave, waveNumber) {
    const oy = [-28, 28, -14, 14, 0, 0];
    const pushSpot = (charId, boss, index, count) => {
      this.spawnQueue.push({
        lane: Phaser.Math.Clamp(
          Math.round((wave.y ?? GROUND_Y) + oy[index % oy.length]),
          LANE_MIN_Y + 6,
          LANE_MAX_Y - 6
        ),
        index,
        count,
        waveId: wave.id,
        boss,
        charId,
        // Alternate sides for groups so enemies close in from both edges when
        // the screen has room for it.
        preferRight: index % 2 === 1
      });
    };

    const chosen = Array.isArray(wave.enemies)
      ? wave.enemies
          .filter((id) => typeof id === 'string' && id)
          .slice(0, MAX_WAVE_COUNT)
      : [];
    if (chosen.length > 0) {
      // The wave's chosen enemies spawn in the order they were picked; the
      // first boss in the list is the wave's boss and clears the wave when
      // beaten.
      let bossTaken = false;
      for (let i = 0; i < chosen.length; i++) {
        const id = characterStore.get(chosen[i])
          ? chosen[i]
          : this.pickEnemyType(waveNumber || 0, i, chosen.length);
        if (!id) continue;
        const isBoss = Boolean(enemyProfile(id).boss);
        const boss = isBoss && !bossTaken;
        if (boss) bossTaken = true;
        pushSpot(id, boss, i, chosen.length);
      }
      return;
    }

    // Waves with no enemies picked fill in from the unlocked roster.
    const count = Phaser.Math.Clamp(Math.round(wave.count || 1), 1, MAX_WAVE_COUNT);
    for (let i = 0; i < count; i++) {
      // A boss wave brings out a boss in place of a normal enemy: the first
      // spawn is the boss, any further spawns are the wave's usual enemies.
      const boss = Boolean(wave.boss) && i === 0;
      const bossId = boss ? this.pickBossType() : null;
      const charId = bossId || this.pickEnemyType(waveNumber || 0, i, count);
      if (!charId) continue;
      pushSpot(charId, boss, i, count);
    }
  }

  allWavesCleared() {
    return (
      this.waveIndex >= this.waves.length &&
      this.spawnQueue.length === 0 &&
      this.aliveCount() === 0
    );
  }

  /// Pick a spawn point just inside the visible screen's left or right edge,
  /// falling back to whichever side has room inside the stage bounds, so an
  /// enemy is never off-screen.
  edgeSpawnX(preferRight) {
    const view = this.cameras.main.worldView;
    const margin = 42;
    const leftX = Math.round(view.left + margin);
    const rightX = Math.round(view.right - margin);
    const leftOk = leftX >= 70;
    const rightOk = rightX <= STAGE_WIDTH - 70;
    if (leftOk && rightOk) return preferRight ? rightX : leftX;
    if (leftOk) return leftX;
    if (rightOk) return rightX;
    // The whole stage fits on screen: use the edge farther from the player.
    if (this.player && this.player.x < STAGE_WIDTH / 2) return STAGE_WIDTH - 64;
    return 64;
  }

  spawnNextFromQueue() {
    if (this.spawnQueue.length === 0) return false;
    if (this.aliveCount() >= MAX_ACTIVE_ENEMIES) return false;

    const spot = this.spawnQueue.shift();
    const x = this.edgeSpawnX(spot.preferRight);
    const lane = spot.lane;
    const enemy = new Enemy(this, x, lane, spot.charId);
    enemy.waveId = spot.waveId;
    enemy.waveBoss = Boolean(spot.boss);
    enemy.flankSide = this.flankSideFor(enemy);
    this.enemyGroup.add(enemy);

    // Re-assert the collision shape in case the physics group touched it.
    enemy.body.setSize(ENEMY.bodyWidth, ENEMY.bodyHeight);
    enemy.body.setOffset(
      Math.round((64 - ENEMY.bodyWidth) / 2),
      128 - ENEMY.bodyHeight
    );
    enemy.body.collideWorldBounds = true;
    enemy.body.allowGravity = false;
    enemy.body.reset(x, lane);
    enemy.syncDepth();

    this.enemies.push(enemy);
    enemy.updateShadow();
    this.emitHud();
    return true;
  }

  /// Watch what the player does so the enemies can learn the player's
  /// repeated moves: every new action is remembered, and each attack that
  /// ends is recorded as landed or missed.
  observePlayer() {
    const state = this.player.state;
    if (state === this.lastPlayerState) return;
    const previous = this.lastPlayerState;
    if (LEARNED_PLAYER_ACTIONS.has(state)) rememberPlayerAction(state);
    if (LEARNED_PLAYER_ATTACKS.has(previous)) {
      if (this.player.hitSet.size > 0) rememberPlayerHit(previous);
      else rememberPlayerMiss(previous);
    }
    this.lastPlayerState = state;
  }

  /// One enemy at a time may swing from each side of the player, so a pair
  /// that has surrounded the player can attack from both sides at once. Once
  /// the enemies have learnt the player well they pair up and attack two at a
  /// time from each side.
  canEnemyAttack(enemy) {
    if (this.phase !== 'playing') return false;
    const side = this.player && enemy.x >= this.player.x ? 1 : -1;
    const maxPerSide = readSkill() >= 0.6 ? 2 : 1;
    let attackers = 0;
    for (const other of this.enemies) {
      if (other === enemy || other.state !== 'attack') continue;
      const otherSide = this.player && other.x >= this.player.x ? 1 : -1;
      if (otherSide === side) attackers += 1;
    }
    return attackers < maxPerSide;
  }

  /// Which side of the player an enemy should flank from: the side with fewer
  /// living enemies already assigned to it, so the pack splits either side of
  /// the player instead of queueing up on one.
  flankSideFor(enemy) {
    let left = 0;
    let right = 0;
    for (const other of this.enemies) {
      if (!other || other === enemy || other.isDestroyed) continue;
      if (other.state === 'dead') continue;
      if (other.flankSide < 0) left += 1;
      else if (other.flankSide > 0) right += 1;
    }
    if (left < right) return -1;
    if (right < left) return 1;
    return this.player && enemy.x < this.player.x ? -1 : 1;
  }

  /// Keep the pack split either side of the player: a lone enemy fights from
  /// the side it is already on, and when every living enemy has been assigned
  /// the same side one of them is sent around to flank from the other.
  rebalanceFlanks() {
    if (!this.player) return;
    const boss = this.activeBoss();
    let total = 0;
    let left = 0;
    let right = 0;
    let last = null;
    for (const enemy of this.enemies) {
      if (!enemy || enemy.isDestroyed || enemy.state === 'dead') continue;
      if (!enemy.flankSide) enemy.flankSide = this.flankSideFor(enemy);
      total += 1;
      last = enemy;
      if (enemy.flankSide < 0) left += 1;
      else if (enemy.flankSide > 0) right += 1;
    }
    if (total === 0) return;

    // With a boss on the street the ordinary enemies fight smarter: they
    // keep circling round to the side behind the player's back, changing
    // sides every few seconds to come at the player from behind. The boss
    // just fights from wherever it is.
    if (boss) {
      boss.flankSide = boss.x >= this.player.x ? 1 : -1;
      const behind = this.player.facing >= 0 ? -1 : 1;
      const now = this.time.now;
      for (const enemy of this.enemies) {
        if (!enemy || enemy.isDestroyed || enemy.isBoss || enemy.state === 'dead') continue;
        if (
          enemy.state === 'hurt' ||
          enemy.state === 'down' ||
          enemy.state === 'grabbed' ||
          enemy.state === 'thrown' ||
          enemy.state === 'attack'
        ) {
          continue;
        }
        if (!enemy.flankSmartAt) {
          enemy.flankSmartAt = now + Phaser.Math.Between(1000, 2000);
          continue;
        }
        if (now < enemy.flankSmartAt) continue;
        enemy.flankSmartAt = now + Phaser.Math.Between(2200, 3600);
        if (enemy.flankSide !== behind) enemy.flankSide = behind;
      }
      return;
    }

    if (total === 1) {
      if (last) last.flankSide = last.x >= this.player.x ? 1 : -1;
      return;
    }
    if (left === 0 || right === 0) {
      if (last) last.flankSide = left > 0 ? 1 : -1;
    }
  }

  /// Keep every live enemy inside the visible screen and the walkable lane so
  /// a knocked-back, dashing, retreating or colliding fighter can never leave
  /// the view or slip off the front of the street.
  keepEnemyInArena(enemy) {
    if (!enemy || enemy.state === 'dead' || !enemy.body || !enemy.body.enable) return;
    const view = this.cameras.main.worldView;
    const scale = enemy.depthScale || 1;
    // A margin past the half sprite width so the whole enemy stays inside the
    // screen and can never touch or cross the edge.
    const side = 42 * scale;
    const minX = Math.max(48, view.left + side);
    const maxX = Math.max(minX, Math.min(STAGE_WIDTH - 48, view.right - side));
    if (!Number.isFinite(enemy.groundY)) enemy.groundY = this.player.groundY;
    const spriteH = 128 * scale;
    const minLane = Math.min(
      LANE_MAX_Y,
      Math.max(LANE_MIN_Y, view.top + spriteH)
    );
    const maxLane = Math.max(minLane, Math.min(LANE_MAX_Y, view.bottom - 8));
    const lane = Phaser.Math.Clamp(enemy.groundY, minLane, maxLane);
    const x = Phaser.Math.Clamp(enemy.x, minX, maxX);
    if (!enemy.entered) {
      const limit = Math.max(160, (this.layout ? this.layout.viewW : 560) / 2 - 44);
      if (Math.abs(enemy.x - this.player.x) <= limit) {
        enemy.entered = true;
      }
    }

    if (
      Math.abs(x - enemy.x) > 0.5 ||
      Math.abs(lane - enemy.groundY) > 0.5 ||
      Math.abs(enemy.y - lane) > 0.5
    ) {
      const vx = enemy.body.velocity ? enemy.body.velocity.x : 0;
      enemy.groundY = lane;
      enemy.body.reset(x, lane);
      enemy.setVelocityX(vx);
      enemy.syncDepth();
      enemy.updateShadow();
    }
  }

  update(time, delta) {
    this.updateParallax(time, delta);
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
    this.runTimeMs += delta;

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

    let axisY = intent.touchAxisY;
    if (this.keyUp) axisY -= 1;
    if (this.keyDown) axisY += 1;
    if (pad && pad.axisY) axisY += pad.axisY;
    intent.axisY = Phaser.Math.Clamp(axisY, -1, 1);

    if (time < this.ignoreActionsUntil) this.clearActions();

    if (this.combo > 0 && time >= this.comboExpireAt) {
      this.combo = 0;
      this.emitHud();
    }

    this.player.update(time, delta, intent);
    this.observePlayer();
    this.clearActions();

    this.updateDawdle(time, delta);

    this.activateDueWaves();
    if (this.waves.length === 0 && this.player.x >= STAGE_WIDTH - 90) {
      this.endRun('won');
      return;
    }

    this.rebalanceFlanks();
    for (const enemy of this.enemies) {
      enemy.update(time, delta, this.player);
      this.keepEnemyInArena(enemy);
    }

    this.updateThrows(time, delta);
    this.resolveAttacks(time);
    this.updatePickups();
    this.updateWeapons(time, delta);
    this.updateShockwaves(time, delta);
  }

  /// With no enemies left the player is expected to move on along the street.
  /// Hanging about brings up the MOVE ON notice, and staying still for five
  /// seconds after the notice is fatal.
  updateDawdle(time, delta) {
    if (this.phase !== 'playing' || this.player.state === 'dead') return;
    const waiting = this.aliveCount() === 0 && this.spawnQueue.length === 0;
    const still = this.player.state === 'idle';
    if (!waiting || !still) {
      this.dawdleMs = 0;
      if (this.moveOnNotice) this.setMoveOnNotice(false);
      return;
    }
    this.dawdleMs += delta;
    if (!this.moveOnNotice && this.dawdleMs >= DAWDLE.noticeMs) {
      this.setMoveOnNotice(true);
    }
    if (this.moveOnNotice && this.dawdleMs >= DAWDLE.noticeMs + DAWDLE.deathMs) {
      this.dawdleDeath(time);
    }
  }

  /// Staying still for five seconds after the MOVE ON notice knocks the
  /// player out.
  dawdleDeath(time) {
    this.dawdleMs = 0;
    this.setMoveOnNotice(false);
    this.player.health = 0;
    this.player.state = 'dead';
    this.player.stateTime = 0;
    this.player.setVelocityX(0);
    this.player.playFrame(this.player.animSet.ko[0]);
    playSfx('ko');
    haptic('impact');
    this.emitHud();
    this.handlePlayerKO(time);
  }

  setMoveOnNotice(show) {
    if (this.moveOnNotice === show) return;
    this.moveOnNotice = show;
    this.emitHud();
  }

  /// Put every breakable prop back together and clear the pickups: broken
  /// props only stay broken until the run restarts.
  resetBreakables() {
    for (const pickup of this.pickups || []) {
      if (pickup.sprite && !pickup.sprite.isDestroyed) {
        this.tweens.killTweensOf(pickup.sprite);
        pickup.sprite.destroy();
      }
    }
    this.pickups = [];
    this.spawnStagePickups();
    // Throwable weapons reset with the props: none carried over between runs.
    for (const weapon of this.weapons || []) {
      if (weapon.sprite && !weapon.sprite.isDestroyed) {
        this.tweens.killTweensOf(weapon.sprite);
        weapon.sprite.destroy();
      }
    }
    this.weapons = [];
    for (const weapon of this.flyingWeapons || []) {
      if (weapon.sprite && !weapon.sprite.isDestroyed) {
        this.tweens.killTweensOf(weapon.sprite);
        weapon.sprite.destroy();
      }
    }
    this.flyingWeapons = [];
    if (this.heldWeapon && this.heldWeapon.sprite && !this.heldWeapon.sprite.isDestroyed) {
      this.tweens.killTweensOf(this.heldWeapon.sprite);
      this.heldWeapon.sprite.destroy();
    }
    this.heldWeapon = null;
    if (this.player) this.player.heldWeapon = null;
    for (const entry of this.breakables || []) {
      entry.broken = false;
      entry.dropGiven = false;
      entry.health = entry.maxHealth;
      if (entry.sprite && !entry.sprite.isDestroyed) {
        entry.sprite.setVisible(true).clearTint().setAlpha(1);
      }
      if (entry.zone && entry.zone.body) entry.zone.body.enable = true;
      if (entry.footprint && !this.solidRects.includes(entry.footprint)) {
        this.solidRects.push(entry.footprint);
      }
    }
  }

  /// A player attack has connected with a breakable prop: take its health
  /// down and smash it when it runs out.
  hitBreakable(entry, def) {
    entry.health -= def.damage;
    entry.sprite.setTint(0xffffff);
    entry.sprite.setTintMode(Phaser.TintModes.FILL);
    this.time.delayedCall(70, () => {
      if (entry.sprite && !entry.sprite.isDestroyed && entry.sprite.active) {
        entry.sprite.clearTint();
      }
    });
    playSfx('hit');
    haptic('tick');
    this.spawnHit(entry.item.x, entry.item.y - entry.box.h * 0.55, false);
    if (entry.health <= 0) this.breakProp(entry);
  }

  /// The prop shatters: it bursts into debris, stops blocking the street and
  /// sometimes leaves a pickup behind.
  breakProp(entry) {
    entry.broken = true;
    entry.health = 0;
    this.propsSmashed += 1;
    entry.sprite.setVisible(false);
    if (entry.zone && entry.zone.body) entry.zone.body.enable = false;
    if (entry.footprint) {
      const idx = this.solidRects.indexOf(entry.footprint);
      if (idx >= 0) this.solidRects.splice(idx, 1);
    }
    this.spawnDebris(entry);
    playSfx('ko');
    haptic('impact');
    this.cameras.main.shake(140, 0.008);
    this.dropFromProp(entry);
    // Some wreckage is worth grabbing: a bottle or a crate to throw.
    if (Math.random() < WEAPON.dropChance) {
      const kind = WEAPON.kinds[Math.floor(Math.random() * WEAPON.kinds.length)];
      this.spawnWeapon(kind, entry.item.x, entry.item.y);
    }
  }

  /// Leave a throwable weapon on the lane where a prop broke: walking over it
  /// picks it up, and punching throws it.
  spawnWeapon(kind, x, y) {
    ensureWeaponTextures(this);
    const wx = Phaser.Math.Clamp(x, 70, STAGE_WIDTH - 70);
    const wy = Phaser.Math.Clamp(y, LANE_MIN_Y + 8, LANE_MAX_Y - 8);
    const sprite = this.add.image(wx, wy - 16, `weapon-${kind}`).setDepth(42);
    this.tweens.add({
      targets: sprite,
      y: wy - 23,
      duration: 560,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut'
    });
    this.weapons.push({ kind, x: wx, y: wy, sprite });
  }

  /// Pick up a weapon the player walks over (only when not already holding one).
  pickWeapon(weapon, index) {
    this.weapons.splice(index, 1);
    if (weapon.sprite && !weapon.sprite.isDestroyed) {
      this.tweens.killTweensOf(weapon.sprite);
      weapon.sprite.destroy();
    }
    const sprite = this.add.image(0, 0, `weapon-${weapon.kind}`).setDepth(45);
    this.heldWeapon = { kind: weapon.kind, sprite };
    if (this.player) this.player.heldWeapon = weapon.kind;
    playSfx('click');
    haptic('tick');
  }

  /// Called by the player when punching while holding a weapon: the weapon
  /// flies off in the facing direction.
  throwWeapon(player, kind) {
    if (!kind) return;
    const held = this.heldWeapon;
    this.heldWeapon = null;
    const sprite = held && held.sprite && !held.sprite.isDestroyed
      ? held.sprite
      : this.add.image(0, 0, `weapon-${kind}`).setDepth(45);
    const dir = player.facing >= 0 ? 1 : -1;
    const x = player.x + dir * 18;
    const groundY = player.groundY;
    sprite.setPosition(x, groundY - 58);
    sprite.setAngle(0);
    this.tweens.add({
      targets: sprite,
      angle: dir * 360,
      duration: 520,
      repeat: -1,
      ease: 'Linear'
    });
    this.flyingWeapons.push({
      kind,
      dir,
      x,
      groundY,
      travelled: 0,
      sprite
    });
    playSfx('kick');
    haptic('tick');
  }

  updateWeapons(time, delta) {
    // A held weapon rides in the player's hand.
    if (this.heldWeapon && this.player && !this.heldWeapon.sprite.isDestroyed) {
      const p = this.player;
      const scale = p.depthScale || 1;
      this.heldWeapon.sprite.setPosition(
        p.x - p.facing * 14 * scale,
        p.y - 56 * scale
      );
      this.heldWeapon.sprite.setAlpha(p.state === 'dead' ? 0 : 1);
    }

    // Ground weapons are picked up by walking over them.
    if (!this.heldWeapon && this.player && this.player.state !== 'dead') {
      for (let i = (this.weapons || []).length - 1; i >= 0; i--) {
        const weapon = this.weapons[i];
        if (Math.abs(this.player.x - weapon.x) > 26) continue;
        if (Math.abs(this.player.groundY - weapon.y) > 30) continue;
        this.pickWeapon(weapon, i);
        break;
      }
    }

    // Flying weapons hurt the first enemy they touch, then shatter.
    for (let i = (this.flyingWeapons || []).length - 1; i >= 0; i--) {
      const w = this.flyingWeapons[i];
      const step = WEAPON.flightSpeed * (delta / 1000);
      w.x += w.dir * step;
      w.travelled += step;
      if (!w.sprite.isDestroyed) {
        w.sprite.setX(w.x);
        w.sprite.setY(w.groundY - 58);
      }
      let hit = null;
      for (const enemy of this.enemies) {
        if (!enemy || enemy.isDestroyed || enemy.state === 'dead') continue;
        if (enemy.state === 'thrown' || enemy.state === 'grabbed') continue;
        if (Math.abs(enemy.groundY - w.groundY) > DEPTH_TOLERANCE + 8) continue;
        const reach = 28 * (enemy.depthScale || 1);
        if (Math.abs(enemy.x - w.x) > reach) continue;
        hit = enemy;
        break;
      }
      if (hit) {
        const result = hit.knockDown(
          { damage: WEAPON.damage, knockback: WEAPON.knockback },
          w.x - w.dir * 12,
          time,
          WEAPON.downMs
        );
        if (result.hit) {
          const combo = this.registerCombo(time);
          const bonus = this.comboBonus(combo);
          const mul = (hit.profile && hit.profile.scoreMul) || 1;
          const es = hit.depthScale || 1;
          if (!result.ko) playSfx('hit');
          this.spawnHit(hit.x, hit.y - 62 * es, true);
          haptic('impact');
          this.addScore(
            Math.round(WEAPON.score * mul + (result.ko ? SCORE_KO * mul : 0) + bonus),
            hit.x,
            hit.y - 112 * es,
            true
          );
          if (result.ko) this.onEnemyKO(hit);
        }
        this.shatterWeapon(w, i);
        continue;
      }
      if (
        w.travelled >= WEAPON.range ||
        w.x < 52 ||
        w.x > STAGE_WIDTH - 52
      ) {
        this.shatterWeapon(w, i);
      }
    }
  }

  /// A thrown weapon breaks apart in a burst of little pieces.
  shatterWeapon(weapon, index) {
    this.flyingWeapons.splice(index, 1);
    if (weapon.sprite && !weapon.sprite.isDestroyed) {
      this.tweens.killTweensOf(weapon.sprite);
      weapon.sprite.destroy();
    }
    const colors =
      weapon.kind === 'crate'
        ? [0xa16207, 0x713f12, 0xd97706]
        : [0x16a34a, 0x86efac, 0xd1fae5];
    for (let i = 0; i < 8; i++) {
      const bit = this.add
        .rectangle(
          weapon.x + Phaser.Math.Between(-8, 8),
          weapon.groundY - 56 + Phaser.Math.Between(-8, 8),
          Phaser.Math.Between(4, 7),
          Phaser.Math.Between(4, 7),
          colors[i % colors.length],
          1
        )
        .setDepth(44);
      this.tweens.add({
        targets: bit,
        x: bit.x + Phaser.Math.Between(-60, 60),
        y: bit.y + Phaser.Math.Between(30, 80),
        angle: Phaser.Math.Between(-240, 240),
        alpha: 0,
        duration: Phaser.Math.Between(300, 480),
        ease: 'Quad.easeOut',
        onComplete: () => bit.destroy()
      });
    }
    playSfx('hit');
  }

  /// What a smashed prop leaves behind: its chosen fixed pickup (medkit or
  /// star) drops once every time, Nothing drops nothing, and Random keeps the
  /// usual odds.
  dropFromProp(entry) {
    if (entry.dropGiven) return;
    const choice = normalizePropDrop(entry.item && entry.item.drop);
    if (choice === 'nothing') return;
    if (choice === 'random') {
      if (Math.random() >= BREAKABLE.dropChance) return;
      entry.dropGiven = true;
      this.dropPickup(entry);
      return;
    }
    if (!PROP_DROPS.includes(choice)) return;
    entry.dropGiven = true;
    this.dropPickup(entry, choice);
  }

  /// A burst of little pieces in the prop's own colours flying out and fading.
  spawnDebris(entry) {
    const palette = [];
    if (entry.prop && entry.prop.palette) {
      for (let i = 1; i < entry.prop.palette.length; i++) {
        const hex = entry.prop.palette[i];
        if (typeof hex === 'string' && /^#[0-9a-f]{6}$/i.test(hex)) {
          palette.push(parseInt(hex.slice(1), 16));
        }
      }
    }
    const baseX = entry.item.x;
    const baseY = entry.item.y - entry.box.h * 0.45;
    for (let i = 0; i < 10; i++) {
      const color =
        palette.length > 0
          ? palette[Math.floor(Math.random() * palette.length)]
          : 0x9ca3af;
      const size = Phaser.Math.Between(4, 9);
      const bit = this.add
        .rectangle(
          baseX + Phaser.Math.Between(-Math.round(entry.box.w * 0.3), Math.round(entry.box.w * 0.3)),
          baseY + Phaser.Math.Between(-Math.round(entry.box.h * 0.25), Math.round(entry.box.h * 0.25)),
          size,
          size,
          color,
          1
        )
        .setDepth(40);
      this.tweens.add({
        targets: bit,
        x: bit.x + Phaser.Math.Between(-70, 70),
        y: bit.y + Phaser.Math.Between(40, 110),
        angle: Phaser.Math.Between(-220, 220),
        alpha: 0,
        duration: Phaser.Math.Between(380, 620),
        ease: 'Quad.easeOut',
        onComplete: () => bit.destroy()
      });
    }
  }

  /// Leave a pickup where the prop stood: a medkit, a roast chicken or a star,
  /// bobbing on the walkable lane so walking over it collects it. A fixed kind
  /// names exactly what drops; without one the usual odds roll it.
  dropPickup(entry, fixedKind = null) {
    ensurePickupTextures(this);
    let kind = fixedKind;
    if (kind !== 'medkit' && kind !== 'star' && kind !== 'chicken') {
      const roll = Math.random();
      kind = roll < 0.4 ? 'medkit' : roll < 0.65 ? 'chicken' : 'star';
    }
    const x = Phaser.Math.Clamp(entry.item.x, 70, STAGE_WIDTH - 70);
    const y = Phaser.Math.Clamp(entry.item.y, LANE_MIN_Y + 8, LANE_MAX_Y - 8);
    const key = `pickup-${kind}`;
    const sprite = this.add.image(x, y - 18, key).setDepth(42);
    this.tweens.add({
      targets: sprite,
      y: y - 26,
      duration: 620,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut'
    });
    this.pickups.push({ kind, x, y, sprite });
  }

  /// Spawn the pickups the stage editor placed along the street: each one
  /// bobs on the lane and is collected by walking over it.
  spawnStagePickups() {
    const list = (this.stage && this.stage.pickups) || [];
    if (list.length === 0) return;
    ensurePickupTextures(this);
    for (const item of list) {
      if (!item) continue;
      const kind = normalizePickupKind(item.kind);
      const x = Phaser.Math.Clamp(item.x, 70, STAGE_WIDTH - 70);
      const y = Phaser.Math.Clamp(item.y, LANE_MIN_Y + 8, LANE_MAX_Y - 8);
      const sprite = this.add.image(x, y - 18, `pickup-${kind}`).setDepth(42);
      this.tweens.add({
        targets: sprite,
        y: y - 26,
        duration: 620,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut'
      });
      this.pickups.push({ kind, x, y, sprite });
    }
  }

  updatePickups() {
    if (!this.pickups || this.pickups.length === 0) return;
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const pickup = this.pickups[i];
      if (Math.abs(this.player.x - pickup.x) > 26) continue;
      if (Math.abs(this.player.groundY - pickup.y) > 30) continue;
      this.collectPickup(pickup, i);
    }
  }

  collectPickup(pickup, index) {
    this.pickups.splice(index, 1);
    if (pickup.sprite && !pickup.sprite.isDestroyed) {
      this.tweens.killTweensOf(pickup.sprite);
      pickup.sprite.destroy();
    }
    playSfx('click');
    haptic('tick');
    if (pickup.kind === 'medkit' || pickup.kind === 'chicken') {
      const heal = pickup.kind === 'chicken' ? BREAKABLE.chickenHeal : BREAKABLE.medkitHeal;
      this.player.health = Math.min(this.player.maxHealth, this.player.health + heal);
      this.popupText(pickup.x, pickup.y - 40, `+${heal} HEALTH`, '#86efac');
      this.emitHud();
    } else {
      this.addScore(BREAKABLE.starScore, pickup.x, pickup.y - 40, true);
    }
  }

  popupText(x, y, label, color) {
    const popup = this.add
      .text(x, y, label, {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontStyle: 'bold',
        fontSize: '18px',
        color,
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
  }

  /// The nearest enemy close enough to grab: adjacent along the street and on
  /// the same lane, preferring the side the player is facing.
  findGrabTarget(player) {
    if (this.phase !== 'playing' || this.paused) return null;
    let best = null;
    let bestScore = Infinity;
    for (const enemy of this.enemies) {
      if (!enemy || enemy.isDestroyed) continue;
      if (
        enemy.state === 'dead' ||
        enemy.state === 'grabbed' ||
        enemy.state === 'thrown' ||
        enemy.state === 'down'
      ) {
        continue;
      }
      if (Math.abs(enemy.groundY - player.groundY) > DEPTH_TOLERANCE) continue;
      const dx = enemy.x - player.x;
      const dist = Math.abs(dx);
      if (dist > THROW.grabRangeX) continue;
      const inFront = (dx >= 0 ? 1 : -1) === player.facing;
      const score = dist - (inFront ? 10 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = enemy;
      }
    }
    return best;
  }

  registerCombo(time) {
    this.combo += 1;
    this.comboExpireAt = time + COMBO.windowMs;
    // The longest chain of the run is kept even after the live counter fades.
    if (this.combo > this.bestCombo) this.bestCombo = this.combo;
    return this.combo;
  }

  comboBonus(combo) {
    if (combo < COMBO.minBonusCombo) return 0;
    return Math.min(COMBO.bonusMax, (combo - COMBO.minBonusCombo + 1) * COMBO.bonusStep);
  }

  /// A long hit chain strengthens each blow, but only up to twice the
  /// strength of a single hit.
  comboPower(combo) {
    if (combo < 2) return 1;
    return Math.min(COMBO.maxPowerMul, 1 + (combo - 1) * COMBO.powerStep);
  }

  /// Flying thrown enemies: they sail a short way and then land, going down
  /// themselves. They pass straight past other enemies without knocking them
  /// over.
  updateThrows(time) {
    for (const enemy of this.enemies) {
      if (!enemy || enemy.isDestroyed || enemy.state !== 'thrown') continue;
      if (enemy.stateTime >= THROW.flightMs) {
        this.finishThrow(enemy, time);
      }
    }
  }

  finishThrow(enemy, time) {
    enemy.setAngle(0);
    enemy.y = enemy.groundY;
    if (enemy.body) {
      enemy.body.enable = true;
      enemy.body.allowGravity = false;
      enemy.body.reset(enemy.x, enemy.groundY);
    }
    const result = enemy.knockDown(
      { damage: THROW.selfDamage, knockback: THROW.knockback * 0.45 },
      enemy.x - enemy.throwDir * 12,
      time,
      THROW.downMs
    );
    if (!result.hit) return;
    const combo = this.registerCombo(time);
    const bonus = this.comboBonus(combo);
    const mul = (enemy.profile && enemy.profile.scoreMul) || 1;
    const es = enemy.depthScale || 1;
    if (!result.ko) playSfx('hit');
    this.spawnHit(enemy.x, enemy.y - 56 * es, true);
    haptic('impact');
    this.addScore(
      Math.round(THROW.score * mul + (result.ko ? SCORE_KO * mul : 0) + bonus),
      enemy.x,
      enemy.y - 112 * es,
      true
    );
    if (result.ko) this.onEnemyKO(enemy);
  }

  resolveAttacks(time) {
    const playerAttack = this.player.currentAttackBox();

    if (playerAttack) {
      for (const enemy of this.enemies) {
        if (
          enemy.state === 'dead' ||
          enemy.state === 'thrown' ||
          enemy.state === 'grabbed' ||
          playerAttack.hitSet.has(enemy)
        ) {
          continue;
        }
        if (Math.abs(this.player.groundY - enemy.groundY) > DEPTH_TOLERANCE) continue;
        if (!boxesOverlap(playerAttack.box, hurtBox(enemy))) continue;

        playerAttack.hitSet.add(enemy);
        const combo = this.registerCombo(time);
        const comboBonus = this.comboBonus(combo);
        const power = this.comboPower(combo);
        const hitDef =
          power > 1
            ? { ...playerAttack.def, damage: playerAttack.def.damage * power }
            : playerAttack.def;
        const result = enemy.takeHit(hitDef, this.player);
        if (!result.hit) continue;

        // Landed blows fill the special meter; a full meter wins a stock back.
        if (this.player.addSpecialCharge()) {
          playSfx('specialReady');
          haptic('tick');
          this.popupText(this.player.x, this.player.y - 104, 'SPECIAL +1', '#fde047');
        }
        this.emitHud();

        const heavy =
          this.player.state === 'special' ||
          playerAttack.def === ATTACKS.flyingKick;
        const es = enemy.depthScale || 1;

        if (!result.ko) playSfx('hit');
        this.spawnHit(
          enemy.x - this.player.facing * 8 * es,
          enemy.y - 62 * es,
          heavy || result.ko
        );
        haptic(result.ko || heavy ? 'impact' : 'tick');
        const mul = (enemy.profile && enemy.profile.scoreMul) || 1;
        this.addScore(
          Math.round(
            playerAttack.def.score * mul +
              (result.ko ? SCORE_KO * mul : 0) +
              comboBonus
          ),
          enemy.x,
          enemy.y - 112 * es,
          result.ko || enemy.isBoss
        );
        if (result.ko) this.onEnemyKO(enemy);
        if (this.player.state === 'dead') break;
      }

      // Player attacks also smash the breakable props they connect with.
      if (this.player.state !== 'dead') {
        for (const entry of this.breakables || []) {
          if (entry.broken || playerAttack.hitSet.has(entry)) continue;
          if (!boxesOverlap(playerAttack.box, entry.box)) continue;
          playerAttack.hitSet.add(entry);
          this.hitBreakable(entry, playerAttack.def);
        }
      }
    }

    if (this.player.state === 'dead') return;

    for (const enemy of this.enemies) {
      if (enemy.state === 'dead') continue;
      const enemyAttack = enemy.currentAttackBox();
      if (!enemyAttack || enemyAttack.hitSet.has(this.player)) continue;
      if (Math.abs(enemy.groundY - this.player.groundY) > DEPTH_TOLERANCE) continue;
      if (!boxesOverlap(enemyAttack.box, hurtBox(this.player))) continue;

      enemyAttack.hitSet.add(this.player);
      const hit = this.applyEnemyHit(
        enemy.x,
        enemy.facing,
        enemyAttack.def.damage,
        enemyAttack.def.knockback,
        enemyAttack.def.stun,
        time
      );
      if (hit && this.player.state === 'dead') break;
    }

    // A dashing enemy (boss or desperate street enemy) hurts the player if
    // they are in its path.
    if (this.player.state !== 'dead') {
      for (const enemy of this.enemies) {
        if (enemy.state !== 'specialDash' || enemy.dashHit) continue;
        if (!this.player.grounded) continue;
        const cfg = enemy.specialTuning ? enemy.specialTuning() : BOSS_SPECIAL;
        if (Math.abs(enemy.groundY - this.player.groundY) > cfg.laneTolerance) {
          continue;
        }
        const reach = cfg.dashHitRangeX * (enemy.depthScale || 1);
        if (Math.abs(enemy.x - this.player.x) > reach) continue;
        enemy.dashHit = true;
        const damage = Math.max(
          1,
          Math.round(
            ATTACKS.enemyPunch.damage *
              ((enemy.profile && enemy.profile.damageMul) || 1) *
              cfg.dashDamageMul
          )
        );
        this.applyEnemyHit(enemy.x, enemy.facing, damage, 320, 380, time);
        if (this.player.state === 'dead') break;
      }
    }
  }

  /// Land an enemy or boss hit on the player: damage, sound, spark, haptic
  /// and the knockout flow when the player's health runs out.
  applyEnemyHit(sourceX, facing, damage, knockback, stun, time) {
    if (!this.player || this.player.state === 'dead') return false;
    const hit = this.player.takeHit(damage, sourceX, knockback, stun, time);
    if (!hit) return false;
    playSfx(this.player.state === 'dead' ? 'ko' : 'hit');
    this.spawnHit(this.player.x - (facing || 1) * 6, this.player.y - 64, true);
    haptic('impact');
    this.emitHud();
    if (this.player.state === 'dead') this.handlePlayerKO(time);
    return true;
  }

  /// An enemy has slammed the ground: send a shockwave out along the street in
  /// both directions on its lane. It has to be jumped over.
  spawnBossShockwave(boss) {
    if (!boss || !this.player) return;
    ensureBossTextures(this);
    const cfg = boss.specialTuning ? boss.specialTuning() : BOSS_SPECIAL;
    const y = boss.groundY;
    const damage = Math.max(
      1,
      Math.round(
        ATTACKS.enemyPunch.damage *
          ((boss.profile && boss.profile.damageMul) || 1) *
          cfg.slamDamageMul
      )
    );
    const knockback = 280 * ((boss.profile && boss.profile.knockbackMul) || 1);
    for (const dir of [-1, 1]) {
      const x = Phaser.Math.Clamp(boss.x + dir * 30, 26, STAGE_WIDTH - 26);
      const sprite = this.add
        .image(x, y + 2, 'boss-shockwave')
        .setOrigin(0.5, 0.85)
        .setFlipX(dir < 0)
        .setDepth(44)
        .setBlendMode(Phaser.BlendModes.ADD);
      this.tweens.add({
        targets: sprite,
        scaleY: { from: 0.75, to: 1.2 },
        duration: 130,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut'
      });
      this.shockwaves.push({
        x,
        y,
        dir,
        startX: x,
        range: cfg.shockwaveRange,
        speed: cfg.shockwaveSpeed,
        halfW: cfg.shockwaveHalfW,
        laneTolerance: cfg.laneTolerance,
        damage,
        knockback,
        stun: 360,
        sourceX: boss.x,
        sourceFacing: boss.facing,
        hit: false,
        sprite
      });
    }
    haptic('impact');
  }

  updateShockwaves(time, delta) {
    if (!this.shockwaves || this.shockwaves.length === 0) return;
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const wave = this.shockwaves[i];
      wave.x += wave.dir * wave.speed * (delta / 1000);
      if (wave.sprite && !wave.sprite.isDestroyed) wave.sprite.setX(wave.x);
      if (this.player && this.player.state !== 'dead' && !wave.hit) {
        const halfW = wave.halfW ?? BOSS_SPECIAL.shockwaveHalfW;
        const laneTolerance = wave.laneTolerance ?? BOSS_SPECIAL.laneTolerance;
        if (
          this.player.grounded &&
          Math.abs(this.player.groundY - wave.y) <= laneTolerance &&
          Math.abs(this.player.x - wave.x) <= halfW + 12
        ) {
          wave.hit = true;
          this.applyEnemyHit(
            wave.sourceX,
            wave.sourceFacing,
            wave.damage,
            wave.knockback,
            wave.stun,
            time
          );
        }
      }
      const travelled = Math.abs(wave.x - wave.startX);
      if (travelled >= wave.range || wave.x <= 18 || wave.x >= STAGE_WIDTH - 18) {
        if (wave.sprite && !wave.sprite.isDestroyed) {
          this.tweens.killTweensOf(wave.sprite);
          wave.sprite.destroy();
        }
        this.shockwaves.splice(i, 1);
      }
    }
  }

  clearShockwaves() {
    for (const wave of this.shockwaves || []) {
      if (wave.sprite && !wave.sprite.isDestroyed) {
        this.tweens.killTweensOf(wave.sprite);
        wave.sprite.destroy();
      }
    }
    this.shockwaves = [];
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
    const s = enemy.depthScale || 1;
    const warn = this.add
      .text(enemy.x, enemy.y - 108 * s, '!', {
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

  onEnemyKO(enemy) {
    this.killed += 1;
    playKoCry((enemy && enemy.koCry) || 'default');
    haptic('impact');
    if (enemy.shadow) enemy.shadow.setVisible(false);

    // KOs stay at the exact impact position: freeze the body and only fade it.
    if (enemy.body) {
      enemy.setVelocityX(0);
      enemy.body.enable = false;
    }
    this.tweens.add({
      targets: enemy,
      alpha: 0,
      duration: 420,
      ease: 'Quad.easeOut',
      onComplete: () => this.removeEnemy(enemy)
    });

    if (enemy.waveBoss) this.onBossDefeated(enemy);

    if (this.allWavesCleared()) {
      const token = this.runToken;
      this.time.delayedCall(1050, () => {
        if (token === this.runToken && this.phase === 'playing') {
          this.endRun('won');
        }
      });
    } else if (this.spawnQueue.length > 0) {
      this.scheduleSpawns(680);
    }
  }

  /// A boss wave's boss has been knocked out: the rest of its wave is cleared
  /// off the street (any enemies still up and any spawns still queued) and a
  /// large score bonus is paid.
  onBossDefeated(boss) {
    const waveId = boss.waveId;
    this.spawnQueue = this.spawnQueue.filter((spot) => spot.waveId !== waveId);
    for (const other of [...this.enemies]) {
      if (other === boss || other.isDestroyed || other.waveId !== waveId) continue;
      if (other.state === 'dead') continue;
      other.state = 'dead';
      other.stateTime = 0;
      if (other.body) other.body.enable = false;
      if (other.shadow) other.shadow.setVisible(false);
      this.tweens.add({
        targets: other,
        alpha: 0.12,
        angle: (other.facing >= 0 ? 1 : -1) * 80,
        duration: 320,
        ease: 'Cubic.easeOut',
        onComplete: () => this.removeEnemy(other)
      });
    }
    this.addScore(SCORE_BOSS, boss.x, boss.y - 122 * (boss.depthScale || 1), true);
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
