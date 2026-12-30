// The stage's combat numbers, in world pixels and milliseconds. Attack box
// geometry and hurtboxes now live with each character in the character store,
// so shapes dragged in the animation editor take effect in the brawl.

import { characterStore } from './characters/characterStore.js';

export const STAGE_WIDTH = 3200;
export const GROUND_Y = 112;

export const PHYSICS = {
  gravity: 1150,
  playerSpeed: 190,
  jumpVelocity: -450,
  flySpeed: 365,
  flyJump: -320
};

export const PLAYER = {
  maxHealth: 100,
  maxSpecials: 3,
  bodyWidth: 26,
  bodyHeight: 84
};

export const ENEMY = {
  maxHealth: 42,
  speed: 92,
  attackCooldownMin: 520,
  attackCooldownMax: 980,
  bodyWidth: 26,
  bodyHeight: 84
};

export const WAVE_SIZE = 5;
export const MAX_ACTIVE_ENEMIES = 2;

export const ATTACKS = {
  punch: {
    anim: 'punch',
    duration: 330,
    activeStart: 100,
    activeEnd: 195,
    damage: 9,
    knockback: 170,
    stun: 250,
    score: 40,
    lunge: 16
  },
  kick: {
    anim: 'kick',
    duration: 500,
    activeStart: 165,
    activeEnd: 315,
    damage: 14,
    knockback: 280,
    stun: 310,
    score: 70,
    lunge: 34
  },
  flyingKick: {
    anim: 'flyingKick',
    damage: 20,
    knockback: 390,
    stun: 360,
    score: 110
  },
  special: {
    anim: 'special',
    duration: 780,
    activeStart: 170,
    activeEnd: 680,
    damage: 26,
    knockback: 520,
    stun: 430,
    score: 150
  },
  enemyPunch: {
    anim: 'strike',
    duration: 620,
    activeStart: 255,
    activeEnd: 375,
    damage: 8,
    knockback: 200,
    stun: 330
  }
};

export const SCORE_KO = 300;

// Place a character-local rectangle (from the feet origin, facing right) into
// world space, mirroring it around the feet when the fighter faces left.
function placeBox(fighter, rect) {
  const x =
    fighter.facing > 0
      ? fighter.x + rect.x
      : fighter.x - rect.x - rect.w;
  return { x, y: fighter.y + rect.y, w: rect.w, h: rect.h };
}

function attackKeyForFighter(fighter) {
  if (fighter.kind === 'enemy') {
    return fighter.state === 'attack' ? 'punch' : null;
  }
  if (
    fighter.state === 'punch' ||
    fighter.state === 'kick' ||
    fighter.state === 'flyingKick' ||
    fighter.state === 'special'
  ) {
    return fighter.state;
  }
  return null;
}

/// The editable hitbox for one of this fighter's attacks, in world space.
export function attackBox(attacker, attackKey) {
  const char = characterStore.get(attacker.kind);
  const shapes = char.shapes.attacks[attackKey];
  return placeBox(attacker, shapes.hitbox);
}

/// The fighter's current hurtbox. Attack states use their own editable hurtbox
/// while movement, jumps and hurt states use the default body hurtbox.
export function hurtBox(fighter) {
  const char = characterStore.get(fighter.kind);
  const attackKey = attackKeyForFighter(fighter);
  let rect = char.shapes.baseHurtbox;
  if (attackKey && char.shapes.attacks[attackKey]) {
    rect = char.shapes.attacks[attackKey].hurtbox;
  }
  return placeBox(fighter, rect);
}

export function boxesOverlap(a, b) {
  return (
    a.x < b.x + b.w &&
    a.x + a.w > b.x &&
    a.y < b.y + b.h &&
    a.y + a.h > b.y
  );
}
