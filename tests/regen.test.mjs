import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  ENERGY_REGEN_MS,
  LIFE_REGEN_MS,
  NERVE_REGEN_MS,
  XP_PER_LEVEL,
  applyLevelUps,
  applyRegen,
  spendBar,
} from "../src/lib/regen.ts";

const NOW = Date.parse("2026-12-30T08:00:00.000Z");
const ago = (ms) => new Date(NOW - ms).toISOString();
const ahead = (ms) => ago(-ms);

function player(set = {}) {
  return {
    energy: 100,
    energy_max: 100,
    nerve: 15,
    nerve_max: 15,
    happy: 50,
    happy_max: 100,
    life: 100,
    life_max: 100,
    energy_updated_at: ago(0),
    nerve_updated_at: ago(0),
    life_updated_at: ago(0),
    jail_until: null,
    hospital_until: null,
    ...set,
  };
}

for (const [bar, max, interval] of [
  ["energy", 100, ENERGY_REGEN_MS],
  ["nerve", 15, NERVE_REGEN_MS],
  ["life", 100, LIFE_REGEN_MS],
]) {
  const stamp = `${bar}_updated_at`;
  const regen = (value, updatedAt) =>
    applyRegen(player({ [bar]: value, [stamp]: updatedAt }), NOW).profile;

  describe(bar, () => {
    test("a full bar stays full", () => {
      assert.equal(regen(max, ago(100 * interval))[bar], max);
    });

    test("a bar above its maximum comes back down to it", () => {
      assert.equal(regen(max + 5, ago(0))[bar], max);
    });

    test("an empty bar refills one point per interval", () => {
      const next = regen(0, ago(3 * interval));
      assert.equal(next[bar], 3);
      assert.equal(next[stamp], ago(0));
    });

    test("nothing is added one millisecond early", () => {
      const next = regen(0, ago(interval - 1));
      assert.equal(next[bar], 0);
      assert.equal(next[stamp], ago(interval - 1));
    });

    test("a partial interval carries over", () => {
      const next = regen(1, ago(2 * interval + 1234));
      assert.equal(next[bar], 3);
      assert.equal(next[stamp], ago(1234));
    });

    test("a long absence stops at the maximum", () => {
      assert.equal(regen(1, ago(1000 * interval))[bar], max);
    });

    test("a timestamp from the future adds nothing and does not freeze the bar", () => {
      const next = regen(4, ahead(60 * interval));
      assert.equal(next[bar], 4);
      const later = applyRegen(next, NOW + interval).profile;
      assert.equal(later[bar], 5);
    });

    test("spending from a full bar starts the timer now", () => {
      const next = regen(max, ago(50 * interval));
      spendBar(next, bar, 2, NOW);
      assert.equal(next[bar], max - 2);
      assert.equal(next[stamp], ago(0));
    });

    test("spending from a part-full bar keeps the partial interval", () => {
      const next = regen(10, ago(interval - 1000));
      spendBar(next, bar, 2, NOW);
      assert.equal(next[bar], 8);
      assert.equal(applyRegen(next, NOW + 1000).profile[bar], 9);
    });

    test("spending never goes below zero, and spending nothing changes nothing", () => {
      const next = regen(1, ago(5));
      spendBar(next, bar, 9, NOW);
      assert.equal(next[bar], 0);
      const full = regen(max, ago(7));
      spendBar(full, bar, 0, NOW);
      assert.equal(full[stamp], ago(7));
    });
  });
}

describe("Burnout Ward and HR Detention", () => {
  test("Mental Health does not refill inside the ward", () => {
    const result = applyRegen(
      player({ life: 0, life_updated_at: ago(9 * LIFE_REGEN_MS), hospital_until: ahead(1000) }),
      NOW,
    );
    assert.equal(result.hospitalActive, true);
    assert.equal(result.hospitalRemainingMs, 1000);
    assert.equal(result.profile.life, 0);
  });

  test("the ward ends with full Mental Health", () => {
    const result = applyRegen(player({ life: 0, hospital_until: ago(0) }), NOW);
    assert.equal(result.hospitalActive, false);
    assert.equal(result.profile.hospital_until, null);
    assert.equal(result.profile.life, 100);
  });

  test("Mental Health does refill in detention", () => {
    const result = applyRegen(
      player({ life: 40, life_updated_at: ago(2 * LIFE_REGEN_MS), jail_until: ahead(1000) }),
      NOW,
    );
    assert.equal(result.jailActive, true);
    assert.equal(result.profile.life, 42);
  });

  test("detention ends when its timer expires", () => {
    const result = applyRegen(player({ life: 40, jail_until: ago(0) }), NOW);
    assert.equal(result.jailActive, false);
    assert.equal(result.profile.jail_until, null);
    assert.equal(result.profile.life, 40);
  });
});

describe("levelling up", () => {
  const drained = { energy: 3, nerve: 0, happy: 7, life: 1 };
  const bars = ({ energy, nerve, happy, life }) => [energy, nerve, happy, life];
  const maxes = (p) => [p.energy_max, p.nerve_max, p.happy_max, p.life_max];

  test("nothing changes one XP short of the next level", () => {
    const next = player({ ...drained, level: 1, xp: XP_PER_LEVEL - 1 });
    const before = { ...next };
    assert.equal(applyLevelUps(next), 0);
    assert.deepEqual(next, before);
  });

  test("the exact XP threshold gains the level and fills every bar", () => {
    const next = player({ ...drained, level: 1, xp: XP_PER_LEVEL });
    assert.equal(applyLevelUps(next), 1);
    assert.equal(next.level, 2);
    assert.deepEqual(maxes(next), [105, 16, 102, 105]);
    assert.deepEqual(bars(next), maxes(next));
  });

  test("several levels at once fill to the last level's maximum", () => {
    const next = player({ ...drained, level: 1, xp: 4 * XP_PER_LEVEL + 30 });
    assert.equal(applyLevelUps(next), 4);
    assert.equal(next.level, 5);
    assert.deepEqual(maxes(next), [120, 19, 108, 120]);
    assert.deepEqual(bars(next), maxes(next));
  });

  test("a level is only paid out once", () => {
    const next = player({ level: 1, xp: XP_PER_LEVEL });
    applyLevelUps(next);
    spendBar(next, "energy", 50, NOW);
    assert.equal(applyLevelUps(next), 0);
    assert.equal(next.energy, 55);
  });

  test("a level above what the XP is worth is kept", () => {
    const next = player({ ...drained, level: 9, xp: 0 });
    assert.equal(applyLevelUps(next), 0);
    assert.equal(next.level, 9);
    assert.equal(next.energy, 3);
  });

  for (const [bar, interval] of [
    ["energy", ENERGY_REGEN_MS],
    ["nerve", NERVE_REGEN_MS],
    ["life", LIFE_REGEN_MS],
  ]) {
    test(`${bar} starts a new refill interval after the level-up is spent`, () => {
      const stamps = { [`${bar}_updated_at`]: ago(interval - 1) };
      const next = player({ ...drained, ...stamps, level: 1, xp: XP_PER_LEVEL });
      applyLevelUps(next);
      const max = next[`${bar}_max`];
      const later = applyRegen(next, NOW + 50 * interval).profile;
      assert.equal(later[bar], max);
      spendBar(later, bar, 2, NOW + 50 * interval);
      assert.equal(applyRegen(later, NOW + 51 * interval - 1).profile[bar], max - 2);
      assert.equal(applyRegen(later, NOW + 51 * interval).profile[bar], max - 1);
    });
  }

  test("nobody leaves the ward or detention by levelling up", () => {
    const locks = { hospital_until: ahead(1000), jail_until: ahead(2000) };
    const next = player({ ...drained, ...locks, level: 1, xp: XP_PER_LEVEL });
    applyLevelUps(next);
    assert.equal(next.life, 105);
    const result = applyRegen(next, NOW);
    assert.equal(result.hospitalRemainingMs, 1000);
    assert.equal(result.jailRemainingMs, 2000);
  });
});
