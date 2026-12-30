"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { resolveFight } from "@/lib/combat";
import { getCrime } from "@/lib/crimes";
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
import type { ActionResult, TrainStat } from "@/lib/types";

const TRAIN_COST = 5;
const TRAIN_LABELS: Record<TrainStat, string> = {
  strength: "Desk Flip (STR)",
  defense: "Thick Skin (DEF)",
  speed: "Alt-Tab Reflex (SPD)",
  dexterity: "Excel Mastery (DEX)",
};

function fail(message: string): ActionResult {
  return { ok: false, message };
}

function ok(message: string, fightLog?: string[]): ActionResult {
  return { ok: true, message, fightLog };
}

async function withPlayer() {
  const auth = await requireUser();
  if (!auth.user) {
    throw new Error(auth.error ?? "Not signed in.");
  }
  const loaded = await loadMutablePlayer(auth.user.id);
  return { userId: auth.user.id, ...loaded };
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
    if (!crime) return fail("Unknown office crime.");

    const { userId, profile, jailActive, hospitalActive } = await withPlayer();
    const blocked = blockedByStatus(jailActive, hospitalActive);
    if (blocked) return fail(blocked);
    if (profile.nerve < crime.nerveCost) {
      return fail("Not enough Audacity (摸鱼值).");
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
      const extra = leveled.leveled ? ` Level up! Now L${profile.level}.` : "";
      const message = `${crime.name} succeeded (${chance}%). +$${cash}, +${crime.xp} XP.${extra}`;
      await saveProfile(profile);
      await writeLog(userId, "crime", message);
      refresh();
      return ok(message);
    }

    profile.life = clamp(profile.life - crime.failLife, 0, profile.life_max);
    let message = `${crime.name} failed (${chance}%). Mental Health -${crime.failLife}.`;

    if (profile.life <= 0) {
      profile.life = 0;
      profile.hospital_until = new Date(Date.now() + HOSPITAL_MS).toISOString();
      message += " You burned out and were sent to the Burnout Ward.";
    } else if (crime.jailChance > 0 && rollPercent() <= crime.jailChance) {
      profile.jail_until = new Date(Date.now() + crime.jailMs).toISOString();
      message += " HR opened a PIP. Welcome to 小黑屋.";
    }

    await saveProfile(profile);
    await writeLog(userId, "crime", message);
    refresh();
    return ok(message);
  } catch (error) {
    return fail(error instanceof Error ? error.message : "Crime failed.");
  }
}

export async function trainStat(stat: TrainStat): Promise<ActionResult> {
  try {
    if (!TRAIN_LABELS[stat]) return fail("Unknown training.");
    const { userId, profile, jailActive, hospitalActive } = await withPlayer();
    const blocked = blockedByStatus(jailActive, hospitalActive);
    if (blocked) return fail(blocked);
    if (profile.energy < TRAIN_COST) {
      return fail("Not enough Coffee / Sanity.");
    }

    const morale = profile.happy_max > 0 ? profile.happy / profile.happy_max : 0;
    const gain = Math.max(1, Math.round(1 + morale * 2 + rollRange(0, 1)));

    profile.energy -= TRAIN_COST;
    profile.energy_updated_at = new Date().toISOString();
    profile[stat] += gain;
    profile.happy = clamp(profile.happy - 1, 0, profile.happy_max);

    const message = `Trained ${TRAIN_LABELS[stat]}: +${gain} (Morale x${(1 + morale).toFixed(2)}).`;
    await saveProfile(profile);
    await writeLog(userId, "train", message);
    refresh();
    return ok(message);
  } catch (error) {
    return fail(error instanceof Error ? error.message : "Training failed.");
  }
}

export async function fightBoss(floor: number): Promise<ActionResult> {
  try {
    const { userId, admin, profile, items, jailActive, hospitalActive } =
      await withPlayer();
    const blocked = blockedByStatus(jailActive, hospitalActive);
    if (blocked) return fail(blocked);

    const energyCost = 8 + floor * 2;
    if (profile.energy < energyCost) {
      return fail(`Need ${energyCost} Coffee / Sanity to start this fight.`);
    }
    if (floor > profile.floor_unlocked) {
      return fail("That floor is still locked.");
    }

    const { data: boss, error } = await admin
      .from("bosses")
      .select("*")
      .eq("floor", floor)
      .maybeSingle();
    if (error || !boss) return fail("Boss data is missing. Re-apply schema.sql.");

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
      const extra = leveled.leveled ? ` Level up! Now L${profile.level}.` : "";
      const unlock =
        firstClear && floor < 5 ? ` Floor ${floor + 1} unlocked.` : "";
      const message = `Beat ${boss.name}. +$${boss.cash_reward}, +${boss.xp_reward} XP.${unlock}${extra}`;
      await saveProfile(profile);
      await writeLog(userId, "boss", message);
      refresh();
      return ok(message, outcome.log);
    }

    profile.life = 0;
    profile.hospital_until = new Date(Date.now() + HOSPITAL_MS).toISOString();
    const message = `Lost to ${boss.name}. Sent to the Burnout Ward / Medical Leave.`;
    await saveProfile(profile);
    await writeLog(userId, "boss", message);
    refresh();
    return { ok: false, message, fightLog: outcome.log };
  } catch (error) {
    return fail(error instanceof Error ? error.message : "Fight failed.");
  }
}

export async function buyItem(itemId: number): Promise<ActionResult> {
  try {
    const { userId, profile, items, inventory } = await withPlayer();
    const item = items.find((row) => row.id === itemId);
    if (!item) return fail("Item not found.");
    if (profile.level < item.min_level) {
      return fail(`Reach level ${item.min_level} to buy ${item.name}.`);
    }
    if (profile.cash < item.price) return fail("Not enough cash.");

    if (item.kind !== "consumable" && inventoryQty(inventory, item.id) > 0) {
      return fail("You already own that gear.");
    }

    profile.cash -= item.price;
    await addInventory(userId, item.id, 1);

    if (item.slug === "desk-gadgets") {
      profile.happy = clamp(profile.happy + item.happy_delta, 0, profile.happy_max);
    }

    const extra =
      item.slug === "desk-gadgets" ? ` Morale +${item.happy_delta}.` : "";
    const message = `Bought ${item.name} (${item.name_zh}) for $${item.price}.${extra}`;
    await saveProfile(profile);
    await writeLog(userId, "shop", message);
    refresh();
    return ok(message);
  } catch (error) {
    return fail(error instanceof Error ? error.message : "Purchase failed.");
  }
}

export async function consumeItem(itemId: number): Promise<ActionResult> {
  try {
    const { userId, profile, items, inventory, hospitalActive, jailActive } =
      await withPlayer();
    const item = items.find((row) => row.id === itemId);
    if (!item) return fail("Item not found.");
    if (item.kind !== "consumable") return fail("Equip gear instead of using it.");
    if (inventoryQty(inventory, item.id) < 1) return fail("You do not have that item.");

    if (item.clears_hospital && !hospitalActive) {
      return fail("Fake MC only helps while you are in the Burnout Ward.");
    }
    if (item.clears_jail && !jailActive) {
      return fail("Efficient Pill only helps during HR Detention / PIP.");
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

    const message = `Used ${item.name} (${item.name_zh}).`;
    await saveProfile(profile);
    await writeLog(userId, "item", message);
    refresh();
    return ok(message);
  } catch (error) {
    return fail(error instanceof Error ? error.message : "Could not use item.");
  }
}

export async function equipItem(itemId: number): Promise<ActionResult> {
  try {
    const { userId, profile, items, inventory } = await withPlayer();
    const item = items.find((row) => row.id === itemId);
    if (!item) return fail("Item not found.");
    if (item.kind === "consumable") return fail("Consumables are used, not equipped.");
    if (inventoryQty(inventory, item.id) < 1) return fail("Buy it first.");

    if (item.kind === "weapon") profile.equipped_weapon_id = item.id;
    if (item.kind === "armor") profile.equipped_armor_id = item.id;

    const message = `Equipped ${item.name} (${item.name_zh}).`;
    await saveProfile(profile);
    await writeLog(userId, "gear", message);
    refresh();
    return ok(message);
  } catch (error) {
    return fail(error instanceof Error ? error.message : "Could not equip.");
  }
}

export async function takeBathroomBreak(): Promise<ActionResult> {
  try {
    const { userId, profile } = await withPlayer();
    const now = Date.now();
    if (profile.bathroom_ready_at && Date.parse(profile.bathroom_ready_at) > now) {
      return fail("The stall is occupied. Wait a moment.");
    }

    profile.happy = clamp(profile.happy + 20, 0, profile.happy_max);
    profile.bathroom_ready_at = new Date(now + BATHROOM_COOLDOWN_MS).toISOString();
    const message = "Long bathroom break. Scrolled in peace. Morale +20.";
    await saveProfile(profile);
    await writeLog(userId, "break", message);
    refresh();
    return ok(message);
  } catch (error) {
    return fail(error instanceof Error ? error.message : "Break failed.");
  }
}
