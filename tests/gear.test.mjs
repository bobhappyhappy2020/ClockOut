import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { BOSSES, GEAR, ITEMS } from "./catalog.mjs";
import { rollFloat, setSeed } from "./seeded-rng.mjs";
import "./src-alias.mjs";

const { resolveFight } = await import("../src/lib/combat.ts");
const { isPromotion, topFloor } = await import("../src/lib/bosses.ts");
const { DETENTION_MS } = await import("../src/lib/fight-rules.ts");
const { isEventItem } = await import("../src/lib/events.ts");
const { gameDay } = await import("../src/lib/game-day.ts");
const {
  DROP_RATES,
  FLOOR_LOOT,
  UPGRADE,
  afterFight,
  equippedBonuses,
  equippedEffects,
  floorToBeat,
  gearStats,
  lootSource,
  salePrice,
  spareCopies,
  upgradePrice,
  upgradeRefusal,
  winLoot,
  winsUntilSure,
} = await import("../src/lib/gear.ts");

const bySlug = (slug) => ITEMS.find((item) => item.slug === slug);
const wearing = (weapon, armor) => ({
  equipped_weapon_id: weapon?.id ?? null,
  equipped_armor_id: armor?.id ?? null,
});

/** A fight between a player in this gear and a boss, with the dice of one seed. */
function fight(seed, floor, weapon, armor, life, [strength, defense, speed, dexterity], cash = 0) {
  const profile = wearing(weapon, armor);
  const bonus = equippedBonuses(profile, ITEMS, []);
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
      cash,
      effects: equippedEffects(profile, ITEMS, []),
    },
    BOSSES[floor - 1],
    rollFloat,
    BOSSES,
  );
}

const piece = (kind, floor) => GEAR.find((item) => item.kind === kind && item.floor === floor);

// The balance was worked out in a separate simulator with its own fight code.
// These are its results: every weapon and every armor against every boss. If a
// rule or a number changes on purpose, the balance has to be checked again.
test("every boss and piece of gear fights as the balance was worked out", () => {
  const rows = JSON.parse(readFileSync(new URL("./fixtures/fights.json", import.meta.url), "utf8"));
  for (const { floor } of BOSSES) {
    for (const { kind, floor: tier } of GEAR) {
      const met = rows.some((row) => row[1] === floor && row[kind === "weapon" ? 2 : 3] === tier);
      assert.ok(met, `no fight with the Floor ${tier} ${kind} on Floor ${floor}`);
    }
  }
  for (const [seed, floor, w, a, life, cash, str, def, spd, dex, ...expected] of rows) {
    const result = fight(seed, floor, piece("weapon", w), piece("armor", a), life, [str, def, spd, dex], cash);
    const { won, playerHp, happyLost, cashLost, revived } = result;
    assert.deepEqual([won, playerHp, happyLost, cashLost, revived], expected, `seed ${seed}`);
  }
});

describe("one roll at a time", () => {
  const plain = { name: "boss", floor: 1, hp: 1000, strength: 40, defense: 10, speed: 1, dexterity: 10, signature: null, crit: 0 };
  const player = { name: "tester", hp: 100, hpMax: 100, strength: 30, defense: 20, speed: 10, dexterity: 1, cash: 0, effects: {} };
  /** The first turns of a fight in which these numbers are rolled, in this order. */
  function turns(rolls, setup) {
    return outcome(rolls, setup).turns.map(({ actor, damage, word }) => [actor, damage, word]);
  }
  function outcome(rolls, { you, boss } = {}) {
    const dice = [...rolls];
    return resolveFight(
      { ...player, ...you },
      { ...plain, ...boss },
      () => dice.shift() ?? 0.999,
      BOSSES,
    );
  }
  const MISS = 0.999;
  /** The player hits for STR minus half of DEF, without a crit. */
  const HIT = [0, 0.2, 0.9];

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

  test("a boss lands a critical hit as often as its row says, unless the laptop is worn", () => {
    const boss = { crit: 0.1 };
    assert.deepEqual(turns([MISS, 0, 0.2, 0.099], { boss })[1], ["boss", 45, "crit"]);
    assert.deepEqual(turns([MISS, 0, 0.2, 0.1], { boss })[1], ["boss", 30, undefined]);
    const you = { effects: { no_crit: true } };
    assert.deepEqual(turns([MISS, 0, 0.2, 0], { boss, you })[1], ["boss", 30, undefined]);
  });

  test("piercing ignores part of DEF, and true damage all of it on the floors it names", () => {
    const boss = { defense: 100 };
    const hit = (effects) => turns(HIT, { boss, you: { strength: 100, effects } })[0][1];
    assert.equal(hit({}), 50);
    assert.equal(hit({ pierce: 0.3 }), 65);
    assert.equal(hit({ true_damage: [1, 8] }), 100);
    assert.equal(hit({ true_damage: [2, 8] }), 50);
  });

  test("a softened hit does less, but never less than the least a boss does", () => {
    const you = { effects: { soften: 0.15 } };
    assert.equal(turns([MISS, 0, 0.2], { you })[1][1], 26);
    assert.equal(turns([MISS, 0, 0.2], { you: { ...you, defense: 9999 } })[1][1], 3);
  });

  test("one thing is thrown, with the first hit that does not jam", () => {
    const throws = { item: bySlug("santa-mug"), times: 2 };
    const thrown = outcome([0, 0.2, MISS, ...HIT], { you: { throws } });
    const own = thrown.turns.filter(({ actor }) => actor === "player");
    assert.deepEqual(own.slice(0, 2).map(({ damage, word }) => [damage, word]), [[50, "thrown"], [25, undefined]]);
    assert.equal(thrown.thrown, true);
    const jammed = outcome([0, 0.2, 0.1, MISS, 0, 0.2, 0.9], { you: { throws, effects: { jam: 0.15 } } });
    const after = jammed.turns.filter(({ actor }) => actor === "player");
    assert.deepEqual(after.slice(0, 2).map(({ damage, word }) => [damage, word]), [[1, "jammed"], [50, "thrown"]]);
    assert.equal(outcome([], { you: { throws } }).thrown, false, "nothing hit, so nothing is used up");
  });

  test("halved signatures do half, bleeding included, and other types do it all", () => {
    const you = { effects: { halve: ["gossip"] } };
    const attack = (signature) => turns([MISS], { you, boss: { signature: { chance: 1, type: "gossip", ...signature } } });
    assert.deepEqual(attack({ damage: 0.16 })[1], ["boss", 8, "half"]);
    assert.deepEqual(attack({ damage: 0.16, type: "call" })[1], ["boss", 16, undefined]);
    assert.ok(attack({ damage: 0.1, bleed: 3 }).some(([, damage, word]) => damage === 5 && word === "bleed"));
  });

  test("a stunned boss loses one turn, and never two in a row", () => {
    const you = { effects: { stun: 0.15 } };
    const [, first, , second] = turns([...HIT, 0.149, ...HIT, 0], { you });
    assert.deepEqual(first, ["player", null, "stunned"]);
    assert.equal(second[0], "boss");
    assert.equal(turns([...HIT, 0.15, 0, 0.2], { you })[1][1], 30);
  });

  test("the auto-reply sends back a share of after-hours attacks only", () => {
    const you = { effects: { reflect: 0.15 } };
    const signature = { chance: 1, type: "after-hours", damage: 0.16 };
    const attack = turns([MISS], { you, boss: { signature } });
    assert.deepEqual(attack.slice(1, 3), [["boss", 16, undefined], ["player", 24, "reflected"]]);
    const other = turns([MISS], { you, boss: { signature: { ...signature, type: "call" } } });
    assert.ok(other.every(([, , word]) => word !== "reflected"));
  });

  test("a dazed player loses the turn, does half, or is fine, a third each", () => {
    const boss = { signature: { chance: 0.25, type: null, damage: 0.16, daze: true } };
    const next = (rolled) => turns([MISS, 0, rolled, ...HIT], { boss })[2];
    assert.deepEqual(next(0.33), ["boss", null, "stunned"]);
    assert.deepEqual(next(0.34), ["player", 13, "half"]);
    assert.deepEqual(next(0.66), ["player", 13, "half"]);
    assert.deepEqual(next(0.67), ["player", 25, undefined]);
  });

  test("bleeding takes its share at the start of each of the player's turns, then stops", () => {
    const boss = { signature: { chance: 0.25, type: null, damage: 0.08, bleed: 3 } };
    const all = turns([MISS, 0], { boss, you: { hp: 1000, hpMax: 1000 } });
    assert.deepEqual(all[1], ["boss", null, undefined]);
    assert.deepEqual(all.filter(([, , word]) => word === "bleed"), Array(3).fill(["boss", 80, "bleed"]));
  });

  test("a thief takes a share of the cash, up to a limit for each attack and each fight", () => {
    const signature = { chance: 1, type: null, damage: 0, steal: { share: 0.01, max: 300, fight: 900 } };
    const lost = (cash, times) =>
      outcome(Array(times).fill([MISS, 0]).flat(), {
        boss: { signature: { ...signature, chance: 0.5 } },
        you: { cash },
      }).cashLost;
    assert.equal(lost(10_000, 1), 100);
    assert.equal(lost(10_000, 2), 200);
    assert.equal(lost(1_000_000, 1), 300);
    assert.equal(lost(1_000_000, 5), 900);
    assert.equal(lost(0, 5), 0);
    const boss = { signature, hp: 30 };
    const won = outcome([MISS, 0, 0, 0.999], { boss, you: { cash: 10_000, strength: 90 } });
    assert.deepEqual([won.won, won.cashLost], [true, 0]);
    assert.ok(won.log.some(({ more }) => more?.some(({ key }) => key === "combat.steal")));
  });

  test("the parachute opens once, and a fight can still be won after it", () => {
    const you = { hp: 10, effects: { revive: 0.3 } };
    const lost = outcome([MISS, 0, 0.2, MISS, 0, 0.999], { you });
    assert.deepEqual([lost.won, lost.revived], [false, true]);
    assert.deepEqual(
      lost.turns.filter(({ word }) => word === "revived").map(({ playerHp, heal }) => [playerHp, heal]),
      [[30, 30]],
    );
    const won = outcome([MISS, 0, 0.2, ...HIT], { you, boss: { hp: 20 } });
    assert.deepEqual([won.won, won.playerHp], [true, 30]);
  });

  test("the board sends someone from Floors 1 to 3, and still gets its own hit", () => {
    const { signature } = BOSSES.find((boss) => boss.signature.minions);
    for (const [rolled, floor] of [[0, 1], [0.34, 2], [0.999, 3]]) {
      const { turns: all } = outcome([MISS, 0, rolled], { boss: { floor: 10, signature } });
      assert.deepEqual(all.slice(1, 3).map((turn) => turn.signature), [10, floor]);
      const after = all.slice(3).find((turn) => turn.actor === "boss" && turn.word !== "stunned");
      assert.equal(after.signature, undefined);
    }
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
    const tank = { name: "tank", hp: 100, hpMax: 100, strength: 1, defense: 9999, speed: 1, dexterity: 1, cash: 0, effects: {} };
    const { turns } = resolveFight(tank, boss, rollFloat);
    const hits = turns.filter(({ actor, damage, signature }) => actor === "boss" && damage && !signature);
    assert.ok(hits.length > 3);
    assert.ok(hits.every(({ damage }) => damage === 3));
  });

  test("the headphones stop calls and gossip, and nothing else", () => {
    const { block } = bySlug("anc-max").effects;
    for (const { floor } of BOSSES) {
      const used = [...fights(floor, { armor: "anc-max" })].flatMap(({ turns }) =>
        turns.filter((turn) => turn.signature),
      );
      assert.ok(used.length > 20, `floor ${floor}`);
      for (const { signature, word, damage } of used) {
        // On the top floor, the attack may come from someone the boss brought along.
        const blocked = block.includes(BOSSES[signature - 1].signature.type);
        assert.equal(word === "blocked", blocked);
        if (blocked) assert.equal(damage, null);
      }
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
  const player = (changes) => ({ ...wearing(), cash: 0, boss_wins: {}, drop_misses: {}, ...changes });
  const never = () => 0.999999;
  const always = () => 0;
  const isPiece = ({ id }) => GEAR.some((item) => item.id === id);
  const dropped = ({ items }) => items.filter((change) => change.dropped && isPiece(change)).map(({ id }) => id);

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

describe("loot", () => {
  const player = () => ({ ...wearing(), cash: 0, boss_wins: {}, drop_misses: {} });

  test("every line is something the game has, and drops on its own floor only", () => {
    assert.deepEqual(Object.keys(FLOOR_LOOT).map(Number), BOSSES.map(({ floor }) => floor));
    for (const [floor, list] of Object.entries(FLOOR_LOOT)) {
      for (const { item: slug, chance } of list) {
        if (!slug) continue;
        const item = bySlug(slug);
        assert.ok(item, `${slug} is not in the catalog`);
        assert.deepEqual(lootSource(item), { floor: Number(floor), chance });
        if (item.floor !== null) assert.equal(item.floor, Number(floor), slug);
      }
    }
    for (const item of ITEMS.filter(({ kind }) => ["perk", "valuable", "keepsake"].includes(kind))) {
      assert.notEqual(Boolean(lootSource(item)), isEventItem(item), `${item.slug} has one source`);
    }
    assert.equal(lootSource(bySlug("hoodie")), undefined);
  });

  test("a lucky win gets every line, and an unlucky one gets none", () => {
    for (const { floor } of BOSSES) {
      const profile = player();
      const { items, notes } = winLoot(profile, ITEMS, [], floor, () => 0);
      const list = FLOOR_LOOT[floor];
      for (const { item: slug } of list.filter(({ item }) => item)) {
        assert.ok(items.some((change) => change.id === bySlug(slug).id && change.delta === 1 && change.dropped));
      }
      assert.equal(items.length, 2 + list.filter(({ item }) => item).length);
      assert.equal(profile.cash, list.reduce((sum, { cash = 0 }) => sum + cash, 0));
      assert.equal(notes.filter(({ key }) => key.startsWith("log.loot.")).length, list.length);
      const poor = player();
      assert.deepEqual(winLoot(poor, ITEMS, [], floor, () => 0.999999), { items: [], notes: [] });
      assert.equal(poor.cash, 0);
    }
  });

  test("each line comes as often as the boss card says", () => {
    const wins = 40_000;
    for (const { floor } of BOSSES) {
      setSeed(floor);
      const seen = {};
      const profile = player();
      for (let win = 0; win < wins; win += 1) {
        for (const { key, params, refs } of winLoot(profile, ITEMS, [], floor, rollFloat).notes) {
          if (!key.startsWith("log.loot.")) continue;
          const name = params.loot ?? refs.item.split(".")[1];
          seen[name] = (seen[name] ?? 0) + 1;
        }
      }
      for (const { item, name = item, chance } of FLOOR_LOOT[floor]) {
        assert.ok(Math.abs(seen[name] / wins - chance) < 0.01, `${name}: ${seen[name] / wins}`);
      }
    }
  });
});

describe("spare copies", () => {
  const stapler = bySlug("broken-stapler");
  const copies = (quantity, upgrades = 0) => ({ quantity, upgrades });

  test("the last copy of gear always stays, old gear has no spares, and valuables all sell", () => {
    assert.deepEqual([0, 1, 2, 5].map((n) => spareCopies(stapler, n)), [0, 0, 1, 4]);
    for (const old of ITEMS.filter((item) => item.replaced_by)) assert.equal(spareCopies(old, 5), 0);
    assert.equal(spareCopies(bySlug("fake-watch"), 2), 2);
    for (const slug of ["snacks", "painkillers"]) assert.equal(spareCopies(bySlug(slug), 9), 0);
  });

  test("prices follow the design", () => {
    const prices = (slug) => [upgradePrice(bySlug(slug)), salePrice(bySlug(slug))];
    assert.deepEqual(prices("cc-ceo"), [3000, 300]);
    assert.deepEqual(prices("delete-database"), [50_000, 5000]);
    assert.deepEqual(prices("labor-law"), [100_000, 10_000]);
    assert.equal(salePrice(bySlug("fake-watch")), 400);
    const everything = GEAR.reduce((sum, item) => sum + UPGRADE.max * upgradePrice(item), 0);
    assert.ok(everything > 1_200_000 && everything < 1_300_000, `${everything}`);
    // Selling can never pay for buying the piece again.
    for (const item of GEAR) assert.ok(salePrice(item) < item.price / 10);
  });

  test("an upgrade needs a spare, the cash and a level that is left", () => {
    const rich = { cash: upgradePrice(stapler) };
    assert.equal(upgradeRefusal(rich, stapler, copies(2)), null);
    assert.equal(upgradeRefusal(rich, stapler, copies(2, UPGRADE.max - 1)), null);
    assert.equal(upgradeRefusal(rich, stapler, copies(2, UPGRADE.max)).key, "err.upgradeMax");
    assert.equal(upgradeRefusal(rich, stapler, copies(1)).key, "err.upgradeSpare");
    assert.equal(upgradeRefusal(rich, stapler, copies(0)).key, "err.notOwned");
    assert.equal(upgradeRefusal({ cash: rich.cash - 1 }, stapler, copies(2)).key, "err.cash");
    assert.equal(upgradeRefusal(rich, bySlug("snacks"), copies(9)).key, "err.notOwned");
    const [old] = ITEMS.filter((item) => item.replaced_by);
    assert.equal(upgradeRefusal({ cash: 1e6 }, old, copies(9)).key, "err.upgradeSpare");
  });

  test("each upgrade adds a tenth of every stat, only to the piece that has it", () => {
    const [weapon, armor] = [bySlug("cc-ceo"), bySlug("anc-max")];
    assert.deepEqual([0, 1, 2, 3].map((n) => gearStats(weapon, n).str), [45, 50, 54, 59]);
    const row = { item_id: weapon.id, quantity: 1, upgrades: 3 };
    const bonus = equippedBonuses(wearing(weapon, armor), ITEMS, [row]);
    assert.deepEqual(bonus, { str: 59, def: armor.def_bonus, spd: armor.spd_bonus, dex: 20 });
    assert.deepEqual(equippedBonuses(wearing(null, armor), ITEMS, [row]).str, 0);
    for (const item of GEAR) assert.ok(gearStats(item, 1).str + gearStats(item, 1).def > item.str_bonus + item.def_bonus);
  });
});

describe("after the fight", () => {
  const now = Date.parse("2026-12-30T12:00:00Z");
  const player = (changes) => ({ cash: 100, payout_day: null, jail_until: null, ...changes });

  test("the parachute pays once a game day, and only when it opened", () => {
    const { effects } = bySlug("golden-parachute");
    const profile = player();
    assert.deepEqual(afterFight(profile, effects, false, now, () => 0), []);
    assert.deepEqual([profile.cash, profile.payout_day], [100, null]);
    const [note] = afterFight(profile, effects, true, now, () => 0);
    assert.deepEqual(note, { key: "log.gear.payout", params: { cash: effects.payout } });
    assert.deepEqual([profile.cash, profile.payout_day], [100 + effects.payout, gameDay(now)]);
    assert.deepEqual(afterFight(profile, effects, true, now + 60_000, () => 0), []);
    assert.equal(afterFight(profile, effects, true, now + 24 * 3_600_000, () => 0).length, 1);
    assert.equal(profile.cash, 100 + 2 * effects.payout);
  });

  test("the delete button sometimes ends in HR Detention", () => {
    const { effects } = bySlug("delete-database");
    const profile = player();
    assert.deepEqual(afterFight(profile, effects, false, now, () => effects.detention), []);
    assert.equal(profile.jail_until, null);
    const [note] = afterFight(profile, effects, false, now, () => effects.detention - 0.001);
    assert.equal(note.key, "log.gear.detention");
    assert.equal(Date.parse(profile.jail_until), now + DETENTION_MS);
  });
});

describe("job titles", () => {
  const promoted = (job_title, floor) => isPromotion({ job_title }, BOSSES[floor - 1], BOSSES);

  test("each floor gives a better one than the last", () => {
    assert.equal(topFloor(BOSSES), BOSSES.length);
    assert.equal(new Set(BOSSES.map((boss) => boss.job_title)).size, BOSSES.length);
    assert.ok(promoted("Junior Executive", 1));
    for (const { floor, job_title } of BOSSES.slice(0, -1)) {
      assert.ok(promoted(job_title, floor + 1));
      assert.ok(!promoted(job_title, floor));
    }
  });

  test("nobody who already beat the CEO is demoted", () => {
    for (const { floor } of BOSSES) assert.ok(!promoted(BOSSES.at(-1).job_title, floor));
  });
});

test("gear above Floor 1 needs its floor beaten, not just reached", () => {
  for (const item of ITEMS) {
    const reached = { floor_unlocked: item.floor, boss_wins: { 1: 3 } };
    assert.equal(floorToBeat(reached, item), item.floor > 1 ? item.floor : null);
    assert.equal(floorToBeat({ boss_wins: { [item.floor]: 1 } }, item), null);
  }
});
