-- CLOCK OUT (打卡下班) schema
-- Apply in the Supabase SQL editor after creating the project.
-- Safe to re-run seed inserts (ON CONFLICT DO NOTHING).

create extension if not exists "pgcrypto";

-- Catalog tables first so profiles can reference equipped gear.

create table if not exists public.items (
  id integer primary key,
  slug text not null unique,
  name text not null,
  name_zh text not null,
  kind text not null check (kind in ('consumable', 'weapon', 'armor', 'perk', 'valuable', 'keepsake')),
  price integer not null check (price >= 0),
  description text not null,
  energy_delta integer not null default 0,
  happy_delta integer not null default 0,
  life_delta integer not null default 0,
  clears_hospital boolean not null default false,
  clears_jail boolean not null default false,
  str_bonus integer not null default 0,
  def_bonus integer not null default 0,
  spd_bonus integer not null default 0,
  dex_bonus integer not null default 0,
  min_level integer not null default 1,
  floor integer,
  rarity text,
  effects jsonb not null default '{}',
  sold boolean not null default true,
  replaced_by integer references public.items (id)
);

create table if not exists public.bosses (
  id integer primary key,
  floor integer not null unique check (floor >= 1),
  name text not null,
  name_zh text not null,
  hp integer not null,
  strength integer not null,
  defense integer not null,
  speed integer not null,
  dexterity integer not null,
  cash_reward integer not null,
  xp_reward integer not null,
  job_title text not null,
  repeat_cash_reward integer not null default 0,
  repeat_xp_reward integer not null default 0,
  wait_minutes integer not null default 0,
  suggested_level integer not null default 1,
  suggested_training integer not null default 0,
  signature jsonb,
  crit numeric not null default 0
);

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null,
  cash integer not null default 250 check (cash >= 0),
  xp bigint not null default 0 check (xp >= 0),
  level integer not null default 1 check (level >= 1),
  energy integer not null default 100 check (energy >= 0),
  energy_max integer not null default 100 check (energy_max > 0),
  nerve integer not null default 15 check (nerve >= 0),
  nerve_max integer not null default 15 check (nerve_max > 0),
  happy integer not null default 50 check (happy >= 0),
  happy_max integer not null default 100 check (happy_max > 0),
  life integer not null default 100 check (life >= 0),
  life_max integer not null default 100 check (life_max > 0),
  strength integer not null default 10 check (strength >= 1),
  defense integer not null default 10 check (defense >= 1),
  speed integer not null default 10 check (speed >= 1),
  dexterity integer not null default 10 check (dexterity >= 1),
  job_title text not null default 'Intern 实习生',
  floor_unlocked integer not null default 1 check (floor_unlocked >= 1),
  equipped_weapon_id integer references public.items (id),
  equipped_armor_id integer references public.items (id),
  energy_updated_at timestamptz not null default now(),
  nerve_updated_at timestamptz not null default now(),
  jail_until timestamptz,
  hospital_until timestamptz,
  bathroom_ready_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  life_updated_at timestamptz not null default now(),
  version bigint not null default 0,
  xp_curve smallint not null default 1,
  boss_ready_at jsonb not null default '{}',
  drinks_today integer not null default 0,
  drinks_day date,
  boss_wins jsonb not null default '{}',
  drop_misses jsonb not null default '{}',
  payout_day date,
  event jsonb not null default '{}',
  boosts jsonb not null default '{}',
  achievements jsonb not null default '{}',
  counts jsonb,
  showcase jsonb not null default '[]'
);

-- `create table if not exists` skips columns on a database that already has the table.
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

alter table public.profiles alter column xp type bigint;

-- Display names. username holds the name. name_key is what makes it unique, worked
-- out by src/lib/display-name.ts, and stays null until the player has chosen one.
-- renamed_at is when the last New Name Card was used.
alter table public.profiles
  add column if not exists name_key text,
  add column if not exists renamed_at timestamptz;

create unique index if not exists profiles_name_key_idx on public.profiles (name_key);

alter table public.bosses
  add column if not exists repeat_cash_reward integer not null default 0,
  add column if not exists repeat_xp_reward integer not null default 0,
  add column if not exists wait_minutes integer not null default 0,
  add column if not exists suggested_level integer not null default 1,
  add column if not exists suggested_training integer not null default 0,
  add column if not exists signature jsonb,
  add column if not exists crit numeric not null default 0;

alter table public.items
  add column if not exists floor integer,
  add column if not exists rarity text,
  add column if not exists effects jsonb not null default '{}',
  add column if not exists sold boolean not null default true,
  add column if not exists replaced_by integer references public.items (id);

create table if not exists public.player_inventory (
  user_id uuid not null references public.profiles (id) on delete cascade,
  item_id integer not null references public.items (id),
  quantity integer not null default 0 check (quantity >= 0),
  dropped integer not null default 0 check (dropped between 0 and quantity),
  upgrades integer not null default 0 check (upgrades >= 0),
  primary key (user_id, item_id)
);

alter table public.player_inventory
  add column if not exists dropped integer not null default 0
    check (dropped between 0 and quantity),
  add column if not exists upgrades integer not null default 0 check (upgrades >= 0);

create table if not exists public.action_logs (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null,
  message text not null,
  created_at timestamptz not null default now()
);

create index if not exists action_logs_user_created_idx
  on public.action_logs (user_id, created_at desc);

-- Signup trigger: one profile per auth user, including Google + email linking.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  chosen_name text;
begin
  chosen_name := coalesce(
    nullif(new.raw_user_meta_data ->> 'username', ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'worker'
  );

  insert into public.profiles (id, username)
  values (new.id, chosen_name)
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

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

-- Row Level Security: clients may read their own rows and public catalogs.
-- They cannot write cash, bars, inventory, or logs. Mutations use the
-- service role from Server Actions after the session is verified.

alter table public.items enable row level security;
alter table public.bosses enable row level security;
alter table public.profiles enable row level security;
alter table public.player_inventory enable row level security;
alter table public.action_logs enable row level security;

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

drop policy if exists "players read own profile" on public.profiles;
create policy "players read own profile"
  on public.profiles for select
  to authenticated
  using (auth.uid() = id);

drop policy if exists "players read own inventory" on public.player_inventory;
create policy "players read own inventory"
  on public.player_inventory for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "players read own logs" on public.action_logs;
create policy "players read own logs"
  on public.action_logs for select
  to authenticated
  using (auth.uid() = user_id);

revoke insert, update, delete on public.items from anon, authenticated;
revoke insert, update, delete on public.bosses from anon, authenticated;
revoke insert, update, delete on public.profiles from anon, authenticated;
revoke insert, update, delete on public.player_inventory from anon, authenticated;
revoke insert, update, delete on public.action_logs from anon, authenticated;

grant select on public.items to authenticated;
grant select on public.bosses to authenticated;
grant select on public.profiles to authenticated;
grant select on public.player_inventory to authenticated;
grant select on public.action_logs to authenticated;

-- service_role bypasses RLS but still needs table grants. New Supabase
-- projects (and tables created after 2026-10-30) do not grant these by default.
grant select, insert, update, delete on public.items to service_role;
grant select, insert, update, delete on public.bosses to service_role;
grant select, insert, update, delete on public.profiles to service_role;
grant select, insert, update, delete on public.player_inventory to service_role;
grant select, insert, update, delete on public.action_logs to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Seed items
insert into public.items (
  id, slug, name, name_zh, kind, price, description,
  energy_delta, happy_delta, life_delta, clears_hospital, clears_jail,
  str_bonus, def_bonus, spd_bonus, dex_bonus, min_level
) values
  (1, 'iced-americano', 'Iced Americano', '冰美式', 'consumable', 25,
   'Restores Coffee / Sanity. The unofficial office IV drip.',
   25, 0, 0, false, false, 0, 0, 0, 0, 1),
  (2, 'bubble-tea', 'Bubble Tea', '珍珠奶茶', 'consumable', 40,
   'A little caffeine, a lot of tapioca. Coffee and Morale both tick up.',
   15, 18, 0, false, false, 0, 0, 0, 0, 1),
  (3, 'snacks', 'Desk Snacks', '工位零食', 'consumable', 15,
   'Shrimp chips from the bottom drawer. Morale up, crumbs everywhere.',
   0, 22, 0, false, false, 0, 0, 0, 0, 1),
  (4, 'desk-gadgets', 'Desk Gadgets', '桌面小物', 'consumable', 80,
   'A tiny plant and a RGB mousepad. Work-life balance in plastic form.',
   0, 70, 0, false, false, 0, 0, 0, 0, 1),
  (5, 'fake-mc', 'Fake MC', '假病假单', 'consumable', 120,
   'A suspiciously neat medical certificate. Ends Burnout Ward early.',
   0, 0, 0, true, false, 0, 0, 0, 0, 1),
  (6, 'efficient-pill', 'Efficient Pill', '高效药', 'consumable', 150,
   'Suddenly you look extremely productive. Escape HR Detention / PIP.',
   0, 0, 0, false, true, 0, 0, 0, 0, 1),
  (8, 'mechanical-keyboard', 'Mechanical Keyboard', '机械键盘', 'weapon', 400,
   'Clack damage. The whole floor hears your combo.',
   0, 0, 0, false, false, 8, 0, 2, 2, 2),
  (10, 'noise-canceling-headphones', 'Noise-Canceling Headphones', '降噪耳机', 'armor', 350,
   'Blocks open-office damage and the CEO''s "quick sync".',
   0, 0, 0, false, false, 0, 7, 1, 0, 2)
on conflict (id) do nothing;

-- Gear: `floor` drops it, and has to be beaten to buy or wear it.
insert into public.items (
  id, slug, name, name_zh, kind, price, description,
  str_bonus, def_bonus, spd_bonus, dex_bonus, floor, rarity, effects
) values
  (7, 'broken-stapler', 'Broken Stapler', '坏掉的订书机', 'weapon', 50,
   'Jams at the worst moment. Sometimes a rusty staple finds an eye.', 6, 0, 0, 1, 1, 'common', '{"jam": 0.15, "crit": 0.1}'),
  (9, 'hoodie', 'Oversized Company Hoodie', '宽大卫衣', 'armor', 40,
   'Hides your snacks and your tears.', 0, 6, 0, 0, 1, 'common', '{}'),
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

-- Loot from the higher floors. `floor` has to be beaten to buy it. The watch has the
-- price of a real one, and sells for the same small share of it as spare gear.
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

-- Only for players who had these before gear came in tiers. See upgrade.sql.
update public.items set sold = false, replaced_by = 13 where id = 8;
update public.items set sold = false, replaced_by = 18 where id = 10;

insert into public.bosses (
  id, floor, name, name_zh, hp, strength, defense, speed, dexterity,
  cash_reward, xp_reward, job_title, repeat_cash_reward, repeat_xp_reward, wait_minutes,
  suggested_level, suggested_training, signature
) values
  (1, 1, 'The Micro-managing Senior', '老油条前辈', 42, 12, 8, 10, 9, 90, 45, 'Associate 专员', 30, 15, 60,
   1, 0, '{"chance": 0.2, "type": "call", "damage": 0.05, "lose_turn": 1}'),
  (2, 2, 'The Blame-Shifting Team Lead', '甩锅组长', 80, 20, 16, 14, 14, 160, 80, 'Senior Associate 高级专员', 50, 25, 90,
   2, 20, '{"chance": 0.2, "type": "gossip", "damage": 0.05, "bounce": true}'),
  (3, 3, 'The "Family" HR Gatekeeper', '画饼HR', 180, 45, 40, 30, 30, 260, 130, 'Supervisor 主管', 90, 45, 120,
   4, 115, '{"chance": 0.2, "type": "gossip", "damage": 0.1, "lose_turn": 0.5}'),
  (4, 4, 'The PowerPoint Architect', 'PPT部门主管', 450, 100, 90, 60, 60, 400, 200, 'Manager 经理', 130, 65, 150,
   7, 330, '{"chance": 0.2, "type": "after-hours", "damage": 0.05, "hits": {"count": 4, "chance": 0.75}}'),
  (5, 5, 'The KPI Enforcer (Ops Manager)', 'KPI杀手', 1000, 190, 170, 110, 110, 700, 350, 'Senior Manager 高级经理', 230, 115, 180,
   13, 840, '{"chance": 0.2, "type": null, "damage": 0.06, "weaken": 3, "happy": 10}')
on conflict (id) do nothing;

-- The higher floors can hit for half as much again.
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
