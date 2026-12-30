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

const { barRefill } = await import("../src/lib/bar-refill.ts");
const { ENERGY_REGEN_MS, LIFE_REGEN_MS, NERVE_REGEN_MS, applyRegen } = await import(
  "../src/lib/regen.ts"
);

const NOW = Date.parse("2026-12-30T08:00:00.000Z");
const at = (ms) => new Date(NOW + ms).toISOString();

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
    energy_updated_at: at(0),
    nerve_updated_at: at(0),
    life_updated_at: at(0),
    jail_until: null,
    hospital_until: null,
    ...set,
  };
}

for (const [bar, everyMs] of [
  ["energy", ENERGY_REGEN_MS],
  ["nerve", NERVE_REGEN_MS],
  ["life", LIFE_REGEN_MS],
]) {
  describe(bar, () => {
    for (const waited of [0, 1, 61_000, everyMs - 1]) {
      test(`the forecast matches applyRegen with ${waited} ms already waited`, () => {
        const start = applyRegen(player({ [bar]: 3, [`${bar}_updated_at`]: at(-waited) }), NOW);
        const refill = barRefill(start.profile, bar, NOW);
        const valueAt = (ms) => applyRegen(start.profile, ms).profile[bar];

        assert.equal(refill.state, "filling");
        assert.equal(refill.nextMs, everyMs - waited);
        assert.equal(valueAt(NOW + refill.nextMs - 1), 3);
        assert.equal(valueAt(NOW + refill.nextMs), 3 + refill.points);
        const max = start.profile[`${bar}_max`];
        assert.ok(valueAt(refill.fullAt - 1) < max);
        assert.equal(valueAt(refill.fullAt), max);
      });
    }

    test("the time it will be full stays put while the countdown runs", () => {
      const start = player({ [bar]: 3, [`${bar}_updated_at`]: at(-5000) });
      const forecast = (ms) => barRefill(applyRegen(start, ms).profile, bar, ms);
      const { fullAt } = forecast(NOW);
      for (const later of [1000, everyMs - 5000, 2 * everyMs]) {
        assert.equal(forecast(NOW + later).fullAt, fullAt);
      }
    });

    test("a full bar has no countdown", () => {
      assert.deepEqual(barRefill(player(), bar, NOW), { state: "full", points: 1, everyMs });
    });
  });
}

test("Happy never refills over time", () => {
  assert.deepEqual(barRefill(player(), "happy", NOW), { state: "manual", full: false });
  assert.deepEqual(barRefill(player({ happy: 100 }), "happy", NOW), { state: "manual", full: true });
  assert.equal(applyRegen(player(), NOW + 1e9).profile.happy, 50);
});

test("the Burnout Ward pauses Mental Health, and fills it when the stay ends", () => {
  const ward = player({ life: 0, energy: 10, hospital_until: at(300_000) });
  const refill = barRefill(ward, "life", NOW);
  assert.deepEqual(refill, { state: "paused", fullAt: NOW + 300_000 });
  assert.equal(applyRegen(ward, refill.fullAt - 1).profile.life, 0);
  assert.equal(applyRegen(ward, refill.fullAt).profile.life, 100);
  assert.equal(barRefill(ward, "energy", NOW).state, "filling");
});

test("HR Detention pauses nothing", () => {
  const jailed = player({ life: 40, jail_until: at(300_000) });
  assert.equal(barRefill(jailed, "life", NOW).state, "filling");
});
