-- Historical Store Availability observations recorded from confirmed user activity.
-- Never represents live retailer inventory; RLS isolates every user.

create table if not exists public.store_availability_observations (
  id              text primary key,
  user_id         uuid not null references auth.users(id) on delete cascade,
  store_id        text,
  store_name      text not null,
  item_name       text not null,
  normalized_name text not null,
  status          text not null check (
    status in (
      'purchased',
      'available_not_purchased',
      'out_of_stock',
      'could_not_find',
      'skipped',
      'unknown'
    )
  ),
  observed_at     timestamptz not null default now()
);

create index if not exists store_availability_user_store_idx
  on public.store_availability_observations (user_id, store_name, normalized_name);

alter table public.store_availability_observations enable row level security;

drop policy if exists "store_availability_owner_all" on public.store_availability_observations;
create policy "store_availability_owner_all"
  on public.store_availability_observations
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
