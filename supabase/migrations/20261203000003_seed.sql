-- Seed data: simulated recipient accounts only. No real people, no real account numbers.
-- Demo users are created by scripts/create-demo-users.ts, which calls demo_attach_user().

insert into public.accounts(id, owner_id, name, masked_no, available, initial_available, is_simulated_recipient) values
  ('a0000000-0000-4000-8000-000000000001', null, 'เพื่อนร่วมห้อง (มินท์)',        'xxx-x-x1001-x', 0, 0, true),
  ('a0000000-0000-4000-8000-000000000002', null, 'เพื่อนเก็บเงินค่าเสื้อรุ่น',     'xxx-x-x1002-x', 0, 0, true),
  ('a0000000-0000-4000-8000-000000000003', null, 'ร้านเคสมือถือเปิดใหม่',         'xxx-x-x1003-x', 0, 0, true),
  ('a0000000-0000-4000-8000-000000000004', null, 'บัญชีรับโอน "เติมเครดิตเกม"',   'xxx-x-x2004-x', 0, 0, true),
  ('a0000000-0000-4000-8000-000000000005', null, 'บัญชีรับโอน "งานง่ายรายได้ดี"', 'xxx-x-x2005-x', 0, 0, true),
  ('a0000000-0000-4000-8000-000000000006', null, 'บัญชีที่ถูกจำกัดการรับเงิน',     'xxx-x-x3006-x', 0, 0, true);

insert into public.recipient_profiles(account_id, account_age_days, youth_senders_24h, unique_senders_24h,
                                      round_night_ratio, median_minutes_to_move_out, on_official_list) values
  -- no signals
  ('a0000000-0000-4000-8000-000000000001', 900, 0, 1, 0.0, 2880, false),
  -- one signal: round amounts at night (honest friend)
  ('a0000000-0000-4000-8000-000000000002', 600, 2, 6, 0.7, 1440, false),
  -- one signal: new account (honest new shop)
  ('a0000000-0000-4000-8000-000000000003', 5, 1, 4, 0.1, 720, false),
  -- two signals: youth_fan_in + fast_outflow -> medium
  ('a0000000-0000-4000-8000-000000000004', 200, 8, 9, 0.3, 3, false),
  -- four signals: youth_fan_in + fast_outflow + new_account + many_senders -> high
  ('a0000000-0000-4000-8000-000000000005', 6, 12, 25, 0.5, 2, false),
  -- on the official list -> blocked
  ('a0000000-0000-4000-8000-000000000006', 300, 0, 2, 0.0, 600, true);

-- Create profile + accounts for a demo auth user. Idempotent. Service role only.
create or replace function public.demo_attach_user(p_uid uuid, p_key text) returns void
language plpgsql security definer set search_path = public as $$
declare v_name text; v_role text; v_band text; v_suffix text;
begin
  case p_key
    when 'u15'      then v_name := 'ผู้ใช้ทดลอง อายุ 15'; v_role := 'user';     v_band := '15-17'; v_suffix := '15';
    when 'u17'      then v_name := 'ผู้ใช้ทดลอง อายุ 17'; v_role := 'user';     v_band := '15-17'; v_suffix := '17';
    when 'u19'      then v_name := 'ผู้ใช้ทดลอง อายุ 19 (กลุ่มควบคุม)'; v_role := 'user'; v_band := '18+'; v_suffix := '19';
    when 'reviewer' then v_name := 'เจ้าหน้าที่ธนาคาร (จำลอง)'; v_role := 'reviewer'; v_band := null; v_suffix := null;
    else raise exception 'unknown demo key %', p_key;
  end case;

  insert into public.profiles(id, demo_key, display_name, role, age_band)
  values (p_uid, p_key, v_name, v_role, v_band)
  on conflict (demo_key) do update set id = excluded.id, display_name = excluded.display_name,
                                       role = excluded.role, age_band = excluded.age_band;

  if v_role = 'user' and not exists (select 1 from public.accounts where owner_id = p_uid) then
    insert into public.accounts(owner_id, name, masked_no, available, initial_available)
    values (p_uid, 'บัญชีหลัก',  'xxx-x-x' || v_suffix || '01-x', 500000, 500000),
           (p_uid, 'บัญชีออมเงิน', 'xxx-x-x' || v_suffix || '02-x',  20000,  20000);
  end if;
end $$;

revoke execute on function public.demo_attach_user(uuid, text) from public, anon, authenticated;
grant execute on function public.demo_attach_user(uuid, text) to service_role;

-- Ground truth for the seed recipients (never exposed to clients).
insert into public.eval_labels(account_id, is_risky) values
  ('a0000000-0000-4000-8000-000000000001', false),
  ('a0000000-0000-4000-8000-000000000002', false),
  ('a0000000-0000-4000-8000-000000000003', false),
  ('a0000000-0000-4000-8000-000000000004', true),
  ('a0000000-0000-4000-8000-000000000005', true),
  ('a0000000-0000-4000-8000-000000000006', true);
