import { formatNumber } from "@/i18n/number";
import { translations, type Lang, type MessageKey } from "@/i18n/translations";

export type { Lang, MessageKey };

export type Params = Record<string, string | number>;

/**
 * A sentence that has not been put into a language yet.
 *
 * `refs` names params that are themselves translatable, such as an item name.
 * The matching entry in `params` is the fallback for rows the dictionary does
 * not know. `more` holds follow-up sentences.
 */
export type Message = {
  key: MessageKey;
  params?: Params;
  refs?: Record<string, string>;
  more?: Message[];
};

const CJK = /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/;

export function isMessageKey(value: unknown): value is MessageKey {
  return typeof value === "string" && Object.hasOwn(translations.en, value);
}

export function translate(lang: Lang, key: MessageKey, params?: Params): string {
  const template: string = translations[lang][key];
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => {
    if (!Object.hasOwn(params, name)) return whole;
    const value = params[name];
    return typeof value === "number" ? formatNumber(value) : String(value);
  });
}

export function renderMessage(lang: Lang, message: Message): string {
  const params: Params = { ...message.params };
  for (const [name, ref] of Object.entries(message.refs ?? {})) {
    if (isMessageKey(ref)) params[name] = translate(lang, ref);
  }
  const first = translate(lang, message.key, params);
  const rest = (message.more ?? []).map((part) => renderMessage(lang, part));
  return [first, ...rest].join(lang === "zh" ? "" : " ");
}

/** Text stored in `action_logs.message`. The column stays plain text. */
export function encodeMessage(message: Message): string {
  return JSON.stringify(message);
}

function parseMessage(value: unknown): Message | null {
  if (typeof value !== "object" || value === null) return null;
  const raw = value as Record<string, unknown>;
  if (!isMessageKey(raw.key)) return null;
  const more = Array.isArray(raw.more)
    ? raw.more.map(parseMessage).filter((part) => part !== null)
    : undefined;
  return {
    key: raw.key,
    params: raw.params as Params | undefined,
    refs: raw.refs as Record<string, string> | undefined,
    more,
  };
}

export function decodeMessage(text: string): Message | null {
  if (!text.startsWith("{")) return null;
  try {
    return parseMessage(JSON.parse(text));
  } catch {
    return null;
  }
}

/** Keeps one side of values stored as "English 中文" or "English (中文)". */
export function oneLanguage(lang: Lang, value: string): string {
  const start = value.search(CJK);
  if (start === -1) return value;
  const english = value.slice(0, start).replace(/[\s(·]+$/, "");
  const chinese = value.slice(start).replace(/\)\s*$/, "").trim();
  return (lang === "zh" ? chinese : english) || value;
}

export function jobTitle(lang: Lang, stored: string): string {
  const slug = oneLanguage("en", stored).toLowerCase().replace(/\s+/g, "-");
  const key = `job.${slug}`;
  return isMessageKey(key) ? translate(lang, key) : oneLanguage(lang, stored);
}

type Named = { name: string; name_zh: string };

export function itemName(lang: Lang, item: Named & { slug: string }): string {
  const key = `item.${item.slug}.name`;
  if (isMessageKey(key)) return translate(lang, key);
  return lang === "zh" ? item.name_zh : item.name;
}

export function itemBlurb(lang: Lang, item: { slug: string; description: string }): string {
  const key = `item.${item.slug}.blurb`;
  return isMessageKey(key) ? translate(lang, key) : item.description;
}

export function bossName(lang: Lang, boss: Named & { floor: number }): string {
  const key = `boss.${boss.floor}.name`;
  if (isMessageKey(key)) return translate(lang, key);
  return lang === "zh" ? boss.name_zh : boss.name;
}
