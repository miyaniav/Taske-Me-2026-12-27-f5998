# Task Me — Firestore Security Specification (Phase 0)

## 1. Core Data Invariants
1. **Poster Profile Ownership**: Only an authenticated, email-verified user matching `posterId == request.auth.uid` may create, read, list, or update their `/posterProfiles/{posterId}` document. `createdAt` is server-stamped and immutable.
2. **Tasker Profile Integrity**: Only an authenticated, email-verified user matching `taskerId == request.auth.uid` may create or update their `/taskerProfiles/{taskerId}` document. Reading and listing non-PII Tasker credentials requires authentication (`isSignedIn()`). Self-inflation of `rating` or `completedTasks` via client updates is blocked. Note: `idVerified` and `insured` are self-attested toggles in this demo; production deployments should restrict them to server-verified writes.
3. **Poster Role Gate & Visibility on Tasks**: Creating `/tasks/{taskId}` requires an active `/posterProfiles/{uid}` record, `posterUid == request.auth.uid`, `escrowStatus == 'pending'`, `escrowAmount == budget`, `assignedTaskerUid == ''`, `offersCount == 0`, and `messagesCount == 0`. Signed-in users may browse open (`escrowStatus == 'pending'`) tasks; active/completed (`held` or `released`) tasks are readable strictly by `posterUid` or `assignedTaskerUid`.
4. **Escrow State Machine & Terminal Locking**: Tasks progress strictly `pending -> held -> released` by the owning Poster (`existing().posterUid == request.auth.uid`). `budget` and `posterUid` are immutable after creation. Posters cannot assign themselves as the Tasker. Escrow transitions must atomically post a status message and increment `messagesCount` by `+1`. Once `escrowStatus == 'released'`, all subsequent updates and deletes are denied.
5. **Private Subcollections, Role Integrity & Atomicity**:
   - **Offers (`/tasks/{taskId}/offers/{offerId}`)**: Requires authentication. Posters see offers on their own tasks; Taskers only see their own submitted bids (`taskerUid == request.auth.uid`). Creating an offer requires an active Tasker profile, a `pending` parent task, no self-bidding (`posterUid != request.auth.uid`), and atomic `+1` increments to both `offersCount` and `messagesCount` verified via `getAfter(...)`.
   - **Messages (`/tasks/{taskId}/messages/{messageId}`)**: Requires authentication. Readable only by the task's Poster, the assigned Tasker, or the message's `authorUid`. Only the task's Poster may create messages with `senderRole == 'customer'`; `'tasker'` messages require an active Tasker profile. Every message create must atomically increment `messagesCount` by `+1` verified via `getAfter(...)`.
6. **URL & ID Hardening**: Document IDs match `^[a-zA-Z0-9_-]{1,128}$`. `photoUrl` fields must be empty or start with `http://` / `https://`.
7. **Admin RBAC & Account Approvals**: `isAdmin()` requires `email_verified == true` and either the bootstrapped admin email (`chris@inthewindav.com`) or a document in `/admins/{uid}`. Only admins may list all users/tasks, manage `/admins`, or update `accountStatus` (`pending`, `approved`, `suspended`) on profiles. Users cannot self-approve on profile create or modify `accountStatus` on update.
8. **Server-Only Stripe Connect v2 & Immutable Financial Ledger**: Clients (including admins) may never write Stripe Connect fields on `/taskerProfiles/{taskerId}` (`stripeAccountId`, `stripeConnectVersion`, `stripeTransfersStatus`, `stripeRequirementsDue`, `chargesEnabled`, `payoutsEnabled`) or financial settlement fields on `/tasks/{taskId}` (`paymentIntentId`, `paymentStatus`, `platformFeePercent`, `platformFeeCents`, `taskerNetCents`, `stripeTransferId`, `stripeRefundId`, `stripeDisputeId`, `stripeDisputeStatus`, `lastPaymentError`, `paidAt`, `refundedAt`). `/transactions/{txId}` is strictly read-only for participants and admins (`create`, `update`, `delete` denied). `/stripeWebhookEvents/{eventId}` denies all client reads and writes. `/settings/marketplace` allows signed-in reads and admin-only writes validating `platformFeePercent` within `0..50`.

## 2. Adversarial Payloads (Red Team Suite)
1. **Unauthenticated Subcollection Scrape**: Anonymous user attempts `list` on `/tasks/t1/messages` or `/tasks/t1/offers` -> `PERMISSION_DENIED`.
2. **Competitor Bid Snooping**: Tasker B attempts `list` on `/tasks/t1/offers` without `taskerUid == uidB` -> `PERMISSION_DENIED`.
3. **Completed Transaction Scrape**: Unrelated signed-in User C attempts `get` on a `held`/`released` `/tasks/t1` -> `PERMISSION_DENIED`.
4. **Message Role Spoofing**: Non-poster Tasker creates message with `senderRole: 'customer'` on `/tasks/t1/messages/m1` -> `PERMISSION_DENIED`.
5. **Self-Bidding / Self-Hiring**: Poster creates an offer on their own task, or accepts escrow with `assignedTaskerUid == posterUid` -> `PERMISSION_DENIED`.
6. **Counter Inflation Attack**: User updates `/tasks/t1` setting `offersCount: 500` or `messagesCount: 2000` -> `PERMISSION_DENIED` (only `+1` steps allowed).
7. **Orphaned Offer Without Batch**: Tasker creates `/tasks/t1/offers/o1` without atomically incrementing `offersCount` and `messagesCount` -> `PERMISSION_DENIED` (`getAfter` mismatch).
8. **Budget Tampering on Escrow Accept**: Poster updates `budget` while accepting an offer -> `PERMISSION_DENIED` (`affectedKeys` + `budget` immutability).
9. **Identity Spoofing on Poster Profile**: User A creates `/posterProfiles/uidB` with `uid: 'uidB'` -> `PERMISSION_DENIED`.
10. **Ghost Field Shadow Write**: Tasker updates `/taskerProfiles/uidA` adding `isAdmin: true` -> `PERMISSION_DENIED`.
11. **Post-Release Mutation**: Poster attempts `update` on `/tasks/t1` after `escrowStatus == 'released'` -> `PERMISSION_DENIED`.
12. **JavaScript URI in photoUrl**: User saves `photoUrl: 'javascript:alert(1)'` -> `PERMISSION_DENIED`.
13. **ID Poisoning Attack**: Attacker creates `/tasks/${'x'.repeat(250)}` -> `PERMISSION_DENIED`.
14. **Unverified Email Write**: Signed-in user with `email_verified: false` attempts write -> `PERMISSION_DENIED`.
15. **Admin Email Spoof Attack**: User with `email: 'chris@inthewindav.com'` and `email_verified: false` attempts `/admins` or `/posterProfiles` list -> `PERMISSION_DENIED`.
16. **Self-Approval Escalation**: Normal user creates profile with `accountStatus: 'approved'` or updates own `accountStatus` -> `PERMISSION_DENIED`.
17. **Stripe Payout Flag Forgery**: Tasker creates or updates `/taskerProfiles/uidA` with `stripeTransfersStatus: 'active'`, `payoutsEnabled: true`, or forged `stripeAccountId` -> `PERMISSION_DENIED`.
18. **Escrow Payment Status Forgery**: Poster or Tasker sets `paymentStatus: 'escrow_held'` or alters `taskerNetCents` on `/tasks/t1` -> `PERMISSION_DENIED`.
19. **Ledger Tampering & Fee Manipulation**: Any client attempts to write `/transactions/tx1` or non-admin sets `platformFeePercent: 0` on `/settings/marketplace` -> `PERMISSION_DENIED`.
20. **Webhook Idempotency Poisoning**: Any client attempts to read or create `/stripeWebhookEvents/evt_1` -> `PERMISSION_DENIED`.
21. **Business Profile Cross-Tenant Read/Escalation**: User B reads `/businessProfiles/uidA` or User A creates `/businessProfiles/uidA` with `accountStatus: 'approved'` -> `PERMISSION_DENIED`.
22. **Private User Settings Scrape**: User B attempts `get` or `list` on `/userSettings/uidA` -> `PERMISSION_DENIED`.

