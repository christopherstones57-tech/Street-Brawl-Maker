// What the enemies have learnt about the player. Every attack, jump, grab
// and throw the player starts is remembered (and saved on the device), so
// enemies can tell which moves the player keeps repeating and how predictable
// the player is. They use that memory to dodge the player's favourite attacks
// more reliably, punish recovery windows, and fire their own specials sooner.
//
// The memory is deliberately small and bounded: the recent action list drives
// quick adaptation within a fight, while the lifetime counts keep a slower
// picture of the player's habits across runs.

const STORAGE_KEY = 'street-brawl-maker.player-memory.v1';
const ACTION_KINDS = ['punch', 'kick', 'flyingKick', 'special', 'grab', 'throw', 'jump'];
const ATTACK_KINDS = ['punch', 'kick', 'flyingKick', 'special'];
const RECENT_MAX = 14;
const MAX_OBSERVATIONS = 6000;

function emptyMemory() {
  return {
    counts: {},
    recent: [],
    lastAction: null,
    streak: 0,
    hits: {},
    misses: {},
    observations: 0
  };
}

function clamp01(value) {
  return Math.max(0, Math.min(1, value));
}

let memory = emptyMemory();

function load() {
  if (typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object') return;
    const next = emptyMemory();
    for (const kind of ACTION_KINDS) {
      next.counts[kind] = Math.max(0, Math.floor(Number(data.counts && data.counts[kind]) || 0));
      next.hits[kind] = Math.max(0, Math.floor(Number(data.hits && data.hits[kind]) || 0));
      next.misses[kind] = Math.max(0, Math.floor(Number(data.misses && data.misses[kind]) || 0));
    }
    next.recent = Array.isArray(data.recent)
      ? data.recent.filter((kind) => ACTION_KINDS.includes(kind)).slice(-RECENT_MAX)
      : [];
    next.lastAction = ACTION_KINDS.includes(data.lastAction) ? data.lastAction : null;
    next.streak = Math.max(0, Math.floor(Number(data.streak) || 0));
    next.observations = Math.max(0, Math.floor(Number(data.observations) || 0));
    memory = next;
  } catch {
    // A broken or unavailable memory simply starts fresh.
  }
}

function save() {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(memory));
  } catch {
    // Storage full or unavailable: the memory still works for this session.
  }
}

function trim() {
  if (memory.observations <= MAX_OBSERVATIONS) return;
  for (const kind of ACTION_KINDS) {
    memory.counts[kind] = Math.floor((memory.counts[kind] || 0) / 2);
    memory.hits[kind] = Math.floor((memory.hits[kind] || 0) / 2);
    memory.misses[kind] = Math.floor((memory.misses[kind] || 0) / 2);
  }
  memory.observations = Math.floor(memory.observations / 2);
}

load();

/// Remember that the player started an action (punch, kick, flyingKick,
/// special, grab, throw or jump).
export function rememberPlayerAction(kind) {
  if (!ACTION_KINDS.includes(kind)) return;
  memory.counts[kind] = (memory.counts[kind] || 0) + 1;
  memory.observations += 1;
  if (memory.lastAction === kind) memory.streak += 1;
  else memory.streak = 1;
  memory.lastAction = kind;
  memory.recent.push(kind);
  if (memory.recent.length > RECENT_MAX) memory.recent.shift();
  trim();
  save();
}

/// Remember that the player's latest attack landed on something.
export function rememberPlayerHit(kind) {
  if (!ACTION_KINDS.includes(kind)) return;
  memory.hits[kind] = (memory.hits[kind] || 0) + 1;
  save();
}

/// Remember that the player's latest attack ended without connecting.
export function rememberPlayerMiss(kind) {
  if (!ATTACK_KINDS.includes(kind)) return;
  memory.misses[kind] = (memory.misses[kind] || 0) + 1;
  save();
}

function totalActions() {
  let total = 0;
  for (const kind of ACTION_KINDS) total += memory.counts[kind] || 0;
  return total;
}

/// 0..1: how much the player favours one action, blending lifetime use, the
/// recent run of moves and an unbroken streak of the same move.
export function actionHabit(kind) {
  const total = totalActions();
  if (total === 0) return 0;
  const overall = (memory.counts[kind] || 0) / total;
  const recentCount = memory.recent.filter((k) => k === kind).length;
  const recentShare = memory.recent.length > 0 ? recentCount / memory.recent.length : 0;
  const streakBonus = memory.lastAction === kind ? Math.min(1, memory.streak / 5) : 0;
  return clamp01(0.3 * overall + 0.5 * recentShare + 0.2 * streakBonus);
}

/// 0..1: how predictable the player is right now (one move dominates the
/// recent list and/or the player is repeating it without a break).
export function repeatLevel() {
  if (memory.recent.length < 3) return 0;
  const counts = {};
  let max = 0;
  for (const kind of memory.recent) {
    counts[kind] = (counts[kind] || 0) + 1;
    if (counts[kind] > max) max = counts[kind];
  }
  const share = max / memory.recent.length;
  const streak = Math.min(1, memory.streak / 6);
  return clamp01(Math.max(0, (share - 0.25) / 0.6) * 0.7 + streak * 0.3);
}

/// 0..1: how much the enemies have observed the player overall.
export function learningLevel() {
  return clamp01(memory.observations / 70);
}

/// 0..1: the enemies' current read on the player, combining how long they
/// have watched the player with how repetitive the player is being right now.
export function readSkill() {
  return clamp01(learningLevel() * 0.6 + repeatLevel() * 0.4 + memory.observations / 500);
}

/// The player's most repeated attack right now, or null when the player is
/// mixing moves up too much for one to stand out.
export function favouriteAttack() {
  let best = null;
  let bestValue = 0;
  for (const kind of ATTACK_KINDS) {
    const value = actionHabit(kind);
    if (value > bestValue) {
      bestValue = value;
      best = kind;
    }
  }
  return bestValue >= 0.25 ? best : null;
}

/// Multiplier applied to enemy special cooldowns: enemies fire their specials
/// more often in general, and more often still against a predictable player.
export function specialCooldownMul() {
  return Math.max(0.35, 0.75 - 0.4 * readSkill());
}

/// How quickly enemies recover after a dodge and set up their next attack:
/// 0..1, rising as they learn the player.
export function counterReadiness() {
  return readSkill();
}

/// A snapshot for debugging and tests.
export function playerMemorySnapshot() {
  return {
    counts: { ...memory.counts },
    recent: [...memory.recent],
    lastAction: memory.lastAction,
    streak: memory.streak,
    hits: { ...memory.hits },
    misses: { ...memory.misses },
    observations: memory.observations
  };
}
