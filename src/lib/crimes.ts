import type { CrimeDef } from "@/lib/types";

export const CRIMES: CrimeDef[] = [
  {
    id: "fake-busy",
    tier: 1,
    nerveCost: 2,
    successChance: 88,
    cashMin: 12,
    cashMax: 28,
    xp: 8,
    jailChance: 0,
    jailMs: 0,
    failLife: 2,
  },
  {
    id: "fake-sick-leave",
    tier: 2,
    nerveCost: 3,
    successChance: 70,
    cashMin: 30,
    cashMax: 55,
    xp: 16,
    jailChance: 18,
    jailMs: 4 * 60 * 1000,
    failLife: 6,
  },
  {
    id: "forward-confidential",
    tier: 3,
    nerveCost: 5,
    successChance: 52,
    cashMin: 70,
    cashMax: 120,
    xp: 28,
    jailChance: 42,
    jailMs: 7 * 60 * 1000,
    failLife: 10,
  },
  {
    id: "reply-all-roast",
    tier: 4,
    nerveCost: 8,
    successChance: 34,
    cashMin: 140,
    cashMax: 240,
    xp: 48,
    jailChance: 72,
    jailMs: 12 * 60 * 1000,
    failLife: 16,
  },
];

export function getCrime(id: string): CrimeDef | undefined {
  return CRIMES.find((crime) => crime.id === id);
}
