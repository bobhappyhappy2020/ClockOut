import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { describe, test } from "node:test";
import { BOSSES, GEAR, ITEMS, changesTo, load, readSql } from "./catalog.mjs";

registerHooks({
  resolve: (specifier, context, next) =>
    next(
      specifier.startsWith("@/")
        ? new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href
        : specifier,
      context,
    ),
});

const { translations } = await import("../src/i18n/translations.ts");
const { encodeMessage, renderMessage } = await import("../src/i18n/message.ts");
const { renderLog } = await import("../src/i18n/legacy-log.ts");
const { describeEffects, describeSignature } = await import("../src/lib/fight-rules.ts");
const { SPRITES } = await import("../src/components/pixel-sprites.ts");

const { en, zh } = translations;

/** What the first version of the game installed. Anything newer has to be in upgrade.sql too. */
const FIRST_INSTALL = { items: 10, bosses: 5 };

describe("old memos name the boss that was really beaten", () => {
  const plain = (boss) => `Beat ${boss}. +$90, +45 XP.`;
  const saved = (floor, boss) =>
    encodeMessage({
      key: "log.boss.win",
      params: { boss, cash: 90, xp: 45 },
      refs: { boss: `boss.${floor}.name` },
      more: [],
    });
  const assertReads = (floor, name, nameZh) => {
    for (const memo of [plain(name), saved(floor, name)]) {
      assert.equal(renderLog("en", memo), plain(name));
      assert.equal(renderLog("zh", memo), `击败${nameZh}。+$90，+45 经验。`);
    }
  };

  test("every name from before", () => {
    assertReads(1, "Floor 1 Senior", "一楼前辈");
    assertReads(2, "Floor 2 Manager", "二楼经理");
    assertReads(3, "Floor 3 Director", "三楼总监");
    assertReads(4, "Floor 4 VP", "四楼副总裁");
  });

  test("the bosses of today", () => {
    for (const boss of BOSSES) assertReads(boss.floor, boss.name, boss.name_zh);
  });

  test("the CEO, from when he was on Floor 5", () => {
    assertReads(5, "Floor 5 CEO", "五楼总裁");
  });

  test("every name upgrade.sql replaces is still in the dictionary", () => {
    const old = changesTo("bosses", readSql("upgrade.sql")).flatMap(({ set }) => set.old_name ?? []);
    assert.ok(old.length >= 5);
    const kept = Object.entries(en).filter(([key]) => /^boss\.[a-z].*\.name$/.test(key));
    for (const name of old) assert.ok(kept.some(([, text]) => text === name), name);
  });
});

describe("schema.sql and upgrade.sql agree", () => {
  const upgrade = readSql("upgrade.sql");

  for (const [table, rows] of [["items", ITEMS], ["bosses", BOSSES]]) {
    test(`every ${table} number is the same in both`, () => {
      const changes = changesTo(table, upgrade);
      assert.ok(changes.length >= 10);
      for (const { where, set } of changes) {
        const row = rows.find((known) => Object.entries(where).every(([k, v]) => known[k] === v));
        assert.ok(row, `${JSON.stringify(where)} is not in schema.sql`);
        for (const [name, value] of Object.entries(set)) {
          if (name === "old_name") continue;
          assert.deepEqual(value, row[name], `${table} ${JSON.stringify(where)} ${name}`);
        }
      }
    });
  }

  for (const [table, rows] of [["items", ITEMS], ["bosses", BOSSES]]) {
    test(`everything new in ${table} also reaches the live database`, () => {
      const upgraded = load(table, upgrade);
      for (const row of rows.filter(({ id }) => id > FIRST_INSTALL[table])) {
        assert.deepEqual(upgraded.find(({ id }) => id === row.id), row, `${row.name} in upgrade.sql`);
      }
    });
  }

  /** Every function in a file, by name and arguments. */
  const functions = (sql) =>
    new Map(
      [...sql.matchAll(/^create or replace function public\.(\w+\(.*?\))\s*returns .*?^\$\$;$/gms)].map(
        ([text, signature]) => [signature.replace(/\s+/g, " "), text],
      ),
    );

  test("both copies of commit_action, and every other shared function, are the same", () => {
    const installed = functions(readSql("schema.sql"));
    const upgraded = functions(upgrade);
    // Only runs on sign-up and has not changed since the first install.
    installed.delete("handle_new_user()");
    assert.equal([...installed.keys()].filter((name) => name.startsWith("commit_action(")).length, 2);
    assert.deepEqual([...upgraded.keys()].sort(), [...installed.keys()].sort());
    for (const [name, text] of installed) assert.equal(upgraded.get(name), text, name);
  });

  test("upgrade.sql ends by saying that it worked", () => {
    assert.match(upgrade, /\ncommit;\n(?:\n|--.*\n)*select 'Done\. [^;]*;\n$/);
  });

  test("both let players read the same part of the catalog", () => {
    const policy = (sql, table) =>
      sql.match(new RegExp(`^create policy "${table} are readable".*?;$`, "ms"))[0].replace(/\s+/g, " ");
    for (const table of ["items", "bosses"]) {
      assert.equal(policy(upgrade, table), policy(readSql("schema.sql"), table));
    }
  });
});

/** A missing sprite, name or text falls back to something plausible in the game, so only a test notices. */
describe("everything in the catalog can be shown", () => {
  const assertSprite = (name) => {
    assert.ok(Object.hasOwn(SPRITES, name), `no sprite called ${name}`);
    for (const row of SPRITES[name]) assert.equal(row.length, SPRITES[name].length, `${name} is not square`);
  };

  test("bosses have a sprite, a quote and the same names in both places", () => {
    for (const boss of BOSSES) {
      assertSprite(`boss-${boss.floor}`);
      assert.equal(en[`boss.${boss.floor}.name`], boss.name);
      assert.equal(zh[`boss.${boss.floor}.name`], boss.name_zh);
      assert.ok(en[`boss.${boss.floor}.quote`] && zh[`boss.${boss.floor}.quote`], boss.name);
    }
  });

  test("items have a sprite, a blurb and the same names in both places", () => {
    for (const item of ITEMS) {
      assertSprite(item.slug);
      assert.equal(en[`item.${item.slug}.name`], item.name);
      assert.equal(zh[`item.${item.slug}.name`], item.name_zh);
      assert.ok(en[`item.${item.slug}.blurb`] && zh[`item.${item.slug}.blurb`], item.slug);
    }
  });

  test("every effect and signature has words, with every number filled in", () => {
    const messages = [
      ...ITEMS.flatMap((item) => describeEffects(item.effects)),
      ...BOSSES.map((boss) => describeSignature(boss.signature)),
    ];
    for (const message of messages) {
      for (const lang of ["en", "zh"]) assert.doesNotMatch(renderMessage(lang, message), /[{}]|undefined|NaN/);
    }
    assert.equal(
      renderMessage("en", describeSignature(BOSSES[3].signature)),
      "4 hits of 5%. Each has a 75% chance to land.",
    );
  });

  test("each floor drops one weapon and one piece of armor", () => {
    for (const { floor } of BOSSES) {
      const kinds = GEAR.filter((item) => item.floor === floor).map((item) => item.kind);
      assert.deepEqual(kinds.sort(), ["armor", "weapon"]);
    }
    assert.ok(GEAR.every((item) => BOSSES.some((boss) => boss.floor === item.floor)));
  });
});
