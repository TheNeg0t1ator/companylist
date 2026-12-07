-- Run once in the Supabase SQL editor. One row per user per listing/company.
create table if not exists public.tracking (
  user_id    uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  kind       text        not null check (kind in ('jobs', 'companies')),
  item_id    text        not null check (length(item_id) <= 200),
  status     text        not null default '' check (length(status) <= 30),
  applied_on date,
  notes      text        not null default '' check (length(notes) <= 10000),
  updated_at timestamptz not null default now(),
  primary key (user_id, kind, item_id)
);

-- Without this, anyone holding the public key could read everything.
alter table public.tracking enable row level security;

drop policy if exists "own rows only" on public.tracking;
create policy "own rows only" on public.tracking
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
