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
  kind text not null check (kind in ('consumable', 'weapon', 'armor')),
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
  min_level integer not null default 1
);

create table if not exists public.bosses (
  id integer primary key,
  floor integer not null unique check (floor between 1 and 5),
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
  wait_minutes integer not null default 0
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
  floor_unlocked integer not null default 1 check (floor_unlocked between 1 and 5),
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
  drinks_day date
);

-- `create table if not exists` skips columns on a database that already has the table.
alter table public.profiles
  add column if not exists life_updated_at timestamptz not null default now(),
  add column if not exists version bigint not null default 0,
  add column if not exists xp_curve smallint not null default 1,
  add column if not exists boss_ready_at jsonb not null default '{}',
  add column if not exists drinks_today integer not null default 0,
  add column if not exists drinks_day date;

alter table public.profiles alter column xp type bigint;

alter table public.bosses
  add column if not exists repeat_cash_reward integer not null default 0,
  add column if not exists repeat_xp_reward integer not null default 0,
  add column if not exists wait_minutes integer not null default 0;

create table if not exists public.player_inventory (
  user_id uuid not null references public.profiles (id) on delete cascade,
  item_id integer not null references public.items (id),
  quantity integer not null default 0 check (quantity >= 0),
  primary key (user_id, item_id)
);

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

-- Saves one finished action: the profile, the item it added or used, and the
-- memo. All of it is saved or none of it is. Returns false, saving nothing,
-- when the player changed after p_version was read. The caller then starts the
-- action again from the fresh row.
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
  n public.profiles;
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
    updated_at = now()
  where id = p_user;

  if p_delta > 0 then
    insert into public.player_inventory as i (user_id, item_id, quantity)
    values (p_user, p_item, p_delta)
    on conflict (user_id, item_id)
      do update set quantity = i.quantity + excluded.quantity;
  elsif p_delta < 0 then
    update public.player_inventory
    set quantity = quantity + p_delta
    where user_id = p_user and item_id = p_item and quantity >= -p_delta;
    if not found then
      raise exception 'Player does not have item %.', p_item;
    end if;
  end if;

  insert into public.action_logs (user_id, kind, message)
  values (p_user, p_kind, p_message);

  return true;
end;
$$;

-- Only the server may save. A player who could call this could set their own cash.
revoke execute on function public.commit_action(uuid, bigint, jsonb, integer, integer, text, text)
  from public, anon, authenticated;
revoke execute on function public.bump_profile_version() from public, anon, authenticated;
grant execute on function public.commit_action(uuid, bigint, jsonb, integer, integer, text, text)
  to service_role;

-- Row Level Security: clients may read their own rows and public catalogs.
-- They cannot write cash, bars, inventory, or logs. Mutations use the
-- service role from Server Actions after the session is verified.

alter table public.items enable row level security;
alter table public.bosses enable row level security;
alter table public.profiles enable row level security;
alter table public.player_inventory enable row level security;
alter table public.action_logs enable row level security;

drop policy if exists "items are readable" on public.items;
create policy "items are readable"
  on public.items for select
  to authenticated
  using (true);

drop policy if exists "bosses are readable" on public.bosses;
create policy "bosses are readable"
  on public.bosses for select
  to authenticated
  using (true);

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
  (7, 'stapler', 'Office Stapler', '订书机', 'weapon', 50,
   'Starter weapon. Surprisingly persuasive in a performance review.',
   0, 0, 0, false, false, 2, 0, 0, 1, 1),
  (8, 'mechanical-keyboard', 'Mechanical Keyboard', '机械键盘', 'weapon', 400,
   'Clack damage. The whole floor hears your combo.',
   0, 0, 0, false, false, 8, 0, 2, 2, 2),
  (9, 'company-lanyard', 'Company Lanyard', '工牌挂绳', 'armor', 40,
   'Starter armor. It does not stop emails, but it feels official.',
   0, 0, 0, false, false, 0, 2, 0, 0, 1),
  (10, 'noise-canceling-headphones', 'Noise-Canceling Headphones', '降噪耳机', 'armor', 350,
   'Blocks open-office damage and the CEO''s "quick sync".',
   0, 0, 0, false, false, 0, 7, 1, 0, 2)
on conflict (id) do nothing;

insert into public.bosses (
  id, floor, name, name_zh, hp, strength, defense, speed, dexterity,
  cash_reward, xp_reward, job_title, repeat_cash_reward, repeat_xp_reward, wait_minutes
) values
  (1, 1, 'Floor 1 Senior', '一楼前辈', 42, 12, 8, 10, 9, 90, 45, 'Associate 专员', 30, 15, 60),
  (2, 2, 'Floor 2 Manager', '二楼经理', 80, 20, 16, 14, 14, 160, 80, 'Senior Associate 高级专员', 50, 25, 90),
  (3, 3, 'Floor 3 Director', '三楼总监', 180, 45, 40, 30, 30, 260, 130, 'Supervisor 主管', 90, 45, 120),
  (4, 4, 'Floor 4 VP', '四楼副总裁', 450, 100, 90, 60, 60, 400, 200, 'Manager 经理', 130, 65, 150),
  (5, 5, 'Floor 5 CEO', '五楼总裁', 1000, 190, 170, 110, 110, 700, 350, 'Clock-Out Legend 准点下班传说', 230, 115, 180)
on conflict (id) do nothing;
