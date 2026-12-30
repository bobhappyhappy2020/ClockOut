import type { Message } from "@/i18n/message";
import { clamp } from "@/lib/regen";
import type { Item, Profile } from "@/lib/types";

/** The Burnout Ward or HR Detention. */
export type Lockout = "hospital" | "jail";

export function isLockout(value: unknown): value is Lockout {
  return value === "hospital" || value === "jail";
}

export function namedItem(item: Item): Required<Pick<Message, "params" | "refs">> {
  return { params: { item: item.name }, refs: { item: `item.${item.slug}.name` } };
}

export const DRINKS_PER_DAY = 5;
const DRINK_PRICE_STEP = 10;
const DRINK_PRICE_MAX = 500;
const MALAYSIA_OFFSET_MS = 8 * 60 * 60 * 1000;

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

/** The calendar day in Malaysia, where the limit resets at midnight. */
function drinkDay(now: number): string {
  return new Date(now + MALAYSIA_OFFSET_MS).toISOString().slice(0, 10);
}

export function drinksLeft(profile: Profile, now: number): number {
  // A saved day after today means another server's clock is slightly ahead. It still counts.
  const used = profile.drinks_day && profile.drinks_day >= drinkDay(now) ? profile.drinks_today : 0;
  return Math.max(0, DRINKS_PER_DAY - used);
}

/** Takes one of today's drinks. Returns why not when there are none left. */
export function takeDrink(profile: Profile, now: number): Message | null {
  const left = drinksLeft(profile, now);
  if (left < 1) return { key: "err.drinks", params: { n: DRINKS_PER_DAY } };
  const today = drinkDay(now);
  if (!profile.drinks_day || profile.drinks_day < today) profile.drinks_day = today;
  profile.drinks_today = DRINKS_PER_DAY - left + 1;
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

/** What using one of these does to the player. Returns what the memo should add. */
export function applyItem(profile: Profile, item: Item): Message[] {
  if (item.clears_hospital) {
    profile.hospital_until = null;
    profile.life = profile.life_max;
  }
  if (item.clears_jail) profile.jail_until = null;

  profile.energy = clamp(profile.energy + item.energy_delta, 0, profile.energy_max);
  const more = item.happy_delta ? [addMorale(profile, item.happy_delta)] : [];
  profile.life = clamp(profile.life + item.life_delta, 0, profile.life_max);
  return more;
}

/** Fake MC for the ward, Efficient Pill for detention. */
export function escapeItem(items: Item[], lockout: Lockout): Item | undefined {
  return items.find((item) => item[`clears_${lockout}`]);
}

export type Escape =
  | { refused: Message; over?: boolean }
  | { message: Message; item?: { id: number; delta: number } };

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
    const more = [released, ...applyItem(profile, item)];
    return {
      message: { key: "log.escape.owned", params, refs, more },
      item: { id: item.id, delta: -1 },
    };
  }

  const refused = purchaseRefusal(profile, item);
  if (refused) return { refused };

  profile.cash -= item.price;
  const more = [released, ...applyItem(profile, item)];
  // Bought and used at once, so the inventory does not change.
  return {
    message: { key: "log.escape.bought", params: { ...params, price: item.price }, refs, more },
  };
}
