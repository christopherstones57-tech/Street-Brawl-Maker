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
  ENEMY_SPECIAL,
  STAGE_WIDTH,
  LANE_MIN_Y,
  LANE_MAX_Y,
  attackBox
} from '../combat.js';
import { framesForCharacter, koCryForCharacter } from '../characters/characterStore.js';
import { enemyProfile } from '../characters/roster.js';
import { playSfx } from '../audio/sfx.js';
import {
  actionHabit,
  counterReadiness,
  readSkill,
  specialCooldownMul
} from '../ai/playerMemory.js';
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
    this.koCry = koCryForCharacter(charId);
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
    this.retreatBoost = 1;
    this.lastSeenPlayerState = null;
    this.playerActionIsNew = false;
    this.nextGrabCheckAt = 0;
    this.nextDodgeAt = 0;
    this.avoidLaneDir = 0;
    this.avoidObstacle = null;
    this.entered = false;
    this.grabbedBy = null;
    this.throwDir = 1;
    this.throwHitSet = new Set();
    this.downDuration = 850;
    this.flankSide = 0;
    // Every enemy has a special move: bosses use their own pattern, heavier
    // street enemies slam the ground and the rest dash across the lane.
    const tier = Number(profile.tier) || 1;
    this.specialMoves =
      Array.isArray(profile.specialMoves) && profile.specialMoves.length > 0
        ? profile.specialMoves
        : this.isBoss
          ? ['slam']
          : tier >= 13
            ? ['slam']
            : ['dash'];
    this.specialIndex = 0;
    this.specialMove = null;
    this.specialCooldownUntil = 0;
    this.specialArmed = false;
    this.specialWindupMs = 0;
    this.dashDir = 1;
    this.dashHit = false;

    const durMul = profile.attackDurationMul || 1;
    const buildAttack = (base) => ({
      ...base,
      damage: Math.max(1, Math.round(base.damage * profile.damageMul)),
      knockback: base.knockback * profile.knockbackMul,
      stun: Math.round(base.stun * (this.isBoss ? 1.15 : 1)),
      duration: base.duration * durMul,
      activeStart: base.activeStart * durMul,
      activeEnd: base.activeEnd * durMul
    });
    // The three basic attacks an enemy can swing, picked when its attack turn
    // comes: punch, kick or flying kick (20% each).
    this.attackDefs = {
      punch: buildAttack(ATTACKS.enemyPunch),
      kick: buildAttack(ATTACKS.enemyKick),
      flyingKick: buildAttack(ATTACKS.enemyFlyingKick)
    };
    this.attackKind = 'punch';
    this.attackDef = this.attackDefs.punch;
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

  beginRetreat(time, player, duration, boost = 1) {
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
    this.retreatBoost = Math.max(1, boost);
    this.state = 'retreat';
    this.stateTime = 0;
    this.attackCooldownUntil = Math.max(this.attackCooldownUntil, time + 360);
  }

  updateRetreat(time, delta, player) {
    if (!player || player.state === 'dead') {
      this.state = 'chase';
      this.stateTime = 0;
      this.retreatBoost = 1;
      this.setVelocityX(0);
      return;
    }

    if (Math.abs(this.x - player.x) > 220) {
      this.state = 'chase';
      this.stateTime = 0;
      this.retreatBoost = 1;
      this.setVelocityX(0);
      this.attackCooldownUntil = Math.max(this.attackCooldownUntil, time + 180);
      return;
    }

    if ((this.retreatDirX < 0 && this.x < 86) || (this.retreatDirX > 0 && this.x > STAGE_WIDTH - 86)) {
      this.retreatDirX *= -1;
    }

    const boost = this.retreatBoost || 1;
    const dy = this.retreatTargetY - this.groundY;
    if (Math.abs(dy) > 3) {
      const step =
        Math.sign(dy) *
        Math.min(Math.abs(dy), this.profile.retreatDepthSpeed * boost * (delta / 1000));
      this.moveLane(step);
    }

    const vx = this.retreatDirX * this.profile.retreatSpeed * boost;
    this.setVelocityX(vx);
    this.setFacing(player.x >= this.x ? 1 : -1);
    this.playLoop('run', this.stateTime, 9);

    if (this.stateTime >= this.retreatDuration || time >= this.retreatUntil) {
      this.state = 'chase';
      this.stateTime = 0;
      this.retreatBoost = 1;
      this.setVelocityX(0);
      this.hitStreak = 0;
      // A clean dodge sets up a quick answer: the more the enemies have
      // learnt about the player, the sooner they swing back after dodging.
      const read = counterReadiness();
      const cdMin = Math.round(260 * (1 - 0.55 * read));
      const cdMax = Math.round(460 * (1 - 0.55 * read));
      this.attackCooldownUntil = Math.max(
        this.attackCooldownUntil,
        time + Phaser.Math.Between(Math.max(80, cdMin), Math.max(120, cdMax))
      );
    }
  }

  startAttack(player, kind = 'punch') {
    const key = this.attackDefs[kind] ? kind : 'punch';
    this.attackKind = key;
    this.attackDef = this.attackDefs[key];
    this.state = 'attack';
    this.stateTime = 0;
    this.hitSet.clear();
    this.setVelocityX(0);
    if (player) this.setFacing(player.x >= this.x ? 1 : -1);
    this.playFrame(this.attackFrames(this.attackDef)[0]);
    playSfx(key === 'kick' ? 'kick' : key === 'flyingKick' ? 'flyingKick' : 'punch');
    if (this.scene.onEnemyWindup) this.scene.onEnemyWindup(this);
  }

  attackFrames(def) {
    const frames = def && this.animSet[def.anim];
    return frames && frames.length > 0 ? frames : this.animSet.punch;
  }

  /// Step back for a moment instead of swinging.
  startDodge(player, time) {
    const duration = Phaser.Math.Between(360, 520);
    this.nextDodgeAt = time + Phaser.Math.Between(700, 1300);
    this.beginRetreat(time, player, duration, 1.4);
    this.attackCooldownUntil = Math.max(this.attackCooldownUntil, time + duration + 220);
  }

  /// True when this enemy can unleash its special move right now: the
  /// cooldown has run out and the player is grounded and not in an
  /// invulnerable special (both moves hit grounded fighters).
  specialReady(player, time) {
    if (!this.specialMoves || this.specialMoves.length === 0) return false;
    if (time < this.specialCooldownUntil) return false;
    if (!player || player.state === 'dead' || !player.grounded || player.state === 'special') {
      return false;
    }
    return true;
  }

  /// What the enemy does when its attack turn comes: a punch, kick or flying
  /// kick 20% of the time each; the remaining 40% it either dodges back or,
  /// when its special is charged, uses its special attack.
  beginAttackTurn(player, time, alone = false, beaten = false) {
    const roll = Math.random();
    if (roll < 0.2) {
      this.startAttack(player, 'punch');
    } else if (roll < 0.4) {
      this.startAttack(player, 'kick');
    } else if (roll < 0.6) {
      this.startAttack(player, 'flyingKick');
    } else if (roll < 0.8 || !this.specialReady(player, time)) {
      this.startDodge(player, time);
    } else {
      this.startSpecial(player, time, beaten, alone);
    }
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

  /// The special-move numbers this enemy uses: the boss tuning for bosses,
  /// the lighter street-enemy tuning for everyone else.
  specialTuning() {
    return this.isBoss ? BOSS_SPECIAL : ENEMY_SPECIAL;
  }

  /// True when this enemy is getting beaten easily: it has far less health
  /// left than the player, or it is taking a run of hits without a break.
  /// Desperate enemies fire their special moves far more often.
  beingBeatenBy(player, time) {
    if (!player || player.state === 'dead') return false;
    const myFrac = this.health / Math.max(1, this.maxHealth);
    const playerFrac = player.health / Math.max(1, player.maxHealth || 100);
    if (myFrac <= 0.55 && playerFrac - myFrac >= 0.2) return true;
    return this.hitStreak >= 3 && time - this.lastHitAt <= 2400;
  }

  /// Begin a special: a flashing wind-up first, then the next move in the
  /// enemy's pattern (a dash across the lane or a ground slam).
  startSpecial(player, time, beaten = false, alone = false) {
    if (!this.specialMoves || this.specialMoves.length === 0) return;
    const cfg = this.specialTuning();
    this.specialMove = this.specialMoves[this.specialIndex % this.specialMoves.length];
    this.specialIndex += 1;
    this.state = 'specialWindup';
    this.stateTime = 0;
    this.setVelocityX(0);
    if (player) this.setFacing(player.x >= this.x ? 1 : -1);
    const baseMin = alone && cfg.aloneCooldownMin ? cfg.aloneCooldownMin : cfg.cooldownMin;
    const baseMax = alone && cfg.aloneCooldownMax ? cfg.aloneCooldownMax : cfg.cooldownMax;
    // Enemies special more often in general, and the more they have learnt
    // about the player (and the more beaten they are) the sooner they fire.
    const read = readSkill();
    const mul = (beaten ? cfg.beatenCooldownMul : 1) * specialCooldownMul();
    const floor = this.isBoss ? 1400 : 1800;
    const cdMin = Math.max(floor, Math.round(baseMin * mul));
    const cdMax = Math.max(cdMin + 400, Math.round(baseMax * mul));
    this.specialCooldownUntil = time + Phaser.Math.Between(cdMin, cdMax);
    this.specialWindupMs = Math.round(
      cfg.windupMs * (beaten ? cfg.beatenWindupMul : 1) * (1 - 0.15 * read)
    );
    this.playFrame(this.animSet.windup[0]);
    playSfx('bossCharge');
    if (!this.isBoss && this.scene.onEnemyWindup) this.scene.onEnemyWindup(this);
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
    if (this.stateTime < this.specialWindupMs) return;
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
      this.scene.cameras.main.shake(140, this.isBoss ? 0.006 : 0.004);
    }
  }

  updateSpecialDash(time, delta, player) {
    const cfg = this.specialTuning();
    this.setVelocityX(this.dashDir * cfg.dashSpeed);
    this.playLoop('run', this.stateTime, 12);
    const atWall =
      (this.dashDir < 0 && this.x <= 80) ||
      (this.dashDir > 0 && this.x >= STAGE_WIDTH - 80);
    if (
      this.stateTime >= cfg.dashMs ||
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
      this.scene.cameras.main.shake(280, this.isBoss ? 0.014 : 0.008);
    }
    playSfx('bossSlam');
  }

  updateSpecialSlam(time, delta, player) {
    const cfg = this.specialTuning();
    this.setVelocityX(0);
    this.playFrame(this.animSet.strike[0]);
    if (this.stateTime >= cfg.slamRecoverMs) {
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

    // Remember which player state was showing last frame so a dodge roll
    // happens once per new player action, not every frame of the same swing.
    if (player) {
      this.playerActionIsNew = player.state !== this.lastSeenPlayerState;
      this.lastSeenPlayerState = player.state;
    } else {
      this.playerActionIsNew = false;
    }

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
      const damp = Math.max(0, 1 - delta * 0.016);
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
      const frames = this.attackFrames(def);
      const idx = this.stateTime < def.activeStart ? 0 : Math.min(frames.length - 1, 1);
      this.playFrame(frames[idx]);
      // Kicks and flying kicks step into the blow once their active window
      // opens, until they connect.
      const lunging =
        this.attackKind !== 'punch' &&
        this.hitSet.size === 0 &&
        this.stateTime >= def.activeStart &&
        this.stateTime < def.activeEnd;
      this.setVelocityX(lunging ? this.facing * (def.lunge || 0) : 0);
      if (this.stateTime >= def.duration) {
        this.state = 'chase';
        this.stateTime = 0;
        const cd = Phaser.Math.Between(
          this.profile.attackCooldownMin,
          this.profile.attackCooldownMax
        );
        // A boss left without any other baddies swings again sooner, and the
        // better the enemies have read the player the faster they swing back.
        const aloneBoss = this.isBoss && this.aloneInWave();
        const readNow = readSkill();
        this.attackCooldownUntil =
          time +
          Math.round(
            cd *
              (aloneBoss ? BOSS_SPECIAL.aloneAttackCooldownMul : 1) *
              (1 - 0.22 * readNow)
          );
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

    // Special move cooldown: a boss left without any other baddies gets
    // restless, any enemy that is getting beaten easily gets desperate, and
    // the more they have learnt about the player's repeated moves the sooner
    // their special is charged again. The special itself is used on an attack
    // turn (see beginAttackTurn) instead of a basic attack.
    const alone = this.isBoss && this.aloneInWave();
    const beaten = this.beingBeatenBy(player, time);
    if (this.specialMoves.length > 0) {
      const cfg = this.specialTuning();
      const learnedMul = specialCooldownMul();
      if (!this.specialArmed) {
        this.specialArmed = true;
        const firstMin =
          (beaten ? cfg.beatenFirstMin : alone ? cfg.aloneFirstMin : cfg.firstMin) * learnedMul;
        const firstMax =
          (beaten ? cfg.beatenFirstMax : alone ? cfg.aloneFirstMax : cfg.firstMax) * learnedMul;
        this.specialCooldownUntil =
          time +
          Phaser.Math.Between(
            Math.max(600, Math.round(firstMin)),
            Math.max(900, Math.round(firstMax))
          );
      } else if (beaten || alone) {
        // Getting beaten or left on its own: cut any long wait short so the
        // next special comes soon.
        const soonMax =
          (beaten ? cfg.beatenFirstMax : cfg.aloneFirstMax) * learnedMul;
        if (this.specialCooldownUntil > time + soonMax) {
          const soonMin =
            (beaten ? cfg.beatenFirstMin : cfg.aloneFirstMin) * learnedMul;
          this.specialCooldownUntil =
            time +
            Phaser.Math.Between(
              Math.max(600, Math.round(soonMin)),
              Math.max(900, Math.round(soonMax))
            );
        }
      }
    }

    const dx = player.x - this.x;
    const dy = player.groundY - this.groundY;
    const dist = Math.abs(dx);
    const laneGap = Math.abs(dy);
    const speedMul = alone ? BOSS_SPECIAL.aloneSpeedMul : 1;
    if (dist > 4) this.setFacing(dx >= 0 ? 1 : -1);

    // Learned defence. A nearby swing makes an enemy that has not just been
    // hit step back so a punched enemy stays put instead of dodging out of
    // the next hit — but the more the enemies have learnt about the player
    // (and the more the player repeats one move), the wider their dodge
    // range, the more often they read the attack, the faster the sidestep
    // and the sooner they can dodge again. Against a repeated flying kick
    // they burst sideways out of its lane; against a grab-heavy player they
    // slip away before the grab lands. Bosses dodge too once they have
    // learnt the player's favourite attack.
    const playerAttacking = PLAYER_ATTACK_STATES.has(player.state);
    const read = readSkill();
    const grabHabit = actionHabit('grab');
    const grabThreat =
      !playerAttacking &&
      grabHabit >= 0.3 &&
      dist < 72 &&
      laneGap <= 24 &&
      player.state !== 'hurt' &&
      player.state !== 'dead' &&
      time >= this.nextGrabCheckAt;
    if (grabThreat) {
      this.nextGrabCheckAt = time + 420;
    }
    const dodgeReach = 96 + 34 * read;
    const canDodge =
      time >= this.nextDodgeAt && !this.recentlyHit(time) && player.state !== 'special';
    if (canDodge && (grabThreat || (playerAttacking && this.playerActionIsNew && dist < dodgeReach && laneGap <= 30))) {
      const move = playerAttacking ? player.state : 'grab';
      const habit = actionHabit(move);
      const base = this.isBoss ? 0.12 : 0.32;
      const chance = Math.min(0.92, base + 0.45 * read + 0.3 * habit + (grabThreat ? 0.15 : 0));
      if (Math.random() < chance) {
        const flyingRead =
          move === 'flyingKick' ||
          (move === 'jump' && actionHabit('flyingKick') >= 0.35);
        const specialRead = move === 'special';
        const boost = (flyingRead ? 2.8 : 1.4) + 1.0 * read + (specialRead ? 0.5 : 0);
        const baseDuration = specialRead ? 520 : flyingRead ? 420 : 360;
        const duration = Math.round(
          Phaser.Math.Between(baseDuration, baseDuration + 160) * (1 + 0.3 * read)
        );
        this.nextDodgeAt = time + Phaser.Math.Between(700, 1300) * (1 - 0.5 * read);
        this.beginRetreat(time, player, duration, boost);
        // A clean dodge sets up a quick answer once the retreat ends.
        this.attackCooldownUntil = Math.min(
          this.attackCooldownUntil,
          time + duration + Math.round(160 * (1 - 0.5 * read))
        );
        this.updateShadow();
        return;
      }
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
    // Learned timing: the more the enemies have read the player, the sooner
    // they swing during the recovery of a player attack that is ending.
    const playerRecovering =
      (player.state === 'punch' && player.stateTime > ATTACKS.punch.activeEnd) ||
      (player.state === 'kick' && player.stateTime > ATTACKS.kick.activeEnd) ||
      (player.state === 'special' && player.stateTime > ATTACKS.special.activeEnd) ||
      player.state === 'flyingKick';
    const punishMs = Math.round(160 + 420 * read);
    const canSwingNow =
      time + (playerRecovering ? punishMs : 0) >= this.attackCooldownUntil &&
      this.canStartAttack();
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
      if (canSwingNow) {
        this.setVelocityX(0);
        this.beginAttackTurn(player, time, alone, beaten);
      } else if (Math.abs(vx) > 1 || movedY) {
        this.playLoop('run', this.stateTime, 8.5);
      } else {
        this.playLoop('idle', this.stateTime, 2.2);
      }
      this.updateShadow();
      return;
    }
    this.setVelocityX(0);
    if (canSwingNow) {
      this.beginAttackTurn(player, time, false, beaten);
    } else {
      this.playLoop('idle', this.stateTime, 2.2);
    }
    this.updateShadow();
  }

  currentAttackBox() {
    if (this.state !== 'attack') return null;
    const def = this.attackDef;
    if (this.stateTime < def.activeStart || this.stateTime > def.activeEnd) return null;
    return { def, box: attackBox(this, this.attackKind || 'punch'), hitSet: this.hitSet };
  }

  takeHit(def, attacker) {
    if (this.state === 'dead') return { hit: false, ko: false };

    const now = this.scene.time.now;
    if (now - this.lastHitAt <= 1400) this.hitStreak += 1;
    else this.hitStreak = 1;
    this.lastHitAt = now;

    this.health -= def.damage;
    this.flash(0xffffff, 70);

    // A knock-out blow drops the enemy on the exact spot it was hit: no shove
    // and no slide, so a dying baddie never drifts away before it falls.
    if (this.health <= 0) {
      this.health = 0;
      this.state = 'dead';
      this.stateTime = 0;
      this.setAngle(0);
      this.setVelocityX(0);
      if (this.body) this.body.enable = false;
      return { hit: true, ko: true };
    }

    // Survivors only stagger a few pixels from a blow rather than sliding
    // across the street.
    const dir = attacker.x <= this.x ? 1 : -1;
    if (this.body && this.body.enable) {
      this.body.allowGravity = false;
      this.setVelocityX(
        def.knockback > 0 ? dir * def.knockback * 0.35 * (this.isBoss ? 0.72 : 1) : 0
      );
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
