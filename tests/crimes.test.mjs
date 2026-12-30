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

const { CRIMES, CRIME_TIERS, crimeChance, getCrime } = await import("../src/lib/crimes.ts");
const { xpToNextLevel } = await import("../src/lib/regen.ts");
const { SPRITES } = await import("../src/components/pixel-sprites.ts");
const { translations } = await import("../src/i18n/translations.ts");
const { encodeMessage } = await import("../src/i18n/message.ts");
const { renderLog } = await import("../src/i18n/legacy-log.ts");

const CJK = /[\u3400-\u9fff]/;
const maxAudacity = (level) => 14 + level;

describe("the ten actions", () => {
  test("three Low, four Mid and three High, listed in unlock order", () => {
    assert.deepEqual(
      CRIME_TIERS.map((tier) => CRIMES.filter((crime) => crime.tier === tier).length),
      [3, 4, 3],
    );
    assert.equal(new Set(CRIMES.map((crime) => crime.id)).size, 10);
    assert.ok(CRIMES.filter((crime) => crime.minLevel === 1).length >= 2);
  });

  test("risk, reward and unlock level never go down along the list", () => {
    for (const [index, crime] of CRIMES.entries()) {
      const next = CRIMES[index + 1];
      if (!next) break;
      const label = `${crime.id} to ${next.id}`;
      assert.ok(CRIME_TIERS.indexOf(next.tier) >= CRIME_TIERS.indexOf(crime.tier), label);
      assert.ok(next.successChance < crime.successChance, label);
      for (const field of ["minLevel", "nerveCost", "jailChance", "jailMs"]) {
        assert.ok(next[field] >= crime[field], `${label}: ${field}`);
      }
      for (const field of ["cashMin", "cashMax", "xp", "failLife"]) {
        assert.ok(next[field] > crime[field], `${label}: ${field}`);
      }
    }
  });

  test("each one is affordable with full Audacity at its unlock level", () => {
    for (const crime of CRIMES) assert.ok(crime.nerveCost <= maxAudacity(crime.minLevel), crime.id);
  });

  test("a refill never pays for the next one, even when every roll wins", () => {
    for (let level = 1; level <= 500; level += 1) {
      const open = CRIMES.filter(({ minLevel }) => minLevel <= level);
      const most = [0];
      for (let audacity = 1; audacity <= maxAudacity(level); audacity += 1) {
        most[audacity] = Math.max(
          most[audacity - 1],
          ...open
            .filter(({ nerveCost }) => nerveCost <= audacity)
            .map(({ nerveCost, xp }) => most[audacity - nerveCost] + xp),
        );
      }
      assert.ok(most.at(-1) <= 0.75 * xpToNextLevel(level), `level ${level}: ${most.at(-1)} XP`);
    }
  });

  test("the success chance keeps its formula and limits", () => {
    const busy = getCrime("fake-busy");
    assert.equal(crimeChance(busy, { dexterity: 10, nerve_max: 15 }), 90);
    assert.equal(crimeChance(busy, { dexterity: 800, nerve_max: 50 }), 95);
    assert.equal(crimeChance({ ...busy, successChance: 1 }, { dexterity: 1, nerve_max: 1 }), 12);
  });

  test("only the listed ids exist", () => {
    for (const id of ["reply-all-roast", "toString", "__proto__", "", undefined, {}]) {
      assert.equal(getCrime(id), undefined);
    }
  });
});

describe("text and art", () => {
  test("every action has a sprite and all its text in both languages", () => {
    for (const { id } of CRIMES) {
      assert.ok(Object.hasOwn(SPRITES, id), `${id} sprite`);
      for (const part of ["name", "blurb", "success", "fail", "caught"]) {
        const key = `crime.${id}.${part}`;
        assert.doesNotMatch(translations.en[key], CJK, key);
        assert.match(translations.zh[key], CJK, key);
      }
    }
  });

  test("sprites are complete grids", () => {
    for (const { id } of CRIMES) {
      assert.equal(SPRITES[id].length, 12, id);
      for (const row of SPRITES[id]) assert.equal(row.length, 12, id);
    }
  });
});

describe("old memos", () => {
  const removed = [
    ["fake-sick-leave", "Fake Sick Leave", "装病请假"],
    ["forward-confidential", "Forward Confidential Mail", "转发机密邮件"],
    ["reply-all-roast", "Reply-All Roast", "回复全部开喷"],
    ["fake-busy", "Pretend Busy", "假装很忙"],
  ];

  for (const [id, en, zh] of removed) {
    test(`${en} still reads in both languages`, () => {
      const refs = { crime: `crime.${id}.name` };
      const won = encodeMessage({
        key: "log.crime.success",
        params: { chance: 54, cash: 101, xp: 28 },
        refs,
        more: [],
      });
      const lost = encodeMessage({
        key: "log.crime.fail",
        params: { chance: 36, life: 16 },
        refs,
        more: [{ key: "log.crime.pip" }],
      });
      const plain = `${en} succeeded (54%). +$101, +28 XP.`;
      assert.equal(renderLog("en", won), plain);
      assert.equal(renderLog("en", plain), plain);
      assert.equal(renderLog("zh", won), `${zh}成功（54%）。+$101，+28 经验。`);
      assert.equal(renderLog("zh", plain), renderLog("zh", won));
      assert.equal(
        renderLog("en", lost),
        `${en} failed (36%). Mental Health -16. HR opened a PIP. Enjoy detention.`,
      );
      assert.equal(
        renderLog("zh", lost),
        `${zh}失手（36%）。心态 -16。人事开了绩效改进计划，欢迎来到小黑屋。`,
      );
    });
  }
});
