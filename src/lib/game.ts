import { encodeMessage, type Message } from "@/i18n/message";
import { equippedBonuses } from "@/lib/bonuses";
import { isServiceRoleConfigured, isSupabaseConfigured } from "@/lib/config";
import { applyRegen, clamp, levelFromXp } from "@/lib/regen";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import type {
  ActionLog,
  Boss,
  GameSnapshot,
  InventoryRow,
  Item,
  Profile,
} from "@/lib/types";

export { equippedBonuses };

const PROFILE_COLUMNS =
  "id, username, cash, xp, level, energy, energy_max, nerve, nerve_max, happy, happy_max, life, life_max, strength, defense, speed, dexterity, job_title, floor_unlocked, equipped_weapon_id, equipped_armor_id, energy_updated_at, nerve_updated_at, life_updated_at, jail_until, hospital_until, bathroom_ready_at, created_at, updated_at, version";

function dbError(error: { message: string; hint?: string | null }): Error {
  return new Error(error.hint ? `${error.message} ${error.hint}` : error.message);
}

function bathroomRemaining(profile: Profile, now: number): number {
  if (!profile.bathroom_ready_at) return 0;
  const ready = Date.parse(profile.bathroom_ready_at);
  if (!Number.isFinite(ready)) return 0;
  return Math.max(0, ready - now);
}

export async function requireUser() {
  if (!isSupabaseConfigured()) {
    return { error: "Supabase is not configured." as const, user: null, supabase: null };
  }
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) {
    return { error: "Not signed in." as const, user: null, supabase };
  }
  return { error: null, user, supabase };
}

async function ensureProfile(userId: string, email: string | undefined, username?: string) {
  const admin = createServiceClient();
  const fallbackName =
    username?.trim() || email?.split("@")[0] || "worker";

  const { error } = await admin.from("profiles").upsert(
    { id: userId, username: fallbackName },
    { onConflict: "id", ignoreDuplicates: true },
  );
  if (error) {
    throw dbError(error);
  }
}

/** Read only. Regen is worked out for display here; only actions save it. */
export async function loadGameSnapshot(): Promise<
  | { ok: true; snapshot: GameSnapshot }
  | { ok: false; reason: "unconfigured" | "unauthenticated" | "error"; message: string }
> {
  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      reason: "unconfigured",
      message: "Supabase environment variables are missing.",
    };
  }

  const auth = await requireUser();
  if (!auth.user || !auth.supabase) {
    return { ok: false, reason: "unauthenticated", message: "Not signed in." };
  }

  const supabase = auth.supabase;
  const firstLoad = await supabase
    .from("profiles")
    .select(PROFILE_COLUMNS)
    .eq("id", auth.user.id)
    .maybeSingle();
  let profile = firstLoad.data;
  const error = firstLoad.error;

  if (error) {
    return { ok: false, reason: "error", message: error.message };
  }

  if (!profile) {
    if (!isServiceRoleConfigured()) {
      return {
        ok: false,
        reason: "error",
        message:
          "No profile row yet. Apply supabase/schema.sql and set SUPABASE_SERVICE_ROLE_KEY.",
      };
    }
    await ensureProfile(
      auth.user.id,
      auth.user.email,
      typeof auth.user.user_metadata?.username === "string"
        ? auth.user.user_metadata.username
        : undefined,
    );
    const retry = await supabase
      .from("profiles")
      .select(PROFILE_COLUMNS)
      .eq("id", auth.user.id)
      .maybeSingle();
    profile = retry.data;
    if (!profile) {
      return { ok: false, reason: "error", message: "Could not create a profile." };
    }
  }

  const now = Date.now();
  const regen = applyRegen(profile as Profile, now);

  const [{ data: items }, { data: inventory }, { data: bosses }, { data: logs }] =
    await Promise.all([
      supabase.from("items").select("*").order("id"),
      supabase.from("player_inventory").select("*").eq("user_id", auth.user.id),
      supabase.from("bosses").select("*").order("floor"),
      supabase
        .from("action_logs")
        .select("*")
        .eq("user_id", auth.user.id)
        .order("created_at", { ascending: false })
        .limit(12),
    ]);

  return {
    ok: true,
    snapshot: {
      profile: regen.profile,
      items: (items ?? []) as Item[],
      inventory: (inventory ?? []) as InventoryRow[],
      bosses: (bosses ?? []) as Boss[],
      logs: (logs ?? []) as ActionLog[],
      jailActive: regen.jailActive,
      hospitalActive: regen.hospitalActive,
      jailRemainingMs: regen.jailRemainingMs,
      hospitalRemainingMs: regen.hospitalRemainingMs,
      bathroomRemainingMs: bathroomRemaining(regen.profile, now),
      serviceRoleReady: isServiceRoleConfigured(),
      serverNow: now,
    },
  };
}

export type Player = {
  profile: Profile;
  items: Item[];
  inventory: InventoryRow[];
  jailActive: boolean;
  hospitalActive: boolean;
  /** The moment the profile was brought up to date. Use it for every timer. */
  now: number;
};

export async function loadMutablePlayer(userId: string): Promise<Player> {
  if (!isServiceRoleConfigured()) {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY is missing. Game mutations need the server-only key.",
    );
  }

  const admin = createServiceClient();
  const { data: profile, error } = await admin
    .from("profiles")
    .select(PROFILE_COLUMNS)
    .eq("id", userId)
    .maybeSingle();

  if (error) throw dbError(error);
  if (!profile) throw new Error("Profile not found.");

  const now = Date.now();
  const regen = applyRegen(profile as Profile, now);

  // Read after the profile, never alongside it. If the inventory changes in
  // between, the profile version has moved on too and commitAction refuses.
  const [items, inventory] = await Promise.all([
    admin.from("items").select("*").order("id"),
    admin.from("player_inventory").select("*").eq("user_id", userId),
  ]);

  if (items.error) throw dbError(items.error);
  if (inventory.error) throw dbError(inventory.error);

  return {
    profile: regen.profile,
    items: items.data as Item[],
    inventory: inventory.data as InventoryRow[],
    jailActive: regen.jailActive,
    hospitalActive: regen.hospitalActive,
    now,
  };
}

export async function loadBoss(floor: number): Promise<Boss | null> {
  const { data, error } = await createServiceClient()
    .from("bosses")
    .select("*")
    .eq("floor", floor)
    .maybeSingle();
  if (error) throw dbError(error);
  return data as Boss | null;
}

export function blockedByStatus({
  jailActive,
  hospitalActive,
}: Pick<Player, "jailActive" | "hospitalActive">): Message | null {
  if (hospitalActive) return { key: "err.hospital" };
  if (jailActive) return { key: "err.jail" };
  return null;
}

export function applyLevelUps(profile: Profile): { profile: Profile; leveled: number } {
  const nextLevel = levelFromXp(profile.xp);
  if (nextLevel <= profile.level) {
    return { profile, leveled: 0 };
  }
  const gained = nextLevel - profile.level;
  const updated: Profile = {
    ...profile,
    level: nextLevel,
    energy_max: profile.energy_max + gained * 5,
    nerve_max: profile.nerve_max + gained,
    happy_max: profile.happy_max + gained * 2,
    life_max: profile.life_max + gained * 5,
    energy: clamp(profile.energy + gained * 5, 0, profile.energy_max + gained * 5),
    nerve: clamp(profile.nerve + gained, 0, profile.nerve_max + gained),
    life: clamp(profile.life + gained * 5, 0, profile.life_max + gained * 5),
  };
  return { profile: updated, leveled: gained };
}

/**
 * Saves the profile, the item change and the memo together, or none of them.
 * Returns false when the player changed after `profile` was loaded.
 */
export async function commitAction(
  profile: Profile,
  kind: string,
  message: Message,
  item?: { id: number; delta: number },
): Promise<boolean> {
  const { data, error } = await createServiceClient().rpc("commit_action", {
    p_user: profile.id,
    p_version: profile.version,
    p_profile: profile,
    p_item: item?.id ?? null,
    p_delta: item?.delta ?? 0,
    p_kind: kind,
    p_message: encodeMessage(message),
  });
  if (error) throw dbError(error);
  return data === true;
}

export function inventoryQty(inventory: InventoryRow[], itemId: number): number {
  return inventory.find((row) => row.item_id === itemId)?.quantity ?? 0;
}
