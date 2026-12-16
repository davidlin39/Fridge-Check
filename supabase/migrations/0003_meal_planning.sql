-- 0003_meal_planning.sql — Phase 6: weekly planner, cooked-meal tracking,
-- and dietary preferences.
--
-- Design notes:
-- * Meal-plan entries are stored as JSONB inside meal_plans — entries are a
--   value object of the plan, always written atomically by the client's
--   replay-diff sync; a separate table would add join bookkeeping without
--   any query benefit at this scale.
-- * meal_consumption_history is append-only like purchase_history and uses
--   batch_id for idempotency: a retried "mark as cooked" is a no-op.
-- * Shopping contributions live on shopping_list_items.contributions —
--   they're a property of the row, not a join table.
-- Safe to re-apply: CREATE ... IF NOT EXISTS / DROP POLICY IF EXISTS first.

-- ── meal_plans ───────────────────────────────────────────────────────────

create table if not exists public.meal_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- ISO date of the plan's Monday; one plan per user per week.
  week_start date not null,
  entries jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, week_start)
);

create index if not exists meal_plans_user_week on public.meal_plans (user_id, week_start desc);

drop trigger if exists meal_plans_updated_at on public.meal_plans;
create trigger meal_plans_updated_at
  before update on public.meal_plans
  for each row execute function public.set_updated_at();

alter table public.meal_plans enable row level security;

drop policy if exists "meal_plans_select" on public.meal_plans;
create policy "meal_plans_select" on public.meal_plans
  for select using (auth.uid() = user_id);
drop policy if exists "meal_plans_insert" on public.meal_plans;
create policy "meal_plans_insert" on public.meal_plans
  for insert with check (auth.uid() = user_id);
drop policy if exists "meal_plans_update" on public.meal_plans;
create policy "meal_plans_update" on public.meal_plans
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "meal_plans_delete" on public.meal_plans;
create policy "meal_plans_delete" on public.meal_plans
  for delete using (auth.uid() = user_id);

-- ── meal_consumption_history ─────────────────────────────────────────────

create table if not exists public.meal_consumption_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- Plan entry this consumption fulfilled (jsonb entry id, not an FK).
  entry_id text,
  -- Idempotency key — one deduction batch per cook event.
  batch_id text not null,
  meal_name text not null,
  servings integer not null default 1 check (servings > 0),
  ingredients jsonb not null default '[]'::jsonb,
  cooked_at timestamptz not null default now()
);

-- One row per (user, batch) — duplicate confirms are a no-op.
create unique index if not exists meal_consumption_user_batch
  on public.meal_consumption_history (user_id, batch_id);
create index if not exists meal_consumption_user_time
  on public.meal_consumption_history (user_id, cooked_at desc);

alter table public.meal_consumption_history enable row level security;

drop policy if exists "meal_consumption_select" on public.meal_consumption_history;
create policy "meal_consumption_select" on public.meal_consumption_history
  for select using (auth.uid() = user_id);
drop policy if exists "meal_consumption_insert" on public.meal_consumption_history;
create policy "meal_consumption_insert" on public.meal_consumption_history
  for insert with check (auth.uid() = user_id);
drop policy if exists "meal_consumption_delete" on public.meal_consumption_history;
create policy "meal_consumption_delete" on public.meal_consumption_history
  for delete using (auth.uid() = user_id);

-- ── dietary_preferences (one row per user) ───────────────────────────────

create table if not exists public.dietary_preferences (
  user_id uuid primary key references auth.users (id) on delete cascade,
  tags text[] not null default '{}',
  max_minutes integer check (max_minutes is null or max_minutes > 0),
  updated_at timestamptz not null default now()
);

drop trigger if exists dietary_prefs_updated_at on public.dietary_preferences;
create trigger dietary_prefs_updated_at
  before update on public.dietary_preferences
  for each row execute function public.set_updated_at();

alter table public.dietary_preferences enable row level security;

drop policy if exists "dietary_prefs_select" on public.dietary_preferences;
create policy "dietary_prefs_select" on public.dietary_preferences
  for select using (auth.uid() = user_id);
drop policy if exists "dietary_prefs_upsert" on public.dietary_preferences;
create policy "dietary_prefs_upsert" on public.dietary_preferences
  for insert with check (auth.uid() = user_id);
drop policy if exists "dietary_prefs_update" on public.dietary_preferences;
create policy "dietary_prefs_update" on public.dietary_preferences
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ── shopping_list_items.contributions ────────────────────────────────────

alter table public.shopping_list_items
  add column if not exists contributions text[];

-- ── cook_meal RPC ────────────────────────────────────────────────────────
-- Transactional: records the consumption, deducts inventory (clamped ≥ 0),
-- and marks the plan entry cooked — or does nothing when the batch id was
-- already consumed. p_deductions: [{ "itemId": uuid, "amount": number }].

create or replace function public.cook_meal(
  p_batch_id text,
  p_entry_id text,
  p_meal_name text,
  p_servings integer,
  p_ingredients jsonb,
  p_deductions jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  d jsonb;
begin
  -- Idempotency: same batch_id → already cooked, do nothing.
  if exists (
    select 1 from public.meal_consumption_history
    where user_id = auth.uid() and batch_id = p_batch_id
  ) then
    return;
  end if;

  insert into public.meal_consumption_history
    (user_id, entry_id, batch_id, meal_name, servings, ingredients)
  values
    (auth.uid(), p_entry_id, p_batch_id, p_meal_name,
     greatest(1, p_servings), coalesce(p_ingredients, '[]'::jsonb));

  for d in select * from jsonb_array_elements(coalesce(p_deductions, '[]'::jsonb))
  loop
    update public.inventory_items
      set quantity = greatest(0, quantity - (d->>'amount')::numeric)
      where id = (d->>'itemId')::uuid
        and user_id = auth.uid();
  end loop;

  if p_entry_id is not null then
    update public.meal_plans mp
      set entries = (
        select jsonb_agg(
          case when e->>'id' = p_entry_id
            then e || jsonb_build_object('cookedAt', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
            else e end)
        from jsonb_array_elements(mp.entries) e)
      where mp.user_id = auth.uid()
        and exists (
          select 1 from jsonb_array_elements(mp.entries) e
          where e->>'id' = p_entry_id);
  end if;
end;
$$;

revoke all on function public.cook_meal(text, text, text, integer, jsonb, jsonb) from public;
grant execute on function public.cook_meal(text, text, text, integer, jsonb, jsonb)
  to authenticated;
