import type { SupabaseClient, User } from "@supabase/supabase-js";

/**
 * The login check for every page and action: the signed-in player's id, or null.
 *
 * It renews a session that is about to expire, then checks the token's signature
 * and expiry here instead of asking Supabase, which would be a slow trip on every
 * click. So a token still counts until it expires, at most an hour later by
 * default, after its account is deleted or signed out on another device. Use
 * `findAccount` where that matters.
 */
export async function verifiedPlayerId(supabase: SupabaseClient): Promise<string | null> {
  try {
    const { data } = await supabase.auth.getClaims();
    return data?.claims.sub || null;
  } catch {
    // Forged tokens can name an algorithm that the check cannot run at all.
    return null;
  }
}

/** Asks Supabase for the signed-in account. Null when it was deleted or signed out. */
export async function findAccount(supabase: SupabaseClient): Promise<User | null> {
  const { data } = await supabase.auth.getUser();
  return data.user;
}
