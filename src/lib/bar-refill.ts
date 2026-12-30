import {
  ENERGY_REGEN_MS,
  FAST_REFILL,
  LIFE_REGEN_MS,
  NERVE_REGEN_MS,
  type RegeneratingProfile,
  fastRefill,
  refillMoment,
} from "@/lib/regen";

export type BarId = "energy" | "nerve" | "happy" | "life";

export type BarRefill =
  /** Nothing is added over time. Only items and actions raise it. */
  | { state: "manual"; full: boolean }
  | { state: "full"; points: number; everyMs: number }
  /** The Burnout Ward holds the bar still, then fills it when the stay ends. */
  | { state: "paused"; fullAt: number }
  | { state: "filling"; points: number; nextMs: number; fullAt: number };

/** What `applyRegen` adds, and how often. The tests check the two against each other. */
const RATES = {
  energy: { points: 1, everyMs: ENERGY_REGEN_MS },
  nerve: { points: 1, everyMs: NERVE_REGEN_MS },
  life: { points: 1, everyMs: LIFE_REGEN_MS },
};

/** Describes one bar of a profile that `applyRegen` has already brought up to `now`. */
export function barRefill(profile: RegeneratingProfile, bar: BarId, now: number): BarRefill {
  const missing = profile[`${bar}_max`] - profile[bar];
  if (bar === "happy") return { state: "manual", full: missing <= 0 };

  const { points, everyMs } = RATES[bar];
  const fast = fastRefill(profile, bar);
  if (missing <= 0) {
    const faster = fast !== null && fast.from <= now && now < fast.until;
    return { state: "full", points, everyMs: faster ? everyMs / FAST_REFILL : everyMs };
  }

  const wardEnds = Date.parse(profile.hospital_until ?? "");
  if (bar === "life" && wardEnds > now) return { state: "paused", fullAt: wardEnds };

  const saved = Date.parse(profile[`${bar}_updated_at`]);
  const last = Number.isFinite(saved) ? Math.min(now, saved) : now;
  return {
    state: "filling",
    points: Math.min(points, missing),
    nextMs: Math.max(0, refillMoment(last, everyMs, fast) - now),
    fullAt: Math.max(now, refillMoment(last, Math.ceil(missing / points) * everyMs, fast)),
  };
}
