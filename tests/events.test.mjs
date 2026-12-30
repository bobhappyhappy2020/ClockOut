import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { ITEMS } from "./catalog.mjs";
import { rollFloat, setSeed } from "./seeded-rng.mjs";
import "./src-alias.mjs";

const { SPRITES } = await import("../src/components/pixel-sprites.ts");
const { renderMessage } = await import("../src/i18n/message.ts");
const { translations } = await import("../src/i18n/translations.ts");
const { barRefill } = await import("../src/lib/bar-refill.ts");
const {
  EVENTS,
  activeEvent,
  clearLeftovers,
  describeBox,
  dropStatus,
  eventCash,
  eventLoot,
  eventTally,
  eventThrow,
  isEventItem,
} = await import("../src/lib/events.ts");
const { dayEnd, dayStart, gameDay } = await import("../src/lib/game-day.ts");
const { bestPiece, equippedBonuses, equippedEffects, wornPiece } = await import("../src/lib/gear.ts");
const { applyItem, withChanges } = await import("../src/lib/items.ts");
const { applyRegen, topUpNerve } = await import("../src/lib/regen.ts");

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

/** A moment on Malaysia's clock. */
const at = (day, time = "12:00:00.000") => Date.parse(`${day}T${time}+08:00`);
const CNY = at("2027-02-08");
const LOVE = at("2027-02-14");
const APRIL = at("2027-04-01");
const MERDEKA = at("2027-08-31");
const XMAS = at("2027-12-25");
const QUIET = at("2027-06-15");

const bySlug = (slug) => ITEMS.find((item) => item.slug === slug);
const row = (slug, quantity = 1, upgrades = 0) => ({
  user_id: "", item_id: bySlug(slug).id, quantity, dropped: 0, upgrades,
});
const eventOf = (id) => EVENTS.find((event) => event.id === id);
const dropOf = (slug) => EVENTS.flatMap(({ drops }) => drops).find((drop) => drop.slug === slug);

const player = (changes = {}) => ({
  level: 10, cash: 0, happy: 50, happy_max: 118, life: 10, life_max: 145, nerve: 24, nerve_max: 24,
  energy: 0, energy_max: 145, boss_wins: {}, drop_misses: {}, event: {}, boosts: {},
  equipped_weapon_id: null, equipped_armor_id: null,
  ...changes,
});

/** Dice that fail the test when more are rolled than expected. */
function dice(...rolls) {
  const roll = () => {
    assert.ok(rolls.length, "one roll too many");
    return rolls.shift();
  };
  roll.left = () => rolls.length;
  return roll;
}

/** One success at `now`. Returns what it brought, by slug. */
function win(profile, now, roll, { inventory = [], source = "boss" } = {}) {
  const loot = eventLoot(profile, ITEMS, inventory, source, now, roll);
  const slugs = loot.items.map(({ id }) => ITEMS.find((item) => item.id === id).slug);
  return { ...loot, slugs, keys: loot.notes.map(({ key }) => key) };
}

describe("dates", () => {
  for (const { id, dates } of EVENTS) {
    for (const [from, until] of dates) {
      test(`${id} runs from the first minute of ${from} to the last of ${until}`, () => {
        const id_ = (now) => activeEvent(now)?.id;
        assert.ok(from <= until);
        assert.notEqual(id_(at(from) - 24 * HOUR), id);
        assert.notEqual(id_(at(from, "00:00:00.000") - 1), id);
        assert.equal(id_(at(from, "00:00:00.000")), id);
        assert.equal(id_(at(from, "00:00:59.999")), id);
        assert.equal(id_(at(until, "23:59:00.000")), id);
        assert.equal(id_(at(until, "23:59:59.999")), id);
        assert.notEqual(id_(at(until, "23:59:59.999") + 1), id);
        assert.notEqual(id_(at(until) + 24 * HOUR), id);
        assert.equal(activeEvent(at(from)).ends, at(until, "23:59:59.999") + 1);
      });
    }
  }

  test("a day starts and ends at 12:00 AM in Malaysia", () => {
    assert.equal(new Date(dayStart("2027-02-05")).toISOString(), "2027-02-04T16:00:00.000Z");
    assert.equal(dayEnd("2027-02-05"), dayStart("2027-02-06"));
    assert.equal(gameDay(dayEnd("2027-12-31")), "2028-01-01");
  });

  test("no two events are ever on together", () => {
    const all = EVENTS.flatMap(({ dates }) => dates).sort();
    all.slice(1).forEach(([from], index) => assert.ok(all[index][1] < from, from));
  });

  test("nothing is on when this ships, and the first event is Lunar New Year", () => {
    for (let now = at("2026-12-31"); now < at("2027-02-05", "00:00:00.000"); now += HOUR) {
      assert.equal(activeEvent(now), null, new Date(now).toISOString());
    }
    // New Year's Day is 6 February 2027 on Malaysia's official holiday list.
    assert.deepEqual(eventOf("cny").dates[0], ["2027-02-05", "2027-02-12"]);
  });

  test("outside an event nothing drops, pays, or is thrown, and no dice are rolled", () => {
    const everything = ITEMS.filter(isEventItem).map(({ slug }) => row(slug, 5));
    for (const now of [QUIET, at("2027-02-04", "23:59:59.999")]) {
      const profile = player();
      for (const source of ["boss", "slack"]) {
        assert.deepEqual(eventLoot(profile, ITEMS, [], source, now, dice()), { items: [], notes: [] });
      }
      assert.deepEqual(eventCash(profile, ITEMS, everything, 1000, now), []);
      assert.equal(eventThrow(ITEMS, everything, now), undefined);
      assert.deepEqual(profile, player());
    }
  });
});

describe("everything an event needs is there", () => {
  const { en, zh } = translations;
  const boxed = (drop) => (drop.opens ?? []).flatMap((outcome) => outcome.item ?? []);

  test("each event has a name and a line, and each drop a name, a sprite and a row or a box", () => {
    for (const { id, drops } of EVENTS) {
      for (const part of ["name", "blurb"]) assert.ok(en[`event.${id}.${part}`] && zh[`event.${id}.${part}`], id);
      for (const drop of drops) {
        assert.ok(en[`item.${drop.slug}.name`] && zh[`item.${drop.slug}.name`], drop.slug);
        assert.ok(Object.hasOwn(SPRITES, drop.slug), drop.slug);
        assert.equal(Boolean(bySlug(drop.slug)), !drop.opens, drop.slug);
        for (const slug of boxed(drop)) assert.ok(bySlug(slug), slug);
      }
    }
  });

  test("no item comes from two events, and none is sold or tied to a floor", () => {
    const slugs = EVENTS.flatMap(({ drops }) => drops.flatMap((drop) => [drop.slug, ...boxed(drop)]));
    assert.equal(new Set(slugs).size, slugs.length);
    const items = ITEMS.filter(isEventItem);
    assert.equal(items.length, 9);
    for (const item of items) assert.deepEqual([item.sold, item.floor], [false, null], item.slug);
  });

  test("chances are shares, and a box always holds something", () => {
    for (const { slug, chance, opens } of EVENTS.flatMap(({ drops }) => drops)) {
      assert.ok(chance > 0 && chance <= 1, slug);
      if (!opens) continue;
      assert.ok(Math.abs(opens.reduce((sum, { share }) => sum + share, 0) - 1) < 1e-9, slug);
      for (const line of describeBox(opens)) {
        for (const lang of ["en", "zh"]) assert.doesNotMatch(renderMessage(lang, line), /[{}]|undefined|NaN/);
      }
    }
  });
});

describe("limits", () => {
  const always = () => 0;

  test("red packets stop at five a day and bak kwa at two, and both start again at 12:00 AM", () => {
    const profile = player();
    const days = ["2027-02-05", "2027-02-12"];
    for (const day of days) {
      const packets = [];
      const bakKwa = [];
      for (let n = 0; n < 9; n += 1) {
        const { keys, slugs } = win(profile, at(day, "23:59:59.999"), always, { inventory: [row("auntie-shield")] });
        packets.push(...keys.filter((key) => key === "log.loot.cash"));
        bakKwa.push(...slugs);
      }
      assert.deepEqual([packets.length, bakKwa.length], [5, 2], day);
    }
    assert.equal(profile.event.got["red-packet"], 10);
  });

  test("a day saved ahead of this server's clock still counts", () => {
    const profile = player({
      event: { from: "2027-02-05", day: "2027-02-07", today: { "red-packet": 5, "bak-kwa": 2 }, got: {}, misses: {} },
    });
    const { items, notes } = win(profile, at("2027-02-06", "23:59:59.999"), always, { inventory: [row("auntie-shield")] });
    assert.deepEqual([items, notes], [[], []]);
    assert.equal(profile.event.day, "2027-02-07");
  });

  test("the shield comes by the fifteenth win, once", () => {
    const profile = player();
    const wins = [];
    for (let n = 1; n <= 30; n += 1) if (win(profile, CNY, () => 0.999).slugs.includes("auntie-shield")) wins.push(n);
    assert.deepEqual(wins, [15]);
  });

  test("the bouquet comes by the eighth win and the pass by the tenth", () => {
    for (const [now, slug, sure] of [[LOVE, "bouquet", 8], [MERDEKA, "weekend-pass", 10]]) {
      const profile = player();
      const wins = [];
      for (let n = 1; n <= 30; n += 1) if (win(profile, now, () => 0.9999).slugs.includes(slug)) wins.push(n);
      assert.deepEqual(wins, [sure], slug);
    }
  });

  test("the wins left on the card are the wins the roll uses", () => {
    const profile = player();
    for (let n = 15; n >= 1; n -= 1) {
      const { wins, closed } = dropStatus(eventTally(profile, activeEvent(CNY), CNY), 0, dropOf("auntie-shield"));
      assert.deepEqual([wins, closed], [n, null]);
      win(profile, CNY, () => 0.999);
    }
    assert.equal(dropStatus(eventTally(profile, activeEvent(CNY), CNY), 1, dropOf("auntie-shield")).closed, "total");
  });

  test("someone who still has the shield or lanyard does not get another", () => {
    assert.deepEqual(win(player(), CNY, dice(0.9, 0.9), { inventory: [row("auntie-shield")] }).slugs, []);
    assert.deepEqual(win(player(), MERDEKA, dice(0.9), { inventory: [row("flag-lanyard")] }).slugs, []);
  });

  test("ten mugs are the most, and one thrown makes room for one more", () => {
    const profile = player();
    assert.deepEqual(win(profile, XMAS, dice(0.9), { inventory: [row("santa-mug", 10)] }).slugs, []);
    assert.deepEqual(win(profile, XMAS, dice(0, 0.9), { inventory: [row("santa-mug", 9)] }).slugs, ["santa-mug"]);
  });

  test("an envelope comes once a day and five times in all", () => {
    const profile = player({ level: 1 });
    const inventory = [row("santa-mug", 10)];
    let opened = 0;
    for (let day = 18; day <= 31; day += 1) {
      for (let n = 0; n < 3; n += 1) opened += win(profile, at(`2027-12-${day}`), () => 0.05, { inventory }).keys.length;
      assert.equal(opened, Math.min(5, day - 17));
    }
  });

  test("the memo comes from Slack Off, once, and bosses do not have it", () => {
    const profile = player();
    assert.deepEqual(win(profile, APRIL, dice()).slugs, []);
    const { slugs, items } = win(profile, APRIL, dice(0.999), { source: "slack" });
    assert.deepEqual(slugs, ["salary-memo"]);
    assert.equal(items[0].dropped, false, "no boss dropped it");
    assert.deepEqual(win(profile, APRIL, dice(), { source: "slack" }).slugs, []);
    assert.deepEqual(win(player(), CNY, dice(), { source: "slack" }).slugs, []);
  });

  test("the next event, and the same one a year later, start from nothing", () => {
    const profile = player();
    win(profile, CNY, always);
    win(profile, LOVE, always);
    assert.equal(profile.event.from, "2027-02-13");
    assert.deepEqual(Object.keys(profile.event.got), ["pantry-chocolate", "bouquet"]);
    const old = player({ event: { from: "2026-02-16", day: "2026-02-20", today: {}, got: { "auntie-shield": 1 }, misses: {} } });
    assert.ok(win(old, CNY, always).slugs.includes("auntie-shield"));
  });

  test("an item without a row in the database is skipped", () => {
    const items = ITEMS.filter(({ slug }) => slug !== "bak-kwa");
    const profile = player();
    const { notes } = eventLoot(profile, items, [], "boss", CNY, dice(0.9, 0.9));
    assert.deepEqual(notes, []);
    assert.equal(profile.event.misses["bak-kwa"], undefined);
  });

  test("the drops come as often as the event says", () => {
    setSeed(7);
    const WINS = 40_000;
    for (const [now, slug] of [[CNY, "bak-kwa"], [LOVE, "pantry-chocolate"], [XMAS, "santa-mug"]]) {
      let got = 0;
      for (let n = 0; n < WINS; n += 1) got += win(player({ happy: 0 }), now, rollFloat).slugs.filter((name) => name === slug).length;
      assert.ok(Math.abs(got / WINS - dropOf(slug).chance) < 0.01, `${slug}: ${got / WINS}`);
    }
  });
});

describe("boxes", () => {
  const packet = (roll, changes) => {
    const profile = player(changes);
    return { profile, ...win(profile, CNY, dice(0, roll, 0.9, 0.9)) };
  };

  test("a red packet holds $10, or the RM5 note", () => {
    assert.equal(packet(0.799).profile.cash, 10);
    const note = packet(0.8);
    assert.deepEqual([note.profile.cash, note.slugs], [0, ["rm5-note"]]);
    assert.equal(renderMessage("en", note.notes[0]), "Boss's Thin Red Packet: RM5 Note.");
    assert.equal(renderMessage("zh", note.notes[0]), "薄薄的红包：五令吉纸币。");
  });

  const inventory = [row("santa-mug", 10)];
  const envelope = (changes, owned, ...rolls) => {
    const profile = player(changes);
    const roll = dice(0, ...rolls);
    const loot = win(profile, XMAS, roll, { inventory: [...inventory, ...owned] });
    assert.equal(roll.left(), 0);
    return { profile, ...loot };
  };

  test("an envelope is thanks, cash by level up to a limit, or gear", () => {
    assert.equal(envelope({}, [], 0.399).profile.happy, 0);
    assert.equal(envelope({ level: 10 }, [], 0.55).profile.cash, 1500);
    assert.equal(envelope({ level: 66 }, [], 0.999).profile.cash, 9900);
    assert.equal(envelope({ level: 67 }, [], 0.999).profile.cash, 10_000);
    assert.deepEqual(envelope({ boss_wins: { 1: 1 } }, [], 0.4, 0).slugs, ["broken-stapler"]);
    assert.deepEqual(envelope({ boss_wins: { 1: 1 } }, [], 0.549, 0.999).slugs, ["hoodie"]);
  });

  test("gear from an envelope is new, from a beaten floor, and at most Epic", () => {
    const wins = Object.fromEntries(Array.from({ length: 10 }, (_, index) => [index + 1, 1]));
    const found = new Set();
    for (let n = 0; n < 100; n += 1) {
      const [slug] = envelope({ boss_wins: { ...wins, 4: 0 } }, [row("hoodie")], 0.5, n / 100).slugs;
      found.add(bySlug(slug));
    }
    assert.equal(found.size, 13);
    for (const { slug, floor, rarity } of found) {
      assert.ok(slug !== "hoodie" && floor !== 4 && !["legendary", "mythic"].includes(rarity), slug);
    }
  });

  test("with nothing left to give, the gear is cash", () => {
    assert.equal(envelope({ level: 10 }, [], 0.5).profile.cash, 1500);
    assert.equal(envelope({ level: 10, boss_wins: { 1: 1 } }, [row("broken-stapler"), row("hoodie")], 0.5).profile.cash, 1500);
  });
});

describe("what the items do", () => {
  const [weapon, better, armor] = ["blue-switch", "cc-ceo", "excel-sheet"].map(bySlug);
  const wins = { boss_wins: { 4: 1, 5: 1 } };

  test("the bouquet is the best weapon owned with a tenth more STR on Floors 1 to 5, effects included", () => {
    const profile = player({ ...wins, equipped_weapon_id: bySlug("bouquet").id });
    const inventory = [row("bouquet"), row("blue-switch"), row("cc-ceo", 1, 1)];
    const worn = wornPiece(profile, ITEMS, inventory, bySlug("bouquet"));
    assert.equal(worn.source, better);
    assert.equal(worn.stats.str, 50);
    assert.equal(equippedBonuses(profile, ITEMS, inventory, 5).str, 55);
    assert.equal(equippedBonuses(profile, ITEMS, inventory, 6).str, 50);
    assert.equal(equippedBonuses(profile, ITEMS, inventory).str, 50);
    assert.equal(equippedEffects(profile, ITEMS, inventory).crit_low, better.effects.crit_low);
    assert.equal(equippedBonuses(profile, ITEMS, [row("bouquet")], 1).str, 0);
  });

  test("it never copies a weapon from a floor that is not beaten", () => {
    const profile = player({ boss_wins: { 4: 1 }, equipped_weapon_id: bySlug("bouquet").id });
    const owned = [row("bouquet"), row("blue-switch"), row("cc-ceo")];
    assert.equal(bestPiece(profile, ITEMS, owned, "weapon"), weapon);
  });

  test("the shield has the stats of the best armor, without its effect", () => {
    const profile = player({ ...wins, equipped_armor_id: bySlug("auntie-shield").id });
    const inventory = [row("auntie-shield"), row("excel-sheet")];
    assert.equal(equippedBonuses(profile, ITEMS, inventory).def, armor.def_bonus);
    const effects = equippedEffects(profile, ITEMS, inventory);
    assert.deepEqual([effects.halve, effects.camo], [["gossip"], undefined]);
  });

  test("the lanyard adds a tenth of the cash, only in its week", () => {
    const profile = player();
    const [note] = eventCash(profile, ITEMS, [row("flag-lanyard")], 239, MERDEKA);
    assert.equal(profile.cash, 23);
    assert.equal(renderMessage("en", note), "Flag-Printed Lanyard: +$23.");
    assert.deepEqual(eventCash(profile, ITEMS, [row("flag-lanyard")], 9, MERDEKA), []);
    assert.deepEqual(eventCash(profile, ITEMS, [], 239, MERDEKA), []);
    assert.deepEqual(eventCash(profile, ITEMS, [row("flag-lanyard")], 239, XMAS), []);
  });

  test("a mug is thrown only during the party", () => {
    assert.deepEqual(eventThrow(ITEMS, [row("santa-mug", 3)], XMAS), { item: bySlug("santa-mug"), times: 2 });
    assert.equal(eventThrow(ITEMS, [row("santa-mug", 0)], XMAS), undefined);
    assert.equal(eventThrow(ITEMS, [row("santa-mug")], MERDEKA), undefined);
  });

  test("snacks of the season give what they say", () => {
    const eat = (slug) => {
      const profile = player();
      applyItem(profile, bySlug(slug), CNY);
      return [profile.happy, profile.life];
    };
    assert.deepEqual(eat("bak-kwa"), [118, 83]);
    assert.deepEqual(eat("pantry-chocolate"), [50, 145]);
  });
});

describe("the Weekend Pass", () => {
  const start = MERDEKA;
  const iso = (now) => new Date(now).toISOString();
  const resting = (changes) =>
    player({
      energy_max: 5000, life: 0, life_max: 5000, nerve: 0, nerve_max: 5000, hospital_until: null, jail_until: null,
      energy_updated_at: iso(start), nerve_updated_at: iso(start), life_updated_at: iso(start), ...changes,
    });
  const used = (changes) => {
    const profile = resting(changes);
    applyItem(profile, bySlug("weekend-pass"), start);
    return profile;
  };
  const bars = ({ profile }) => [profile.energy, profile.life, profile.nerve];

  test("Coffee and Mental Health refill twice as fast for 24 hours, Audacity does not", () => {
    assert.deepEqual(bars(applyRegen(used(), start + 12 * HOUR)), [720, 240, 144]);
    assert.deepEqual(bars(applyRegen(used(), start + 24 * HOUR)), [1440, 480, 288]);
    assert.deepEqual(bars(applyRegen(used(), start + 34 * HOUR)), [1740, 580, 408]);
  });

  test("looking often adds up to the same as looking once", () => {
    let profile = used();
    setSeed(3);
    for (let now = start; now < start + 30 * HOUR; now += Math.ceil(rollFloat() * 9 * MINUTE)) profile = applyRegen(profile, now).profile;
    assert.deepEqual(bars(applyRegen(profile, start + 30 * HOUR)), bars(applyRegen(used(), start + 30 * HOUR)));
  });

  test("the time before it was used counts once", () => {
    const profile = resting({ energy_updated_at: iso(start - HOUR), life_updated_at: iso(start - HOUR) });
    applyItem(profile, bySlug("weekend-pass"), start);
    assert.equal(applyRegen(profile, start + HOUR).profile.energy, 30 + 60);
  });

  test("the countdown is when the point really comes, across the end of the pass too", () => {
    for (const from of [start, start + 24 * HOUR - 30 * 1000, start + 25 * HOUR]) {
      const { profile } = applyRegen(used({ energy_max: 1500 }), from);
      const { nextMs, fullAt } = barRefill(profile, "energy", from);
      assert.equal(applyRegen(profile, from + nextMs - 1).profile.energy, profile.energy);
      assert.equal(applyRegen(profile, Math.ceil(from + nextMs)).profile.energy, profile.energy + 1);
      assert.equal(applyRegen(profile, Math.ceil(fullAt)).profile.energy, 1500);
      assert.equal(applyRegen(profile, fullAt - 1000).profile.energy, 1499);
    }
  });
});

describe("the Salary Memo", () => {
  test("fills Audacity as it is spent, one bar in all, for an hour", () => {
    const profile = player();
    applyItem(profile, bySlug("salary-memo"), APRIL);
    const spend = (points, now) => {
      profile.nerve -= points;
      topUpNerve(profile, now);
      return [profile.nerve, profile.boosts.nerve.left];
    };
    assert.deepEqual(spend(20, APRIL), [24, 4]);
    assert.deepEqual(spend(10, APRIL + HOUR - 1), [18, 0]);
    assert.deepEqual(spend(5, APRIL + HOUR - 1), [13, 0]);
  });

  test("is gone after the hour", () => {
    const profile = player();
    applyItem(profile, bySlug("salary-memo"), APRIL);
    profile.nerve = 0;
    topUpNerve(profile, APRIL + HOUR);
    assert.equal(profile.nerve, 0);
  });
});

describe("after an event", () => {
  const last = (id) => dayEnd(eventOf(id).dates[0][1]) - 1;
  const cleared = (inventory, now, changes) => {
    const profile = player(changes);
    const loot = clearLeftovers(profile, ITEMS, inventory, now);
    const left = withChanges(inventory, loot.items);
    return { profile, keys: loot.notes.map(({ key }) => key), left: Object.fromEntries(left.map((item) => [ITEMS.find(({ id }) => id === item.item_id).slug, item.quantity])) };
  };

  test("the bouquet, memo and pass last to the final minute, then go", () => {
    for (const [slug, id] of [["bouquet", "love"], ["salary-memo", "april"], ["weekend-pass", "merdeka"]]) {
      assert.deepEqual(cleared([row(slug)], last(id)).left, { [slug]: 1 });
      const over = cleared([row(slug)], last(id) + 1);
      assert.deepEqual([over.left, over.keys], [{ [slug]: 0 }, ["log.event.over"]]);
    }
  });

  test("a worn bouquet is replaced by the best weapon left, or by nothing", () => {
    const worn = { equipped_weapon_id: bySlug("bouquet").id, boss_wins: { 4: 1 } };
    const owned = [row("bouquet"), row("broken-stapler"), row("blue-switch")];
    assert.equal(cleared(owned, last("love"), worn).profile.equipped_weapon_id, bySlug("bouquet").id);
    assert.equal(cleared(owned, last("love") + 1, worn).profile.equipped_weapon_id, bySlug("blue-switch").id);
    assert.equal(cleared([row("bouquet")], last("love") + 1, worn).profile.equipped_weapon_id, null);
  });

  test("one mug stays, thrown or not, and only for whoever got one", () => {
    const event = { from: "2027-12-18", day: "2027-12-31", today: {}, got: { "santa-mug": 4 }, misses: {} };
    const after = last("xmas") + 1;
    assert.deepEqual(cleared([row("santa-mug", 7)], last("xmas"), { event }).left, { "santa-mug": 7 });
    assert.deepEqual(cleared([row("santa-mug", 7)], after, { event }).left, { "santa-mug": 1 });
    assert.deepEqual(cleared([row("santa-mug", 0)], after, { event }).left, { "santa-mug": 1 });
    assert.deepEqual(cleared([], after, { event }).left, { "santa-mug": 1 });
    assert.deepEqual(cleared([], after).left, {});
    assert.deepEqual(cleared([row("santa-mug", 1)], after).left, { "santa-mug": 1 });
  });

  test("everything else stays, and a second look changes nothing", () => {
    const keeps = ["rm5-note", "bak-kwa", "auntie-shield", "pantry-chocolate", "flag-lanyard"];
    const inventory = keeps.map((slug) => row(slug, 2));
    assert.deepEqual(clearLeftovers(player(), ITEMS, inventory, QUIET), { items: [], notes: [] });
    assert.deepEqual(clearLeftovers(player(), ITEMS, [], QUIET), { items: [], notes: [] });
  });
});
