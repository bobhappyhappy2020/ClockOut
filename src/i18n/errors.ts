import type { Message, MessageKey } from "@/i18n/message";

const KNOWN: Array<[RegExp, MessageKey]> = [
  [/^SUPABASE_SERVICE_ROLE_KEY has role/, "err.serviceRoleWrong"],
  [/^SUPABASE_SERVICE_ROLE_KEY is/, "err.serviceRoleMissing"],
  [/^column [\w.]+ does not exist|^Could not find the .* in the schema cache/, "err.databaseOutdated"],
  [/"profiles_name_key_idx"/, "name.taken"],
  [/^No profile row yet/, "err.noProfileSetup"],
  [/^Not signed in/, "err.signedOut"],
  [/^Supabase is not configured|^Supabase environment variables/, "err.unconfigured"],
  [/^Profile not found/, "err.noProfile"],
  [/^Could not create a profile/, "err.createProfile"],
  [/^Failed to fetch|^NetworkError|^Load failed|fetch failed/, "err.network"],
];

/**
 * Turns a thrown error into a message for the player. `detail` keeps the raw
 * text whenever the sentence alone would hide what the server reported.
 */
export function toErrorMessage(error: unknown, fallback: MessageKey = "err.generic"): Message {
  const text = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const denied = text.match(/permission denied for (?:table|relation) (\w+)/);
  if (denied) {
    return { key: "err.permission", params: { table: denied[1], detail: text } };
  }
  const known = KNOWN.find(([pattern]) => pattern.test(text));
  if (known) return { key: known[1] };
  return text ? { key: fallback, params: { detail: text } } : { key: fallback };
}

const AUTH_CODES: Record<string, MessageKey> = {
  invalid_credentials: "auth.invalid",
  email_not_confirmed: "auth.unconfirmed",
  user_already_exists: "auth.exists",
  email_exists: "auth.exists",
  weak_password: "auth.weak",
  email_address_invalid: "auth.email",
  validation_failed: "auth.email",
  over_request_rate_limit: "auth.rate",
  over_email_send_rate_limit: "auth.rate",
  signup_disabled: "auth.signupOff",
  email_provider_disabled: "auth.providerOff",
  provider_disabled: "auth.providerOff",
};

export function toAuthMessage(error: unknown): Message {
  const code =
    typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
  if (Object.hasOwn(AUTH_CODES, code)) return { key: AUTH_CODES[code] };
  return toErrorMessage(error, "auth.generic");
}
