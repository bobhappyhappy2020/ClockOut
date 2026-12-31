import type { Message } from "@/i18n/message";
import { HARMLESS, OFFENSIVE, STAFF, type WordList } from "@/lib/blocked-names";
import type { Profile } from "@/lib/types";

/*
 * The rules for display names. The server decides with them, and the browser
 * runs the same ones to answer without a trip. Only the database can tell
 * whether a name is free: `profiles.name_key` is unique.
 */

export const NAME_MIN = 2;
export const NAME_MAX = 24;
/** The first name is free. Every change after that takes a New Name Card. */
export const NAME_CARD_PRICE = 50_000;
/** From one card to the next. */
export const RENAME_DAYS = 30;
const RENAME_WAIT_MS = RENAME_DAYS * 24 * 60 * 60 * 1000;

const SEPARATOR = /[ _-]+/g;
/** Unified_Ideograph leaves out radicals and symbols that only look like a character. */
const ALLOWED = /^[A-Za-z0-9\p{Unified_Ideograph} _-]*$/u;
/** Where one word of a name ends and the next starts: a separator, "SuperAdmin", "admin小王". */
const WORD_BREAK =
  /[ _-]+|(?<=[a-z])(?=[A-Z])|(?<=\p{Unified_Ideograph})(?=[A-Za-z0-9])|(?<=[A-Za-z0-9])(?=\p{Unified_Ideograph})/u;

/** Characters that look alike in at least one of their cases become one. */
function fold(text: string): string {
  return text.toLowerCase().replaceAll("0", "o").replace(/[1i丨]/g, "l");
}

/**
 * What makes two names the same, stored in `profiles.name_key`. "Bob Lee",
 * "BOB_LEE" and "b0blee" share one. Changing this does not change saved keys.
 */
export function nameKey(name: string): string {
  return fold(name.replace(SEPARATOR, ""));
}

const DIGIT_LETTERS: Record<string, string> = { 3: "e", 4: "a", 5: "s", 7: "t" };

function spell(text: string): string {
  return fold(text).replace(/[3457]/g, (digit) => DIGIT_LETTERS[digit]);
}

function uses({ anywhere, word }: WordList, name: string): boolean {
  const whole = name.replace(SEPARATOR, "");
  const rest = HARMLESS.reduce((text, ok) => text.replaceAll(spell(ok), " "), spell(whole));
  if (anywhere.some((blocked) => rest.includes(spell(blocked)))) return true;

  // Digits alone are a number: "Bob 455" does not spell anything.
  const parts = [whole, ...name.split(WORD_BREAK)].filter((part) => /\D/.test(part));
  const words = parts.flatMap((part) => [spell(part), spell(part.replace(/\d/g, ""))]);
  return word.some((blocked) => words.includes(spell(blocked)));
}

export type PickedName = { name: string; key: string };

/** The name as it will be saved, or why it cannot be. */
export function readName(input: unknown): PickedName | { refused: Message } {
  // NFKC turns full-width letters and other copies of a character into the plain one.
  const name =
    typeof input === "string" ? input.normalize("NFKC").trim().replace(/ +/g, " ") : "";
  const key = nameKey(name);

  if (name.includes("@")) return { refused: { key: "name.email" } };
  if (!ALLOWED.test(name)) return { refused: { key: "name.characters" } };
  if ([...key].length < NAME_MIN) return { refused: { key: "name.short", params: { min: NAME_MIN } } };
  if ([...name].length > NAME_MAX) return { refused: { key: "name.long", params: { max: NAME_MAX } } };
  if (uses(STAFF, name)) return { refused: { key: "name.staff" } };
  if (uses(OFFENSIVE, name)) return { refused: { key: "name.offensive" } };
  return { name, key };
}

/** When the player may use the next New Name Card. The free first name does not count. */
export function renameAt({ renamed_at }: Pick<Profile, "renamed_at">): number {
  return renamed_at ? Date.parse(renamed_at) + RENAME_WAIT_MS : 0;
}

/**
 * Buys and uses a New Name Card in one step. Changes `profile` only when it
 * succeeds. A name someone else has is refused later, by the save.
 */
export function planRename(
  profile: Profile,
  input: unknown,
  now: number,
): { message: Message } | { refused: Message; over?: boolean } {
  if (renameAt(profile) > now) {
    return { refused: { key: "name.wait", params: { days: RENAME_DAYS } }, over: true };
  }
  if (profile.cash < NAME_CARD_PRICE) return { refused: { key: "err.cash" } };
  const picked = readName(input);
  if ("refused" in picked) return picked;
  if (picked.name === profile.username) return { refused: { key: "name.same" } };

  profile.cash -= NAME_CARD_PRICE;
  profile.username = picked.name;
  profile.name_key = picked.key;
  profile.renamed_at = new Date(now).toISOString();
  return {
    message: {
      key: "log.nameCard",
      params: { price: NAME_CARD_PRICE },
      more: [{ key: "name.saved", params: { name: picked.name } }],
    },
  };
}
