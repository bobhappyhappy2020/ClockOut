import { readLog } from "@/i18n/legacy-log";
import type { Message } from "@/i18n/message";
import { malaysiaClock } from "@/lib/game-day";
import { isDrink } from "@/lib/items";
import type { Item } from "@/lib/types";

/** What a player's memos add up to, by name. Only what no other column remembers. */
export type Counts = Partial<Record<string, number>>;

/** One entry of `group_memos` in the database. */
export type MemoGroup = { memo: string; times: number; minutes: number[] };

const MINUTE_MS = 60_000;

/** Leaving between these two beats the rush. In minutes since midnight, Malaysia time. */
export const EARLY_TRAIN = { from: 17 * 60 + 50, until: 18 * 60 };

function catchesEarlyTrain(at: number): boolean {
  const clock = malaysiaClock(at);
  const minute = clock.getUTCHours() * 60 + clock.getUTCMinutes();
  return minute >= EARLY_TRAIN.from && minute < EARLY_TRAIN.until;
}

/**
 * Adds one memo to `counts`, or `times` equal ones. New actions and old memos
 * both come through here, so they can never be counted differently. `at` is
 * when they were written. Only the time of day matters.
 */
export function countMemo(
  counts: Counts,
  memo: Message,
  items: Item[],
  at: number[],
  times = 1,
): void {
  const add = (name: string) => {
    counts[name] = (counts[name] ?? 0) + times;
  };
  for (const { key, refs } of [memo, ...(memo.more ?? [])]) {
    const crime =
      key.match(/^crime\.(.+)\.success$/)?.[1] ??
      (key === "log.crime.success" ? (refs?.crime?.split(".")[1] ?? "unknown") : null);
    if (crime) {
      add("slack");
      add(`crime.${crime}`);
      if (crime === "sneak-out" && at.some(catchesEarlyTrain)) add("earlyTrain");
      continue;
    }
    switch (key) {
      case "log.break":
      case "log.breakTaken":
        add("breaks");
        break;
      case "log.boss.win":
        add("wins");
        break;
      case "log.boss.lose":
      case "log.crime.burnout":
        add("wards");
        break;
      case "log.crime.detained":
      case "log.crime.pip":
        add("detentions");
        break;
      case "log.gear.detention":
        add("detentions");
        add("ownDetentions");
        break;
      case "log.escape.hospital":
        add("clinic");
        break;
      case "log.item.use": {
        const item = items.find(({ slug }) => refs?.item === `item.${slug}.name`);
        if (!item) break;
        if (isDrink(item)) add("drinks");
        if (item.clears_hospital) add("clinic");
        if (item.effects.refill_hours) add("weekendPasses");
      }
    }
  }
}

/** Counts every memo the player already has. */
export function countGroups(groups: MemoGroup[], items: Item[]): Counts {
  const counts: Counts = {};
  for (const { memo, times, minutes } of groups) {
    const message = readLog(memo);
    if (message) countMemo(counts, message, items, minutes.map((minute) => minute * MINUTE_MS), times);
  }
  return counts;
}
