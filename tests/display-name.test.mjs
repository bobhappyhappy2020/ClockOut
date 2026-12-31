import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { readSql } from "./catalog.mjs";
import "./src-alias.mjs";

const { NAME_CARD_PRICE, NAME_MAX, NAME_MIN, RENAME_DAYS, nameKey, planRename, readName, renameAt } = await import("../src/lib/display-name.ts");
const { HARMLESS, OFFENSIVE, STAFF } = await import("../src/lib/blocked-names.ts");

const refusal = (input) => readName(input).refused?.key ?? null;
const assertRefused = (names, key) => {
  for (const name of names) assert.equal(refusal(name), key, JSON.stringify(name));
};
const same = (a, b) => nameKey(a) === nameKey(b);

describe("display names", () => {
  test("English, Chinese and mixed names are accepted as typed", () => {
    for (const name of ["Bob", "Siti Nur-Aisyah", "摸鱼大师", "Ah Beng 88", "小王_2027", "HR Hater", "𠮷野家"]) {
      assert.equal(readName(name).name, name);
    }
  });

  test("spaces are trimmed, and full-width letters become plain ones", () => {
    assert.equal(readName("  Bob   Lee ").name, "Bob Lee");
    assert.equal(readName("Ｂｏｂ\u3000８８").name, "Bob 88");
  });

  test("the length counts characters, and separators do not make a name longer", () => {
    assertRefused(["", "   ", "A", "王", "A--__--", "- -"], "name.short");
    for (const letter of ["w", "王", "𠮷"]) {
      assert.equal(refusal(letter.repeat(NAME_MIN)), null);
      assert.equal(refusal(letter.repeat(NAME_MAX)), null);
      assert.equal(refusal(letter.repeat(NAME_MAX + 1)), "name.long");
    }
  });

  test("email addresses are refused, and so is anything a link needs", () => {
    assertRefused(["farah@gmail.com", "a@b", "farah＠gmail.com", "@farah"], "name.email");
    assertRefused(["farah.ahmad", "evil.com", "https://evil", "a/b"], "name.characters");
  });

  test("invisible characters and other scripts' look-alikes are refused", () => {
    const tricks = [
      "Bo\u200bb", "Bob\u200d", "Bob\u2060", "\u202eBob", "Bo\u00adb", "Bob\ufe0f", "Bob\u3164", "Bo\u0000b", "Bo\nb",
      "Воb", "Βob", "Bоb", "Bób", "Bo\u0301b", "〇〇", "⺀⺀", "Bob😀", "<b>Bob</b>",
    ];
    assertRefused(tricks, "name.characters");
  });

  test("only text is accepted", () => {
    assertRefused([undefined, null, 42, true, ["Bob"], { name: "Bob" }], "name.short");
  });

  test("names that look the same share a key", () => {
    for (const name of ["bob lee", "BOB LEE", "Bob_Lee", "BobLee", "B0b-Lee"]) assert.ok(same(name, "Bob Lee"), name);
    assert.ok(same("Iris", "lris") && same("Iris", "1ris") && same("A丨an", "Alan"));
    assert.ok(!same("Bob", "Rob") && !same("王小明", "王小月") && !same("Al3x", "Alex"));
  });

  test("a saved name gives the same name and key again", () => {
    for (const input of [" Ｂｏｂ  Lee", "小王 2027", "𠮷野家"]) {
      const picked = readName(input);
      assert.deepEqual(readName(picked.name), picked);
    }
  });
});

describe("blocked names", () => {
  for (const [list, key] of [[STAFF, "name.staff"], [OFFENSIVE, "name.offensive"]]) {
    test(`every word behind ${key} is refused`, () => {
      const long = list.anywhere.filter((word) => [...word].length > 1);
      const spaced = [...long, ...list.word].map((word) => [...word].join(" "));
      assertRefused([...long, ...list.word, ...spaced].filter((name) => name.length <= NAME_MAX), key);
      assertRefused(list.anywhere.map((word) => `Ah${word}8`).filter((name) => name.length <= NAME_MAX), key);
      assertRefused(list.word.map((word) => `Ah ${word}8`), key);
    });
  }

  test("disguises are seen through", () => {
    assertRefused(["ADMIN", "4dm1n", "SuperAdmin", "Admin_99", "admin小王", "M O D", "0fficial Bob"], "name.staff");
    assertRefused(["FuCk", "sh1t", "5hit", "f_u-c k", "傻 逼", "B1TCH"], "name.offensive");
  });

  test("ordinary names that contain a blocked word are fine", () => {
    const names = [
      "Badminton Bob", "Modern Office", "Yamashita", "Bob 455", "717", "Cassandra", "Dickson Lim", "Nazirah", "Grape Juice",
      "Data Analyst", "Essex", "Hancock", "Babitha", "Dev Patel", "Staffordshire", "Scunthorpe",
    ];
    for (const name of names) assert.equal(refusal(name), null, name);
    for (const name of HARMLESS) assert.equal(refusal(name), null, name);
  });
});

describe("the New Name Card", () => {
  const NOW = Date.parse("2027-01-10T04:00:00.000Z");
  const WAIT = RENAME_DAYS * 86_400_000;
  const iso = (ms) => new Date(ms).toISOString();
  const player = (changes = {}) => ({
    username: "Bob", name_key: "bob", renamed_at: null, cash: NAME_CARD_PRICE, version: 7, ...changes,
  });

  test("it takes the price and saves the name, its key and the date", () => {
    const profile = player({ cash: NAME_CARD_PRICE + 5 });
    const { message } = planRename(profile, "  Ah   Beng ", NOW);
    assert.deepEqual(profile, player({ username: "Ah Beng", name_key: "ahbeng", renamed_at: iso(NOW), cash: 5 }));
    assert.deepEqual([message.key, message.params], ["log.nameCard", { price: NAME_CARD_PRICE }]);
    assert.equal(renameAt(profile), NOW + WAIT);
  });

  test("a refusal changes nothing", () => {
    for (const [changes, name, key] of [
      [{ cash: NAME_CARD_PRICE - 1 }, "Ah Beng", "err.cash"],
      [{ renamed_at: iso(NOW - WAIT + 1) }, "Ah Beng", "name.wait"],
      [{}, "Admin", "name.staff"],
      [{}, undefined, "name.short"],
      [{}, " Bob ", "name.same"],
    ]) {
      const profile = player(changes);
      assert.equal(planRename(profile, name, NOW).refused.key, key);
      assert.deepEqual(profile, player(changes));
    }
  });

  test("it works again exactly when the wait is over, and for new capitals", () => {
    const profile = player({ renamed_at: iso(NOW - WAIT) });
    assert.ok(planRename(profile, "BOB", NOW).message);
    assert.equal(profile.username, "BOB");
  });
});

test("both SQL files add the same columns and unique index", () => {
  const block = (file) =>
    readSql(file).match(/^-- Display names\..*?^create unique index if not exists profiles_name_key_idx .*?;$/ms)[0];
  assert.match(block("schema.sql"), /name_key text,\n.*renamed_at timestamptz;/);
  assert.equal(block("upgrade.sql"), block("schema.sql"));
});
