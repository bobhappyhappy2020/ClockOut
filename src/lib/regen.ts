import type { Boosts } from "@/lib/types";

export const ENERGY_REGEN_MS = 2 * 60 * 1000;
export const NERVE_REGEN_MS = 5 * 60 * 1000;
/**
 * About 10 points an hour. That outpaces Low and Mid Level crimes, but not High
 * Level ones, so chaining those without training ends in the Burnout Ward.
 */
export const LIFE_REGEN_MS = 6 * 60 * 1000;
export const HOSPITAL_MS = 8 * 60 * 1000;
export const BATHROOM_COOLDOWN_MS = 4 * 60 * 60 * 1000;
export const BATHROOM_HAPPY = 20;
/** How many times as fast Coffee and Mental Health refill while `boosts.refill` runs. */
export const FAST_REFILL = 2;

export type RegeneratingProfile = {
  energy: number;
  energy_max: number;
  nerve: number;
  nerve_max: number;
  happy: number;
  happy_max: number;
  life: number;
  life_max: number;
  energy_updated_at: string;
  nerve_updated_at: string;
  life_updated_at: string;
  jail_until: string | null;
  hospital_until: string | null;
  boosts?: Boosts;
};

type RegenBar = "energy" | "nerve" | "life";

export type RegenResult<T extends RegeneratingProfile> = {
  profile: T;
  jailActive: boolean;
  hospitalActive: boolean;
  jailRemainingMs: number;
  hospitalRemainingMs: number;
};

function parseTime(value: string | null | undefined, fallback: number): number {
  if (!value) return fallback;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : fallback;
}

/** When this bar refills faster. Nothing speeds up Audacity. */
export function fastRefill(
  { boosts }: RegeneratingProfile,
  bar: RegenBar,
): { from: number; until: number } | null {
  if (!boosts?.refill || bar === "nerve") return null;
  return { from: Date.parse(boosts.refill.from), until: Date.parse(boosts.refill.until) };
}

/** Refill time between two moments. Time in the fast window counts more than once. */
function refillTime(from: number, to: number, fast: ReturnType<typeof fastRefill>): number {
  const inside = fast ? Math.max(0, Math.min(to, fast.until) - Math.max(from, fast.from)) : 0;
  return to - from + inside * (FAST_REFILL - 1);
}

/** The moment when `amount` of refill time has gone by since `start`. */
export function refillMoment(
  start: number,
  amount: number,
  fast: ReturnType<typeof fastRefill>,
): number {
  if (!fast || start >= fast.until) return start + amount;
  const before = Math.max(0, fast.from - start);
  if (amount <= before) return start + amount;
  const enters = start + before;
  const inside = (amount - before) / FAST_REFILL;
  if (enters + inside <= fast.until) return enters + inside;
  return fast.until + amount - refillTime(start, fast.until, fast);
}

function regenBar(
  profile: RegeneratingProfile,
  bar: RegenBar,
  intervalMs: number,
  now: number,
): void {
  const max = profile[`${bar}_max`];
  if (profile[bar] >= max) {
    profile[bar] = max;
    return;
  }

  // A stamp from the future counts as now. Spending does not reset the stamp,
  // so without this it would freeze the bar.
  const last = Math.min(now, parseTime(profile[`${bar}_updated_at`], now));
  const fast = fastRefill(profile, bar);
  const ticks = Math.floor(refillTime(last, now, fast) / intervalMs);
  profile[bar] = Math.min(max, profile[bar] + ticks);
  profile[`${bar}_updated_at`] = new Date(refillMoment(last, ticks * intervalMs, fast)).toISOString();
}

/**
 * Takes points off a bar that `applyRegen` has already brought up to `now`.
 * The refill timer starts when a full bar is first spent. After that it keeps
 * running, so the part of the interval already waited is never lost.
 */
export function spendBar(
  profile: RegeneratingProfile,
  bar: RegenBar,
  amount: number,
  now: number,
): void {
  if (amount <= 0) return;
  if (profile[bar] >= profile[`${bar}_max`]) {
    profile[`${bar}_updated_at`] = new Date(now).toISOString();
  }
  profile[bar] = Math.max(0, profile[bar] - amount);
}

/** Fills the Audacity bar from `boosts.nerve`. Call it once an action is over, level-up included. */
export function topUpNerve(profile: RegeneratingProfile, now: number): void {
  const extra = profile.boosts?.nerve;
  if (!extra || !(Date.parse(extra.until) > now)) return;
  const points = Math.min(extra.left, profile.nerve_max - profile.nerve);
  if (points <= 0) return;
  profile.nerve += points;
  profile.boosts = { ...profile.boosts, nerve: { ...extra, left: extra.left - points } };
}

const XP_STEP = 80;

/** Each level costs 80 XP more than the one before, so a full refill never pays for the next. */
export function xpToNextLevel(level: number): number {
  return level * XP_STEP;
}

/** Total XP at the start of a level. */
export function xpForLevel(level: number): number {
  return (XP_STEP / 2) * level * (level - 1);
}

export function levelFromXp(xp: number): number {
  const level = Math.floor((1 + Math.sqrt(1 + (8 * Math.max(0, xp)) / XP_STEP)) / 2);
  // The square root can round across a threshold when the total is huge.
  if (xpForLevel(level) > xp) return Math.max(1, level - 1);
  return xpForLevel(level + 1) <= xp ? level + 1 : level;
}

/** 1: every level cost 80 XP. 2: `xpToNextLevel`. New rows start at 1 with 0 XP, equal on both. */
export const XP_CURVE = 2;

/**
 * Moves XP saved on the flat curve to the current one, at the same level and the
 * same progress through it. The next save stores the new total and `xp_curve`
 * together, so it can only happen once.
 */
export function toCurrentCurve<T extends { xp: number; level: number; xp_curve: number }>(
  profile: T,
): T {
  if (profile.xp_curve >= XP_CURVE) return profile;
  const level = Math.max(profile.level, 1 + Math.floor(profile.xp / XP_STEP));
  const into = Math.max(0, profile.xp - (level - 1) * XP_STEP);
  return { ...profile, xp: xpForLevel(level) + into * level, xp_curve: XP_CURVE };
}

/**
 * Raises the level to match the XP and fills all four bars to their new maximum.
 * Returns how many levels were gained. Lockouts are left alone, and so are the
 * refill timers: `spendBar` starts them when a full bar is next spent.
 */
export function applyLevelUps(profile: RegeneratingProfile & { xp: number; level: number }): number {
  const gained = levelFromXp(profile.xp) - profile.level;
  if (gained <= 0) return 0;
  profile.level += gained;
  profile.energy = profile.energy_max += gained * 5;
  profile.nerve = profile.nerve_max += gained;
  profile.happy = profile.happy_max += gained * 2;
  profile.life = profile.life_max += gained * 5;
  return gained;
}

export function applyRegen<T extends RegeneratingProfile>(
  profile: T,
  now = Date.now(),
): RegenResult<T> {
  const next = { ...profile };

  const hospitalUntil = parseTime(profile.hospital_until, 0);
  const jailUntil = parseTime(profile.jail_until, 0);
  let hospitalActive = Boolean(profile.hospital_until) && hospitalUntil > now;
  let jailActive = Boolean(profile.jail_until) && jailUntil > now;

  if (profile.hospital_until && hospitalUntil <= now) {
    next.hospital_until = null;
    next.life = next.life_max;
    hospitalActive = false;
  }

  if (profile.jail_until && jailUntil <= now) {
    next.jail_until = null;
    jailActive = false;
  }

  regenBar(next, "energy", ENERGY_REGEN_MS, now);
  regenBar(next, "nerve", NERVE_REGEN_MS, now);
  // The ward's own countdown handles recovery while it is running.
  if (!hospitalActive) regenBar(next, "life", LIFE_REGEN_MS, now);
  next.happy = Math.min(next.happy, next.happy_max);

  return {
    profile: next,
    jailActive,
    hospitalActive,
    jailRemainingMs: jailActive ? Math.max(0, jailUntil - now) : 0,
    hospitalRemainingMs: hospitalActive ? Math.max(0, hospitalUntil - now) : 0,
  };
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
