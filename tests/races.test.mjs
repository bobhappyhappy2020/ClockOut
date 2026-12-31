/**
 * Fires parallel requests at the real, built Server Actions and checks what was
 * saved. Needs a local Supabase stack and `next start`; see README.md.
 */
import assert from "node:assert/strict";
import { execFile, execFileSync, spawn } from "node:child_process";
import { createHmac, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { after, before, describe, test } from "node:test";
import { promisify } from "node:util";
import { createClient } from "@supabase/supabase-js";
import { CRIMES } from "../src/lib/crimes.ts";
import { BOSSES, GEAR, ITEMS } from "./catalog.mjs";
import "./src-alias.mjs";

const { activeEvent } = await import("../src/lib/events.ts");
const { NAME_CARD_PRICE, RENAME_DAYS, nameKey } = await import("../src/lib/display-name.ts");
const { dayEnd, dayStart } = await import("../src/lib/game-day.ts");
const { ACHIEVEMENTS, CASH, SHOWCASE_SIZE } = await import("../src/lib/achievements.ts");

const APP = process.env.APP_URL ?? "http://localhost:3000";
const API = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const DB = process.env.DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

for (const url of [APP, API, DB]) {
  if (!["localhost", "127.0.0.1"].includes(URL.parse(url)?.hostname)) {
    throw new Error(`These tests write data and only run locally, not against "${url}".`);
  }
}

const COFFEE = 1;
const BUBBLE_TEA = 2;
const DESK_GADGETS = 4;
const FAKE_MC = 5;
const PILL = 6;
const STAPLER = 7;

const auth = { persistSession: false, autoRefreshToken: false };
const admin = createClient(API, SERVICE_KEY, { auth });

const manifest = JSON.parse(readFileSync(".next/server/server-reference-manifest.json", "utf8"));
const actionIds = Object.fromEntries(
  Object.entries(manifest.node).map(([id, entry]) => [entry.exportedName, id]),
);

let count = 0;

function check({ data, error }) {
  if (error) throw new Error(error.message);
  return data;
}

const COOKIE = `sb-${new URL(API).hostname.split(".")[0]}-auth-token`;

/** The cookies a browser with this session sends. */
function cookieFor(session) {
  const value = `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`;
  const chunks = value.match(/.{1,3180}/g);
  return chunks.length === 1
    ? `${COOKIE}=${value}`
    : chunks.map((chunk, index) => `${COOKIE}.${index}=${chunk}`).join("; ");
}

/**
 * Every limit of today's event reached, so the tests that are not about events
 * give the same results while one is on.
 */
function eventUsedUp() {
  const event = activeEvent(Date.now());
  if (!event) return {};
  const all = Object.fromEntries(event.drops.map(({ slug }) => [slug, 999]));
  return { from: event.from, day: "9999-12-31", today: all, got: all, misses: {} };
}

/** Everything earned long ago, so the tests that are not about achievements see no extra cash. */
const ALL_EARNED = Object.fromEntries(
  ACHIEVEMENTS.map(({ id, goals }) => [id, goals.map(() => "2026-12-31T00:00:00.000Z")]),
);

const RUN = Date.now().toString(36);

/** A name nobody else has. */
function newName() {
  count += 1;
  return `Racer ${RUN} ${count}`;
}

/** Someone who has just signed up, or who played before names were chosen. */
const UNNAMED = { name_key: null };

/** `xp_curve: 1` makes a player from before the XP curve changed. */
async function newPlayer(changes = {}) {
  const username = newName();
  const named = { username, name_key: nameKey(username) };
  const credentials = { email: `race-${Date.now()}-${count}@example.com`, password: "password1" };
  check(await admin.auth.admin.createUser({ ...credentials, email_confirm: true }));
  const client = createClient(API, ANON_KEY, { auth });
  const { session, user } = check(await client.auth.signInWithPassword(credentials));
  check(await admin.from("profiles").update({ xp_curve: 2, event: eventUsedUp(), achievements: ALL_EARNED, ...named, ...changes }).eq("id", user.id));
  return { id: user.id, client, session, cookie: cookieFor(session) };
}

const runSql = (sql) =>
  execFileSync("psql", [DB, "-v", "ON_ERROR_STOP=1", "-q", "-f", "-"], { input: sql, stdio: "pipe" });
const UPGRADE = readFileSync(new URL("../supabase/upgrade.sql", import.meta.url), "utf8");

/** A token the stack really signed, for any player and expiry. */
async function signed(id, exp) {
  const { stdout } = await promisify(execFile)(
    "npx",
    ["--yes", "supabase@3.8.0", "gen", "bearer-jwt", "--workdir", "tests"].concat(
      ["--role", "authenticated", "--sub", id, "--exp", exp.toISOString()],
      // Without this, a token that expires far ahead also starts far ahead.
      ["--payload", JSON.stringify({ iat: 1_700_000_000, aud: "authenticated" })],
    ),
  );
  return stdout.match(/[\w-]+\.[\w-]+\.[\w-]+/)[0];
}

async function saved(player) {
  const profile = check(await admin.from("profiles").select("*").eq("id", player.id).single());
  const rows = check(await admin.from("player_inventory").select("*").eq("user_id", player.id));
  const logs = check(await admin.from("action_logs").select("*").eq("user_id", player.id));
  return {
    profile,
    items: Object.fromEntries(rows.map((row) => [row.item_id, row.quantity])),
    dropped: Object.fromEntries(rows.map((row) => [row.item_id, row.dropped])),
    upgrades: Object.fromEntries(rows.map((row) => [row.item_id, row.upgrades])),
    logs: logs.length,
  };
}

async function act(player, name, ...args) {
  const response = await fetch(`${player.app ?? APP}/`, {
    method: "POST",
    redirect: "manual",
    headers: {
      "Next-Action": actionIds[name],
      "Content-Type": "text/plain;charset=UTF-8",
      Accept: "text/x-component",
      Cookie: player.cookie,
    },
    body: JSON.stringify(args),
  });
  const line = (await response.text()).match(/^1:(\{.*\})$/m);
  assert.ok(line, `${name} did not return a result (HTTP ${response.status})`);
  // React sends `undefined` as this text.
  return JSON.parse(line[1], (_, value) => (value === "$undefined" ? undefined : value));
}

const times = (n, run) => Promise.all(Array.from({ length: n }, (_, index) => run(index)));
const total = (results, field) =>
  results.reduce((sum, result) => sum + (result.effects?.[field] ?? 0), 0);

const notes = (result, key) => (result.message.more ?? []).filter((part) => part.key === key);
/** What a win paid, without any cash found as loot. */
const reward = (result) =>
  notes(result, "log.loot.cash").reduce((sum, { params }) => sum - params.cash, result.effects.cash);
/** The loot the memos named, by item id. */
function lootIn(results) {
  const counts = {};
  for (const { refs } of results.flatMap((result) => notes(result, "log.loot.item"))) {
    const { id } = ITEMS.find((item) => refs.item === `item.${item.slug}.name`);
    counts[id] = (counts[id] ?? 0) + 1;
  }
  return counts;
}

/** What a player has after levelling up normally, with full Audacity. */
const atLevel = (level) => ({
  level,
  xp: 40 * level * (level - 1),
  nerve: 14 + level,
  nerve_max: 14 + level,
});

/** Everything the player was told must be exactly what was saved. */
function assertNothingLost(start, end, results) {
  for (const field of ["cash", "xp", "energy", "nerve", "happy", "life"]) {
    assert.equal(end.profile[field], start.profile[field] + total(results, field), field);
  }
  assert.equal(end.logs - start.logs, results.filter((result) => result.ok).length, "memos");
}

describe("parallel requests", { concurrency: false }, () => {
  before(async () => {
    await act(await newPlayer(), "takeBathroomBreak");
  });

  test("one payment buys one Fake MC", async () => {
    for (let round = 0; round < 5; round += 1) {
      const player = await newPlayer({ cash: 120 });
      const start = await saved(player);
      const results = await times(20, () => act(player, "buyItem", FAKE_MC));
      const end = await saved(player);
      assert.equal(end.profile.cash, 0);
      assert.equal(end.items[FAKE_MC], 1);
      assertNothingLost(start, end, results);
    }
  });

  test("gear cannot be bought twice", async () => {
    const player = await newPlayer({ cash: 1000 });
    await times(10, () => act(player, "buyItem", STAPLER));
    const end = await saved(player);
    assert.equal(end.items[STAPLER], 1);
    assert.equal(end.profile.cash, 950);
  });

  test("one coffee is used once", async () => {
    const player = await newPlayer({ energy: 0 });
    await act(player, "buyItem", COFFEE);
    await times(10, () => act(player, "consumeItem", COFFEE));
    const end = await saved(player);
    assert.equal(end.items[COFFEE], 0);
    assert.equal(end.profile.energy, 25);
  });

  test("detention is never erased", async () => {
    let jailed = 0;
    for (let round = 0; round < 60 && jailed < 8; round += 1) {
      const player = await newPlayer(atLevel(15));
      const [risky] = await times(4, (index) =>
        act(player, "commitCrime", index ? "fake-busy" : "drop-production"),
      );
      if (!risky.effects?.jailed) continue;
      jailed += 1;
      assert.ok((await saved(player)).profile.jail_until, "detention disappeared");
    }
    assert.ok(jailed > 0, "nobody was detained, so nothing was tested");
  });

  test("a free equip does not undo a crime", async () => {
    for (let round = 0; round < 15; round += 1) {
      const player = await newPlayer({ ...atLevel(9), nerve: 8 });
      await act(player, "buyItem", STAPLER);
      const start = await saved(player);
      const results = await Promise.all([
        act(player, "commitCrime", "shift-blame"),
        act(player, "equipItem", STAPLER),
      ]);
      const end = await saved(player);
      assert.equal(end.profile.nerve, 0);
      assert.equal(end.profile.equipped_weapon_id, STAPLER);
      assertNothingLost(start, end, results);
    }
  });

  test("each fight returns the rounds that were saved, once", async () => {
    // Level 99 keeps level-ups from topping Mental Health back up.
    const player = await newPlayer({ level: 99, strength: 60, defense: 14, floor_unlocked: 3 });
    const start = await saved(player);
    const results = await times(6, (index) => act(player, "fightBoss", 1 + (index % 2)));
    const end = await saved(player);
    const fights = results.filter((result) => result.ok).map((result) => result.fight);
    assert.deepEqual(fights.map(({ floor }) => floor).sort(), [1, 2]);
    // Each fight starts from the Mental Health the one before it left behind.
    const left = (fight) => (fight.won ? fight.turns.at(-1).playerHp : 0);
    let life = start.profile.life;
    // A fight without a scratch starts at the same number as the next, so it goes first.
    for (const fight of fights.sort((a, b) => b.playerHp - a.playerHp || left(b) - left(a))) {
      assert.equal(fight.playerHp, life);
      life = left(fight);
    }
    assert.equal(end.profile.life, life);
    assertNothingLost(start, end, results);
  });

  test("different actions sent together all count", async () => {
    for (let round = 0; round < 15; round += 1) {
      const player = await newPlayer();
      const start = await saved(player);
      const results = await Promise.all([
        act(player, "trainStat", "strength", 2),
        act(player, "commitCrime", "fake-busy"),
        act(player, "takeBathroomBreak"),
        act(player, "buyItem", COFFEE),
        act(player, "fightBoss", 1),
      ]);
      assertNothingLost(start, await saved(player), results);
    }
  });
});

const ESCAPES = [
  { lockout: "hospital", item: FAKE_MC, price: 120 },
  { lockout: "jail", item: PILL, price: 150 },
];
const soon = (ms = 300_000) => new Date(Date.now() + ms).toISOString();

for (const { lockout, item, price } of ESCAPES) {
  const field = `${lockout}_until`;

  describe(`one-click escape from ${lockout}`, { concurrency: false }, () => {
    test("20 parallel clicks charge once and release once", async () => {
      for (let round = 0; round < 5; round += 1) {
        const until = soon();
        const player = await newPlayer({ cash: 1000, life: 10, [field]: until });
        const start = await saved(player);
        const results = await times(20, () => act(player, "escapeLockout", lockout, until));
        const end = await saved(player);
        assert.equal(end.profile.cash, 1000 - price);
        assert.equal(end.profile[field], null);
        assert.equal(end.profile.life, lockout === "hospital" ? 100 : 10);
        assert.deepEqual(end.items, {}, "nothing is left in the inventory");
        assertNothingLost(start, end, results);
        const refused = results.filter((result) => !result.ok);
        assert.equal(refused.length, 19);
        for (const { message } of refused) assert.equal(message.key, "err.lockoutOver");
      }
    });

    test("parallel clicks use one owned item and no cash", async () => {
      const until = soon();
      const player = await newPlayer({ cash: 1000, [field]: until });
      await act(player, "buyItem", item);
      await act(player, "buyItem", item);
      const start = await saved(player);
      const results = await times(10, () => act(player, "escapeLockout", lockout, until));
      const end = await saved(player);
      assert.equal(end.profile.cash, start.profile.cash);
      assert.equal(end.profile[field], null);
      assert.equal(end.items[item], 1);
      assertNothingLost(start, end, results);
    });

    test("escaping, buying and using together never pays without a result", async () => {
      for (let round = 0; round < 10; round += 1) {
        const until = soon();
        const player = await newPlayer({ cash: 1000, [field]: until });
        const start = await saved(player);
        const results = await Promise.all([
          act(player, "escapeLockout", lockout, until),
          act(player, "buyItem", item),
          act(player, "consumeItem", item),
          act(player, "escapeLockout", lockout, until),
        ]);
        const end = await saved(player);
        const [first, bought, used, second] = results;
        assert.equal(bought.ok, true);
        assert.equal([first, used, second].filter((result) => result.ok).length, 1);
        assert.equal(end.profile[field], null);
        // Two items' worth of cash at most: the one still held, and the one used.
        const held = end.items[item] ?? 0;
        assert.equal(1000 - end.profile.cash, price * (1 + held));
        assertNothingLost(start, end, results);
      }
    });

    test("a player who cannot pay keeps everything and stays locked", async () => {
      const until = soon();
      const player = await newPlayer({ cash: price - 1, [field]: until });
      const start = await saved(player);
      const results = await times(5, () => act(player, "escapeLockout", lockout, until));
      for (const { message } of results) assert.equal(message.key, "err.cash");
      assert.deepEqual(await saved(player), start);
    });

    test("a lockout that ran out costs nothing", async () => {
      for (const owned of [0, 1]) {
        const until = soon(-1000);
        const player = await newPlayer({ cash: 1000, [field]: until });
        if (owned) await act(player, "buyItem", item);
        const start = await saved(player);
        const result = await act(player, "escapeLockout", lockout, until);
        assert.equal(result.message.key, "err.lockoutOver");
        assert.deepEqual(await saved(player), start);
      }
    });

    test("a late click does not pay for a newer lockout", async () => {
      const player = await newPlayer({ cash: 1000, [field]: soon(400_000) });
      const start = await saved(player);
      const result = await act(player, "escapeLockout", lockout, soon(100_000));
      assert.equal(result.message.key, "err.lockoutOver");
      assert.deepEqual(await saved(player), start);
    });

    test("only an active lockout of the right kind is accepted", async () => {
      const until = soon();
      const player = await newPlayer({ cash: 1000, [field]: until });
      const start = await saved(player);
      const other = lockout === "hospital" ? "jail" : "hospital";
      for (const args of [[other, until], ["nerve", until], [lockout], [], [null, null], [{}, {}]]) {
        const result = await act(player, "escapeLockout", ...args);
        assert.equal(result.ok, false);
        assert.deepEqual(await saved(player), start);
      }
    });
  });
}

describe("Morale", () => {
  const gain = (result) =>
    result.message.more?.find((part) => part.key === "log.shop.morale")?.params.n;

  test("Desk Gadgets give one boost, when used", async () => {
    const player = await newPlayer({ cash: 80, happy: 10 });
    const bought = await act(player, "buyItem", DESK_GADGETS);
    const owned = await saved(player);
    assert.equal(owned.profile.cash, 0);
    assert.equal(owned.profile.happy, 10);
    assert.equal(owned.items[DESK_GADGETS], 1);
    assert.equal(gain(bought), undefined);

    const used = await act(player, "consumeItem", DESK_GADGETS);
    const end = await saved(player);
    assert.equal(end.profile.happy, 80);
    assert.equal(end.items[DESK_GADGETS], 0);
    assert.equal(gain(used), 70);
  });

  test("memos report what the maximum left room for", async () => {
    for (const [happy, item, rest] of [
      [80, 20, 20],
      [100, 0, 0],
      [95, 5, 5],
      [30, 70, 20],
    ]) {
      const player = await newPlayer({ cash: 80, happy });
      await act(player, "buyItem", DESK_GADGETS);
      assert.equal(gain(await act(player, "consumeItem", DESK_GADGETS)), item);
      assert.equal((await saved(player)).profile.happy, 100);

      const tired = await newPlayer({ happy });
      assert.equal(gain(await act(tired, "takeBathroomBreak")), rest);
      assert.equal((await saved(tired)).profile.happy, happy + rest);
    }
  });

  test("older memos stay readable", async () => {
    const player = await newPlayer();
    const old = [
      '{"key":"log.shop.buy","params":{"item":"Desk Gadgets","price":80},"refs":{"item":"item.desk-gadgets.name"},"more":[{"key":"log.shop.morale","params":{"n":35}}]}',
      "Bought Desk Gadgets (桌面小物) for $75. Morale +35.",
      '{"key":"log.break"}',
    ];
    check(
      await admin
        .from("action_logs")
        .insert(old.map((message) => ({ user_id: player.id, kind: "shop", message }))),
    );
    const page = await (await fetch(`${APP}/`, { headers: { Cookie: player.cookie } })).text();
    assert.match(page, />Bought Desk Gadgets for \$80\. Happy \+35\.</);
    assert.match(page, />Bought Desk Gadgets for \$75\. Happy \+35\.</);
    assert.match(page, />Played games in the bathroom\. Nobody knocked\. Happy \+20\.</);
  });
});

describe("bulk training", { concurrency: false }, () => {
  const minutesAgo = (n) => new Date(Date.now() - n * 60_000).toISOString();

  /** Every accepted request ran in full, and the memos say what was saved. */
  async function assertTrained(player, start, end, results, stat) {
    assertNothingLost(start, end, results);
    const trained = results.filter((result) => result.ok);
    const sum = (name) => trained.reduce((all, { message }) => all + message.params[name], 0);
    assert.equal(end.profile[stat] - start.profile[stat], sum("gain"));
    assert.equal(start.profile.energy - end.profile.energy, sum("count") * 20);
    assert.equal(start.profile.happy - end.profile.happy, sum("happy"));
    const rows = check(
      await admin.from("action_logs").select("message").eq("user_id", player.id),
    ).map((row) => JSON.parse(row.message));
    const inOrder = (list) => list.map((item) => JSON.stringify(item.params)).sort();
    assert.deepEqual(inOrder(rows), inOrder(trained.map(({ message }) => message)));
  }

  test("20 parallel Max requests spend the Coffee once", async () => {
    for (let round = 0; round < 5; round += 1) {
      const player = await newPlayer();
      const start = await saved(player);
      const results = await times(20, () => act(player, "trainStat", "strength", 5));
      const end = await saved(player);
      assert.equal(end.profile.energy, 0);
      assert.equal(end.profile.happy, start.profile.happy - 15);
      assert.equal(end.logs - start.logs, 1);
      await assertTrained(player, start, end, results, "strength");
      const refused = results.filter((result) => !result.ok);
      assert.equal(refused.length, 19);
      for (const { message } of refused) {
        assert.equal(message.key, "err.energy");
        assert.deepEqual(message.params, { count: 5, need: 100, have: 0 });
      }
    }
  });

  test("different counts sent together run in full or not at all", async () => {
    for (let round = 0; round < 8; round += 1) {
      const player = await newPlayer({ happy: 30 });
      const start = await saved(player);
      const counts = [5, 4, 3, 2, 1, 1];
      const results = await times(6, (index) => act(player, "trainStat", "speed", counts[index]));
      const end = await saved(player);
      for (const [index, result] of results.entries()) {
        if (result.ok) assert.equal(result.message.params.count, counts[index]);
      }
      assert.ok(end.profile.energy >= 0);
      await assertTrained(player, start, end, results, "speed");
    }
  });

  test("Coffee spent in another tab refuses the whole request", async () => {
    const player = await newPlayer({ floor_unlocked: 2, life: 100 });
    await act(player, "trainStat", "defense", 1);
    const start = await saved(player);
    const result = await act(player, "trainStat", "defense", 5);
    assert.equal(result.ok, false);
    assert.deepEqual(result.message.params, { count: 5, need: 100, have: 80 });
    assert.deepEqual(await saved(player), start);
  });

  test("Coffee that has refilled since the last save counts, and no more than that", async () => {
    const set = { energy: 32, energy_updated_at: minutesAgo(17) };
    const player = await newPlayer(set);
    const start = await saved(player);
    // 32 saved + 8 refilled = 40.
    const refused = await act(player, "trainStat", "dexterity", 3);
    assert.deepEqual(refused.message.params, { count: 3, need: 60, have: 40 });
    assert.deepEqual(await saved(player), start);
    assert.equal((await act(player, "trainStat", "dexterity", 2)).ok, true);
    assert.equal((await saved(player)).profile.energy, 0);
  });

  test("hostile counts are refused and nothing is saved", async () => {
    const player = await newPlayer();
    const start = await saved(player);
    // "$..." is how the client encodes values JSON cannot carry.
    const invalid = [
      [0], [-1], [-20], [1.5], [1e308], [2 ** 53], ["$NaN"], ["$Infinity"], ["$-Infinity"], ["$-0"],
      ["$n5"], ["$undefined"], ["5"], [""], [null], [true], [[5]], [{ count: 5 }], [],
    ];
    for (const args of invalid) {
      const result = await act(player, "trainStat", "strength", ...args);
      assert.equal(result.ok, false, JSON.stringify(args));
      assert.equal(result.message.key, "err.trainCount", JSON.stringify(args));
    }
    for (const count of [6, 1000, 1e9, Number.MAX_SAFE_INTEGER]) {
      const result = await act(player, "trainStat", "strength", count);
      assert.equal(result.message.key, "err.energy", String(count));
    }
    for (const stat of ["cash", "energy", "__proto__", "", null, ["strength"]]) {
      const result = await act(player, "trainStat", stat, 1);
      assert.equal(result.message.key, "err.unknownTraining", String(stat));
    }
    assert.deepEqual(await saved(player), start);
  });

  test("nobody trains from the ward or detention", async () => {
    for (const field of ["hospital_until", "jail_until"]) {
      const player = await newPlayer({ [field]: new Date(Date.now() + 300_000).toISOString() });
      const start = await saved(player);
      const results = await times(3, () => act(player, "trainStat", "strength", 5));
      assert.ok(results.every((result) => !result.ok));
      assert.deepEqual(await saved(player), start);
    }
  });
});

describe("Slack Off", () => {
  test("a locked action is refused and nothing is saved", async () => {
    for (const crime of CRIMES.filter(({ minLevel }) => minLevel > 1)) {
      const player = await newPlayer({ ...atLevel(crime.minLevel - 1), nerve: 50, nerve_max: 50 });
      const start = await saved(player);
      const results = await times(3, () =>
        act(player, "commitCrime", crime.id, { level: 99, minLevel: 1 }),
      );
      for (const result of results) {
        assert.equal(result.ok, false, crime.id);
        assert.equal(result.message.key, "err.crimeLevel");
        assert.equal(result.message.params.level, crime.minLevel);
      }
      assert.deepEqual(await saved(player), start, crime.id);
    }
  });

  test("removed and made-up actions are refused", async () => {
    const player = await newPlayer(atLevel(40));
    const start = await saved(player);
    for (const id of ["fake-sick-leave", "forward-confidential", "reply-all-roast", "toString", ""]) {
      const result = await act(player, "commitCrime", id);
      assert.equal(result.ok, false);
      assert.equal(result.message.key, "err.unknownCrime", id);
    }
    assert.deepEqual(await saved(player), start);
  });

  test("not enough Audacity is refused", async () => {
    for (const crime of CRIMES) {
      const now = new Date().toISOString();
      const short = { nerve: crime.nerveCost - 1, nerve_updated_at: now };
      const player = await newPlayer({ ...atLevel(crime.minLevel), ...short });
      const start = await saved(player);
      assert.equal((await act(player, "commitCrime", crime.id)).message.key, "err.nerve", crime.id);
      assert.deepEqual(await saved(player), start);
    }
  });

  test("each action works at its unlock level and saves what its numbers say", async () => {
    for (const crime of CRIMES) {
      const player = await newPlayer();
      for (let round = 0; round < 12; round += 1) {
        const fresh = { ...atLevel(crime.minLevel), life: 100, life_max: 100, jail_until: null };
        check(await admin.from("profiles").update(fresh).eq("id", player.id));
        const start = await saved(player);
        const result = await act(player, "commitCrime", crime.id);
        const end = await saved(player);
        assert.equal(result.ok, true, crime.id);
        assertNothingLost(start, end, [result]);

        const { effects, message } = result;
        const ending = result.success ? "success" : effects.jailed ? "caught" : "fail";
        assert.equal(message.key, `crime.${crime.id}.${ending}`);
        if (!effects.levelUp) assert.equal(effects.nerve, -crime.nerveCost);
        if (result.success) {
          assert.ok(effects.cash >= crime.cashMin && effects.cash <= crime.cashMax, crime.id);
          assert.equal(effects.xp, crime.xp);
          assert.equal(end.profile.jail_until, null);
        } else {
          assert.equal(effects.cash, undefined);
          assert.equal(effects.xp, undefined);
          assert.equal(effects.life, -crime.failLife);
        }
        if (effects.jailed) {
          const left = Date.parse(end.profile.jail_until) - Date.now();
          assert.ok(left > crime.jailMs - 10_000 && left <= crime.jailMs + 1_000, crime.id);
        }
      }
    }
  });

  test("memos from removed actions still show", async () => {
    const player = await newPlayer();
    const refs = { crime: "crime.reply-all-roast.name" };
    const rows = [
      "Fake Sick Leave succeeded (72%). +$41, +16 XP.",
      JSON.stringify({ key: "log.crime.fail", params: { chance: 36, life: 16 }, refs, more: [] }),
    ].map((message) => ({ user_id: player.id, kind: "crime", message }));
    check(await admin.from("action_logs").insert(rows));
    const page = await (await fetch(`${APP}/`, { headers: { Cookie: player.cookie } })).text();
    assert.match(page, /Fake Sick Leave succeeded \(72%\)\. \+\$41, \+16 XP\./);
    assert.match(page, /Reply-All Roast failed \(36%\)\. Mental Health -16\./);
  });
});

describe("levelling up", { concurrency: false }, () => {
  const drained = { energy: 60, nerve: 9, happy: 7, life: 40 };
  const maxAt = (level) => [95 + 5 * level, 14 + level, 98 + 2 * level, 95 + 5 * level];
  const bars = ({ energy, nerve, happy, life }) => [energy, nerve, happy, life];
  const maxes = (p) => [p.energy_max, p.nerve_max, p.happy_max, p.life_max];
  const memos = async (player) =>
    check(await admin.from("action_logs").select("message").eq("user_id", player.id)).map(
      ({ message }) => JSON.parse(message),
    );

  function assertFull(profile, level) {
    assert.equal(profile.level, level);
    assert.deepEqual(maxes(profile), maxAt(level));
    assert.deepEqual(bars(profile), maxAt(level));
  }

  /** Tries with fresh players until the dice let one win. */
  async function win(changes, name, arg) {
    for (let round = 0; round < 20; round += 1) {
      const player = await newPlayer(changes);
      const start = await saved(player);
      const result = await act(player, name, arg);
      assert.equal(result.ok, true);
      if (result.success) return { player, start, result, end: await saved(player) };
    }
    return assert.fail(`${name} never succeeded`);
  }

  test("a crime that lands on the exact XP fills every bar, and the memo says so", async () => {
    const { player, start, result, end } = await win({ ...drained, xp: 72 }, "commitCrime", "fake-busy");
    assert.equal(end.profile.xp, 80);
    assertFull(end.profile, 2);
    assertNothingLost(start, end, [result]);
    const [memo] = await memos(player);
    assert.deepEqual(memo, result.message);
    assert.deepEqual(memo.more.slice(-2), [
      { key: "log.levelUp", params: { level: 2 } },
      { key: "level.refill" },
    ]);
  });

  test("one XP short changes only what the action changes", async () => {
    const { result, end } = await win({ ...drained, xp: 71 }, "commitCrime", "fake-busy");
    assert.equal(end.profile.level, 1);
    assert.deepEqual(bars(end.profile), [60, 7, 7, 40]);
    assert.equal(result.effects.levelUp, undefined);
    assert.equal(result.message.more.length, 1);
  });

  test("a boss worth several levels fills to the last one, after the fight's costs", async () => {
    const strong = { strength: 400, defense: 400, speed: 400, dexterity: 400, floor_unlocked: 5 };
    const { start, result, end } = await win({ ...drained, ...strong }, "fightBoss", 5);
    assert.equal(end.profile.xp, 350);
    assertFull(end.profile, 3);
    assert.deepEqual(result.effects.levelUp, { level: 3, energy: 10, nerve: 2, happy: 4, life: 10 });
    assertNothingLost(start, end, [result]);
  });

  test("parallel actions around a level up refill once and lose nothing", async () => {
    let levelled = 0;
    for (let round = 0; round < 15; round += 1) {
      const player = await newPlayer({ ...drained, xp: 76 });
      const start = await saved(player);
      const results = await Promise.all([
        ...["poop-break", "poop-break", "fake-busy"].map((id) => act(player, "commitCrime", id)),
        act(player, "trainStat", "strength", 1),
        act(player, "takeBathroomBreak"),
      ]);
      const end = await saved(player);
      assertNothingLost(start, end, results);
      const ups = results.filter((result) => result.effects?.levelUp);
      assert.equal(ups.length, end.profile.level - 1);
      assert.equal(end.profile.level, end.profile.xp < 80 ? 1 : 2);
      assert.deepEqual(maxes(end.profile), maxAt(end.profile.level));
      const told = (await memos(player)).filter((memo) =>
        memo.more?.some((part) => part.key === "level.refill"),
      );
      assert.equal(told.length, ups.length);
      levelled += ups.length;
    }
    assert.ok(levelled > 0, "nobody levelled up, so nothing was tested");
  });

  test("any action pays out a level that is due, without ending a lockout", async () => {
    for (const field of ["hospital_until", "jail_until"]) {
      const until = soon();
      const player = await newPlayer({ ...drained, xp: 240, [field]: until });
      const result = await act(player, "takeBathroomBreak");
      const end = await saved(player);
      assertFull(end.profile, 3);
      assert.equal(Date.parse(end.profile[field]), Date.parse(until));
      assert.equal(result.effects.freed, undefined);
      const { message } = await act(player, "trainStat", "speed", 1);
      assert.equal(message.key, field === "jail_until" ? "err.jail" : "err.hospital");
    }
  });
});

describe("limits", { concurrency: false }, () => {
  const strong = { strength: 9000, defense: 9000, speed: 9000, dexterity: 9000 };
  const rested = { energy: 900, energy_max: 900 };
  const inAnHour = 3_600_000;
  const near = (time, ms) => Math.abs(Date.parse(time) - Date.now() - ms) < 10_000;
  const only = (results, key) => {
    const refused = results.filter((result) => !result.ok);
    for (const { message } of refused) assert.equal(message.key, key);
    return results.length - refused.length;
  };

  test("20 parallel fights meet a boss once", async () => {
    for (let round = 0; round < 5; round += 1) {
      const player = await newPlayer({ ...strong, ...rested });
      const start = await saved(player);
      const results = await times(20, () => act(player, "fightBoss", 1));
      const end = await saved(player);
      assert.equal(only(results, "err.bossWait"), 1);
      assert.equal(reward(results.find((result) => result.ok)), 90);
      assert.equal(end.profile.energy, 890);
      assert.ok(near(end.profile.boss_ready_at[1], inAnHour));
      assertNothingLost(start, end, results);
    }
  });

  test("every boss waits its own time, then pays the smaller reward", async () => {
    const bosses = check(await admin.from("bosses").select("*").order("floor"));
    assert.deepEqual(bosses.map((boss) => boss.wait_minutes), [60, 90, 120, 150, ...Array(6).fill(180)]);
    const player = await newPlayer({ ...strong, ...rested, ...atLevel(60) });
    for (const boss of bosses) {
      const first = await act(player, "fightBoss", boss.floor);
      assert.equal(reward(first), boss.cash_reward);
      assert.equal(first.effects.xp, boss.xp_reward);
      const { profile } = await saved(player);
      assert.equal(profile.job_title, boss.job_title);
      assert.ok(near(profile.boss_ready_at[boss.floor], boss.wait_minutes * 60_000));
      assert.equal(Object.keys(profile.boss_ready_at).length, boss.floor);
      assert.equal((await act(player, "fightBoss", boss.floor)).message.key, "err.bossWait");
    }
    const before = (await saved(player)).profile;
    check(await admin.from("profiles").update({ boss_ready_at: { [bosses.length]: soon(-1) } }).eq("id", player.id));
    for (const boss of bosses.toReversed()) {
      const again = await act(player, "fightBoss", boss.floor);
      assert.equal(reward(again), boss.repeat_cash_reward);
      assert.equal(again.effects.xp, boss.repeat_xp_reward);
    }
    const { profile } = await saved(player);
    assert.equal(profile.job_title, before.job_title);
    assert.equal(profile.floor_unlocked, bosses.length);
  });

  test("a loss starts the wait too, for that boss only", async () => {
    const player = await newPlayer({ floor_unlocked: 5 });
    assert.equal((await act(player, "fightBoss", 5)).success, false);
    check(await admin.from("profiles").update({ hospital_until: null, life: 100 }).eq("id", player.id));
    const start = await saved(player);
    assert.equal((await act(player, "fightBoss", 5)).message.key, "err.bossWait");
    assert.deepEqual(await saved(player), start);
    assert.equal((await act(player, "fightBoss", 1)).ok, true);
  });

  test("Coffee and Bubble Tea share five drinks a day", async () => {
    for (let round = 0; round < 3; round += 1) {
      const player = await newPlayer({ energy: 100, energy_max: 900 });
      const rows = [COFFEE, BUBBLE_TEA].map((item_id) => ({ user_id: player.id, item_id, quantity: 9 }));
      check(await admin.from("player_inventory").insert(rows));
      const start = await saved(player);
      const results = await times(18, (index) =>
        act(player, "consumeItem", index % 2 ? COFFEE : BUBBLE_TEA),
      );
      const end = await saved(player);
      // Some may give up after eight tries at the same moment. None may get a sixth drink.
      const drunk = results.filter((result) => result.ok).length;
      assert.equal(end.profile.drinks_today, drunk);
      assert.equal(end.items[COFFEE] + end.items[BUBBLE_TEA], 18 - drunk);
      assertNothingLost(start, end, results);
      for (let left = drunk; left < 5; left += 1) await act(player, "consumeItem", COFFEE);
      assert.equal((await act(player, "consumeItem", BUBBLE_TEA)).message.key, "err.drinks");
      assert.equal((await saved(player)).profile.drinks_today, 5);

      check(await admin.from("profiles").update({ drinks_day: "2026-01-01" }).eq("id", player.id));
      assert.equal((await act(player, "consumeItem", BUBBLE_TEA)).ok, true);
      assert.equal((await saved(player)).profile.drinks_today, 1);
    }
  });

  test("a drink costs what the player's level says", async () => {
    for (const [level, price] of [[1, 25], [10, 115], [80, 500]]) {
      const player = await newPlayer({ ...atLevel(level), cash: price });
      const bought = await act(player, "buyItem", COFFEE);
      assert.equal(bought.message.params.price, price);
      assert.equal((await saved(player)).profile.cash, 0);
      const poor = await newPlayer({ ...atLevel(level), cash: price - 1 });
      assert.equal((await act(poor, "buyItem", COFFEE)).message.key, "err.cash");
    }
  });

  test("the bathroom is free once every four hours", async () => {
    const player = await newPlayer({ happy: 0 });
    const results = await times(20, () => act(player, "takeBathroomBreak"));
    const { profile } = await saved(player);
    assert.equal(only(results, "err.stall"), 1);
    assert.equal(profile.happy, 20);
    assert.ok(near(profile.bathroom_ready_at, 4 * inAnHour));
  });
});

describe("players from before the XP curve changed", { concurrency: false }, () => {
  test("parallel actions move their XP once", async () => {
    for (let round = 0; round < 5; round += 1) {
      const player = await newPlayer({ xp_curve: 1, level: 13, xp: 1000, cash: 1000 });
      const start = await saved(player);
      const results = await times(6, () => act(player, "buyItem", DESK_GADGETS));
      const end = await saved(player);
      assert.ok(results.some((result) => result.ok));
      for (const { effects } of results.filter((result) => result.ok)) {
        assert.equal(effects.xp, undefined);
        assert.equal(effects.levelUp, undefined);
      }
      assert.deepEqual([end.profile.xp, end.profile.level, end.profile.xp_curve], [6760, 13, 2]);
      for (const field of ["energy_max", "nerve", "life", "strength", "floor_unlocked", "job_title"]) {
        assert.equal(end.profile[field], start.profile[field], field);
      }
    }
  });

  test("a refused action and a page load move nothing, and the page shows the same progress", async () => {
    const player = await newPlayer({ xp_curve: 1, level: 13, xp: 1000 });
    const start = await saved(player);
    assert.equal((await act(player, "fightBoss", 4)).ok, false);
    const page = await (await fetch(`${APP}/`, { headers: { Cookie: player.cookie } })).text();
    assert.match(page, /aria-valuetext="520\/1,040 XP"/);
    assert.deepEqual(await saved(player), start);
  });

  test("a total above the old column's limit is saved", async () => {
    const player = await newPlayer({ xp_curve: 1, level: 9001, xp: 720_000 });
    assert.equal((await act(player, "takeBathroomBreak")).ok, true);
    const { profile } = await saved(player);
    assert.equal(profile.xp, 3_240_360_000);
    assert.equal(profile.level, 9001);
  });
});

describe("gear", { concurrency: false }, () => {
  const strong = { strength: 9000, defense: 9000, speed: 9000, dexterity: 9000 };
  const rested = { energy: 900, energy_max: 900 };
  /** One win away from being certain, for every piece. */
  const due = Object.fromEntries(GEAR.map((item) => [item.id, 99]));
  const one = (ids) => Object.fromEntries(ids.map((id) => [id, 1]));
  const beaten = (floor) => Object.fromEntries(BOSSES.slice(0, floor).map((boss) => [boss.floor, 1]));
  const OLD = ITEMS.filter((item) => item.replaced_by);

  test("20 parallel fights drop a piece once and count one win", async () => {
    const ids = GEAR.filter((item) => item.floor === 1).map((item) => item.id);
    for (let round = 0; round < 5; round += 1) {
      const player = await newPlayer({ ...strong, ...rested, drop_misses: due });
      const start = await saved(player);
      const results = await times(20, () => act(player, "fightBoss", 1));
      const end = await saved(player);
      assert.equal(results.filter((result) => result.ok).length, 1);
      assert.deepEqual(end.items, { ...one(ids), ...lootIn(results.filter((result) => result.ok)) });
      assert.deepEqual(end.dropped, end.items);
      assert.deepEqual(end.profile.boss_wins, { 1: 1 });
      assert.deepEqual(end.profile.drop_misses, { ...due, ...Object.fromEntries(ids.map((id) => [id, 0])) });
      assertNothingLost(start, end, results);
    }
  });

  test("different bosses beaten together each keep their drops, wins and count", async () => {
    // Five at a time, so nobody gives up waiting for a turn to save.
    for (const bosses of [BOSSES.slice(0, 5), BOSSES.slice(5)]) {
      const gear = GEAR.filter((item) => bosses.some((boss) => boss.floor === item.floor));
      for (let round = 0; round < 5; round += 1) {
        const floor_unlocked = bosses.at(-1).floor;
        const player = await newPlayer({ ...strong, ...rested, floor_unlocked, drop_misses: due });
        const start = await saved(player);
        const results = await Promise.all([
          ...bosses.map(({ floor }) => act(player, "fightBoss", floor)),
          act(player, "trainStat", "strength", 1),
        ]);
        const end = await saved(player);
        for (const { ok, message } of results) assert.ok(ok, message.key);
        assert.deepEqual(end.items, { ...one(gear.map((item) => item.id)), ...lootIn(results) });
        assert.deepEqual(end.items, end.dropped);
        const counts = { ...due, ...Object.fromEntries(gear.map((item) => [item.id, 0])) };
        assert.deepEqual(end.profile.drop_misses, counts);
        assert.deepEqual(end.profile.boss_wins, one(bosses.map((boss) => boss.floor)));
        assertNothingLost(start, end, results);
        const told = results.flatMap(({ message }) => message.more ?? []);
        assert.equal(told.filter(({ key }) => key === "log.drop.new").length, gear.length);
      }
    }
  });

  test("a win without a drop is counted, and a loss is not", async () => {
    const winner = await newPlayer({ ...strong, ...rested });
    const won = await act(winner, "fightBoss", 1);
    const { profile, items } = await saved(winner);
    for (const { id } of GEAR.filter((item) => item.floor === 1)) {
      assert.equal(profile.drop_misses[id], items[id] ? 0 : 1);
    }
    assert.equal(won.success, true);

    const loser = await newPlayer({ floor_unlocked: 5, drop_misses: due });
    const start = await saved(loser);
    const lost = await act(loser, "fightBoss", 5);
    const end = await saved(loser);
    assert.equal(lost.success, false);
    assert.deepEqual(end.items, {});
    assert.deepEqual([end.profile.drop_misses, end.profile.boss_wins], [due, {}]);
    assertNothingLost(start, end, [lost]);
  });

  test("bought and dropped copies are told apart", async () => {
    const player = await newPlayer({ ...strong, ...rested, cash: 1000, drop_misses: due });
    await act(player, "buyItem", STAPLER);
    const result = await act(player, "fightBoss", 1);
    const end = await saved(player);
    assert.deepEqual([end.items[STAPLER], end.dropped[STAPLER]], [2, 1]);
    assert.equal(result.message.more.filter(({ key }) => key === "log.drop.spare").length, 1);
    assert.equal((await act(player, "buyItem", STAPLER)).message.key, "err.owned");
  });

  test("gear cannot be bought or worn before its floor is beaten", async () => {
    for (const item of GEAR.filter(({ floor }) => floor > 1)) {
      const player = await newPlayer({
        ...atLevel(60),
        cash: 999_999,
        floor_unlocked: item.floor,
        boss_wins: beaten(item.floor - 1),
      });
      const row = { user_id: player.id, item_id: item.id, quantity: 1 };
      let start = await saved(player);
      const claim = { boss_wins: { [item.floor]: 1 }, floor: 1 };
      const refused = await act(player, "buyItem", item.id, claim);
      assert.equal(refused.message.key, item.sold ? "err.gearFloor" : "err.itemMissing");
      if (item.sold) assert.equal(refused.message.params.floor, item.floor);
      assert.deepEqual(await saved(player), start);

      check(await admin.from("player_inventory").insert(row));
      start = await saved(player);
      assert.equal((await act(player, "equipItem", item.id, claim)).message.key, "err.gearFloor");
      assert.deepEqual(await saved(player), start);

      check(await admin.from("profiles").update({ boss_wins: beaten(item.floor) }).eq("id", player.id));
      if (item.sold) {
        check(await admin.from("player_inventory").delete().eq("user_id", player.id));
        assert.equal((await act(player, "buyItem", item.id)).ok, true, item.slug);
      } else {
        assert.equal((await act(player, "buyItem", item.id)).message.key, "err.itemMissing", item.slug);
      }
      assert.equal((await act(player, "equipItem", item.id)).ok, true, item.slug);
      const end = await saved(player);
      assert.equal(end.profile.cash, 999_999 - (item.sold ? item.price : 0));
      assert.equal(end.profile[`equipped_${item.kind}_id`], item.id);
      assert.equal(end.dropped[item.id], 0);
    }
  });

  test("old gear is not sold, still works, and is replaced once by the next win", async () => {
    for (const old of OLD) {
      const next = GEAR.find((item) => item.id === old.replaced_by);
      const slot = `equipped_${old.kind}_id`;
      const player = await newPlayer({ ...strong, ...rested, cash: 9999, floor_unlocked: next.floor });
      assert.equal((await act(player, "buyItem", old.id)).message.key, "err.itemMissing");
      const row = { user_id: player.id, item_id: old.id, quantity: 1 };
      check(await admin.from("player_inventory").insert(row));
      assert.equal((await act(player, "equipItem", old.id)).ok, true);

      const results = await times(10, () => act(player, "fightBoss", next.floor));
      const [won] = results.filter((result) => result.ok);
      const end = await saved(player);
      assert.equal(won.message.more.filter(({ key }) => key === "log.gear.replaced").length, 1);
      assert.equal(end.items[old.id], 0);
      assert.equal(end.items[next.id], 1 + end.dropped[next.id]);
      assert.equal(end.profile[slot], next.id);
    }
  });

  /** Fights Floor 1 again and again in this piece, without the wait, until `done`. */
  async function fightIn(slug, stats, done) {
    const item = GEAR.find((known) => known.slug === slug);
    const slot = `equipped_${item.kind}_id`;
    const player = await newPlayer({ ...stats, boss_wins: { [item.floor]: 1 }, [slot]: item.id });
    const again = async () => {
      const ready = { energy: 100, life: 100, boss_ready_at: {}, hospital_until: null, ...stats };
      check(await admin.from("profiles").update(ready).eq("id", player.id));
      const start = await saved(player);
      const result = await act(player, "fightBoss", 1);
      const end = await saved(player);
      assertNothingLost(start, end, [result]);
      return { player, start, result, end, item, again };
    };
    for (let round = 0; round < 300; round += 1) {
      const fight = await again();
      if (done(fight.result)) return fight;
    }
    return assert.fail(`${slug} never did anything`);
  }
  const says = (key) => ({ message }) => (message.more ?? []).some((part) => part.key === key);

  test("the delete button can end in HR Detention, which holds", async () => {
    const { player, result, end } = await fightIn("delete-database", strong, says("log.gear.detention"));
    assert.equal(result.success, true);
    const left = Date.parse(end.profile.jail_until) - Date.now();
    assert.ok(left > 590_000 && left <= 601_000);
    assert.equal((await act(player, "fightBoss", 1)).message.key, "err.jail");
  });

  test("the parachute pays once a day, however often it opens", async () => {
    const opened = ({ fight }) => fight.turns.some(({ word }) => word === "revived");
    const first = await fightIn("golden-parachute", { life: 1 }, opened);
    assert.ok(says("log.gear.payout")(first.result));
    assert.ok(first.end.profile.cash >= first.start.profile.cash + first.item.effects.payout);
    assert.ok(first.end.profile.payout_day);
    let openedAgain = 0;
    for (let round = 0; round < 100 && openedAgain < 3; round += 1) {
      const { result, end } = await first.again();
      assert.ok(!says("log.gear.payout")(result));
      assert.equal(end.profile.payout_day, first.end.profile.payout_day);
      openedAgain += opened(result) ? 1 : 0;
    }
    assert.equal(openedAgain, 3);
  });

  test("Finance keeps what it took when the player loses", async () => {
    let robbed = 0;
    for (let round = 0; round < 10; round += 1) {
      const player = await newPlayer({ cash: 20_000, floor_unlocked: 6, life: 900, life_max: 900 });
      const start = await saved(player);
      const result = await act(player, "fightBoss", 6);
      const end = await saved(player);
      assert.equal(result.success, false);
      assertNothingLost(start, end, [result]);
      const told = result.message.more.find((part) => part.key === "log.boss.stolen");
      assert.equal(start.profile.cash - end.profile.cash, told?.params.cash ?? 0);
      robbed += told ? 1 : 0;
    }
    assert.ok(robbed > 0, "nothing was stolen, so nothing was tested");
  });

  test("a floor that opens later is unlocked by the next win below it, without a demotion", async () => {
    const title = BOSSES.at(-1).job_title;
    const player = await newPlayer({
      ...strong,
      floor_unlocked: 5,
      boss_wins: beaten(5),
      job_title: title,
    });
    const result = await act(player, "fightBoss", 5);
    assert.equal(reward(result), BOSSES[4].repeat_cash_reward);
    assert.ok(says("log.boss.unlock")(result));
    const { profile } = await saved(player);
    assert.deepEqual([profile.floor_unlocked, profile.job_title], [6, title]);
    assert.equal(reward(await act(player, "fightBoss", 6)), BOSSES[5].cash_reward);
    const after = (await saved(player)).profile;
    assert.deepEqual([after.floor_unlocked, after.job_title], [7, title]);
  });

  test("players can only read the part of the catalog an older server can show", async () => {
    const { client } = await newPlayer();
    const read = async (table) => check(await client.from(table).select("id, floor"));
    assert.deepEqual((await read("bosses")).map(({ floor }) => floor).sort(), [1, 2, 3, 4, 5]);
    const items = await read("items");
    assert.deepEqual(
      items.map(({ id }) => id).sort((a, b) => a - b),
      ITEMS.filter(({ floor }) => floor === null || floor <= 5).map(({ id }) => id),
    );
  });

  test("upgrade.sql moves the gear and wins of existing players once", async () => {
    const [keyboard, headphones] = OLD;
    const title = BOSSES.at(-1).job_title;
    const owns = async (player, rows) =>
      check(
        await admin
          .from("player_inventory")
          .insert(rows.map(([item_id, quantity]) => ({ user_id: player.id, item_id, quantity }))),
      );
    const worn = { equipped_weapon_id: keyboard.id, equipped_armor_id: headphones.id };
    const both = [[keyboard.id, 1], [headphones.id, 1], [STAPLER, 1]];

    const early = await newPlayer({ floor_unlocked: 4, ...worn });
    const later = await newPlayer({ floor_unlocked: 5, ...worn });
    const legend = await newPlayer({ floor_unlocked: 5, job_title: title, ...worn });
    const starter = await newPlayer({ equipped_weapon_id: STAPLER });
    const counted = await newPlayer({ floor_unlocked: 3, boss_wins: { 1: 7, 2: 4 } });
    // Beat Floor 5 after it stopped giving away the CEO's title.
    const manager = await newPlayer({ floor_unlocked: 5, boss_wins: beaten(5), job_title: BOSSES[4].job_title });
    const champion = await newPlayer({ floor_unlocked: 10, boss_wins: beaten(10), job_title: title });
    for (const player of [early, later, legend]) await owns(player, both);
    await owns(starter, [[STAPLER, 1]]);

    runSql(UPGRADE);

    const slots = ({ profile }) => [profile.equipped_weapon_id, profile.equipped_armor_id];
    const all = [early, later, legend, starter, counted, manager, champion];
    const after = await Promise.all(all.map(saved));
    const [first, second, third, fourth, fifth] = after;
    assert.deepEqual(slots(first), [keyboard.id, headphones.id]);
    assert.deepEqual(first.items, Object.fromEntries(both));
    assert.deepEqual(first.profile.boss_wins, beaten(3));

    assert.deepEqual(slots(second), [keyboard.replaced_by, headphones.id]);
    assert.deepEqual(second.items, {
      [STAPLER]: 1,
      [keyboard.id]: 0,
      [keyboard.replaced_by]: 1,
      [headphones.id]: 1,
    });
    assert.deepEqual(second.profile.boss_wins, beaten(4));

    assert.deepEqual(slots(third), [keyboard.replaced_by, headphones.replaced_by]);
    assert.equal(third.items[headphones.replaced_by], 1);
    assert.equal(third.items[headphones.id], 0);
    assert.deepEqual(third.profile.boss_wins, beaten(5));

    assert.deepEqual([slots(fourth), fourth.items], [[STAPLER, null], { [STAPLER]: 1 }]);
    assert.deepEqual(fourth.profile.boss_wins, {});
    assert.deepEqual(fifth.profile.boss_wins, { 1: 7, 2: 4 });

    // Whoever beat the old Floor 5 goes on to Floor 6 with a Floor 10 they have not beaten yet.
    assert.deepEqual(after.map(({ profile }) => profile.floor_unlocked), [4, 5, 6, 1, 3, 6, 10]);
    assert.deepEqual(third.profile.job_title, title);
    assert.deepEqual(after[5].profile.boss_wins, beaten(5));
    assert.deepEqual(after[6].profile.boss_wins, beaten(10));

    runSql(UPGRADE);
    assert.deepEqual(await Promise.all(all.map(saved)), after);
  });
});

describe("spares and loot", { concurrency: false }, () => {
  const bySlug = (slug) => ITEMS.find((item) => item.slug === slug);
  const [KOPI, PAINKILLERS, HAMPER, WATCH] = ["kopi-luwak", "painkillers", "bribery-hamper", "fake-watch"].map(bySlug);
  const stapler = ITEMS.find((item) => item.id === STAPLER);
  const give = async (player, item_id, quantity, more = {}) =>
    check(await admin.from("player_inventory").insert({ user_id: player.id, item_id, quantity, ...more }));
  const done = (results) => results.filter((result) => result.ok);

  test("parallel upgrades never take more spares, cash or levels than there are", async () => {
    const price = stapler.price / 2;
    for (const [quantity, cash, upgrades] of [[4, price * 2, 2], [3, 5000, 2], [9, 5000, 3], [1, 5000, 0]]) {
      const player = await newPlayer({ cash });
      // One copy was bought, and those go first.
      await give(player, STAPLER, quantity, { dropped: quantity - 1 });
      const start = await saved(player);
      const results = await times(8, () => act(player, "upgradeGear", STAPLER));
      while ((await act(player, "upgradeGear", STAPLER)).ok) results.push({ ok: true, effects: { cash: -price } });
      const end = await saved(player);
      assert.equal(end.upgrades[STAPLER], upgrades);
      assert.equal(end.items[STAPLER], quantity - upgrades);
      assert.equal(end.dropped[STAPLER], Math.min(quantity - 1, quantity - upgrades));
      assert.equal(end.profile.cash, cash - upgrades * price);
      assertNothingLost(start, end, results);
    }
  });

  test("a spare is sold once, and the last copy of gear never is", async () => {
    for (const [item, quantity, left, price] of [[stapler, 4, 1, 3], [WATCH, 3, 0, 400]]) {
      const player = await newPlayer({ cash: 0 });
      await give(player, item.id, quantity, { dropped: quantity });
      const start = await saved(player);
      const results = await times(8, () => act(player, "sellItem", item.id));
      for (let left = 8; left > 0; left -= 1) results.push(await act(player, "sellItem", item.id));
      const end = await saved(player);
      assert.equal(end.items[item.id], left);
      assert.equal(end.dropped[item.id], left);
      assert.equal(end.profile.cash, (quantity - left) * price);
      assertNothingLost(start, end, results);
    }
  });

  test("one spare is either sold or used for an upgrade", async () => {
    for (let round = 0; round < 5; round += 1) {
      const player = await newPlayer({ cash: 1000 });
      await give(player, STAPLER, 2, { dropped: 1 });
      const start = await saved(player);
      const results = await times(10, (index) => act(player, index % 2 ? "sellItem" : "upgradeGear", STAPLER));
      const end = await saved(player);
      assert.equal(done(results).length, 1);
      assert.equal(end.items[STAPLER], 1);
      assert.equal(end.upgrades[STAPLER], end.profile.cash < 1000 ? 1 : 0);
      assertNothingLost(start, end, results);
    }
  });

  test("things that are not spares cannot be sold or upgraded", async () => {
    const player = await newPlayer({ cash: 999_999 });
    const [old] = ITEMS.filter((item) => item.replaced_by);
    for (const id of [old.id, DESK_GADGETS, PAINKILLERS.id]) await give(player, id, 5);
    await give(player, WATCH.id, 1);
    const start = await saved(player);
    for (const id of [old.id, DESK_GADGETS, PAINKILLERS.id]) {
      assert.equal((await act(player, "sellItem", id)).message.key, "err.sellSpare");
      assert.equal((await act(player, "upgradeGear", id)).ok, false);
    }
    assert.equal((await act(player, "consumeItem", WATCH.id)).message.key, "err.sellInstead");
    assert.equal((await act(player, "equipItem", WATCH.id)).message.key, "err.useInstead");
    for (const id of [STAPLER, 424242, -1, "7", null]) {
      assert.equal((await act(player, "sellItem", id)).ok, false);
      assert.equal((await act(player, "upgradeGear", id)).ok, false);
    }
    assert.deepEqual(await saved(player), start);
  });

  test("an upgrade counts in a fight", async () => {
    // Every hit does STR minus half of the boss's DEF, give or take a few points.
    const best = async (upgrades) => {
      const player = await newPlayer({ boss_wins: { 10: 1 }, equipped_weapon_id: bySlug("labor-law").id });
      await give(player, bySlug("labor-law").id, 1, { upgrades });
      const { fight } = await act(player, "fightBoss", 1);
      return Math.max(...fight.turns.filter(({ actor }) => actor === "player").map(({ damage }) => damage));
    };
    const plain = Math.max(...(await times(4, () => best(0))));
    const upgraded = Math.max(...(await times(4, () => best(3))));
    assert.ok(plain > 220 && plain < 235 && upgraded > 285 && upgraded < 301, `${plain} and ${upgraded}`);
  });

  test("Kopi Luwak counts as two of the five drinks", async () => {
    for (let round = 0; round < 3; round += 1) {
      const player = await newPlayer({ energy: 0, energy_max: 900 });
      await give(player, KOPI.id, 9);
      await give(player, COFFEE, 9);
      const start = await saved(player);
      const results = await times(12, (index) => act(player, "consumeItem", index % 2 ? COFFEE : KOPI.id));
      const end = await saved(player);
      const used = 9 - end.items[COFFEE] + 2 * (9 - end.items[KOPI.id]);
      assert.equal(end.profile.drinks_today, used);
      assert.ok(used <= 5, `${used} drinks`);
      assertNothingLost(start, end, results);
    }
    const player = await newPlayer({ drinks_today: 4, drinks_day: "2999-01-01" });
    await give(player, KOPI.id, 1);
    assert.equal((await act(player, "consumeItem", KOPI.id)).message.key, "err.drinksLeft");
    assert.equal((await act(player, "buyItem", KOPI.id)).message.key, "err.itemMissing");
  });

  test("Painkillers are sold after Floor 5, heal a share, and do nothing in a lockout", async () => {
    const hurt = { cash: 1000, life: 10, life_max: 200 };
    const early = await newPlayer({ ...hurt, floor_unlocked: 5, boss_wins: { 4: 1 } });
    assert.equal((await act(early, "buyItem", PAINKILLERS.id)).message.key, "err.gearFloor");
    const player = await newPlayer({ ...hurt, boss_wins: { 5: 1 } });
    for (let bought = 0; bought < 2; bought += 1) {
      assert.equal((await act(player, "buyItem", PAINKILLERS.id)).effects.cash, -200);
    }
    for (const lockout of ["hospital_until", "jail_until"]) {
      const until = new Date(Date.now() + 60_000).toISOString();
      check(await admin.from("profiles").update({ [lockout]: until }).eq("id", player.id));
      const start = await saved(player);
      assert.match((await act(player, "consumeItem", PAINKILLERS.id)).message.key, /^err\.(hospital|jail)$/);
      assert.deepEqual(await saved(player), start);
      check(await admin.from("profiles").update({ [lockout]: null }).eq("id", player.id));
    }
    assert.equal((await act(player, "consumeItem", PAINKILLERS.id)).effects.life, 80);
    assert.equal((await saved(player)).items[PAINKILLERS.id], 1);
  });

  test("the hamper fills Happy and gives back half of Mental Health", async () => {
    const player = await newPlayer({ happy: 5, life: 10, life_max: 200 });
    await give(player, HAMPER.id, 1);
    await act(player, "consumeItem", HAMPER.id);
    const { profile } = await saved(player);
    assert.deepEqual([profile.happy, profile.life], [profile.happy_max, 110]);
  });

  test("an item the server has no text for stays out of the game", async () => {
    const id = 990;
    const row = { id, slug: "from-the-future", name: "Future Item", name_zh: "未来", kind: "perk", price: 0, description: "" };
    check(await admin.from("items").upsert(row));
    try {
      const player = await newPlayer();
      await give(player, id, 1);
      for (const name of ["buyItem", "consumeItem", "sellItem"]) {
        assert.equal((await act(player, name, id)).message.key, "err.itemMissing");
      }
      const page = await fetch(`${APP}/`, { headers: { Cookie: player.cookie } });
      assert.doesNotMatch(await page.text(), /Future Item/);
    } finally {
      await admin.from("player_inventory").delete().eq("item_id", id);
      await admin.from("items").delete().eq("id", id);
    }
  });
});

describe("achievements", { concurrency: false }, () => {
  /** A player who has earned nothing, with every memo counted. */
  const fresh = (changes = {}) => newPlayer({ achievements: {}, counts: {}, event: {}, ...changes });
  const earnedIn = (results) =>
    results.flatMap(({ rewards }) => rewards?.earned.map(({ id }) => id) ?? []);
  const paidIn = (results) => results.reduce((sum, { rewards }) => sum + (rewards?.cash ?? 0), 0);
  /** What the saved dates say was paid. */
  const worth = ({ profile }) =>
    Object.entries(profile.achievements).reduce((sum, [id, dates]) => {
      const { rarity } = ACHIEVEMENTS.find((known) => known.id === id);
      return sum + dates.reduce((all, _, border) => all + CASH[rarity ?? ["bronze", "silver", "gold"][border]], 0);
    }, 0);

  /** Every achievement was paid once, and nothing else changed the cash. */
  function assertPaidOnce(start, end, results) {
    const paid = paidIn(results);
    assert.equal(end.profile.cash, start.profile.cash + total(results, "cash") + paid, "cash");
    assert.equal(worth(end) - worth(start), paid, "dates");
    assert.equal(end.logs - start.logs, results.filter(({ ok }) => ok).length, "memos");
  }

  async function writeMemos(player, memos) {
    for (let at = 0; at < memos.length; at += 1000) {
      const rows = memos.slice(at, at + 1000).map((memo) => ({
        user_id: player.id,
        kind: "test",
        created_at: "2026-12-30T12:00:00+08:00",
        ...(typeof memo === "string" ? { message: memo } : memo),
      }));
      check(await admin.from("action_logs").insert(rows));
    }
  }

  test("20 parallel actions reach one goal and are paid once", async () => {
    for (let round = 0; round < 8; round += 1) {
      const player = await fresh({ counts: { slack: 74 }, nerve: 50, nerve_max: 50 });
      const start = await saved(player);
      const results = await times(20, () => act(player, "commitCrime", "poop-break"));
      const end = await saved(player);
      assertPaidOnce(start, end, results);
      assert.deepEqual(earnedIn(results).filter((id) => id === "snake"), ["snake"]);
      assert.equal(end.profile.achievements.snake.length, 1);
      const won = results.filter(({ ok, success }) => ok && success).length;
      assert.equal(end.profile.counts.slack, 74 + won);
    }
  });

  test("different actions that earn different ones each pay once", async () => {
    for (let round = 0; round < 6; round += 1) {
      const player = await fresh({
        ...{ strength: 109, defense: 99, speed: 100, dexterity: 100, floor_unlocked: 1 },
        ...{ energy: 100, cash: 200, counts: { breaks: 9, drinks: 29 }, level: 4, xp: 40 * 4 * 3 },
      });
      check(await admin.from("player_inventory").insert({ user_id: player.id, item_id: COFFEE, quantity: 1 }));
      const start = await saved(player);
      const calls = [
        ["takeBathroomBreak"], ["takeBathroomBreak"], ["consumeItem", COFFEE], ["consumeItem", COFFEE],
        ["trainStat", "defense", 1], ["fightBoss", 1], ["fightBoss", 1],
      ];
      const results = await Promise.all(calls.map((call) => act(player, ...call)));
      const end = await saved(player);
      assertPaidOnce(start, end, results);
      const expected = ["five-minutes", "kopi", "tabs", "toilet"];
      assert.deepEqual(earnedIn(results).sort(), expected);
      assert.deepEqual(Object.keys(end.profile.achievements).sort(), expected);
    }
  });

  test("past play is credited once, however many actions ask for it together", async () => {
    const memo = (key, rest) => JSON.stringify({ key, ...rest });
    const drink = memo("log.item.use", { params: { item: "Iced Americano" }, refs: { item: "item.iced-americano.name" } });
    const memos = [
      ...Array.from({ length: 2000 }, (_, n) =>
        memo("crime.poop-break.success", { more: [{ key: "log.crime.gain", params: { cash: 6 + (n % 8), xp: 4 } }] })),
      ...Array.from({ length: 1500 }, (_, n) => `Pretend Busy succeeded (88%). +$${n}, +8 XP.`),
      ...Array.from({ length: 160 }, () => memo("log.breakTaken")),
      ...Array.from({ length: 1200 }, (_, n) => memo("log.boss.win", { params: { boss: "x", cash: n, xp: 1 } })),
      ...Array.from({ length: 35 }, () => drink),
      memo("log.boss.lose"),
      { message: memo("crime.sneak-out.success"), created_at: "2026-12-30T17:55:00+08:00" },
      "Something no version of the game wrote",
    ];
    const boss_wins = Object.fromEntries(BOSSES.slice(0, 6).map(({ floor }) => [floor, 200]));
    for (let round = 0; round < 3; round += 1) {
      const player = await fresh({ counts: null, ...atLevel(12), boss_wins, floor_unlocked: 7, cash: 500 });
      await writeMemos(player, memos);
      const start = await saved(player);
      const results = await times(12, (index) =>
        index % 3 === 0 ? act(player, "takeBathroomBreak") : act(player, "buyItem", index % 3 === 1 ? COFFEE : DESK_GADGETS),
      );
      const end = await saved(player);
      // The first 1,000 memos are all that an API request may read.
      const logs = async () => (await admin.from("action_logs").select("*", { count: "exact", head: true }).eq("user_id", player.id)).count;
      assert.equal(await logs(), memos.length + results.filter(({ ok }) => ok).length);
      assertPaidOnce({ ...start, logs: 0 }, { ...end, logs: results.filter(({ ok }) => ok).length }, results);
      assert.deepEqual(Object.fromEntries(Object.entries(end.profile.achievements).map(([id, dates]) => [id, dates.length])), {
        ...{ snake: 2, toilet: 2, squatter: 2, kopi: 1, chair: 1 },
        ...{ confirmed: 1, "five-minutes": 1, barely: 1, rm12: 1, panadol: 1, lrt: 1 },
      });
      assert.equal(paidIn(results), 3 * 1100 + 200 + 100 + 100 + 200 + 500 + 200 + 500);
      const credited = results.filter(({ rewards }) => rewards);
      assert.equal(credited.length, 1);
      assert.equal(credited[0].rewards.past, true);
      assert.deepEqual(notes(credited[0], "log.achievements").map(({ params }) => params), [
        { n: 11, cash: credited[0].rewards.cash },
      ]);
      const { counts } = end.profile;
      assert.deepEqual([counts.slack, counts.wins, counts.drinks], [3501, 1200, 35]);
      assert.equal(counts.breaks, 160 + results.filter(({ message }) => message.key === "log.breakTaken").length);
    }
  });

  test("a server from before achievements keeps them, and its memos are counted later", async () => {
    const achievements = { toilet: ["2027-01-01T00:00:00.000Z"] };
    const player = await fresh({ achievements, counts: { breaks: 149 }, showcase: ["toilet"] });
    await writeMemos(player, Array.from({ length: 149 }, () => JSON.stringify({ key: "log.breakTaken" })));
    const { version } = (await saved(player)).profile;
    const old = { p_user: player.id, p_version: version, p_profile: { xp_curve: 2, cash: 70 }, p_items: [] };
    const p_message = JSON.stringify({ key: "log.breakTaken" });
    assert.equal(check(await admin.rpc("commit_action", { ...old, p_kind: "break", p_message })), true);
    const { profile } = await saved(player);
    assert.deepEqual([profile.achievements, profile.counts, profile.showcase], [achievements, null, ["toilet"]]);

    const start = await saved(player);
    const results = await times(5, () => act(player, "buyItem", COFFEE));
    const end = await saved(player);
    assertPaidOnce(start, end, results);
    assert.equal(end.profile.counts.breaks, 150);
    assert.equal(end.profile.achievements.toilet.length, 2);
  });

  describe("with an older save function", { concurrency: false }, () => {
    /** upgrade.sql of the last release without achievements. */
    const older = execFileSync("git", ["show", "3ea4d61:supabase/upgrade.sql"], { encoding: "utf8" });
    const signature = "public.commit_action(uuid, bigint, jsonb, jsonb, text, text, jsonb, jsonb)";
    /** Waits until the API knows whether the save with achievements is there. */
    async function apiSees(there) {
      const nobody = { p_user: randomUUID(), p_version: 1, p_profile: {}, p_items: [], p_kind: "", p_message: "" };
      for (let tries = 0; tries < 100; tries += 1) {
        const { error } = await admin.rpc("commit_action", { ...nobody, p_achievements: {}, p_counts: {} });
        if (there ? !error : error?.code === "PGRST202") return;
        await sleep(100);
      }
      assert.fail("The API did not notice the change.");
    }
    after(async () => {
      runSql(UPGRADE);
      await apiSees(true);
    });

    test("an older upgrade.sql run after this one pays nothing twice", async () => {
      runSql(older);
      await apiSees(true);
      for (const counts of [{ slack: 74 }, null]) {
        const player = await fresh({ counts, cash: 20_000, nerve: 50, nerve_max: 50 });
        if (!counts) await writeMemos(player, Array.from({ length: 74 }, () => JSON.stringify({ key: "crime.poop-break.success" })));
        const start = await saved(player);
        const results = await times(12, () => act(player, "commitCrime", "poop-break"));
        for (let more = 0; more < 8; more += 1) results.push(await act(player, "commitCrime", "poop-break"));
        const end = await saved(player);
        assertPaidOnce(start, end, results);
        assert.deepEqual(earnedIn(results).sort(), ["epf", "snake"]);
        assert.deepEqual(Object.keys(end.profile.achievements).sort(), ["epf", "snake"]);
      }
    });

    test("with only an older one, nothing is saved or paid", async () => {
      runSql(`${older}\ndrop function ${signature};\nnotify pgrst, 'reload schema';`);
      await apiSees(false);
      const player = await fresh({ cash: 20_000, counts: { breaks: 9 } });
      const start = await saved(player);
      const results = await times(5, () => act(player, "takeBathroomBreak"));
      results.push(await act(player, "buyItem", COFFEE));
      for (const { ok, message, rewards } of results) {
        assert.deepEqual([ok, message.key, rewards], [false, "err.databaseOutdated", undefined]);
      }
      assert.deepEqual(await saved(player), start);

      runSql(UPGRADE);
      await apiSees(true);
      const again = await times(5, () => act(player, "takeBathroomBreak"));
      assertPaidOnce(start, await saved(player), again);
      assert.deepEqual(earnedIn(again).sort(), ["epf", "toilet"]);
    });
  });

  test("reward cash does not earn the next one until another action", async () => {
    const player = await fresh({ cash: 9_990, counts: { breaks: 9 } });
    const first = await act(player, "takeBathroomBreak");
    assert.deepEqual(earnedIn([first]), ["toilet"]);
    assert.equal((await saved(player)).profile.cash, 10_090);
    const second = await act(player, "trainStat", "speed", 1);
    assert.deepEqual(earnedIn([second]), ["epf"]);
    assert.equal(second.rewards.past, false);
  });

  test("secrets: the last $25, a stapler for the CEO, and the third upgrade", async () => {
    const strong = { strength: 90_000, defense: 90_000, speed: 9_000, dexterity: 9_000 };
    const broke = await fresh({ cash: 40 });
    assert.deepEqual(earnedIn([await act(broke, "buyItem", COFFEE)]), ["maggi"]);

    const equipped_weapon_id = STAPLER;
    const ceo = await fresh({ ...strong, energy: 200, energy_max: 200, floor_unlocked: 10, equipped_weapon_id });
    const row = { user_id: ceo.id, item_id: STAPLER, quantity: 2, upgrades: 2 };
    check(await admin.from("player_inventory").insert(row));
    const win = await act(ceo, "fightBoss", 10);
    assert.equal(win.success, true);
    assert.ok(earnedIn([win]).includes("stapler"));
    assert.ok(earnedIn([win]).includes("board"));
    const upgrades = await times(5, () => act(ceo, "upgradeGear", STAPLER));
    assert.deepEqual(earnedIn(upgrades).filter((id) => id !== "epf"), ["final"]);
  });

  test("only earned achievements go on the desk, up to five", async () => {
    const ids = ACHIEVEMENTS.slice(0, 7).map(({ id }) => id);
    const achievements = Object.fromEntries(ids.map((id) => [id, ["2027-01-01T00:00:00.000Z"]]));
    const player = await fresh({ achievements });
    const five = ids.slice(0, SHOWCASE_SIZE);
    assert.equal((await act(player, "chooseShowcase", five)).ok, true);
    const start = await saved(player);
    assert.deepEqual(start.profile.showcase, five);
    for (const args of [
      [ids.slice(0, 6)], [["stapler"]], [[ids[0], ids[0]]], [["made-up"]], [["__proto__"]], [[null]], [[[ids[0]]]],
      [[{ id: ids[0] }]], [ids[0]], [{ 0: ids[0], length: 1 }], [null], ["$undefined"], [7], [],
    ]) {
      const result = await act(player, "chooseShowcase", ...args);
      assert.deepEqual([result.ok, result.message.key], [false, "err.showcase"], JSON.stringify(args));
    }
    assert.deepEqual(await saved(player), start);
    assert.equal((await act(player, "chooseShowcase", [])).ok, true);
    assert.deepEqual((await saved(player)).profile.showcase, []);

    const { error } = await player.client.from("profiles").update({ showcase: ["stapler"] }).eq("id", player.id);
    assert.equal(error?.code, "42501");
  });

  test("choosing while playing loses neither", async () => {
    for (let round = 0; round < 5; round += 1) {
      const achievements = { toilet: ["2027-01-01T00:00:00.000Z"], epf: ["2027-01-01T00:00:00.000Z"] };
      const player = await fresh({ achievements, cash: 1_000, counts: { slack: 74 } });
      const start = await saved(player);
      const picks = [["toilet"], ["epf"], ["epf", "toilet"]];
      const [plays, chosen] = await Promise.all([
        times(6, (index) => (index % 2 ? act(player, "buyItem", COFFEE) : act(player, "commitCrime", "poop-break"))),
        times(3, (index) => act(player, "chooseShowcase", picks[index])),
      ]);
      const end = await saved(player);
      assert.ok(chosen.every(({ ok }) => ok));
      assert.ok(picks.some((ids) => ids.join() === end.profile.showcase.join()));
      assertPaidOnce(start, end, plays);
    }
  });
});

describe("events", { concurrency: false }, () => {
  const MINUTE = 60_000;
  const HOUR = 60 * MINUTE;
  const id = (slug) => ITEMS.find((item) => item.slug === slug).id;
  const clock = join(tmpdir(), `clock-${process.pid}`);
  let app;
  let server;

  /** A second copy of the app, whose clock these tests can move. */
  before(async () => {
    const probe = createServer().listen(0);
    await new Promise((resolve) => probe.once("listening", resolve));
    const { port } = probe.address();
    await new Promise((resolve) => probe.close(resolve));
    writeFileSync(clock, "0");
    const preload = new URL("./clock.mjs", import.meta.url).href;
    server = spawn("node_modules/.bin/next", ["start", "-p", port], {
      env: { ...process.env, NODE_OPTIONS: `--import ${preload}`, TEST_CLOCK: clock },
      stdio: ["ignore", "ignore", "inherit"],
    });
    app = `http://localhost:${port}`;
    for (let tries = 0; ; tries += 1) {
      const up = await fetch(`${app}/login`).catch(() => null);
      if (up?.ok) break;
      assert.ok(tries < 120, "the second server did not start");
      await sleep(250);
    }
  });
  after(() => server?.kill());

  /** Moves the clock of that server. Its time then runs on from there. */
  async function moveTo(time) {
    writeFileSync(clock, String(time - Date.now()));
    await sleep(60);
  }

  /** Beats every boss with ease, and stays signed in whatever the clock says. */
  async function guest(changes = {}, owned = {}) {
    const player = await newPlayer({
      level: 99,
      ...{ strength: 9000, defense: 9000, speed: 9000, dexterity: 9000 },
      ...{ energy: 1000, energy_max: 1000 },
      floor_unlocked: 10,
      boss_wins: Object.fromEntries(BOSSES.map(({ floor }) => [floor, 1])),
      event: {},
      ...changes,
    });
    const expiry = new Date("2099-01-01T00:00:00Z");
    const session = {
      ...player.session,
      access_token: await signed(player.id, expiry),
      expires_at: expiry.getTime() / 1000,
    };
    const rows = Object.entries(owned).map(([slug, quantity]) => ({
      user_id: player.id,
      item_id: id(slug),
      quantity,
    }));
    if (rows.length) check(await admin.from("player_inventory").insert(rows));
    return { ...player, app, cookie: cookieFor(session) };
  }

  const wins = (player) => Promise.all(BOSSES.map(({ floor }) => act(player, "fightBoss", floor)));
  /** An event in progress: `got` so far, and wins since the last one. */
  const tally = (from, day, got = {}, misses = {}, today = got) => ({ from, day, today, got, misses });
  const page = async (player) =>
    (await fetch(`${app}/`, { headers: { Cookie: player.cookie } })).text();

  test("an event starts at 12:00 AM on its first day and ends after its last", async () => {
    const first = dayStart("2027-02-05");
    const over = dayEnd("2027-02-12");
    const love = "Valentine";
    for (const [time, on] of [
      [first - 12 * HOUR, null],
      [first - 30_000, null],
      [first + 500, "2027-02-05"],
      [over - 30_000, "2027-02-05"],
      [over + 500, "2027-02-13"],
    ]) {
      const player = await guest({ event: {} });
      await moveTo(time);
      const html = await page(player);
      assert.equal(html.includes("Lunar New Year"), on === "2027-02-05", `${time}`);
      assert.equal(html.includes(love), on === "2027-02-13", `${time}`);
      const result = await act(player, "fightBoss", 1);
      assert.equal(result.success, true);
      assert.equal((await saved(player)).profile.event.from ?? null, on, `${time}`);
    }
  });

  test("10 wins sent together bring one lanyard, and its bonus is told and saved", async () => {
    await moveTo(dayStart("2027-08-28") + HOUR);
    const player = await guest();
    const start = await saved(player);
    const results = await wins(player);
    const end = await saved(player);
    assert.ok(results.filter(({ success }) => success).length > 1);
    assert.equal(end.items[id("flag-lanyard")], 1);
    assert.equal(end.profile.event.got["flag-lanyard"], 1);
    assertNothingLost(start, end, results);

    await moveTo(dayStart("2027-08-29") + 12 * HOUR);
    const next = await act(player, "fightBoss", 10);
    const bonus = notes(next, "log.loot.cash").find(({ refs }) => refs?.loot === "item.flag-lanyard.name");
    assert.equal(bonus.params.cash, Math.floor(next.message.params.cash / 10));
  });

  test("wins sent together bring a guaranteed drop once", async () => {
    for (const [slug, from, misses] of [
      ["auntie-shield", "2027-02-05", 14],
      ["bouquet", "2027-02-13", 7],
      ["weekend-pass", "2027-08-28", 9],
    ]) {
      await moveTo(dayStart(from) + HOUR);
      const player = await guest({ event: tally(from, from, {}, { [slug]: misses }) });
      const start = await saved(player);
      const results = await wins(player);
      const end = await saved(player);
      assert.equal(end.items[id(slug)], 1, slug);
      assert.equal(end.profile.event.got[slug], 1, slug);
      assertNothingLost(start, end, results);
    }
  });

  test("wins sent together never pass a daily limit, which starts again at 12:00 AM", async () => {
    const day = "2027-12-20";
    const mug = "santa-mug";
    await moveTo(dayEnd(day) - 5 * MINUTE);
    const player = await guest({ event: tally("2027-12-18", day, { [mug]: 9 }) });
    for (let round = 0; round < 3; round += 1) {
      await wins(player);
      check(await admin.from("profiles").update({ boss_ready_at: {}, life: 9000, life_max: 9000 }).eq("id", player.id));
    }
    assert.equal((await saved(player)).profile.event.got[mug], 10);

    await moveTo(dayEnd(day) + 500);
    await wins(player);
    const { profile } = await saved(player);
    assert.equal(profile.event.day, "2027-12-21");
    assert.equal(profile.event.got[mug], 10 + (profile.event.today[mug] ?? 0));
  });

  test("Slack Off jobs sent together find one memo, which fills Audacity once", async () => {
    await moveTo(dayStart("2027-04-01") + HOUR);
    const player = await guest({ nerve: 113, nerve_max: 113 });
    const start = await saved(player);
    const results = await times(10, () => act(player, "commitCrime", "poop-break"));
    const end = await saved(player);
    assert.ok(results.some(({ success }) => success));
    assert.equal(end.items[id("salary-memo")], 1);
    assertNothingLost(start, end, results);

    const used = await times(5, () => act(player, "consumeItem", id("salary-memo")));
    assert.equal(used.filter(({ ok }) => ok).length, 1);
    const { profile } = await saved(player);
    assert.equal(profile.nerve, 113);
    const { left } = profile.boosts.nerve;
    await act(player, "commitCrime", "poop-break");
    const next = (await saved(player)).profile;
    assert.equal(next.nerve, 113);
    assert.ok(next.boosts.nerve.left < left);

    await moveTo(dayStart("2027-04-01") + 3 * HOUR);
    await act(player, "commitCrime", "poop-break");
    assert.ok((await saved(player)).profile.nerve < 113);
  });

  test("the pass is used once and fills Energy twice as fast", async () => {
    const time = dayStart("2027-08-30") + HOUR;
    await moveTo(time);
    const at = new Date(time).toISOString();
    const empty = { energy: 0, energy_updated_at: at };
    const [player, plain] = [await guest(empty, { "weekend-pass": 1 }), await guest(empty)];
    const used = await times(5, () => act(player, "consumeItem", id("weekend-pass")));
    assert.equal(used.filter(({ ok }) => ok).length, 1);
    await moveTo(time + 5 * HOUR);
    for (const one of [player, plain]) await act(one, "takeBathroomBreak");
    const [fast, slow] = [(await saved(player)).profile.energy, (await saved(plain)).profile.energy];
    assert.ok(Math.abs(fast - 2 * slow) <= 2 && slow > 0, `${fast} and ${slow}`);
  });

  test("a mug is thrown in each fight, and one stays after the event", async () => {
    await moveTo(dayStart("2027-12-31") + HOUR);
    const event = tally("2027-12-18", "2027-12-31", { "santa-mug": 10 });
    const player = await guest({ event }, { "santa-mug": 3 });
    const results = await wins(player);
    const thrown = results.filter(({ fight }) => fight).length;
    assert.ok(thrown > 3);
    assert.equal((await saved(player)).items[id("santa-mug")], 0);

    const other = await guest({ event }, { "santa-mug": 7 });
    await moveTo(dayEnd("2027-12-31") + 500);
    for (const one of [player, other]) {
      await times(3, () => act(one, "takeBathroomBreak"));
      assert.equal((await saved(one)).items[id("santa-mug")], 1);
      await act(one, "fightBoss", 1);
      assert.equal((await saved(one)).items[id("santa-mug")], 1);
    }
  });

  test("a bouquet can be worn until the event ends, then the best weapon takes over", async () => {
    await moveTo(dayStart("2027-02-15") + HOUR);
    const player = await guest({}, { bouquet: 1, "broken-stapler": 1, "labor-law": 1 });
    assert.equal((await act(player, "equipItem", id("bouquet"))).ok, true);
    assert.equal((await saved(player)).profile.equipped_weapon_id, id("bouquet"));

    await moveTo(dayEnd("2027-02-15") + 500);
    const results = await times(4, () => act(player, "trainStat", "strength", 1));
    const end = await saved(player);
    assert.equal(end.items[id("bouquet")], 0);
    assert.equal(end.profile.equipped_weapon_id, id("labor-law"));
    assert.equal(results.flatMap((result) => notes(result, "log.event.over")).length, 1);
    assert.equal((await act(player, "equipItem", id("bouquet"))).ok, false);
  });

  test("event items cannot be bought, and what is not for sale stays", async () => {
    await moveTo(dayStart("2027-02-06"));
    const slugs = ITEMS.filter(({ id: item }) => item >= 33).map(({ slug }) => slug);
    const player = await guest({ cash: 999_999 }, Object.fromEntries(slugs.map((slug) => [slug, 1])));
    const start = await saved(player);
    for (const slug of slugs) {
      assert.equal((await act(player, "buyItem", id(slug))).ok, false, slug);
      const { ok } = await act(player, "sellItem", id(slug));
      assert.equal(ok, slug === "rm5-note", slug);
    }
    assert.equal((await act(player, "consumeItem", id("flag-lanyard"))).message.key, "err.keepsake");
    assert.equal((await act(player, "equipItem", id("flag-lanyard"))).ok, false);
    const end = await saved(player);
    assert.equal(end.profile.cash, start.profile.cash + 5);
    assert.deepEqual(end.items[id("auntie-shield")], 1);
  });
});

describe("saving", () => {
  const save = (client, player, changes = {}) =>
    client.rpc("commit_action", {
      p_user: player.id,
      p_version: 1,
      p_profile: { cash: 999999 },
      p_items: [{ item: COFFEE, delta: 1, dropped: 0 }],
      p_kind: "test",
      p_message: "test",
      ...changes,
    });
  /** What the server from before gear drops sends. */
  const commit = (client, player, changes = {}) =>
    client.rpc("commit_action", {
      p_user: player.id,
      p_version: 1,
      p_profile: { cash: 999999 },
      p_item: COFFEE,
      p_delta: 1,
      p_kind: "test",
      p_message: "test",
      ...changes,
    });

  const saveEarned = (client, player) =>
    save(client, player, { p_achievements: {}, p_counts: {} });

  test("players cannot call commit_action", async () => {
    const player = await newPlayer();
    const start = await saved(player);
    for (const client of [player.client, createClient(API, ANON_KEY, { auth })]) {
      for (const run of [save, commit, saveEarned]) {
        assert.equal((await run(client, player)).error?.code, "42501");
      }
      for (const name of ["record_beaten_floors", "group_memos"]) {
        const { error } = await client.rpc(name, { p_user: player.id });
        assert.equal(error?.code, "42501", name);
      }
    }
    assert.deepEqual(await saved(player), start);
  });

  test("a failure in any step saves nothing", async () => {
    const player = await newPlayer();
    const start = await saved(player);
    for (const broken of [
      { p_message: null },
      { p_item: 424242 },
      { p_delta: -1 },
      { p_profile: { cash: -1 } },
    ]) {
      const { error } = await commit(admin, player, broken);
      assert.ok(error, `${JSON.stringify(broken)} should fail`);
      assert.deepEqual(await saved(player), start);
    }
  });

  test("several items are saved together or not at all", async () => {
    const player = await newPlayer({ cash: 5 });
    const start = await saved(player);
    const good = { item: COFFEE, delta: 2, dropped: 1 };
    for (const broken of [
      { item: BUBBLE_TEA, delta: -1 },
      { item: 424242, delta: 1 },
      { item: PILL, delta: 1, dropped: 2 },
      { item: COFFEE, delta: -3 },
    ]) {
      const { error } = await save(admin, player, { p_items: [good, broken] });
      assert.ok(error, `${JSON.stringify(broken)} should fail`);
      assert.deepEqual(await saved(player), start);
    }
    const p_items = [good, { item: BUBBLE_TEA, delta: 1 }, { item: COFFEE, delta: -1 }];
    assert.equal(check(await save(admin, player, { p_items, p_version: 0 })), false);
    assert.deepEqual(await saved(player), start);
    const p_profile = { xp_curve: 2 };
    assert.equal(check(await save(admin, player, { p_items, p_profile })), true);
    const end = await saved(player);
    assert.deepEqual(end.items, { [COFFEE]: 1, [BUBBLE_TEA]: 1 });
    assert.deepEqual(end.dropped, { [COFFEE]: 1, [BUBBLE_TEA]: 0 });
    assert.equal(end.logs, 1);
  });

  test("the server from before gear drops still saves, and its wins are counted", async () => {
    const player = await newPlayer({ xp_curve: 2, boss_wins: { 1: 3 }, drop_misses: { 7: 2 }, floor_unlocked: 2 });
    const nothing = { p_item: null, p_delta: 0 };
    const send = async (changes) =>
      commit(admin, player, { p_version: (await saved(player)).profile.version, ...changes });

    // It beats Floor 2, and knows neither column.
    const p_profile = { xp_curve: 2, floor_unlocked: 3, cash: 9000 };
    assert.equal(check(await send({ ...nothing, p_profile })), true);
    const { profile } = await saved(player);
    assert.deepEqual([profile.boss_wins, profile.drop_misses], [{ 1: 3, 2: 1 }, { 7: 2 }]);

    const start = await saved(player);
    const [locked] = GEAR.filter((item) => item.floor === 3);
    const { error } = await send({ p_profile: { xp_curve: 2 }, p_item: locked.id });
    assert.match(error.message, /Beat the floor/);
    assert.deepEqual(await saved(player), start);

    const [open] = GEAR.filter((item) => item.floor === 2);
    assert.equal(check(await send({ p_profile: { xp_curve: 2 }, p_item: open.id })), true);
    assert.deepEqual((await saved(player)).items, { [open.id]: 1 });
  });

  test("an out of date version saves nothing", async () => {
    const player = await newPlayer({ cash: 300 });
    const start = await saved(player);
    assert.equal(check(await commit(admin, player, { p_version: 0 })), false);
    assert.deepEqual(await saved(player), start);
  });

  test("a server from before the XP curve changed cannot save over a moved player", async () => {
    for (const [xp_curve, allowed] of [[1, true], [2, false]]) {
      const player = await newPlayer({ xp_curve, xp: 6760, level: 13 });
      const start = await saved(player);
      const changes = { p_version: start.profile.version, p_profile: { cash: 1, level: 85 } };
      const { data, error } = await commit(admin, player, { ...changes, p_item: null, p_delta: null });
      if (allowed) {
        assert.equal(data, true);
      } else {
        assert.match(error.message, /Reload the page/);
        assert.deepEqual(await saved(player), start);
      }
    }
  });

  test("loading the page never writes, and still shows regen", async () => {
    const hourAgo = new Date(Date.now() - 3_600_000).toISOString();
    const player = await newPlayer({
      energy: 10,
      energy_updated_at: hourAgo,
      life: 0,
      hospital_until: hourAgo,
      jail_until: hourAgo,
    });
    const start = await saved(player);
    const pages = await times(5, async () => {
      const response = await fetch(`${APP}/`, { headers: { Cookie: player.cookie } });
      assert.equal(response.status, 200);
      return response.text();
    });
    for (const page of pages) {
      assert.match(page, /aria-valuetext="40\/100"/);
      assert.match(page, /aria-valuetext="100\/100"/);
    }
    assert.deepEqual(await saved(player), start);
  });
});

const HOUR_AHEAD = new Date(Date.now() + 3_600_000).toISOString();
/** Every action, with something it accepts. */
const CALLS = {
  commitCrime: ["poop-break"],
  trainStat: ["strength", 1],
  fightBoss: [1],
  buyItem: [COFFEE],
  consumeItem: [DESK_GADGETS],
  escapeLockout: ["hospital", HOUR_AHEAD],
  equipItem: [STAPLER],
  upgradeGear: [STAPLER],
  sellItem: [STAPLER],
  takeBathroomBreak: [],
  chooseShowcase: [["snake"]],
  chooseName: [newName()],
  orderNameCard: [newName()],
};

describe("display names", { concurrency: false }, () => {
  const daysAgo = (days) => new Date(Date.now() - days * 86_400_000).toISOString();
  const page = async (player) =>
    (await fetch(`${APP}/`, { headers: { Cookie: player.cookie } })).text();
  const keys = (results) => results.map(({ ok, message }) => [ok, message.key]);

  test("without a name there is only the name step, and it never shows the old name", async () => {
    const player = await newPlayer({ ...UNNAMED, username: "farah.ahmad", cash: 7654 });
    const html = await page(player);
    assert.match(html, /Your staff pass/);
    assert.doesNotMatch(html, /farah|7,?654|office-nav/);
  });

  test("without a name every action is refused and saves nothing", async () => {
    const player = await newPlayer({ ...UNNAMED, cash: 5000, hospital_until: HOUR_AHEAD });
    const start = await saved(player);
    for (const [name, args] of Object.entries(CALLS).filter(([name]) => name !== "chooseName")) {
      assert.deepEqual(keys([await act(player, name, ...args)]), [[false, "err.nameFirst"]], name);
    }
    assert.deepEqual(await saved(player), start);
  });

  test("a name opens the game, and an existing player keeps everything", async () => {
    const player = await newPlayer({ ...UNNAMED, username: "farah.ahmad", cash: 7654, ...atLevel(9) });
    check(await admin.from("player_inventory").insert({ user_id: player.id, item_id: STAPLER, quantity: 2 }));
    const start = await saved(player);
    const name = newName();
    assert.equal((await act(player, "chooseName", `  ${name.replaceAll(" ", "   ")} `)).ok, true);

    const end = await saved(player);
    const { username, name_key, version } = end.profile;
    assert.deepEqual([username, name_key], [name, nameKey(name)]);
    const before = { ...start.profile, username, name_key, version };
    assert.deepEqual(end, { ...start, profile: before });

    const html = await page(player);
    assert.ok(html.includes(name) && html.includes("7,654"));
    assert.equal((await act(player, "takeBathroomBreak")).ok, true);
    assert.equal((await saved(player)).profile.username, name);
  });

  test("the same name sent by many players at once goes to one of them", async () => {
    for (let round = 0; round < 5; round += 1) {
      const players = await times(12, () => newPlayer(UNNAMED));
      const name = newName();
      const spellings = [name, name.toUpperCase(), name.replaceAll(" ", "_")];
      const results = await Promise.all(
        players.map((player, index) => act(player, "chooseName", spellings[index % 3])),
      );
      assert.equal(results.filter(({ ok }) => ok).length, 1);
      const ends = await Promise.all(players.map(saved));
      for (const [index, { ok, message }] of results.entries()) {
        assert.equal(message.key, ok ? "name.saved" : "name.taken");
        assert.equal(ends[index].profile.name_key, ok ? nameKey(name) : null);
      }
    }
  });

  test("one player sending several names at once gets one", async () => {
    const player = await newPlayer(UNNAMED);
    const names = Array.from({ length: 8 }, newName);
    const results = await Promise.all(names.map((name) => act(player, "chooseName", name)));
    const won = results.findIndex(({ ok }) => ok);
    assert.equal(results.filter(({ ok }) => ok).length, 1);
    for (const result of results.filter(({ ok }) => !ok)) {
      assert.deepEqual(result.message, { key: "name.have" });
    }
    assert.equal((await saved(player)).profile.username, names[won]);
  });

  test("the server refuses what the rules refuse", async () => {
    const player = await newPlayer(UNNAMED);
    const start = await saved(player);
    for (const [name, key] of [
      ["", "name.short"], [null, "name.short"], [["Bob"], "name.short"], [{}, "name.short"],
      ["w".repeat(25), "name.long"], ["farah@gmail.com", "name.email"], ["Bo\u200bb", "name.characters"],
      ["Воb", "name.characters"], ["Admin", "name.staff"], ["sh1t", "name.offensive"],
    ]) {
      assert.deepEqual(keys([await act(player, "chooseName", name)]), [[false, key]], JSON.stringify(name));
    }
    assert.deepEqual(await saved(player), start);
  });

  test("clearing name_key by hand makes the player pick again, free and without a wait", async () => {
    const renamed_at = daysAgo(1);
    const player = await newPlayer({ cash: 300, renamed_at });
    check(await admin.from("profiles").update(UNNAMED).eq("id", player.id));
    assert.match(await page(player), /Your staff pass/);
    assert.deepEqual(keys([await act(player, "orderNameCard", newName())]), [[false, "err.nameFirst"]]);
    assert.equal((await act(player, "chooseName", newName())).ok, true);
    const { profile } = await saved(player);
    assert.deepEqual([profile.cash, Date.parse(profile.renamed_at)], [300, Date.parse(renamed_at)]);
  });

  test("players cannot write their name themselves or read anyone else's", async () => {
    const [player, other] = [await newPlayer(), await newPlayer()];
    const { error } = await player.client.from("profiles").update({ name_key: "x" }).eq("id", player.id);
    assert.equal(error?.code, "42501");
    assert.deepEqual(check(await player.client.from("profiles").select("username").eq("id", other.id)), []);
  });
});

describe("the New Name Card", { concurrency: false }, () => {
  const ago = (ms) => new Date(Date.now() - ms).toISOString();
  const WAIT = RENAME_DAYS * 86_400_000;
  const rich = (changes) => newPlayer({ cash: NAME_CARD_PRICE + 1000, ...changes });
  const nameOf = ({ profile }) => [profile.username, profile.name_key];
  /** Paid once with a new name, or not paid at all with the old one. */
  function assertPaidForName(start, end, results, names) {
    const won = results.findIndex(({ ok }) => ok);
    assert.equal(results.filter(({ ok }) => ok).length, won < 0 ? 0 : 1);
    if (won < 0) return assert.deepEqual(end, start);
    assert.deepEqual(nameOf(end), [names[won], nameKey(names[won])]);
    assert.equal(end.profile.cash, start.profile.cash - NAME_CARD_PRICE);
    assert.ok(Math.abs(Date.parse(end.profile.renamed_at) - Date.now()) < 10_000);
    assert.equal(end.logs, start.logs + 1);
    assert.deepEqual(end.items, start.items);
  }

  test("20 parallel orders pay once and rename once", async () => {
    for (let round = 0; round < 5; round += 1) {
      const player = await rich({ cash: 5 * NAME_CARD_PRICE });
      const start = await saved(player);
      const names = Array.from({ length: 20 }, newName);
      const results = await Promise.all(names.map((name) => act(player, "orderNameCard", name)));
      const refused = results.filter(({ ok }) => !ok).map(({ message }) => message.key);
      assert.equal(refused.length, 19);
      for (const key of refused) assert.ok(["name.wait", "err.busy"].includes(key), key);
      assertPaidForName(start, await saved(player), results, names);
    }
  });

  test("players who order the same name together: one gets it, the others keep their cash", async () => {
    for (let round = 0; round < 5; round += 1) {
      const players = await times(10, () => rich());
      const newcomers = await times(2, () => newPlayer(UNNAMED));
      const starts = await Promise.all(players.map(saved));
      const name = newName();
      const results = await Promise.all([
        ...players.map((player) => act(player, "orderNameCard", name)),
        ...newcomers.map((player) => act(player, "chooseName", name)),
      ]);
      assert.equal(results.filter(({ ok }) => ok).length, 1);
      for (const { ok, message } of results) if (!ok) assert.deepEqual(message, { key: "name.taken" });
      for (const [index, player] of players.entries()) {
        assertPaidForName(starts[index], await saved(player), [results[index]], [name]);
      }
    }
  });

  test("an order sent together with actions loses nothing", async () => {
    for (let round = 0; round < 8; round += 1) {
      const player = await rich();
      const start = await saved(player);
      const name = newName();
      const results = await Promise.all([
        act(player, "orderNameCard", name),
        act(player, "takeBathroomBreak"),
        act(player, "buyItem", COFFEE),
        act(player, "trainStat", "speed", 1),
      ]);
      const end = await saved(player);
      assert.ok(results.every(({ ok }) => ok));
      assert.equal(results[0].effects.cash, -NAME_CARD_PRICE);
      assert.deepEqual(nameOf(end), [name, nameKey(name)]);
      assertNothingLost(start, end, results);
    }
  });

  test("cash for one thing only pays for one", async () => {
    for (let round = 0; round < 8; round += 1) {
      const player = await newPlayer({ cash: NAME_CARD_PRICE });
      const start = await saved(player);
      const name = newName();
      const results = await Promise.all([act(player, "orderNameCard", name), act(player, "buyItem", COFFEE)]);
      const end = await saved(player);
      assert.deepEqual(results.map(({ ok }) => ok).sort(), [false, true]);
      assert.equal(nameOf(end)[0], results[0].ok ? name : start.profile.username);
      assertNothingLost(start, end, results);
    }
  });

  test("whatever is refused costs nothing", async () => {
    const taken = (await saved(await newPlayer())).profile.username;
    const player = await rich();
    const start = await saved(player);
    for (const [name, key] of [
      ["", "name.short"], [null, "name.short"], ["w".repeat(25), "name.long"], ["farah@gmail.com", "name.email"],
      ["Bo\u200bb", "name.characters"], ["Admin", "name.staff"], ["sh1t", "name.offensive"],
      [taken, "name.taken"], [taken.toUpperCase().replaceAll(" ", "_"), "name.taken"],
      [`  ${start.profile.username} `, "name.same"],
    ]) {
      const result = await act(player, "orderNameCard", name);
      assert.deepEqual([result.ok, result.message.key], [false, key], JSON.stringify(name));
      assert.deepEqual(await saved(player), start, key);
    }
    const poor = await newPlayer({ cash: NAME_CARD_PRICE - 1 });
    const before = await saved(poor);
    assert.equal((await act(poor, "orderNameCard", newName())).message.key, "err.cash");
    assert.deepEqual(await saved(poor), before);
  });

  test("the wait counts from the last card, and the old name is free again", async () => {
    const early = await rich({ renamed_at: ago(WAIT - 60_000) });
    const start = await saved(early);
    assert.deepEqual((await act(early, "orderNameCard", newName())).message, { key: "name.wait", params: { days: RENAME_DAYS } });
    assert.deepEqual(await saved(early), start);

    const player = await rich({ cash: 2 * NAME_CARD_PRICE, renamed_at: ago(WAIT + 1000) });
    const [old] = nameOf(await saved(player));
    // Only the capitals change, so the player's own name is not "taken".
    assert.equal((await act(player, "orderNameCard", old.toUpperCase())).ok, true);
    check(await admin.from("profiles").update({ renamed_at: null }).eq("id", player.id));
    assert.equal((await act(player, "orderNameCard", newName())).ok, true);
    assert.equal((await act(await newPlayer(UNNAMED), "chooseName", old)).ok, true);
    assert.equal((await saved(player)).profile.cash, 0);
  });

  test("the first name does not start the wait", async () => {
    const player = await rich(UNNAMED);
    assert.equal((await act(player, "chooseName", newName())).ok, true);
    assert.equal((await saved(player)).profile.renamed_at, null);
    assert.equal((await act(player, "orderNameCard", newName())).ok, true);
  });

  test("cash achievements: held before paying counts, and what is left can be the last $25", async () => {
    const player = await newPlayer({ cash: 100_000, achievements: {}, counts: {}, event: {} });
    const result = await act(player, "orderNameCard", newName());
    assert.deepEqual(result.rewards.earned.map(({ id }) => id).sort(), ["epf", "klcc"]);
    assert.equal(result.effects.cash, -NAME_CARD_PRICE);
    const { profile } = await saved(player);
    assert.equal(profile.cash, 100_000 - NAME_CARD_PRICE + CASH.rare + CASH.legendary);
    assert.deepEqual(Object.keys(profile.achievements).sort(), ["epf", "klcc"]);
    const again = await act(player, "takeBathroomBreak");
    assert.equal(again.rewards, undefined);

    const broke = await newPlayer({ cash: NAME_CARD_PRICE + 24, achievements: { epf: [ago(0)] }, counts: {}, event: {} });
    assert.deepEqual((await act(broke, "orderNameCard", newName())).rewards.earned.map(({ id }) => id), ["maggi"]);
  });

  test("a database that cannot save the name charges nothing", async () => {
    const apiSees = async (there) => {
      const nobody = { p_user: randomUUID(), p_version: 1, p_profile: {}, p_items: [], p_kind: "", p_message: "" };
      for (let tries = 0; tries < 100; tries += 1) {
        const { error } = await admin.rpc("commit_rename", { ...nobody, p_achievements: {}, p_counts: {} });
        if (there ? !error : error?.code === "PGRST202") return;
        await sleep(100);
      }
      assert.fail("The API did not notice the change.");
    };
    const player = await rich();
    const start = await saved(player);
    try {
      runSql("drop function public.commit_rename; notify pgrst, 'reload schema';");
      await apiSees(false);
      assert.equal((await act(player, "orderNameCard", newName())).message.key, "err.databaseOutdated");
      assert.deepEqual(await saved(player), start);
    } finally {
      runSql(UPGRADE);
      await apiSees(true);
    }
    // An older file put back its own commit_action, which knows nothing about names.
    try {
      runSql(execFileSync("git", ["show", "3ea4d61:supabase/upgrade.sql"], { encoding: "utf8" }));
      const name = newName();
      const result = await act(player, "orderNameCard", name);
      assertPaidForName(start, await saved(player), [result], [name]);
      assert.equal(result.ok, true);
    } finally {
      runSql(UPGRADE);
      await apiSees(true);
    }
  });

  test("players cannot call commit_rename", async () => {
    const player = await rich();
    const args = { p_user: player.id, p_version: 1, p_profile: {}, p_items: [], p_kind: "", p_message: "" };
    const { error } = await player.client.rpc("commit_rename", { ...args, p_achievements: {}, p_counts: {} });
    assert.equal(error?.code, "42501");
  });
});

describe("login check", { concurrency: false }, () => {
  const open = (cookie, path = "/") =>
    fetch(`${APP}${path}`, { redirect: "manual", headers: cookie ? { Cookie: cookie } : {} });
  const goesTo = (response) =>
    response.status === 307 ? new URL(response.headers.get("location"), APP).pathname : null;
  const withToken = (player, access_token) =>
    cookieFor({ ...player.session, access_token });

  const decode = (part) => JSON.parse(Buffer.from(part, "base64url").toString());
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");

  async function assertSignedOut(cookie, label) {
    assert.equal(goesTo(await open(cookie)), "/login", label);
    assert.equal((await open(cookie, "/login")).status, 200, label);
  }

  /** The middleware turns the request away, or the action itself refuses. */
  async function assertRefused(cookie, name, label) {
    const response = await fetch(`${APP}/`, {
      method: "POST",
      redirect: "manual",
      headers: { "Next-Action": actionIds[name], "Content-Type": "text/plain;charset=UTF-8", Cookie: cookie },
      body: JSON.stringify(CALLS[name]),
    });
    if (goesTo(response) === "/login") return;
    assert.match(await response.text(), /"err\.signedOut"/, label);
  }

  test("every action is covered here", () => {
    const names = Object.keys(actionIds).filter((name) => name !== "signOutAction");
    assert.deepEqual(names.sort(), Object.keys(CALLS).sort());
  });

  test("the stack signs with a public key, as the live project does", async () => {
    const { session } = await newPlayer();
    assert.equal(decode(session.access_token.split(".")[0]).alg, "ES256");
  });

  test("a signed-in player sees the game, and the login page sends them to it", async () => {
    const player = await newPlayer();
    assert.equal((await open(player.cookie)).status, 200);
    assert.equal(goesTo(await open(player.cookie, "/login")), "/");
  });

  test("without a session there is only the login page", async () => {
    await assertSignedOut("", "no cookie");
    await assertSignedOut(`${COOKIE}=nonsense`, "broken cookie");
    for (const name of Object.keys(CALLS)) await assertRefused("", name, name);
  });

  test("signing out clears the session", async () => {
    const player = await newPlayer();
    const response = await fetch(`${APP}/`, {
      method: "POST",
      redirect: "manual",
      headers: { "Next-Action": actionIds.signOutAction, "Content-Type": "text/plain;charset=UTF-8", Cookie: player.cookie },
      body: "[]",
    });
    const cookies = response.headers.getSetCookie().filter((cookie) => cookie.startsWith(COOKIE));
    assert.ok(cookies.length > 0);
    for (const cookie of cookies) assert.match(cookie, /Max-Age=0/i);
    const { error } = await player.client.auth.refreshSession(player.session);
    assert.ok(error, "the session can no longer be renewed");
  });

  test("a session about to expire is renewed, and the action still counts", async () => {
    const player = await newPlayer();
    const start = await saved(player);
    const old = cookieFor({ ...player.session, expires_at: Math.floor(Date.now() / 1000) - 60 });
    const page = await open(old);
    assert.equal(page.status, 200);
    const renewed = page.headers.getSetCookie().filter((cookie) => cookie.startsWith(COOKIE));
    assert.ok(renewed.length > 0, "the browser gets the new session");
    const cookie = renewed
      .filter((entry) => !/Max-Age=0/i.test(entry))
      .map((entry) => entry.split(";")[0])
      .join("; ");
    assert.equal((await act({ cookie }, "takeBathroomBreak")).ok, true);
    assert.equal((await saved(player)).logs, start.logs + 1);
  });

  test("an expired token is refused, whatever the cookie says about it", async () => {
    const player = await newPlayer();
    const start = await saved(player);
    const now = Date.now();
    // The same tool, so the only thing wrong with the next one is its age.
    const valid = withToken(player, await signed(player.id, new Date(now + 600_000)));
    assert.equal((await open(valid)).status, 200);
    const expired = withToken(player, await signed(player.id, new Date(now - 60_000)));
    await assertSignedOut(expired, "expired token");
    for (const name of Object.keys(CALLS)) await assertRefused(expired, name, name);

    const gone = { ...player.session, expires_at: Math.floor(now / 1000) - 60, refresh_token: "gone" };
    await assertSignedOut(cookieFor(gone), "cannot be renewed");
    assert.deepEqual(await saved(player), start);
  });

  test("a changed or forged token is refused by every action", async () => {
    const victim = await newPlayer({ cash: 500 });
    const attacker = await newPlayer({ cash: 500 });
    const start = [await saved(victim), await saved(attacker)];
    const [header, payload, signature] = attacker.session.access_token.split(".");
    const asVictim = encode({ ...decode(payload), sub: victim.id });
    const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const forge = (head) => {
      const body = `${encode(head)}.${asVictim}`;
      const own = sign("sha256", Buffer.from(body), { key: privateKey, dsaEncoding: "ieee-p1363" });
      return `${body}.${own.toString("base64url")}`;
    };
    const real = decode(header);
    const hmac = (key) => {
      const body = `${encode({ alg: "HS256", typ: "JWT", kid: real.kid })}.${asVictim}`;
      return `${body}.${createHmac("sha256", key).update(body).digest("base64url")}`;
    };
    const { keys } = await (await fetch(`${API}/auth/v1/.well-known/jwks.json`)).json();
    const tokens = {
      "another player's id": `${header}.${asVictim}.${signature}`,
      "a longer life": `${header}.${encode({ ...decode(payload), exp: 9_999_999_999 })}.${signature}`,
      "someone else's key": forge(real),
      "an unknown key id": forge({ ...real, kid: "made-up" }),
      "no key id": forge({ alg: "ES256", typ: "JWT" }),
      "the wrong algorithm": forge({ ...real, alg: "RS256" }),
      "no algorithm": `${encode({ ...real, alg: "none" })}.${asVictim}.`,
      "the public key as a secret": hmac(JSON.stringify(keys[0])),
      "no signature": `${header}.${asVictim}.`,
      "not a token": "abc",
    };
    for (const [label, token] of Object.entries(tokens)) {
      const cookie = withToken(attacker, token);
      await assertSignedOut(cookie, label);
      for (const name of Object.keys(CALLS)) await assertRefused(cookie, name, `${label}: ${name}`);
    }
    assert.deepEqual([await saved(victim), await saved(attacker)], start);
  });

  test("every action uses the id in the token, not one sent beside it", async () => {
    const ready = { cash: NAME_CARD_PRICE, ...atLevel(5), energy: 100 };
    const victim = await newPlayer(ready);
    const start = await saved(victim);
    for (const [name, args] of Object.entries(CALLS)) {
      const player = await newPlayer({
        ...ready,
        ...(name === "escapeLockout" && { hospital_until: HOUR_AHEAD }),
        ...(name === "chooseName" && UNNAMED),
      });
      const owned = { consumeItem: DESK_GADGETS, equipItem: STAPLER, upgradeGear: STAPLER, sellItem: STAPLER }[name];
      if (owned) {
        const row = { user_id: player.id, item_id: owned, quantity: 2 };
        check(await admin.from("player_inventory").insert(row));
      }
      // The browser can rewrite everything in this cookie except the token.
      const user = { ...player.session.user, id: victim.id };
      const cookie = cookieFor({ ...player.session, user });
      const result = await act({ cookie }, name, ...args, victim.id, { id: victim.id });
      assert.equal(result.ok, true, `${name}: ${result.message.key}`);
      assert.equal((await saved(player)).logs, ["chooseName", "chooseShowcase"].includes(name) ? 0 : 1, name);
      assert.deepEqual(await saved(victim), start, name);
    }
  });

  test("a deleted player is sent to the login page and leaves nothing behind", async () => {
    const player = await newPlayer();
    check(await admin.auth.admin.deleteUser(player.id));
    await assertSignedOut(player.cookie, "deleted");
    for (const [name, args] of Object.entries(CALLS)) {
      const result = await act(player, name, ...args);
      assert.deepEqual([result.ok, result.message.key], [false, "err.noProfile"], name);
    }
    for (const [table, column] of [["profiles", "id"], ["player_inventory", "user_id"], ["action_logs", "user_id"]]) {
      assert.deepEqual(check(await admin.from(table).select(column).eq(column, player.id)), [], table);
    }
  });

  test("a new account without a save file gets one, and is asked for a name", async () => {
    const player = await newPlayer();
    check(await admin.from("profiles").delete().eq("id", player.id));
    assert.equal((await open(player.cookie)).status, 200);
    const { profile } = await saved(player);
    assert.equal(profile.name_key, null);
    assert.equal(player.session.user.email.includes(profile.username), false);
  });
});
