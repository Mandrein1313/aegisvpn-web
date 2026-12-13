-- SecureVPN: automatically delete support messages older than 30 days.
-- Keeps support_threads and all current chat functionality intact.
-- Run this script once in Supabase SQL Editor.

-- Ensure pg_cron is available (Supabase supports this extension).
create extension if not exists pg_cron;

-- Index supports efficient age-based cleanup.
create index if not exists support_messages_created_at_cleanup_idx
  on public.support_messages (created_at);

-- Remove any prior job with this name so rerunning this script is safe.
do $$
declare
  v_job record;
begin
  for v_job in
    select jobid from cron.job where jobname = 'securevpn-delete-old-support-messages'
  loop
    perform cron.unschedule(v_job.jobid);
  end loop;
end;
$$;

-- Run every day at 03:17 UTC (10:17 Thailand time).
select cron.schedule(
  'securevpn-delete-old-support-messages',
  '17 3 * * *',
  $job$
    delete from public.support_messages
    where created_at < now() - interval '30 days';
  $job$
);

-- Verify the scheduled job. Expected: one row, active = true.
select jobid, jobname, schedule, command, active
from cron.job
where jobname = 'securevpn-delete-old-support-messages';
