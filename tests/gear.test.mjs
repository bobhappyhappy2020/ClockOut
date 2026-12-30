import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { describe, test } from "node:test";
import { BOSSES, GEAR, ITEMS } from "./catalog.mjs";
import { rollFloat, setSeed } from "./seeded-rng.mjs";

registerHooks({
  resolve: (specifier, context, next) =>
    next(
      specifier.startsWith("@/")
        ? new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href
        : specifier,
      context,
    ),
});

const { resolveFight } = await import("../src/lib/combat.ts");
const { DROP_RATES, equippedBonuses, equippedEffects, floorToBeat, winLoot, winsUntilSure } =
  await import("../src/lib/gear.ts");

const bySlug = (slug) => ITEMS.find((item) => item.slug === slug);
const wearing = (weapon, armor) => ({
  equipped_weapon_id: weapon?.id ?? null,
  equipped_armor_id: armor?.id ?? null,
});

/** A fight between a player in this gear and a boss, with the dice of one seed. */
function fight(seed, floor, weapon, armor, life, [strength, defense, speed, dexterity]) {
  const profile = wearing(weapon, armor);
  const bonus = equippedBonuses(profile, ITEMS);
  setSeed(seed);
  return resolveFight(
    {
      name: "tester",
      hp: life,
      hpMax: life,
      strength: strength + bonus.str,
      defense: defense + bonus.def,
      speed: speed + bonus.spd,
      dexterity: dexterity + bonus.dex,
      effects: equippedEffects(profile, ITEMS),
    },
    BOSSES[floor - 1],
    rollFloat,
  );
}

const piece = (kind, floor) => GEAR.find((item) => item.kind === kind && item.floor === floor);

// The balance was worked out in a separate simulator with its own fight code.
// These are its results, one for every boss, weapon and armor. If a rule or a
// number changes on purpose, the balance has to be checked again.
test("every boss and piece of gear fights as the balance was worked out", () => {
  const rows = JSON.parse(readFileSync(new URL("./fixtures/fights.json", import.meta.url), "utf8"));
  assert.equal(rows.length, 5 * 6 * 6);
  for (const [seed, floor, w, a, life, str, def, spd, dex, won, hp, happyLost] of rows) {
    const result = fight(seed, floor, piece("weapon", w), piece("armor", a), life, [str, def, spd, dex]);
    assert.deepEqual([result.won, result.playerHp, result.happyLost], [won, hp, happyLost], `seed ${seed}`);
  }
});

describe("one roll at a time", () => {
  const plain = { name: "boss", floor: 1, hp: 1000, strength: 40, defense: 10, speed: 1, dexterity: 10, signature: null };
  const player = { name: "tester", hp: 100, hpMax: 100, strength: 30, defense: 20, speed: 10, dexterity: 1, effects: {} };
  /** The first turns of a fight in which these numbers are rolled, in this order. */
  function turns(rolls, { you, boss } = {}) {
    const dice = [...rolls];
    const { turns: all } = resolveFight({ ...player, ...you }, { ...plain, ...boss }, () => dice.shift() ?? 0.999);
    return all.map(({ actor, damage, word }) => [actor, damage, word]);
  }

  test("the hit chance is 62%, and 1.5 points more or less for each point of DEX over SPD", () => {
    for (const [dexterity, chance] of [[1, 0.62], [11, 0.77], [500, 0.92]]) {
      assert.deepEqual(turns([chance - 0.001, 0.2, 0.9], { you: { dexterity } })[0], ["player", 25, undefined]);
      assert.deepEqual(turns([chance + 0.001], { you: { dexterity } })[0], ["player", null, undefined]);
    }
    assert.equal(turns([0.279, 0.2, 0.9], { boss: { speed: 9 }, you: { dexterity: -50 } })[0][1], 25);
    assert.equal(turns([0.281], { boss: { speed: 9 }, you: { dexterity: -50 } })[0][1], null);
  });

  test("damage is STR minus half of DEF, from 1 less to 3 more", () => {
    for (const [roll, damage] of [[0, 24], [0.2, 25], [0.4, 26], [0.6, 27], [0.999, 28]]) {
      assert.equal(turns([0, roll, 0.9])[0][1], damage);
      assert.deepEqual(turns([0.999, 0, roll])[1], ["boss", damage + 5, undefined]);
    }
    assert.equal(turns([0, 0, 0.9], { boss: { defense: 9999 } })[0][1], 1);
  });

  test("a critical hit does half as much again", () => {
    const you = { effects: { crit: 0.1 } };
    assert.deepEqual(turns([0, 0.4, 0.099], { you })[0], ["player", 39, "crit"]);
    assert.deepEqual(turns([0, 0.4, 0.1], { you })[0], ["player", 26, undefined]);
  });

  test("a boss uses its signature exactly as often as its row says", () => {
    const boss = { signature: { chance: 0.2, type: "call", damage: 0.05 } };
    assert.equal(turns([0.999, 0.199], { boss })[1][1], 5);
    assert.equal(turns([0.999, 0.2, 0, 0.2], { boss })[1][1], 30);
  });
});

describe("fight rules", () => {
  /** Many fights that last a while, on one floor. */
  function* fights(floor, { weapon, armor, count = 300 } = {}) {
    const boss = BOSSES[floor - 1];
    const stats = [boss.strength * 0.8, boss.defense * 0.8, boss.speed, boss.dexterity].map(Math.round);
    for (let seed = 1; seed <= count; seed += 1) {
      yield { boss, ...fight(seed, floor, bySlug(weapon), bySlug(armor), 120, stats) };
    }
  }
  const words = (list) => new Set(list.flatMap(({ turns }) => turns.map((turn) => turn.word)));

  test("nobody loses two turns in a row", () => {
    let stunned = 0;
    for (const floor of [1, 3]) {
      for (const { turns } of fights(floor)) {
        const own = turns.filter(({ actor, word }) => actor === "player" || word === "stunned");
        own.forEach((turn, index) => {
          if (turn.word !== "stunned") return;
          stunned += 1;
          assert.notEqual(own[index + 1]?.word, "stunned");
        });
      }
    }
    assert.ok(stunned > 50);
  });

  test("a normal hit from a boss always does some damage", () => {
    const [boss] = BOSSES;
    setSeed(1);
    const tank = { name: "tank", hp: 100, hpMax: 100, strength: 1, defense: 9999, speed: 1, dexterity: 1, effects: {} };
    const { turns } = resolveFight(tank, boss, rollFloat);
    const hits = turns.filter(({ actor, damage, signature }) => actor === "boss" && damage && !signature);
    assert.ok(hits.length > 3);
    assert.ok(hits.every(({ damage }) => damage === 3));
  });

  test("the headphones stop calls and gossip, and nothing else", () => {
    for (const { floor, signature } of BOSSES) {
      const blocked = bySlug("anc-max").effects.block.includes(signature.type);
      const used = [...fights(floor, { armor: "anc-max" })].flatMap(({ turns }) =>
        turns.filter((turn) => turn.signature),
      );
      assert.ok(used.length > 20, `floor ${floor}`);
      if (blocked) assert.ok(used.every(({ word, damage }) => word === "blocked" && damage === null));
      else assert.ok(used.every(({ word }) => word !== "blocked"));
    }
  });

  test("Floor 5 takes Happy once, however often it circles back", () => {
    const list = [...fights(5)];
    assert.ok(list.some(({ turns }) => turns.filter((turn) => turn.signature).length > 1));
    for (const { turns, happyLost } of list) {
      assert.equal(happyLost, turns.some((turn) => turn.signature) ? 10 : 0);
    }
  });

  test("each effect shows its word", () => {
    assert.ok(words([...fights(1, { weapon: "broken-stapler" })]).has("jammed"));
    assert.ok(words([...fights(1, { weapon: "broken-stapler" })]).has("crit"));
    assert.ok(words([...fights(2, { weapon: "sticky-note" })]).has("bleed"));
    assert.ok(words([...fights(2)]).has("bounced"));
    assert.ok(words([...fights(4, { armor: "excel-sheet" })]).has("fooled"));
    assert.ok([...fights(3, { weapon: "steel-bottle" })].some(({ turns }) => turns.some((turn) => turn.heal)));
    assert.ok(![...words([...fights(4)])].some((word) => ["jammed", "crit", "bleed", "fooled"].includes(word)));
  });

  test("HP never leaves its range, and the winner is the one still standing", () => {
    for (const { floor } of BOSSES) {
      for (const { boss, turns, won, playerHp } of fights(floor, { weapon: "steel-bottle" })) {
        for (const turn of turns) {
          assert.ok(turn.playerHp >= 0 && turn.playerHp <= 120);
          assert.ok(turn.bossHp >= 0 && turn.bossHp <= boss.hp);
        }
        assert.equal(won, turns.at(-1).bossHp === 0);
        assert.equal(playerHp > 0, won);
      }
    }
  });
});

describe("drops", () => {
  const player = (changes) => ({ ...wearing(), boss_wins: {}, drop_misses: {}, ...changes });
  const never = () => 0.999999;
  const always = () => 0;
  const dropped = ({ items }) => items.filter((change) => change.dropped).map(({ id }) => id);

  test("the worst luck still drops each piece on exactly the promised win, every time", () => {
    for (const item of GEAR) {
      const { sureBy } = DROP_RATES[item.rarity];
      const profile = player();
      for (let win = 1; win <= sureBy * 3; win += 1) {
        assert.equal(winsUntilSure(profile, item), sureBy - ((win - 1) % sureBy));
        const got = dropped(winLoot(profile, ITEMS, [], item.floor, never)).includes(item.id);
        assert.equal(got, win % sureBy === 0, `${item.slug}, win ${win}`);
      }
      assert.equal(profile.drop_misses[item.id], 0);
    }
  });

  test("a lucky drop starts the count again", () => {
    const item = piece("weapon", 1);
    const profile = player({ drop_misses: { [item.id]: 5 } });
    winLoot(profile, ITEMS, [], 1, always);
    assert.equal(profile.drop_misses[item.id], 0);
  });

  test("a win only rolls and counts the pieces of its own floor", () => {
    for (const { floor } of BOSSES) {
      const own = [piece("weapon", floor).id, piece("armor", floor).id];
      const lucky = player();
      assert.deepEqual(dropped(winLoot(lucky, ITEMS, [], floor, always)).sort(), own.sort());
      const unlucky = player({ drop_misses: { 999: 3 } });
      winLoot(unlucky, ITEMS, [], floor, never);
      assert.deepEqual(unlucky.drop_misses, { 999: 3, [own[0]]: 1, [own[1]]: 1 });
    }
  });

  test("pieces drop as often as the shop says", () => {
    for (const item of GEAR) {
      const { chance, sureBy } = DROP_RATES[item.rarity];
      setSeed(item.id);
      const profile = player();
      const wins = 40_000;
      let drops = 0;
      for (let win = 0; win < wins; win += 1) {
        drops += dropped(winLoot(profile, ITEMS, [], item.floor, rollFloat)).includes(item.id) ? 1 : 0;
      }
      // The guarantee makes the average a little better than the chance alone.
      const expected = chance / (1 - (1 - chance) ** sureBy);
      assert.ok(Math.abs(drops / wins - expected) < 0.008, `${item.slug}: ${drops / wins}`);
    }
  });

  test("a second copy is called a spare", () => {
    const item = piece("armor", 2);
    const note = (inventory) =>
      winLoot(player(), ITEMS, inventory, 2, always).notes.find(({ params }) => params.item === item.name);
    assert.equal(note([]).key, "log.drop.new");
    assert.equal(note([{ item_id: item.id, quantity: 0 }]).key, "log.drop.new");
    assert.equal(note([{ item_id: item.id, quantity: 1 }]).key, "log.drop.spare");
  });

  test("old gear turns into the new piece on that floor's next win, worn or not", () => {
    for (const old of ITEMS.filter((item) => item.replaced_by)) {
      const next = ITEMS.find((item) => item.id === old.replaced_by);
      const slot = `equipped_${old.kind}_id`;
      const owned = [{ item_id: old.id, quantity: 1 }];
      for (const worn of [old.id, null, 7]) {
        const profile = player({ [slot]: worn });
        const { items, notes } = winLoot(profile, ITEMS, owned, next.floor, never);
        assert.deepEqual(items, [{ id: old.id, delta: -1 }, { id: next.id, delta: 1 }]);
        assert.equal(notes[0].key, "log.gear.replaced");
        assert.equal(profile[slot], worn === old.id ? next.id : worn);
      }
      const elsewhere = player({ [slot]: old.id });
      assert.deepEqual(winLoot(elsewhere, ITEMS, owned, 1, never).items, []);
      assert.equal(elsewhere[slot], old.id);
    }
  });
});

test("gear above Floor 1 needs its floor beaten, not just reached", () => {
  for (const item of ITEMS) {
    const reached = { floor_unlocked: item.floor, boss_wins: { 1: 3 } };
    assert.equal(floorToBeat(reached, item), item.floor > 1 ? item.floor : null);
    assert.equal(floorToBeat({ boss_wins: { [item.floor]: 1 } }, item), null);
  }
});
