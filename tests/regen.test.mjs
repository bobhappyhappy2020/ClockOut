import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  ENERGY_REGEN_MS,
  LIFE_REGEN_MS,
  NERVE_REGEN_MS,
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
