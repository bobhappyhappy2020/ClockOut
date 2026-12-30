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

const { formatNumber } = await import("../src/i18n/number.ts");
const { renderMessage, translate } = await import("../src/i18n/message.ts");
const { translations } = await import("../src/i18n/translations.ts");

describe("numbers", () => {
  test("thousands are separated, small numbers and decimals are left alone", () => {
    assert.deepEqual(
      [0, 999, 1000, 1234567, -12500, 1.5].map(formatNumber),
      ["0", "999", "1,000", "1,234,567", "-12,500", "1.5"],
    );
  });

  test("text formats its numbers in both languages", () => {
    assert.equal(translate("en", "shop.price", { n: 1234567 }), "$1,234,567");
    assert.equal(translate("zh", "reason.cash", { n: 12500 }), "还差 $12,500");
  });

  test("a saved memo formats its numbers, and leaves names and ready-made text alone", () => {
    const message = { key: "log.shop.buy", params: { item: "Model 5000", price: 50000 } };
    assert.equal(renderMessage("en", message), "Bought Model 5000 for $50,000.");
  });
});

describe("dictionary", () => {
  const params = (text) => [...new Set(text.match(/\{\w+\}/g))].sort();

  test("both languages use the same params", () => {
    for (const [key, text] of Object.entries(translations.en)) {
      assert.deepEqual(params(translations.zh[key]), params(text), key);
    }
  });

  test("every time says AM or PM", () => {
    for (const text of Object.values(translations.en)) {
      assert.doesNotMatch(text, /\d:\d\d(?! [AP]M)/);
    }
    for (const text of Object.values(translations.zh)) {
      assert.doesNotMatch(text, /(?<!上午|下午)\b\d{1,2}:\d\d/);
    }
  });
});
