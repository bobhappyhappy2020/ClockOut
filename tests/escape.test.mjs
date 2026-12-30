import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const source = (path) => {
  // Server Actions only load inside Next.js. Nothing here clicks a button.
  if (path === "app/actions") return "data:text/javascript,export const escapeLockout = null;";
  const file = new URL(`../src/${path}`, import.meta.url);
  return existsSync(new URL(`${file}.ts`)) ? `${file}.ts` : `${file}.tsx`;
};

registerHooks({
  resolve: (specifier, context, next) =>
    next(
      specifier.startsWith("@/") ? source(specifier.slice(2)) : specifier,
      context,
    ),
  // Node strips types but cannot read JSX.
  load: (url, context, next) =>
    url.endsWith(".tsx")
      ? {
          format: "module",
          shortCircuit: true,
          source: ts.transpileModule(readFileSync(fileURLToPath(url), "utf8"), {
            compilerOptions: { jsx: "react-jsx", module: "esnext", target: "esnext" },
          }).outputText,
        }
      : next(url, context),
});

const { escapeItem, isLockout, planEscape } = await import("../src/lib/items.ts");
const { renderMessage, translate } = await import("../src/i18n/message.ts");
const { profileEffects } = await import("../src/lib/effects.ts");
const { ActionButton, ActionContext, ActionFeedback, popupsFor } = await import(
  "../src/components/action-button.tsx"
);
const { EscapeButton } = await import("../src/components/escape-button.tsx");
const { LanguageProvider } = await import("../src/components/language-provider.tsx");

const NOW = Date.parse("2026-12-30T08:00:00.000Z");
const at = (ms) => new Date(NOW + ms).toISOString();
const UNTIL = at(60_000);

const plain = { energy_delta: 0, happy_delta: 0, life_delta: 0, effects: {}, min_level: 1 };
const COFFEE = { ...plain, id: 1, slug: "iced-americano", clears_hospital: false, clears_jail: false };
const FAKE_MC = {
  ...plain,
  id: 5,
  slug: "fake-mc",
  name: "Fake MC",
  price: 120,
  clears_hospital: true,
  clears_jail: false,
};
const PILL = {
  ...plain,
  id: 6,
  slug: "efficient-pill",
  name: "Efficient Pill",
  price: 150,
  clears_hospital: false,
  clears_jail: true,
};

function player(set = {}) {
  return {
    cash: 200,
    level: 1,
    energy: 40,
    energy_max: 100,
    happy: 50,
    happy_max: 100,
    life: 0,
    life_max: 100,
    jail_until: null,
    hospital_until: null,
    ...set,
  };
}

test("each lockout has its own item", () => {
  const items = [COFFEE, FAKE_MC, PILL];
  assert.equal(escapeItem(items, "hospital"), FAKE_MC);
  assert.equal(escapeItem(items, "jail"), PILL);
  assert.equal(escapeItem([COFFEE], "jail"), undefined);
  for (const value of ["nerve", "", null, undefined, 1]) assert.equal(isLockout(value), false);
});

for (const [lockout, item, freed, en, zh] of [
  [
    "hospital",
    FAKE_MC,
    { hospital_until: null, life: 100 },
    "Bought and used Fake MC for $120. You are out of the Burnout Ward, Mental Health full.",
    "花 $120 购买并使用了假病假单。你离开了过劳病房，心态已回满。",
  ],
  [
    "jail",
    PILL,
    { jail_until: null },
    "Bought and used Efficient Pill for $150. You are out of HR Detention.",
    "花 $150 购买并使用了高效药。你离开了人事小黑屋。",
  ],
]) {
  const locked = (set) => player({ [`${lockout}_until`]: UNTIL, ...set });
  const run = (profile, owned = 0, until = UNTIL, now = NOW) =>
    planEscape(profile, item, owned, lockout, until, now);

  describe(lockout, () => {
    test("buys and uses the item for its price, and nothing else changes", () => {
      const profile = locked();
      const result = run(profile);
      assert.deepEqual(profile, { ...locked(), ...freed, cash: 200 - item.price });
      assert.equal(result.item, undefined);
      assert.equal(renderMessage("en", result.message), en);
      assert.equal(renderMessage("zh", result.message), zh);
    });

    test("uses an owned item for free, even with no cash", () => {
      const profile = locked({ cash: 0 });
      const result = run(profile, 2);
      assert.deepEqual(profile, { ...locked(), ...freed, cash: 0 });
      assert.deepEqual(result.item, { id: item.id, delta: -1 });
      assert.match(renderMessage("en", result.message), /already had\. No charge\./);
      assert.match(renderMessage("zh", result.message), /没有花钱/);
    });

    for (const owned of [0, 1]) {
      test(`${owned ? "using" : "buying"} one shows a single pop-up that cannot be read as a price`, () => {
        const before = locked();
        const profile = locked();
        const { message } = run(profile, owned);
        const result = { ok: true, message, effects: profileEffects(before, profile) };
        for (const [lang, released] of [
          ["en", "RELEASED!"],
          ["zh", "成功脱身！"],
        ]) {
          const t = (key, params) => translate(lang, key, params);
          assert.deepEqual(popupsFor(result, t), [{ text: released, tone: "mint" }]);
          const label = t(owned ? "lock.useOwned" : "lock.buyAndUse", {
            item: t(`item.${item.slug}.name`),
            price: item.price,
          });
          assert.doesNotMatch(label + renderMessage(lang, message), /free|免费|自由/i);
        }
      });
    }

    test("the exact price is enough, one dollar less is not", () => {
      const exact = locked({ cash: item.price });
      run(exact);
      assert.equal(exact.cash, 0);

      const short = locked({ cash: item.price - 1 });
      assert.deepEqual(run(short), { refused: { key: "err.cash" } });
      assert.deepEqual(short, locked({ cash: item.price - 1 }));
    });

    test("a level limit only applies to buying", () => {
      const limited = { ...item, min_level: 2 };
      const profile = locked();
      const buy = planEscape(profile, limited, 0, lockout, UNTIL, NOW);
      assert.equal(buy.refused.key, "err.itemLevel");
      assert.deepEqual(profile, locked());
      assert.ok(planEscape(profile, limited, 1, lockout, UNTIL, NOW).message);
    });

    test("nothing is spent once the lockout is over", () => {
      const over = { refused: { key: "err.lockoutOver" }, over: true };
      for (const [name, profile, until, now] of [
        ["already released", player(), UNTIL, NOW],
        ["ends this very moment", locked(), UNTIL, NOW + 60_000],
        ["a newer lockout the player has not seen", locked(), at(-60_000), NOW],
        ["no end time sent", locked(), undefined, NOW],
        ["nonsense sent", locked(), "soon", NOW],
      ]) {
        for (const owned of [0, 1]) {
          const before = { ...profile };
          assert.deepEqual(run(profile, owned, until ?? "", now), over, name);
          assert.deepEqual(profile, before, name);
        }
      }
    });

    test("the end time matches however the database writes it", () => {
      const profile = locked({ [`${lockout}_until`]: UNTIL.replace("Z", "+00:00") });
      assert.ok(run(profile).message);
    });
  });
}

test("the button never repeats the pop-up of the result line below it", () => {
  const id = "escape/go";
  const result = { ok: true, message: { key: "log.escape.jail" }, effects: { freed: true } };
  const state = { activeId: id, phase: "cooldown", feedback: { id, nonce: 1, result } };
  const game = { profile: player({ jail_until: UNTIL }), inventory: [], serviceRoleReady: true };
  const popups = (...children) =>
    renderToStaticMarkup(
      createElement(
        LanguageProvider,
        null,
        createElement(ActionContext.Provider, { value: { state, run() {} } }, ...children),
      ),
    ).split('class="popup"').length - 1;

  const line = createElement(ActionFeedback, { scope: "escape", popupsFor: id });
  // Both are on screen for a moment, until the page without the lockout arrives.
  assert.equal(popups(createElement(EscapeButton, { id, item: PILL, lockout: "jail", game }), line), 1);
  assert.equal(popups(line), 1);
  assert.equal(popups(createElement(ActionButton, { id, tone: "mint", label: "Use" })), 1);
});

test("leaving one lockout does not end the other", () => {
  const profile = player({ hospital_until: UNTIL, jail_until: UNTIL });
  planEscape(profile, PILL, 0, "jail", UNTIL, NOW);
  assert.equal(profile.jail_until, null);
  assert.equal(profile.hospital_until, UNTIL);
  assert.equal(profile.life, 0);
});
