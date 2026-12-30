import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { describe, test } from "node:test";

registerHooks({
  resolve: (specifier, context, next) =>
    next(
      specifier.startsWith("@/")
        ? new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href
        : specifier,
      context,
    ),
});

const { isTrainStat, maxSessions, planTraining, readSessionCount } = await import(
  "../src/lib/training.ts"
);
const { TRAIN_COST, TRAIN_HAPPY } = await import("../src/lib/costs.ts");
const { decodeMessage, encodeMessage, renderMessage } = await import("../src/i18n/message.ts");

const NOW = Date.parse("2026-12-30T08:00:00.000Z");
const EARLIER = "2026-12-30T07:59:00.000Z";

function player(set = {}) {
  return {
    strength: 10,
    defense: 10,
    speed: 10,
    dexterity: 10,
    xp: 0,
    level: 1,
    energy: 100,
    energy_max: 100,
    energy_updated_at: EARLIER,
    happy: 100,
    happy_max: 100,
    ...set,
  };
}

/** The same rolls for both sides of a comparison, in the same order. */
function rolls(seed) {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return (state >> 16) & 1;
  };
}

/** One session on its own. */
function oneClick(profile, stat, now, roll) {
  const morale = profile.happy_max > 0 ? profile.happy / profile.happy_max : 0;
  const gain = Math.max(1, Math.round(1 + morale * 2 + roll()));
  if (profile.energy >= profile.energy_max) {
    profile.energy_updated_at = new Date(now).toISOString();
  }
  profile.energy -= TRAIN_COST;
  profile[stat] += gain;
  profile.happy = Math.min(profile.happy_max, Math.max(0, profile.happy - TRAIN_HAPPY));
}

test("n sessions end exactly where n separate clicks do", () => {
  for (const [energy, energy_max] of [[100, 100], [99, 100], [600, 600], [20, 100], [63, 145]]) {
    for (const [happy, happy_max] of [[100, 100], [76, 100], [26, 100], [3, 100], [0, 100], [51, 138], [0, 0]]) {
      for (const stat of ["strength", "defense", "speed", "dexterity"]) {
        for (let count = 1; count <= maxSessions(energy); count += 1) {
          const start = player({ energy, energy_max, happy, happy_max });
          const together = { ...start };
          const apart = { ...start };
          const result = planTraining(together, stat, count, NOW, rolls(count));
          const roll = rolls(count);
          for (let click = 0; click < count; click += 1) oneClick(apart, stat, NOW, roll);

          assert.deepEqual(together, apart);
          assert.deepEqual(result.message.params, {
            count,
            gain: apart[stat] - start[stat],
            coffee: count * TRAIN_COST,
            happy: happy - apart.happy,
          });
          assert.deepEqual(result.effects.stat, { name: stat, gain: apart[stat] - start[stat] });
        }
      }
    }
  }
});

test("Happy dropping between sessions lowers later gains", () => {
  const profile = player({ happy: 77 });
  const result = planTraining(profile, "strength", 5, NOW, () => 0);
  // 77 rounds to 3; 74, 71, 68 and 65 round to 2.
  assert.equal(result.message.params.gain, 11);
});

test("Max is the most sessions Coffee can pay for", () => {
  for (const [energy, most] of [[0, 0], [19, 0], [20, 1], [39, 1], [40, 2], [100, 5], [119, 5]]) {
    assert.equal(maxSessions(energy), most);
    const profile = player({ energy, energy_max: 200 });
    if (most) {
      assert.ok(planTraining({ ...profile }, "speed", most, NOW, () => 1).message);
    }
    assert.deepEqual(planTraining(profile, "speed", most + 1, NOW, () => 1), {
      refused: { key: "err.energy", params: { count: most + 1, need: (most + 1) * TRAIN_COST, have: energy } },
      over: true,
    });
    assert.deepEqual(profile, player({ energy, energy_max: 200 }));
  }
});

test("anything but a whole number of at least 1 is refused and changes nothing", () => {
  const never = () => assert.fail("nothing should be rolled");
  for (const count of [
    0, -0, -1, -20, 1.5, 0.1, NaN, Infinity, -Infinity, 2 ** 53, 1e308,
    "3", "", " ", "abc", null, undefined, true, 3n, [], [3], {}, { valueOf: () => 3 },
  ]) {
    const profile = player();
    const result = planTraining(profile, "strength", count, NOW, never);
    assert.deepEqual(result, { refused: { key: "err.trainCount" } }, String(typeof count));
    assert.deepEqual(profile, player());
  }
  const huge = planTraining(player(), "strength", Number.MAX_SAFE_INTEGER, NOW, never);
  assert.equal(huge.refused.key, "err.energy");
});

test("only the four stats can be trained", () => {
  for (const stat of ["strength", "defense", "speed", "dexterity"]) assert.ok(isTrainStat(stat));
  for (const value of ["cash", "xp", "energy", "__proto__", "", null, undefined, ["speed"], {}]) {
    assert.equal(isTrainStat(value), false);
  }
});

test("the number box reads whole numbers only", () => {
  for (const [text, count] of [["1", 1], ["12", 12], [" 7 ", 7], ["007", 7], ["１２", 12]]) {
    assert.equal(readSessionCount(text), count, text);
  }
  for (const text of ["", " ", "0", "00", "-1", "+3", "1.5", "1,000", "1e3", "0x10", "abc", "3 4", "9".repeat(20)]) {
    assert.equal(readSessionCount(text), null, text);
  }
});

describe("text", () => {
  test("one summary for every session, in one language at a time", () => {
    const result = planTraining(player({ happy: 60 }), "strength", 4, NOW, rolls(4));
    const { gain } = result.message.params;
    const memo = decodeMessage(encodeMessage(result.message));
    assert.equal(
      renderMessage("en", memo),
      `Trained Desk Flip x4: +${gain}, Coffee -80, Happy -12.`,
    );
    assert.equal(renderMessage("zh", memo), `进修掀桌力 x4：+${gain}，精力 -80，快乐 -12。`);
  });

  test("a refusal says what was needed and that nothing was spent", () => {
    const { refused } = planTraining(player({ energy: 42 }), "speed", 3, NOW, () => 0);
    assert.equal(
      renderMessage("en", refused),
      "Training x3 needs 60 Coffee and you have 42. Nothing was spent.",
    );
    assert.equal(
      renderMessage("zh", refused),
      "进修 x3 需要 60 点精力，你现在有 42 点。这次没有消耗精力。",
    );
  });
});
