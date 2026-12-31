// Street enemies and bosses. Every enemy follows the player across the street
// lane, lines up in depth, telegraphs a wind-up, punches, and spaces itself
// out. Repeated hits make it back away for a moment so it cannot be
// stun-locked, and it also hops out of the way of nearby swings. The enemy's
// character (punk, one of the fifteen variants, a boss or a character made in
// the editor) supplies its look and combat profile.

import {
  ATTACKS,
  ENEMY,
  THROW,
  BOSS_SPECIAL,
  STAGE_WIDTH,
  LANE_MIN_Y,
  LANE_MAX_Y,
  attackBox
} from '../combat.js';
import { framesForCharacter } from '../characters/characterStore.js';
import { enemyProfile } from '../characters/roster.js';
import { playSfx } from '../audio/sfx.js';
import { Fighter } from './Fighter.js';

const PLAYER_ATTACK_STATES = new Set([
  'punch',
  'kick',
  'special',
  'flyingKick'
]);

export class Enemy extends Fighter {
  constructor(scene, x, y, charId = 'enemy') {
    const baseProfile = enemyProfile(charId);
    // Difficulty: enemies are tougher on the harder choices — more health,
    // heavier hits, faster feet and quicker swings.
    const diff = (scene && scene.difficulty) || {
      healthMul: 1,
      damageMul: 1,
      speedMul: 1,
      cooldownMul: 1
    };
    const profile = {
      ...baseProfile,
      speed: baseProfile.speed * diff.speedMul,
      depthSpeed: baseProfile.depthSpeed * diff.speedMul,
      retreatSpeed: baseProfile.retreatSpeed * diff.speedMul,
      retreatDepthSpeed: baseProfile.retreatDepthSpeed * diff.speedMul,
      damageMul: baseProfile.damageMul * diff.damageMul,
      attackCooldownMin: baseProfile.attackCooldownMin * diff.cooldownMul,
      attackCooldownMax: baseProfile.attackCooldownMax * diff.cooldownMul
    };
    super(
      scene,
      x,
      y,
      charId,
      framesForCharacter(charId),
      ENEMY.bodyWidth,
      ENEMY.bodyHeight,
      { team: 'enemy', scaleMul: profile.scaleMul }
    );

    this.profile = profile;
    this.isBoss = Boolean(profile.boss);
    this.maxHealth = Math.max(1, Math.round(profile.maxHealth * diff.healthMul));
    this.health = this.maxHealth;
    this.hurtTime = 260;
    this.attackCooldownUntil = 0;
    this.hitStreak = 0;
    this.lastHitAt = -9999;
    this.retreatUntil = 0;
    this.retreatDuration = 0;
    this.retreatDirX = 1;
    this.retreatTargetY = this.groundY;
    this.nextDodgeAt = 0;
    this.avoidLaneDir = 0;
    this.avoidObstacle = null;
    this.entered = false;
    this.grabbedBy = null;
    this.throwDir = 1;
    this.throwHitSet = new Set();
    this.downDuration = 850;
    this.flankSide = 0;
    this.specialMoves = this.isBoss
      ? Array.isArray(profile.specialMoves) && profile.specialMoves.length > 0
        ? profile.specialMoves
        : ['slam']
      : [];
    this.specialIndex = 0;
    this.specialMove = null;
    this.specialCooldownUntil = 0;
    this.specialArmed = false;
    this.dashDir = 1;
    this.dashHit = false;

    const base = ATTACKS.enemyPunch;
    const durMul = profile.attackDurationMul || 1;
    this.attackDef = {
      ...base,
      damage: Math.max(1, Math.round(base.damage * profile.damageMul)),
      knockback: base.knockback * profile.knockbackMul,
      stun: Math.round(base.stun * (this.isBoss ? 1.15 : 1)),
      duration: base.duration * durMul,
      activeStart: base.activeStart * durMul,
      activeEnd: base.activeEnd * durMul
    };
  }

  /// Start being held by the player: the enemy stops acting and is posed by
  /// the player each frame until thrown or the grab breaks.
  beginGrab(player) {
    if (this.state === 'dead') return false;
    this.state = 'grabbed';
    this.stateTime = 0;
    this.grabbedBy = player;
    this.hitStreak = 0;
    this.retreatUntil = 0;
    this.setVelocityX(0);
    this.setAngle(0);
    if (this.body) {
      this.body.enable = false;
      this.body.allowGravity = false;
    }
    this.playFrame(this.animSet.hurt[0]);
    return true;
  }

  endGrab(time) {
    if (this.state !== 'grabbed') return;
    this.grabbedBy = null;
    this.state = 'chase';
    this.stateTime = 0;
    this.setAngle(0);
    if (this.body) {
      this.body.enable = true;
      this.body.allowGravity = false;
      this.body.reset(this.x, this.groundY);
    }
    this.attackCooldownUntil = Math.max(this.attackCooldownUntil, (time || 0) + 620);
    this.syncDepth();
    this.updateShadow();
  }

  startThrow(dir) {
    if (this.state !== 'grabbed') return false;
    this.grabbedBy = null;
    this.state = 'thrown';
    this.stateTime = 0;
    this.throwDir = dir >= 0 ? 1 : -1;
    this.throwHitSet.clear();
    this.setVelocityX(0);
    if (this.body) {
      this.body.enable = false;
      this.body.allowGravity = false;
    }
    return true;
  }

  updateThrown(delta) {
    const t = Math.min(1, this.stateTime / THROW.flightMs);
    let minX = 56;
    let maxX = STAGE_WIDTH - 56;
    const cam = this.scene && this.scene.cameras && this.scene.cameras.main;
    if (cam && cam.worldView) {
      minX = Math.max(minX, cam.worldView.left + 30);
      maxX = Math.min(maxX, cam.worldView.right - 30);
    }
    if (maxX < minX) maxX = minX;
    this.x = Phaser.Math.Clamp(
      this.x + this.throwDir * THROW.speed * (delta / 1000),
      minX,
      maxX
    );
    const arc = Math.sin(t * Math.PI);
    this.y = this.groundY - arc * 36 * (this.depthScale || 1);
    this.setAngle(this.throwDir * 82 * arc);
    this.playFrame(this.animSet.hurt[0]);
    this.updateShadow();
  }

  /// Damage and knock the enemy down (flying bodies and the landing of a
  /// throw). Returns { hit, ko } like takeHit.
  knockDown(def, sourceX, time, duration = 850) {
    if (this.state === 'dead') return { hit: false, ko: false };
    this.health -= def.damage;
    this.flash(0xffffff, 80);
    const dir = sourceX <= this.x ? 1 : -1;
    if (this.health <= 0) {
      this.health = 0;
      this.state = 'dead';
      this.stateTime = 0;
      this.setAngle(0);
      this.setVelocityX(0);
      if (this.body) this.body.enable = false;
      return { hit: true, ko: true };
    }
    this.state = 'down';
    this.stateTime = 0;
    this.downDuration = duration;
    this.hitStreak = 0;
    this.retreatUntil = 0;
    this.lastHitAt = time || this.lastHitAt;
    if (this.body) {
      this.body.enable = true;
      this.body.allowGravity = false;
    }
    this.setVelocityX(dir * (def.knockback || 180));
    this.setAngle(dir * 72);
    this.playFrame(this.animSet.hurt[0]);
    return { hit: true, ko: false };
  }

  recentlyHit(time) {
    return time - this.lastHitAt < 2600;
  }

  /// A living pack-mate standing between this enemy and the player on nearly
  /// the same lane, so this one can hold back instead of bunching into it.
  crowdingMate(player) {
    const list = this.scene && this.scene.enemies;
    if (!list) return null;
    const dir = Math.sign(player.x - this.x) || 1;
    let best = null;
    let bestAhead = Infinity;
    for (const other of list) {
      if (!other || other === this || other.isDestroyed) continue;
      if (
        other.state === 'dead' ||
        other.state === 'grabbed' ||
        other.state === 'thrown' ||
        other.state === 'down'
      ) {
        continue;
      }
      if (Math.abs(other.groundY - this.groundY) > 26) continue;
      const ahead = (other.x - this.x) * dir;
      if (ahead < 2 || ahead > 46) continue;
      if ((player.x - other.x) * dir < -8) continue;
      if (ahead < bestAhead) {
        bestAhead = ahead;
        best = other;
      }
    }
    return best;
  }

  /// A lane to run around the player on: the side of the street this enemy is
  /// already on, held a little away from the player's lane.
  passLaneFor(player) {
    const above = this.groundY <= player.groundY;
    const away = above ? player.groundY - 34 : player.groundY + 34;
    const clamped = Phaser.Math.Clamp(away, LANE_MIN_Y + 4, LANE_MAX_Y - 4);
    if (Math.abs(clamped - player.groundY) >= 20) return clamped;
    const other = above ? player.groundY + 34 : player.groundY - 34;
    return Phaser.Math.Clamp(other, LANE_MIN_Y + 4, LANE_MAX_Y - 4);
  }

  /// A lane to slip to when a pack-mate blocks the way: further from the
  /// player's lane, staying inside the street.
  freeLaneFor(player) {
    const away = this.groundY >= player.groundY ? 24 : -24;
    return Phaser.Math.Clamp(this.groundY + away, LANE_MIN_Y + 4, LANE_MAX_Y - 4);
  }

  beginRetreat(time, player, duration) {
    const awayX = player ? this.x - player.x : this.facing;
    this.retreatDirX = awayX >= 0 ? 1 : -1;
    if (this.x < 84 && this.retreatDirX < 0) this.retreatDirX = 1;
    if (this.x > STAGE_WIDTH - 84 && this.retreatDirX > 0) this.retreatDirX = -1;

    const playerLane = player ? player.groundY : this.groundY;
    let target = this.groundY + (this.groundY >= playerLane ? 1 : -1) * Phaser.Math.Between(28, 56);
    if (target < LANE_MIN_Y + 6 || target > LANE_MAX_Y - 6) {
      target = playerLane + (playerLane < (LANE_MIN_Y + LANE_MAX_Y) / 2 ? 38 : -38);
    }
    this.retreatTargetY = Phaser.Math.Clamp(target, LANE_MIN_Y + 4, LANE_MAX_Y - 4);
    this.retreatDuration = duration;
    this.retreatUntil = time + duration;
    this.state = 'retreat';
    this.stateTime = 0;
    this.attackCooldownUntil = Math.max(this.attackCooldownUntil, time + 360);
  }

  updateRetreat(time, delta, player) {
    if (!player || player.state === 'dead') {
      this.state = 'chase';
      this.stateTime = 0;
      this.setVelocityX(0);
      return;
    }

    if (Math.abs(this.x - player.x) > 220) {
      this.state = 'chase';
      this.stateTime = 0;
      this.setVelocityX(0);
      this.attackCooldownUntil = Math.max(this.attackCooldownUntil, time + 180);
      return;
    }

    if ((this.retreatDirX < 0 && this.x < 86) || (this.retreatDirX > 0 && this.x > STAGE_WIDTH - 86)) {
      this.retreatDirX *= -1;
    }

    const dy = this.retreatTargetY - this.groundY;
    if (Math.abs(dy) > 3) {
      const step = Math.sign(dy) * Math.min(Math.abs(dy), this.profile.retreatDepthSpeed * (delta / 1000));
      this.moveLane(step);
    }

    const vx = this.retreatDirX * this.profile.retreatSpeed;
    this.setVelocityX(vx);
    this.setFacing(player.x >= this.x ? 1 : -1);
    this.playLoop('run', this.stateTime, 9);

    if (this.stateTime >= this.retreatDuration || time >= this.retreatUntil) {
      this.state = 'chase';
      this.stateTime = 0;
      this.setVelocityX(0);
      this.hitStreak = 0;
      this.attackCooldownUntil = Math.max(
        this.attackCooldownUntil,
        time + Phaser.Math.Between(260, 460)
      );
    }
  }

  startAttack(player) {
    this.state = 'attack';
    this.stateTime = 0;
    this.hitSet.clear();
    this.setVelocityX(0);
    if (player) this.setFacing(player.x >= this.x ? 1 : -1);
    this.playFrame(this.animSet.windup[0]);
    playSfx('punch');
    if (this.scene.onEnemyWindup) this.scene.onEnemyWindup(this);
  }

  /// True while this fighter is the only baddie left on the street: no other
  /// enemy is alive and nothing is waiting to spawn.
  aloneInWave() {
    const scene = this.scene;
    if (!scene) return false;
    if (Array.isArray(scene.enemies)) {
      for (const other of scene.enemies) {
        if (!other || other === this || other.isDestroyed) continue;
        if (other.state !== 'dead') return false;
      }
    }
    if (Array.isArray(scene.spawnQueue) && scene.spawnQueue.length > 0) return false;
    return true;
  }

  /// True while this boss is winding up a special move: the HUD shows its
  /// warning mark on the boss health bar for as long as this is true.
  isChargingSpecial() {
    return this.state === 'specialWindup';
  }

  /// Begin a boss special: a flashing wind-up first, then the next move in
  /// the boss's fixed pattern (a dash across the lane or a ground slam).
  startBossSpecial(player, time) {
    if (!this.specialMoves || this.specialMoves.length === 0) return;
    this.specialMove = this.specialMoves[this.specialIndex % this.specialMoves.length];
    this.specialIndex += 1;
    this.state = 'specialWindup';
    this.stateTime = 0;
    this.setVelocityX(0);
    if (player) this.setFacing(player.x >= this.x ? 1 : -1);
    this.specialCooldownUntil =
      time +
      (this.aloneInWave()
        ? Phaser.Math.Between(BOSS_SPECIAL.aloneCooldownMin, BOSS_SPECIAL.aloneCooldownMax)
        : Phaser.Math.Between(BOSS_SPECIAL.cooldownMin, BOSS_SPECIAL.cooldownMax));
    this.playFrame(this.animSet.windup[0]);
    playSfx('bossCharge');
  }

  updateSpecialWindup(time, delta, player) {
    this.setVelocityX(0);
    this.setTint(Math.floor(this.stateTime / 90) % 2 === 0 ? 0xfde047 : 0xffffff);
    this.playFrame(this.animSet.windup[0]);
    if (!player || player.state === 'dead') {
      this.clearTint();
      this.state = 'chase';
      this.stateTime = 0;
      return;
    }
    if (this.stateTime < BOSS_SPECIAL.windupMs) return;
    this.clearTint();
    if (this.specialMove === 'dash') this.startBossDash(player);
    else this.startBossSlam(player);
  }

  startBossDash(player) {
    this.state = 'specialDash';
    this.stateTime = 0;
    this.dashDir = player && player.x < this.x ? -1 : 1;
    this.dashHit = false;
    this.setFacing(this.dashDir);
    playSfx('bossDash');
    if (this.scene && this.scene.cameras && this.scene.cameras.main) {
      this.scene.cameras.main.shake(140, 0.006);
    }
  }

  updateSpecialDash(time, delta, player) {
    this.setVelocityX(this.dashDir * BOSS_SPECIAL.dashSpeed);
    this.playLoop('run', this.stateTime, 12);
    const atWall =
      (this.dashDir < 0 && this.x <= 80) ||
      (this.dashDir > 0 && this.x >= STAGE_WIDTH - 80);
    if (
      this.stateTime >= BOSS_SPECIAL.dashMs ||
      atWall ||
      !player ||
      player.state === 'dead'
    ) {
      this.setVelocityX(0);
      this.dashHit = false;
      this.state = 'chase';
      this.stateTime = 0;
      this.attackCooldownUntil = Math.max(this.attackCooldownUntil, time + 520);
    }
  }

  startBossSlam(player) {
    this.state = 'specialSlam';
    this.stateTime = 0;
    this.setVelocityX(0);
    if (player) this.setFacing(player.x >= this.x ? 1 : -1);
    this.playFrame(this.animSet.strike[0]);
    if (this.scene && this.scene.spawnBossShockwave) this.scene.spawnBossShockwave(this);
    if (this.scene && this.scene.cameras && this.scene.cameras.main) {
      this.scene.cameras.main.shake(280, 0.014);
    }
    playSfx('bossSlam');
  }

  updateSpecialSlam(time, delta, player) {
    this.setVelocityX(0);
    this.playFrame(this.animSet.strike[0]);
    if (this.stateTime >= BOSS_SPECIAL.slamRecoverMs) {
      this.state = 'chase';
      this.stateTime = 0;
      this.attackCooldownUntil = Math.max(this.attackCooldownUntil, time + 360);
    }
  }

  canStartAttack() {
    if (this.scene.canEnemyAttack && !this.scene.canEnemyAttack(this)) return false;
    return true;
  }

  update(time, delta, player) {
    this.stateTime += delta;

    if (this.state === 'dead') {
      this.updateShadow();
      return;
    }

    if (this.state === 'grabbed') {
      // Held by the player: the player poses this enemy each frame.
      this.setVelocityX(0);
      this.playFrame(this.animSet.hurt[0]);
      this.updateShadow();
      return;
    }

    if (this.state === 'thrown') {
      this.updateThrown(delta);
      return;
    }

    if (this.state === 'down') {
      const damp = Math.max(0, 1 - delta * 0.008);
      if (this.body && this.body.enable) this.setVelocityX(this.body.velocity.x * damp);
      this.playFrame(this.animSet.hurt[0]);
      if (this.stateTime >= this.downDuration) {
        this.state = 'chase';
        this.stateTime = 0;
        this.setVelocityX(0);
        this.setAngle(0);
        this.attackCooldownUntil = Math.max(this.attackCooldownUntil, time + 520);
      }
      this.updateShadow();
      return;
    }

    if (this.state === 'hurt') {
      const damp = Math.max(0, 1 - delta * 0.007);
      this.setVelocityX(this.body.velocity.x * damp);
      this.playFrame(this.animSet.hurt[0]);
      if (this.stateTime >= this.hurtTime) {
        this.setVelocityX(0);
        if (time < this.retreatUntil) {
          this.beginRetreat(time, player, this.retreatDuration);
        } else {
          this.state = 'chase';
          this.stateTime = 0;
        }
        this.attackCooldownUntil = Math.max(this.attackCooldownUntil, time + 280);
      }
      this.updateShadow();
      return;
    }

    if (this.state === 'retreat') {
      this.updateRetreat(time, delta, player);
      this.updateShadow();
      return;
    }

    if (this.state === 'attack') {
      const def = this.attackDef;
      this.setVelocityX(0);
      this.playFrame(
        this.stateTime < def.activeStart ? this.animSet.windup[0] : this.animSet.strike[0]
      );
      if (this.stateTime >= def.duration) {
        this.state = 'chase';
        this.stateTime = 0;
        const cd = Phaser.Math.Between(
          this.profile.attackCooldownMin,
          this.profile.attackCooldownMax
        );
        // A boss left without any other baddies swings again sooner.
        const aloneBoss = this.isBoss && this.aloneInWave();
        this.attackCooldownUntil =
          time + Math.round(cd * (aloneBoss ? BOSS_SPECIAL.aloneAttackCooldownMul : 1));
      }
      this.updateShadow();
      return;
    }

    if (this.state === 'specialWindup') {
      this.updateSpecialWindup(time, delta, player);
      this.updateShadow();
      return;
    }

    if (this.state === 'specialDash') {
      this.updateSpecialDash(time, delta, player);
      this.updateShadow();
      return;
    }

    if (this.state === 'specialSlam') {
      this.updateSpecialSlam(time, delta, player);
      this.updateShadow();
      return;
    }

    if (!player || player.state === 'dead' || this.scene.phase !== 'playing') {
      this.setVelocityX(0);
      this.playLoop('idle', this.stateTime, 2.2);
      this.updateShadow();
      return;
    }

    // Bosses charge up a special move every so often: a flashing wind-up,
    // then a dash across the lane or a ground slam. A boss left without any
    // other baddies gets restless and fires its specials much more often.
    const alone = this.isBoss && this.aloneInWave();
    if (this.isBoss) {
      if (!this.specialArmed) {
        this.specialArmed = true;
        this.specialCooldownUntil =
          time +
          (alone
            ? Phaser.Math.Between(BOSS_SPECIAL.aloneFirstMin, BOSS_SPECIAL.aloneFirstMax)
            : Phaser.Math.Between(BOSS_SPECIAL.firstMin, BOSS_SPECIAL.firstMax));
      } else if (
        alone &&
        this.specialCooldownUntil > time + BOSS_SPECIAL.aloneCooldownMax
      ) {
        // Left on its own: cut any long wait short so the next special comes soon.
        this.specialCooldownUntil =
          time + Phaser.Math.Between(BOSS_SPECIAL.aloneFirstMin, BOSS_SPECIAL.aloneFirstMax);
      }
      if (
        time >= this.specialCooldownUntil &&
        this.entered &&
        Math.abs(player.x - this.x) <=
          (alone ? BOSS_SPECIAL.aloneTriggerRangeX : BOSS_SPECIAL.triggerRangeX)
      ) {
        this.startBossSpecial(player, time);
        this.updateShadow();
        return;
      }
    }

    const dx = player.x - this.x;
    const dy = player.groundY - this.groundY;
    const dist = Math.abs(dx);
    const laneGap = Math.abs(dy);
    const speedMul = alone ? BOSS_SPECIAL.aloneSpeedMul : 1;
    if (dist > 4) this.setFacing(dx >= 0 ? 1 : -1);

    // A nearby swing makes an enemy that has not just been hit step back, so
    // a punched enemy stays put instead of dodging out of the next hit.
    const playerAttacking = PLAYER_ATTACK_STATES.has(player.state);
    if (
      playerAttacking &&
      dist < 96 &&
      laneGap <= 28 &&
      time >= this.nextDodgeAt &&
      !this.recentlyHit(time) &&
      Math.random() < 0.35 &&
      !this.isBoss
    ) {
      this.nextDodgeAt = time + Phaser.Math.Between(900, 1600);
      this.beginRetreat(time, player, Phaser.Math.Between(320, 440));
      this.updateShadow();
      return;
    }

    // Surrounding: the scene hands every enemy a side of the player to flank
    // from, so the pack splits either side of the player. An enemy on the
    // wrong side runs around the player on another lane before turning in.
    const mySide = this.x >= player.x ? 1 : -1;
    const wantSide = this.flankSide || mySide;
    const wrongSide = mySide !== wantSide;
    const inRangeX = !wrongSide && dist <= this.profile.attackRangeX;
    const inRangeY = laneGap <= this.profile.attackLaneRange;

    if (!inRangeX || !inRangeY) {
      let vx = 0;
      let laneTargetY = player.groundY;
      if (wrongSide) {
        // Run around to the assigned side, held out on a lane of its own so
        // the pack does not pile onto the player on the way past.
        const standoff = this.profile.attackRangeX * 0.7;
        const targetX = player.x + wantSide * standoff;
        vx = Math.sign(targetX - this.x) * this.profile.speed * 1.1 * speedMul;
        laneTargetY = this.passLaneFor(player);
      } else if (dist > 46) {
        vx = Math.sign(dx) * this.profile.speed * speedMul;
        // Give a pack-mate standing in the way some room: hold back and slip
        // to another lane instead of bunching up behind it.
        if (this.crowdingMate(player)) {
          vx = 0;
          laneTargetY = this.freeLaneFor(player);
        }
      } else if (dist < 34) {
        vx = -Math.sign(dx) * this.profile.speed * 0.6 * speedMul;
      }

      let movedY = false;
      if (vx !== 0 && this.scene.obstacleAt) {
        const dir = Math.sign(vx);
        const ahead = this.scene.obstacleAt(this.x + dir * 30, this.groundY);
        if (ahead && (!this.avoidObstacle || Math.abs(this.avoidObstacle.x - ahead.x) > 4)) {
          const top = ahead.y - ahead.h / 2;
          const bottom = ahead.y + ahead.h / 2 + 23;
          const playerLane = player ? player.groundY : this.groundY;
          const canTop = top >= LANE_MIN_Y;
          const canBottom = bottom <= LANE_MAX_Y;
          if (canTop && canBottom) {
            this.avoidLaneDir =
              Math.abs(playerLane - top) <= Math.abs(playerLane - bottom) ? -1 : 1;
          } else {
            this.avoidLaneDir = canBottom ? 1 : -1;
          }
          this.avoidObstacle = { x: ahead.x, w: ahead.w, dir };
        }
      }
      if (this.avoidObstacle) {
        const ob = this.avoidObstacle;
        const passed =
          ob.dir > 0
            ? this.x > ob.x + ob.w / 2 + 16
            : this.x < ob.x - ob.w / 2 - 16;
        if (passed || vx === 0) {
          this.avoidObstacle = null;
          this.avoidLaneDir = 0;
        } else {
          const stillAhead = this.scene.obstacleAt
            ? this.scene.obstacleAt(this.x + ob.dir * 30, this.groundY)
            : null;
          if (stillAhead) {
            movedY = this.moveLane(
              this.avoidLaneDir * this.profile.depthSpeed * 1.3 * speedMul * (delta / 1000)
            );
            if (this.groundY <= LANE_MIN_Y + 2) this.avoidLaneDir = 1;
            else if (this.groundY >= LANE_MAX_Y - 2) this.avoidLaneDir = -1;
          }
        }
      }
      if (!this.avoidObstacle) {
        const laneDelta = laneTargetY - this.groundY;
        if (Math.abs(laneDelta) > 4) {
          const stepY =
            Math.sign(laneDelta) *
            Math.min(Math.abs(laneDelta), this.profile.depthSpeed * speedMul * (delta / 1000));
          movedY = this.moveLane(stepY) || movedY;
        }
      }
      this.setVelocityX(vx);

      if (this.state !== 'chase') {
        this.state = 'chase';
        this.stateTime = 0;
      }
      if (Math.abs(vx) > 1 || movedY || laneGap > 4) {
        this.playLoop('run', this.stateTime, 8.5);
      } else {
        this.playLoop('idle', this.stateTime, 2.2);
      }
      this.updateShadow();
      return;
    }

    // Lined up in both directions: wait for the attack turn, then swing.
    if (this.state !== 'chase') {
      this.state = 'chase';
      this.stateTime = 0;
    }
    if (alone) {
      // The last baddie left does not stand around: the boss circles to
      // another lane and keeps shifting in and out of swing range until it
      // can attack again.
      const circle = Math.sin(time / 380) >= 0 ? 1 : -1;
      const laneTarget = Phaser.Math.Clamp(
        player.groundY + circle * 30,
        LANE_MIN_Y + 4,
        LANE_MAX_Y - 4
      );
      const laneDelta = laneTarget - this.groundY;
      let movedY = false;
      if (Math.abs(laneDelta) > 3) {
        const step =
          Math.sign(laneDelta) *
          Math.min(Math.abs(laneDelta), this.profile.depthSpeed * 1.2 * speedMul * (delta / 1000));
        movedY = this.moveLane(step);
      }
      const want = this.profile.attackRangeX * 0.85;
      const drift = dist < want - 6 ? -Math.sign(dx) : dist > want + 8 ? Math.sign(dx) : 0;
      const vx = drift * this.profile.speed * 0.7 * speedMul;
      this.setVelocityX(vx);
      if (time >= this.attackCooldownUntil && this.canStartAttack()) {
        this.setVelocityX(0);
        this.startAttack(player);
      } else if (Math.abs(vx) > 1 || movedY) {
        this.playLoop('run', this.stateTime, 8.5);
      } else {
        this.playLoop('idle', this.stateTime, 2.2);
      }
      this.updateShadow();
      return;
    }
    this.setVelocityX(0);
    if (time >= this.attackCooldownUntil && this.canStartAttack()) {
      this.startAttack(player);
    } else {
      this.playLoop('idle', this.stateTime, 2.2);
    }
    this.updateShadow();
  }

  currentAttackBox() {
    if (this.state !== 'attack') return null;
    const def = this.attackDef;
    if (this.stateTime < def.activeStart || this.stateTime > def.activeEnd) return null;
    return { def, box: attackBox(this, 'punch'), hitSet: this.hitSet };
  }

  takeHit(def, attacker) {
    if (this.state === 'dead') return { hit: false, ko: false };

    const now = this.scene.time.now;
    if (now - this.lastHitAt <= 1400) this.hitStreak += 1;
    else this.hitStreak = 1;
    this.lastHitAt = now;

    this.health -= def.damage;
    this.flash(0xffffff, 70);

    const dir = attacker.x <= this.x ? 1 : -1;
    if (this.body && this.body.enable) {
      this.body.allowGravity = false;
      this.setVelocityX(
        def.knockback > 0 ? dir * def.knockback * (this.isBoss ? 0.72 : 1) : 0
      );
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
    this.hurtTime = (def.stun || 260) * (this.isBoss ? 0.68 : 1);
    this.setAngle(0);
    this.playFrame(this.animSet.hurt[0]);

    // Kicks and heavier hits still make the enemy back off after a few in a
    // row; a normal punch (no knockback) leaves it standing to trade blows.
    if (!this.isBoss && def.knockback > 0 && this.hitStreak >= 2) {
      this.retreatDuration = Phaser.Math.Between(this.profile.retreatMin, this.profile.retreatMax);
      this.retreatUntil = now + this.retreatDuration;
    }
    return { hit: true, ko: false };
  }
}
