import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { describe, test } from "node:test";
import { HIT_MS, replayFrame, stepMs } from "../src/lib/fight-replay.ts";

registerHooks({
  resolve: (specifier, context, next) =>
    specifier.startsWith("@/")
      ? next(new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href, context)
      : next(specifier, context),
});
const { resolveFight } = await import("../src/lib/combat.ts");

const CEO = { floor: 5, name: "Floor 5 CEO", hp: 210, strength: 34, defense: 26, speed: 18, dexterity: 18 };
const SENIOR = { floor: 1, name: "Floor 1 Senior", hp: 42, strength: 12, defense: 8, speed: 10, dexterity: 9 };

function report(player, boss) {
  const { won, turns, log } = resolveFight({ name: "tester", ...player }, boss);
  return {
    floor: boss.floor,
    won,
    playerHp: player.hp,
    playerHpMax: 150,
    bossHpMax: boss.hp,
    turns,
    log,
  };
}

const all = (n) => ({ strength: n, defense: n, speed: n, dexterity: n });
const FIGHTS = {
  "a one-hit win": { ...report({ hp: 100, ...all(10) }, SENIOR), won: true,
    turns: [{ actor: "player", damage: 46, playerHp: 100, bossHp: 0 }] },
  "a new player": report({ hp: 100, ...all(10) }, SENIOR),
  "a strong player": report({ hp: 150, ...all(40) }, CEO),
  "a hopeless fight": report({ hp: 100, ...all(10) }, CEO),
  "a fight that runs out of rounds": report({ hp: 9999, ...all(1) }, CEO),
};

function frames(fight) {
  const total = fight.turns.length;
  return Array.from({ length: total + 2 }, (_, step) => ({
    ...replayFrame(fight, step),
    ms: step <= total ? stepMs(step, total) : 0,
  }));
}

for (const [name, fight] of Object.entries(FIGHTS)) {
  describe(name, () => {
    const shown = frames(fight);

    test("every turn shows its attacker, number and both HP values", () => {
      fight.turns.forEach((turn, index) => {
        const frame = shown[index + 1];
        const hit = frame.hits.at(-1);
        assert.equal(frame.done, false);
        assert.equal(frame.acting, turn.actor);
        assert.deepEqual(
          [hit.index, hit.damage, hit.latest, hit.target],
          [index, turn.damage, true, turn.actor === "player" ? "boss" : "player"],
        );
        assert.deepEqual([frame.playerHp, frame.bossHp], [turn.playerHp, turn.bossHp]);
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
      assert.ok(time >= 1500 && time <= 7000, `${time}ms`);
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

// The minutes pair line n with turn n, so the introduction must stay one line.
test("the written report has one line per turn, in order", () => {
  for (const fight of [FIGHTS["a new player"], FIGHTS["a strong player"], FIGHTS["a hopeless fight"]]) {
    assert.equal(fight.log[0].key, "combat.start");
    fight.turns.forEach((turn, index) => {
      const line = fight.log[index + 1];
      const verb = turn.damage === null ? "Miss" : "Hit";
      assert.equal(line.key, `combat.${turn.actor}${verb}`);
      if (turn.damage !== null) assert.equal(line.params.dmg, turn.damage);
    });
  }
});

test("a fight without turns still reaches its result", () => {
  const fight = { ...FIGHTS["a hopeless fight"], turns: [], playerHp: 0 };
  assert.equal(replayFrame(fight, 0).done, false);
  assert.ok(stepMs(0, 0) > 0);
  assert.equal(replayFrame(fight, 1).done, true);
});
