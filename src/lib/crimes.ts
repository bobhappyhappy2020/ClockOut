import type { CrimeDef, CrimeTier, Profile } from "@/lib/types";

const MINUTE = 60 * 1000;

export const CRIME_TIERS: readonly CrimeTier[] = ["low", "mid", "high"];

/** In unlock order, which is also the order of rising risk. */
export const CRIMES = [
  {
    id: "poop-break",
    tier: "low",
    minLevel: 1,
    nerveCost: 1,
    successChance: 92,
    cashMin: 6,
    cashMax: 13,
    xp: 4,
    failLife: 1,
    jailChance: 5,
    jailMs: 1 * MINUTE,
  },
  {
    id: "fake-busy",
    tier: "low",
    minLevel: 1,
    nerveCost: 2,
    successChance: 88,
    cashMin: 12,
    cashMax: 28,
    xp: 8,
    failLife: 2,
    jailChance: 5,
    jailMs: 1 * MINUTE,
  },
  {
    id: "pantry-raid",
    tier: "low",
    minLevel: 2,
    nerveCost: 3,
    successChance: 80,
    cashMin: 24,
    cashMax: 44,
    xp: 14,
    failLife: 4,
    jailChance: 10,
    jailMs: 2 * MINUTE,
  },
  {
    id: "print-personal",
    tier: "mid",
    minLevel: 3,
    nerveCost: 3,
    successChance: 72,
    cashMin: 30,
    cashMax: 52,
    xp: 15,
    failLife: 5,
    jailChance: 15,
    jailMs: 3 * MINUTE,
  },
  {
    id: "forget-cc",
    tier: "mid",
    minLevel: 4,
    nerveCost: 4,
    successChance: 66,
    cashMin: 46,
    cashMax: 74,
    xp: 21,
    failLife: 7,
    jailChance: 22,
    jailMs: 4 * MINUTE,
  },
  {
    id: "sneak-out",
    tier: "mid",
    minLevel: 5,
    nerveCost: 5,
    successChance: 62,
    cashMin: 60,
    cashMax: 96,
    xp: 26,
    failLife: 8,
    jailChance: 28,
    jailMs: 5 * MINUTE,
  },
  {
    id: "fake-lunch",
    tier: "mid",
    minLevel: 6,
    nerveCost: 6,
    successChance: 56,
    cashMin: 82,
    cashMax: 128,
    xp: 32,
    failLife: 10,
    jailChance: 36,
    jailMs: 6 * MINUTE,
  },
  {
    id: "shift-blame",
    tier: "high",
    minLevel: 8,
    nerveCost: 8,
    successChance: 48,
    cashMin: 122,
    cashMax: 190,
    xp: 44,
    failLife: 14,
    jailChance: 48,
    jailMs: 8 * MINUTE,
  },
  {
    id: "leak-salaries",
    tier: "high",
    minLevel: 10,
    nerveCost: 10,
    successChance: 40,
    cashMin: 170,
    cashMax: 260,
    xp: 56,
    failLife: 17,
    jailChance: 60,
    jailMs: 10 * MINUTE,
  },
  {
    id: "drop-production",
    tier: "high",
    minLevel: 12,
    nerveCost: 12,
    successChance: 32,
    cashMin: 220,
    cashMax: 344,
    xp: 72,
    failLife: 20,
    jailChance: 75,
    jailMs: 15 * MINUTE,
  },
] as const satisfies readonly CrimeDef[];

export type Crime = (typeof CRIMES)[number];

export function getCrime(id: string): Crime | undefined {
  return CRIMES.find((crime) => crime.id === id);
}

/** The chance the server really rolls against, in percent. */
export function crimeChance(
  crime: CrimeDef,
  { dexterity, nerve_max }: Pick<Profile, "dexterity" | "nerve_max">,
): number {
  const bonus = Math.floor(dexterity / 8) + Math.floor(nerve_max / 10);
  return Math.min(95, Math.max(12, crime.successChance + bonus));
}
