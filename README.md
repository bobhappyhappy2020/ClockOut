# CLOCK OUT (打卡下班)

Satirical pixel-art persistent browser RPG. Next.js App Router, Tailwind, and Supabase.

The click loop (crimes, training, shop, boss fights) runs in Next.js Server Actions. The client never decides cash, bars, XP, inventory, timers, or fight results.

## Local setup

1. Create a Supabase project.
2. Copy `.env.example` to `.env.local` and fill in:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `NEXT_PUBLIC_SITE_URL` (`http://localhost:3000` locally)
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
- Add `http://localhost:3000/auth/callback` and your Vercel URL `/auth/callback` to the Supabase redirect allow list.
- Set `NEXT_PUBLIC_SITE_URL` to the origin the browser uses.

Same-email accounts: leave Supabase automatic identity linking enabled so Email/Password and Google with the same email resolve to the same `auth.users.id` and the same `profiles` row. The signup trigger uses `ON CONFLICT (id) DO NOTHING`.

`src/app/auth/callback/route.ts` exchanges the OAuth `code` for a session.

## Security model

- RLS lets a signed-in player **read** their own profile, inventory, and logs, plus the item/boss catalogs.
- Clients cannot insert/update/delete those tables. Cash, bars, inventory, and fight results are not writable from the browser.
- Server Actions call `auth.getUser()` with the cookie session, then write with `SUPABASE_SERVICE_ROLE_KEY`.
- `service_role` bypasses RLS but still needs explicit table grants in `schema.sql`.
- `SUPABASE_SERVICE_ROLE_KEY` is **server-only**. Never prefix it with `NEXT_PUBLIC_`, and never put it in client code. Use the `service_role` secret, not the anon key.
- Lazy regen (`src/lib/regen.ts`) is applied from stored timestamps on every read and before every mutation.

## Bars

| Bar | Refills | Notes |
|---|---|---|
| Coffee / Sanity | +1 every 2 minutes | |
| Audacity | +1 every 5 minutes | |
| Mental Health | +1 every 6 minutes | Paused in the Burnout Ward. Slower than risky crimes drain it, so burnout still matters. |
| Morale | Snacks and breaks only | |

The timer starts when a full bar is first spent and keeps running after that, so waiting time is never lost.

## Languages

The interface shows one language at a time: English by default, Simplified Chinese from the Settings button. The choice is kept in `localStorage`.

- All text lives in `src/i18n/translations.ts`. A key missing from `zh` fails the type check.
- Server Actions return a translation key plus params, never a finished sentence.
- `action_logs.message` stores that same key and params as JSON in the existing text column, so old memos follow the language. Plain-text memos from earlier versions are still read by `src/i18n/legacy-log.ts`.
- To add an item or boss, add its row to `schema.sql` and its names to the dictionary. Without a dictionary entry the `name` / `name_zh` columns are used.

## Vercel

Set the same env vars in the Vercel project:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `NEXT_PUBLIC_SITE_URL` = `https://your-app.vercel.app`
- `SUPABASE_SERVICE_ROLE_KEY` (server-only)

Add the Vercel `/auth/callback` URL to the Supabase Auth redirect allow list.

Merging to `main` deploys to production, but the database is updated by hand. When a change touches `supabase/upgrade.sql`, run that file in the SQL editor **before** merging. It only adds things, so the live code keeps working, and it is safe to run twice. If it was missed, the game says the database needs an update and saves nothing.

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

`npm test` needs Node 22.18 or later. CI runs lint, typecheck, tests and the build on every pull request.
