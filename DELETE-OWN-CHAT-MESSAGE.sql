-- SecureVPN: allow an authenticated customer to delete only their own message.
-- Admin replies and other customers' messages cannot be deleted by this RPC.

create or replace function public.delete_own_support_message(p_message_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_deleted_id bigint;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'message', 'กรุณาเข้าสู่ระบบก่อนลบข้อความ');
  end if;

  delete from public.support_messages m
  using public.support_threads t
  where m.id = p_message_id
    and m.thread_id = t.id
    and t.user_id = v_uid
    and m.sender_id = v_uid
    and m.sender_role = 'customer'
  returning m.id into v_deleted_id;

  if v_deleted_id is null then
    return jsonb_build_object('ok', false, 'message', 'ไม่พบข้อความ หรือคุณไม่มีสิทธิ์ลบข้อความนี้');
  end if;

  return jsonb_build_object('ok', true, 'message_id', v_deleted_id);
end;
$$;

revoke all on function public.delete_own_support_message(bigint) from public, anon;
grant execute on function public.delete_own_support_message(bigint) to authenticated;
