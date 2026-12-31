import type { SpriteName } from "@/components/pixel-sprites";
import { translate, type Message, type MessageKey } from "@/i18n/message";
import { hasBeaten, trainedPoints } from "@/lib/bosses";
import { CRIMES } from "@/lib/crimes";
import { UPGRADE } from "@/lib/gear";
import { copiesOf } from "@/lib/items";
import { EARLY_TRAIN } from "@/lib/memo-counts";
import type { InventoryRow, Item, Profile, Rarity, Rewards } from "@/lib/types";

/** How many a player can show on the desk. */
export const SHOWCASE_SIZE = 5;

/** In the order of the list. Its text is `ach.group.<group>`. Secrets stay hidden until earned. */
export const GROUPS = [
  "slack",
  "career",
  "boss",
  "burnout",
  "money",
  "gear",
  "event",
  "secret",
] as const;

export const TIERS = ["bronze", "silver", "gold"] as const;
export type Tier = (typeof TIERS)[number];

/** What each one pays, once. */
export const CASH: Record<Rarity | Tier, number> = {
  common: 100,
  uncommon: 200,
  rare: 500,
  epic: 1_000,
  legendary: 2_000,
  mythic: 5_000,
  bronze: 100,
  silver: 1_000,
  gold: 5_000,
};

/** Less cash than this after buying something is broke. */
const BROKE = 25;

/** A player right after an action. `memo` is what that action wrote, and missing on the page. */
type Standing = {
  profile: Profile;
  items: Item[];
  inventory: InventoryRow[];
  memo?: Message;
  /** What the player had until that action. Cash counts as held even if the action spent it. */
  cashBefore?: number;
};
type Value = (standing: Standing) => number;

/**
 * Its text is `achievement.<id>.name` and `.how`. A secret one also needs
 * `.hint`, and one with a gold sprite needs `.gold`, its name from then on.
 */
export type Achievement = {
  id: string;
  group: (typeof GROUPS)[number];
  sprite: SpriteName;
  /** How far the player is. It counts as earned when this reaches the goal. */
  value: Value;
  /** One goal and a rarity, or three goals for bronze, silver and gold. `{n}` in `.how`. */
  goals: readonly number[];
  rarity?: Rarity;
  gold?: SpriteName;
  /** Other limits `.how` names. The times are minutes since midnight. */
  says?: { n?: number; from?: number; until?: number };
};

function single(
  group: Achievement["group"],
  id: string,
  sprite: SpriteName,
  rarity: Rarity,
  goal: number,
  value: Value,
  says?: Achievement["says"],
): Achievement {
  return { id, group, sprite, rarity, goals: [goal], value, says };
}

function tiered(
  group: Achievement["group"],
  id: string,
  sprite: SpriteName,
  goals: [bronze: number, silver: number, gold: number],
  value: Value,
  gold?: SpriteName,
): Achievement {
  return { id, group, sprite, goals, value, gold };
}

const yes = (done: boolean) => (done ? 1 : 0);
/** From the memos. See `countMemo`. */
const counted = (name: string): Value => ({ profile }) => profile.counts?.[name] ?? 0;
const level: Value = ({ profile }) => profile.level;
const cash: Value = ({ profile, cashBefore = 0 }) => Math.max(profile.cash, cashBefore);
const beat = (floor: number): Value => ({ profile }) => yes(hasBeaten(profile, floor));
/** How many of it the event that ran last brought. */
const fromEvent = (slug: string): Value => ({ profile }) => profile.event.got?.[slug] ?? 0;

/** The pieces bosses drop. Event gear has no floor. */
const bossGear = (items: Item[]) =>
  items.filter(({ floor, rarity }) => floor !== null && rarity !== null);
const ownedGear = ({ items, inventory }: Standing) =>
  bossGear(items).filter(({ id }) => copiesOf(inventory, id).quantity > 0);

const fewestWins: Value = ({ profile, items }) =>
  Math.min(...bossGear(items).map(({ floor }) => profile.boss_wins[floor ?? 0] ?? 0));

const PURCHASES = ["log.shop.buy", "log.escape.bought", "log.nameCard"];
const spentTheLast: Value = ({ profile, memo }) =>
  yes(PURCHASES.includes(memo?.key ?? "") && profile.cash < BROKE);

const staplerToTheBoard: Value = ({ profile, items, memo }) => {
  const weapon = items.find(({ id }) => id === profile.equipped_weapon_id);
  const won = memo?.key === "log.boss.win" && memo.refs?.boss === "boss.10.name";
  return yes(won && weapon?.slug === "broken-stapler");
};

/** Every achievement, in the order of the list. See the README before adding one. */
export const ACHIEVEMENTS: readonly Achievement[] = [
  tiered("slack", "snake", "snake", [75, 1_000, 5_000], counted("slack"), "whale"),
  tiered("slack", "toilet", "poop-break", [10, 150, 600], counted("breaks")),
  single("slack", "duties", "print-personal", "uncommon", CRIMES.length, ({ profile }) =>
    CRIMES.filter(({ id }) => profile.counts?.[`crime.${id}`]).length),
  single("slack", "backup", "drop-production", "rare", 10, counted("crime.drop-production")),

  single("career", "confirmed", "staff-pass", "common", 5, level),
  single("career", "tabs", "dexterity", "common", 100, ({ profile }) =>
    Math.min(profile.strength, profile.defense, profile.speed, profile.dexterity)),
  tiered("career", "hrdc", "train", [400, 5_000, 25_000], ({ profile }) => trainedPoints(profile)),
  tiered("career", "chair", "office-chair", [10, 50, 150], level),

  single("boss", "five-minutes", "clock", "common", 1, beat(1)),
  single("boss", "barely", "boss-5", "uncommon", 1, beat(5)),
  single("boss", "rm12", "fake-lunch", "rare", 12, ({ profile }) => profile.boss_wins[6] ?? 0),
  single("boss", "board", "boss-10", "epic", 1, beat(10)),
  single("boss", "flat", "boss", "mythic", 200, fewestWins),
  tiered("boss", "squatter", "meeting-room", [30, 1_000, 4_000], counted("wins")),

  single("burnout", "panadol", "painkillers", "uncommon", 1, counted("wards")),
  single("burnout", "lounge", "jail", "uncommon", 10, counted("detentions")),
  single("burnout", "clinic", "fake-mc", "uncommon", 1, counted("clinic")),

  single("money", "epf", "cash", "rare", 10_000, cash),
  tiered("money", "kopi", "coffee", [30, 200, 1_500], counted("drinks")),
  single("money", "klcc", "basement-carpark", "legendary", 100_000, cash),

  single("gear", "final", "sticky-note", "common", UPGRADE.max, ({ inventory }) =>
    Math.max(0, ...inventory.map(({ upgrades }) => upgrades))),
  single("gear", "mythic", "labor-law", "legendary", 1, (standing) =>
    ownedGear(standing).filter(({ rarity }) => rarity === "mythic").length),
  single("gear", "assets", "fake-watch", "mythic", 20, (standing) => ownedGear(standing).length),

  single("event", "bonus", "auntie-shield", "rare", 1, fromEvent("auntie-shield")),
  single("event", "flowers", "bouquet", "rare", 1, fromEvent("bouquet")),
  single("event", "increment", "salary-memo", "rare", 1, fromEvent("salary-memo")),
  single("event", "cuti", "weekend-pass", "rare", 1, counted("weekendPasses")),
  single("event", "thirteenth", "bonus-envelope", "rare", 1, fromEvent("bonus-envelope")),

  single("secret", "maggi", "maggi", "common", 1, spentTheLast, { n: BROKE }),
  single("secret", "lrt", "lrt", "rare", 1, counted("earlyTrain"), EARLY_TRAIN),
  single("secret", "shared", "delete-database", "epic", 1, counted("ownDetentions")),
  single("secret", "stapler", "broken-stapler", "epic", 1, staplerToTheBoard),
];

export const findAchievement = (id: string) => ACHIEVEMENTS.find((known) => known.id === id);

/** The best border of one that has them, from how many it has. */
export function tierOf({ rarity }: Achievement, borders: number): Tier | undefined {
  return rarity ? undefined : TIERS[borders - 1];
}

export function achievementName({ id, gold }: Achievement, tier?: Tier): MessageKey {
  return `achievement.${id}.${gold && tier === "gold" ? "gold" : "name"}` as MessageKey;
}

export function achievementSprite({ sprite, gold }: Achievement, tier?: Tier): SpriteName {
  return (tier === "gold" && gold) || sprite;
}

/**
 * Pays every achievement and border the player has reached and does not have a
 * date for yet. All of them are checked before any cash is added, so what one
 * pays never earns another. The dates have to be saved together with the cash:
 * that is what makes each one pay only once.
 */
export function award(standing: Standing, now: number): Rewards | null {
  const { profile } = standing;
  const dates = { ...profile.achievements };
  const earned: Rewards["earned"] = [];
  let paid = 0;
  for (const achievement of ACHIEVEMENTS) {
    const { id, goals, rarity } = achievement;
    const had = dates[id] ?? [];
    const value = achievement.value(standing);
    const added = goals.filter((goal) => value >= goal).slice(had.length);
    if (!added.length) continue;
    dates[id] = [...had, ...added.map(() => new Date(now).toISOString())];
    for (let border = had.length; border < dates[id].length; border += 1) {
      paid += CASH[rarity ?? TIERS[border]];
    }
    earned.push({ id, borders: dates[id].length, upgraded: had.length > 0 });
  }
  if (!earned.length) return null;
  profile.achievements = dates;
  profile.cash += paid;
  return { earned, cash: paid };
}

/** The line about it in the memo of the action. */
export function rewardMemo({ earned, cash: paid }: Rewards): Message {
  const [{ id, borders, upgraded }] = earned;
  const achievement = findAchievement(id);
  if (earned.length > 1 || !achievement) {
    return { key: "log.achievements", params: { n: earned.length, cash: paid } };
  }
  const tier = tierOf(achievement, borders);
  const name = achievementName(achievement, tier);
  const params = { name: translate("en", name), cash: paid };
  if (!tier || !upgraded) return { key: "log.achievement", params, refs: { name } };
  return {
    key: "log.achievementTier",
    params: { ...params, tier: translate("en", `ach.tier.${tier}`) },
    refs: { name, tier: `ach.tier.${tier}` },
  };
}

/** Why these cannot go on the desk, or null. `ids` comes from the browser and can be anything. */
export function showcaseRefusal(
  achievements: Profile["achievements"],
  ids: unknown,
): Message | null {
  const allowed =
    Array.isArray(ids) &&
    ids.length <= SHOWCASE_SIZE &&
    new Set(ids).size === ids.length &&
    ids.every((id) => ACHIEVEMENTS.some((known) => known.id === id && achievements[id]?.length));
  return allowed ? null : { key: "err.showcase", params: { max: SHOWCASE_SIZE } };
}
