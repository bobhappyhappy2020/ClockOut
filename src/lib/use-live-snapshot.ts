"use client";

import { useEffect, useMemo, useState } from "react";
import { ENERGY_REGEN_MS, LIFE_REGEN_MS, NERVE_REGEN_MS, applyRegen } from "@/lib/regen";
import type { GameSnapshot } from "@/lib/types";

export type LiveSnapshot = GameSnapshot & {
  /** The server's time, still running. */
  now: number;
  /** Time until the next point, or 0 when the bar is full. */
  nextEnergyMs: number;
  nextNerveMs: number;
  nextLifeMs: number;
};

function untilNextPoint(updatedAt: string, intervalMs: number, now: number): number {
  const last = Date.parse(updatedAt);
  if (!Number.isFinite(last)) return intervalMs;
  return Math.min(intervalMs, Math.max(0, last + intervalMs - now));
}

/**
 * Runs the server's own regen rules forward between requests, so bars refill,
 * countdowns tick and buttons unlock without a reload. Display only: every
 * action is still decided from the stored profile on the server.
 */
export function useLiveSnapshot(snapshot: GameSnapshot): LiveSnapshot {
  const [clock, setClock] = useState({ snapshot, elapsed: 0 });

  useEffect(() => {
    const started = Date.now();
    const tick = () => setClock({ snapshot, elapsed: Math.max(0, Date.now() - started) });
    const timer = window.setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [snapshot]);

  const elapsed = clock.snapshot === snapshot ? clock.elapsed : 0;

  return useMemo(() => {
    const now = snapshot.serverNow + elapsed;
    const { profile, jailActive, hospitalActive, jailRemainingMs, hospitalRemainingMs } =
      applyRegen(snapshot.profile, now);
    return {
      ...snapshot,
      now,
      profile,
      jailActive,
      hospitalActive,
      jailRemainingMs,
      hospitalRemainingMs,
      bathroomRemainingMs: Math.max(0, snapshot.bathroomRemainingMs - elapsed),
      nextEnergyMs:
        profile.energy < profile.energy_max
          ? untilNextPoint(profile.energy_updated_at, ENERGY_REGEN_MS, now)
          : 0,
      nextNerveMs:
        profile.nerve < profile.nerve_max
          ? untilNextPoint(profile.nerve_updated_at, NERVE_REGEN_MS, now)
          : 0,
      nextLifeMs:
        profile.life < profile.life_max
          ? untilNextPoint(profile.life_updated_at, LIFE_REGEN_MS, now)
          : 0,
    };
  }, [snapshot, elapsed]);
}
