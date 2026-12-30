import { isAuthPKCECodeVerifierMissingError } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/config";

function safeNextPath(value: string | null): string {
  if (!value) return "/";
  if (!value.startsWith("/") || value.startsWith("//")) return "/";
  return value;
}

/** `next start` puts localhost in `request.url`, whatever host the browser asked for. */
function browserOrigin(request: Request): string {
  const { protocol, host } = new URL(request.url);
  const asked = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  return `${protocol}//${asked ?? host}`;
}

export async function GET(request: Request) {
  const origin = browserOrigin(request);
  const { searchParams } = new URL(request.url);
  const toLogin = (error: string) => NextResponse.redirect(`${origin}/login?error=${error}`);
  const toNext = () => NextResponse.redirect(`${origin}${safeNextPath(searchParams.get("next"))}`);

  if (!isSupabaseConfigured()) return toLogin("unconfigured");

  // Links from the custom email template. They work on any device.
  const tokenHash = searchParams.get("token_hash");
  if (tokenHash) {
    const supabase = await createClient();
    const { error } = await supabase.auth.verifyOtp({ type: "email", token_hash: tokenHash });
    if (!error) return toNext();
    return toLogin(error.code === "otp_expired" ? "link-expired" : "failed");
  }

  // Google, and links from Supabase's default email template. The code only
  // works in the browser that started the sign-in, but by the time an email
  // link gets here Supabase has already confirmed the address.
  const code = searchParams.get("code");
  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return toNext();
    if (isAuthPKCECodeVerifierMissingError(error) || error.code === "bad_code_verifier") {
      return toLogin("other-browser");
    }
  }

  return toLogin(searchParams.get("error_code") === "otp_expired" ? "link-expired" : "oauth");
}
