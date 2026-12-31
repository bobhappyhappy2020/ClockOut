import type { Message } from "@/i18n/message";
import { gameDay } from "@/lib/game-day";
import { FAST_REFILL, clamp } from "@/lib/regen";
import type { InventoryRow, Item, ItemChange, Profile } from "@/lib/types";

/** The Burnout Ward or HR Detention. */
export type Lockout = "hospital" | "jail";

export function isLockout(value: unknown): value is Lockout {
  return value === "hospital" || value === "jail";
}

export function namedItem(item: Item): Required<Pick<Message, "params" | "refs">> {
  return { params: { item: item.name }, refs: { item: `item.${item.slug}.name` } };
}

/** Weapons and armor are worn. Everything else is used up or sold. */
export function isGear(item: Item): boolean {
  return item.kind === "weapon" || item.kind === "armor";
}

export function copiesOf(
  inventory: InventoryRow[],
  itemId: number,
): Pick<InventoryRow, "quantity" | "upgrades"> {
  return { quantity: 0, upgrades: 0, ...inventory.find((row) => row.item_id === itemId) };
}

/** The inventory with these changes made. */
export function withChanges(inventory: InventoryRow[], changes: ItemChange[]): InventoryRow[] {
  if (!changes.length) return inventory;
  const next = inventory.map((row) => ({ ...row }));
  for (const { id, delta, upgraded } of changes) {
    const row = next.find((known) => known.item_id === id);
    if (row) {
      row.quantity += delta;
      row.upgrades += upgraded ? 1 : 0;
    } else next.push({ user_id: "", item_id: id, quantity: delta, dropped: 0, upgrades: 0 });
  }
  return next;
}

export const DRINKS_PER_DAY = 5;
const DRINK_PRICE_STEP = 10;
const DRINK_PRICE_MAX = 500;

/** Anything that gives Coffee. All of them share one daily limit. */
export function isDrink(item: Item): boolean {
  return item.energy_delta > 0;
}

/** What the item costs at this level. Only drinks get dearer. */
export function itemPrice(item: Item, level: number): number {
  if (!isDrink(item)) return item.price;
  const price = item.price + DRINK_PRICE_STEP * (level - 1);
  return Math.max(item.price, Math.min(DRINK_PRICE_MAX, price));
}

export function drinksLeft(profile: Profile, now: number): number {
  // A saved day after today means another server's clock is slightly ahead. It still counts.
  const used = profile.drinks_day && profile.drinks_day >= gameDay(now) ? profile.drinks_today : 0;
  return Math.max(0, DRINKS_PER_DAY - used);
}

/** How many of the daily drinks this one counts as. */
export function drinkCount(item: Item): number {
  return item.effects.drinks ?? 1;
}

/** Takes it out of today's drinks. Returns why not when there are too few left. */
export function takeDrink(profile: Profile, item: Item, now: number): Message | null {
  const left = drinksLeft(profile, now);
  const count = drinkCount(item);
  if (left < 1) return { key: "err.drinks", params: { n: DRINKS_PER_DAY } };
  if (left < count) {
    const { params, refs } = namedItem(item);
    return { key: "err.drinksLeft", params: { ...params, n: count, left }, refs };
  }
  const today = gameDay(now);
  if (!profile.drinks_day || profile.drinks_day < today) profile.drinks_day = today;
  profile.drinks_today = DRINKS_PER_DAY - left + count;
  return null;
}

/** Why the player cannot buy this item, or null when they can. */
export function purchaseRefusal(profile: Profile, item: Item): Message | null {
  if (profile.level < item.min_level) {
    const { params, refs } = namedItem(item);
    return { key: "err.itemLevel", params: { ...params, level: item.min_level }, refs };
  }
  return profile.cash < itemPrice(item, profile.level) ? { key: "err.cash" } : null;
}

/** Adds Morale up to the player's maximum. The memo reports what was really added. */
export function addMorale(profile: Profile, amount: number): Message {
  const before = profile.happy;
  profile.happy = clamp(before + amount, 0, profile.happy_max);
  return { key: "log.shop.morale", params: { n: profile.happy - before } };
}

const HOUR_MS = 60 * 60 * 1000;

/** What using one of these does to the player. Returns what the memo should add. */
export function applyItem(profile: Profile, item: Item, now: number): Message[] {
  if (item.clears_hospital) {
    profile.hospital_until = null;
    profile.life = profile.life_max;
  }
  if (item.clears_jail) profile.jail_until = null;

  profile.energy = clamp(profile.energy + item.energy_delta, 0, profile.energy_max);
  const { happy = 0, life = 0, refill_hours = 0, nerve_hours = 0 } = item.effects;
  const morale = item.happy_delta + Math.round(profile.happy_max * happy);
  const more = morale ? [addMorale(profile, morale)] : [];

  const before = profile.life;
  const healed = item.life_delta + Math.round(profile.life_max * life);
  profile.life = clamp(before + healed, 0, profile.life_max);
  if (healed) more.push({ key: "log.item.life", params: { n: profile.life - before } });

  const until = (hours: number) => new Date(now + hours * HOUR_MS).toISOString();
  if (refill_hours) {
    const refill = { from: until(0), until: until(refill_hours) };
    profile.boosts = { ...profile.boosts, refill };
    more.push({ key: "log.item.refill", params: { x: FAST_REFILL, n: refill_hours } });
  }
  if (nerve_hours) {
    const nerve = { left: profile.nerve_max, until: until(nerve_hours) };
    profile.boosts = { ...profile.boosts, nerve };
    more.push({ key: "log.item.nerve", params: { n: nerve.left, min: nerve_hours * 60 } });
  }
  return more;
}

/** Fake MC for the ward, Efficient Pill for detention. */
export function escapeItem(items: Item[], lockout: Lockout): Item | undefined {
  return items.find((item) => item[`clears_${lockout}`]);
}

export type Escape =
  | { refused: Message; over?: boolean }
  | { message: Message; item?: ItemChange };

/**
 * Ends one lockout with an owned item, or buys and uses one. Changes `profile`
 * only when it succeeds. `until` is the end time the player saw on the button,
 * so a late request cannot spend anything on a lockout that has ended, or on a
 * newer one the player has not seen.
 */
export function planEscape(
  profile: Profile,
  item: Item,
  owned: number,
  lockout: Lockout,
  until: string,
  now: number,
): Escape {
  const ends = Date.parse(profile[`${lockout}_until`] ?? "");
  if (!(ends > now) || ends !== Date.parse(until)) {
    return { refused: { key: "err.lockoutOver" }, over: true };
  }

  const released: Message = { key: `log.escape.${lockout}` };
  const { params, refs } = namedItem(item);

  if (owned > 0) {
    const more = [released, ...applyItem(profile, item, now)];
    return {
      message: { key: "log.escape.owned", params, refs, more },
      item: { id: item.id, delta: -1 },
    };
  }

  const refused = purchaseRefusal(profile, item);
  if (refused) return { refused };

  profile.cash -= item.price;
  const more = [released, ...applyItem(profile, item, now)];
  // Bought and used at once, so the inventory does not change.
  return {
    message: { key: "log.escape.bought", params: { ...params, price: item.price }, refs, more },
  };
}
