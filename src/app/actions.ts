"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { toErrorMessage } from "@/i18n/errors";
import type { Message, MessageKey } from "@/i18n/message";
import { award, rewardMemo } from "@/lib/achievements";
import {
  bossReward,
  bossWaitMs,
  hasBeaten,
  isPromotion,
  recordWin,
  startBossWait,
} from "@/lib/bosses";
import { resolveFight } from "@/lib/combat";
import { fightCost } from "@/lib/costs";
import { crimeChance, getCrime } from "@/lib/crimes";
import { planRename, readName } from "@/lib/display-name";
import { profileEffects } from "@/lib/effects";
import { eventCash, eventLoot, eventThrow } from "@/lib/events";
import { formatMs } from "@/lib/format-ms";
import {
  afterFight,
  equippedBonuses,
  equippedEffects,
  floorToBeat,
  salePrice,
  spareCopies,
  upgradePrice,
  upgradeRefusal,
  winLoot,
} from "@/lib/gear";
import {
  type Player,
  blockedByStatus,
  commitAction,
  countOldMemos,
  loadBosses,
  loadMutablePlayer,
  requireUser,
  saveName,
  saveShowcase,
} from "@/lib/game";
import {
  type Lockout,
  addMorale,
  applyItem,
  copiesOf,
  escapeItem,
  isDrink,
  isGear,
  isLockout,
  itemPrice,
  namedItem,
  planEscape,
  purchaseRefusal,
  takeDrink,
  withChanges,
} from "@/lib/items";
import { countMemo } from "@/lib/memo-counts";
import {
  BATHROOM_COOLDOWN_MS,
  BATHROOM_HAPPY,
  HOSPITAL_MS,
  applyLevelUps,
  clamp,
  spendBar,
  topUpNerve,
} from "@/lib/regen";
import { rollFloat, rollPercent, rollRange } from "@/lib/rng";
import { createClient } from "@/lib/supabase/server";
import { isTrainStat, planTraining } from "@/lib/training";
import type {
  ActionEffects,
  ActionResult,
  Boss,
  FightReport,
  ItemChange,
  Rewards,
  TrainStat,
} from "@/lib/types";

const MAX_ATTEMPTS = 8;

/** What an action decided. Nothing is saved until `takeTurn` commits it. */
type Turn =
  /** `over` means the screen that sent this is out of date and has to be redrawn. */
  | { refused: Message; over?: boolean }
  | {
      kind: string;
      message: Message;
      success: boolean;
      items?: ItemChange[];
      effects?: ActionEffects;
      fight?: FightReport;
      /** The profile has a new name to save. */
      renamed?: boolean;
    };

function refuse(
  key: MessageKey,
  params?: Message["params"],
  refs?: Message["refs"],
): { refused: Message } {
  return { refused: { key, params, refs } };
}

/**
 * Runs one action from start to finish: load the player, let `play` change the
 * profile in memory, then save everything at once. If another request saved
 * first, the unsaved result is thrown away and the action starts again from the
 * fresh row, so `play` must not write anything itself. It only adds the XP:
 * levels and achievements are worked out here, and so is what an event that is
 * over left behind.
 */
async function takeTurn(
  fallback: MessageKey,
  play: (player: Player) => Turn | Promise<Turn>,
): Promise<ActionResult> {
  try {
    const auth = await requireUser();
    if (!auth.user) throw new Error(auth.error);

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      if (attempt > 0) {
        await new Promise((done) => setTimeout(done, Math.random() * 40 * attempt));
      }
      const player = await loadMutablePlayer(auth.user.id);
      if (!player.profile.name_key) {
        revalidatePath("/");
        return { ok: false, message: { key: "err.nameFirst" } };
      }
      const before = { ...player.profile };
      const turn = await play(player);
      if ("refused" in turn) {
        if (turn.over) revalidatePath("/");
        return { ok: false, message: turn.refused };
      }

      const { kind, success, items = [], fight, renamed } = turn;
      const { leftovers } = player;
      const played = withLevelUp(
        { ...turn.message, more: [...(turn.message.more ?? []), ...leftovers.notes] },
        player.profile,
      );
      topUpNerve(player.profile, player.now);
      const effects = { ...profileEffects(before, player.profile), ...turn.effects };
      const rewards = await reward(player, played, items, before.cash);
      const message = rewards
        ? { ...played, more: [...(played.more ?? []), rewardMemo(rewards)] }
        : played;
      const changes = [...leftovers.items, ...items];
      if (await commitAction(player.profile, kind, message, changes, renamed)) {
        revalidatePath("/");
        return {
          ok: true,
          success,
          message,
          effects,
          fight,
          rewards,
        };
      }
    }
    return { ok: false, message: { key: "err.busy" } };
  } catch (error) {
    return { ok: false, message: toErrorMessage(error, fallback) };
  }
}

/** Counts the memo, and the old ones the first time, and pays what the player has earned. */
async function reward(
  { profile, items, inventory, now }: Player,
  memo: Message,
  changes: ItemChange[],
  cashBefore: number,
): Promise<Rewards | undefined> {
  const past = !profile.counts && !Object.keys(profile.achievements).length;
  const counts = profile.counts ? { ...profile.counts } : await countOldMemos(profile.id, items);
  countMemo(counts, memo, items, [now]);
  profile.counts = counts;
  const owned = withChanges(inventory, changes);
  const rewards = award({ profile, items, inventory: owned, memo, cashBefore }, now);
  return rewards ? { ...rewards, past } : undefined;
}

function named(name: string, ref: string, value: string): Pick<Message, "params" | "refs"> {
  return { params: { [name]: value }, refs: { [name]: ref } };
}

function namedBoss(boss: Boss) {
  return named("boss", `boss.${boss.floor}.name`, boss.name);
}

/** Applies any level-up, after everything the action itself did, and adds it to the memo. */
function withLevelUp(message: Message, profile: Player["profile"]): Message {
  if (!applyLevelUps(profile)) return message;
  const note: Message[] = [
    { key: "log.levelUp", params: { level: profile.level } },
    { key: "level.refill" },
  ];
  return { ...message, more: [...(message.more ?? []), ...note] };
}

export async function signOutAction() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

/** Picks the player's first name, for free. No other action works before that. */
export async function chooseName(name: string): Promise<ActionResult> {
  try {
    const auth = await requireUser();
    if (!auth.user) throw new Error(auth.error);
    const picked = readName(name);
    if ("refused" in picked) return { ok: false, message: picked.refused };
    const refused = await saveName(auth.user.id, picked);
    revalidatePath("/");
    if (refused) return { ok: false, message: refused };
    return { ok: true, message: { key: "name.saved", params: { name: picked.name } } };
  } catch (error) {
    return { ok: false, message: toErrorMessage(error, "err.name") };
  }
}

/** Buys a New Name Card and prints this name on it. A name that is refused costs nothing. */
export async function orderNameCard(name: string): Promise<ActionResult> {
  return takeTurn("err.name", ({ profile, now }) => {
    const result = planRename(profile, name, now);
    if ("refused" in result) return result;
    return { kind: "shop", success: true, renamed: true, ...result };
  });
}

export async function commitCrime(crimeId: string): Promise<ActionResult> {
  return takeTurn("err.crime", (player): Turn => {
    const { profile, items, inventory, now } = player;
    const crime = getCrime(crimeId);
    if (!crime) return refuse("err.unknownCrime");
    const blocked = blockedByStatus(player);
    if (blocked) return { refused: blocked };
    if (profile.level < crime.minLevel) {
      return refuse(
        "err.crimeLevel",
        { level: crime.minLevel },
        { crime: `crime.${crime.id}.name` },
      );
    }
    if (profile.nerve < crime.nerveCost) return refuse("err.nerve");

    spendBar(profile, "nerve", crime.nerveCost, now);

    if (rollPercent() <= crimeChance(crime, profile)) {
      const cash = rollRange(crime.cashMin, crime.cashMax);
      profile.cash += cash;
      profile.xp += crime.xp;
      const extra = eventCash(profile, items, inventory, cash, now);
      const loot = eventLoot(profile, items, inventory, "slack", now, rollFloat);
      return {
        kind: "crime",
        success: true,
        message: {
          key: `crime.${crime.id}.success`,
          more: [
            { key: "log.crime.gain", params: { cash, xp: crime.xp } },
            ...extra,
            ...loot.notes,
          ],
        },
        items: loot.items,
      };
    }

    spendBar(profile, "life", crime.failLife, now);
    const more: Message[] = [{ key: "log.crime.loss", params: { life: crime.failLife } }];
    let ending: "fail" | "caught" = "fail";
    if (profile.life <= 0) {
      profile.hospital_until = new Date(now + HOSPITAL_MS).toISOString();
      more.push({ key: "log.crime.burnout" });
    } else if (rollPercent() <= crime.jailChance) {
      ending = "caught";
      profile.jail_until = new Date(now + crime.jailMs).toISOString();
      more.push({ key: "log.crime.detained", params: { min: crime.jailMs / 60_000 } });
    }
    return {
      kind: "crime",
      success: false,
      message: { key: `crime.${crime.id}.${ending}`, more },
    };
  });
}

/** Runs all `count` sessions and saves them together, or refuses and spends nothing. */
export async function trainStat(stat: TrainStat, count: number): Promise<ActionResult> {
  return takeTurn("err.train", (player) => {
    if (!isTrainStat(stat)) return refuse("err.unknownTraining");
    const blocked = blockedByStatus(player);
    if (blocked) return { refused: blocked };

    const result = planTraining(player.profile, stat, count, player.now, () => rollRange(0, 1));
    if ("refused" in result) return result;
    return { kind: "train", success: true, ...result };
  });
}

export async function fightBoss(floor: number): Promise<ActionResult> {
  return takeTurn("err.boss", async (player) => {
    const { profile, items, inventory, now } = player;
    if (!Number.isInteger(floor)) return refuse("err.bossMissing");
    const blocked = blockedByStatus(player);
    if (blocked) return { refused: blocked };

    const energyCost = fightCost(floor);
    if (profile.energy < energyCost) return refuse("err.fightEnergy", { n: energyCost });
    if (floor > profile.floor_unlocked) return refuse("err.floorLocked");

    const bosses = await loadBosses();
    const boss = bosses.find((row) => row.floor === floor);
    if (!boss) return refuse("err.bossMissing");
    const wait = bossWaitMs(profile, floor, now);
    if (wait) {
      const { params, refs } = namedBoss(boss);
      return { ...refuse("err.bossWait", { ...params, time: formatMs(wait) }, refs), over: true };
    }

    startBossWait(profile, boss, now);
    spendBar(profile, "energy", energyCost, now);

    const bonus = equippedBonuses(profile, items, inventory, floor);
    const effects = equippedEffects(profile, items, inventory);
    const throws = eventThrow(items, inventory, now);
    const outcome = resolveFight(
      {
        name: profile.username,
        hp: profile.life,
        hpMax: profile.life_max,
        strength: profile.strength + bonus.str,
        defense: profile.defense + bonus.def,
        speed: profile.speed + bonus.spd,
        dexterity: profile.dexterity + bonus.dex,
        cash: profile.cash,
        effects,
        throws,
      },
      boss,
      rollFloat,
      bosses,
    );

    const fight: FightReport = {
      floor,
      won: outcome.won,
      playerHp: profile.life,
      playerHpMax: profile.life_max,
      bossHpMax: boss.hp,
      turns: outcome.turns,
      log: outcome.log,
    };
    spendBar(profile, "life", profile.life - outcome.playerHp, now);
    profile.happy = clamp(profile.happy - outcome.happyLost, 0, profile.happy_max);
    profile.cash -= outcome.cashLost;
    const thrown = throws && outcome.thrown ? [{ id: throws.item.id, delta: -1 }] : [];
    const after = afterFight(profile, effects, outcome.revived, now, rollFloat);

    if (!outcome.won) {
      profile.hospital_until = new Date(now + HOSPITAL_MS).toISOString();
      const more = outcome.cashLost
        ? [{ key: "log.boss.stolen", params: { cash: outcome.cashLost } } as const, ...after]
        : after;
      return {
        kind: "boss",
        success: false,
        message: { key: "log.boss.lose", ...namedBoss(boss), more },
        items: thrown,
        fight,
      };
    }

    const { cash, xp } = bossReward(profile, boss);
    const extra = eventCash(profile, items, inventory, cash, now);
    profile.cash += cash;
    profile.xp += xp;
    const firstClear = !hasBeaten(profile, floor);
    recordWin(profile, floor);
    if (firstClear && isPromotion(profile, boss, bosses)) profile.job_title = boss.job_title;
    const unlock: Message[] = [];
    // Not only on the first win: a new floor can appear above one that is already beaten.
    if (floor === profile.floor_unlocked && bosses.some((row) => row.floor === floor + 1)) {
      profile.floor_unlocked = floor + 1;
      unlock.push({ key: "log.boss.unlock", params: { floor: floor + 1 } });
    }
    const loot = winLoot(profile, items, inventory, floor, rollFloat);
    const changes = [...thrown, ...loot.items];
    const held = withChanges(inventory, changes);
    const seasonal = eventLoot(profile, items, held, "boss", now, rollFloat);
    const { params, refs } = namedBoss(boss);
    return {
      kind: "boss",
      success: true,
      message: {
        key: "log.boss.win",
        params: { ...params, cash, xp },
        refs,
        more: [...unlock, ...after, ...extra, ...loot.notes, ...seasonal.notes],
      },
      items: [...changes, ...seasonal.items],
      fight,
    };
  });
}

export async function buyItem(itemId: number): Promise<ActionResult> {
  return takeTurn("err.buy", ({ profile, items, inventory }) => {
    const item = items.find((row) => row.id === itemId);
    if (!item?.sold) return refuse("err.itemMissing");
    const beat = floorToBeat(profile, item);
    if (beat) return refuse("err.gearFloor", { floor: beat });
    const refused = purchaseRefusal(profile, item);
    if (refused) return { refused };
    if (isGear(item) && copiesOf(inventory, item.id).quantity > 0) {
      return refuse("err.owned");
    }

    const price = itemPrice(item, profile.level);
    profile.cash -= price;

    const { params, refs } = namedItem(item);
    return {
      kind: "shop",
      success: true,
      message: { key: "log.shop.buy", params: { ...params, price }, refs },
      items: [{ id: item.id, delta: 1 }],
    };
  });
}

export async function consumeItem(itemId: number): Promise<ActionResult> {
  return takeTurn("err.use", (player) => {
    const { profile, items, inventory, jailActive, hospitalActive, now } = player;
    const item = items.find((row) => row.id === itemId);
    if (!item) return refuse("err.itemMissing");
    if (isGear(item)) return refuse("err.equipInstead");
    if (item.kind === "valuable") return refuse("err.sellInstead");
    if (item.kind === "keepsake") return refuse("err.keepsake");
    if (copiesOf(inventory, item.id).quantity < 1) return refuse("err.notOwned");
    if (item.clears_hospital && !hospitalActive) return refuse("err.mcOnly");
    if (item.clears_jail && !jailActive) return refuse("err.pillOnly");
    // Neither healing nor Audacity ends a lockout, so both would be wasted there.
    const { life, nerve_hours } = item.effects;
    const blocked = life || nerve_hours ? blockedByStatus(player) : null;
    if (blocked) return { refused: blocked };
    const refused = isDrink(item) ? takeDrink(profile, item, now) : null;
    if (refused) return { refused, over: true };

    const more = applyItem(profile, item, now);

    return {
      kind: "item",
      success: true,
      message: { key: "log.item.use", ...namedItem(item), more },
      items: [{ id: item.id, delta: -1 }],
    };
  });
}

/** Leaves the ward or detention in one step, buying the item first if it is not owned. */
export async function escapeLockout(lockout: Lockout, until: string): Promise<ActionResult> {
  return takeTurn("err.escape", ({ profile, items, inventory }) => {
    const item = isLockout(lockout) ? escapeItem(items, lockout) : undefined;
    if (!item) return refuse("err.itemMissing");

    const owned = copiesOf(inventory, item.id).quantity;
    const result = planEscape(profile, item, owned, lockout, until, Date.now());
    if ("refused" in result) return result;
    const { message, item: change } = result;
    return { kind: "item", success: true, message, items: change ? [change] : [] };
  });
}

export async function equipItem(itemId: number): Promise<ActionResult> {
  return takeTurn("err.equip", ({ profile, items, inventory }) => {
    const item = items.find((row) => row.id === itemId);
    if (!item) return refuse("err.itemMissing");
    if (!isGear(item)) return refuse("err.useInstead");
    if (copiesOf(inventory, item.id).quantity < 1) return refuse("err.buyFirst");
    const beat = floorToBeat(profile, item);
    if (beat) return refuse("err.gearFloor", { floor: beat });

    if (item.kind === "weapon") profile.equipped_weapon_id = item.id;
    if (item.kind === "armor") profile.equipped_armor_id = item.id;

    return {
      kind: "gear",
      success: true,
      message: { key: "log.gear.equip", ...namedItem(item) },
      effects: { equipped: true },
    };
  });
}

/** Puts a spare copy into the one the player keeps. */
export async function upgradeGear(itemId: number): Promise<ActionResult> {
  return takeTurn("err.upgrade", ({ profile, items, inventory }) => {
    const item = items.find((row) => row.id === itemId);
    if (!item) return refuse("err.itemMissing");
    const copies = copiesOf(inventory, item.id);
    const refused = upgradeRefusal(profile, item, copies);
    if (refused) return { refused };

    const price = upgradePrice(item);
    profile.cash -= price;

    const { params, refs } = namedItem(item);
    return {
      kind: "gear",
      success: true,
      message: {
        key: "log.gear.upgrade",
        params: { ...params, n: copies.upgrades + 1, price },
        refs,
      },
      items: [{ id: item.id, delta: -1, upgraded: true }],
      effects: { upgraded: true },
    };
  });
}

/** Sells one spare piece of gear, or one valuable. */
export async function sellItem(itemId: number): Promise<ActionResult> {
  return takeTurn("err.sell", ({ profile, items, inventory }) => {
    const item = items.find((row) => row.id === itemId);
    if (!item) return refuse("err.itemMissing");
    const { quantity } = copiesOf(inventory, item.id);
    if (quantity < 1) return refuse("err.notOwned");
    if (spareCopies(item, quantity) < 1) return refuse("err.sellSpare");

    const price = salePrice(item);
    profile.cash += price;

    const { params, refs } = namedItem(item);
    return {
      kind: "shop",
      success: true,
      message: { key: "log.shop.sell", params: { ...params, price }, refs },
      items: [{ id: item.id, delta: -1 }],
    };
  });
}

export async function takeBathroomBreak(): Promise<ActionResult> {
  return takeTurn("err.break", ({ profile, now }) => {
    const wait = Date.parse(profile.bathroom_ready_at ?? "") - now;
    if (wait > 0) return { ...refuse("err.stall", { time: formatMs(wait) }), over: true };

    const gained = addMorale(profile, BATHROOM_HAPPY);
    profile.bathroom_ready_at = new Date(now + BATHROOM_COOLDOWN_MS).toISOString();
    return { kind: "break", success: true, message: { key: "log.breakTaken", more: [gained] } };
  });
}

/** Puts these achievements on the desk, in this order. */
export async function chooseShowcase(ids: string[]): Promise<ActionResult> {
  try {
    const auth = await requireUser();
    if (!auth.user) throw new Error(auth.error);
    const refused = await saveShowcase(auth.user.id, ids);
    if (refused) return { ok: false, message: refused };
    revalidatePath("/");
    return { ok: true, message: { key: "ach.saved" } };
  } catch (error) {
    return { ok: false, message: toErrorMessage(error, "err.save") };
  }
}
