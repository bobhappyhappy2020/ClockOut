import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { BOSSES, GEAR, ITEMS } from "./catalog.mjs";
import "./src-alias.mjs";

const { translations } = await import("../src/i18n/translations.ts");
const { encodeMessage, renderMessage } = await import("../src/i18n/message.ts");
const { SPRITES } = await import("../src/components/pixel-sprites.ts");
const { CRIMES } = await import("../src/lib/crimes.ts");
const { dayStart } = await import("../src/lib/game-day.ts");
const { ACHIEVEMENTS, CASH, GROUPS, SHOWCASE_SIZE, TIERS, award, rewardMemo, showcaseRefusal } =
  await import("../src/lib/achievements.ts");
const { countGroups, countMemo } = await import("../src/lib/memo-counts.ts");

const { en, zh } = translations;
const NOW = dayStart("2027-01-10") + 12 * 3_600_000;
const itemId = (slug) => ITEMS.find((item) => item.slug === slug).id;
const find = (id) => ACHIEVEMENTS.find((known) => known.id === id);

/** A new player. */
const profile = (changes = {}) => ({
  ...{ cash: 0, level: 1, strength: 10, defense: 10, speed: 10, dexterity: 10 },
  ...{ boss_wins: {}, event: {}, achievements: {}, counts: {}, equipped_weapon_id: null },
  ...changes,
});
const owned = (rows) =>
  Object.entries(rows).map(([slug, upgrades]) => ({ item_id: itemId(slug), quantity: 1, upgrades }));
const standing = (changes, inventory = {}, memo) => ({
  profile: profile(changes),
  items: ITEMS,
  inventory: owned(inventory),
  memo,
});
const earnedBy = (...args) => award(standing(...args), NOW)?.earned.map(({ id }) => id) ?? [];

describe("everything in the list can be shown", () => {
  test("texts in both languages, and icons", () => {
    const texts = new Set();
    for (const { id, group, sprite, gold } of ACHIEVEMENTS) {
      const parts = ["name", "how", group === "secret" && "hint", gold && "gold"].filter(Boolean);
      for (const key of parts.map((part) => `achievement.${id}.${part}`)) {
        assert.ok(en[key] && zh[key], `no text for ${key}`);
        texts.add(key);
      }
      for (const name of [sprite, gold].filter(Boolean)) {
        assert.ok(Object.hasOwn(SPRITES, name), `no sprite called ${name}`);
        for (const row of SPRITES[name]) assert.equal(row.length, SPRITES[name].length, `${name} is not square`);
      }
    }
    const written = Object.keys(en).filter((key) => key.startsWith("achievement."));
    assert.deepEqual(written.filter((key) => !texts.has(key)), [], "texts that nothing uses");
    for (const group of GROUPS) assert.ok(en[`ach.group.${group}`] && zh[`ach.group.${group}`], group);
  });

  test("one goal and a rarity, or three goals for the borders", () => {
    assert.equal(new Set(ACHIEVEMENTS.map(({ id }) => id)).size, ACHIEVEMENTS.length);
    for (const { id, goals, rarity } of ACHIEVEMENTS) {
      assert.equal(goals.length, rarity ? 1 : TIERS.length, id);
      assert.ok(goals.every((goal, index) => goal > (goals[index - 1] ?? 0)), id);
    }
  });

  test("a goal that means all of something is all of it", () => {
    assert.deepEqual(find("assets").goals, [GEAR.length]);
    assert.equal(en["achievement.board.how"].includes(BOSSES.at(-1).name), true);
  });

  // The balance was worked out with this total. Change it only on purpose.
  test("all of it together pays $59,600", () => {
    const cash = ACHIEVEMENTS.flatMap(({ goals, rarity }) => goals.map((_, border) => CASH[rarity ?? TIERS[border]]));
    assert.equal(cash.reduce((sum, paid) => sum + paid), 59_600);
  });
});

describe("counting memos", () => {
  const used = (slug) => ({
    key: "log.item.use",
    params: { item: ITEMS.find((item) => item.slug === slug).name },
    refs: { item: `item.${slug}.name` },
  });
  /** What each memo counts as. Every shape the game writes that is worth something. */
  const MEMOS = [
    ...CRIMES.map(({ id }) => [
      { key: `crime.${id}.success`, more: [{ key: "log.crime.gain", params: { cash: 12, xp: 4 } }] },
      { slack: 1, [`crime.${id}`]: 1 },
    ]),
    [{ key: "log.crime.success", params: { crime: "Pretend Busy" }, refs: { crime: "crime.fake-busy.name" } }, { slack: 1, "crime.fake-busy": 1 }],
    ["Pretend Busy succeeded (88%). +$20, +8 XP. Level up! Now L3.", { slack: 1, "crime.fake-busy": 1 }],
    ["Fake Sick Leave succeeded (72%). +$41, +16 XP.", { slack: 1, "crime.fake-sick-leave": 1 }],
    [{ key: "crime.fake-busy.caught", more: [{ key: "log.crime.loss" }, { key: "log.crime.detained", params: { min: 1 } }] }, { detentions: 1 }],
    [{ key: "crime.fake-busy.fail", more: [{ key: "log.crime.burnout" }] }, { wards: 1 }],
    [{ key: "log.crime.fail", more: [{ key: "log.crime.pip" }] }, { detentions: 1 }],
    ["Pretend Busy failed (88%). Mental Health -2.", {}],
    [{ key: "log.breakTaken", more: [{ key: "log.shop.morale", params: { n: 20 } }] }, { breaks: 1 }],
    [{ key: "log.break" }, { breaks: 1 }],
    ["Long bathroom break. Morale +20.", { breaks: 1 }],
    [{ key: "log.boss.win", params: { boss: BOSSES[0].name, cash: 90, xp: 45 }, refs: { boss: "boss.1.name" } }, { wins: 1 }],
    ["Beat Floor 5 CEO. +$700, +350 XP. Floor 2 unlocked.", { wins: 1 }],
    [{ key: "log.boss.win", more: [{ key: "log.gear.detention", params: { min: 5 } }] }, { wins: 1, detentions: 1, ownDetentions: 1 }],
    [{ key: "log.boss.lose" }, { wards: 1 }],
    [{ key: "log.escape.bought", more: [{ key: "log.escape.hospital" }] }, { clinic: 1 }],
    [{ key: "log.escape.owned", more: [{ key: "log.escape.jail" }] }, {}],
    [used("iced-americano"), { drinks: 1 }],
    [used("bubble-tea"), { drinks: 1 }],
    [used("kopi-luwak"), { drinks: 1 }],
    [used("fake-mc"), { clinic: 1 }],
    [used("weekend-pass"), { weekendPasses: 1 }],
    [used("snacks"), {}],
    ["Used Iced Americano (冰美式).", { drinks: 1 }],
    ["Something no version of the game wrote", {}],
  ];
  const text = (memo) => (typeof memo === "string" ? memo : encodeMessage(memo));
  /** What `group_memos` in the database does. */
  const group = (memo, times = 1, minutes = [0]) => ({ memo: text(memo).replace(/\d+/g, "0"), times, minutes });

  test("each memo counts as what it says, also with its numbers taken out", () => {
    for (const [memo, expected] of MEMOS) {
      assert.deepEqual(countGroups([group(memo)], ITEMS), expected, text(memo));
      if (typeof memo === "string") continue;
      const counts = {};
      countMemo(counts, memo, ITEMS, [NOW]);
      assert.deepEqual(counts, expected, text(memo));
    }
  });

  test("equal memos count as often as they were written", () => {
    const counts = countGroups([group(used("bubble-tea"), 40), group(used("iced-americano"), 2)], ITEMS);
    assert.deepEqual(counts, { drinks: 42 });
  });

  test("the early train leaves from 5:50 PM until 6:00 PM, Malaysia time", () => {
    const sneak = { key: "crime.sneak-out.success" };
    for (const [clock, caught] of [["17:49", 0], ["17:50", 1], ["17:59", 1], ["18:00", 0], ["05:55", 0]]) {
      const at = Date.parse(`2027-01-10T${clock}:30+08:00`);
      const counts = {};
      countMemo(counts, sneak, ITEMS, [at]);
      assert.equal(counts.earlyTrain ?? 0, caught, clock);
      const minute = Math.floor(at / 60_000) % 1440;
      assert.equal(countGroups([group(sneak, 9, [1, minute])], ITEMS).earlyTrain ?? 0, caught * 9, clock);
    }
  });
});

describe("what earns each one", () => {
  const all = (value) => Object.fromEntries(BOSSES.map(({ floor }) => [floor, value]));
  const pieces = Object.fromEntries(GEAR.map(({ slug }) => [slug, 0]));
  const win = { key: "log.boss.win", refs: { boss: "boss.10.name" } };
  const holding = (slug) => ({ equipped_weapon_id: itemId(slug) });
  /** Just enough, and just too little. */
  const CASES = {
    snake: [[{ counts: { slack: 75 } }], [{ counts: { slack: 74 } }]],
    toilet: [[{ counts: { breaks: 10 } }], [{ counts: { breaks: 9 } }]],
    duties: [
      [{ counts: Object.fromEntries(CRIMES.map(({ id }) => [`crime.${id}`, 1])) }],
      [{ counts: Object.fromEntries(CRIMES.slice(1).map(({ id }) => [`crime.${id}`, 1])) }],
    ],
    backup: [[{ counts: { "crime.drop-production": 10 } }], [{ counts: { "crime.drop-production": 9 } }]],
    confirmed: [[{ level: 5 }], [{ level: 4 }]],
    tabs: [
      [{ strength: 100, defense: 100, speed: 100, dexterity: 100 }],
      [{ strength: 100, defense: 100, speed: 100, dexterity: 99 }],
    ],
    hrdc: [[{ strength: 410 }], [{ strength: 409 }]],
    chair: [[{ level: 10 }], [{ level: 9 }]],
    "five-minutes": [[{ boss_wins: { 1: 1 } }], [{ boss_wins: { 2: 1 } }]],
    barely: [[{ boss_wins: { 5: 1 } }], [{ boss_wins: { 4: 1 } }]],
    rm12: [[{ boss_wins: { 6: 12 } }], [{ boss_wins: { 6: 11 } }]],
    board: [[{ boss_wins: { 10: 1 } }], [{ boss_wins: { 9: 1 } }]],
    flat: [[{ boss_wins: all(200) }], [{ boss_wins: { ...all(200), 10: 199 } }]],
    squatter: [[{ counts: { wins: 30 } }], [{ counts: { wins: 29 } }]],
    panadol: [[{ counts: { wards: 1 } }], [{}]],
    lounge: [[{ counts: { detentions: 10 } }], [{ counts: { detentions: 9 } }]],
    clinic: [[{ counts: { clinic: 1 } }], [{}]],
    epf: [[{ cash: 10_000 }], [{ cash: 9_999 }]],
    kopi: [[{ counts: { drinks: 30 } }], [{ counts: { drinks: 29 } }]],
    klcc: [[{ cash: 100_000 }], [{ cash: 99_999 }]],
    final: [[{}, { "sticky-note": 3 }], [{}, { "sticky-note": 2 }]],
    mythic: [[{}, { "labor-law": 0 }], [{}, { "delete-database": 0 }]],
    assets: [[{}, pieces], [{}, { ...pieces, "labor-law": undefined }]],
    bonus: [[{ event: { got: { "auntie-shield": 1 } } }], [{ event: { got: { "bak-kwa": 1 } } }]],
    flowers: [[{ event: { got: { bouquet: 1 } } }], [{}]],
    increment: [[{ event: { got: { "salary-memo": 1 } } }], [{}]],
    cuti: [[{ counts: { weekendPasses: 1 } }], [{ event: { got: { "weekend-pass": 1 } } }]],
    thirteenth: [[{ event: { got: { "bonus-envelope": 1 } } }], [{}]],
    maggi: [[{ cash: 24 }, {}, { key: "log.shop.buy" }], [{ cash: 25 }, {}, { key: "log.shop.buy" }]],
    lrt: [[{ counts: { earlyTrain: 1 } }], [{ counts: { "crime.sneak-out": 1 } }]],
    shared: [[{ counts: { ownDetentions: 1 } }], [{ counts: { detentions: 1 } }]],
    stapler: [
      [holding("broken-stapler"), {}, win],
      [holding("broken-stapler"), {}, { ...win, refs: { boss: "boss.9.name" } }],
    ],
  };

  test("every achievement has a case here", () => {
    assert.deepEqual(Object.keys(CASES).sort(), ACHIEVEMENTS.map(({ id }) => id).sort());
  });

  for (const [id, [enough, short]] of Object.entries(CASES)) {
    test(id, () => {
      const present = ([changes, inventory, memo]) => [
        changes,
        Object.fromEntries(Object.entries(inventory ?? {}).filter(([, value]) => value !== undefined)),
        memo,
      ];
      assert.ok(earnedBy(...present(enough)).includes(id), "enough");
      assert.ok(!earnedBy(...present(short)).includes(id), "too little");
    });
  }

  test("other gear, a loss and a cheap life do not count for the secrets", () => {
    assert.deepEqual(earnedBy(holding("sticky-note"), {}, win), []);
    assert.deepEqual(earnedBy(holding("broken-stapler"), {}, { ...win, key: "log.boss.lose" }), []);
    assert.deepEqual(earnedBy({ cash: 3 }, {}, { key: "log.breakTaken" }), []);
    assert.deepEqual(earnedBy({ cash: 3 }, {}, { key: "log.escape.bought" }), ["maggi"]);
    assert.deepEqual(earnedBy({ cash: 3 }, {}, { key: "log.nameCard" }), ["maggi"]);
  });
});

describe("paying", () => {
  test("cash the player had right before spending it counts as held", () => {
    const player = { ...standing({ cash: 50_000 }), cashBefore: 100_000 };
    assert.deepEqual(award(player, NOW).earned.map(({ id }) => id), ["epf", "klcc"]);
  });

  test("each one pays once, and again only for a better border", () => {
    const player = standing({ counts: { breaks: 10 } });
    assert.deepEqual(award(player, NOW), { earned: [{ id: "toilet", borders: 1, upgraded: false }], cash: CASH.bronze });
    assert.equal(award(player, NOW), null);
    player.profile.counts = { breaks: 150 };
    assert.deepEqual(award(player, NOW + 1), { earned: [{ id: "toilet", borders: 2, upgraded: true }], cash: CASH.silver });
    assert.equal(award(player, NOW), null);
    assert.equal(player.profile.cash, CASH.bronze + CASH.silver);
    assert.deepEqual(player.profile.achievements.toilet.map(Date.parse), [NOW, NOW + 1]);
  });

  test("past play pays every border it reached", () => {
    const player = standing({ counts: { breaks: 600 }, level: 50 });
    const { earned, cash } = award(player, NOW);
    assert.deepEqual(earned.map(({ id, borders }) => [id, borders]), [["toilet", 3], ["confirmed", 1], ["chair", 2]]);
    assert.equal(cash, CASH.bronze + CASH.silver + CASH.gold + CASH.common + CASH.bronze + CASH.silver);
    assert.equal(player.profile.cash, cash);
  });

  test("the cash of one never earns another in the same action", () => {
    const player = standing({ cash: 9_950, level: 5 });
    assert.deepEqual(award(player, NOW).earned.map(({ id }) => id), ["confirmed"]);
    assert.equal(player.profile.cash, 10_050);
    assert.deepEqual(award(player, NOW).earned.map(({ id }) => id), ["epf"]);
  });

  test("what is earned stays earned, and is not paid again", () => {
    const player = standing({ cash: 10_000 });
    award(player, NOW);
    const dates = structuredClone(player.profile.achievements);
    for (const cash of [0, 20_000]) {
      player.profile.cash = cash;
      assert.equal(award(player, NOW + 5), null);
      assert.deepEqual(player.profile.achievements, dates);
    }
  });

  test("the profile it started from does not change", () => {
    const before = profile({ level: 5 });
    award({ ...standing(), profile: { ...before } }, NOW);
    assert.deepEqual(before, profile({ level: 5 }));
  });

  test("the memo names one, and adds up several", () => {
    const say = (earned, cash) => {
      const memo = rewardMemo({ earned, cash });
      return [renderMessage("en", memo), renderMessage("zh", memo)];
    };
    const one = (id, borders, upgraded = false) => ({ id, borders, upgraded });
    assert.deepEqual(say([one("rm12", 1)], 500), [
      "Achievement earned: RM12, Finally Claimed. +$500.",
      "获得成就：那十二块终于报下来了。+$500。",
    ]);
    assert.deepEqual(say([one("snake", 3, true)], 5000), [
      "Moby Slack upgraded to Gold. +$5,000.",
      "摸出一头鲸升为金框。+$5,000。",
    ]);
    assert.deepEqual(say([one("rm12", 1), one("snake", 1)], 600), [
      "2 achievements earned. +$600.",
      "获得 2 个成就。+$600。",
    ]);
  });
});

describe("the five on the desk", () => {
  const earned = Object.fromEntries(ACHIEVEMENTS.slice(0, 7).map(({ id }) => [id, ["2027-01-01T00:00:00Z"]]));
  const ids = Object.keys(earned);

  test("any earned ones, up to five, in any order", () => {
    for (const picked of [[], ids.slice(0, 1), ids.slice(0, SHOWCASE_SIZE), ids.slice(2).reverse()]) {
      assert.equal(showcaseRefusal(earned, picked), null, picked.join());
    }
  });

  test("nothing else", () => {
    const [first, second] = ids;
    for (const picked of [
      ids.slice(0, 6), [first, first], [first, "stapler"], ["made-up"], ["__proto__"], ["constructor"], [null],
      [[first]], [{ id: first }], first, { 0: first, length: 1 }, null, undefined, 5, [first, null, second],
    ]) {
      assert.equal(showcaseRefusal(earned, picked)?.key, "err.showcase", JSON.stringify(picked));
    }
    assert.equal(showcaseRefusal({ [first]: [] }, [first])?.key, "err.showcase");
  });
});
