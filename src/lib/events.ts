import type { Message, MessageKey } from "@/i18n/message";
import { hasBeaten } from "@/lib/bosses";
import { percent } from "@/lib/fight-rules";
import { dayEnd, gameDay } from "@/lib/game-day";
import { type Loot, bestPiece } from "@/lib/gear";
import { copiesOf, isGear, namedItem, withChanges } from "@/lib/items";
import type { EventTally, InventoryRow, Item, Profile, Rarity } from "@/lib/types";

/** What a box can turn out to hold. `share` is how often, from 0 to 1. */
type BoxOutcome = { share: number } & (
  | { cash: number }
  /** Cash for each level, up to a limit. */
  | { cashPerLevel: number; max: number }
  | { item: string }
  /** Gear the player lacks, from a floor they have beaten. Without any, the next outcome counts. */
  | { gear: Rarity[] }
  /** What Happy drops to. */
  | { happy: number }
);

export type EventDrop = {
  /** An item in the database, or a box. Its text is `item.<slug>.*` and its sprite `<slug>`. */
  slug: string;
  chance: number;
  /** The action whose success can bring it. A boss win when left out. */
  from?: "boss" | "slack";
  /** The most a player gets in a day, and in the whole event. */
  perDay?: number;
  total?: number;
  /** The win that always brings it, counted since the last one. */
  sureBy?: number;
  /** None comes while the player has this many. */
  hold?: number;
  /** How many stay once the event is over. All of them when left out. */
  after?: number;
  /** Makes it a box: opened at once, and never in the inventory. */
  opens?: BoxOutcome[];
};

export type SeasonalEvent = {
  /** Its text is `event.<id>.name` and `event.<id>.blurb`. */
  id: string;
  /**
   * First and last game day, once for every year it runs. An event without a
   * date is off. Events must not overlap, or their bonuses would add up.
   */
  dates: Array<[from: string, until: string]>;
  drops: EventDrop[];
};

/** Every event, with its dates, chances and limits. What the items do is in the database. */
export const EVENTS: SeasonalEvent[] = [
  {
    id: "cny",
    // New Year's Eve to the seventh day. The new year starts on 6 February 2027.
    // Take later years from the official holiday list: calendar libraries can be a day off.
    dates: [["2027-02-05", "2027-02-12"]],
    drops: [
      {
        slug: "red-packet",
        chance: 0.25,
        perDay: 5,
        opens: [
          { share: 0.8, cash: 10 },
          { share: 0.2, item: "rm5-note" },
        ],
      },
      { slug: "bak-kwa", chance: 0.15, perDay: 2 },
      { slug: "auntie-shield", chance: 0.06, total: 1, sureBy: 15, hold: 1 },
    ],
  },
  {
    id: "love",
    dates: [["2027-02-13", "2027-02-15"]],
    drops: [
      { slug: "pantry-chocolate", chance: 0.25, perDay: 2 },
      { slug: "bouquet", chance: 0.2, total: 1, sureBy: 8, after: 0 },
    ],
  },
  {
    id: "april",
    dates: [["2027-04-01", "2027-04-01"]],
    drops: [{ slug: "salary-memo", from: "slack", chance: 1, total: 1, after: 0 }],
  },
  {
    id: "merdeka",
    dates: [["2027-08-28", "2027-09-03"]],
    drops: [
      { slug: "flag-lanyard", chance: 1, total: 1, hold: 1 },
      { slug: "weekend-pass", chance: 0.1, total: 1, sureBy: 10, after: 0 },
    ],
  },
  {
    id: "xmas",
    dates: [["2027-12-18", "2027-12-31"]],
    drops: [
      { slug: "santa-mug", chance: 0.5, perDay: 10, hold: 10, after: 1 },
      {
        slug: "bonus-envelope",
        chance: 0.1,
        perDay: 1,
        total: 5,
        opens: [
          { share: 0.4, happy: 0 },
          { share: 0.15, gear: ["common", "uncommon", "rare", "epic"] },
          { share: 0.45, cashPerLevel: 150, max: 10_000 },
        ],
      },
    ],
  },
];

export type ActiveEvent = SeasonalEvent & {
  from: string;
  /** The first moment after its last day, in epoch milliseconds. */
  ends: number;
};

/** The event that is on at `now`, or null. */
export function activeEvent(now: number): ActiveEvent | null {
  const today = gameDay(now);
  for (const event of EVENTS) {
    for (const [from, until] of event.dates) {
      if (from <= today && today <= until) return { ...event, from, ends: dayEnd(until) };
    }
  }
  return null;
}

/** Whether this item only comes from an event, on its own or in a box. */
export function isEventItem({ slug }: Item): boolean {
  return EVENTS.some(({ drops }) =>
    drops.some(
      (drop) =>
        drop.slug === slug || drop.opens?.some((box) => "item" in box && box.item === slug),
    ),
  );
}

/** What the player got from this run of the event so far. */
export function eventTally({ event }: Profile, { from }: ActiveEvent, now: number): EventTally {
  const today = gameDay(now);
  if (event.from !== from) return { from, day: today, today: {}, got: {}, misses: {} };
  // A saved day after today means another server's clock is slightly ahead. It still counts.
  const saved = structuredClone(event) as EventTally;
  return saved.day >= today ? saved : { ...saved, day: today, today: {} };
}

/** Where a player stands with one drop, for the roll and for the event card. */
export function dropStatus(
  { today, got, misses }: EventTally,
  held: number,
  { slug, perDay = Infinity, total = Infinity, sureBy = Infinity, hold = Infinity }: EventDrop,
): { today: number; got: number; wins: number; closed: "total" | "today" | "held" | null } {
  const counts = { today: today[slug] ?? 0, got: got[slug] ?? 0 };
  return {
    ...counts,
    /** Wins left until it is certain, counting the next one. */
    wins: Math.max(1, sureBy - (misses[slug] ?? 0)),
    closed:
      counts.got >= total
        ? "total"
        : held >= hold
          ? "held"
          : counts.today >= perDay
            ? "today"
            : null,
  };
}

/** Opens a box: pays the cash and changes Happy here, and returns the rest. */
function openBox(
  slug: string,
  opens: BoxOutcome[],
  profile: Profile,
  items: Item[],
  inventory: InventoryRow[],
  roll: () => number,
): Loot {
  const box = `item.${slug}.name`;
  const rolled = roll();
  let share = 0;
  for (const [index, outcome] of opens.entries()) {
    share += outcome.share;
    if (rolled >= share && index < opens.length - 1) continue;

    if ("happy" in outcome) {
      profile.happy = Math.min(profile.happy, outcome.happy);
      const params = { box: slug, n: outcome.happy };
      return { items: [], notes: [{ key: "log.box.happy", params, refs: { box } }] };
    }
    if ("item" in outcome || "gear" in outcome) {
      const choices = items.filter((item) =>
        "item" in outcome
          ? item.slug === outcome.item
          : item.rarity !== null &&
            outcome.gear.includes(item.rarity) &&
            item.floor !== null &&
            hasBeaten(profile, item.floor) &&
            copiesOf(inventory, item.id).quantity < 1,
      );
      if (!choices.length) continue;
      // Weapons first, then by floor, as the balance was worked out.
      choices.sort((a, b) => b.kind.localeCompare(a.kind) || (a.floor ?? 0) - (b.floor ?? 0));
      const item = choices[choices.length > 1 ? Math.floor(roll() * choices.length) : 0];
      const { params, refs } = namedItem(item);
      const note: Message = { key: "log.box.item", params: { ...params, box: slug }, refs: { ...refs, box } };
      return { items: [{ id: item.id, delta: 1 }], notes: [note] };
    }
    const cash =
      "cash" in outcome ? outcome.cash : Math.min(outcome.max, outcome.cashPerLevel * profile.level);
    profile.cash += cash;
    const params = { loot: slug, cash };
    return { items: [], notes: [{ key: "log.loot.cash", params, refs: { loot: box } }] };
  }
  return { items: [], notes: [] };
}

/**
 * Everything the event of the day adds to one success. Each drop has its own
 * roll, unless one of its limits is reached. `inventory` must already have
 * whatever else this success brought.
 */
export function eventLoot(
  profile: Profile,
  items: Item[],
  inventory: InventoryRow[],
  source: "boss" | "slack",
  now: number,
  roll: () => number,
): Loot {
  const loot: Loot = { items: [], notes: [] };
  const active = activeEvent(now);
  if (!active) return loot;

  const tally = eventTally(profile, active, now);
  for (const drop of active.drops) {
    const { slug, chance, from = "boss", opens } = drop;
    const item = items.find((row) => row.slug === slug);
    if (from !== source || (!item && !opens)) continue;
    const { closed, wins } = dropStatus(tally, item ? copiesOf(inventory, item.id).quantity : 0, drop);
    if (closed) continue;
    if (roll() >= chance && wins > 1) {
      tally.misses[slug] = (tally.misses[slug] ?? 0) + 1;
      continue;
    }
    tally.misses[slug] = 0;
    tally.today[slug] = (tally.today[slug] ?? 0) + 1;
    tally.got[slug] = (tally.got[slug] ?? 0) + 1;
    if (opens) {
      const opened = openBox(slug, opens, profile, items, inventory, roll);
      loot.items.push(...opened.items);
      loot.notes.push(...opened.notes);
    } else if (item) {
      loot.items.push({ id: item.id, delta: 1, dropped: source === "boss" });
      loot.notes.push({ key: "log.loot.item", ...namedItem(item) });
    }
  }
  profile.event = tally;
  return loot;
}

/** An owned keepsake of the event that is on, with this effect. */
function keepsake(
  effect: "cash" | "throw",
  items: Item[],
  inventory: InventoryRow[],
  now: number,
): { item: Item; value: number } | undefined {
  for (const { slug } of activeEvent(now)?.drops ?? []) {
    const item = items.find((row) => row.slug === slug && row.kind === "keepsake");
    const value = item?.effects[effect];
    if (item && value && copiesOf(inventory, item.id).quantity > 0) return { item, value };
  }
}

/** Pays what a keepsake adds to cash just earned. */
export function eventCash(
  profile: Profile,
  items: Item[],
  inventory: InventoryRow[],
  earned: number,
  now: number,
): Message[] {
  const found = keepsake("cash", items, inventory, now);
  const cash = Math.floor(earned * (found?.value ?? 0));
  if (!found || cash < 1) return [];
  profile.cash += cash;
  const { name, slug } = found.item;
  return [{ key: "log.loot.cash", params: { loot: name, cash }, refs: { loot: `item.${slug}.name` } }];
}

/** What the player throws in a fight now, if anything. */
export function eventThrow(
  items: Item[],
  inventory: InventoryRow[],
  now: number,
): { item: Item; times: number } | undefined {
  const found = keepsake("throw", items, inventory, now);
  return found && { item: found.item, times: found.value };
}

/**
 * Takes away what does not outlast its event, and changes worn gear that went
 * with it. Every load does this, and the next action saves it.
 */
export function clearLeftovers(
  profile: Profile,
  items: Item[],
  inventory: InventoryRow[],
  now: number,
): Loot {
  const loot: Loot = { items: [], notes: [] };
  const active = activeEvent(now);
  for (const { slug, after } of EVENTS.flatMap(({ id, drops }) => (id === active?.id ? [] : drops))) {
    const item = items.find((row) => row.slug === slug);
    if (!item || after === undefined) continue;
    const { quantity } = copiesOf(inventory, item.id);
    // One that was used up comes back as the keepsake.
    const keeps = profile.event.got?.[slug] ? after : Math.min(quantity, after);
    if (keeps === quantity) continue;
    loot.items.push({ id: item.id, delta: keeps - quantity });
    if (!keeps) loot.notes.push({ key: "log.event.over", ...namedItem(item) });
  }

  const left = withChanges(inventory, loot.items);
  for (const { id } of loot.items) {
    const item = items.find((row) => row.id === id);
    if (!item || !isGear(item) || copiesOf(left, id).quantity > 0) continue;
    const next = bestPiece(profile, items, left, item.kind)?.id ?? null;
    if (profile.equipped_weapon_id === id) profile.equipped_weapon_id = next;
    if (profile.equipped_armor_id === id) profile.equipped_armor_id = next;
  }
  return loot;
}

/** What a box can hold, one line each. */
export function describeBox(opens: BoxOutcome[]): Message[] {
  return opens.map((outcome): Message => {
    const n = percent(outcome.share);
    if ("happy" in outcome) return { key: "box.happy", params: { n, happy: outcome.happy } };
    if ("item" in outcome) {
      const refs = { item: `item.${outcome.item}.name` };
      return { key: "box.item", params: { n, item: outcome.item }, refs };
    }
    if ("gear" in outcome) {
      const rarity = (index: number) => `gear.rarity.${outcome.gear.at(index)}` as MessageKey;
      const refs = { from: rarity(0), to: rarity(-1) };
      return { key: "box.gear", params: { n }, refs };
    }
    if ("cash" in outcome) return { key: "box.cash", params: { n, cash: outcome.cash } };
    return { key: "box.level", params: { n, cash: outcome.cashPerLevel, max: outcome.max } };
  });
}
