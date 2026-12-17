-- 0005_ai_usage.sql — persistent daily AI usage accounting (Phase 8)
--
-- The backend calls the ai_usage_hit RPC once per authenticated AI request
-- before invoking the model. The function is `security definer` and the
-- table has NO permissive policies, so authenticated users cannot read or
-- inflate counters — only the service role (which bypasses RLS) can.
-- Idempotent: safe to re-apply.

create table if not exists public.ai_usage_daily (
  user_id    uuid        not null references auth.users (id) on delete cascade,
  day        date        not null,
  count      integer     not null default 0 check (count >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);

alter table public.ai_usage_daily enable row level security;
-- No select/insert/update/delete policies on purpose: direct table access
-- is denied to `anon`/`authenticated`; the backend uses the service role.

create index if not exists ai_usage_daily_day_idx
  on public.ai_usage_daily (day);

-- Atomic increment-and-return. Runs as the function owner so the
-- service-role caller can write; counts attempts (call before the model).
create or replace function public.ai_usage_hit(p_user uuid, p_day date)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  insert into public.ai_usage_daily (user_id, day, count)
  values (p_user, p_day, 1)
  on conflict (user_id, day)
  do update set count = public.ai_usage_daily.count + 1,
                updated_at = now()
  returning count into v_count;
  return v_count;
end;
$$;

-- Only the service role may execute it.
revoke all on function public.ai_usage_hit(uuid, date) from public;
revoke all on function public.ai_usage_hit(uuid, date) from anon;
revoke all on function public.ai_usage_hit(uuid, date) from authenticated;
