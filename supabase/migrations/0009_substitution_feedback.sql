-- Offline Intelligent Grocery Substitutions: persisted user accept/reject history.
-- Stores only normalized ingredient keys and decision counters; RLS isolates every user.

create table if not exists public.substitution_feedback (
  id                     text primary key,
  user_id                uuid not null references auth.users(id) on delete cascade,
  original_normalized    text not null,
  replacement_normalized text not null,
  accepted_count         integer not null default 0 check (accepted_count >= 0),
  rejected_count         integer not null default 0 check (rejected_count >= 0),
  last_decision          text not null check (last_decision in ('accepted', 'rejected')),
  updated_at             timestamptz not null default now(),
  unique (user_id, original_normalized, replacement_normalized)
);

create index if not exists substitution_feedback_user_idx
  on public.substitution_feedback (user_id, original_normalized);

alter table public.substitution_feedback enable row level security;

drop policy if exists "substitution_feedback_owner_all" on public.substitution_feedback;
create policy "substitution_feedback_owner_all"
  on public.substitution_feedback
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
