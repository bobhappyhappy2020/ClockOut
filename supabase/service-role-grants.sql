-- CLOCK OUT: Data API grants for server-side mutations.
-- Run this in the Supabase SQL editor if schema.sql was already applied.
-- Safe to re-run.
--
-- service_role bypasses RLS, but PostgREST still requires table grants.
-- Without these, Server Actions fail with: permission denied for table profiles

grant select, insert, update, delete on public.items to service_role;
grant select, insert, update, delete on public.bosses to service_role;
grant select, insert, update, delete on public.profiles to service_role;
grant select, insert, update, delete on public.player_inventory to service_role;
grant select, insert, update, delete on public.action_logs to service_role;
grant usage, select on all sequences in schema public to service_role;
