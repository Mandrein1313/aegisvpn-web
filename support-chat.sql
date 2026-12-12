-- Compatibility migration: older chat widget used support_messages with
-- user_email/sender/message columns. Preserve that legacy table before creating
-- the thread-based schema expected by the current customer and admin clients.
do $$
begin
  if to_regclass('public.support_messages') is not null
     and exists (
       select 1 from information_schema.columns
       where table_schema = 'public' and table_name = 'support_messages'
         and column_name = 'user_email'
     )
     and not exists (
       select 1 from information_schema.columns
       where table_schema = 'public' and table_name = 'support_messages'
         and column_name = 'thread_id'
     ) then
    if to_regclass('public.support_messages_legacy') is null then
      alter table public.support_messages rename to support_messages_legacy;
    else
      raise exception 'Both legacy and current support_messages tables exist; inspect them before migration.';
    end if;
  end if;
end;
$$;

-- SecureVPN Live Support Chat
-- Run once in Supabase SQL Editor

create table if not exists public.support_threads (
  id bigserial primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'open' check (status in ('open', 'pending', 'closed')),
  last_message_at timestamptz not null default now(),
  last_message_preview text,
  user_unread int not null default 0,
  admin_unread int not null default 0,
  created_at timestamptz not null default now(),
  unique (user_id)
);

create table if not exists public.support_messages (
  id bigserial primary key,
  thread_id bigint not null references public.support_threads(id) on delete cascade,
  sender_id uuid references public.profiles(id) on delete set null,
  sender_role text not null check (sender_role in ('customer', 'admin', 'system')),
  body text not null,
  image_url text,
  created_at timestamptz not null default now()
);

create index if not exists support_messages_thread_created_idx
  on public.support_messages(thread_id, created_at);
create index if not exists support_threads_last_msg_idx
  on public.support_threads(last_message_at desc);

alter table public.support_threads enable row level security;
alter table public.support_messages enable row level security;

drop policy if exists "Users manage own support thread" on public.support_threads;
create policy "Users manage own support thread"
  on public.support_threads for all
  using (auth.uid() = user_id or public.is_admin())
  with check (auth.uid() = user_id or public.is_admin());

drop policy if exists "Users read own support messages" on public.support_messages;
create policy "Users read own support messages"
  on public.support_messages for select
  using (
    public.is_admin()
    or exists (
      select 1 from public.support_threads t
      where t.id = thread_id and t.user_id = auth.uid()
    )
  );

drop policy if exists "Users insert own support messages" on public.support_messages;
create policy "Users insert own support messages"
  on public.support_messages for insert
  with check (
    (
      sender_role = 'customer'
      and sender_id = auth.uid()
      and exists (
        select 1 from public.support_threads t
        where t.id = thread_id and t.user_id = auth.uid()
      )
    )
    or (
      sender_role = 'admin'
      and public.is_admin()
      and sender_id = auth.uid()
    )
    or (
      sender_role = 'system'
      and sender_id = auth.uid()
      and exists (
        select 1 from public.support_threads t
        where t.id = thread_id and t.user_id = auth.uid()
      )
    )
  );

drop policy if exists "Admin update support messages none" on public.support_messages;
-- no update/delete for normal users
revoke update, delete on public.support_messages from authenticated;
grant select, insert on public.support_messages to authenticated;
grant select, insert, update on public.support_threads to authenticated;
grant usage, select on sequence public.support_threads_id_seq to authenticated;
grant usage, select on sequence public.support_messages_id_seq to authenticated;

-- Open or get current user's thread + optional greeting
create or replace function public.open_support_thread()
returns jsonb
language plpgsql
security definer
set search_path = public
as $func$
declare
  v_uid uuid := auth.uid();
  v_thread public.support_threads%rowtype;
  v_count int;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'message', 'กรุณาเข้าสู่ระบบ');
  end if;

  select * into v_thread from public.support_threads where user_id = v_uid;
  if not found then
    insert into public.support_threads(user_id, status, last_message_preview)
    values (v_uid, 'open', 'เริ่มการสนทนา')
    returning * into v_thread;

    insert into public.support_messages(thread_id, sender_id, sender_role, body)
    values (
      v_thread.id,
      v_uid,
      'system',
      'สวัสดีครับ ยินดีต้อนรับสู่ SecureVPN Support มีอะไรให้ทีมงานช่วยเหลือไหมครับ?'
    );
  end if;

  select count(*) into v_count from public.support_messages where thread_id = v_thread.id;

  return jsonb_build_object(
    'ok', true,
    'thread_id', v_thread.id,
    'status', v_thread.status,
    'user_unread', v_thread.user_unread,
    'message_count', v_count
  );
end;
$func$;

create or replace function public.send_support_message(
  p_thread_id bigint,
  p_body text,
  p_image_url text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $func$
declare
  v_uid uuid := auth.uid();
  v_thread public.support_threads%rowtype;
  v_role text;
  v_msg_id bigint;
  v_body text := trim(coalesce(p_body, ''));
  v_preview text;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'message', 'กรุณาเข้าสู่ระบบ');
  end if;
  if length(v_body) < 1 and coalesce(p_image_url, '') = '' then
    return jsonb_build_object('ok', false, 'message', 'กรุณาพิมพ์ข้อความ');
  end if;
  if length(v_body) > 2000 then
    return jsonb_build_object('ok', false, 'message', 'ข้อความยาวเกินไป');
  end if;

  select * into v_thread from public.support_threads where id = p_thread_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'message', 'ไม่พบห้องแชต');
  end if;

  if public.is_admin() then
    v_role := 'admin';
  elsif v_thread.user_id = v_uid then
    v_role := 'customer';
  else
    return jsonb_build_object('ok', false, 'message', 'ไม่มีสิทธิ์');
  end if;

  if v_body = '' then
    v_body := '[รูปภาพ]';
  end if;
  v_preview := left(v_body, 120);

  insert into public.support_messages(thread_id, sender_id, sender_role, body, image_url)
  values (p_thread_id, v_uid, v_role, v_body, nullif(trim(coalesce(p_image_url, '')), ''))
  returning id into v_msg_id;

  if v_role = 'customer' then
    update public.support_threads
    set last_message_at = now(),
        last_message_preview = v_preview,
        admin_unread = admin_unread + 1,
        user_unread = 0,
        status = case when status = 'closed' then 'open' else status end
    where id = p_thread_id;
  else
    update public.support_threads
    set last_message_at = now(),
        last_message_preview = v_preview,
        user_unread = user_unread + 1,
        admin_unread = 0,
        status = case when status = 'closed' then 'open' else status end
    where id = p_thread_id;
  end if;

  return jsonb_build_object('ok', true, 'message_id', v_msg_id, 'role', v_role);
end;
$func$;

create or replace function public.mark_support_read(p_thread_id bigint, p_as_admin boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public
as $func$
declare
  v_uid uuid := auth.uid();
  v_thread public.support_threads%rowtype;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false);
  end if;
  select * into v_thread from public.support_threads where id = p_thread_id for update;
  if not found then
    return jsonb_build_object('ok', false);
  end if;

  if p_as_admin then
    if not public.is_admin() then
      return jsonb_build_object('ok', false, 'message', 'admin only');
    end if;
    update public.support_threads set admin_unread = 0 where id = p_thread_id;
  else
    if v_thread.user_id <> v_uid and not public.is_admin() then
      return jsonb_build_object('ok', false);
    end if;
    update public.support_threads set user_unread = 0 where id = p_thread_id;
  end if;
  return jsonb_build_object('ok', true);
end;
$func$;

create or replace function public.set_support_thread_status(p_thread_id bigint, p_status text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $func$
begin
  if auth.uid() is null or not public.is_admin() then
    return jsonb_build_object('ok', false, 'message', 'admin only');
  end if;
  if p_status not in ('open', 'pending', 'closed') then
    return jsonb_build_object('ok', false, 'message', 'invalid status');
  end if;
  update public.support_threads set status = p_status where id = p_thread_id;
  if not found then
    return jsonb_build_object('ok', false, 'message', 'not found');
  end if;
  return jsonb_build_object('ok', true, 'status', p_status);
end;
$func$;

revoke all on function public.open_support_thread() from public, anon;
revoke all on function public.send_support_message(bigint, text, text) from public, anon;
revoke all on function public.mark_support_read(bigint, boolean) from public, anon;
revoke all on function public.set_support_thread_status(bigint, text) from public, anon;
grant execute on function public.open_support_thread() to authenticated;
grant execute on function public.send_support_message(bigint, text, text) to authenticated;
grant execute on function public.mark_support_read(bigint, boolean) to authenticated;
grant execute on function public.set_support_thread_status(bigint, text) to authenticated;
