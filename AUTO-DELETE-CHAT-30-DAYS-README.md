# SecureVPN Auto Delete Chat — 30 Days

## What it does
- Deletes rows from `public.support_messages` older than 30 days.
- Runs daily at 03:17 UTC (10:17 Thailand time).
- Keeps `public.support_threads` (chat rooms) intact.
- Does not change the working customer/admin chat JavaScript or Realtime setup.
- The deletion runs inside Supabase; GitHub Pages does not need to stay open.

## Install
1. Back up your database before applying the change.
2. Open Supabase Dashboard → SQL Editor.
3. Open `AUTO-DELETE-CHAT-30-DAYS.sql`, copy all SQL, and run it once.
4. Confirm the verification query returns one row with `active = true`.
5. No GitHub Pages redeploy is required for this database-only scheduled cleanup.

## Test / verify
Run:

```sql
select jobid, jobname, schedule, active
from cron.job
where jobname = 'securevpn-delete-old-support-messages';
```

To check whether any messages currently qualify for deletion (read-only):

```sql
select count(*) as messages_older_than_30_days
from public.support_messages
where created_at < now() - interval '30 days';
```

The job deletes only messages older than 30 days. It does not delete chat threads. Existing messages are retained until they cross the 30-day threshold and the next daily run executes.
