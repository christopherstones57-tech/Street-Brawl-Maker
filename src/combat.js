// The stage's combat numbers, in world pixels and milliseconds. Attack box
// geometry and hurtboxes now live with each character in the character store,
// so shapes dragged in the animation editor take effect in the brawl.

import { characterStore, ATTACK_BY_SLOT, SLOT_BY_ATTACK } from './characters/characterStore.js';

export const STAGE_WIDTH = 9600;

// The walkable street plane. Fighters move left/right along x and up/down
// across the lane between LANE_MIN_Y (near the houses) and LANE_MAX_Y (toward
// the viewer), where the art scales up slightly for depth.
export const LANE_MIN_Y = 86;
export const LANE_MAX_Y = 186;
export const GROUND_Y = 136;
export const DEPTH_SCALE_MIN = 0.86;
export const DEPTH_SCALE_MAX = 1.14;
export const DEPTH_TOLERANCE = 30;

export const PHYSICS = {
  gravity: 1150,
  playerSpeed: 190,
  depthSpeed: 132,
  jumpVelocity: -450,
  // The flying kick is a short hop: about 90 pixels forward and 20 high.
  flySpeed: 240,
  flyJump: -220
};

export const PLAYER = {
  maxHealth: 100,
  maxSpecials: 3,
  bodyWidth: 26,
  bodyHeight: 22
};

// Special refills: every blow the player lands fills a little of the special
// meter, and a full meter grants one special stock back (up to the maximum).
export const SPECIAL_METER = {
  chargePerHit: 0.1,
  maxCharge: 1
};

export const ENEMY = {
  maxHealth: 42,
  speed: 96,
  depthSpeed: 74,
  retreatSpeed: 150,
  retreatDepthSpeed: 120,
  retreatMin: 560,
  retreatMax: 900,
  attackRangeX: 54,
  attackLaneRange: 18,
  attackCooldownMin: 560,
  attackCooldownMax: 1050,
  bodyWidth: 26,
  bodyHeight: 22
};

// A wave holds up to twenty spawns: the nineteen street enemies and one boss.
export const MAX_WAVE_COUNT = 20;
export const MAX_WAVE_BOSSES = 1;
export const WAVE_SIZE = MAX_WAVE_COUNT;
// Up to six enemies fight on screen at the same time.
export const MAX_ACTIVE_ENEMIES = 6;

export const ATTACKS = {
  punch: {
    anim: 'punch',
    duration: 330,
    activeStart: 100,
    activeEnd: 195,
    damage: 9,
    // A normal punch only staggers: the enemy stays where it stands, so a
    // punch never sends it flying back out of reach.
    knockback: 0,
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
    anim: 'punch',
    duration: 620,
    activeStart: 255,
    activeEnd: 375,
    damage: 8,
    knockback: 200,
    stun: 330
  },
  enemyKick: {
    anim: 'kick',
    duration: 700,
    activeStart: 280,
    activeEnd: 440,
    damage: 12,
    knockback: 300,
    stun: 380,
    lunge: 70
  },
  enemyFlyingKick: {
    anim: 'flyingKick',
    duration: 760,
    activeStart: 230,
    activeEnd: 470,
    damage: 16,
    knockback: 360,
    stun: 420,
    lunge: 230
  }
};

export const SCORE_KO = 300;

// Defeating the boss of a boss wave clears the rest of its wave and pays this
// large score bonus on top of the knockout score.
export const SCORE_BOSS = 2000;

// With no enemies left the player is expected to move on: hanging about
// raises the MOVE ON notice, and staying still for five seconds after it is
// fatal.
export const DAWDLE = {
  noticeMs: 8000,
  deathMs: 5000
};

// Breakable stage props: the health a breakable prop starts with and the range
// the stage editor allows. Breaking one sometimes drops a pickup: a medkit or
// a roast chicken that restore player health, or a star that pays bonus score.
export const BREAKABLE = {
  defaultHealth: 30,
  minHealth: 5,
  maxHealth: 200,
  step: 5,
  dropChance: 0.45,
  medkitHeal: 30,
  chickenHeal: 50,
  starScore: 300
};

// Throwable street weapons: breakable props sometimes leave a glass bottle or
// a street crate behind. Walking over one picks it up and punching throws it
// in the facing direction; it hurts and knocks down the first enemy it hits,
// then shatters.
export const WEAPON = {
  dropChance: 0.3,
  kinds: ['bottle', 'crate'],
  flightSpeed: 540,
  range: 280,
  damage: 22,
  knockback: 210,
  downMs: 900,
  score: 150
};

// What a breakable prop leaves behind when it breaks: Random keeps the usual
// drop odds, Nothing leaves nothing, and a fixed pickup (medkit or star) drops
// that one item every time.
export const PROP_DROPS = ['random', 'nothing', 'medkit', 'star'];

export function normalizePropDrop(value) {
  return PROP_DROPS.includes(value) ? value : 'random';
}

// Collectibles that can be placed on the street in the stage editor: a roast
// chicken or a medkit that restore health, or a star worth bonus score.
export const PICKUP_KINDS = ['chicken', 'medkit', 'star'];

export function normalizePickupKind(value) {
  return PICKUP_KINDS.includes(value) ? value : 'chicken';
}

// Boss special attacks: every so often a boss winds up with a flashing
// telegraph, then either dashes fast across the lane or slams the ground to
// send a shockwave out along the street that has to be jumped over. A boss
// spends some of its attack turns on its special instead of a basic attack.
export const BOSS_SPECIAL = {
  windupMs: 950,
  firstMin: 2200,
  firstMax: 3600,
  cooldownMin: 4200,
  cooldownMax: 6200,
  dashSpeed: 600,
  dashMs: 820,
  dashHitRangeX: 46,
  dashDamageMul: 1.15,
  slamDamageMul: 1.3,
  slamRecoverMs: 380,
  shockwaveSpeed: 440,
  shockwaveRange: 470,
  shockwaveHalfW: 18,
  laneTolerance: 24,
  // When a boss is the last baddie left (no other enemies alive and nothing
  // waiting to spawn) it gets restless: it runs about faster and fires its
  // special moves far more often.
  aloneSpeedMul: 1.55,
  aloneFirstMin: 900,
  aloneFirstMax: 1700,
  aloneCooldownMin: 2300,
  aloneCooldownMax: 3800,
  aloneAttackCooldownMul: 0.55,
  // When a boss is getting beaten easily (far less health than the player, or
  // taking a run of hits), it gets desperate: shorter waits and a quicker
  // wind-up.
  beatenFirstMin: 800,
  beatenFirstMax: 1600,
  beatenCooldownMul: 0.5,
  beatenWindupMul: 0.75
};

// Regular enemy specials: a shorter, weaker version of the boss moves, used
// rarely while an enemy is holding its own and far more often when it is
// getting beaten easily (far less health than the player or taking a run of
// hits). Heavier enemies slam a short shockwave; everyone else dashes.
export const ENEMY_SPECIAL = {
  windupMs: 800,
  firstMin: 4200,
  firstMax: 6800,
  cooldownMin: 5600,
  cooldownMax: 8600,
  dashSpeed: 450,
  dashMs: 540,
  dashHitRangeX: 40,
  dashDamageMul: 0.9,
  slamDamageMul: 1,
  slamRecoverMs: 360,
  shockwaveSpeed: 350,
  shockwaveRange: 230,
  shockwaveHalfW: 16,
  laneTolerance: 22,
  beatenFirstMin: 900,
  beatenFirstMax: 1800,
  beatenCooldownMul: 0.4,
  beatenWindupMul: 0.8
};

// Combo counter: hits chained inside the window keep the counter rising, and
// chains of three or more earn a small extra score bonus per hit. A long
// chain also strengthens each blow, but never past twice a single hit's power.
export const COMBO = {
  windowMs: 1500,
  minBonusCombo: 3,
  bonusStep: 5,
  bonusMax: 30,
  powerStep: 0.1,
  maxPowerMul: 2
};

// Difficulty: the enemies get tougher on the harder choices — more health,
// heavier hits, faster feet and quicker swings.
export const DIFFICULTY_ORDER = ['easy', 'medium', 'hard'];
export const DIFFICULTIES = {
  easy: {
    name: 'EASY',
    healthMul: 0.8,
    damageMul: 0.75,
    speedMul: 0.92,
    cooldownMul: 1.2
  },
  medium: {
    name: 'MEDIUM',
    healthMul: 1,
    damageMul: 1,
    speedMul: 1,
    cooldownMul: 1
  },
  hard: {
    name: "DAMN I'M GOOD",
    healthMul: 1.35,
    damageMul: 1.3,
    speedMul: 1.12,
    cooldownMul: 0.78
  }
};

export function difficultyDef(id) {
  return DIFFICULTIES[id] || DIFFICULTIES.medium;
}

// Throw move: punching an adjacent enemy grabs it, punching again throws it
// forward a short way — about two enemies away from the player — then it
// lands and goes down itself, passing straight past any other enemies.
export const THROW = {
  grabMs: 1500,
  grabRangeX: 48,
  flightMs: 460,
  speed: 240,
  damage: 18,
  selfDamage: 14,
  knockback: 230,
  downMs: 900,
  score: 120
};

// Place a character-local rectangle (from the feet origin, facing right) into
// world space, mirroring it around the feet when the fighter faces left and
// scaling it with the fighter's depth scale.
function placeBox(fighter, rect) {
  const s = fighter.depthScale || 1;
  const x = fighter.facing > 0
    ? fighter.x + rect.x * s
    : fighter.x - (rect.x + rect.w) * s;
  return { x, y: fighter.y + rect.y * s, w: rect.w * s, h: rect.h * s };
}

function attackKeyForFighter(fighter) {
  if (fighter.team === 'enemy' || fighter.kind === 'enemy') {
    return fighter.state === 'attack' ? fighter.attackKind || 'punch' : null;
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

/// The attack frame slot (7..14) this fighter is showing right now, read from
/// its frame texture, or -1 when it is on a non-attack frame.
function currentFrameSlot(fighter) {
  const key = fighter && fighter.texture ? fighter.texture.key : '';
  const prefix = `${fighter && fighter.kind ? fighter.kind : ''}-frame-`;
  if (typeof key !== 'string' || !key.startsWith(prefix)) return -1;
  const slot = Number(key.slice(prefix.length));
  return Number.isInteger(slot) ? slot : -1;
}

/// The editable shape pair of the attack frame on screen (Punch A/B, Kick
/// A/B ...), falling back to the move's first frame.
function attackFrameShape(char, fighter, attackKey) {
  const frames = char.shapes.frames;
  if (!frames) return null;
  const slot = currentFrameSlot(fighter);
  if (ATTACK_BY_SLOT[slot] === attackKey && frames[slot]) return frames[slot];
  return frames[SLOT_BY_ATTACK[attackKey]] || frames[SLOT_BY_ATTACK.punch] || null;
}

/// The editable hitbox for the attack frame this fighter is showing, in world
/// space.
export function attackBox(attacker, attackKey) {
  const char = characterStore.get(attacker.kind);
  const shape = attackFrameShape(char, attacker, attackKey);
  if (!shape) return placeBox(attacker, char.shapes.baseHurtbox);
  return placeBox(attacker, shape.hitbox);
}

/// The fighter's current hurtbox. Attack states use the hurtbox of the attack
/// frame on screen while movement, jumps and hurt states use the default body
/// hurtbox.
export function hurtBox(fighter) {
  const char = characterStore.get(fighter.kind);
  const attackKey = attackKeyForFighter(fighter);
  let rect = char.shapes.baseHurtbox;
  if (attackKey) {
    const shape = attackFrameShape(char, fighter, attackKey);
    if (shape) rect = shape.hurtbox;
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
