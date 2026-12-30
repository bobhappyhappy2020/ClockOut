export const ENERGY_REGEN_MS = 2 * 60 * 1000;
export const NERVE_REGEN_MS = 5 * 60 * 1000;
/**
 * About 10 points an hour. That outpaces Low and Mid Level crimes, but not High
 * Level ones, so chaining those without training ends in the Burnout Ward.
 */
export const LIFE_REGEN_MS = 6 * 60 * 1000;
export const HOSPITAL_MS = 8 * 60 * 1000;
export const BATHROOM_COOLDOWN_MS = 60 * 1000;
export const XP_PER_LEVEL = 80;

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
  const ticks = Math.floor((now - last) / intervalMs);
  profile[bar] = Math.min(max, profile[bar] + ticks);
  profile[`${bar}_updated_at`] = new Date(last + ticks * intervalMs).toISOString();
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

export function xpForLevel(level: number): number {
  return Math.max(0, (level - 1) * XP_PER_LEVEL);
}

export function levelFromXp(xp: number): number {
  return 1 + Math.floor(Math.max(0, xp) / XP_PER_LEVEL);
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
