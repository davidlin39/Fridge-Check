-- 0004_predictions.sql — Phase 7: predictive restocking & consumption
-- intelligence.
--
-- Design notes:
-- * inventory_events records what has no other record — manual
--   corrections, discards, removals. Purchases, cooked meals, and scans
--   already live in their own tables; the client derives equivalent
--   events from them and dedupes on (kind, source_id) so nothing is
--   double-counted. Append-only.
-- * prediction_preferences is one row per user (shopping days, coverage,
--   reminder threshold, safety stock, notification opt-in).
-- * prediction_history stores forecast snapshots so accuracy can be
--   evaluated later against confirmed outcomes (resolved_at / outcome).
--   Append-only like the other history tables.
-- Safe to re-apply: CREATE ... IF NOT EXISTS / DROP POLICY IF EXISTS first.

-- ── inventory_events ─────────────────────────────────────────────────────

create table if not exists public.inventory_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  normalized_name text not null,
  display_name text not null,
  kind text not null check (kind in (
    'purchased', 'consumed', 'discarded', 'correction', 'observed', 'removed'
  )),
  quantity numeric,
  unit text,
  -- Links back to the source record (batch id, scan id) for dedupe.
  source_id text not null default '',
  occurred_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists inventory_events_user_name
  on public.inventory_events (user_id, normalized_name, occurred_at);
-- One stored event per source record per ingredient — replays are no-ops.
create unique index if not exists inventory_events_source
  on public.inventory_events (user_id, kind, source_id, normalized_name);

alter table public.inventory_events enable row level security;

drop policy if exists "inventory_events_select" on public.inventory_events;
create policy "inventory_events_select" on public.inventory_events
  for select using (auth.uid() = user_id);
drop policy if exists "inventory_events_insert" on public.inventory_events;
create policy "inventory_events_insert" on public.inventory_events
  for insert with check (auth.uid() = user_id);
drop policy if exists "inventory_events_update" on public.inventory_events;
create policy "inventory_events_update" on public.inventory_events
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "inventory_events_delete" on public.inventory_events;
create policy "inventory_events_delete" on public.inventory_events
  for delete using (auth.uid() = user_id);

-- ── prediction_preferences ───────────────────────────────────────────────

create table if not exists public.prediction_preferences (
  user_id uuid primary key references auth.users (id) on delete cascade,
  -- Weekday numbers 0=Sunday … 6=Saturday.
  shopping_days integer[] not null default '{6}',
  coverage_days integer not null default 7 check (coverage_days between 1 and 30),
  reminder_days integer not null default 3 check (reminder_days between 1 and 14),
  safety_days integer not null default 0 check (safety_days between 0 and 14),
  auto_suggest boolean not null default true,
  notifications_enabled boolean not null default false,
  updated_at timestamptz not null default now()
);

drop trigger if exists prediction_prefs_updated_at on public.prediction_preferences;
create trigger prediction_prefs_updated_at
  before update on public.prediction_preferences
  for each row execute function public.set_updated_at();

alter table public.prediction_preferences enable row level security;

drop policy if exists "prediction_prefs_select" on public.prediction_preferences;
create policy "prediction_prefs_select" on public.prediction_preferences
  for select using (auth.uid() = user_id);
drop policy if exists "prediction_prefs_insert" on public.prediction_preferences;
create policy "prediction_prefs_insert" on public.prediction_preferences
  for insert with check (auth.uid() = user_id);
drop policy if exists "prediction_prefs_update" on public.prediction_preferences;
create policy "prediction_prefs_update" on public.prediction_preferences
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "prediction_prefs_delete" on public.prediction_preferences;
create policy "prediction_prefs_delete" on public.prediction_preferences
  for delete using (auth.uid() = user_id);

-- ── prediction_history ───────────────────────────────────────────────────

create table if not exists public.prediction_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  normalized_name text not null,
  display_name text not null,
  -- When the forecast was made and what it claimed.
  predicted_at timestamptz not null,
  predicted_depletion_at timestamptz,
  daily_rate numeric,
  unit text not null default 'count',
  -- Filled in once a confirmed outcome resolves the forecast.
  resolved_at timestamptz,
  outcome text check (outcome in ('depleted', 'invalidated')),
  created_at timestamptz not null default now()
);

create index if not exists prediction_history_user_name
  on public.prediction_history (user_id, normalized_name, predicted_at desc);

alter table public.prediction_history enable row level security;

drop policy if exists "prediction_history_select" on public.prediction_history;
create policy "prediction_history_select" on public.prediction_history
  for select using (auth.uid() = user_id);
drop policy if exists "prediction_history_insert" on public.prediction_history;
create policy "prediction_history_insert" on public.prediction_history
  for insert with check (auth.uid() = user_id);
drop policy if exists "prediction_history_update" on public.prediction_history;
create policy "prediction_history_update" on public.prediction_history
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "prediction_history_delete" on public.prediction_history;
create policy "prediction_history_delete" on public.prediction_history
  for delete using (auth.uid() = user_id);
