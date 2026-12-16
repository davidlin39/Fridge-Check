-- Fridge Check — Phase 5 personalization.
-- Depends on 0001_init.sql. Idempotent: safe to re-apply.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- ingredient_preferences — per-user overrides + dismissed recommendations
--
-- preference:
--   'always' — always keep stocked (manual staple)
--   'never'  — never recommend this ingredient
-- dismissed_until hides a recommendation independently of preference.
-- ---------------------------------------------------------------------------
create table if not exists public.ingredient_preferences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  normalized_name text not null,
  display_name text not null,
  preference text
    check (preference is null or preference in ('always', 'never')),
  preferred_quantity numeric,
  preferred_unit text,
  dismissed_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists ingredient_prefs_user_name_idx
  on public.ingredient_preferences (user_id, normalized_name);
create index if not exists ingredient_prefs_user_idx
  on public.ingredient_preferences (user_id);

alter table public.ingredient_preferences enable row level security;

-- Policies are dropped then recreated so this file can be re-applied.
drop policy if exists "ingprefs_select_own" on public.ingredient_preferences;
create policy "ingprefs_select_own" on public.ingredient_preferences
  for select using (auth.uid() = user_id);
drop policy if exists "ingprefs_insert_own" on public.ingredient_preferences;
create policy "ingprefs_insert_own" on public.ingredient_preferences
  for insert with check (auth.uid() = user_id);
drop policy if exists "ingprefs_update_own" on public.ingredient_preferences;
create policy "ingprefs_update_own" on public.ingredient_preferences
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "ingprefs_delete_own" on public.ingredient_preferences;
create policy "ingprefs_delete_own" on public.ingredient_preferences
  for delete using (auth.uid() = user_id);

-- updated_at maintenance
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists ingredient_prefs_updated_at on public.ingredient_preferences;
create trigger ingredient_prefs_updated_at
  before update on public.ingredient_preferences
  for each row execute function public.set_updated_at();
