export const ENERGY_REGEN_MS = 2 * 60 * 1000;
export const NERVE_REGEN_MS = 5 * 60 * 1000;
/**
 * About 10 points an hour. That outpaces the two safe crimes, but not the two
 * risky ones, so chaining risky crimes still ends in the Burnout Ward.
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

export type RegenResult<T extends RegeneratingProfile> = {
  profile: T;
  changed: boolean;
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

function applyBarRegen(
  current: number,
  max: number,
  updatedAt: string,
  intervalMs: number,
  now: number,
): { value: number; updatedAt: string; changed: boolean } {
  if (current >= max) {
    const stamp = new Date(now).toISOString();
    return {
      value: max,
      updatedAt: current > max ? stamp : updatedAt,
      changed: current !== max,
    };
  }

  const last = parseTime(updatedAt, now);
  if (last > now) {
    // Spending no longer resets the stamp, so one from the future would freeze the bar.
    return { value: current, updatedAt: new Date(now).toISOString(), changed: true };
  }
  const elapsed = now - last;
  const ticks = Math.floor(elapsed / intervalMs);
  if (ticks <= 0) {
    return { value: current, updatedAt, changed: false };
  }

  const next = Math.min(max, current + ticks);
  const leftover = elapsed - ticks * intervalMs;
  const nextStamp = new Date(now - leftover).toISOString();
  return { value: next, updatedAt: nextStamp, changed: next !== current };
}

/**
 * Takes points off a bar that `applyRegen` has already brought up to `now`.
 * The refill timer starts when a full bar is first spent. After that it keeps
 * running, so the part of the interval already waited is never lost.
 */
export function spendBar(
  profile: RegeneratingProfile,
  bar: "energy" | "nerve" | "life",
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

export function applyRegen<T extends RegeneratingProfile>(
  profile: T,
  now = Date.now(),
): RegenResult<T> {
  const next = { ...profile };
  let changed = false;

  const hospitalUntil = parseTime(profile.hospital_until, 0);
  const jailUntil = parseTime(profile.jail_until, 0);
  let hospitalActive = Boolean(profile.hospital_until) && hospitalUntil > now;
  let jailActive = Boolean(profile.jail_until) && jailUntil > now;

  if (profile.hospital_until && hospitalUntil <= now) {
    next.hospital_until = null;
    next.life = next.life_max;
    hospitalActive = false;
    changed = true;
  }

  if (profile.jail_until && jailUntil <= now) {
    next.jail_until = null;
    jailActive = false;
    changed = true;
  }

  const energy = applyBarRegen(
    next.energy,
    next.energy_max,
    next.energy_updated_at,
    ENERGY_REGEN_MS,
    now,
  );
  if (energy.changed) {
    next.energy = energy.value;
    next.energy_updated_at = energy.updatedAt;
    changed = true;
  }

  const nerve = applyBarRegen(
    next.nerve,
    next.nerve_max,
    next.nerve_updated_at,
    NERVE_REGEN_MS,
    now,
  );
  if (nerve.changed) {
    next.nerve = nerve.value;
    next.nerve_updated_at = nerve.updatedAt;
    changed = true;
  }

  if (next.happy > next.happy_max) {
    next.happy = next.happy_max;
    changed = true;
  }
  // The ward's own countdown handles recovery while it is running.
  if (!hospitalActive) {
    const life = applyBarRegen(
      next.life,
      next.life_max,
      next.life_updated_at,
      LIFE_REGEN_MS,
      now,
    );
    if (life.changed) {
      next.life = life.value;
      next.life_updated_at = life.updatedAt;
      changed = true;
    }
  }

  return {
    profile: next,
    changed,
    jailActive,
    hospitalActive,
    jailRemainingMs: jailActive ? Math.max(0, jailUntil - now) : 0,
    hospitalRemainingMs: hospitalActive ? Math.max(0, hospitalUntil - now) : 0,
  };
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
