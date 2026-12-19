-- 0006_saved_stores.sql — user's preferred grocery store references & personal labels
--
-- Stores only explicit user-saved store references (favorite / selected / personal label).
-- Never stores bulk third-party provider catalogs or continuous device location history.
-- Idempotent: safe to re-apply.

create table if not exists public.saved_stores (
  id          uuid             primary key default gen_random_uuid(),
  user_id     uuid             not null references auth.users (id) on delete cascade,
  name        text             not null,
  label       text,
  address     text,
  latitude    double precision,
  longitude   double precision,
  provider    text             not null default 'manual'
                               check (provider in ('apple-mapkit', 'manual')),
  provider_id text,
  favorite    boolean          not null default false,
  selected    boolean          not null default false,
  created_at  timestamptz      not null default now(),
  updated_at  timestamptz      not null default now()
);

create index if not exists saved_stores_user_idx
  on public.saved_stores (user_id, created_at desc);

alter table public.saved_stores enable row level security;

drop policy if exists "saved_stores_own" on public.saved_stores;
create policy "saved_stores_own"
  on public.saved_stores
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
