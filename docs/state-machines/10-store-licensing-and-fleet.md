# State Machine 10: Store Fleet, Subscriptions & Offline License Tokens

> Verified against code: `2026-12-01`

## 1. Domain Context & Entities
DumosRx manages multi-tenant pharmacy fleets through cloud subscriptions, web admin tenant controls, and cryptographically verified offline JWT license tokens that protect software integrity when tills are offline for extended periods.

Key entities:
- **Tenant Store**: `stores` ([`2026_01_22_100000_create_stores_table.php`](file:///Users/admin/Documents/Projects/DumosRx/laravel-server/database/migrations/2026_01_22_100000_create_stores_table.php))
- **Billing Subscriptions**: `subscriptions`
- **Offline License Engine**: `LicenseGuard` (client offline JWT validator)
- **Store Sync Gate**: [`store-refusal.ts`](file:///Users/admin/Documents/Projects/DumosRx/client/lib/db/sync-engine/store-refusal.ts)
- **Token Manager**: `personal_access_tokens`

---

## 2. Governing State Fields & Enums

### Store Fleet Lifecycle (`stores`)
- `status`: `'Active'` | `'Suspended'` (manual freeze by platform admin or payment failure).
- `deleted_at`: Soft-deleted timestamp (marks tenant as `'Archived'`).
- `is_demo`: `1` (sandbox store) | `0` (live customer).
- `license_token`: Signed offline RS256/HS256 JWT string containing plan features, max tills, and expiry timestamp.

### Subscription Status (`subscriptions`)
- `status`: `'active'` | `'scheduled'` | `'expired'` | `'cancelled'` (`'grace_period'` is in the enum but never written). A trial is `is_trial = 1`, grace is derived from `end_date`.
- `'scheduled'`: a paid plan an admin queued to start when the current one ends (DEC-032). It governs from `start_date` and is flipped to `'active'` by `subscriptions:activate-scheduled`.

### Client License Verification States (`LicenseGuard`)
- **`VALID`**: Token signature valid, not expired, system clock authentic.
- **`EXPIRED`**: Token validity date has passed; entering grace period.
- **`CLOCK_TAMPERED`**: Client system wall-clock detected moving backwards behind high-watermark timestamp.
- **`DEVICE_REVOKED`**: Device ID or store blacklisted by central server.

---

## 3. State Transition Diagram

```mermaid
stateDiagram-v2
    [*] --> Trial: Store Sign Up
    Trial --> Active: Subscription Paid (Paystack / Flutterwave)
    Trial --> GracePeriod: Trial ends without payment
    Trial --> Free: Admin ends the trial (end-trial), nothing queued
    Trial --> Active: Trial ends or is ended by admin with a plan queued behind it
    Active --> Active: Queued plan takes over at the current plan's end_date
    Active --> GracePeriod: Renewal charge fails
    GracePeriod --> Active: Payment recovered
    GracePeriod --> Expired: Grace period expires (subscription_plans.grace_period_days)
    
    Active --> Suspended: Platform Admin manual suspension
    Suspended --> Active: Admin unsuspends store
    
    Expired --> Archived: Admin Archives Store (tokens revoked, deleted_at set)
    Suspended --> Archived: Admin Archives Store
    Archived --> Purged: Super Admin hard-purges tenant and all data
    
    state "Offline Client License Verification" as OfflineCheck {
        ValidToken --> ClockTampered: System clock rolled back > watermark
        ValidToken --> ExpiredToken: Expiration date reached
        ClockTampered --> Lockout: POS functions locked; contact support
    }
```

---

## 4. Transition Triggers & Code Paths

1. **`Subscription Activation`**:
   - Webhook from Paystack verifies payment.
   - `SubscriptionController::activateSubscriptionFromTransaction()` sets `subscriptions.status = 'active'`.
   - Issues fresh cryptographically signed `license_token` to `stores.license_token`.
   - Admin `activate-plan` (bank transfer) with `start = now` expires the active rows and starts now; with `start = after_current` it inserts a `'scheduled'` row starting at the current row's `end_date`. Only one may be queued. Admin `end-trial` expires the trial now and pulls any queued plan forward to the end of the plan still covering the account, starting it immediately when nothing does. An optional rebate and reason go on the activation's payment row (written at queue time for a scheduled plan) and never change `amount`, revenue or the referral reward (DEC-034). See `laravel-server/AGENTS.md` "Scheduled plans and ending a trial from admin" and "Rebates on manual plan activation".
2. **`Client Offline Verification & Anti-Backdating`**:
   - Client boot calls `LicenseGuard.verify()`:
     - Checks cryptographic signature and payload dates.
     - Compares `current_time` against stored watermark `last_recorded_operation_timestamp`.
     - **Anti-Tampering Guard**: If `current_time < watermark - 1 hour`, the user rolled back the computer clock to evade license expiration. Triggers `CLOCK_TAMPERED` lockout.
3. **`Suspension & Sync Refusal`**:
   - Platform admin clicks "Suspend Store" in Super Admin dashboard.
   - Sets `stores.status = 'Suspended'`.
   - Next sync attempt by any store till is intercepted by [`SyncController.php`](file:///Users/admin/Documents/Projects/DumosRx/laravel-server/app/Http/Controllers/Api/App/SyncController.php).
   - Server returns HTTP 403 with refusal payload.
   - Client [`handleStoreRefusal()`](file:///Users/admin/Documents/Projects/DumosRx/client/lib/db/sync-engine/store-refusal.ts) halts all push/pull queues and surfaces notification.
4. **`Store Archival & Token Revocation`**:
   - Setting `deleted_at` on `stores` triggers token sweeper.
   - Revokes all `personal_access_tokens` linked to that store to prevent stale headless clients from hitting APIs.
5. **`Expiry Reminders & Lapse`** (server, daily):
   - `subscriptions:remind` (10:00 Africa/Lagos) emails the owner at fixed days before `end_date` (yearly 30/14/7/3/2/1, monthly 7/3/2/1, trials 7/3/2/1 or 3/2/1 for trials of 14 days or less) and once after `end_date` while still inside the grace window. Logged per `subscription_id + milestone + end_date` in `subscription_reminders`. See `laravel-server/AGENTS.md` "Subscription expiry reminder emails".
   - `subscriptions:expire` (02:00 UTC) sets `status = 'expired'` only after `end_date + grace_period_days`. In practice the stored statuses are `active`, `expired` and `cancelled`; "trial" is `is_trial = 1` and "grace" is derived from `end_date`, not stored. Once grace ends, `SubscriptionService::resolveEffectivePlan()` returns `free` (status flip or not); the till keeps working on the Free plan rather than locking. The reminder emails show dates only (DD/MM/YYYY, the UTC calendar day) and list what stops on Free per plan.

---

## 5. Invariants & Illegal States

- **Invariant 1: Anti-Backdating Preservation**: The client anti-tampering clock guard must NEVER be bypassed (Rule 8).
- **Invariant 2: Sync Refusal on Inactive Tenants**: A store in `'Suspended'` or `'Archived'` status must NEVER be allowed to sync new sales or download product catalogs.
- **Invariant 3: Cascade Archival**: Archiving a store immediately suspends all of its child devices and staff access tokens.
- **Impossible State**: A store marked `deleted_at IS NOT NULL` with active, unrevoked personal access tokens.

---

## 6. Latent Edge-Case Bugs & Traps

1. **CMOS Battery Failure False Positive**: If an old desktop's motherboard battery dies, its clock may reset to 1970 upon boot, triggering `CLOCK_TAMPERED` lock even for legitimate subscribers.
2. **Offline Grace Period Disagreement**: If the server grants a 7-day grace extension online, an offline till cannot know this until it reconnects. The client license token must embed a built-in offline grace buffer.
3. **JWT Expiry without Notification**: If a token expires during peak business hours, registers suddenly lock mid-transaction unless the client warns cashiers 72 hours in advance.

---

## 7. Diagnostic Queries & State Verification

```sql
-- Find active personal access tokens belonging to archived stores
SELECT pat.id, pat.name, pat.tokenable_id, s.id as store_id, s.deleted_at
FROM personal_access_tokens pat
JOIN users u ON u.id = pat.tokenable_id
JOIN stores s ON s.id = u.store_id
WHERE s.deleted_at IS NOT NULL;

-- Find stores in suspended status with active subscriptions
SELECT s.id, s.name, s.status, sub.status as subscription_status, sub.ends_at
FROM stores s
JOIN subscriptions sub ON sub.store_id = s.id
WHERE s.status = 'Suspended' AND sub.status = 'active';
```

