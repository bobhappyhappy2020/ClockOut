"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { toErrorMessage } from "@/i18n/errors";
import { encodeMessage, type Message, type MessageKey } from "@/i18n/message";
import { resolveFight } from "@/lib/combat";
import { TRAIN_COST, fightCost } from "@/lib/costs";
import { getCrime } from "@/lib/crimes";
import { profileEffects } from "@/lib/effects";
import {
  addInventory,
  applyLevelUps,
  blockedByStatus,
  equippedBonuses,
  inventoryQty,
  loadMutablePlayer,
  requireUser,
  saveProfile,
  writeLog,
} from "@/lib/game";
import { BATHROOM_COOLDOWN_MS, HOSPITAL_MS, clamp } from "@/lib/regen";
import { rollPercent, rollRange } from "@/lib/rng";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult, Boss, Item, TrainStat } from "@/lib/types";

const TRAIN_STATS: readonly TrainStat[] = ["strength", "defense", "speed", "dexterity"];

function fail(key: MessageKey, params?: Message["params"]): ActionResult {
  return { ok: false, message: { key, params } };
}

function crash(error: unknown, fallback: MessageKey): ActionResult {
  return { ok: false, message: toErrorMessage(error, fallback) };
}

function named(name: string, ref: string, value: string): Pick<Message, "params" | "refs"> {
  return { params: { [name]: value }, refs: { [name]: ref } };
}

function namedItem(item: Item) {
  return named("item", `item.${item.slug}.name`, item.name);
}

function namedBoss(boss: Boss) {
  return named("boss", `boss.${boss.floor}.name`, boss.name);
}

function levelUpNote(leveled: number, level: number): Message[] {
  return leveled ? [{ key: "log.levelUp", params: { level } }] : [];
}

async function withPlayer() {
  const auth = await requireUser();
  if (!auth.user) {
    throw new Error(auth.error ?? "Not signed in.");
  }
  const loaded = await loadMutablePlayer(auth.user.id);
  return { userId: auth.user.id, before: { ...loaded.profile }, ...loaded };
}

function refresh() {
  revalidatePath("/");
}

export async function signOutAction() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

export async function commitCrime(crimeId: string): Promise<ActionResult> {
  try {
    const crime = getCrime(crimeId);
    if (!crime) return fail("err.unknownCrime");

    const { userId, before, profile, jailActive, hospitalActive } = await withPlayer();
    const blocked = blockedByStatus(jailActive, hospitalActive);
    if (blocked) return { ok: false, message: blocked };
    if (profile.nerve < crime.nerveCost) {
      return fail("err.nerve");
    }

    const nowIso = new Date().toISOString();
    profile.nerve -= crime.nerveCost;
    profile.nerve_updated_at = nowIso;

    const chance = clamp(
      crime.successChance + Math.floor(profile.dexterity / 8) + Math.floor(profile.nerve_max / 10),
      12,
      95,
    );
    const success = rollPercent() <= chance;

    if (success) {
      const cash = rollRange(crime.cashMin, crime.cashMax);
      profile.cash += cash;
      profile.xp += crime.xp;
      const leveled = applyLevelUps(profile);
      Object.assign(profile, leveled.profile);
      const message: Message = {
        key: "log.crime.success",
        params: { chance, cash, xp: crime.xp },
        refs: { crime: `crime.${crime.id}.name` },
        more: levelUpNote(leveled.leveled, profile.level),
      };
      await saveProfile(profile);
      await writeLog(userId, "crime", encodeMessage(message));
      refresh();
      return { ok: true, success: true, message, effects: profileEffects(before, profile) };
    }

    profile.life = clamp(profile.life - crime.failLife, 0, profile.life_max);
    const more: Message[] = [];
    const message: Message = {
      key: "log.crime.fail",
      params: { chance, life: crime.failLife },
      refs: { crime: `crime.${crime.id}.name` },
      more,
    };

    if (profile.life <= 0) {
      profile.life = 0;
      profile.hospital_until = new Date(Date.now() + HOSPITAL_MS).toISOString();
      more.push({ key: "log.crime.burnout" });
    } else if (crime.jailChance > 0 && rollPercent() <= crime.jailChance) {
      profile.jail_until = new Date(Date.now() + crime.jailMs).toISOString();
      more.push({ key: "log.crime.pip" });
    }

    await saveProfile(profile);
    await writeLog(userId, "crime", encodeMessage(message));
    refresh();
    return { ok: true, success: false, message, effects: profileEffects(before, profile) };
  } catch (error) {
    return crash(error, "err.crime");
  }
}

export async function trainStat(stat: TrainStat): Promise<ActionResult> {
  try {
    if (!TRAIN_STATS.includes(stat)) return fail("err.unknownTraining");
    const { userId, before, profile, jailActive, hospitalActive } = await withPlayer();
    const blocked = blockedByStatus(jailActive, hospitalActive);
    if (blocked) return { ok: false, message: blocked };
    if (profile.energy < TRAIN_COST) {
      return fail("err.energy");
    }

    const morale = profile.happy_max > 0 ? profile.happy / profile.happy_max : 0;
    const gain = Math.max(1, Math.round(1 + morale * 2 + rollRange(0, 1)));

    profile.energy -= TRAIN_COST;
    profile.energy_updated_at = new Date().toISOString();
    profile[stat] += gain;
    profile.happy = clamp(profile.happy - 1, 0, profile.happy_max);

    const message: Message = {
      key: "log.train",
      params: { gain, morale: (1 + morale).toFixed(2) },
      refs: { stat: `stat.${stat}` },
    };
    await saveProfile(profile);
    await writeLog(userId, "train", encodeMessage(message));
    refresh();
    return {
      ok: true,
      success: true,
      message,
      effects: { ...profileEffects(before, profile), stat: { name: stat, gain } },
    };
  } catch (error) {
    return crash(error, "err.train");
  }
}

export async function fightBoss(floor: number): Promise<ActionResult> {
  try {
    const { userId, before, admin, profile, items, jailActive, hospitalActive } =
      await withPlayer();
    const blocked = blockedByStatus(jailActive, hospitalActive);
    if (blocked) return { ok: false, message: blocked };

    const energyCost = fightCost(floor);
    if (profile.energy < energyCost) {
      return fail("err.fightEnergy", { n: energyCost });
    }
    if (floor > profile.floor_unlocked) {
      return fail("err.floorLocked");
    }

    const { data: boss, error } = await admin
      .from("bosses")
      .select("*")
      .eq("floor", floor)
      .maybeSingle();
    if (error || !boss) return fail("err.bossMissing");

    profile.energy -= energyCost;
    profile.energy_updated_at = new Date().toISOString();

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

    const fight = {
      floor,
      won: outcome.won,
      playerHp: profile.life,
      playerHpMax: profile.life_max,
      bossHpMax: boss.hp,
      turns: outcome.turns,
      log: outcome.log,
    };
    profile.life = outcome.playerHp;

    if (outcome.won) {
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
        firstClear && floor < 5
          ? [{ key: "log.boss.unlock", params: { floor: floor + 1 } }]
          : [];
      const { params, refs } = namedBoss(boss);
      const message: Message = {
        key: "log.boss.win",
        params: { ...params, cash: boss.cash_reward, xp: boss.xp_reward },
        refs,
        more: [...unlock, ...levelUpNote(leveled.leveled, profile.level)],
      };
      await saveProfile(profile);
      await writeLog(userId, "boss", encodeMessage(message));
      refresh();
      return {
        ok: true,
        success: true,
        message,
        effects: profileEffects(before, profile),
        fight,
      };
    }

    profile.life = 0;
    profile.hospital_until = new Date(Date.now() + HOSPITAL_MS).toISOString();
    const message: Message = { key: "log.boss.lose", ...namedBoss(boss) };
    await saveProfile(profile);
    await writeLog(userId, "boss", encodeMessage(message));
    refresh();
    return {
      ok: true,
      success: false,
      message,
      effects: profileEffects(before, profile),
      fight,
    };
  } catch (error) {
    return crash(error, "err.boss");
  }
}

export async function buyItem(itemId: number): Promise<ActionResult> {
  try {
    const { userId, before, profile, items, inventory } = await withPlayer();
    const item = items.find((row) => row.id === itemId);
    if (!item) return fail("err.itemMissing");
    if (profile.level < item.min_level) {
      const { params, refs } = namedItem(item);
      return {
        ok: false,
        message: { key: "err.itemLevel", params: { ...params, level: item.min_level }, refs },
      };
    }
    if (profile.cash < item.price) return fail("err.cash");

    if (item.kind !== "consumable" && inventoryQty(inventory, item.id) > 0) {
      return fail("err.owned");
    }

    profile.cash -= item.price;
    await addInventory(userId, item.id, 1);

    if (item.slug === "desk-gadgets") {
      profile.happy = clamp(profile.happy + item.happy_delta, 0, profile.happy_max);
    }

    const { params, refs } = namedItem(item);
    const message: Message = {
      key: "log.shop.buy",
      params: { ...params, price: item.price },
      refs,
      more:
        item.slug === "desk-gadgets"
          ? [{ key: "log.shop.morale", params: { n: item.happy_delta } }]
          : [],
    };
    await saveProfile(profile);
    await writeLog(userId, "shop", encodeMessage(message));
    refresh();
    return { ok: true, success: true, message, effects: profileEffects(before, profile) };
  } catch (error) {
    return crash(error, "err.buy");
  }
}

export async function consumeItem(itemId: number): Promise<ActionResult> {
  try {
    const { userId, before, profile, items, inventory, hospitalActive, jailActive } =
      await withPlayer();
    const item = items.find((row) => row.id === itemId);
    if (!item) return fail("err.itemMissing");
    if (item.kind !== "consumable") return fail("err.equipInstead");
    if (inventoryQty(inventory, item.id) < 1) return fail("err.notOwned");

    if (item.clears_hospital && !hospitalActive) {
      return fail("err.mcOnly");
    }
    if (item.clears_jail && !jailActive) {
      return fail("err.pillOnly");
    }

    await addInventory(userId, item.id, -1);

    if (item.clears_hospital) {
      profile.hospital_until = null;
      profile.life = profile.life_max;
    }
    if (item.clears_jail) {
      profile.jail_until = null;
    }

    profile.energy = clamp(profile.energy + item.energy_delta, 0, profile.energy_max);
    profile.happy = clamp(profile.happy + item.happy_delta, 0, profile.happy_max);
    profile.life = clamp(profile.life + item.life_delta, 0, profile.life_max);
    if (item.energy_delta > 0) {
      profile.energy_updated_at = new Date().toISOString();
    }

    const message: Message = { key: "log.item.use", ...namedItem(item) };
    await saveProfile(profile);
    await writeLog(userId, "item", encodeMessage(message));
    refresh();
    return { ok: true, success: true, message, effects: profileEffects(before, profile) };
  } catch (error) {
    return crash(error, "err.use");
  }
}

export async function equipItem(itemId: number): Promise<ActionResult> {
  try {
    const { userId, profile, items, inventory } = await withPlayer();
    const item = items.find((row) => row.id === itemId);
    if (!item) return fail("err.itemMissing");
    if (item.kind === "consumable") return fail("err.useInstead");
    if (inventoryQty(inventory, item.id) < 1) return fail("err.buyFirst");

    if (item.kind === "weapon") profile.equipped_weapon_id = item.id;
    if (item.kind === "armor") profile.equipped_armor_id = item.id;

    const message: Message = { key: "log.gear.equip", ...namedItem(item) };
    await saveProfile(profile);
    await writeLog(userId, "gear", encodeMessage(message));
    refresh();
    return { ok: true, success: true, message, effects: { equipped: true } };
  } catch (error) {
    return crash(error, "err.equip");
  }
}

export async function takeBathroomBreak(): Promise<ActionResult> {
  try {
    const { userId, before, profile } = await withPlayer();
    const now = Date.now();
    if (profile.bathroom_ready_at && Date.parse(profile.bathroom_ready_at) > now) {
      return fail("err.stall");
    }

    profile.happy = clamp(profile.happy + 20, 0, profile.happy_max);
    profile.bathroom_ready_at = new Date(now + BATHROOM_COOLDOWN_MS).toISOString();
    const message: Message = { key: "log.break" };
    await saveProfile(profile);
    await writeLog(userId, "break", encodeMessage(message));
    refresh();
    return { ok: true, success: true, message, effects: profileEffects(before, profile) };
  } catch (error) {
    return crash(error, "err.break");
  }
}
