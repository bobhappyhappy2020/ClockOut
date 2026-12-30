"use client";

import { useEffect, useMemo, useState } from "react";
import { type BarId, type BarRefill, barRefill } from "@/lib/bar-refill";
import { clearLeftovers } from "@/lib/events";
import { withChanges } from "@/lib/items";
import { applyRegen } from "@/lib/regen";
import type { GameSnapshot } from "@/lib/types";

export type LiveSnapshot = GameSnapshot & {
  /** The server's time, carried forward here. The device's own clock is never shown. */
  now: number;
  refills: Record<BarId, BarRefill>;
};

/**
 * Runs the server's own regen rules forward between requests, so bars refill,
 * countdowns tick and buttons unlock without a reload. Display only: every
 * action is still decided from the stored profile on the server.
 */
export function useLiveSnapshot(snapshot: GameSnapshot): LiveSnapshot {
  const [clock, setClock] = useState({ snapshot, elapsed: 0 });

  useEffect(() => {
    const started = Date.now();
    const steadyStart = performance.now();
    // Date.now() counts the time a device was asleep. performance.now() keeps
    // going when the device's clock is set back.
    const tick = () =>
      setClock({
        snapshot,
        elapsed: Math.max(Date.now() - started, performance.now() - steadyStart),
      });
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
    const { items, inventory } = snapshot;
    const leftovers = clearLeftovers(profile, items, inventory, now);
    return {
      ...snapshot,
      inventory: withChanges(inventory, leftovers.items),
      now,
      profile,
      jailActive,
      hospitalActive,
      jailRemainingMs,
      hospitalRemainingMs,
      bathroomRemainingMs: Math.max(0, snapshot.bathroomRemainingMs - elapsed),
      refills: {
        energy: barRefill(profile, "energy", now),
        nerve: barRefill(profile, "nerve", now),
        happy: barRefill(profile, "happy", now),
        life: barRefill(profile, "life", now),
      },
    };
  }, [snapshot, elapsed]);
}
