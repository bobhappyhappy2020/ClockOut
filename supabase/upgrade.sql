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

alter table public.profiles
  add column if not exists life_updated_at timestamptz not null default now(),
  add column if not exists version bigint not null default 0,
  add column if not exists xp_curve smallint not null default 1,
  add column if not exists boss_ready_at jsonb not null default '{}',
  add column if not exists drinks_today integer not null default 0,
  add column if not exists drinks_day date;

-- Levels now cost more XP each, so totals can outgrow an integer.
alter table public.profiles alter column xp type bigint;

alter table public.bosses
  add column if not exists repeat_cash_reward integer not null default 0,
  add column if not exists repeat_xp_reward integer not null default 0,
  add column if not exists wait_minutes integer not null default 0;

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
  repeat_cash_reward = v.repeat_cash,
  repeat_xp_reward = v.repeat_xp,
  wait_minutes = v.wait
from (values
  (1, 42, 12, 8, 10, 9, 30, 15, 60),
  (2, 80, 20, 16, 14, 14, 50, 25, 90),
  (3, 180, 45, 40, 30, 30, 90, 45, 120),
  (4, 450, 100, 90, 60, 60, 130, 65, 150),
  (5, 1000, 190, 170, 110, 110, 230, 115, 180)
) as v (floor, hp, strength, defense, speed, dexterity, repeat_cash, repeat_xp, wait)
where b.floor = v.floor and b.wait_minutes = 0 and b.repeat_xp_reward = 0;

-- Make the Data API notice the new columns and function right away.
notify pgrst, 'reload schema';

commit;
