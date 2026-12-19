-- 0008_store_preferences.sql — personalized store preferences & shopping trips
--
-- Reuses existing public.saved_stores and public.purchase_history tables.
-- Adds:
--   1. public.store_preferences — per-user primary store, personalization toggle, max travel distance
--   2. public.shopping_trips — completed shopping trips linked to saved_stores & purchase batches
--   3. optional store_id / shopping_trip_id links on public.purchase_history
--
-- Row Level Security enabled on every new table; users can only access their own rows.
-- Idempotent: safe to re-apply.

-- ---------------------------------------------------------------------------
-- store_preferences — one row per user
-- ---------------------------------------------------------------------------
create table if not exists public.store_preferences (
  user_id                 uuid        primary key references auth.users (id) on delete cascade,
  primary_store_id        uuid        references public.saved_stores (id) on delete set null,
  personalization_enabled boolean     not null default true,
  max_distance_miles      integer     not null default 10
                                      check (max_distance_miles in (1, 3, 5, 10, 25)),
  updated_at              timestamptz not null default now()
);

alter table public.store_preferences enable row level security;

drop policy if exists "store_prefs_own" on public.store_preferences;
create policy "store_prefs_own" on public.store_preferences
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- shopping_trips — completed shopping trips (idempotent on user_id + batch_id)
-- ---------------------------------------------------------------------------
create table if not exists public.shopping_trips (
  id          uuid        primary key default gen_random_uuid(),
  user_id     uuid        not null references auth.users (id) on delete cascade,
  batch_id    text        not null,
  store_id    uuid        references public.saved_stores (id) on delete set null,
  store_name  text        not null,
  shopped_at  timestamptz not null default now(),
  item_count  integer     not null default 0 check (item_count >= 0),
  total_spend numeric     check (total_spend is null or total_spend >= 0),
  items       jsonb       not null default '[]'::jsonb,
  created_at  timestamptz not null default now()
);

create unique index if not exists shopping_trips_user_batch_idx
  on public.shopping_trips (user_id, batch_id);

create index if not exists shopping_trips_user_date_idx
  on public.shopping_trips (user_id, shopped_at desc);

create index if not exists shopping_trips_user_store_idx
  on public.shopping_trips (user_id, store_id, shopped_at desc);

alter table public.shopping_trips enable row level security;

drop policy if exists "shopping_trips_own" on public.shopping_trips;
create policy "shopping_trips_own" on public.shopping_trips
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- purchase_history — link purchases to store & shopping trip (backward-compatible)
-- ---------------------------------------------------------------------------
alter table public.purchase_history
  add column if not exists store_id uuid references public.saved_stores (id) on delete set null;

alter table public.purchase_history
  add column if not exists shopping_trip_id uuid references public.shopping_trips (id) on delete set null;

create index if not exists purchase_history_user_store_idx
  on public.purchase_history (user_id, store_id, purchased_at desc);
