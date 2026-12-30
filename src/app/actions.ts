"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { toErrorMessage } from "@/i18n/errors";
import type { Message, MessageKey } from "@/i18n/message";
import { resolveFight } from "@/lib/combat";
import { TRAIN_COST, fightCost } from "@/lib/costs";
import { getCrime } from "@/lib/crimes";
import { profileEffects } from "@/lib/effects";
import {
  type Player,
  applyLevelUps,
  blockedByStatus,
  commitAction,
  equippedBonuses,
  inventoryQty,
  loadBoss,
  loadMutablePlayer,
  requireUser,
} from "@/lib/game";
import {
  type Lockout,
  applyItem,
  escapeItem,
  isLockout,
  namedItem,
  planEscape,
  purchaseRefusal,
} from "@/lib/items";
import { BATHROOM_COOLDOWN_MS, HOSPITAL_MS, clamp, spendBar } from "@/lib/regen";
import { rollPercent, rollRange } from "@/lib/rng";
import { createClient } from "@/lib/supabase/server";
import type {
  ActionEffects,
  ActionResult,
  Boss,
  FightReport,
  TrainStat,
} from "@/lib/types";

const TRAIN_STATS: readonly TrainStat[] = ["strength", "defense", "speed", "dexterity"];
const MAX_ATTEMPTS = 8;

/** What an action decided. Nothing is saved until `takeTurn` commits it. */
type Turn =
  /** `over` means the screen that sent this is out of date and has to be redrawn. */
  | { refused: Message; over?: boolean }
  | {
      kind: string;
      message: Message;
      success: boolean;
      item?: { id: number; delta: number };
      effects?: ActionEffects;
      fight?: FightReport;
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
 * fresh row, so `play` must not write anything itself.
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
      const before = { ...player.profile };
      const turn = await play(player);
      if ("refused" in turn) {
        if (turn.over) revalidatePath("/");
        return { ok: false, message: turn.refused };
      }

      const { kind, message, success, item, effects, fight } = turn;
      if (await commitAction(player.profile, kind, message, item)) {
        revalidatePath("/");
        return {
          ok: true,
          success,
          message,
          effects: { ...profileEffects(before, player.profile), ...effects },
          fight,
        };
      }
    }
    return { ok: false, message: { key: "err.busy" } };
  } catch (error) {
    return { ok: false, message: toErrorMessage(error, fallback) };
  }
}

function named(name: string, ref: string, value: string): Pick<Message, "params" | "refs"> {
  return { params: { [name]: value }, refs: { [name]: ref } };
}

function namedBoss(boss: Boss) {
  return named("boss", `boss.${boss.floor}.name`, boss.name);
}

function levelUpNote(leveled: number, level: number): Message[] {
  return leveled ? [{ key: "log.levelUp", params: { level } }] : [];
}

export async function signOutAction() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

export async function commitCrime(crimeId: string): Promise<ActionResult> {
  return takeTurn("err.crime", (player): Turn => {
    const { profile, now } = player;
    const crime = getCrime(crimeId);
    if (!crime) return refuse("err.unknownCrime");
    const blocked = blockedByStatus(player);
    if (blocked) return { refused: blocked };
    if (profile.nerve < crime.nerveCost) return refuse("err.nerve");

    spendBar(profile, "nerve", crime.nerveCost, now);

    const chance = clamp(
      crime.successChance + Math.floor(profile.dexterity / 8) + Math.floor(profile.nerve_max / 10),
      12,
      95,
    );
    const refs = { crime: `crime.${crime.id}.name` };

    if (rollPercent() <= chance) {
      const cash = rollRange(crime.cashMin, crime.cashMax);
      profile.cash += cash;
      profile.xp += crime.xp;
      const leveled = applyLevelUps(profile);
      Object.assign(profile, leveled.profile);
      return {
        kind: "crime",
        success: true,
        message: {
          key: "log.crime.success",
          params: { chance, cash, xp: crime.xp },
          refs,
          more: levelUpNote(leveled.leveled, profile.level),
        },
      };
    }

    spendBar(profile, "life", crime.failLife, now);
    const more: Message[] = [];
    if (profile.life <= 0) {
      profile.hospital_until = new Date(now + HOSPITAL_MS).toISOString();
      more.push({ key: "log.crime.burnout" });
    } else if (crime.jailChance > 0 && rollPercent() <= crime.jailChance) {
      profile.jail_until = new Date(now + crime.jailMs).toISOString();
      more.push({ key: "log.crime.pip" });
    }
    return {
      kind: "crime",
      success: false,
      message: { key: "log.crime.fail", params: { chance, life: crime.failLife }, refs, more },
    };
  });
}

export async function trainStat(stat: TrainStat): Promise<ActionResult> {
  return takeTurn("err.train", (player) => {
    const { profile, now } = player;
    if (!TRAIN_STATS.includes(stat)) return refuse("err.unknownTraining");
    const blocked = blockedByStatus(player);
    if (blocked) return { refused: blocked };
    if (profile.energy < TRAIN_COST) return refuse("err.energy");

    const morale = profile.happy_max > 0 ? profile.happy / profile.happy_max : 0;
    const gain = Math.max(1, Math.round(1 + morale * 2 + rollRange(0, 1)));

    spendBar(profile, "energy", TRAIN_COST, now);
    profile[stat] += gain;
    profile.happy = clamp(profile.happy - 1, 0, profile.happy_max);

    return {
      kind: "train",
      success: true,
      message: {
        key: "log.train",
        params: { gain, morale: (1 + morale).toFixed(2) },
        refs: { stat: `stat.${stat}` },
      },
      effects: { stat: { name: stat, gain } },
    };
  });
}

export async function fightBoss(floor: number): Promise<ActionResult> {
  return takeTurn("err.boss", async (player) => {
    const { profile, items, now } = player;
    if (!Number.isInteger(floor)) return refuse("err.bossMissing");
    const blocked = blockedByStatus(player);
    if (blocked) return { refused: blocked };

    const energyCost = fightCost(floor);
    if (profile.energy < energyCost) return refuse("err.fightEnergy", { n: energyCost });
    if (floor > profile.floor_unlocked) return refuse("err.floorLocked");

    const boss = await loadBoss(floor);
    if (!boss) return refuse("err.bossMissing");

    spendBar(profile, "energy", energyCost, now);

    const bonus = equippedBonuses(profile, items);
    const outcome = resolveFight(
      {
        name: profile.username,
        hp: profile.life,
        strength: profile.strength + bonus.str,
        defense: profile.defense + bonus.def,
        speed: profile.speed + bonus.spd,
        dexterity: profile.dexterity + bonus.dex,
      },
      boss,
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

    if (!outcome.won) {
      profile.hospital_until = new Date(now + HOSPITAL_MS).toISOString();
      return {
        kind: "boss",
        success: false,
        message: { key: "log.boss.lose", ...namedBoss(boss) },
        fight,
      };
    }

    profile.cash += boss.cash_reward;
    profile.xp += boss.xp_reward;
    const firstClear = floor === profile.floor_unlocked;
    if (firstClear) {
      profile.job_title = boss.job_title;
      if (floor < 5) profile.floor_unlocked = floor + 1;
    }
    const leveled = applyLevelUps(profile);
    Object.assign(profile, leveled.profile);
    const unlock: Message[] =
      firstClear && floor < 5 ? [{ key: "log.boss.unlock", params: { floor: floor + 1 } }] : [];
    const { params, refs } = namedBoss(boss);
    return {
      kind: "boss",
      success: true,
      message: {
        key: "log.boss.win",
        params: { ...params, cash: boss.cash_reward, xp: boss.xp_reward },
        refs,
        more: [...unlock, ...levelUpNote(leveled.leveled, profile.level)],
      },
      fight,
    };
  });
}

export async function buyItem(itemId: number): Promise<ActionResult> {
  return takeTurn("err.buy", ({ profile, items, inventory }) => {
    const item = items.find((row) => row.id === itemId);
    if (!item) return refuse("err.itemMissing");
    const refused = purchaseRefusal(profile, item);
    if (refused) return { refused };
    if (item.kind !== "consumable" && inventoryQty(inventory, item.id) > 0) {
      return refuse("err.owned");
    }

    profile.cash -= item.price;
    const more: Message[] = [];
    if (item.slug === "desk-gadgets") {
      profile.happy = clamp(profile.happy + item.happy_delta, 0, profile.happy_max);
      more.push({ key: "log.shop.morale", params: { n: item.happy_delta } });
    }

    const { params, refs } = namedItem(item);
    return {
      kind: "shop",
      success: true,
      message: { key: "log.shop.buy", params: { ...params, price: item.price }, refs, more },
      item: { id: item.id, delta: 1 },
    };
  });
}

export async function consumeItem(itemId: number): Promise<ActionResult> {
  return takeTurn("err.use", ({ profile, items, inventory, jailActive, hospitalActive }) => {
    const item = items.find((row) => row.id === itemId);
    if (!item) return refuse("err.itemMissing");
    if (item.kind !== "consumable") return refuse("err.equipInstead");
    if (inventoryQty(inventory, item.id) < 1) return refuse("err.notOwned");
    if (item.clears_hospital && !hospitalActive) return refuse("err.mcOnly");
    if (item.clears_jail && !jailActive) return refuse("err.pillOnly");

    applyItem(profile, item);

    return {
      kind: "item",
      success: true,
      message: { key: "log.item.use", ...namedItem(item) },
      item: { id: item.id, delta: -1 },
    };
  });
}

/** Leaves the ward or detention in one step, buying the item first if it is not owned. */
export async function escapeLockout(lockout: Lockout, until: string): Promise<ActionResult> {
  return takeTurn("err.escape", ({ profile, items, inventory }) => {
    const item = isLockout(lockout) ? escapeItem(items, lockout) : undefined;
    if (!item) return refuse("err.itemMissing");

    const owned = inventoryQty(inventory, item.id);
    const result = planEscape(profile, item, owned, lockout, until, Date.now());
    if ("refused" in result) return result;
    return { kind: "item", success: true, ...result };
  });
}

export async function equipItem(itemId: number): Promise<ActionResult> {
  return takeTurn("err.equip", ({ profile, items, inventory }) => {
    const item = items.find((row) => row.id === itemId);
    if (!item) return refuse("err.itemMissing");
    if (item.kind === "consumable") return refuse("err.useInstead");
    if (inventoryQty(inventory, item.id) < 1) return refuse("err.buyFirst");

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

export async function takeBathroomBreak(): Promise<ActionResult> {
  return takeTurn("err.break", ({ profile, now }) => {
    if (profile.bathroom_ready_at && Date.parse(profile.bathroom_ready_at) > now) {
      return refuse("err.stall");
    }

    profile.happy = clamp(profile.happy + 20, 0, profile.happy_max);
    profile.bathroom_ready_at = new Date(now + BATHROOM_COOLDOWN_MS).toISOString();
    return { kind: "break", success: true, message: { key: "log.break" } };
  });
}
