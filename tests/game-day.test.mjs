import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { beforeEach, describe, test } from "node:test";

registerHooks({
  resolve: (specifier, context, next) =>
    next(
      specifier.startsWith("@/")
        ? new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href
        : specifier,
      context,
    ),
});

const { gameDay, nextDailyReset } = await import("../src/lib/game-day.ts");
const { formatDate, formatMoment, formatTime, formatWeekday } = await import("../src/i18n/time.ts");

const DAY = 24 * 60 * 60 * 1000;
const MIDNIGHT = Date.parse("2026-12-31T00:00:00+08:00");

// The result must not depend on where the code runs.
for (const [zone, minutesBehindUtc] of [
  ["Asia/Kuala_Lumpur", -480],
  ["America/Los_Angeles", 480],
  ["Pacific/Kiritimati", -840],
]) {
  describe(`on a machine set to ${zone}`, () => {
    beforeEach(() => {
      process.env.TZ = zone;
      assert.equal(new Date(MIDNIGHT).getTimezoneOffset(), minutesBehindUtc);
    });

    test("the game day changes exactly at 12:00 AM Malaysia time", () => {
      assert.equal(gameDay(MIDNIGHT - 1), "2026-12-30");
      assert.equal(gameDay(MIDNIGHT), "2026-12-31");
      assert.equal(gameDay(MIDNIGHT + DAY - 1), "2026-12-31");
      assert.equal(gameDay(MIDNIGHT + DAY), "2027-01-01");
    });

    test("the next reset is always the coming midnight, never now", () => {
      assert.equal(nextDailyReset(MIDNIGHT - 1), MIDNIGHT);
      assert.equal(nextDailyReset(MIDNIGHT), MIDNIGHT + DAY);
      assert.equal(nextDailyReset(MIDNIGHT + DAY - 1), MIDNIGHT + DAY);
    });

    test("the clock reads AM and PM in both languages", () => {
      const read = (lang, ms) =>
        `${formatWeekday(lang, ms)} ${formatDate(lang, ms)} ${formatTime(lang, ms)}`;
      assert.equal(read("en", MIDNIGHT - 1), "Wed 30 Dec 11:59 PM");
      assert.equal(read("en", MIDNIGHT), "Thu 31 Dec 12:00 AM");
      assert.equal(read("en", MIDNIGHT + DAY / 2), "Thu 31 Dec 12:00 PM");
      assert.equal(read("zh", MIDNIGHT - 1), "周三 12月30日 下午11:59");
      assert.equal(read("zh", MIDNIGHT), "周四 12月31日 上午12:00");
    });
  });
}

test("the game day matches the time zone database all year", () => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kuala_Lumpur",
    dateStyle: "short",
  });
  for (let ms = MIDNIGHT; ms < MIDNIGHT + 366 * DAY; ms += 7 * 60 * 60 * 1000) {
    assert.equal(gameDay(ms), parts.format(ms));
  }
});

test("a moment shows its date only when it is not today", () => {
  assert.equal(formatMoment("en", MIDNIGHT - 60_000, MIDNIGHT - 1), "11:59 PM");
  assert.equal(formatMoment("en", MIDNIGHT - 60_000, MIDNIGHT), "30 Dec 11:59 PM");
});
