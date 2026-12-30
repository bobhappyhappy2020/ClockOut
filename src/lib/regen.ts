export const ENERGY_REGEN_MS = 2 * 60 * 1000;
export const NERVE_REGEN_MS = 5 * 60 * 1000;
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
  const elapsed = Math.max(0, now - last);
  const ticks = Math.floor(elapsed / intervalMs);
  if (ticks <= 0) {
    return { value: current, updatedAt, changed: false };
  }

  const next = Math.min(max, current + ticks);
  const leftover = elapsed - ticks * intervalMs;
  const nextStamp = new Date(now - leftover).toISOString();
  return { value: next, updatedAt: nextStamp, changed: next !== current };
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
  if (next.life > next.life_max) {
    next.life = next.life_max;
    changed = true;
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
