import type { ActionEffects, Profile } from "@/lib/types";

const COUNTERS = ["cash", "xp", "energy", "nerve", "happy", "life"] as const;

/** Compares the profile before and after an action so the client can animate it. */
export function profileEffects(before: Profile, after: Profile): ActionEffects {
  const effects: ActionEffects = {};
  for (const field of COUNTERS) {
    const change = after[field] - before[field];
    if (change !== 0) effects[field] = change;
  }
  if (after.level > before.level) {
    effects.levelUp = {
      level: after.level,
      energy: after.energy_max - before.energy_max,
      nerve: after.nerve_max - before.nerve_max,
      happy: after.happy_max - before.happy_max,
      life: after.life_max - before.life_max,
    };
  }
  if (after.jail_until && !before.jail_until) effects.jailed = true;
  if (after.hospital_until && !before.hospital_until) effects.hospitalized = true;
  if (
    (before.jail_until && !after.jail_until) ||
    (before.hospital_until && !after.hospital_until)
  ) {
    effects.freed = true;
  }
  return effects;
}
