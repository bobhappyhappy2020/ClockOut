# Rules for every change

How each part works is in [README.md](README.md). These rules keep the site consistent and easy to maintain.

1. **Numbers:** `t()` and `render()` already format every number passed as a param. Anywhere else, use `formatNumber` from `src/i18n/number.ts`. A number, timer or clock standing alone uses the `digits` class. Inside a chip or a sentence it keeps the text font.
2. **Look:** use the color and font tokens at the top of `src/app/globals.css`. No new hex colors or fonts in components.
3. **Parts:** reuse the existing button, card, chip, badge, bar and popup before making a new one. Icons are sprites in `src/components/pixel-sprites.ts`, not text characters.
4. **Text:** every word goes in `src/i18n/translations.ts`, in both languages. Pass costs, limits and rewards in as params from the constant the game uses. Never type them into a sentence.
5. **Time:** show times with `src/i18n/time.ts` and work out days with `src/lib/game-day.ts`. Always AM/PM (上午 / 下午) in Malaysia time.
6. **New item or boss:** add its row, both names, its text and its sprite together, as listed in [README.md](README.md#bosses-gear-and-drops). `tests/catalog.test.mjs` fails if one is missing. Its numbers live only in the database row. Drop chances, loot, and what upgrades and sales cost or pay live only in `src/lib/gear.ts`. A new achievement is one line in `src/lib/achievements.ts` plus its text and sprite, as listed in [README.md](README.md#achievements). Event dates, chances and limits live only in `src/lib/events.ts`; how to add an event is in [README.md](README.md#seasonal-events).
7. **Database:** every change goes in both `supabase/schema.sql` (new databases) and `supabase/upgrade.sql` (the live one, safe to run twice), word for word the same. The same test fails if the rows or functions differ. Keep a rule in SQL or in code, never the same number in both.
8. **Before merging:** check 320 px, 390 px and desktop, in English and 中文, with the longest name and a cash amount in the millions.
