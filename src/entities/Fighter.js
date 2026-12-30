// Shared pixel character body: Arcade collision shape, shadow, facing and
// frame-swapping helpers. Both the player and the enemy use the same 64x128
// frame layout so their bodies and hurtboxes line up with the art.

import { PHYSICS } from '../combat.js';

export class Fighter extends Phaser.Physics.Arcade.Sprite {
  constructor(scene, x, y, kind, animSet, bodyWidth, bodyHeight) {
    super(scene, x, y, animSet.idle[0]);

    this.kind = kind;
    this.animSet = animSet;

    scene.add.existing(this);
    scene.physics.add.existing(this);

    this.setOrigin(0.5, 1);
    // The collision shape sits at the feet: 26x84 px inside the 64x128 cell.
    this.body.setSize(bodyWidth, bodyHeight);
    this.body.setOffset(Math.round((64 - bodyWidth) / 2), 128 - bodyHeight);
    this.body.collideWorldBounds = true;
    this.body.allowGravity = false;
    this.body.maxVelocity.set(620, 920);

    this.setDepth(20);
    this.facing = 1;
    this.state = 'idle';
    this.stateTime = 0;
    this.grounded = true;
    this.groundY = y;
    this.hitSet = new Set();

    this.shadow = scene.add
      .ellipse(x, y + 4, 48, 13, 0x000000, 0.34)
      .setDepth(8);

    this.setFacing(1);
  }

  setFacing(dir) {
    this.facing = dir >= 0 ? 1 : -1;
    this.setFlipX(this.facing < 0);
  }

  playFrame(key) {
    if (this.texture.key !== key) this.setTexture(key);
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
    this.shadow.setPosition(this.x, this.groundY + 4);
    this.shadow.setScale(k, k);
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
