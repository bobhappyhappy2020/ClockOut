import type { Message, MessageKey } from "@/i18n/message";
import { hasBeaten } from "@/lib/bosses";
import { DETENTION_MS, LOW_FLOORS } from "@/lib/fight-rules";
import { gameDay } from "@/lib/game-day";
import { copiesOf, isGear, namedItem } from "@/lib/items";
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

/** Everything else a win can bring, one roll each: an item by slug, or cash named by `loot.*`. */
export const FLOOR_LOOT: Record<number, FloorLoot[]> = {
  1: [
    { chance: 0.4, item: "snacks" },
    { chance: 0.3, cash: 20, name: "loot.petty-cash" },
  ],
  2: [{ chance: 0.25, item: "iced-americano" }],
  3: [{ chance: 0.15, item: "fake-mc" }],
  4: [{ chance: 0.15, item: "desk-gadgets" }],
  5: [{ chance: 0.2, item: "painkillers" }],
  6: [
    { chance: 0.15, item: "kopi-luwak" },
    { chance: 0.15, cash: 150, name: "loot.envelope" },
  ],
  7: [{ chance: 0.2, item: "bribery-hamper" }],
  8: [
    { chance: 0.15, item: "efficient-pill" },
    { chance: 0.1, item: "fake-watch" },
  ],
  9: [{ chance: 0.15, cash: 500, name: "loot.cheque" }],
  10: [{ chance: 0.08, cash: 2000, name: "loot.shares" }],
};

type FloorLoot = { chance: number } & (
  | { item: string }
  | { cash: number; name: Extract<MessageKey, `loot.${string}`> }
);

/** Where an item that is not gear drops, or undefined. */
export function lootSource(item: Item): { floor: number; chance: number } | undefined {
  for (const [floor, list] of Object.entries(FLOOR_LOOT)) {
    const found = list.find((loot) => "item" in loot && loot.item === item.slug);
    if (found) return { floor: Number(floor), chance: found.chance };
  }
}

/** An upgrade takes a spare copy and this share of the price, and adds `step` to every stat. */
export const UPGRADE = { max: 3, step: 0.1, price: 0.5 };
/** Share of the price that selling pays. */
const RESALE = 0.05;

export const upgradePrice = (item: Item) => Math.round(item.price * UPGRADE.price);
export const salePrice = (item: Item) => Math.round(item.price * RESALE);

/** The stats of one piece. Upgrades do not change its effects. */
export function gearStats(item: Item, upgrades: number) {
  const grown = (stat: number) => Math.round(stat * (1 + UPGRADE.step * upgrades));
  return {
    str: grown(item.str_bonus),
    def: grown(item.def_bonus),
    spd: grown(item.spd_bonus),
    dex: grown(item.dex_bonus),
  };
}

/** Copies that can be sold. One piece of gear always stays. Old and event gear has no floor, and no spares. */
export function spareCopies(item: Item, quantity: number): number {
  if (item.kind === "valuable") return quantity;
  return isGear(item) && item.floor !== null ? Math.max(0, quantity - 1) : 0;
}

/** Why this piece cannot be upgraded, or null when it can. */
export function upgradeRefusal(
  profile: Profile,
  item: Item,
  { quantity, upgrades }: ReturnType<typeof copiesOf>,
): Message | null {
  if (!isGear(item) || quantity < 1) return { key: "err.notOwned" };
  if (upgrades >= UPGRADE.max) return { key: "err.upgradeMax", params: { max: UPGRADE.max } };
  if (spareCopies(item, quantity) < 1) return { key: "err.upgradeSpare" };
  return profile.cash < upgradePrice(item) ? { key: "err.cash" } : null;
}

function equipped(profile: Profile, items: Item[]): Item[] {
  const worn = [profile.equipped_weapon_id, profile.equipped_armor_id];
  return items.filter((item) => worn.includes(item.id));
}

/** The owned piece with the most STR or DEF, upgrades included. Pieces that copy others do not count. */
export function bestPiece(
  profile: Profile,
  items: Item[],
  inventory: InventoryRow[],
  kind: Item["kind"],
): Item | undefined {
  const power = (item: Item) => {
    const { str, def } = gearStats(item, copiesOf(inventory, item.id).upgrades);
    return kind === "weapon" ? str : def;
  };
  return items
    .filter((item) => item.kind === kind && !item.effects.copy && !floorToBeat(profile, item))
    .filter((item) => copiesOf(inventory, item.id).quantity > 0)
    .sort((a, b) => power(b) - power(a))[0];
}

/** What a piece is worth when worn. `source` is the one it copies, for event gear that does. */
export function wornPiece(
  profile: Profile,
  items: Item[],
  inventory: InventoryRow[],
  item: Item,
): { stats: ReturnType<typeof gearStats>; effects: GearEffects; source?: Item } {
  const { copy } = item.effects;
  const source = copy ? bestPiece(profile, items, inventory, item.kind) : undefined;
  const numbers = source ?? item;
  return {
    stats: gearStats(numbers, copiesOf(inventory, numbers.id).upgrades),
    effects: copy === "all" ? { ...source?.effects, ...item.effects } : item.effects,
    source,
  };
}

/** What the worn gear adds. Some gives more on the low floors, so a fight passes its floor. */
export function equippedBonuses(
  profile: Profile,
  items: Item[],
  inventory: InventoryRow[],
  floor = Infinity,
): { str: number; def: number; spd: number; dex: number } {
  const total = { str: 0, def: 0, spd: 0, dex: 0 };
  for (const item of equipped(profile, items)) {
    const { stats, effects } = wornPiece(profile, items, inventory, item);
    const extra = floor <= LOW_FLOORS ? (effects.low_str ?? 0) : 0;
    total.str += Math.round(stats.str * (1 + extra));
    total.def += stats.def;
    total.spd += stats.spd;
    total.dex += stats.dex;
  }
  return total;
}

/** No effect is shared between weapons and armor, so nothing is overwritten. */
export function equippedEffects(
  profile: Profile,
  items: Item[],
  inventory: InventoryRow[],
): GearEffects {
  const worn = equipped(profile, items);
  return Object.assign({}, ...worn.map((item) => wornPiece(profile, items, inventory, item).effects));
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
    const owned = copiesOf(inventory, old.id).quantity;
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

function floorLoot(profile: Profile, items: Item[], floor: number, roll: () => number): Loot {
  const loot: Loot = { items: [], notes: [] };
  for (const line of FLOOR_LOOT[floor] ?? []) {
    if (roll() >= line.chance) continue;
    if ("cash" in line) {
      profile.cash += line.cash;
      const { cash, name } = line;
      loot.notes.push({ key: "log.loot.cash", params: { cash, loot: name }, refs: { loot: name } });
      continue;
    }
    const item = items.find(({ slug }) => slug === line.item);
    if (!item) continue;
    loot.items.push({ id: item.id, delta: 1, dropped: true });
    loot.notes.push({ key: "log.loot.item", ...namedItem(item) });
  }
  return loot;
}

export type Loot = { items: ItemChange[]; notes: Message[] };

/**
 * Everything one win on this floor hands out. Each line of loot has its own roll.
 * Each piece of gear does too, and its own count of wins without it.
 */
export function winLoot(
  profile: Profile,
  items: Item[],
  inventory: InventoryRow[],
  floor: number,
  roll: () => number,
): Loot {
  const loot = replaceOldGear(profile, items, inventory, floor);
  const extra = floorLoot(profile, items, floor, roll);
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
      copiesOf(inventory, item.id).quantity > 0;
    const { params, refs } = namedItem(item);
    loot.items.push({ id: item.id, delta: 1, dropped: true });
    loot.notes.push({
      key: spare ? "log.drop.spare" : "log.drop.new",
      params: { ...params, rarity },
      refs: { ...refs, rarity: `gear.rarity.${rarity}` },
    });
  }
  profile.drop_misses = misses;
  return { items: [...loot.items, ...extra.items], notes: [...loot.notes, ...extra.notes] };
}
