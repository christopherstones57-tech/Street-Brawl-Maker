// The built-in street punk. Chases the player, telegraphs with a wind-up,
// throws a punch, then backs off for a random cooldown. All enemies share this
// one type and differ only in spawn side and cooldown rolls.

import { ATTACKS, ENEMY, attackBox } from '../combat.js';
import { ENEMY_FRAMES } from '../art/characterArt.js';
import { Fighter } from './Fighter.js';

export class Enemy extends Fighter {
  constructor(scene, x, y) {
    super(
      scene,
      x,
      y,
      'enemy',
      ENEMY_FRAMES,
      ENEMY.bodyWidth,
      ENEMY.bodyHeight
    );

    this.maxHealth = ENEMY.maxHealth;
    this.health = this.maxHealth;
    this.hurtTime = 260;
    this.attackCooldownUntil = 0;
  }

  update(time, delta, player) {
    this.stateTime += delta;

    if (this.state === 'dead') {
      this.updateShadow();
      return;
    }

    if (this.state === 'hurt') {
      const damp = Math.max(0, 1 - delta * 0.007);
      this.setVelocityX(this.body.velocity.x * damp);
      this.playFrame(ENEMY_FRAMES.hurt[0]);
      if (this.stateTime >= this.hurtTime) {
        this.state = 'chase';
        this.stateTime = 0;
        this.setVelocityX(0);
        this.attackCooldownUntil = time + 320;
      }
      this.updateShadow();
      return;
    }

    if (this.state === 'attack') {
      const def = ATTACKS.enemyPunch;
      this.setVelocityX(0);
      this.playFrame(
        this.stateTime < def.activeStart ? ENEMY_FRAMES.windup[0] : ENEMY_FRAMES.strike[0]
      );
      if (this.stateTime >= def.duration) {
        this.state = 'chase';
        this.stateTime = 0;
        this.attackCooldownUntil =
          time + Phaser.Math.Between(ENEMY.attackCooldownMin, ENEMY.attackCooldownMax);
      }
      this.updateShadow();
      return;
    }

    if (!player || player.state === 'dead' || this.scene.phase !== 'playing') {
      this.setVelocityX(0);
      this.playLoop('idle', this.stateTime, 2.2);
      this.updateShadow();
      return;
    }

    const dx = player.x - this.x;
    const dist = Math.abs(dx);
    this.setFacing(dx >= 0 ? 1 : -1);

    if (dist > 54) {
      this.setVelocityX(Math.sign(dx) * ENEMY.speed);
      if (this.state !== 'chase') {
        this.state = 'chase';
        this.stateTime = 0;
      }
      this.playLoop('run', this.stateTime, 6.5);
    } else {
      this.setVelocityX(0);
      if (this.state !== 'chase') {
        this.state = 'chase';
        this.stateTime = 0;
      }
      if (time >= this.attackCooldownUntil) {
        this.state = 'attack';
        this.stateTime = 0;
        this.hitSet.clear();
        this.playFrame(ENEMY_FRAMES.windup[0]);
        if (this.scene.onEnemyWindup) this.scene.onEnemyWindup(this);
      } else {
        this.playLoop('idle', this.stateTime, 2.2);
      }
    }
    this.updateShadow();
  }

  currentAttackBox() {
    if (this.state !== 'attack') return null;
    const def = ATTACKS.enemyPunch;
    if (this.stateTime < def.activeStart || this.stateTime > def.activeEnd) return null;
    return { def, box: attackBox(this, 'punch'), hitSet: this.hitSet };
  }

  takeHit(def, attacker) {
    if (this.state === 'dead') return { hit: false, ko: false };

    this.health -= def.damage;
    this.flash(0xffffff, 70);

    const dir = attacker.x <= this.x ? 1 : -1;
    if (this.body && this.body.enable) {
      this.body.allowGravity = false;
      this.setVelocityX(dir * def.knockback);
    }

    if (this.health <= 0) {
      this.health = 0;
      this.state = 'dead';
      this.stateTime = 0;
      this.setVelocityX(0);
      if (this.body) this.body.enable = false;
      return { hit: true, ko: true };
    }

    this.state = 'hurt';
    this.stateTime = 0;
    this.hurtTime = def.stun || 260;
    this.playFrame(ENEMY_FRAMES.hurt[0]);
    return { hit: true, ko: false };
  }
}
