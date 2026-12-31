import { encodeMessage, isMessageKey, type Message } from "@/i18n/message";
import { isServiceRoleConfigured, isSupabaseConfigured } from "@/lib/config";
import { clearLeftovers } from "@/lib/events";
import type { PickedName } from "@/lib/display-name";
import type { Loot } from "@/lib/gear";
import { showcaseRefusal } from "@/lib/achievements";
import { type Counts, type MemoGroup, countGroups } from "@/lib/memo-counts";
import { withChanges } from "@/lib/items";
import { applyRegen, toCurrentCurve } from "@/lib/regen";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { findAccount, verifiedPlayerId } from "@/lib/supabase/session";
import type {
  ActionLog,
  Boss,
  GameSnapshot,
  InventoryRow,
  Item,
  ItemChange,
  Profile,
} from "@/lib/types";

const PROFILE_COLUMNS =
  "id, username, name_key, renamed_at, cash, xp, level, energy, energy_max, nerve, nerve_max, happy, happy_max, life, life_max, strength, defense, speed, dexterity, job_title, floor_unlocked, equipped_weapon_id, equipped_armor_id, energy_updated_at, nerve_updated_at, life_updated_at, jail_until, hospital_until, bathroom_ready_at, created_at, updated_at, version, xp_curve, boss_ready_at, drinks_today, drinks_day, boss_wins, drop_misses, payout_day, event, boosts, achievements, counts, showcase";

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
  const id = await verifiedPlayerId(supabase);
  if (!id) {
    return { error: "Not signed in." as const, user: null, supabase };
  }
  return { error: null, user: { id }, supabase };
}

async function ensureProfile(userId: string) {
  const admin = createServiceClient();

  const { error } = await admin.from("profiles").upsert(
    { id: userId, username: "worker" },
    { onConflict: "id", ignoreDuplicates: true },
  );
  if (error) {
    throw dbError(error);
  }
}

/**
 * An item without text is newer than this server: the SQL runs before the
 * deploy. It stays out of the game until the server that knows it is live.
 */
function knownItems(items: Item[]): Item[] {
  return items.filter((item) => isMessageKey(`item.${item.slug}.name`));
}

/** Read only. Regen is worked out for display here; only actions save it. */
export async function loadGameSnapshot(): Promise<
  | { ok: true; snapshot: GameSnapshot }
  | { ok: false; reason: "unnamed" }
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
    // Either a new account without a save file, or a deleted one.
    const account = await findAccount(supabase);
    if (!account) {
      return { ok: false, reason: "unauthenticated", message: "Not signed in." };
    }
    if (!isServiceRoleConfigured()) {
      return {
        ok: false,
        reason: "error",
        message:
          "No profile row yet. Apply supabase/schema.sql and set SUPABASE_SERVICE_ROLE_KEY.",
      };
    }
    await ensureProfile(account.id);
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

  if (!profile.name_key) return { ok: false, reason: "unnamed" };

  const now = Date.now();
  const regen = applyRegen(toCurrentCurve(profile as Profile), now);

  // Players may only read part of the catalog. See the policies in schema.sql.
  const catalog = isServiceRoleConfigured() ? createServiceClient() : supabase;
  const [{ data: items }, { data: inventory }, { data: bosses }, { data: logs }] =
    await Promise.all([
      catalog.from("items").select("*").order("id"),
      supabase.from("player_inventory").select("*").eq("user_id", auth.user.id),
      catalog.from("bosses").select("*").order("floor"),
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
      items: knownItems(items ?? []),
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
  /** What went with an event that is over. Already done here, and saved by the next action. */
  leftovers: Loot;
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
  const regen = applyRegen(toCurrentCurve(profile as Profile), now);

  // Read after the profile, never alongside it. If the inventory changes in
  // between, the profile version has moved on too and commitAction refuses.
  const [items, inventory] = await Promise.all([
    admin.from("items").select("*").order("id"),
    admin.from("player_inventory").select("*").eq("user_id", userId),
  ]);

  if (items.error) throw dbError(items.error);
  if (inventory.error) throw dbError(inventory.error);

  const known = knownItems(items.data);
  const owned = inventory.data as InventoryRow[];
  const leftovers = clearLeftovers(regen.profile, known, owned, now);

  return {
    profile: regen.profile,
    items: known,
    inventory: withChanges(owned, leftovers.items),
    leftovers,
    jailActive: regen.jailActive,
    hospitalActive: regen.hospitalActive,
    now,
  };
}

/**
 * Counts the memos from before achievements. Read after the profile: a memo
 * saved in between moves its version on, so commitAction refuses the result.
 */
export async function countOldMemos(userId: string, items: Item[]): Promise<Counts> {
  const { data, error } = await createServiceClient().rpc("group_memos", { p_user: userId });
  if (error) throw dbError(error);
  return countGroups(data as MemoGroup[], items);
}

/**
 * Puts these achievements on the desk, or says why not. Saved without
 * commit_action, because it is not an action and leaves no memo. It needs no
 * version either: an achievement that is earned stays earned.
 */
export async function saveShowcase(userId: string, ids: string[]): Promise<Message | null> {
  const admin = createServiceClient();
  const { data, error } = await admin
    .from("profiles")
    .select("name_key, achievements")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw dbError(error);
  if (!data) throw new Error("Profile not found.");
  if (!data.name_key) return { key: "err.nameFirst" };
  const refused = showcaseRefusal(data.achievements, ids);
  if (refused) return refused;
  const saved = await admin.from("profiles").update({ showcase: ids }).eq("id", userId);
  if (saved.error) throw dbError(saved.error);
  return null;
}

export async function loadBosses(): Promise<Boss[]> {
  const { data, error } = await createServiceClient().from("bosses").select("*").order("floor");
  if (error) throw dbError(error);
  return data as Boss[];
}

export function blockedByStatus({
  jailActive,
  hospitalActive,
}: Pick<Player, "jailActive" | "hospitalActive">): Message | null {
  if (hospitalActive) return { key: "err.hospital" };
  if (jailActive) return { key: "err.jail" };
  return null;
}

/**
 * Saves the profile, the item changes and the memo together, or none of them.
 * Returns false when the player changed after `profile` was loaded. What was
 * earned goes apart from the profile, so that a database that cannot store it
 * refuses the save. The profile's cash already has the rewards in it. Only
 * `renamed` saves the name, through a function of its own for the same reason:
 * without it, the save is refused instead of charging for a name that stays.
 */
export async function commitAction(
  { achievements, counts, ...profile }: Profile,
  kind: string,
  message: Message,
  items: ItemChange[] = [],
  renamed = false,
): Promise<boolean> {
  const save = renamed ? "commit_rename" : "commit_action";
  const { data, error } = await createServiceClient().rpc(save, {
    p_user: profile.id,
    p_version: profile.version,
    p_profile: profile,
    p_items: items.map(({ id, delta, dropped, upgraded }) => ({
      item: id,
      delta,
      dropped: dropped ? delta : 0,
      upgraded: upgraded ? 1 : 0,
    })),
    p_kind: kind,
    p_message: encodeMessage(message),
    p_achievements: achievements,
    p_counts: counts,
  });
  if (error) throw dbError(error);
  return data === true;
}

/**
 * Gives a player without a name the one `readName` accepted. The unique index
 * lets a single player have it, and the filter only finds one who has none.
 */
export async function saveName(userId: string, { name, key }: PickedName): Promise<Message | null> {
  const admin = createServiceClient();
  const { data, error } = await admin
    .from("profiles")
    .update({ username: name, name_key: key })
    .eq("id", userId)
    .is("name_key", null)
    .select("id");
  if (error) throw dbError(error);
  if (data.length > 0) return null;

  const found = await admin.from("profiles").select("id").eq("id", userId).maybeSingle();
  if (found.error) throw dbError(found.error);
  if (!found.data) throw new Error("Profile not found.");
  return { key: "name.have" };
}
