-- GuardPay server-side functions. Every money change happens here, in one transaction,
-- with the affected rows locked. Clients can only call the functions granted at the bottom.

alter table public.transactions add column reconfirm_minutes int not null default 60;

-- ---------- helpers ----------
create or replace function public.demo_now() returns timestamptz
language sql stable security definer set search_path = public as $$
  select now() + make_interval(secs => (select offset_seconds from public.demo_clock where id = 1));
$$;

create or replace function public.is_reviewer() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'reviewer');
$$;

create or replace function public.audit(p_actor uuid, p_tx uuid, p_event text, p_detail jsonb)
returns void language sql security definer set search_path = public as $$
  insert into public.audit_log(actor, tx_id, event, detail) values (p_actor, p_tx, p_event, coalesce(p_detail, '{}'));
$$;

-- Lock two accounts in a fixed order (by id) to avoid deadlocks.
create or replace function public.lock_accounts(a uuid, b uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform 1 from public.accounts where id in (a, b) order by id for update;
end $$;

-- held -> recipient
create or replace function public.settle_held(p_tx public.transactions) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.lock_accounts(p_tx.sender_account_id, p_tx.recipient_account_id);
  update public.accounts set held = held - p_tx.amount where id = p_tx.sender_account_id;
  update public.accounts set available = available + p_tx.amount where id = p_tx.recipient_account_id;
end $$;

-- held -> back to sender
create or replace function public.release_held(p_tx public.transactions) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform 1 from public.accounts where id = p_tx.sender_account_id for update;
  update public.accounts set held = held - p_tx.amount, available = available + p_tx.amount
   where id = p_tx.sender_account_id;
end $$;

-- ---------- lazy expiry ----------
create or replace function public.process_due_transactions() returns int
language plpgsql security definer set search_path = public as $$
declare r public.transactions; n int := 0; t timestamptz := public.demo_now();
begin
  for r in select * from public.transactions
            where status = 'held' and hold_until <= t
            order by created_at for update loop
    update public.transactions set status = 'awaiting_reconfirm', updated_at = now() where id = r.id;
    perform public.audit(null, r.id, 'cooling_off_ended', jsonb_build_object('decision_deadline', r.decision_deadline));
    n := n + 1;
  end loop;

  for r in select * from public.transactions
            where status in ('awaiting_reconfirm','awaiting_review') and decision_deadline <= t
            order by created_at for update loop
    perform public.release_held(r);
    update public.transactions set status = 'expired', updated_at = now() where id = r.id;
    perform public.audit(null, r.id, 'expired_funds_released', jsonb_build_object('from_status', r.status));
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------- context for the risk API (service role only) ----------
create or replace function public.recipient_context(p_actor uuid, p_sender uuid, p_recipient uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s public.accounts; r public.accounts; rp public.recipient_profiles; total bigint;
begin
  select * into s from public.accounts where id = p_sender;
  select * into r from public.accounts where id = p_recipient;
  if s.id is null or s.owner_id is distinct from p_actor then
    return jsonb_build_object('error', 'sender_not_owned');
  end if;
  if r.id is null or r.id = s.id then
    return jsonb_build_object('error', 'invalid_recipient');
  end if;
  select * into rp from public.recipient_profiles where account_id = p_recipient;
  select coalesce(sum(amount), 0) into total from public.transactions
   where sender_account_id = p_sender and recipient_account_id = p_recipient
     and status not in ('cancelled','expired','blocked')
     and demo_created_at > public.demo_now() - interval '24 hours';
  return jsonb_build_object(
    'same_owner', r.owner_id is not null and r.owner_id = s.owner_id,
    'recent_total_24h', total,
    'available', s.available,
    'profile', case when rp.account_id is null then null else jsonb_build_object(
        'account_age_days', rp.account_age_days,
        'youth_senders_24h', rp.youth_senders_24h,
        'unique_senders_24h', rp.unique_senders_24h,
        'round_night_ratio', rp.round_night_ratio,
        'median_minutes_to_move_out', rp.median_minutes_to_move_out,
        'on_official_list', rp.on_official_list) end);
end $$;

-- ---------- apply the risk decision (service role only, called by the score-transfer Edge Function) ----------
create or replace function public.apply_decision(
  p_actor uuid, p_sender uuid, p_recipient uuid, p_amount bigint, p_key text, p_age_band text,
  p_level text, p_score int, p_reasons text[], p_latency_ms int,
  p_hold_minutes int, p_reconfirm_minutes int, p_review_minutes int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.accounts; tx public.transactions; t timestamptz := public.demo_now(); v_id uuid := gen_random_uuid();
        v_variant text; v_status text;
begin
  if p_amount is null or p_amount <= 0 then raise exception 'invalid_amount'; end if;
  if p_level not in ('low','medium','high','blocked') then raise exception 'invalid_level'; end if;
  if p_key is null or length(p_key) < 8 or length(p_key) > 100 then raise exception 'invalid_idempotency_key'; end if;

  -- Lock the sender first: serialises every request from this account, so a repeated key
  -- always sees the transaction created by the first request.
  select * into s from public.accounts where id = p_sender for update;
  if s.id is null or s.owner_id is distinct from p_actor then raise exception 'sender_not_owned'; end if;

  select * into tx from public.transactions where sender_account_id = p_sender and idempotency_key = p_key;
  if tx.id is not null then
    return to_jsonb(tx) || jsonb_build_object('replayed', true);
  end if;

  if p_recipient = p_sender or not exists (select 1 from public.accounts where id = p_recipient) then
    raise exception 'invalid_recipient';
  end if;

  if p_level = 'blocked' then
    insert into public.transactions(id, sender_account_id, recipient_account_id, amount, idempotency_key, status, level,
           age_band, score, reason_codes, score_latency_ms, demo_created_at)
    values (v_id, p_sender, p_recipient, p_amount, p_key, 'blocked', 'blocked', p_age_band, p_score, p_reasons, p_latency_ms, t)
    returning * into tx;
    perform public.audit(p_actor, tx.id, 'blocked_official_list', jsonb_build_object('reasons', p_reasons));
    return to_jsonb(tx);
  end if;

  if s.available < p_amount then raise exception 'insufficient_funds'; end if;

  -- warning variant: deterministic hash of the transaction id (A/B experiment)
  v_variant := case when p_level in ('medium','high') then
                 case when get_byte(decode(md5(v_id::text), 'hex'), 0) % 2 = 0 then 'guardpay' else 'generic' end
               end;

  if p_level = 'low' then
    perform public.lock_accounts(p_sender, p_recipient);
    update public.accounts set available = available - p_amount where id = p_sender;
    update public.accounts set available = available + p_amount where id = p_recipient;
    v_status := 'completed';
  else
    update public.accounts set available = available - p_amount, held = held + p_amount where id = p_sender;
    v_status := case p_level when 'medium' then 'held' else 'awaiting_review' end;
  end if;

  insert into public.transactions(id, sender_account_id, recipient_account_id, amount, idempotency_key, status, level,
         age_band, score, reason_codes, score_latency_ms, warning_variant, demo_created_at, hold_until,
         decision_deadline, reconfirm_minutes)
  values (v_id, p_sender, p_recipient, p_amount, p_key, v_status, p_level, p_age_band, p_score, p_reasons,
          p_latency_ms, v_variant, t,
          case when p_level = 'medium' then t + make_interval(mins => p_hold_minutes) end,
          case p_level
            when 'medium' then t + make_interval(mins => p_hold_minutes + p_reconfirm_minutes)
            when 'high'   then t + make_interval(mins => p_review_minutes)
          end,
          p_reconfirm_minutes)
  returning * into tx;

  perform public.audit(p_actor, tx.id, 'decision_' || p_level,
    jsonb_build_object('status', v_status, 'score', p_score, 'reasons', p_reasons, 'amount', p_amount, 'age_band', p_age_band));
  return to_jsonb(tx);
end $$;

-- ---------- user actions ----------
create or replace function public.own_tx_for_update(p_tx uuid) returns public.transactions
language plpgsql security definer set search_path = public as $$
declare tx public.transactions;
begin
  select t.* into tx from public.transactions t
    join public.accounts a on a.id = t.sender_account_id
   where t.id = p_tx and a.owner_id = auth.uid()
   for update of t;
  if tx.id is null then raise exception 'not_found'; end if;
  return tx;
end $$;

create or replace function public.cancel_transfer(p_tx uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tx public.transactions;
begin
  perform public.process_due_transactions();
  tx := public.own_tx_for_update(p_tx);
  if tx.status not in ('held','awaiting_confirm','awaiting_reconfirm','awaiting_review') then
    raise exception 'invalid_state:%', tx.status;
  end if;
  perform public.release_held(tx);
  update public.transactions set status = 'cancelled', updated_at = now() where id = tx.id returning * into tx;
  perform public.audit(auth.uid(), tx.id, 'cancelled_by_user', '{}');
  return to_jsonb(tx);
end $$;

create or replace function public.confirm_transfer(p_tx uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tx public.transactions;
begin
  perform public.process_due_transactions();
  tx := public.own_tx_for_update(p_tx);
  if tx.status <> 'awaiting_reconfirm' then raise exception 'invalid_state:%', tx.status; end if;
  perform public.settle_held(tx);
  update public.transactions set status = 'completed', updated_at = now() where id = tx.id returning * into tx;
  perform public.audit(auth.uid(), tx.id, 'reconfirmed_completed', '{}');
  return to_jsonb(tx);
end $$;

create or replace function public.log_choice(p_tx uuid, p_choice text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tx public.transactions;
begin
  if p_choice not in ('continue','cancel','delay') then raise exception 'invalid_choice'; end if;
  select t.* into tx from public.transactions t join public.accounts a on a.id = t.sender_account_id
   where t.id = p_tx and a.owner_id = auth.uid();
  if tx.id is null then raise exception 'not_found'; end if;
  if tx.warning_variant is null then raise exception 'no_experiment'; end if;
  -- Only the first choice per transaction counts for the experiment.
  if not exists (select 1 from public.experiment_events where tx_id = tx.id) then
    insert into public.experiment_events(tx_id, variant, choice, at) values (tx.id, tx.warning_variant, p_choice, public.demo_now());
  end if;
  perform public.audit(auth.uid(), tx.id, 'experiment_choice', jsonb_build_object('choice', p_choice, 'variant', tx.warning_variant));
  if p_choice = 'cancel' then
    return public.cancel_transfer(p_tx);
  end if;
  return to_jsonb(tx);
end $$;

create or replace function public.list_recipients()
returns table(id uuid, name text, masked_no text)
language sql stable security definer set search_path = public as $$
  select a.id, a.name, a.masked_no from public.accounts a
   where a.is_simulated_recipient and auth.uid() is not null
   order by a.name;
$$;

-- ---------- reviewer (simulated bank staff) ----------
create or replace function public.reviewer_queue()
returns table(id uuid, recipient_masked text, amount bigint, age_band text, level text, score int,
              reason_codes text[], demo_created_at timestamptz, decision_deadline timestamptz)
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_reviewer() then raise exception 'forbidden'; end if;
  perform public.process_due_transactions();
  return query
    select t.id, r.masked_no, t.amount, t.age_band, t.level, t.score, t.reason_codes, t.demo_created_at, t.decision_deadline
      from public.transactions t join public.accounts r on r.id = t.recipient_account_id
     where t.status = 'awaiting_review'
     order by t.demo_created_at;
end $$;

create or replace function public.reviewer_decide(p_tx uuid, p_approve boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tx public.transactions;
begin
  if not public.is_reviewer() then raise exception 'forbidden'; end if;
  perform public.process_due_transactions();
  select * into tx from public.transactions where id = p_tx for update;
  if tx.id is null then raise exception 'not_found'; end if;
  if tx.status <> 'awaiting_review' then raise exception 'invalid_state:%', tx.status; end if;
  if p_approve then
    update public.transactions
       set status = 'awaiting_reconfirm', updated_at = now(),
           decision_deadline = public.demo_now() + make_interval(mins => tx.reconfirm_minutes)
     where id = tx.id returning * into tx;
    perform public.audit(auth.uid(), tx.id, 'review_approved', '{}');
  else
    perform public.release_held(tx);
    update public.transactions set status = 'cancelled', updated_at = now() where id = tx.id returning * into tx;
    perform public.audit(auth.uid(), tx.id, 'review_rejected', '{}');
  end if;
  return jsonb_build_object('id', tx.id, 'status', tx.status);
end $$;

-- ---------- dashboard (reviewer only, masked) ----------
create or replace function public.dashboard_transactions()
returns table(id uuid, recipient_masked text, amount bigint, age_band text, score int, reason_codes text[],
              level text, status text, score_latency_ms int, warning_variant text, demo_created_at timestamptz)
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_reviewer() then raise exception 'forbidden'; end if;
  return query
    select t.id, r.masked_no, t.amount, t.age_band, t.score, t.reason_codes, t.level, t.status,
           t.score_latency_ms, t.warning_variant, t.demo_created_at
      from public.transactions t join public.accounts r on r.id = t.recipient_account_id
     order by t.created_at desc limit 200;
end $$;

create or replace function public.dashboard_stats() returns jsonb
language plpgsql security definer set search_path = public as $$
declare lat jsonb; exp jsonb; lv jsonb;
begin
  if not public.is_reviewer() then raise exception 'forbidden'; end if;
  select jsonb_build_object(
           'n', count(score_latency_ms),
           'p50', percentile_cont(0.5) within group (order by score_latency_ms),
           'p95', percentile_cont(0.95) within group (order by score_latency_ms))
    into lat from public.transactions where score_latency_ms is not null;
  select coalesce(jsonb_object_agg(level, c), '{}') into lv
    from (select level, count(*) c from public.transactions group by level) x;
  select coalesce(jsonb_agg(row_to_json(x)), '[]') into exp from (
    select v.variant,
           (select count(*) from public.transactions t where t.warning_variant = v.variant) as shown,
           count(e.id) filter (where e.choice = 'cancel')   as cancel,
           count(e.id) filter (where e.choice = 'delay')    as delay,
           count(e.id) filter (where e.choice = 'continue') as continue
      from (values ('guardpay'), ('generic')) v(variant)
      left join public.experiment_events e on e.variant = v.variant
     group by v.variant order by v.variant) x;
  return jsonb_build_object('latency', lat, 'levels', lv, 'experiment', exp);
end $$;

-- ---------- demo controls ----------
create or replace function public.demo_advance(p_minutes int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if auth.uid() is null then raise exception 'forbidden'; end if;
  if p_minutes is null or p_minutes <= 0 or p_minutes > 60 * 24 * 7 then raise exception 'invalid_minutes'; end if;
  update public.demo_clock set offset_seconds = offset_seconds + p_minutes * 60 where id = 1;
  n := public.process_due_transactions();
  perform public.audit(auth.uid(), null, 'demo_advance', jsonb_build_object('minutes', p_minutes));
  return jsonb_build_object('demo_now', public.demo_now(), 'processed', n);
end $$;

create or replace function public.demo_reset() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'forbidden'; end if;
  delete from public.transactions where true;   -- experiment_events cascade; audit_log is kept (append-only)
  update public.accounts set available = initial_available, held = 0 where true;
  update public.demo_clock set offset_seconds = 0 where id = 1;
  perform public.audit(auth.uid(), null, 'demo_reset', '{}');
  return jsonb_build_object('demo_now', public.demo_now());
end $$;

-- ---------- privileges ----------
revoke execute on all functions in schema public from public, anon, authenticated;

grant execute on function
  public.demo_now(), public.process_due_transactions(), public.cancel_transfer(uuid), public.confirm_transfer(uuid),
  public.log_choice(uuid, text), public.list_recipients(), public.reviewer_queue(), public.reviewer_decide(uuid, boolean),
  public.dashboard_transactions(), public.dashboard_stats(), public.demo_advance(int), public.demo_reset()
to authenticated;

grant execute on function
  public.recipient_context(uuid, uuid, uuid),
  public.apply_decision(uuid, uuid, uuid, bigint, text, text, text, int, text[], int, int, int, int)
to service_role;
