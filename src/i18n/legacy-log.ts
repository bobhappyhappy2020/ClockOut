import {
  decodeMessage,
  renderMessage,
  type Lang,
  type Message,
} from "@/i18n/message";
import { translations } from "@/i18n/translations";

/**
 * Memos written before the key + params format are finished English sentences,
 * some with Chinese mixed in. The game only ever wrote the shapes below, so they
 * can be read back into messages and shown in either language.
 */

const keyByEnglishName = new Map<string, string>(
  Object.entries(translations.en)
    .filter(([key]) => /^(crime|item|boss)\..+\.name$|^stat\.[a-z]+$/.test(key))
    .map(([key, name]) => [name, key]),
);

function named(name: string, value: string): Pick<Message, "params" | "refs"> {
  const ref = keyByEnglishName.get(value);
  return ref ? { params: { [name]: value }, refs: { [name]: ref } } : { params: { [name]: value } };
}

function withNamed(
  key: Message["key"],
  name: string,
  value: string,
  params: Message["params"],
  more: Array<Message | null> = [],
): Message {
  const ref = named(name, value);
  return {
    key,
    params: { ...params, ...ref.params },
    refs: ref.refs,
    more: more.filter((part) => part !== null),
  };
}

function levelUp(level: string | undefined): Message | null {
  return level ? { key: "log.levelUp", params: { level } } : null;
}

const PATTERNS: Array<[RegExp, (m: RegExpMatchArray) => Message]> = [
  [
    /^(.+) succeeded \((\d+)%\)\. \+\$(\d+), \+(\d+) XP\.(?: Level up! Now L(\d+)\.)?$/,
    (m) =>
      withNamed("log.crime.success", "crime", m[1], { chance: m[2], cash: m[3], xp: m[4] }, [
        levelUp(m[5]),
      ]),
  ],
  [
    /^(.+) failed \((\d+)%\)\. Mental Health -(\d+)\.( You burned out.*)?( HR opened a PIP.*)?$/,
    (m) =>
      withNamed("log.crime.fail", "crime", m[1], { chance: m[2], life: m[3] }, [
        m[4] ? { key: "log.crime.burnout" } : null,
        m[5] ? { key: "log.crime.pip" } : null,
      ]),
  ],
  [
    /^Trained (.+) \([A-Z]{3}\): \+(\d+) \(Morale x([\d.]+)\)\.$/,
    (m) => withNamed("log.train", "stat", m[1], { gain: m[2], morale: m[3] }),
  ],
  [
    /^Beat (.+)\. \+\$(\d+), \+(\d+) XP\.(?: Floor (\d) unlocked\.)?(?: Level up! Now L(\d+)\.)?$/,
    (m) =>
      withNamed("log.boss.win", "boss", m[1], { cash: m[2], xp: m[3] }, [
        m[4] ? { key: "log.boss.unlock", params: { floor: m[4] } } : null,
        levelUp(m[5]),
      ]),
  ],
  [/^Lost to (.+)\. Sent to the Burnout Ward.*$/, (m) => withNamed("log.boss.lose", "boss", m[1], {})],
  [
    /^Bought (.+) \([^)]*\) for \$(\d+)\.(?: Morale \+(\d+)\.)?$/,
    (m) =>
      withNamed("log.shop.buy", "item", m[1], { price: m[2] }, [
        m[3] ? { key: "log.shop.morale", params: { n: m[3] } } : null,
      ]),
  ],
  [/^Used (.+) \([^)]*\)\.$/, (m) => withNamed("log.item.use", "item", m[1], {})],
  [/^Equipped (.+) \([^)]*\)\.$/, (m) => withNamed("log.gear.equip", "item", m[1], {})],
  [/^Long bathroom break\. .*$/, () => ({ key: "log.break" })],
];

function parseLegacyLog(text: string): Message | null {
  for (const [pattern, build] of PATTERNS) {
    const match = text.match(pattern);
    if (match) return build(match);
  }
  return null;
}

/**
 * A memo points at "the boss of Floor 5", and that floor can get another boss
 * later. The English name saved next to it says who it really was.
 */
function keepSavedNames(message: Message): Message {
  const refs = Object.entries(message.refs ?? {}).map(([name, ref]) => [
    name,
    keyByEnglishName.get(String(message.params?.[name])) ?? ref,
  ]);
  return { ...message, refs: Object.fromEntries(refs), more: message.more?.map(keepSavedNames) };
}

/** A memo of any age as a message, or null when it is none the game ever wrote. */
export function readLog(text: string): Message | null {
  const saved = decodeMessage(text);
  return saved ? keepSavedNames(saved) : parseLegacyLog(text);
}

export function renderLog(lang: Lang, text: string): string {
  const message = readLog(text);
  if (message) return renderMessage(lang, message);
  return text.replace(/\s*\([^)]*[\u4e00-\u9fff][^)]*\)/g, "");
}
