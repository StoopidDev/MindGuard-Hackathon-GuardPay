-- AI prototype in SHADOW MODE: a score recorded next to each decision for reviewers only.
-- It never changes a level, a status or money. Only the service role (score-transfer Edge Function) writes it.
create table public.ai_scores (
  tx_id uuid primary key references public.transactions(id) on delete cascade, -- demo_reset clears it via cascade
  model_version text not null,
  probability numeric not null check (probability >= 0 and probability <= 1),
  top_factors jsonb not null default '[]',
  created_at timestamptz not null default now()
);
alter table public.ai_scores enable row level security;

-- Supabase grants new tables to client roles by default: take that back. No client policies => no client access.
revoke all on public.ai_scores from public, anon, authenticated;
grant select, insert on public.ai_scores to service_role;

-- Reviewer-only read, joined with the rules' decision for comparison. Masked destination as elsewhere.
create or replace function public.reviewer_ai_scores()
returns table(tx_id uuid, model_version text, probability numeric, top_factors jsonb,
              level text, status text, recipient_masked text, demo_created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_reviewer() then raise exception 'forbidden'; end if;
  return query
    select s.tx_id, s.model_version, s.probability, s.top_factors, t.level, t.status, r.masked_no, t.demo_created_at
      from public.ai_scores s
      join public.transactions t on t.id = s.tx_id
      join public.accounts r on r.id = t.recipient_account_id
     order by t.created_at desc limit 200;
end $$;

revoke execute on function public.reviewer_ai_scores() from public, anon, authenticated;
grant execute on function public.reviewer_ai_scores() to authenticated;
