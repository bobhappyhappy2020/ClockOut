import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { describe, test } from "node:test";
import { BOSSES, GEAR, ITEMS, changesTo, readSql } from "./catalog.mjs";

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
const { renderMessage } = await import("../src/i18n/message.ts");
const { describeEffects, describeSignature } = await import("../src/lib/fight-rules.ts");
const { SPRITES } = await import("../src/components/pixel-sprites.ts");

const { en, zh } = translations;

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

  test("every function in upgrade.sql is the same in schema.sql", () => {
    const functions = (sql) => sql.match(/^create or replace function .*?^\$\$;$/gms) ?? [];
    const installed = functions(readSql("schema.sql"));
    assert.ok(functions(upgrade).length >= 4);
    for (const text of functions(upgrade)) assert.ok(installed.includes(text), text.split("\n")[0]);
  });
});

describe("everything in the catalog can be shown", () => {
  test("bosses have a sprite, a quote and the same names in both places", () => {
    for (const boss of BOSSES) {
      assert.ok(`boss-${boss.floor}` in SPRITES, boss.name);
      assert.equal(en[`boss.${boss.floor}.name`], boss.name);
      assert.equal(zh[`boss.${boss.floor}.name`], boss.name_zh);
      assert.ok(en[`boss.${boss.floor}.quote`] && zh[`boss.${boss.floor}.quote`], boss.name);
    }
  });

  test("items have a sprite, a blurb and the same names in both places", () => {
    for (const item of ITEMS) {
      assert.ok(item.slug in SPRITES, item.slug);
      assert.equal(en[`item.${item.slug}.name`], item.name);
      assert.equal(zh[`item.${item.slug}.name`], item.name_zh);
      assert.ok(en[`item.${item.slug}.blurb`] && zh[`item.${item.slug}.blurb`], item.slug);
    }
  });

  test("every effect and signature has words, with every number filled in", () => {
    const messages = [
      ...GEAR.flatMap((item) => describeEffects(item.effects)),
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
