import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import {
  getSupabaseAnonKey,
  getSupabaseUrl,
  isSupabaseConfigured,
} from "@/lib/config";
import { findAccount, verifiedPlayerId } from "@/lib/supabase/session";

const AUTH_PARAMS = ["code", "token_hash", "error_code"];

export async function updateSession(request: NextRequest) {
  if (!isSupabaseConfigured()) {
    return NextResponse.next({ request });
  }

  // Supabase sends players to the bare Site URL when the address they started
  // from is not on its redirect allow list. Finish the sign-in from there too.
  const { pathname, searchParams } = request.nextUrl;
  if (pathname === "/" && AUTH_PARAMS.some((name) => searchParams.has(name))) {
    const redirect = request.nextUrl.clone();
    redirect.pathname = "/auth/callback";
    return NextResponse.redirect(redirect);
  }

  let response = NextResponse.next({ request });
  const url = getSupabaseUrl();
  const key = getSupabaseAnonKey();
  if (!url || !key) return response;

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
      },
    },
  });

  const playerId = await verifiedPlayerId(supabase);
  const path = request.nextUrl.pathname;

  if (!playerId && path === "/") {
    const redirect = request.nextUrl.clone();
    redirect.pathname = "/login";
    return NextResponse.redirect(redirect);
  }

  // A deleted player's token still passes the first check. Sending them back to
  // "/" would send them straight here again.
  if (playerId && path === "/login" && (await findAccount(supabase))) {
    const redirect = request.nextUrl.clone();
    redirect.pathname = "/";
    return NextResponse.redirect(redirect);
  }

  return response;
}
