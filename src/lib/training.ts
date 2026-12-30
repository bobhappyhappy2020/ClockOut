import type { Message } from "@/i18n/message";
import { TRAIN_COST, TRAIN_HAPPY } from "@/lib/costs";
import { clamp, spendBar } from "@/lib/regen";
import type { ActionEffects, Profile, TrainStat } from "@/lib/types";

const TRAIN_STATS: readonly unknown[] = [
  "strength",
  "defense",
  "speed",
  "dexterity",
] satisfies TrainStat[];

export function isTrainStat(value: unknown): value is TrainStat {
  return TRAIN_STATS.includes(value);
}

function isSessionCount(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) >= 1;
}

/** Coffee is the only limit. Training with an empty Happy bar still works, for the smallest gains. */
export function maxSessions(energy: number): number {
  return Math.floor(energy / TRAIN_COST);
}

/** What the player typed, or null when it is not a number of sessions. */
export function readSessionCount(text: string): number | null {
  // Chinese keyboards can type full-width digits.
  const plain = text.normalize("NFKC").trim();
  const count = /^\d+$/.test(plain) ? Number(plain) : null;
  return isSessionCount(count) ? count : null;
}

/**
 * Runs every session in order on `profile`, each starting from the Happy the
 * one before it left, exactly as separate clicks would. Changes nothing when it
 * refuses, and never runs fewer sessions than asked. `roll` gives 0 or 1.
 */
export function planTraining(
  profile: Profile,
  stat: TrainStat,
  count: unknown,
  now: number,
  roll: () => number,
):
  | { refused: Message; over?: boolean }
  | { message: Message; effects: Pick<ActionEffects, "stat"> } {
  if (!isSessionCount(count)) return { refused: { key: "err.trainCount" } };
  if (count > maxSessions(profile.energy)) {
    return {
      refused: {
        key: "err.energy",
        params: { count, need: count * TRAIN_COST, have: profile.energy },
      },
      over: true,
    };
  }

  const before = { ...profile };
  for (let session = 0; session < count; session += 1) {
    const morale = profile.happy_max > 0 ? profile.happy / profile.happy_max : 0;
    profile[stat] += Math.max(1, Math.round(1 + morale * 2 + roll()));
    spendBar(profile, "energy", TRAIN_COST, now);
    profile.happy = clamp(profile.happy - TRAIN_HAPPY, 0, profile.happy_max);
  }

  const gain = profile[stat] - before[stat];
  return {
    message: {
      key: "log.trained",
      params: {
        count,
        gain,
        coffee: before.energy - profile.energy,
        happy: before.happy - profile.happy,
      },
      refs: { stat: `stat.${stat}` },
    },
    effects: { stat: { name: stat, gain } },
  };
}
