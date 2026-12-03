-- Auth sign-up may be open on a project. Demo controls must only work for the seeded demo accounts,
-- i.e. users that have a profile (profiles can only be created by the service role).
create or replace function public.demo_advance(p_minutes int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not exists (select 1 from public.profiles where id = auth.uid()) then raise exception 'forbidden'; end if;
  if p_minutes is null or p_minutes <= 0 or p_minutes > 60 * 24 * 7 then raise exception 'invalid_minutes'; end if;
  update public.demo_clock set offset_seconds = offset_seconds + p_minutes * 60 where id = 1;
  n := public.process_due_transactions();
  perform public.audit(auth.uid(), null, 'demo_advance', jsonb_build_object('minutes', p_minutes));
  return jsonb_build_object('demo_now', public.demo_now(), 'processed', n);
end $$;

create or replace function public.demo_reset() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.profiles where id = auth.uid()) then raise exception 'forbidden'; end if;
  delete from public.transactions where true;   -- experiment_events cascade; audit_log is kept (append-only)
  update public.accounts set available = initial_available, held = 0 where true;
  update public.demo_clock set offset_seconds = 0 where id = 1;
  perform public.audit(auth.uid(), null, 'demo_reset', '{}');
  return jsonb_build_object('demo_now', public.demo_now());
end $$;

-- list_recipients: same rule.
create or replace function public.list_recipients()
returns table(id uuid, name text, masked_no text)
language sql stable security definer set search_path = public as $$
  select a.id, a.name, a.masked_no from public.accounts a
   where a.is_simulated_recipient and exists (select 1 from public.profiles p where p.id = auth.uid())
   order by a.name;
$$;
