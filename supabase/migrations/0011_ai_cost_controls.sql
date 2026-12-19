-- 0011_ai_cost_controls.sql — transactional per-user + app-wide daily & monthly AI limits
--
-- Extends 0005_ai_usage.sql (`public.ai_usage_daily`) with:
--   - public.ai_usage_user_monthly  (per-user monthly counter)
--   - public.ai_usage_app_daily     (application-wide daily counter)
--   - public.ai_usage_app_monthly   (application-wide monthly counter)
--   - public.ai_usage_check_and_hit (single transactional RPC checking all 4 limits
--     BEFORE incrementing, so denied requests never burn counters and concurrent
--     requests cannot race past configured budgets).
--
-- All tables enable RLS with NO policies: only the backend service role can access them.

create table if not exists public.ai_usage_user_monthly (
  user_id    uuid        not null references auth.users (id) on delete cascade,
  month      text        not null, -- YYYY-MM (UTC)
  count      integer     not null default 0 check (count >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, month)
);

alter table public.ai_usage_user_monthly enable row level security;

create table if not exists public.ai_usage_app_daily (
  day        date        primary key,
  count      integer     not null default 0 check (count >= 0),
  updated_at timestamptz not null default now()
);

alter table public.ai_usage_app_daily enable row level security;

create table if not exists public.ai_usage_app_monthly (
  month      text        primary key, -- YYYY-MM (UTC)
  count      integer     not null default 0 check (count >= 0),
  updated_at timestamptz not null default now()
);

alter table public.ai_usage_app_monthly enable row level security;

-- Atomic check-before-increment across all 4 budgets in one transaction.
-- Uses advisory transaction locks so concurrent bursts cannot race past limits.
create or replace function public.ai_usage_check_and_hit(
  p_user               uuid,
  p_day                date,
  p_month              text,
  p_user_daily_limit   integer,
  p_user_monthly_limit integer,
  p_app_daily_limit    integer,
  p_app_monthly_limit  integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_daily   integer := 0;
  v_user_monthly integer := 0;
  v_app_daily    integer := 0;
  v_app_monthly  integer := 0;
begin
  -- Serialize app-wide and per-user checks within this transaction.
  perform pg_advisory_xact_lock(hashtext('ai_usage_app:' || p_day::text));
  perform pg_advisory_xact_lock(hashtext('ai_usage_user:' || p_user::text || ':' || p_month));

  select coalesce(count, 0) into v_user_daily
    from public.ai_usage_daily
   where user_id = p_user and day = p_day;

  select coalesce(count, 0) into v_user_monthly
    from public.ai_usage_user_monthly
   where user_id = p_user and month = p_month;

  select coalesce(count, 0) into v_app_daily
    from public.ai_usage_app_daily
   where day = p_day;

  select coalesce(count, 0) into v_app_monthly
    from public.ai_usage_app_monthly
   where month = p_month;

  if v_app_monthly >= p_app_monthly_limit then
    return jsonb_build_object(
      'allowed', false, 'reason', 'app_monthly_limit',
      'user_daily', v_user_daily, 'user_monthly', v_user_monthly,
      'app_daily', v_app_daily, 'app_monthly', v_app_monthly
    );
  end if;

  if v_app_daily >= p_app_daily_limit then
    return jsonb_build_object(
      'allowed', false, 'reason', 'app_daily_limit',
      'user_daily', v_user_daily, 'user_monthly', v_user_monthly,
      'app_daily', v_app_daily, 'app_monthly', v_app_monthly
    );
  end if;

  if v_user_monthly >= p_user_monthly_limit then
    return jsonb_build_object(
      'allowed', false, 'reason', 'user_monthly_limit',
      'user_daily', v_user_daily, 'user_monthly', v_user_monthly,
      'app_daily', v_app_daily, 'app_monthly', v_app_monthly
    );
  end if;

  if v_user_daily >= p_user_daily_limit then
    return jsonb_build_object(
      'allowed', false, 'reason', 'user_daily_limit',
      'user_daily', v_user_daily, 'user_monthly', v_user_monthly,
      'app_daily', v_app_daily, 'app_monthly', v_app_monthly
    );
  end if;

  insert into public.ai_usage_daily (user_id, day, count)
  values (p_user, p_day, 1)
  on conflict (user_id, day)
  do update set count = public.ai_usage_daily.count + 1, updated_at = now()
  returning count into v_user_daily;

  insert into public.ai_usage_user_monthly (user_id, month, count)
  values (p_user, p_month, 1)
  on conflict (user_id, month)
  do update set count = public.ai_usage_user_monthly.count + 1, updated_at = now()
  returning count into v_user_monthly;

  insert into public.ai_usage_app_daily (day, count)
  values (p_day, 1)
  on conflict (day)
  do update set count = public.ai_usage_app_daily.count + 1, updated_at = now()
  returning count into v_app_daily;

  insert into public.ai_usage_app_monthly (month, count)
  values (p_month, 1)
  on conflict (month)
  do update set count = public.ai_usage_app_monthly.count + 1, updated_at = now()
  returning count into v_app_monthly;

  return jsonb_build_object(
    'allowed', true, 'reason', null,
    'user_daily', v_user_daily, 'user_monthly', v_user_monthly,
    'app_daily', v_app_daily, 'app_monthly', v_app_monthly
  );
end;
$$;

revoke all on function public.ai_usage_check_and_hit(uuid, date, text, integer, integer, integer, integer) from public;
revoke all on function public.ai_usage_check_and_hit(uuid, date, text, integer, integer, integer, integer) from anon;
revoke all on function public.ai_usage_check_and_hit(uuid, date, text, integer, integer, integer, integer) from authenticated;
