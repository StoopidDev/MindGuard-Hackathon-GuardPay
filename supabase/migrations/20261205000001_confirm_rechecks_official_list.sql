-- Re-check the official list when the user confirms a held transfer.
-- A destination can be added to the list during the cooling-off or review period. If it is listed when the
-- user confirms, the held funds go back to the sender, the transaction becomes 'blocked' and the reason is
-- recorded. This returns normally (no raise) so the release and the audit row are committed.
create or replace function public.confirm_transfer(p_tx uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tx public.transactions;
begin
  perform public.process_due_transactions();
  tx := public.own_tx_for_update(p_tx);
  if tx.status <> 'awaiting_reconfirm' then raise exception 'invalid_state:%', tx.status; end if;

  if exists (select 1 from public.recipient_profiles
              where account_id = tx.recipient_account_id and on_official_list) then
    perform public.release_held(tx);
    update public.transactions
       set status = 'blocked', updated_at = now(),
           reason_codes = case when 'official_list' = any(reason_codes) then reason_codes
                               else array_append(reason_codes, 'official_list') end
     where id = tx.id returning * into tx;
    perform public.audit(auth.uid(), tx.id, 'blocked_on_confirm_official_list',
                         jsonb_build_object('amount', tx.amount, 'funds', 'released_to_sender'));
    return to_jsonb(tx);
  end if;

  perform public.settle_held(tx);
  update public.transactions set status = 'completed', updated_at = now() where id = tx.id returning * into tx;
  perform public.audit(auth.uid(), tx.id, 'reconfirmed_completed', '{}');
  return to_jsonb(tx);
end $$;
