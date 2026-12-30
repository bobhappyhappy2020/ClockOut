import { translate, type Lang } from "@/i18n/message";
import { gameDay, malaysiaClock } from "@/lib/game-day";

/*
 * Every time the player reads is Malaysia time. The text is built by hand
 * because Intl words it differently from one browser or Node version to the
 * next, and the server's HTML has to match the browser's first render.
 */

/** "8:45 PM", or "下午8:45". */
export function formatTime(lang: Lang, ms: number): string {
  const clock = malaysiaClock(ms);
  const hours = clock.getUTCHours();
  return translate(lang, "time.clock", {
    hour: hours % 12 || 12,
    minute: String(clock.getUTCMinutes()).padStart(2, "0"),
    period: translate(lang, hours < 12 ? "time.am" : "time.pm"),
  });
}

/** "30 Dec", or "12月30日". */
export function formatDate(lang: Lang, ms: number): string {
  const clock = malaysiaClock(ms);
  return translate(lang, "time.date", {
    day: clock.getUTCDate(),
    month: translate(lang, "time.months").split(" ")[clock.getUTCMonth()],
  });
}

/** "Wed", or "周三". */
export function formatWeekday(lang: Lang, ms: number): string {
  return translate(lang, "time.weekdays").split(" ")[malaysiaClock(ms).getUTCDay()];
}

/** The time alone for today, or the date and time for any other day. */
export function formatMoment(lang: Lang, ms: number, now: number): string {
  const time = formatTime(lang, ms);
  return gameDay(ms) === gameDay(now) ? time : `${formatDate(lang, ms)} ${time}`;
}
