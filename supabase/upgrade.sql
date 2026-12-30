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

alter table public.profiles
  add column if not exists life_updated_at timestamptz not null default now(),
  add column if not exists version bigint not null default 0,
  add column if not exists xp_curve smallint not null default 1,
  add column if not exists boss_ready_at jsonb not null default '{}',
  add column if not exists drinks_today integer not null default 0,
  add column if not exists drinks_day date,
  add column if not exists boss_wins jsonb not null default '{}',
  add column if not exists drop_misses jsonb not null default '{}';

-- Levels now cost more XP each, so totals can outgrow an integer.
alter table public.profiles alter column xp type bigint;

alter table public.bosses
  add column if not exists repeat_cash_reward integer not null default 0,
  add column if not exists repeat_xp_reward integer not null default 0,
  add column if not exists wait_minutes integer not null default 0,
  add column if not exists suggested_level integer not null default 1,
  add column if not exists suggested_training integer not null default 0,
  add column if not exists signature jsonb;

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

-- How many of the copies came from bosses. The rest were bought or given.
alter table public.player_inventory
  add column if not exists dropped integer not null default 0
    check (dropped between 0 and quantity);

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
-- the added copies came from a boss.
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
    updated_at = now()
  where id = p_user;

  for change in
    select x.item, x.delta, coalesce(x.dropped, 0) as dropped
    from jsonb_to_recordset(p_items) as x (item integer, delta integer, dropped integer)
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
        dropped = least(dropped, quantity + change.delta)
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
      and (
        f.floor < q.floor_unlocked
        -- The top floor has no next floor to unlock. Its title is the proof.
        or q.job_title = f.job_title
      )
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

-- Only the server may save. A player who could call this could set their own cash.
revoke execute on function public.commit_action(uuid, bigint, jsonb, jsonb, text, text)
  from public, anon, authenticated;
revoke execute on function public.commit_action(uuid, bigint, jsonb, integer, integer, text, text)
  from public, anon, authenticated;
revoke execute on function public.record_beaten_floors(uuid) from public, anon, authenticated;
revoke execute on function public.bump_profile_version() from public, anon, authenticated;
grant execute on function public.commit_action(uuid, bigint, jsonb, jsonb, text, text)
  to service_role;
grant execute on function public.commit_action(uuid, bigint, jsonb, integer, integer, text, text)
  to service_role;
grant execute on function public.record_beaten_floors(uuid) to service_role;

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

-- 6. Names for the first four bosses, and what every boss does besides hitting.

update public.bosses as b set name = v.name, name_zh = v.name_zh
from (values
  (1, 'Floor 1 Senior', 'The Micro-managing Senior', '老油条前辈'),
  (2, 'Floor 2 Manager', 'The Blame-Shifting Team Lead', '甩锅组长'),
  (3, 'Floor 3 Director', 'The "Family" HR Gatekeeper', '画饼HR'),
  (4, 'Floor 4 VP', 'The PowerPoint Architect', 'PPT部门主管')
) as v (floor, old_name, name, name_zh)
where b.floor = v.floor and b.name = v.old_name;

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

-- 8. Wins from before they were counted, then the new version for owners of the
--    old keyboard or headphones who have already beaten Floor 4 or 5.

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

-- Make the Data API notice the new columns and function right away.
notify pgrst, 'reload schema';

commit;
