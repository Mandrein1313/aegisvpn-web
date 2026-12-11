# Finance security patch

## What changed
- QR/TrueMoney top-up submission no longer increases `profiles.balance` in browser JavaScript. It creates a `pending` row in `public.topup_requests`.
- Credit is added only by the `review_topup_request` database RPC after a Supabase-authenticated account with `profiles.role = 'admin'` approves it. The RPC locks the request row and prevents duplicate approval.
- Package purchases require the atomic `purchase_package` RPC; direct browser-side balance updates are removed.
- Promo redemption requires the `redeem_promo_code` RPC; local-only credit fallback is removed.
- Signup bonus uses the transactional `claim_signup_bonus` RPC.
- Authenticated browser users are no longer granted direct UPDATE permission on wallet balance, role, plan, or suspension fields.
- Admin manual credit uses `admin_adjust_credit` and requires a Supabase admin role.

## Required deployment
1. Back up the Supabase database.
2. Run the complete updated `supabase-schema.sql` in Supabase SQL Editor.
3. Deploy the updated website files.
4. Ensure the intended administrator has a Supabase Auth account and `public.profiles.role = 'admin'`. The existing website admin login is local-only and is not sufficient authorization for the new secure credit RPCs.
5. Add an admin review screen wired to `review_topup_request` (the current website admin console does not yet provide this approval UI). Until then, submitted top-ups remain pending and are not credited.

## Important
- A QR code or user-entered transfer reference is not proof of payment. Do not approve until payment has been verified in the receiving bank/TrueMoney account.
- Existing balances are not reconstructed from browser localStorage. Reconcile past payments against actual payment records before correcting balances.
- This patch has passed local JavaScript syntax checks only. It has not been run against your live Supabase project or a real payment provider.
