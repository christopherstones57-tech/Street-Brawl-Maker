// The built-in playable fighter. States: idle, run, jump, punch, kick,
// flyingKick, special, hurt and dead. All input arrives as one shared intent
// object, whether it came from the keyboard or the on-screen controls.

import {
  ATTACKS,
  PHYSICS,
  PLAYER,
  SPECIAL_METER,
  THROW,
  STAGE_WIDTH,
  LANE_MIN_Y,
  LANE_MAX_Y,
  attackBox
} from '../combat.js';
import { framesForCharacter, characterStore } from '../characters/characterStore.js';
import { playSfx } from '../audio/sfx.js';
import { haptic } from '../haptics.js';
import { Fighter } from './Fighter.js';

export class Player extends Fighter {
  constructor(scene, x, y, fighterId = 'player') {
    // Play as whichever character was picked in the Save / Share screen, using
    // its own sheet, boxes and frame count; Rex when it is missing.
    const kind = characterStore.get(fighterId) ? fighterId : 'player';
    super(
      scene,
      x,
      y,
      kind,
      framesForCharacter(kind),
      PLAYER.bodyWidth,
      PLAYER.bodyHeight,
      { team: 'player' }
    );

    this.maxHealth = PLAYER.maxHealth;
    this.maxSpecials = PLAYER.maxSpecials;
    this.health = this.maxHealth;
    this.specials = this.maxSpecials;
    this.specialCharge = 0;
    this.hurtTime = 0;
    this.invulnUntil = 0;
    this.animTime = 0;
    this.grabTarget = null;
    this.heldWeapon = null;
    this.reset(x, y);
  }

  reset(x, y) {
    this.scene.tweens.killTweensOf(this);
    this.setActive(true).setVisible(true);
    this.setAngle(0).setAlpha(1);
    this.clearTint();

    this.body.enable = true;
    this.body.allowGravity = false;
    this.grounded = true;
    this.groundY = Phaser.Math.Clamp(y, LANE_MIN_Y, LANE_MAX_Y);
    this.body.reset(x, this.groundY);
    this.body.setVelocity(0, 0);

    this.health = this.maxHealth;
    this.specials = this.maxSpecials;
    this.specialCharge = 0;
    this.hurtTime = 0;
    this.invulnUntil = 0;
    this.state = 'idle';
    this.stateTime = 0;
    this.animTime = 0;
    this.grabTarget = null;
    this.heldWeapon = null;
    this.hitSet.clear();
    this.setFacing(1);
    this.playFrame(this.animSet.idle[0]);
    this.syncDepth();
    this.shadow.setVisible(true).setAlpha(0.34);
    this.updateShadow();
  }

  /// Used by the title and end screens, when the world is frozen but the
  /// fighter still breathes on the street.
  idleAnimate(delta) {
    this.animTime += delta;
    this.stateTime += delta;
    this.playLoop('idle', this.animTime, 2.2);
    this.updateShadow();
  }

  invulnBlink(time) {
    if (this.state === 'dead') return;
    if (this.state === 'special') {
      this.setAlpha(Math.floor(this.stateTime / 55) % 2 ? 0.78 : 1);
      return;
    }
    if (time < this.invulnUntil) {
      this.setAlpha(Math.floor(time / 70) % 2 ? 0.45 : 1);
    } else {
      this.setAlpha(1);
    }
  }

  update(time, delta, intent) {
    this.stateTime += delta;
    this.invulnBlink(time);

    // Landing check: the feet plane is groundY, so both jumps and flying
    // kicks end the moment the Arcade body comes back down to it.
    if (!this.grounded && this.body.velocity.y >= 0 && this.y >= this.groundY - 1) {
      const wasFlying = this.state === 'flyingKick';
      this.grounded = true;
      this.body.allowGravity = false;
      this.body.reset(this.x, this.groundY);
      if (wasFlying || this.state === 'jump') {
        this.state = 'idle';
        this.stateTime = 0;
      }
      haptic('tick');
    }

    if (this.state === 'dead') {
      this.setVelocityX(this.body.velocity.x * Math.max(0, 1 - delta * 0.004));
      this.playFrame(this.animSet.ko[0]);
      this.updateShadow();
      return;
    }

    if (this.state === 'hurt') {
      const damp = Math.max(0, 1 - delta * 0.007);
      this.setVelocityX(this.body.velocity.x * damp);
      this.playFrame(this.animSet.hurt[0]);
      if (this.stateTime >= this.hurtTime) {
        this.state = 'idle';
        this.stateTime = 0;
        this.setVelocityX(0);
      }
      this.updateShadow();
      return;
    }

    if (this.state === 'grab') {
      this.updateGrab(time, intent);
      this.updateShadow();
      return;
    }

    if (this.state === 'throw') {
      this.setVelocityX(this.stateTime < 80 ? this.facing * 26 : 0);
      this.playFrame(this.animSet.punch[Math.min(1, this.animSet.punch.length - 1)]);
      if (this.stateTime >= 240) {
        this.state = 'idle';
        this.stateTime = 0;
        this.setVelocityX(0);
      }
      this.updateShadow();
      return;
    }

    if (
      this.state === 'punch' ||
      this.state === 'kick' ||
      this.state === 'special'
    ) {
      this.updateGroundAttack();
      this.updateShadow();
      return;
    }

    if (this.state === 'flyingKick') {
      this.playLoop('flyingKick', this.stateTime, 10);
      this.setVelocityX(this.facing * PHYSICS.flySpeed);
      this.updateShadow();
      return;
    }

    // Free on the ground or in a normal jump.
    const axis = Phaser.Math.Clamp(intent.axis || 0, -1, 1);
    const axisY = Phaser.Math.Clamp(intent.axisY || 0, -1, 1);
    if (Math.abs(axis) > 0.15) this.setFacing(axis > 0 ? 1 : -1);

    if (intent.special && this.grounded && this.specials > 0) {
      this.startSpecial();
      this.updateShadow();
      return;
    }
    if (intent.flying) {
      this.startFlyingKick();
      this.updateShadow();
      return;
    }
    if (intent.kick) {
      this.startGroundAttack('kick');
      this.updateShadow();
      return;
    }
    if (intent.punch) {
      if (this.heldWeapon) {
        this.throwHeldWeapon();
        this.updateShadow();
        return;
      }
      const target =
        this.scene && this.scene.findGrabTarget ? this.scene.findGrabTarget(this) : null;
      if (!target || !this.startGrab(target)) this.startGroundAttack('punch');
      this.updateShadow();
      return;
    }
    if (intent.jump && this.grounded) {
      this.startJump(axis);
      this.updateShadow();
      return;
    }

    if (!this.grounded) {
      const targetVx = axis * PHYSICS.playerSpeed * 0.85;
      this.setVelocityX(Phaser.Math.Linear(this.body.velocity.x, targetVx, 0.08));
      this.playFrame(this.animSet.jump[0]);
      this.updateShadow();
      return;
    }

    const movingX = Math.abs(axis) > 0.15;
    const movingY = Math.abs(axisY) > 0.15;

    // Horizontal and depth movement apply together, so holding a sideways
    // direction and an up/down direction walks diagonally across the street.
    if (movingY) {
      this.moveLane(axisY * PHYSICS.depthSpeed * (delta / 1000));
    }

    if (movingX) {
      this.setVelocityX(axis * PHYSICS.playerSpeed);
    } else {
      this.setVelocityX(0);
    }

    if (movingX || movingY) {
      if (this.state !== 'run') {
        this.state = 'run';
        this.stateTime = 0;
      }
      this.playLoop('run', this.stateTime, 9);
    } else {
      if (this.state !== 'idle') {
        this.state = 'idle';
        this.stateTime = 0;
      }
      this.playLoop('idle', this.stateTime, 2.2);
    }
    this.updateShadow();
  }

  /// Grab an adjacent enemy: punch while next to one holds them in front. The
  /// enemy cannot act while held and the grab breaks on its own after a short
  /// time unless punched again to throw.
  startGrab(enemy) {
    if (!enemy || enemy.state === 'dead') return false;
    if (!enemy.beginGrab(this)) return false;
    this.state = 'grab';
    this.stateTime = 0;
    this.grabTarget = enemy;
    this.hitSet.clear();
    this.setVelocityX(0);
    this.setFacing(enemy.x >= this.x ? 1 : -1);
    playSfx('punch');
    haptic('tick');
    if (this.scene.onPlayerGrab) this.scene.onPlayerGrab(this, enemy);
    return true;
  }

  updateGrab(time, intent) {
    this.setVelocityX(0);
    const target = this.grabTarget;
    if (!target || target.isDestroyed || target.state !== 'grabbed') {
      this.grabTarget = null;
      this.state = 'idle';
      this.stateTime = 0;
      return;
    }
    // Hold the enemy right in front on the same lane.
    target.groundY = this.groundY;
    target.x = Phaser.Math.Clamp(
      this.x + this.facing * 25 * (this.depthScale || 1),
      56,
      STAGE_WIDTH - 56
    );
    target.y = target.groundY;
    target.syncDepth();
    target.updateShadow();
    this.playFrame(this.animSet.punch[0]);

    if (this.stateTime >= THROW.grabMs) {
      this.endGrab(time);
      this.state = 'idle';
      this.stateTime = 0;
      return;
    }
    if (intent.punch) this.startThrow(time);
  }

  endGrab(time) {
    const target = this.grabTarget;
    this.grabTarget = null;
    if (target && !target.isDestroyed && target.state === 'grabbed') {
      target.endGrab(time);
    }
  }

  startThrow(time) {
    const target = this.grabTarget;
    this.grabTarget = null;
    if (target && !target.isDestroyed && target.state === 'grabbed') {
      target.startThrow(this.facing);
    }
    this.state = 'throw';
    this.stateTime = 0;
    this.setVelocityX(0);
    playSfx('kick');
    haptic('impact');
    if (this.scene.onPlayerThrow) this.scene.onPlayerThrow(this, target, time);
  }

  startJump(axis) {
    this.state = 'jump';
    this.stateTime = 0;
    this.setAirborne();
    this.setVelocityX(axis * PHYSICS.playerSpeed * 0.85);
    this.setVelocityY(PHYSICS.jumpVelocity);
    this.playFrame(this.animSet.jump[0]);
    playSfx('jump');
    haptic('tick');
  }

  startGroundAttack(kind) {
    const def = ATTACKS[kind];
    this.state = kind;
    this.stateTime = 0;
    this.hitSet.clear();
    this.setVelocityX(this.facing * def.lunge * 3);
    this.playFrame(this.animSet[def.anim][0]);
    playSfx(kind);
  }

  /// Punch while holding a street weapon throws it forward instead.
  throwHeldWeapon() {
    const kind = this.heldWeapon;
    this.heldWeapon = null;
    this.startGroundAttack('punch');
    if (this.scene && this.scene.throwWeapon) this.scene.throwWeapon(this, kind);
  }

  updateGroundAttack() {
    const def = this.state === 'special' ? ATTACKS.special : ATTACKS[this.state];
    if (this.stateTime < 85) {
      this.setVelocityX(this.facing * (def.lunge || 0) * 3);
    } else {
      this.setVelocityX(0);
    }

    const frames = this.animSet[def.anim];
    if (frames && frames.length > 0) {
      // Wind-up frame, then the strike frame once the attack window opens.
      const idx = this.stateTime < def.activeStart ? 0 : Math.min(frames.length - 1, 1);
      this.playFrame(frames[idx]);
    }

    if (this.stateTime >= def.duration) {
      this.state = 'idle';
      this.stateTime = 0;
      this.setVelocityX(0);
      this.setAlpha(1);
    }
  }

  startFlyingKick() {
    this.state = 'flyingKick';
    this.stateTime = 0;
    this.hitSet.clear();
    // Only a kick from the ground jumps: in mid-air it adds forward speed
    // without launching the jump any higher.
    if (this.grounded) {
      this.setAirborne();
      this.setVelocityY(PHYSICS.flyJump);
    }
    this.setVelocityX(this.facing * PHYSICS.flySpeed);
    this.playFrame(this.animSet.flyingKick[0]);
    playSfx('flyingKick');
    haptic('tick');
  }

  startSpecial() {
    const def = ATTACKS.special;
    this.specials -= 1;
    this.state = 'special';
    this.stateTime = 0;
    this.hitSet.clear();
    this.setVelocityX(0);
    this.invulnUntil = this.scene.time.now + def.duration + 250;
    this.playFrame(this.animSet.special[0]);
    playSfx('special');
    haptic('charge');
    if (this.scene.onPlayerSpecial) this.scene.onPlayerSpecial(this);
  }

  /// A landed hit fills the special meter; a full meter grants one special
  /// stock back (up to the maximum) and clears the meter. Returns true when a
  /// stock came back.
  addSpecialCharge(amount = SPECIAL_METER.chargePerHit) {
    if (this.specials >= this.maxSpecials) {
      this.specialCharge = 0;
      return false;
    }
    this.specialCharge = Math.min(
      SPECIAL_METER.maxCharge,
      (this.specialCharge || 0) + amount
    );
    if (this.specialCharge >= SPECIAL_METER.maxCharge) {
      this.specialCharge = 0;
      this.specials = Math.min(this.maxSpecials, this.specials + 1);
      return true;
    }
    return false;
  }

  /// True while the player is swinging, kicking, diving, throwing or firing
  /// the special, so the body collider lets enemies be instead of shoving them.
  attacking() {
    return (
      this.state === 'punch' ||
      this.state === 'kick' ||
      this.state === 'special' ||
      this.state === 'flyingKick' ||
      this.state === 'throw'
    );
  }

  /// The live hitbox while an attack is in its active window, or null.
  currentAttackBox() {
    let def = null;
    let key = null;
    if (this.state === 'special') {
      def = ATTACKS.special;
      key = 'special';
      if (this.stateTime < def.activeStart || this.stateTime > def.activeEnd) return null;
    } else if (this.state === 'punch' || this.state === 'kick') {
      def = ATTACKS[this.state];
      key = this.state;
      if (this.stateTime < def.activeStart || this.stateTime > def.activeEnd) return null;
    } else if (this.state === 'flyingKick') {
      def = ATTACKS.flyingKick;
      key = 'flyingKick';
      if (this.stateTime < 50) return null;
    } else {
      return null;
    }
    return { def, box: attackBox(this, key), hitSet: this.hitSet };
  }

  takeHit(damage, sourceX, knockback, stun, time) {
    if (this.state === 'dead') return false;
    if (time < this.invulnUntil) return false;
    if (this.grabTarget) this.endGrab(time);

    this.health = Math.max(0, this.health - damage);
    this.invulnUntil = time + 950;
    this.hurtTime = stun;
    this.stateTime = 0;

    if (!this.grounded) {
      this.grounded = true;
      this.body.allowGravity = false;
      this.body.setVelocityY(0);
      this.body.reset(this.x, this.groundY);
    }

    this.state = this.health <= 0 ? 'dead' : 'hurt';
    const dir = this.x < sourceX ? -1 : 1;
    this.setVelocityX(dir * knockback);
    this.setFacing(sourceX >= this.x ? 1 : -1);
    this.flash(0xffffff, 80);
    this.playFrame(this.animSet[this.state === 'dead' ? 'ko' : 'hurt'][0]);
    return true;
  }
}
