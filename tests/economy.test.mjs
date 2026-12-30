import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { describe, test } from "node:test";
import { ITEMS } from "./catalog.mjs";

registerHooks({
  resolve: (specifier, context, next) =>
    next(
      specifier.startsWith("@/")
        ? new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href
        : specifier,
      context,
    ),
});

const { XP_CURVE, applyLevelUps, levelFromXp, toCurrentCurve, xpForLevel, xpToNextLevel } =
  await import("../src/lib/regen.ts");
const { bossReward, bossWaitMs, hasBeaten, recordWin, startBossWait } = await import("../src/lib/bosses.ts");
const { DRINKS_PER_DAY, applyItem, drinksLeft, itemPrice, takeDrink } = await import("../src/lib/items.ts");
const { formatMs } = await import("../src/lib/format-ms.ts");

const HOUR = 3_600_000;

describe("levels", () => {
  test("each level costs 80 XP more than the one before", () => {
    assert.deepEqual([1, 2, 3, 10].map(xpToNextLevel), [80, 160, 240, 800]);
    assert.deepEqual([1, 2, 3, 4, 10].map(xpForLevel), [0, 80, 240, 480, 3600]);
  });

  test("a level starts on its exact XP, not one earlier", () => {
    for (let level = 1; level < 1_000_000; level += level < 3000 ? 1 : 997) {
      assert.equal(levelFromXp(xpForLevel(level)), level);
      assert.equal(levelFromXp(xpForLevel(level + 1) - 1), level);
    }
  });
});

describe("moving XP to the new curve", () => {
  const flat = (xp) => ({ xp, level: 1 + Math.floor(xp / 80), xp_curve: 1 });

  test("level and progress stay the same, and no level is paid out", () => {
    for (let xp = 0; xp < 400_000; xp += xp < 20_000 ? 1 : 41) {
      const old = flat(xp);
      const next = toCurrentCurve(old);
      assert.equal(next.level, old.level);
      assert.equal(levelFromXp(next.xp), old.level);
      assert.equal((next.xp - xpForLevel(next.level)) / xpToNextLevel(next.level), (xp % 80) / 80);
      assert.equal(applyLevelUps({ ...next }), 0);
    }
  });

  test("it happens once, and a new player has nothing to move", () => {
    const once = toCurrentCurve(flat(1000));
    assert.deepEqual(once, { xp: 6760, level: 13, xp_curve: XP_CURVE });
    assert.equal(toCurrentCurve(once), once);
    assert.equal(toCurrentCurve(flat(0)).xp, 0);
  });

  test("the largest total the old column could hold keeps its level", () => {
    for (const xp of [2 ** 31 - 1, 2 ** 31 - 80, 1_999_999_999]) {
      const old = flat(xp);
      const next = toCurrentCurve(old);
      assert.ok(next.xp < 2 ** 63);
      assert.equal(next.level, old.level);
      assert.equal(levelFromXp(next.xp), old.level);
    }
  });

  test("a level set by hand is kept, and one that is still due is still paid", () => {
    assert.deepEqual(toCurrentCurve({ xp: 0, level: 9, xp_curve: 1 }), {
      xp: xpForLevel(9),
      level: 9,
      xp_curve: XP_CURVE,
    });
    const due = toCurrentCurve({ xp: 250, level: 2, xp_curve: 1 });
    assert.equal(due.level, 2);
    assert.equal(levelFromXp(due.xp), 4);
  });
});

describe("drinks", () => {
  const coffee = { price: 25, energy_delta: 25, effects: {} };
  const day = (text) => Date.parse(`${text}+08:00`);

  test("the price follows the level up to $500, and only for drinks", () => {
    assert.deepEqual([1, 2, 10, 48, 49, 500].map((level) => itemPrice(coffee, level)), [25, 35, 115, 495, 500, 500]);
    assert.equal(itemPrice({ price: 40, energy_delta: 15 }, 3), 60);
    assert.equal(itemPrice({ price: 15, energy_delta: 0 }, 40), 15);
  });

  test("five a day, starting again at 12:00 AM in Malaysia", () => {
    const profile = { drinks_today: 0, drinks_day: null };
    const late = day("2026-12-30T23:59:59.999");
    for (let left = DRINKS_PER_DAY; left > 0; left -= 1) {
      assert.equal(drinksLeft(profile, late), left);
      assert.equal(takeDrink(profile, coffee, late), null);
    }
    const full = { ...profile };
    assert.equal(takeDrink(profile, coffee, late).key, "err.drinks");
    assert.deepEqual(profile, full);
    assert.equal(drinksLeft(profile, day("2026-12-31T00:00:00")), 5);
    assert.equal(takeDrink(profile, coffee, day("2026-12-31T00:00:00")), null);
    assert.deepEqual(profile, { drinks_today: 1, drinks_day: "2026-12-31" });
  });

  test("Kopi Luwak takes two, and never the last one", () => {
    const now = day("2026-12-31T09:00:00");
    const kopi = ITEMS.find(({ slug }) => slug === "kopi-luwak");
    const profile = { drinks_today: 2, drinks_day: "2026-12-31" };
    assert.equal(takeDrink(profile, kopi, now), null);
    assert.equal(drinksLeft(profile, now), 1);
    const refused = takeDrink(profile, kopi, now);
    assert.deepEqual([refused.key, refused.params.n, refused.params.left], ["err.drinksLeft", 2, 1]);
    assert.equal(profile.drinks_today, 4);
    assert.equal(takeDrink(profile, coffee, now), null);
    assert.equal(takeDrink(profile, kopi, now).key, "err.drinks");
  });

  test("a server whose clock is just behind midnight does not hand out five more", () => {
    const profile = { drinks_today: 5, drinks_day: "2026-12-31" };
    assert.equal(drinksLeft(profile, day("2026-12-30T23:59:59")), 0);
    assert.ok(takeDrink(profile, coffee, day("2026-12-30T23:59:59")));
  });
});

test("perks give back a share of the maximum, and the memo says how much really fit", () => {
  const use = (slug, changes) => {
    const profile = { energy: 0, energy_max: 100, happy: 10, happy_max: 181, life: 1, life_max: 105, ...changes };
    const more = applyItem(profile, ITEMS.find((item) => item.slug === slug));
    return [profile.happy, profile.life, ...more.map(({ key, params }) => `${key} ${params.n}`)];
  };
  assert.deepEqual(use("painkillers"), [10, 43, "log.item.life 42"]);
  assert.deepEqual(use("painkillers", { life: 100 }), [10, 105, "log.item.life 5"]);
  assert.deepEqual(use("bribery-hamper"), [181, 54, "log.shop.morale 171", "log.item.life 53"]);
  assert.deepEqual(use("snacks"), [32, 1, "log.shop.morale 22"]);
});

describe("bosses", () => {
  const boss = (floor) => ({
    floor,
    cash_reward: 700,
    xp_reward: 350,
    repeat_cash_reward: 230,
    repeat_xp_reward: 115,
    wait_minutes: 90,
  });
  const player = { boss_wins: {}, boss_ready_at: {} };

  test("the first win pays in full once, on the last floor too", () => {
    const profile = { ...player };
    for (const floor of [5, 3]) {
      assert.equal(hasBeaten(profile, floor), false);
      assert.deepEqual(bossReward(profile, boss(floor)), { cash: 700, xp: 350 });
      recordWin(profile, floor);
      recordWin(profile, floor);
      assert.equal(hasBeaten(profile, floor), true);
      assert.deepEqual(bossReward(profile, boss(floor)), { cash: 230, xp: 115 });
    }
    assert.deepEqual(profile.boss_wins, { 5: 2, 3: 2 });
    assert.deepEqual(player.boss_wins, {});
  });

  test("each boss has its own wait", () => {
    const profile = { ...player };
    startBossWait(profile, boss(2), 0);
    startBossWait(profile, boss(4), HOUR);
    assert.deepEqual(player.boss_ready_at, {});
    assert.equal(bossWaitMs(profile, 2, HOUR), HOUR / 2);
    assert.equal(bossWaitMs(profile, 2, 1.5 * HOUR), 0);
    assert.equal(bossWaitMs(profile, 4, 1.5 * HOUR), HOUR);
    assert.equal(bossWaitMs(profile, 1, 0), 0);
  });
});

test("countdowns show hours once there are any", () => {
  assert.equal(formatMs(0), "0:00");
  assert.equal(formatMs(59_001), "1:00");
  assert.equal(formatMs(HOUR - 1000), "59:59");
  assert.equal(formatMs(HOUR), "1:00:00");
  assert.equal(formatMs(2 * HOUR + 41 * 60_000 + 9_000), "2:41:09");
});
