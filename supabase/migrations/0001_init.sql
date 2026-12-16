-- Fridge Check — initial schema.
-- Apply with: supabase db push  (or paste into the SQL editor)
--
-- All user-owned tables have RLS enabled; every policy keys on
-- auth.uid() so a user can only ever touch their own rows.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- profiles — one row per auth user (created by trigger on sign-up)
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "profiles_select_own" on public.profiles
  for select using (auth.uid() = id);
create policy "profiles_insert_own" on public.profiles
  for insert with check (auth.uid() = id);
create policy "profiles_update_own" on public.profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);
create policy "profiles_delete_own" on public.profiles
  for delete using (auth.uid() = id);

-- ---------------------------------------------------------------------------
-- inventory_items — mirrors mobile InventoryItem
-- ---------------------------------------------------------------------------
create table if not exists public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  category text not null default 'other',
  quantity numeric not null default 1,
  unit text not null default 'count',
  low_at numeric not null default 1,
  location text not null default 'fridge'
    check (location in ('fridge', 'freezer', 'pantry')),
  staple boolean not null default false,
  expires_at timestamptz,
  added_at timestamptz not null default now()
);

-- Logical identity for dedupe/merge: same name in the same location is one row.
create unique index if not exists inventory_items_user_name_location_idx
  on public.inventory_items (user_id, lower(name), location);
create index if not exists inventory_items_user_idx
  on public.inventory_items (user_id);

alter table public.inventory_items enable row level security;

create policy "inventory_select_own" on public.inventory_items
  for select using (auth.uid() = user_id);
create policy "inventory_insert_own" on public.inventory_items
  for insert with check (auth.uid() = user_id);
create policy "inventory_update_own" on public.inventory_items
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "inventory_delete_own" on public.inventory_items
  for delete using (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- shopping_list_items — mirrors mobile ShoppingListItem
-- ---------------------------------------------------------------------------
create table if not exists public.shopping_list_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  category text not null default 'other',
  quantity numeric not null default 1,
  unit text not null default 'count',
  checked boolean not null default false,
  source text not null default 'manual'
    check (source in ('restock', 'meal', 'manual')),
  reason text,
  added_at timestamptz not null default now()
);

create unique index if not exists shopping_list_items_user_name_idx
  on public.shopping_list_items (user_id, lower(name)) where not checked;
create index if not exists shopping_list_items_user_idx
  on public.shopping_list_items (user_id);

alter table public.shopping_list_items enable row level security;

create policy "list_select_own" on public.shopping_list_items
  for select using (auth.uid() = user_id);
create policy "list_insert_own" on public.shopping_list_items
  for insert with check (auth.uid() = user_id);
create policy "list_update_own" on public.shopping_list_items
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "list_delete_own" on public.shopping_list_items
  for delete using (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- scan_history — confirmed scan detections only (photos are never stored)
-- ---------------------------------------------------------------------------
create table if not exists public.scan_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  source text not null check (source in ('camera', 'library')),
  detections jsonb not null default '[]'::jsonb
);

create index if not exists scan_history_user_idx
  on public.scan_history (user_id, created_at desc);

alter table public.scan_history enable row level security;

create policy "scans_select_own" on public.scan_history
  for select using (auth.uid() = user_id);
create policy "scans_insert_own" on public.scan_history
  for insert with check (auth.uid() = user_id);
create policy "scans_update_own" on public.scan_history
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "scans_delete_own" on public.scan_history
  for delete using (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- purchase_history — one row per purchased item; batch_id gives idempotency
-- ---------------------------------------------------------------------------
create table if not exists public.purchase_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  batch_id text not null,
  name text not null,
  category text not null default 'other',
  quantity numeric not null default 1,
  unit text not null default 'count',
  purchased_at timestamptz not null default now()
);

create unique index if not exists purchase_history_user_batch_idx
  on public.purchase_history (user_id, batch_id, lower(name));
create index if not exists purchase_history_user_idx
  on public.purchase_history (user_id, purchased_at desc);

alter table public.purchase_history enable row level security;

create policy "purchases_select_own" on public.purchase_history
  for select using (auth.uid() = user_id);
create policy "purchases_insert_own" on public.purchase_history
  for insert with check (auth.uid() = user_id);
create policy "purchases_update_own" on public.purchase_history
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "purchases_delete_own" on public.purchase_history
  for delete using (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- saved_recipes — bookmarked meals
-- ---------------------------------------------------------------------------
create table if not exists public.saved_recipes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  servings numeric not null default 4,
  prep_minutes numeric not null default 0,
  ingredients jsonb not null default '[]'::jsonb,
  instructions jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create unique index if not exists saved_recipes_user_name_idx
  on public.saved_recipes (user_id, lower(name));
create index if not exists saved_recipes_user_idx
  on public.saved_recipes (user_id);

alter table public.saved_recipes enable row level security;

create policy "recipes_select_own" on public.saved_recipes
  for select using (auth.uid() = user_id);
create policy "recipes_insert_own" on public.saved_recipes
  for insert with check (auth.uid() = user_id);
create policy "recipes_update_own" on public.saved_recipes
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "recipes_delete_own" on public.saved_recipes
  for delete using (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- Trigger: create a profile row when a user signs up
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, split_part(new.email, '@', 1))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- record_purchases — transactional + idempotent checkout
--
-- In one transaction: writes purchase rows, upserts inventory quantities,
-- and removes the checked list items. A repeated call with the same
-- batch_id is a no-op, so retries can't double-count.
-- ---------------------------------------------------------------------------
create or replace function public.record_purchases(
  p_batch_id text,
  p_items jsonb,
  p_list_item_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_batch_id is null
     or exists (
       select 1 from public.purchase_history
       where user_id = auth.uid() and batch_id = p_batch_id
     ) then
    return;
  end if;

  insert into public.purchase_history
    (id, user_id, batch_id, name, category, quantity, unit, purchased_at)
  select
    coalesce((i ->> 'id')::uuid, gen_random_uuid()),
    auth.uid(),
    p_batch_id,
    i ->> 'name',
    coalesce(i ->> 'category', 'other'),
    coalesce((i ->> 'quantity')::numeric, 1),
    coalesce(i ->> 'unit', 'count'),
    now()
  from jsonb_array_elements(p_items) as i;

  insert into public.inventory_items
    (user_id, name, category, quantity, unit, location, low_at)
  select
    auth.uid(),
    i ->> 'name',
    coalesce(i ->> 'category', 'other'),
    coalesce((i ->> 'quantity')::numeric, 1),
    coalesce(i ->> 'unit', 'count'),
    coalesce(i ->> 'location', 'fridge'),
    1
  from jsonb_array_elements(p_items) as i
  on conflict (user_id, lower(name), location)
  do update set
    quantity = public.inventory_items.quantity + excluded.quantity,
    category = excluded.category,
    unit = excluded.unit;

  delete from public.shopping_list_items
  where user_id = auth.uid() and id = any (p_list_item_ids);
end;
$$;

revoke all on function public.record_purchases(text, jsonb, uuid[]) from public;
grant execute on function public.record_purchases(text, jsonb, uuid[])
  to authenticated;

-- ---------------------------------------------------------------------------
-- delete_account — lets a user delete their own auth record
-- ---------------------------------------------------------------------------
create or replace function public.delete_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from auth.users where id = auth.uid();
end;
$$;

revoke all on function public.delete_account() from public;
grant execute on function public.delete_account() to authenticated;
