-- Run once in the Supabase SQL Editor. Safe to rerun.
begin;
create table if not exists public.focus_sessions (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  revision bigint not null default 1 check (revision > 0),
  state jsonb not null check (jsonb_typeof(state) = 'object' and octet_length(state::text) <= 262144)
);
alter table public.focus_sessions enable row level security;
revoke all on public.focus_sessions from public, anon, authenticated;
grant select, insert, update (revision,state) on public.focus_sessions to authenticated;
drop policy if exists own_focus on public.focus_sessions;
create policy own_focus on public.focus_sessions for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime'
    and schemaname='public' and tablename='focus_sessions') then
    alter publication supabase_realtime add table public.focus_sessions;
  end if;
end $$;
commit;
