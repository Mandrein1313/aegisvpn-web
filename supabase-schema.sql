-- ==========================================================
-- SecureVPN Supabase Schema (Auth + Profiles + Bonus + Purchase)
-- รันไฟล์นี้ทั้งหมดใน Supabase SQL Editor
-- ==========================================================

-- ---------- profiles ----------
create table if not exists public.profiles (
  id uuid references auth.users on delete cascade primary key,
  email text unique not null,
  full_name text,
  role text not null default 'customer' check (role in ('customer', 'admin')),
  balance numeric(10,2) not null default 0.00,
  plan text,
  suspended boolean not null default false,
  signup_ip text,
  device_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- เพิ่มคอลัมน์หากตารางมีอยู่แล้วแต่ยังไม่มี
alter table public.profiles
  add column if not exists signup_ip text,
  add column if not exists device_id text,
  add column if not exists username text,
  add column if not exists plan_expires_at timestamptz;

create unique index if not exists profiles_username_uidx
  on public.profiles (lower(username))
  where username is not null and length(trim(username)) > 0;


-- ---------- connection_logs ----------
create table if not exists public.connection_logs (
  id bigserial primary key,
  session_id text not null,
  user_id uuid references public.profiles(id) on delete set null,
  user_email text not null,
  auth_method text,
  start_time timestamptz not null default now(),
  end_time timestamptz,
  client_ip_port text not null,
  server_ip_port text not null,
  protocol text not null,
  traffic_summary text,
  status text not null default 'CONNECTED'
);

-- ---------- signup_bonus_logs (สำคัญ: ป้องกันแจกเครดิตซ้ำ) ----------
create table if not exists public.signup_bonus_logs (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  email text,
  ip_address text,
  device_id text,
  bonus_amount numeric(10,2) not null default 0,
  created_at timestamptz not null default now()
);

create unique index if not exists signup_bonus_logs_user_id_uidx
  on public.signup_bonus_logs (user_id);

create index if not exists signup_bonus_logs_ip_idx
  on public.signup_bonus_logs (ip_address);

create index if not exists signup_bonus_logs_device_idx
  on public.signup_bonus_logs (device_id);

-- ---------- trigger: สร้าง profile อัตโนมัติ (balance เริ่ม 0) ----------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, username, role, balance, plan, suspended)
  values (
    new.id,
    lower(new.email),
    coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'username', split_part(new.email, '@', 1)),
    nullif(lower(trim(coalesce(new.raw_user_meta_data->>'username', ''))), ''),
    'customer',
    0.00,
    null,
    false
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- ---------- RLS ----------
alter table public.profiles enable row level security;
alter table public.connection_logs enable row level security;
alter table public.signup_bonus_logs enable row level security;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

-- profiles policies
drop policy if exists "Users can view own profile or admin views all" on public.profiles;
create policy "Users can view own profile or admin views all"
  on public.profiles for select
  using (auth.uid() = id or public.is_admin());

drop policy if exists "Users can update own non-privileged profile or admin updates all" on public.profiles;
create policy "Users can update own non-privileged profile or admin updates all"
  on public.profiles for update
  using (auth.uid() = id or public.is_admin());

drop policy if exists "Admin can insert profiles" on public.profiles;
create policy "Admin can insert profiles"
  on public.profiles for insert
  with check (auth.uid() = id or public.is_admin());

drop policy if exists "Admin can delete profiles" on public.profiles;
create policy "Admin can delete profiles"
  on public.profiles for delete
  using (public.is_admin());

-- connection_logs policies
drop policy if exists "Users can view own logs or admin views all" on public.connection_logs;
create policy "Users can view own logs or admin views all"
  on public.connection_logs for select
  using (auth.uid() = user_id or public.is_admin());

drop policy if exists "Authenticated users can insert own logs" on public.connection_logs;
create policy "Authenticated users can insert own logs"
  on public.connection_logs for insert
  with check (auth.uid() = user_id or public.is_admin());

-- signup_bonus_logs policies
drop policy if exists "Users can insert own signup bonus log" on public.signup_bonus_logs;
create policy "Users can insert own signup bonus log"
  on public.signup_bonus_logs for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can view own signup bonus log or admin" on public.signup_bonus_logs;
create policy "Users can view own signup bonus log or admin"
  on public.signup_bonus_logs for select
  using (auth.uid() = user_id or public.is_admin());

-- ==========================================================
-- promo_codes + redeem RPC
-- ==========================================================
create table if not exists public.promo_codes (
  code text primary key,
  amount numeric(10,2) not null check (amount > 0),
  max_uses integer not null default 1 check (max_uses >= 1),
  target_email text,
  note text,
  used_by text[] not null default '{}',
  disabled boolean not null default false,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.promo_codes enable row level security;

drop policy if exists "Admin full access to promo_codes" on public.promo_codes;
create policy "Admin full access to promo_codes"
  on public.promo_codes for all
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Authenticated users can read active promo_codes" on public.promo_codes;
create policy "Authenticated users can read active promo_codes"
  on public.promo_codes for select
  using (auth.uid() is not null and disabled = false);

create or replace function public.redeem_promo_code(p_code text, p_email text default null)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  v_promo public.promo_codes%rowtype;
  v_uid uuid := auth.uid();
  v_email text;
  v_new_balance numeric(10,2);
begin
  if v_uid is not null then
    select email into v_email from public.profiles where id = v_uid;
  end if;
  v_email := lower(trim(coalesce(v_email, p_email, '')));

  if v_email = '' then
    return jsonb_build_object('ok', false, 'message', 'ไม่พบข้อมูลอีเมลผู้ใช้งาน');
  end if;

  select * into v_promo
  from public.promo_codes
  where upper(code) = upper(trim(p_code))
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'message', 'ไม่พบโค้ด "' || upper(trim(p_code)) || '" ในระบบ หรือโค้ดไม่ถูกต้อง');
  end if;

  if v_promo.disabled then
    return jsonb_build_object('ok', false, 'message', 'โค้ดนี้ถูกปิดการใช้งานโดยผู้ดูแลระบบแล้ว');
  end if;

  if v_promo.expires_at is not null and v_promo.expires_at < now() then
    return jsonb_build_object('ok', false, 'message', 'โค้ด "' || v_promo.code || '" หมดอายุแล้ว');
  end if;

  if coalesce(array_length(v_promo.used_by, 1), 0) >= v_promo.max_uses then
    return jsonb_build_object('ok', false, 'message', 'โค้ด "' || v_promo.code || '" ถูกใช้ครบจำนวนสิทธิ์แล้ว');
  end if;

  if v_email = any(v_promo.used_by) then
    return jsonb_build_object('ok', false, 'message', 'บัญชีของคุณเคยใช้โค้ด "' || v_promo.code || '" ไปแล้ว');
  end if;

  if v_promo.target_email is not null and trim(v_promo.target_email) <> ''
     and lower(trim(v_promo.target_email)) <> v_email then
    return jsonb_build_object('ok', false, 'message', 'โค้ดนี้สงวนสิทธิ์เฉพาะลูกค้าที่แอดมินระบุไว้เท่านั้น');
  end if;

  update public.promo_codes
  set used_by = array_append(used_by, v_email)
  where code = v_promo.code;

  if v_uid is not null then
    update public.profiles
    set balance = balance + v_promo.amount,
        updated_at = now()
    where id = v_uid
    returning balance into v_new_balance;
  else
    update public.profiles
    set balance = balance + v_promo.amount,
        updated_at = now()
    where lower(email) = v_email
    returning balance into v_new_balance;
  end if;

  if v_uid is not null then
    insert into public.financial_transactions(user_id, amount, transaction_type, reference_id, note, created_by)
      values (v_uid, v_promo.amount, 'promo_redeem', v_promo.code, coalesce(v_promo.note, 'promo code'), v_uid);
  end if;

  return jsonb_build_object(
    'ok', true,
    'code', v_promo.code,
    'amount', v_promo.amount,
    'note', coalesce(v_promo.note, ''),
    'new_balance', v_new_balance
  );
end;
$$;

-- ==========================================================
-- RPC ซื้อแพ็กเกจ (หักเครดิต + อัปเดต plan แบบ atomic)
-- ==========================================================
create or replace function public.purchase_package(
  p_price numeric,
  p_plan_name text,
  p_carrier text default null
)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_balance numeric(10,2);
  v_new_balance numeric(10,2);
  v_plan text;
  v_days int := 1;
  v_old_expires timestamptz;
  v_base timestamptz;
  v_new_expires timestamptz;
  v_plan_lower text;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'message', 'กรุณาเข้าสู่ระบบก่อน');
  end if;

  if p_price is null or p_price <= 0 then
    return jsonb_build_object('ok', false, 'message', 'ราคาแพ็กเกจไม่ถูกต้อง');
  end if;

  select balance, plan_expires_at into v_balance, v_old_expires
  from public.profiles
  where id = v_uid
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'message', 'ไม่พบโปรไฟล์ผู้ใช้');
  end if;

  if v_balance < p_price then
    return jsonb_build_object(
      'ok', false,
      'message', 'ยอดเงินไม่เพียงพอ',
      'balance', v_balance
    );
  end if;

  v_new_balance := v_balance - p_price;
  v_plan := trim(coalesce(p_plan_name, ''));
  if p_carrier is not null and trim(p_carrier) <> '' then
    v_plan := v_plan || ' (' || split_part(trim(p_carrier), ' — ', 1) || ')';
  end if;

  v_plan_lower := lower(v_plan);
  if v_plan_lower like '%1 เดือน%' or v_plan_lower like '%30 วัน%' or v_plan_lower like '%pro%' then
    v_days := 30;
  elsif v_plan_lower like '%7 วัน%' then
    v_days := 7;
  else
    v_days := 1;
  end if;

  -- ต่อเวลาจากวันหมดอายุเดิมถ้ายังไม่หมด ไม่งั้นเริ่มจากตอนนี้
  if v_old_expires is not null and v_old_expires > now() then
    v_base := v_old_expires;
  else
    v_base := now();
  end if;
  v_new_expires := v_base + make_interval(days => v_days);

  update public.profiles
  set balance = v_new_balance,
      plan = v_plan,
      plan_expires_at = v_new_expires,
      updated_at = now()
  where id = v_uid;

  insert into public.financial_transactions(user_id, amount, transaction_type, note, created_by)
    values (v_uid, -p_price, 'package_purchase', 'ซื้อแพ็กเกจ ' || v_plan, v_uid);

  return jsonb_build_object(
    'ok', true,
    'new_balance', v_new_balance,
    'plan', v_plan,
    'price', p_price,
    'plan_expires_at', v_new_expires,
    'days_added', v_days
  );
end;
$$;

grant execute on function public.redeem_promo_code(text, text) to authenticated;
grant execute on function public.purchase_package(numeric, text, text) to authenticated;



-- ---------- financial transaction ledger (audit trail) ----------
create table if not exists public.financial_transactions (
  id bigserial primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount numeric(10,2) not null,
  transaction_type text not null check (transaction_type in ('topup_approved', 'admin_credit', 'package_purchase', 'promo_redeem', 'signup_bonus')),
  reference_id text,
  note text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);
create index if not exists financial_transactions_user_created_idx
  on public.financial_transactions(user_id, created_at desc);
alter table public.financial_transactions enable row level security;
drop policy if exists "Users view own financial transactions or admin" on public.financial_transactions;
create policy "Users view own financial transactions or admin"
  on public.financial_transactions for select
  using (auth.uid() = user_id or public.is_admin());
revoke insert, update, delete on public.financial_transactions from anon, authenticated;
grant select on public.financial_transactions to authenticated;

-- ==========================================================
-- Secure top-up requests: submitting a slip/reference NEVER credits a wallet.
-- Only an authenticated Supabase admin can approve a request.
-- Fair rules:
--   - one pending request per user at a time
--   - request expires in 2 hours
--   - admin must supply a note when rejecting
--   - credit is added only inside review_topup_request (locked row)
-- ==========================================================
create table if not exists public.topup_requests (
  id bigserial primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount numeric(10,2) not null check (amount >= 10),
  method text not null check (method in ('truemoney', 'promptpay')),
  reference text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'expired')),
  admin_note text,
  expires_at timestamptz not null default (now() + interval '2 hours'),
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

-- Safe upgrades for existing deployments
alter table public.topup_requests add column if not exists admin_note text;
alter table public.topup_requests add column if not exists expires_at timestamptz;
update public.topup_requests
  set expires_at = coalesce(expires_at, created_at + interval '2 hours')
  where expires_at is null;
alter table public.topup_requests alter column expires_at set default (now() + interval '2 hours');
alter table public.topup_requests alter column expires_at set not null;

-- Allow expired status on older check constraints by recreating it when needed
do $$
begin
  alter table public.topup_requests drop constraint if exists topup_requests_status_check;
  alter table public.topup_requests
    add constraint topup_requests_status_check
    check (status in ('pending', 'approved', 'rejected', 'expired'));
exception when others then
  null;
end $$;

create index if not exists topup_requests_user_created_idx
  on public.topup_requests(user_id, created_at desc);
create index if not exists topup_requests_status_created_idx
  on public.topup_requests(status, created_at desc);

alter table public.topup_requests enable row level security;
grant select, insert on public.topup_requests to authenticated;
revoke update, delete on public.topup_requests from anon, authenticated;
grant usage, select on sequence public.topup_requests_id_seq to authenticated;
drop policy if exists "Users view own topup requests or admin" on public.topup_requests;
create policy "Users view own topup requests or admin"
  on public.topup_requests for select
  using (auth.uid() = user_id or public.is_admin());
drop policy if exists "Users submit own topup requests" on public.topup_requests;
create policy "Users submit own topup requests"
  on public.topup_requests for insert
  with check (auth.uid() = user_id and status = 'pending' and reviewed_by is null and reviewed_at is null);

create or replace function public.submit_topup_request(
  p_amount numeric,
  p_method text,
  p_reference text
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_id bigint;
  v_pending_id bigint;
  v_ref text := trim(coalesce(p_reference, ''));
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'message', 'กรุณาเข้าสู่ระบบใหม่');
  end if;
  if p_amount is null or p_amount < 10 or p_amount > 100000 or p_amount <> trunc(p_amount) then
    return jsonb_build_object('ok', false, 'message', 'จำนวนเงินไม่ถูกต้อง (ขั้นต่ำ 10 บาท เป็นจำนวนเต็ม)');
  end if;
  if p_method not in ('truemoney', 'promptpay') or length(v_ref) < 6 then
    return jsonb_build_object('ok', false, 'message', 'กรุณากรอกเลขอ้างอิงการโอนอย่างน้อย 6 ตัวอักษร');
  end if;

  -- Auto-expire old pending requests for this user before accepting a new one
  update public.topup_requests
     set status = 'expired',
         admin_note = coalesce(admin_note, 'หมดอายุอัตโนมัติหลัง 2 ชั่วโมง'),
         reviewed_at = now()
   where user_id = v_uid
     and status = 'pending'
     and expires_at < now();

  select id into v_pending_id
    from public.topup_requests
   where user_id = v_uid
     and status = 'pending'
   order by created_at desc
   limit 1;

  if v_pending_id is not null then
    return jsonb_build_object(
      'ok', false,
      'message', 'คุณยังมีคำขอเติมเงินรอตรวจสอบอยู่ (#' || v_pending_id || ') กรุณารอการอนุมัติหรือให้คำขอหมดอายุก่อนส่งใหม่'
    );
  end if;

  insert into public.topup_requests(user_id, amount, method, reference, expires_at)
  values (v_uid, p_amount, p_method, v_ref, now() + interval '2 hours')
  returning id into v_id;

  return jsonb_build_object(
    'ok', true,
    'request_id', v_id,
    'status', 'pending',
    'expires_at', (now() + interval '2 hours')
  );
end;
$$;

create or replace function public.review_topup_request(
  p_request_id bigint,
  p_approve boolean,
  p_admin_note text default null
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_req public.topup_requests%rowtype;
  v_balance numeric(10,2);
  v_note text := nullif(trim(coalesce(p_admin_note, '')), '');
begin
  if v_uid is null or not public.is_admin() then
    return jsonb_build_object('ok', false, 'message', 'ไม่มีสิทธิ์ผู้ดูแลระบบ');
  end if;

  select * into v_req from public.topup_requests where id = p_request_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'message', 'ไม่พบคำขอ');
  end if;

  if v_req.status = 'pending' and v_req.expires_at < now() then
    update public.topup_requests
       set status = 'expired',
           admin_note = coalesce(admin_note, 'หมดอายุอัตโนมัติหลัง 2 ชั่วโมง'),
           reviewed_at = now()
     where id = p_request_id;
    return jsonb_build_object('ok', false, 'message', 'คำขอนี้หมดอายุแล้ว ไม่สามารถอนุมัติได้');
  end if;

  if v_req.status <> 'pending' then
    return jsonb_build_object('ok', false, 'message', 'คำขอนี้ถูกตรวจสอบไปแล้ว (สถานะ: ' || v_req.status || ')');
  end if;

  if not p_approve and v_note is null then
    return jsonb_build_object('ok', false, 'message', 'กรุณาระบุเหตุผลเมื่อปฏิเสธคำขอ');
  end if;

  if p_approve then
    update public.profiles
       set balance = balance + v_req.amount,
           updated_at = now()
     where id = v_req.user_id
     returning balance into v_balance;
    if not found then
      return jsonb_build_object('ok', false, 'message', 'ไม่พบโปรไฟล์ลูกค้า');
    end if;

    insert into public.financial_transactions(user_id, amount, transaction_type, reference_id, note, created_by)
    values (
      v_req.user_id,
      v_req.amount,
      'topup_approved',
      v_req.id::text,
      coalesce(v_note, 'อนุมัติคำขอเติมเงินหลังตรวจสอบยอดจริง'),
      v_uid
    );

    update public.topup_requests
       set status = 'approved',
           admin_note = v_note,
           reviewed_by = v_uid,
           reviewed_at = now()
     where id = p_request_id;

    return jsonb_build_object('ok', true, 'status', 'approved', 'new_balance', v_balance);
  else
    update public.topup_requests
       set status = 'rejected',
           admin_note = v_note,
           reviewed_by = v_uid,
           reviewed_at = now()
     where id = p_request_id;

    return jsonb_build_object('ok', true, 'status', 'rejected');
  end if;
end;
$$;

revoke all on function public.submit_topup_request(numeric, text, text) from public, anon;
revoke all on function public.review_topup_request(bigint, boolean) from public, anon;
revoke all on function public.review_topup_request(bigint, boolean, text) from public, anon;
grant execute on function public.submit_topup_request(numeric, text, text) to authenticated;
grant execute on function public.review_topup_request(bigint, boolean, text) to authenticated;
-- Keep 2-arg overload for older frontend briefly
create or replace function public.review_topup_request(p_request_id bigint, p_approve boolean)
returns jsonb
language plpgsql security definer set search_path = public
as $$
begin
  return public.review_topup_request(p_request_id, p_approve, null);
end;
$$;
grant execute on function public.review_topup_request(bigint, boolean) to authenticated;


-- Wallet protection: browser clients may edit profile metadata, never balance/role/plan.
revoke update on public.profiles from anon, authenticated;
grant update (full_name, username, signup_ip, device_id, updated_at) on public.profiles to authenticated;
grant insert (id, email, full_name, updated_at) on public.profiles to authenticated;

-- Signup bonus is granted only by this transactional server-side function.
create or replace function public.claim_signup_bonus(p_ip text, p_device_id text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_bonus numeric(10,2) := 0;
  v_balance numeric(10,2);
  v_exists boolean;
begin
  if v_uid is null then return jsonb_build_object('granted', false, 'amount', 0, 'balance', 0); end if;
  select email into v_email from public.profiles where id = v_uid;
  if not found then return jsonb_build_object('granted', false, 'amount', 0, 'balance', 0); end if;

  perform 1 from public.signup_bonus_logs where user_id = v_uid;
  if found then
    select balance into v_balance from public.profiles where id = v_uid;
    return jsonb_build_object('granted', false, 'amount', 0, 'balance', v_balance);
  end if;

  select exists (
    select 1 from public.signup_bonus_logs
    where bonus_amount > 0 and (
      (nullif(p_ip, 'unknown') is not null and ip_address = p_ip)
      or (nullif(p_device_id, '') is not null and device_id = p_device_id)
    )
  ) into v_exists;
  if not v_exists then v_bonus := 20; end if;

  insert into public.signup_bonus_logs(user_id, email, ip_address, device_id, bonus_amount)
  values (v_uid, lower(v_email), p_ip, p_device_id, v_bonus)
  on conflict (user_id) do nothing;
  if not found then
    select balance into v_balance from public.profiles where id = v_uid;
    return jsonb_build_object('granted', false, 'amount', 0, 'balance', v_balance);
  end if;

  update public.profiles
    set balance = balance + v_bonus,
        signup_ip = p_ip,
        device_id = p_device_id,
        updated_at = now()
    where id = v_uid returning balance into v_balance;
  if v_bonus > 0 then
    insert into public.financial_transactions(user_id, amount, transaction_type, note, created_by)
      values (v_uid, v_bonus, 'signup_bonus', 'โบนัสสมัครสมาชิก', v_uid);
  end if;
  return jsonb_build_object('granted', v_bonus > 0, 'amount', v_bonus, 'balance', v_balance);
end;
$$;

grant execute on function public.claim_signup_bonus(text, text) to authenticated;


revoke insert on public.signup_bonus_logs from anon, authenticated;

create or replace function public.admin_adjust_credit(p_user_id uuid, p_amount numeric, p_note text default 'admin adjustment')
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare v_balance numeric(10,2);
begin
  if auth.uid() is null or not public.is_admin() then
    return jsonb_build_object('ok', false, 'message', 'ไม่มีสิทธิ์ผู้ดูแลระบบใน Supabase');
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > 100000 then
    return jsonb_build_object('ok', false, 'message', 'จำนวนเครดิตไม่ถูกต้อง');
  end if;
  update public.profiles set balance = balance + p_amount, updated_at = now()
    where id = p_user_id returning balance into v_balance;
  if not found then return jsonb_build_object('ok', false, 'message', 'ไม่พบโปรไฟล์ลูกค้า'); end if;
  insert into public.financial_transactions(user_id, amount, transaction_type, note, created_by)
    values (p_user_id, p_amount, 'admin_credit', coalesce(nullif(trim(p_note), ''), 'admin adjustment'), auth.uid());
  return jsonb_build_object('ok', true, 'new_balance', v_balance);
end;
$$;
grant execute on function public.admin_adjust_credit(uuid, numeric, text) to authenticated;

-- Explicit execution grants for wallet-changing functions.
revoke all on function public.submit_topup_request(numeric, text, text) from public, anon;
revoke all on function public.review_topup_request(bigint, boolean) from public, anon;
revoke all on function public.admin_adjust_credit(uuid, numeric, text) from public, anon;
grant execute on function public.submit_topup_request(numeric, text, text) to authenticated;
grant execute on function public.review_topup_request(bigint, boolean) to authenticated;
grant execute on function public.admin_adjust_credit(uuid, numeric, text) to authenticated;

revoke all on function public.redeem_promo_code(text, text) from public, anon;
revoke all on function public.purchase_package(numeric, text, text) from public, anon;
revoke all on function public.claim_signup_bonus(text, text) from public, anon;
grant execute on function public.redeem_promo_code(text, text) to authenticated;
grant execute on function public.purchase_package(numeric, text, text) to authenticated;
grant execute on function public.claim_signup_bonus(text, text) to authenticated;

-- Clear expired plans automatically
create or replace function public.sync_expired_plan()
returns jsonb
language plpgsql
security definer
set search_path = public
as $func$
declare
  v_uid uuid := auth.uid();
  v_plan text;
  v_exp timestamptz;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'message', 'not authenticated');
  end if;

  select plan, plan_expires_at into v_plan, v_exp
  from public.profiles
  where id = v_uid
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'message', 'profile not found');
  end if;

  if v_exp is not null and v_exp <= now() and v_plan is not null then
    update public.profiles
    set plan = null,
        plan_expires_at = null,
        updated_at = now()
    where id = v_uid;

    return jsonb_build_object(
      'ok', true,
      'cleared', true,
      'plan', null,
      'plan_expires_at', null
    );
  end if;

  return jsonb_build_object(
    'ok', true,
    'cleared', false,
    'plan', v_plan,
    'plan_expires_at', v_exp
  );
end;
$func$;

revoke all on function public.sync_expired_plan() from public, anon;
grant execute on function public.sync_expired_plan() to authenticated;

-- One-time cleanup for all already-expired rows
update public.profiles
set plan = null,
    plan_expires_at = null,
    updated_at = now()
where plan_expires_at is not null
  and plan_expires_at <= now();

