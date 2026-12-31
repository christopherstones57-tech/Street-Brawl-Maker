// Shared pixel character body: Arcade collision shape, shadow, facing,
// depth scaling and frame-swapping helpers. Every character uses the same
// 64x128 frame layout so their bodies and hurtboxes line up with the art.

import {
  PHYSICS,
  LANE_MIN_Y,
  LANE_MAX_Y,
  DEPTH_SCALE_MIN,
  DEPTH_SCALE_MAX
} from '../combat.js';

export class Fighter extends Phaser.Physics.Arcade.Sprite {
  constructor(scene, x, y, kind, animSet, bodyWidth, bodyHeight, options = {}) {
    super(scene, x, y, animSet.idle[0]);

    this.kind = kind;
    this.animSet = animSet;
    this.team = options.team || 'player';
    this.scaleMul = options.scaleMul || 1;

    scene.add.existing(this);
    scene.physics.add.existing(this);

    this.setOrigin(0.5, 1);
    // The collision shape sits at the feet so fighters on different depths can
    // pass each other; the lane plane itself is kept inside the bounds below.
    this.body.setSize(bodyWidth, bodyHeight);
    this.body.setOffset(Math.round((64 - bodyWidth) / 2), 128 - bodyHeight);
    this.body.collideWorldBounds = true;
    this.body.allowGravity = false;
    this.body.maxVelocity.set(620, 920);

    this.grounded = true;
    this.groundY = Phaser.Math.Clamp(y, LANE_MIN_Y, LANE_MAX_Y);
    this.depthScale = 1;
    this.facing = 1;
    this.state = 'idle';
    this.stateTime = 0;
    this.hitSet = new Set();

    this.shadow = scene.add
      .ellipse(x, this.groundY + 4, 48, 13, 0x000000, 0.34)
      .setDepth(8);

    this.syncDepth();
    this.setFacing(1);
    this.updateShadow();
  }

  /// How far toward the viewer (0 = by the houses, 1 = closest lane) this
  /// fighter is standing.
  depthNorm() {
    const span = LANE_MAX_Y - LANE_MIN_Y;
    const t = (this.groundY - LANE_MIN_Y) / span;
    if (!Number.isFinite(t)) return 0.5;
    return Phaser.Math.Clamp(t, 0, 1);
  }

  /// Apply the depth-based scale (times the character's own size, so bosses
  /// stand taller than street punks) and draw order to the sprite.
  syncDepth() {
    const norm = this.depthNorm();
    this.depthScale =
      (DEPTH_SCALE_MIN + norm * (DEPTH_SCALE_MAX - DEPTH_SCALE_MIN)) * this.scaleMul;
    this.setScale(this.depthScale);
    this.setDepth(20 + norm * 0.9);
  }

  /// Move across the walkable lane, keeping within the street bounds. Returns
  /// true when the fighter actually moved. A grounded fighter's sprite is moved
  /// directly: resetting the physics body here would wipe the pending sideways
  /// step and velocity, freezing diagonal movement.
  moveLane(dy) {
    if (!Number.isFinite(dy) || dy === 0) return false;
    const base = Number.isFinite(this.groundY) ? this.groundY : LANE_MIN_Y;
    const next = Phaser.Math.Clamp(base + dy, LANE_MIN_Y, LANE_MAX_Y);
    if (Math.abs(next - this.groundY) < 0.001) return false;
    this.groundY = next;
    if (this.grounded) {
      this.y = next;
    }
    this.syncDepth();
    return true;
  }

  setFacing(dir) {
    this.facing = dir >= 0 ? 1 : -1;
    this.setFlipX(this.facing < 0);
  }

  playFrame(key) {
    if (this.texture.key === key) return;
    let next = key;
    const textures = this.scene && this.scene.textures;
    if (textures && !textures.exists(next)) {
      // Never swap to a texture that is not there: a missing frame leaves the
      // fighter invisible with only its shadow showing.
      const fallback = this.animSet && this.animSet.idle ? this.animSet.idle[0] : null;
      if (!fallback || !textures.exists(fallback)) return;
      next = fallback;
    }
    this.setTexture(next);
  }

  playLoop(name, timeMs, framesPerSecond) {
    const frames = this.animSet[name];
    if (!frames) return;
    const idx = Math.floor((timeMs / 1000) * framesPerSecond) % frames.length;
    this.playFrame(frames[idx]);
  }

  flash(color = 0xffffff, ms = 70) {
    this.setTint(color);
    this.setTintMode(Phaser.TintModes.FILL);
    this.scene.time.delayedCall(ms, () => {
      if (this.scene && !this.isDestroyed) this.clearTint();
    });
  }

  updateShadow() {
    if (!this.shadow || this.isDestroyed) return;
    const height = Math.max(0, this.groundY - this.y);
    const k = Phaser.Math.Clamp(1 - height / 150, 0.45, 1);
    const depth = this.depthScale || 1;
    this.shadow.setPosition(this.x, this.groundY + 4);
    this.shadow.setScale(depth * k);
    this.shadow.setAlpha(0.34 * k);
  }

  setAirborne() {
    this.grounded = false;
    this.body.allowGravity = true;
    this.body.gravity.y = PHYSICS.gravity;
  }

  destroy(fromScene) {
    if (this.shadow) {
      this.shadow.destroy();
      this.shadow = null;
    }
    super.destroy(fromScene);
  }
}
