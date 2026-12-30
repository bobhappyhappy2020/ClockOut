import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { describe, test } from "node:test";
import { HIT_MS, replayFrame, stepTimes } from "../src/lib/fight-replay.ts";
import { BOSSES, GEAR } from "./catalog.mjs";
import { rollFloat } from "./seeded-rng.mjs";

registerHooks({
  resolve: (specifier, context, next) =>
    specifier.startsWith("@/")
      ? next(new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href, context)
      : next(specifier, context),
});
const { resolveFight } = await import("../src/lib/combat.ts");

const [SENIOR, LEAD, HR, ARCHITECT, ENFORCER] = BOSSES;
const effects = (...slugs) =>
  Object.assign({}, ...GEAR.filter((item) => slugs.includes(item.slug)).map((item) => item.effects));

function report(player, boss) {
  const fighter = { name: "tester", hpMax: 150, cash: 5000, effects: {}, ...player };
  const { won, turns, log } = resolveFight(fighter, boss, rollFloat, BOSSES);
  return {
    floor: boss.floor,
    won,
    playerHp: player.hp,
    playerHpMax: fighter.hpMax,
    bossHpMax: boss.hp,
    turns,
    log,
  };
}

const all = (n) => ({ strength: n, defense: n, speed: n, dexterity: n });
const FIGHTS = {
  "a one-hit win": { ...report({ hp: 100, ...all(10) }, SENIOR), won: true,
    turns: [{ actor: "player", target: "boss", damage: 46, playerHp: 100, bossHp: 0, playerStatus: {}, bossStatus: {} }] },
  "a new player": report({ hp: 100, ...all(10) }, SENIOR),
  "a strong player": report({ hp: 150, ...all(200) }, ENFORCER),
  "a bounced hit": report({ hp: 150, ...all(18) }, LEAD),
  "a long fight with every kind of step": report(
    { hp: 150, ...all(44), effects: effects("sticky-note", "excel-sheet") },
    HR,
  ),
  "a deck of slides": report({ hp: 150, ...all(80), effects: effects("steel-bottle") }, ARCHITECT),
  "a blocked signature": report({ hp: 150, ...all(12), effects: effects("anc-max") }, SENIOR),
  "a hopeless fight": report({ hp: 100, ...all(10) }, ENFORCER),
  "a fight that runs out of rounds": report({ hp: 9999, ...all(1) }, ENFORCER),
  ...Object.fromEntries(
    BOSSES.map((boss) => [
      `only signatures on Floor ${boss.floor}`,
      report({ hp: 9999, ...all(1) }, { ...boss, signature: { ...boss.signature, chance: 1 } }),
    ]),
  ),
  ...Object.fromEntries(
    BOSSES.slice(5).flatMap((boss) => {
      const even = { hp: 400, hpMax: 400, strength: boss.strength, defense: boss.defense, speed: boss.speed, dexterity: boss.dexterity };
      return [
        [`an even fight on Floor ${boss.floor}`, report(even, boss)],
        [
          `every new kind of step on Floor ${boss.floor}`,
          report({ ...even, effects: effects("voice-note", "auto-reply", "golden-parachute") }, boss),
        ],
      ];
    }),
  ),
};
const PASSIVE = ["bleed", "bounced", "stunned", "fooled", "reflected", "revived"];

function frames(fight) {
  const times = stepTimes(fight);
  assert.equal(times.length, fight.turns.length + 1);
  return [...times, 0].map((ms, step) => ({ ...replayFrame(fight, step), ms }));
}

for (const [name, fight] of Object.entries(FIGHTS)) {
  describe(name, () => {
    const shown = frames(fight);

    test("every turn shows its attacker, number and both HP values", () => {
      fight.turns.forEach((turn, index) => {
        const frame = shown[index + 1];
        const hit = frame.hits.at(-1);
        assert.equal(frame.done, false);
        assert.equal(frame.acting, PASSIVE.includes(turn.word) ? null : turn.actor);
        assert.equal(frame.signature, turn.signature ?? null);
        assert.deepEqual(
          [hit.index, hit.damage, hit.word, hit.latest, hit.target],
          [index, turn.damage, turn.word, true, turn.target],
        );
        assert.deepEqual([frame.playerHp, frame.bossHp], [turn.playerHp, turn.bossHp]);
        assert.deepEqual([frame.playerStatus, frame.bossStatus], [turn.playerStatus, turn.bossStatus]);
      });
    });

    test("every number stays up long enough to read, the last one included", () => {
      fight.turns.forEach((_, index) => {
        const time = shown
          .filter((frame) => frame.hits.some((hit) => hit.index === index))
          .reduce((sum, frame) => sum + frame.ms, 0);
        assert.ok(time >= HIT_MS, `turn ${index + 1} is up for ${time}ms`);
      });
    });

    test("it takes a few seconds", () => {
      const time = shown.reduce((sum, frame) => sum + frame.ms, 0);
      assert.ok(time >= 1500 && time <= 8001, `${time}ms`);
    });

    test("it starts at the HP before the fight and ends on the saved result", () => {
      const [first, last] = [shown[0], shown.at(-1)];
      assert.deepEqual(
        [first.playerHp, first.bossHp, first.beaten, first.hits.length],
        [fight.playerHp, fight.bossHpMax, null, 0],
      );
      assert.equal(last.done, true);
      assert.equal(last.beaten, fight.won ? "boss" : "player");
      assert.equal(fight.won ? last.bossHp : last.playerHp, 0);
      assert.equal(shown.filter((frame) => frame.done).length, 1);
    });
  });
}

const LINES = {
  jammed: ["playerJam"],
  bounced: ["bounce"],
  fooled: ["bossFooled"],
  blocked: ["signatureBlocked"],
  reflected: ["reflected"],
  revived: ["revived"],
};
/** The lines that can go with a turn. */
function linesFor({ actor, word, damage, signature }) {
  const you = actor === "player";
  if (word === "crit") return [you ? "playerCrit" : "bossCrit"];
  if (word === "bleed") return [you ? "bossBleed" : "playerBleed"];
  if (word === "stunned") return you ? ["bossStunned"] : ["playerStunned", "playerDazed"];
  if (LINES[word]) return LINES[word];
  if (signature) return [damage === null ? "signatureOnly" : "signature"];
  return [actor + (damage === null ? "Miss" : "Hit")];
}

// The minutes pair line n with turn n, so the introduction must stay one line.
test("the written report has one line per turn, in order", () => {
  for (const [name, fight] of Object.entries(FIGHTS)) {
    if (name === "a one-hit win") continue;
    assert.equal(fight.log[0].key, "combat.start");
    fight.turns.forEach((turn, index) => {
      const line = fight.log[index + 1];
      assert.ok(linesFor(turn).some((key) => line.key === `combat.${key}`), `${turn.word} is told as ${line.key}`);
      assert.equal(line.params.dmg, turn.damage ?? 0);
    });
  }
});

test("a fight without turns still reaches its result", () => {
  const fight = { ...FIGHTS["a hopeless fight"], turns: [], playerHp: 0 };
  assert.equal(replayFrame(fight, 0).done, false);
  assert.ok(stepTimes(fight).every((ms) => ms > 0));
  assert.equal(replayFrame(fight, 1).done, true);
});
