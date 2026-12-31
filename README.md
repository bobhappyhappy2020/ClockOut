# CLOCK OUT (打卡下班)

Satirical pixel-art persistent browser RPG. Next.js App Router, Tailwind, and Supabase.

The click loop (crimes, training, shop, boss fights) runs in Next.js Server Actions. The client never decides cash, bars, XP, inventory, timers, or fight results.

A boss fight is decided and saved before the player sees it. The action returns every turn, and `src/components/fight-modal.tsx` replays them; `src/lib/fight-replay.ts` holds the timing. Skipping, reloading or closing the tab changes nothing. The rounds stay readable from the boss card until the next fight or a reload.

Before changing anything, read the short [rules for every change](AGENTS.md).

## Local setup

1. Create a Supabase project.
2. Copy `.env.example` to `.env.local` and fill in:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (server-only)
3. In the Supabase SQL editor, run `supabase/schema.sql`. That file grants `authenticated` read access and `service_role` write access. New Supabase projects do not grant Data API privileges automatically; without the `service_role` grants, crimes, training, fights, and the shop fail with `permission denied for table profiles`. If an older copy of `schema.sql` was already applied, run `supabase/upgrade.sql` instead.
4. Install and start:

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Missing Supabase env vars show a setup notice instead of crashing.

## Auth

Enable Email and Google under Authentication → Providers.

For Google:

- Create OAuth credentials and paste the client ID/secret into Supabase.
- Authorized redirect URI: `https://YOUR_PROJECT.supabase.co/auth/v1/callback`

Google and email sign-in both return to `/auth/callback` on the site the player started from. In Supabase, under Authentication → URL Configuration:

- Site URL: your production URL. Supabase falls back to it when an address is not on the allow list.
- Redirect URLs: add each address players or testers start from.
  - `http://localhost:3000/auth/callback`
  - `https://your-app.vercel.app/auth/callback`
  - `https://your-app-*-your-team.vercel.app/auth/callback` for Vercel previews

For email confirmation, paste this into Authentication → Email Templates → Confirm signup. It signs the player in on whichever device opens the email. Deploy the app first: versions without `token_hash` support cannot confirm these links.

```html
<h2>Confirm your email</h2>
<p>Click the link below to confirm your email and start playing Clock Out.</p>
<p>点击下面的链接，验证邮箱并开始玩《打卡下班》。</p>
<p><a href="{{ .RedirectTo }}?token_hash={{ .TokenHash }}">Confirm my email / 验证邮箱</a></p>
<p>If you did not sign up, ignore this email. 如果不是你注册的，请忽略这封邮件。</p>
```

Supabase's default template also works, but only signs the player in when the link opens in the browser they signed up in. Elsewhere the email is still confirmed, and the login page asks them to sign in with their password. Free Supabase projects created on or after June 3, 2026 need custom SMTP before they can edit templates.

Same-email accounts: leave Supabase automatic identity linking enabled so Email/Password and Google with the same email resolve to the same `auth.users.id` and the same `profiles` row. The signup trigger uses `ON CONFLICT (id) DO NOTHING`.

`src/app/auth/callback/route.ts` turns the `code` or `token_hash` in the link into a session.

## Security model

- RLS lets a signed-in player **read** their own profile, inventory, and logs, plus the item/boss catalogs.
- Clients cannot insert/update/delete those tables. Cash, bars, inventory, and fight results are not writable from the browser.
- Every page and action checks the login with `verifiedPlayerId` in `src/lib/supabase/session.ts`, then Server Actions write with `SUPABASE_SERVICE_ROLE_KEY`. The player's id only ever comes from that check, never from the request.
- `verifiedPlayerId` checks the token's signature and expiry on our server, without asking Supabase. A player who is banned, or signed out from another device, can therefore keep playing until the token expires: at most the access token lifetime set in Supabase, 1 hour by default. A deleted player cannot, because their save file is gone. It is only fast while the project signs tokens with an asymmetric key such as ES256; with a shared secret it asks Supabase every time.
- `service_role` bypasses RLS but still needs explicit table grants in `schema.sql`.
- `SUPABASE_SERVICE_ROLE_KEY` is **server-only**. Never prefix it with `NEXT_PUBLIC_`, and never put it in client code. Use the `service_role` secret, not the anon key.
- Lazy regen (`src/lib/regen.ts`) is applied from stored timestamps on every read and before every mutation. Page loads only display it; actions save it.
- Every action saves through the `commit_action` database function: profile, any number of item changes and memo together, or nothing. It refuses if the player changed since they were loaded (`profiles.version`), and the action starts again from the fresh row. Only `service_role` can execute it.
- Leaving the Burnout Ward or HR Detention is one action, `escapeLockout`: it uses an owned Fake MC or Efficient Pill, or buys and uses one in the same save. The button sends the end time of the lockout it was shown for, so a late click is refused instead of paying for a lockout that is already over.
- To add an action, use `takeTurn` in `src/app/actions.ts` and return what to save. Do not write to the tables directly. If it can earn [achievements](#achievements), they follow from its memo and the profile.

## Display names

After login, a player without a display name only sees `src/components/name-gate.tsx`, and `takeTurn` refuses every action. Sign-up does not ask for a name, so this is the only place that does. It applies to everyone who played before names were chosen, too.

- **The rules** are in `src/lib/display-name.ts`. The server decides with them and the browser runs the same file. The lengths, the price of a New Name Card and the wait between two are constants at the top.
- **Blocked words** are the lists in `src/lib/blocked-names.ts`. Edit them there; `tests/display-name.test.mjs` checks that ordinary names still pass.
- **Unique:** `profiles.name_key` is the name without capitals and separators, and with look-alikes such as `0` and `O` made the same. Its unique index decides who gets a name that two players send together. It is null until a name is chosen.
- **Changing it** takes a New Name Card from the Pantry (`src/components/name-card.tsx`). It is bought and used in one action, `orderNameCard`, so it is not an item and never in the bag. A name that is refused costs nothing. The old name is free again right away.
- **The wait** counts from the last card, `profiles.renamed_at`. The free first name does not start it.
- **Saving a card** goes through `commit_rename`, which is `commit_action` plus the name. It has a name of its own so that a database that cannot save the name refuses the whole action instead of only taking the cash.
- **A bad name that got through:** set that player's `name_key` to null in the Supabase table editor. They have to pick a new one before they can go on, free and without a wait.
- **`username` without a `name_key`** is a placeholder, often the front of an email. Never show it to anyone.

## Bars

Pointing at a bar, tapping it, or focusing it with the keyboard shows when it will be full and when the next point comes. `src/lib/bar-refill.ts` works that out from the rules in `src/lib/regen.ts`.

| Bar | Refills | Notes |
|---|---|---|
| Coffee / Sanity | +1 every 2 minutes | |
| Audacity | +1 every 5 minutes | |
| Mental Health | +1 every 6 minutes | Paused in the Burnout Ward. Slower than High Level crimes drain it, so burnout still matters. |
| Happy | Snacks and bathroom games only | The bathroom is free once every 4 hours. |

The timer starts when a full bar is first spent and keeps running after that, so waiting time is never lost.

Gaining a level raises all four maximums and fills all four bars. `takeTurn` does this after the action's own costs, for every action, so an action only has to add the XP. It never ends the Burnout Ward or HR Detention.

The Weekend Pass and the Salary Memo refill faster for a while: `profiles.boosts`, applied in `src/lib/regen.ts` with everything else.

Level L needs 80 x L XP to finish. A full Audacity bar never pays for that, even when every roll wins, so one refill cannot lead straight to the next. `tests/crimes.test.mjs` checks it for every action, so it will fail if a new one pays too much XP.

Players from before this curve have `profiles.xp_curve = 1`. `toCurrentCurve` in `src/lib/regen.ts` moves them to it, at the same level and progress, when they are loaded. Their next action saves the new total and `xp_curve = 2` together, so it happens once. `commit_action` refuses a save from an older server for a player who has moved.

## Limits

All of them are checked on the server and saved by the action that uses them up, so parallel requests cannot get past them.

- **Bosses:** after a fight, won or lost, that boss is away for `bosses.wait_minutes`. The first win pays `cash_reward` and `xp_reward`; later wins pay the `repeat_` ones. All of it is data, in `schema.sql`.
- **Drinks:** anything with `energy_delta` counts towards 5 a day, and the count resets with the [game day](#game-day). The price goes up $10 a level, to $500. The rules are in `src/lib/items.ts`.

## Bosses, gear and drops

A boss is one row in `bosses` and a piece of gear is one row in `items`. Their numbers live there and nowhere else, and the shop, the boss cards and the fight all read them.

- **Signature attacks:** `bosses.signature` says what a boss may do instead of a normal hit, and `items.effects` what a piece does besides its stats. The keys are the `Signature` and `GearEffects` types in `src/lib/types.ts`. `src/lib/fight-rules.ts` holds the rules they share (such as x1.5 for a critical hit) and writes the sentences players read, so the text always shows the real numbers.
- **Floors:** the top floor is the highest one in `bosses`, so adding a floor only takes a row. A win on the highest floor a player has opened opens the next one, and not only the first win, because a floor can be added above one that is already beaten.
- **Job titles:** beating a boss gives its `job_title` if that is better than the player's own. Whoever beat the CEO while he was on Floor 5 keeps "Clock-Out Legend".
- **Drops:** every win on a floor rolls once for each piece with that `floor`. The chance and the guarantee depend on the rarity: `DROP_RATES` in `src/lib/gear.ts`. `profiles.drop_misses` counts wins without a piece, by item id.
- **Beating a floor:** `profiles.boss_wins` counts wins by floor. Gear above Floor 1 can only be bought or worn after its floor is beaten; the server checks it.
- **Other loot:** every win also rolls once for each line of its floor in `FLOOR_LOOT` in `src/lib/gear.ts`: an item, or cash.
- **Spare copies:** the last copy of a piece always stays. A spare can be sold, or put into the one that stays. `UPGRADE` and `RESALE` in `src/lib/gear.ts` say how many upgrades there are, what they add and cost, and what a sale pays, as shares of the item's `price`. `player_inventory.upgrades` counts them. Upgrades raise stats, not effects.
- **Perks and valuables:** a perk is used up like a snack, and its `effects` are the `PerkEffects` type. A valuable can only be sold, at the same share of its `price` as spare gear, so the Fake Luxury Watch costs what a real one does.
- **Which copies came from where:** `player_inventory.dropped` is how many copies came from bosses. The others were bought. Selling and upgrading take bought copies first. If bought and upgraded copies must never change hands one day, a player can part with `dropped` copies, or with at most `quantity - 1` of them when `upgrades` is above 0.
- **Not for sale:** `items.sold = false` keeps a piece out of the shop. Legendary and Mythic gear only drops, and its `price` is what upgrades and sales are worked out from. With `replaced_by`, owners of old gear get the new piece when they next win on its floor.
- **Who can read the rows:** the game reads `items` and `bosses` as the server. Players can only read them up to Floor 5, because servers from before Floor 6 read them as the player and cannot show anything newer. The SQL runs before the deploy, so a new item reaches the live server first. A server leaves out every item it has no text for, so new rows wait for the code that knows them.

To add a boss or any item:

1. Add the same row to `schema.sql` (new databases) and `upgrade.sql` (the live one).
2. Add its text to `src/i18n/translations.ts` in both languages: `boss.N.name` and `boss.N.quote`, or `item.<slug>.name` and `item.<slug>.blurb`. The names must match the row.
3. Add a sprite called `boss-N` or `<slug>` to `src/components/pixel-sprites.ts`.

`tests/catalog.test.mjs` fails if any of these is missing or if the two SQL files disagree, including on `commit_action` and the other functions they share.

To rename a boss, or give its floor to another one, keep the old name in the dictionary under a key of its own, like `boss.floor-5-ceo.name`. Memos save the English name, so an old win keeps naming the boss that was really beaten.

`tests/gear.test.mjs` compares fights with `tests/fixtures/fights.json`, the results the balance was worked out with, so it also fails when a number changes. After changing the balance on purpose, update that file too. `resolveFight` takes its dice as an argument, so a test can roll any number it wants.

`src/lib/fight-replay.ts` keeps every replay under about 8 seconds, however many turns and signature attacks a fight has.

## Seasonal events

An event is one entry in `EVENTS` in `src/lib/events.ts`: its dates, and what a win can bring while it is on. The server and the event card both read it, so the card always shows the real chances, limits and dates.

- **Dates:** the first and last [game day](#game-day), one pair for every year. An event starts at 12:00 AM on the first day and ends at 12:00 AM after the last one. It never repeats by itself: without a pair for this year it is off. `tests/events.test.mjs` fails if two events overlap, because their bonuses would add up.
- **Lunar New Year:** take its date from the official public holiday list. Do not work it out in code: the calendar in Node puts the new year of 2027 a day late.
- **Drops:** each one has its own roll per win, with a limit for a day and for the whole event, and some are certain after enough wins. The `EventDrop` type describes every option. A drop with `opens` is a box that opens at once and is never in the inventory. Events come on top of normal drops and loot.
- **What the items do:** in `items.effects`, like any other item. A `keepsake` works by being owned, while its event is on; it is never used, worn or sold. Event gear copies the numbers of the best piece the player owns, so it is never stronger than what they have earned.
- **What was used up:** `profiles.event` holds what a player got from the event that is on, for the limits. A new event starts it again. `profiles.boosts` holds what the Weekend Pass and the Salary Memo still give.
- **After the event:** `after` says how many of an item stay, or all of them when it is left out. `clearLeftovers` takes the rest away the next time the player is loaded, and puts the best weapon or armor they own in place of worn gear that went.
- **Trading:** nothing an event gives is in the shop, so every copy came from an event. What `after` takes away should not change hands, and one player's limits do not count what they get from another.

To run an event again, add its dates for that year. To add a new one:

1. Add an entry to `EVENTS`, with dates that no other event uses.
2. Add `event.<id>.name` and `event.<id>.blurb` in both languages.
3. Add each new item as in [Bosses, gear and drops](#bosses-gear-and-drops), with `sold` false and no `floor`. A box needs its text and a sprite, but no row.

The SQL only adds the items. Nothing starts before the dates in the code say so.

## Achievements

`ACHIEVEMENTS` in `src/lib/achievements.ts` is the whole list: what each one counts, its goal, its icon and its rarity. The server and the page read the same list, and only the server decides what is earned.

- **Rarity or border:** an achievement has one goal and a rarity, or three goals for bronze, silver and gold. Never both. `CASH` in the same file says what each rarity and border pays.
- **When it is paid:** `takeTurn` checks the whole list after every action. The date goes into `profiles.achievements` in the same save as the cash and the action, and a date means it is paid. They are arguments of their own in `commit_action`, so a database that cannot store them refuses the save: running an older `upgrade.sql` later can never make anything pay twice. The list is checked before the cash is added, so a reward never earns the next one in the same action.
- **What it counts:** most look at the profile and the gear. What only the memos remember is in `profiles.counts`, and `countMemo` in `src/lib/memo-counts.ts` is the one place that says what a memo counts as.
- **Past play:** `counts` is empty until a player's next action, which counts all their old memos once and pays what they add up to. `group_memos` in the database sends equal memos as one, so thousands stay fast. A save by a server from before achievements empties `counts` again, and the next action counts from the start. Nothing is paid twice, because the dates stay.
- **The desk:** `profiles.showcase` holds up to five earned ones. `chooseShowcase` is not saved by `commit_action`, because it is not an action and leaves no memo.
- **Changing a goal or an amount** only affects players who have not earned it yet.

To add an achievement:

1. Add a line to `ACHIEVEMENTS`: `single` with a rarity, or `tiered` with three goals.
2. Add `achievement.<id>.name` and `achievement.<id>.how` in both languages. `{n}` is the goal. A secret one also needs `.hint`, and one with a gold icon needs `.gold`, its name from then on.
3. Add its sprite to `src/components/pixel-sprites.ts`, or use one that is there.
4. If it counts something new, give its memo a line in `countMemo`. Old memos only count towards it after `update public.profiles set counts = null;`. That is always safe: the next action counts all memos again, and nothing is paid twice.
5. Add its case to `tests/achievements.test.mjs`: just enough, and just too little.

`tests/achievements.test.mjs` fails when a text, an icon or a case is missing. It also checks what the whole list pays, because the balance was worked out with that total.

## Slack Off

The ten actions and all their numbers are in `src/lib/crimes.ts`, in three tiers that unlock by level. The page and the server share that file, but only the server decides: it checks the level and makes every roll. Each action needs `name`, `blurb`, `success`, `fail` and `caught` text in both languages, and a sprite with the same id. When you remove an action, keep its name in the dictionary so old memos stay readable.

## Training

One press of Train runs as many sessions as the player typed, in one action and one save. `src/lib/training.ts` works out each session in order from the Happy the one before it left, so the result is the same as pressing Train that many times. The server refuses a count that is not a whole number of at least 1, or that current Coffee cannot pay for. It never runs fewer sessions than asked. Each session takes 20 Coffee and 3 Happy (`src/lib/costs.ts`); an empty Happy bar does not stop training, it only makes the gains small.

## Game day

The game day starts at 12:00 AM Malaysia time (UTC+8, no daylight saving) for every player, wherever they are. Anything daily must use `src/lib/game-day.ts`: `gameDay(now)` returns the current day as `YYYY-MM-DD`, and `nextDailyReset(now)` returns when the next one starts. Pass the server's time, never the device's.

All times on screen are Malaysia time in AM/PM, formatted by `src/i18n/time.ts`. The clock in the header starts from the server's time, so a wrong device clock or time zone does not change it.

## Languages

The interface shows one language at a time: English by default, Simplified Chinese from the Settings button. The choice is kept in `localStorage`.

- All text lives in `src/i18n/translations.ts`. A key missing from `zh` fails the type check.
- Server Actions return a translation key plus params, never a finished sentence.
- `action_logs.message` stores that same key and params as JSON in the existing text column, so old memos follow the language. Plain-text memos from earlier versions are still read by `src/i18n/legacy-log.ts`.
- To add an item or boss, see [Bosses, gear and drops](#bosses-gear-and-drops). Without a dictionary entry the `name` / `name_zh` columns are used.

## Vercel

Set the same env vars in the Vercel project:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` (server-only)

Add the Vercel URLs to the Supabase redirect allow list, as described under [Auth](#auth).

`vercel.json` runs the functions in Dublin (`dub1`) because the Supabase project is in Ireland (`eu-west-1`). One action makes several database trips in a row, so if the database ever moves, move this region with it.

Merging to `main` deploys to production, but the database is updated by hand. When a change touches `supabase/upgrade.sql`, run that file in the SQL editor **before** merging. The live code keeps working on the updated database, and the file is safe to run twice. If a column or function is missing, the game says the database needs an update and saves nothing.

If dashboard buttons return `permission denied for table …`, run `supabase/upgrade.sql` in the SQL editor and confirm Vercel has the `service_role` key, not the anon key.

## Scripts

```bash
npm run dev
npm run build
npm run start
npm run lint
npm run typecheck
npm test
```

`npm test` needs Node 22.18 or later. It runs every `tests/*.test.mjs` except the races, so a new file is picked up by itself. CI runs lint, typecheck, tests and the build on every pull request.

`npm run test:races` fires parallel requests at the real Server Actions, and checks that boss waits, the drink limit, locked Slack Off actions and impossible training counts hold. To play the [events](#seasonal-events) it also starts a second copy of the built app, whose clock it can move with `tests/clock.mjs`. The game itself has no way to change the date. It writes test players, so it refuses to run unless both the app and Supabase are on this machine. It needs Docker:

```bash
npx supabase@3.8.0 start --workdir tests
psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -f supabase/schema.sql
# Put the local URL and keys from `npx supabase@3.8.0 status --workdir tests` in .env.local.
npm run build && npm run start
npm run test:races # in another terminal
```
