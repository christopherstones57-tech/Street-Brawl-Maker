// Built-in enemy and boss roster. Each entry names a character in the
// character store (its art is painted in src/art/characterArt.js) and carries
// the combat numbers that make it feel different from the rest of the roster:
// nineteen street enemies from a first punk to the Viper, plus five bosses and
// the boss punk that leads a boss wave.

export const PLAYER_ID = 'player';
export const DEFAULT_ENEMY_ID = 'enemy';
export const BOSS_PUNK_ID = 'boss-punk';

function enemyDef(id, name, tier, extra = {}) {
  return {
    id,
    name,
    role: 'enemy',
    tier,
    boss: false,
    maxHealth: Math.round(40 + tier * 2.4),
    speed: 92 + tier * 0.8,
    depthSpeed: 72 + tier * 0.4,
    retreatSpeed: 148 + tier * 1.2,
    retreatDepthSpeed: 118,
    retreatMin: 560,
    retreatMax: 900,
    attackRangeX: 54 + Math.min(5, tier * 0.35),
    attackLaneRange: 18,
    attackCooldownMin: 580 - Math.min(115, tier * 7),
    attackCooldownMax: 1080 - Math.min(170, tier * 10),
    damageMul: 1 + tier * 0.024,
    knockbackMul: 1 + tier * 0.016,
    attackDurationMul: 1,
    scaleMul: 1,
    scoreMul: 1 + tier * 0.045,
    ...extra
  };
}

function bossDef(id, name, extra = {}) {
  return enemyDef(id, name, 16, {
    role: 'boss',
    boss: true,
    maxHealth: 130,
    speed: 84,
    depthSpeed: 78,
    retreatSpeed: 170,
    retreatDepthSpeed: 130,
    attackRangeX: 64,
    attackCooldownMin: 560,
    attackCooldownMax: 980,
    damageMul: 1.6,
    knockbackMul: 1.45,
    attackDurationMul: 1.18,
    scaleMul: 1.28,
    scoreMul: 5,
    ...extra
  });
}

export const BUILTIN_ENEMIES = [
  enemyDef('enemy', 'PUNK', 1),
  enemyDef('enemy-skater', 'SKATER', 2),
  enemyDef('enemy-dancer', 'DANCER', 3),
  enemyDef('enemy-biker', 'BIKER', 4),
  enemyDef('enemy-thug', 'THUG', 5),
  enemyDef('enemy-guard', 'GUARD', 6),
  enemyDef('enemy-gangster', 'GANGSTER', 7),
  enemyDef('enemy-boxer', 'BOXER', 8),
  enemyDef('enemy-soldier', 'SOLDIER', 9),
  enemyDef('enemy-punkette', 'PUNKETTE', 10),
  enemyDef('enemy-ninja', 'NINJA', 11),
  enemyDef('enemy-cyborg', 'CYBORG', 12),
  enemyDef('enemy-warden', 'WARDEN', 13),
  enemyDef('enemy-baller', 'BALLER', 14),
  enemyDef('enemy-bruiser', 'BRUISER', 15),
  enemyDef('enemy-rival', 'RIVAL', 16),
  enemyDef('enemy-foreman', 'FOREMAN', 17),
  enemyDef('enemy-neon', 'NEON', 18),
  enemyDef('enemy-vip', 'VIPER', 19)
];

export const BUILTIN_BOSSES = [
  bossDef('boss-titan', 'KING TITAN', {
    maxHealth: 120,
    speed: 82,
    scaleMul: 1.3,
    damageMul: 1.55,
    specialMoves: ['slam']
  }),
  bossDef('boss-viper', 'MADAM VIPER', {
    maxHealth: 130,
    speed: 98,
    scaleMul: 1.22,
    damageMul: 1.62,
    specialMoves: ['dash']
  }),
  bossDef('boss-ironjaw', 'IRON JAW', {
    maxHealth: 145,
    speed: 80,
    scaleMul: 1.31,
    damageMul: 1.7,
    knockbackMul: 1.55,
    specialMoves: ['slam']
  }),
  bossDef('boss-wolf', 'NIGHT WOLF', {
    maxHealth: 135,
    speed: 100,
    scaleMul: 1.24,
    damageMul: 1.75,
    attackCooldownMin: 460,
    attackCooldownMax: 860,
    specialMoves: ['dash']
  }),
  bossDef('boss-chaos', 'GENERAL CHAOS', {
    maxHealth: 160,
    speed: 86,
    scaleMul: 1.35,
    damageMul: 1.85,
    knockbackMul: 1.6,
    specialMoves: ['slam', 'dash']
  })
];

// The boss punk spawned by a boss wave: a larger, tougher punk with more
// health and heavier punches than the street punks. It is not one of the
// random bosses on the final wave; only a boss wave brings it out.
const BOSS_PUNK_PROFILE = bossDef(BOSS_PUNK_ID, 'BOSS PUNK', {
  maxHealth: 110,
  speed: 90,
  attackRangeX: 60,
  attackCooldownMin: 640,
  attackCooldownMax: 1060,
  damageMul: 1.5,
  knockbackMul: 1.35,
  attackDurationMul: 1.1,
  scaleMul: 1.22,
  scoreMul: 4,
  specialMoves: ['slam']
});

export const BUILTIN_ROSTER = [
  { id: PLAYER_ID, name: 'REX', role: 'player' },
  ...BUILTIN_ENEMIES.map((e) => ({ id: e.id, name: e.name, role: e.role })),
  ...BUILTIN_BOSSES.map((b) => ({ id: b.id, name: b.name, role: b.role })),
  { id: BOSS_PUNK_ID, name: 'BOSS PUNK', role: 'boss' }
];

const PROFILE_BY_ID = new Map();
for (const def of [...BUILTIN_ENEMIES, ...BUILTIN_BOSSES, BOSS_PUNK_PROFILE]) {
  PROFILE_BY_ID.set(def.id, def);
}

const CUSTOM_ENEMY_PROFILE = enemyDef('enemy-custom', 'ENEMY', 12, {
  scoreMul: 1.5
});

export function isBuiltinCharacterId(id) {
  return id === PLAYER_ID || PROFILE_BY_ID.has(id);
}

export function isBossId(id) {
  const profile = PROFILE_BY_ID.get(id);
  return Boolean(profile && profile.boss);
}

/// Combat numbers for any enemy character, built-in or made in the editor.
export function enemyProfile(id) {
  const found = PROFILE_BY_ID.get(id);
  if (found) return found;
  return { ...CUSTOM_ENEMY_PROFILE, id };
}
