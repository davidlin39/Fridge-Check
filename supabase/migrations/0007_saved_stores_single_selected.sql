-- 0007_saved_stores_single_selected.sql — enforce at most one selected store per user
--
-- Prevents conflicting multi-device store selections by normalizing any duplicate
-- selected rows, adding a partial unique index on (user_id) where selected = true,
-- and providing an atomic select_saved_store RPC.
-- Idempotent: safe to re-apply.

-- Clear older duplicate selected rows if any exist, keeping the most recently updated.
with ranked as (
  select
    id,
    row_number() over (partition by user_id order by updated_at desc, created_at desc, id desc) as rn
  from public.saved_stores
  where selected = true
)
update public.saved_stores s
set selected = false
from ranked r
where s.id = r.id and r.rn > 1;

create unique index if not exists saved_stores_one_selected_idx
  on public.saved_stores (user_id)
  where (selected = true);

create or replace function public.select_saved_store(p_store_id uuid)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'Not authenticated';
  end if;

  update public.saved_stores
  set selected = false, updated_at = now()
  where user_id = v_user_id and selected = true and id <> p_store_id;

  update public.saved_stores
  set selected = true, updated_at = now()
  where user_id = v_user_id and id = p_store_id;
end;
$$;
