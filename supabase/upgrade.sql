-- CLOCK OUT: brings an existing database up to date with schema.sql.
-- Paste the whole file into the Supabase SQL editor and run it once.
--
-- Run it BEFORE deploying the code that needs it. The code that is already live
-- keeps working. It is safe to run again, and if any part fails, nothing is
-- changed.

begin;

-- 1. Let the server read and write game data. Without this, game actions fail
--    with "permission denied for table profiles".

grant select, insert, update, delete on public.items to service_role;
grant select, insert, update, delete on public.bosses to service_role;
grant select, insert, update, delete on public.profiles to service_role;
grant select, insert, update, delete on public.player_inventory to service_role;
grant select, insert, update, delete on public.action_logs to service_role;
grant usage, select on all sequences in schema public to service_role;

-- 2. New columns. Existing players keep everything they have.
--    life_updated_at: when Mental Health last refilled.
--    version: goes up on every change to the row.
--    xp_curve: which XP curve the total is on. The game moves each player to the
--      new one, at the same level and progress, the next time they do something.
--      Nothing here touches XP, so running this file again cannot either.
--    boss_ready_at: when each boss can be fought again.
--    drinks_today, drinks_day: the daily limit on Coffee and Bubble Tea.
--    boss_wins: how often each floor was beaten.
--    drop_misses: wins since each piece of gear last dropped, by item id.
--    payout_day: the last day the Golden Parachute paid out.
--    event: what the player got from the event that is on, for its limits.
--    boosts: what a used Weekend Pass or Salary Memo still does.
--    achievements: when each one was earned and paid, one date for each border.
--    counts: what the memos add up to, for achievements. Empty until the next
--      action, which counts the old memos once.
--    showcase: the achievements on the player's desk.

alter table public.profiles
  add column if not exists life_updated_at timestamptz not null default now(),
  add column if not exists version bigint not null default 0,
  add column if not exists xp_curve smallint not null default 1,
  add column if not exists boss_ready_at jsonb not null default '{}',
  add column if not exists drinks_today integer not null default 0,
  add column if not exists drinks_day date,
  add column if not exists boss_wins jsonb not null default '{}',
  add column if not exists drop_misses jsonb not null default '{}',
  add column if not exists payout_day date,
  add column if not exists event jsonb not null default '{}',
  add column if not exists boosts jsonb not null default '{}',
  add column if not exists achievements jsonb not null default '{}',
  add column if not exists counts jsonb,
  add column if not exists showcase jsonb not null default '[]';

-- Levels now cost more XP each, so totals can outgrow an integer.
alter table public.profiles alter column xp type bigint;

alter table public.bosses
  add column if not exists repeat_cash_reward integer not null default 0,
  add column if not exists repeat_xp_reward integer not null default 0,
  add column if not exists wait_minutes integer not null default 0,
  add column if not exists suggested_level integer not null default 1,
  add column if not exists suggested_training integer not null default 0,
  add column if not exists signature jsonb,
  add column if not exists crit numeric not null default 0;

-- Adding a floor should only take a new row.
alter table public.bosses
  drop constraint if exists bosses_floor_check,
  add constraint bosses_floor_check check (floor >= 1);
alter table public.profiles
  drop constraint if exists profiles_floor_unlocked_check,
  add constraint profiles_floor_unlocked_check check (floor_unlocked >= 1);

-- Gear. floor: the boss that drops it, and that has to be beaten to buy or wear
-- it. sold: false for gear the shop no longer sells, or never did. replaced_by:
-- what old gear turns into once the floor of the new piece is beaten.
alter table public.items
  add column if not exists floor integer,
  add column if not exists rarity text,
  add column if not exists effects jsonb not null default '{}',
  add column if not exists sold boolean not null default true,
  add column if not exists replaced_by integer references public.items (id);

-- dropped: how many of the copies came from bosses. The rest were bought or given.
-- upgrades: how often the copy that is kept was upgraded. Each one used up a spare.
alter table public.player_inventory
  add column if not exists dropped integer not null default 0
    check (dropped between 0 and quantity),
  add column if not exists upgrades integer not null default 0 check (upgrades >= 0);

-- perk: something to use that only came with upgrades and loot. valuable: only good
-- for selling. keepsake: does something by being owned, while its event is on. A game
-- from before one of these kinds neither shows nor uses it.
alter table public.items
  drop constraint if exists items_kind_check,
  add constraint items_kind_check
    check (kind in ('consumable', 'weapon', 'armor', 'perk', 'valuable', 'keepsake'));

-- 3. Saving.

-- Every write to a profile raises its version, including edits made by hand in
-- the dashboard. commit_action uses it to notice that a player has changed.
create or replace function public.bump_profile_version()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.version := old.version + 1;
  return new;
end;
$$;

drop trigger if exists on_profile_update on public.profiles;
create trigger on_profile_update
  before update on public.profiles
  for each row execute function public.bump_profile_version();

-- Saves one finished action: the profile, every item it added or used, and the
-- memo. All of it is saved or none of it is. Returns false, saving nothing,
-- when the player changed after p_version was read. The caller then starts the
-- action again from the fresh row.
-- p_items: [{"item": 11, "delta": 1, "dropped": 1}, ...]. `dropped` is how many of
-- the added copies came from a boss. A change that takes copies away takes bought
-- ones first, and "upgraded": 1 on it means they went into the copy that is left.
create or replace function public.commit_action(
  p_user uuid,
  p_version bigint,
  p_profile jsonb,
  p_items jsonb,
  p_kind text,
  p_message text
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  n public.profiles;
  change record;
begin
  select * into n
  from public.profiles
  where id = p_user and version = p_version
  for update;

  if not found then
    return false;
  end if;

  -- A server from before the XP curve changed does not send xp_curve. It would
  -- read the new, larger totals as dozens of levels, so it may not save them.
  if n.xp_curve > coalesce((p_profile ->> 'xp_curve')::integer, 1) then
    raise exception 'The game was just updated. Reload the page.';
  end if;

  n := jsonb_populate_record(n, p_profile);

  update public.profiles set
    cash = n.cash,
    xp = n.xp,
    level = n.level,
    energy = n.energy,
    energy_max = n.energy_max,
    nerve = n.nerve,
    nerve_max = n.nerve_max,
    happy = n.happy,
    happy_max = n.happy_max,
    life = n.life,
    life_max = n.life_max,
    strength = n.strength,
    defense = n.defense,
    speed = n.speed,
    dexterity = n.dexterity,
    job_title = n.job_title,
    floor_unlocked = n.floor_unlocked,
    equipped_weapon_id = n.equipped_weapon_id,
    equipped_armor_id = n.equipped_armor_id,
    energy_updated_at = n.energy_updated_at,
    nerve_updated_at = n.nerve_updated_at,
    life_updated_at = n.life_updated_at,
    jail_until = n.jail_until,
    hospital_until = n.hospital_until,
    bathroom_ready_at = n.bathroom_ready_at,
    xp_curve = n.xp_curve,
    boss_ready_at = n.boss_ready_at,
    drinks_today = n.drinks_today,
    drinks_day = n.drinks_day,
    boss_wins = n.boss_wins,
    drop_misses = n.drop_misses,
    payout_day = n.payout_day,
    event = n.event,
    boosts = n.boosts,
    -- A server from before achievements does not count its memo. Empty makes the
    -- next action count them all again.
    counts = null,
    updated_at = now()
  where id = p_user;

  for change in
    select x.item, x.delta, coalesce(x.dropped, 0) as dropped, coalesce(x.upgraded, 0) as upgraded
    from jsonb_to_recordset(p_items)
      as x (item integer, delta integer, dropped integer, upgraded integer)
  loop
    if change.delta > 0 then
      insert into public.player_inventory as i (user_id, item_id, quantity, dropped)
      values (p_user, change.item, change.delta, change.dropped)
      on conflict (user_id, item_id) do update set
        quantity = i.quantity + excluded.quantity,
        dropped = i.dropped + excluded.dropped;
    else
      update public.player_inventory set
        quantity = quantity + change.delta,
        dropped = least(dropped, quantity + change.delta),
        upgrades = upgrades + change.upgraded
      where user_id = p_user and item_id = change.item and quantity >= -change.delta;
      if not found then
        raise exception 'Player does not have item %.', change.item;
      end if;
    end if;
  end loop;

  insert into public.action_logs (user_id, kind, message)
  values (p_user, p_kind, p_message);

  return true;
end;
$$;

-- Counts one win for every floor the player is known to have beaten but has no
-- wins on record for. null means every player.
create or replace function public.record_beaten_floors(p_user uuid)
returns void
language sql
security invoker
set search_path = ''
as $$
  update public.profiles as p
  set boss_wins = p.boss_wins || missing.wins
  from (
    select q.id, jsonb_object_agg(f.floor, 1) as wins
    from public.profiles as q
    cross join public.bosses as f
    where (p_user is null or q.id = p_user)
      and coalesce((q.boss_wins ->> f.floor::text)::integer, 0) = 0
      and f.floor < q.floor_unlocked
    group by q.id
  ) as missing
  where p.id = missing.id;
$$;

-- For servers from before gear drops: one item per action, and no idea of wins
-- or of gear that belongs to a floor. Both are taken care of here.
create or replace function public.commit_action(
  p_user uuid,
  p_version bigint,
  p_profile jsonb,
  p_item integer,
  p_delta integer,
  p_kind text,
  p_message text
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  items jsonb := '[]';
begin
  if p_delta <> 0 then
    items := jsonb_build_array(jsonb_build_object('item', p_item, 'delta', p_delta));
  end if;

  if p_delta > 0 and exists (
    select 1
    from public.items as i
    join public.profiles as p on p.id = p_user
    where i.id = p_item and i.floor > 1 and i.floor >= p.floor_unlocked
  ) then
    raise exception 'Beat the floor this gear belongs to first.';
  end if;

  if not public.commit_action(p_user, p_version, p_profile, items, p_kind, p_message) then
    return false;
  end if;

  perform public.record_beaten_floors(p_user);
  return true;
end;
$$;

-- Saves an action together with what it earned. The cash in p_profile already has
-- the rewards in it, so they must be stored in the same transaction. They are
-- arguments of their own because a commit_action from an older file does not take
-- them: with only that one here, the save is refused instead of paying without a
-- record. An older file also cannot replace this one.
create or replace function public.commit_action(
  p_user uuid,
  p_version bigint,
  p_profile jsonb,
  p_items jsonb,
  p_kind text,
  p_message text,
  p_achievements jsonb,
  p_counts jsonb
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not public.commit_action(p_user, p_version, p_profile, p_items, p_kind, p_message) then
    return false;
  end if;

  update public.profiles set
    achievements = p_achievements,
    counts = p_counts
  where id = p_user;

  return true;
end;
$$;

-- Saves an action that also changes the player's name, with the same arguments. A
-- commit_action from an older file would take the cash and leave the name alone,
-- so this has a name of its own: without it, the save is refused.
create or replace function public.commit_rename(
  p_user uuid,
  p_version bigint,
  p_profile jsonb,
  p_items jsonb,
  p_kind text,
  p_message text,
  p_achievements jsonb,
  p_counts jsonb
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not public.commit_action(
    p_user, p_version, p_profile, p_items, p_kind, p_message, p_achievements, p_counts
  ) then
    return false;
  end if;

  update public.profiles set
    username = p_profile ->> 'username',
    name_key = p_profile ->> 'name_key',
    renamed_at = (p_profile ->> 'renamed_at')::timestamptz
  where id = p_user;

  return true;
end;
$$;

-- Every memo of one player, for counting. Memos that only differ in their numbers
-- come back as one, with 0 for each number, so thousands of them stay a short
-- list. minutes: when they were written, in minutes since midnight UTC.
create or replace function public.group_memos(p_user uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(jsonb_agg(to_jsonb(g)), '[]')
  from (
    select
      regexp_replace(l.message, '\d+', '0', 'g') as memo,
      count(*) as times,
      jsonb_agg(distinct extract(epoch from l.created_at)::bigint / 60 % 1440) as minutes
    from public.action_logs as l
    where l.user_id = p_user
    group by 1
  ) as g;
$$;

-- Only the server may save. A player who could call this could set their own cash.
revoke execute on function public.commit_action(uuid, bigint, jsonb, jsonb, text, text)
  from public, anon, authenticated;
revoke execute on function public.commit_action(uuid, bigint, jsonb, integer, integer, text, text)
  from public, anon, authenticated;
revoke execute on function public.commit_action(uuid, bigint, jsonb, jsonb, text, text, jsonb, jsonb)
  from public, anon, authenticated;
revoke execute on function public.commit_rename(uuid, bigint, jsonb, jsonb, text, text, jsonb, jsonb)
  from public, anon, authenticated;
revoke execute on function public.record_beaten_floors(uuid) from public, anon, authenticated;
revoke execute on function public.group_memos(uuid) from public, anon, authenticated;
revoke execute on function public.bump_profile_version() from public, anon, authenticated;
grant execute on function public.commit_action(uuid, bigint, jsonb, jsonb, text, text)
  to service_role;
grant execute on function public.commit_action(uuid, bigint, jsonb, integer, integer, text, text)
  to service_role;
grant execute on function public.commit_action(uuid, bigint, jsonb, jsonb, text, text, jsonb, jsonb)
  to service_role;
grant execute on function public.commit_rename(uuid, bigint, jsonb, jsonb, text, text, jsonb, jsonb)
  to service_role;
grant execute on function public.record_beaten_floors(uuid) to service_role;
grant execute on function public.group_memos(uuid) to service_role;

-- 4. Desk Gadgets: one +70 Morale boost when used, instead of +35 when bought
--    and +35 when used. schema.sql never changes items that already exist.

update public.items set happy_delta = 70 where slug = 'desk-gadgets';

-- 5. Bosses: stronger Floors 2 to 5, smaller rewards for repeat wins, and a wait
--    after each fight. Only fills in bosses that have none of this yet, so
--    running it again keeps any numbers changed later.

update public.bosses as b set
  hp = v.hp,
  strength = v.strength,
  defense = v.defense,
  speed = v.speed,
  dexterity = v.dexterity,
  repeat_cash_reward = v.repeat_cash_reward,
  repeat_xp_reward = v.repeat_xp_reward,
  wait_minutes = v.wait_minutes
from (values
  (1, 42, 12, 8, 10, 9, 30, 15, 60),
  (2, 80, 20, 16, 14, 14, 50, 25, 90),
  (3, 180, 45, 40, 30, 30, 90, 45, 120),
  (4, 450, 100, 90, 60, 60, 130, 65, 150),
  (5, 1000, 190, 170, 110, 110, 230, 115, 180)
) as v (floor, hp, strength, defense, speed, dexterity, repeat_cash_reward, repeat_xp_reward, wait_minutes)
where b.floor = v.floor and b.wait_minutes = 0 and b.repeat_xp_reward = 0;

-- 6. Names for the first five bosses, and what each does besides hitting. The CEO
--    is about to move up, so Floor 5 stops giving away his title.

update public.bosses as b set name = v.name, name_zh = v.name_zh
from (values
  (1, 'Floor 1 Senior', 'The Micro-managing Senior', '老油条前辈'),
  (2, 'Floor 2 Manager', 'The Blame-Shifting Team Lead', '甩锅组长'),
  (3, 'Floor 3 Director', 'The "Family" HR Gatekeeper', '画饼HR'),
  (4, 'Floor 4 VP', 'The PowerPoint Architect', 'PPT部门主管'),
  (5, 'Floor 5 CEO', 'The KPI Enforcer (Ops Manager)', 'KPI杀手')
) as v (floor, old_name, name, name_zh)
where b.floor = v.floor and b.name = v.old_name;

update public.bosses set job_title = 'Senior Manager 高级经理'
where floor = 5 and job_title = 'Clock-Out Legend 准点下班传说';

update public.bosses as b set
  suggested_level = v.suggested_level,
  suggested_training = v.suggested_training,
  signature = v.signature::jsonb
from (values
  (1, 1, 0, '{"chance": 0.2, "type": "call", "damage": 0.05, "lose_turn": 1}'),
  (2, 2, 20, '{"chance": 0.2, "type": "gossip", "damage": 0.05, "bounce": true}'),
  (3, 4, 115, '{"chance": 0.2, "type": "gossip", "damage": 0.1, "lose_turn": 0.5}'),
  (4, 7, 330, '{"chance": 0.2, "type": "after-hours", "damage": 0.05, "hits": {"count": 4, "chance": 0.75}}'),
  (5, 13, 840, '{"chance": 0.2, "type": null, "damage": 0.06, "weaken": 3, "happy": 10}')
) as v (floor, suggested_level, suggested_training, signature)
where b.floor = v.floor and b.signature is null;

-- 7. Gear in tiers. The two starter items get better where they are, so owners
--    keep them. Like the bosses, only gear that is still the old one changes.

update public.items set
  slug = 'broken-stapler', name = 'Broken Stapler', name_zh = '坏掉的订书机',
  description = 'Jams at the worst moment. Sometimes a rusty staple finds an eye.',
  str_bonus = 6, floor = 1, rarity = 'common', effects = '{"jam": 0.15, "crit": 0.1}'
where id = 7 and slug = 'stapler';

update public.items set
  slug = 'hoodie', name = 'Oversized Company Hoodie', name_zh = '宽大卫衣',
  description = 'Hides your snacks and your tears.',
  def_bonus = 6, floor = 1, rarity = 'common'
where id = 9 and slug = 'company-lanyard';

insert into public.items (
  id, slug, name, name_zh, kind, price, description,
  str_bonus, def_bonus, spd_bonus, dex_bonus, floor, rarity, effects
) values
  (11, 'sticky-note', 'Passive-Aggressive Sticky Note', '阴阳怪气便利贴', 'weapon', 200,
   'Friendly reminder :)', 8, 0, 0, 2, 2, 'common', '{"bleed": 0.015}'),
  (12, 'steel-bottle', '1.5L Steel Water Bottle (Stanley Cup)', '物理超度保温杯', 'weapon', 700,
   'Bonk the boss, then hydrate.', 16, 0, 0, 0, 3, 'uncommon', '{"heal": 0.02}'),
  (13, 'blue-switch', 'Heavy Mechanical Keyboard (Blue Switch)', '青轴机械键盘', 'weapon', 2000,
   'Blue switches. The noise hits your coworkers too.', 26, 0, 0, 6, 4, 'uncommon', '{"splash": 0.05}'),
  (14, 'cc-ceo', 'The "CC: CEO" Email', '抄送大老板', 'weapon', 6000,
   'Just keeping everyone in the loop.', 45, 0, 0, 15, 5, 'rare', '{"crit": 0.05, "crit_low": 0.3}'),
  (15, 'blue-light-glasses', 'Blue-Light Glasses', '防蓝光平光镜', 'armor', 180,
   'Zero prescription. You look smart while you daydream.', 0, 7, 0, 5, 2, 'common', '{}'),
  (16, 'in-a-meeting', 'Fake "In a Meeting" Status', '假装会议中', 'armor', 650,
   'You have been in this meeting since Tuesday.', 0, 14, 6, 0, 3, 'uncommon', '{"dodge": 0.04}'),
  (17, 'excel-sheet', 'The "Always-Open Excel Sheet"', '常驻Excel伪装盾', 'armor', 1900,
   'Instant camouflage when footsteps come closer.', 0, 26, 8, 0, 4, 'uncommon', '{"camo": 0.4}'),
  (18, 'anc-max', 'Noise-Canceling Headphones (ANC MAX)', '降噪耳机 ANC MAX', 'armor', 5500,
   'You cannot hear the quick question. Or the gossip.', 0, 40, 10, 0, 5, 'rare', '{"block": ["call", "gossip"]}')
on conflict (id) do nothing;

-- The old keyboard and headphones leave the shop. Owners keep them until they
-- beat the floor of the new version, which then replaces the old one.
update public.items set sold = false, replaced_by = 13 where id = 8;
update public.items set sold = false, replaced_by = 18 where id = 10;

-- 8. Floors 6 to 10 and their gear. Until the new game is deployed, the one that
--    is live must not see them: it cannot draw their gear.

-- The game reads the catalog as the server. Servers from before Floor 6 read it
-- as the player, and cannot show anything newer than Floor 5.
drop policy if exists "items are readable" on public.items;
create policy "items are readable"
  on public.items for select
  to authenticated
  using (floor is null or floor <= 5);

drop policy if exists "bosses are readable" on public.bosses;
create policy "bosses are readable"
  on public.bosses for select
  to authenticated
  using (floor <= 5);

insert into public.bosses (
  id, floor, name, name_zh, hp, strength, defense, speed, dexterity,
  cash_reward, xp_reward, job_title, repeat_cash_reward, repeat_xp_reward, wait_minutes,
  suggested_level, suggested_training, signature, crit
) values
  (6, 6, 'The Finance Claim Rejector', '财务铁公鸡', 1400, 270, 240, 150, 150, 1000, 900, 'Director 总监', 260, 125, 180,
   17, 1340, '{"chance": 0.25, "type": null, "damage": 0.1, "steal": {"share": 0.01, "max": 300, "fight": 900}}', 0.1),
  (7, 7, 'The "Urgent" Client', '夺命甲方', 1900, 360, 320, 210, 210, 1300, 1200, 'Senior Director 高级总监', 290, 135, 180,
   22, 1850, '{"chance": 0.25, "type": "after-hours", "damage": 0.16, "daze": true}', 0.1),
  (8, 8, 'The Regional VP (The Ghost)', '画大饼副总', 2700, 510, 460, 300, 300, 1700, 1500, 'Vice President 副总裁', 320, 145, 180,
   28, 2650, '{"chance": 0.25, "type": null, "damage": 0.08, "bleed": 3}', 0.1),
  (9, 9, 'The AI Evangelist / CTO', 'AI裁员官', 3500, 660, 600, 380, 380, 2200, 2000, 'Chief Slacking Officer 首席摸鱼官', 350, 155, 180,
   34, 3550, '{"chance": 0.25, "type": null, "damage": 0.2}', 0.1),
  (10, 10, 'The CEO & Board of Directors', '董事长', 4500, 830, 760, 480, 480, 4000, 3000, 'Clock-Out Legend 准点下班传说', 400, 170, 180,
   41, 4800, '{"chance": 0.3, "type": "after-hours", "damage": 0.06, "minions": 3}', 0.1)
on conflict (id) do nothing;

-- Legendary and Mythic gear only drops. Its price is what it counts as worth.
insert into public.items (
  id, slug, name, name_zh, kind, price, description,
  str_bonus, def_bonus, spd_bonus, dex_bonus, floor, rarity, effects, sold
) values
  (19, 'last-email', '"As Per My Last Email"', '如我上封邮件所述', 'weapon', 12000,
   'Attached again for your convenience.', 60, 0, 0, 20, 6, 'rare', '{"pierce": 0.3}', true),
  (20, 'voice-note', '20-Line Voice Note', '60秒职场方阵语音', 'weapon', 30000,
   'Twenty of them in a row. Nobody recovers from that.', 95, 0, 0, 25, 7, 'epic', '{"stun": 0.15}', true),
  (21, 'resignation-letter', 'The Resignation Letter', '离职信草稿', 'weapon', 50000,
   'Still a draft. They do not know that.', 130, 0, 0, 30, 8, 'epic', '{"soften": 0.15}', true),
  (22, 'delete-database', 'The "Delete Production DB" Button', '删库跑路按钮', 'weapon', 100000,
   'Are you sure? Yes. Are you really sure?', 240, 0, 0, 30, 9, 'legendary', '{"detention": 0.05}', false),
  (23, 'labor-law', 'The Labor Law Booklet', '劳动法护体', 'weapon', 200000,
   'Page 12 is highlighted.', 220, 0, 0, 60, 10, 'mythic', '{"true_damage": [3, 8, 10]}', false),
  (24, 'privacy-filter', 'Cardboard Privacy Filter', '防窥膜', 'armor', 12000,
   'Cut from a delivery box. Nobody has seen your screen since.', 0, 90, 0, 0, 6, 'rare', '{}', true),
  (25, 'auto-reply', '"I''m on MC Today" Auto-Reply', '病假自动回复', 'armor', 30000,
   'Replies to every ping within one second.', 0, 130, 20, 0, 7, 'epic', '{"reflect": 0.15}', true),
  (26, 'dummy-laptop', 'A Second Dummy Laptop', '摸鱼备用机', 'armor', 50000,
   'One screen for work. One for you.', 0, 160, 50, 0, 8, 'epic', '{"no_crit": true}', true),
  (27, 'basement-carpark', '"Unreachable in Basement Carpark"', '地下车库没信号', 'armor', 100000,
   'Level B4. No bars, no pings, no problem.', 0, 230, 40, 0, 9, 'legendary', '{"block": ["after-hours"]}', false),
  (28, 'golden-parachute', 'The Golden Parachute', 'N+1 赔偿协议', 'armor', 200000,
   'Falling has never paid this well.', 0, 240, 40, 0, 10, 'mythic', '{"revive": 0.3, "payout": 500}', false)
on conflict (id) do nothing;

-- 9. Loot from the higher floors. The watch has the price of a real one, and sells
--    for the same small share of it as spare gear.

insert into public.items (
  id, slug, name, name_zh, kind, price, description,
  energy_delta, floor, effects, sold
) values
  (29, 'painkillers', 'Painkillers', '止痛药', 'perk', 200,
   'For headaches, deadlines and performance reviews.', 0, 5, '{"life": 0.4}', true),
  (30, 'kopi-luwak', 'Kopi Luwak', '猫屎咖啡', 'perk', 0,
   'The most expensive coffee in the building. Do not ask how it is made.', 60, 6, '{"drinks": 2}', false),
  (31, 'bribery-hamper', 'Bribery Hamper', '贿赂礼篮', 'perk', 0,
   'From a supplier who would like to stay one.', 0, 7, '{"happy": 1, "life": 0.5}', false),
  (32, 'fake-watch', 'Fake Luxury Watch', '高仿名表', 'valuable', 8000,
   'Ticks loudly. The second hand goes backwards.', 0, 8, '{}', false)
on conflict (id) do nothing;

-- 10. Items for the seasonal events. Nothing starts here: an event only runs on the
--     dates in the game's code, and nobody can get these on any other day.

-- Event items. Which event brings each one, when and how often is in src/lib/events.ts.
-- None of them is in the shop, and none belongs to a floor.
insert into public.items (
  id, slug, name, name_zh, kind, price, description, rarity, effects, sold
) values
  (33, 'rm5-note', 'RM5 Note', '五令吉纸币', 'valuable', 100,
   'All of it, from the boss himself.', null, '{}', false),
  (34, 'bak-kwa', 'Bak Kwa / Nian Gao', '肉干 / 年糕', 'perk', 0,
   'From the box in the pantry that nobody was meant to open yet.', null, '{"happy": 1, "life": 0.5}', false),
  (35, 'auntie-shield', 'Auntie''s Interrogation Shield', '七大姑八大姨防御盾', 'armor', 0,
   'After "when are you getting married", office gossip is nothing.', 'epic', '{"copy": "stats", "halve": ["gossip"]}', false),
  (36, 'pantry-chocolate', 'Crying in the Pantry Chocolate', '茶水间哭泣巧克力', 'perk', 0,
   'Best eaten between the fridge and the wall.', null, '{"life": 1}', false),
  (37, 'bouquet', 'Passive-Aggressive Bouquet', '阴阳怪气花束', 'weapon', 0,
   'The card says "No worries if not!"', null, '{"copy": "all", "low_str": 0.1}', false),
  (38, 'salary-memo', 'Fake "Salary Increment" Memo', '假加薪通知', 'perk', 0,
   'Signed by someone called April.', null, '{"nerve_hours": 1}', false),
  (39, 'flag-lanyard', 'Flag-Printed Lanyard', '国旗挂绳', 'keepsake', 0,
   'Nobody questions a person this patriotic.', null, '{"cash": 0.1}', false),
  (40, 'weekend-pass', 'Extra Long Weekend Pass', '超长周末通行证', 'perk', 0,
   'Two public holidays, one annual leave, nine days off.', null, '{"refill_hours": 24}', false),
  (41, 'santa-mug', 'Ugly Secret Santa Mug', '圣诞丑杯', 'keepsake', 0,
   'The gift limit was $10. They spent $2.', null, '{"throw": 2}', false)
on conflict (id) do nothing;

-- 11. Whoever beat the CEO while he was on Floor 5 has beaten that floor. They keep
--     their title and go on to Floor 6. Then wins from before they were counted,
--     and the new version for owners of the old keyboard or headphones who have
--     already beaten Floor 4 or 5.

update public.profiles set floor_unlocked = 6
where floor_unlocked = 5
  and (boss_wins -> '5' is not null or job_title = 'Clock-Out Legend 准点下班传说');

select public.record_beaten_floors(null);

with moved as (
  select i.user_id, i.quantity, old.id as old_id, new.id as new_id
  from public.items as old
  join public.items as new on new.id = old.replaced_by
  join public.player_inventory as i on i.item_id = old.id and i.quantity > 0
  join public.profiles as p on p.id = i.user_id
  where p.boss_wins -> new.floor::text is not null
),
worn as (
  update public.profiles as p set
    equipped_weapon_id = coalesce(
      (select m.new_id from moved as m where m.user_id = p.id and m.old_id = p.equipped_weapon_id),
      p.equipped_weapon_id
    ),
    equipped_armor_id = coalesce(
      (select m.new_id from moved as m where m.user_id = p.id and m.old_id = p.equipped_armor_id),
      p.equipped_armor_id
    )
  where p.id in (select user_id from moved)
),
given as (
  insert into public.player_inventory as i (user_id, item_id, quantity)
  select user_id, new_id, quantity from moved
  on conflict (user_id, item_id) do update set quantity = i.quantity + excluded.quantity
)
update public.player_inventory as i set quantity = 0
from moved as m
where i.user_id = m.user_id and i.item_id = m.old_id;

-- 12. Everyone picks a display name the next time they play. Nobody has one yet, so
--     name_key starts empty for all. Clearing it by hand makes a player pick again.

-- Display names. username holds the name. name_key is what makes it unique, worked
-- out by src/lib/display-name.ts, and stays null until the player has chosen one.
-- renamed_at is when the last New Name Card was used.
alter table public.profiles
  add column if not exists name_key text,
  add column if not exists renamed_at timestamptz;

create unique index if not exists profiles_name_key_idx on public.profiles (name_key);

-- Make the Data API notice the new columns and function right away.
notify pgrst, 'reload schema';

commit;

-- The only result to look for. It is not shown if anything above failed.
select 'Done. The database is up to date.' as result;
