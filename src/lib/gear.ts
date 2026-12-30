import type { Message } from "@/i18n/message";
import { hasBeaten } from "@/lib/bosses";
import { DETENTION_MS } from "@/lib/fight-rules";
import { gameDay } from "@/lib/game-day";
import { namedItem } from "@/lib/items";
import type { GearEffects, InventoryRow, Item, ItemChange, Profile, Rarity } from "@/lib/types";

/** How often a win drops a piece, and by which win it always has. */
export const DROP_RATES: Record<Rarity, { chance: number; sureBy: number }> = {
  common: { chance: 0.25, sureBy: 8 },
  uncommon: { chance: 0.15, sureBy: 12 },
  rare: { chance: 0.1, sureBy: 20 },
  epic: { chance: 0.06, sureBy: 30 },
  legendary: { chance: 0.03, sureBy: 60 },
  mythic: { chance: 0.01, sureBy: 100 },
};

function equipped(profile: Profile, items: Item[]): Item[] {
  const worn = [profile.equipped_weapon_id, profile.equipped_armor_id];
  return items.filter((item) => worn.includes(item.id));
}

export function equippedBonuses(
  profile: Profile,
  items: Item[],
): { str: number; def: number; spd: number; dex: number } {
  const total = { str: 0, def: 0, spd: 0, dex: 0 };
  for (const item of equipped(profile, items)) {
    total.str += item.str_bonus;
    total.def += item.def_bonus;
    total.spd += item.spd_bonus;
    total.dex += item.dex_bonus;
  }
  return total;
}

/** No effect is shared between weapons and armor, so nothing is overwritten. */
export function equippedEffects(profile: Profile, items: Item[]): GearEffects {
  return Object.assign({}, ...equipped(profile, items).map((item) => item.effects));
}

/**
 * The floor still in the way of buying or wearing this, or null. Floor 1 gear
 * is for new players, so it never has one.
 */
export function floorToBeat(profile: Profile, item: Item): number | null {
  const needed = item.floor !== null && item.floor > 1 && !hasBeaten(profile, item.floor);
  return needed ? item.floor : null;
}

/** Wins left until this piece is certain to drop, counting the next one. */
export function winsUntilSure(profile: Profile, item: Item & { rarity: Rarity }): number {
  return Math.max(1, DROP_RATES[item.rarity].sureBy - (profile.drop_misses[item.id] ?? 0));
}

/** What worn gear does once a fight is over, won or lost. */
export function afterFight(
  profile: Profile,
  effects: GearEffects,
  revived: boolean,
  now: number,
  roll: () => number,
): Message[] {
  const notes: Message[] = [];
  const today = gameDay(now);
  if (revived && effects.payout && (profile.payout_day ?? "") < today) {
    profile.payout_day = today;
    profile.cash += effects.payout;
    notes.push({ key: "log.gear.payout", params: { cash: effects.payout } });
  }
  if (effects.detention && roll() < effects.detention) {
    profile.jail_until = new Date(now + DETENTION_MS).toISOString();
    notes.push({ key: "log.gear.detention", params: { min: DETENTION_MS / 60_000 } });
  }
  return notes;
}

/** Swaps old gear for its new version, on any win on the floor that has it. */
function replaceOldGear(
  profile: Profile,
  items: Item[],
  inventory: InventoryRow[],
  floor: number,
): Loot {
  const loot: Loot = { items: [], notes: [] };
  for (const old of items) {
    const next = items.find((item) => item.id === old.replaced_by);
    const owned = inventory.find((row) => row.item_id === old.id)?.quantity ?? 0;
    if (!next || next.floor !== floor || owned < 1) continue;

    if (profile.equipped_weapon_id === old.id) profile.equipped_weapon_id = next.id;
    if (profile.equipped_armor_id === old.id) profile.equipped_armor_id = next.id;
    loot.items.push({ id: old.id, delta: -owned }, { id: next.id, delta: owned });
    loot.notes.push({
      key: "log.gear.replaced",
      params: { old: old.name, item: next.name },
      refs: { old: `item.${old.slug}.name`, item: `item.${next.slug}.name` },
    });
  }
  return loot;
}

export type Loot = { items: ItemChange[]; notes: Message[] };

/**
 * Everything one win on this floor hands out. Each piece the floor drops has its
 * own roll and its own count of wins without it.
 */
export function winLoot(
  profile: Profile,
  items: Item[],
  inventory: InventoryRow[],
  floor: number,
  roll: () => number,
): Loot {
  const loot = replaceOldGear(profile, items, inventory, floor);
  const misses = { ...profile.drop_misses };
  for (const item of items) {
    const { rarity } = item;
    if (item.floor !== floor || !rarity) continue;
    const sure = winsUntilSure(profile, { ...item, rarity }) === 1;
    if (roll() >= DROP_RATES[rarity].chance && !sure) {
      misses[item.id] = (misses[item.id] ?? 0) + 1;
      continue;
    }
    misses[item.id] = 0;
    const spare =
      loot.items.some((change) => change.id === item.id) ||
      inventory.some((row) => row.item_id === item.id && row.quantity > 0);
    const { params, refs } = namedItem(item);
    loot.items.push({ id: item.id, delta: 1, dropped: true });
    loot.notes.push({
      key: spare ? "log.drop.spare" : "log.drop.new",
      params: { ...params, rarity },
      refs: { ...refs, rarity: `gear.rarity.${rarity}` },
    });
  }
  profile.drop_misses = misses;
  return loot;
}
