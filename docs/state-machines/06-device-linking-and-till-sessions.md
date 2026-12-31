# State Machine 06: Device Linking, Relink Codes & Till Inspection Sessions

> Verified against code: `2026-12-01`

## 1. Domain Context & Entities
DumosRx runs on physical tills (desktop Tauri apps, browsers, mobile tablets) that must securely pair with a store tenant, maintain persistent device identity for sync replication tracking, and permit emergency Super Admin physical audit inspections without compromising store security or corrupting data.

Key entities:
- **Device Registration**: `user_devices` ([`user_devices_table.php`](file:///Users/admin/Documents/Projects/DumosRx/laravel-server/database/migrations/2026_10_02_000005_create_user_devices_table.php))
- **Ephemeral Relink Codes**: Redis/Cache key `till_relink:<hash>` (15-minute TTL)
- **Sanctum Tokens**: `personal_access_tokens` (scoped by `device_id`)
- **Admin Till Inspection Codes**: `admin_till_codes` ([`admin_till_tables.php`](file:///Users/admin/Documents/Projects/DumosRx/laravel-server/database/migrations/2026_10_09_000001_create_admin_till_tables.php))
- **Admin Till Sessions**: `admin_till_sessions`
- **Client Read-Only Enforcement**: [`till-inspection.ts`](file:///Users/admin/Documents/Projects/DumosRx/client/lib/utils/till-inspection.ts) (`assertWritable()`)

---

## 2. Governing State Fields & Enums

### Device Pairing & Tokens
- `user_devices.device_id`: Canonical hardware/browser UUID (e.g. `DRX-DESK-01`).
- `user_devices.device_label`: Human-readable user-agent label + optional admin nickname.
- `personal_access_tokens.device_id`: Restricts API token validity to a single paired physical device.

### Super Admin Inspection Session (`admin_till_sessions`)
- `started_at`, `expires_at`: Enforces 20-minute rolling idle window and 4-hour hard maximum cap.
- `ended_at`: Null while active; set upon session termination.
- `end_reason`:
  - `'logged_out'`: Admin explicitly ended session.
  - `'idle_timeout'`: Inactivity exceeded 20 minutes.
  - `'hard_cap_timeout'`: Total inspection elapsed time reached 4 hours.
  - `'revoked'`: Super admin code revoked remotely.

---

## 3. State Transition Diagram

```mermaid
stateDiagram-v2
    [*] --> Unpaired: Clean Install / Clear Storage
    Unpaired --> RelinkRequested: Owner picks a branch in Settings > Security > Link a new device (8-char code)
    RelinkRequested --> PairedActive: Device with the same X-Store-Id enters code (within 900s TTL)
    RelinkRequested --> Unpaired: Code expires / rejected
    
    state "Normal Till Operation" as Normal {
        PairedActive --> CashierOperating: Staff signs in with PIN / Password
        CashierOperating --> PairedActive: Shift lock / Logout
        PairedActive --> CashierOperating: Owner resets a forgotten PIN online (throwaway sign-in, device token untouched)
    }
    
    state "Admin Inspection Session (Read-Only)" as Inspection {
        CashierOperating --> CodeVerification: Super Admin inputs 6-digit Till Code
        CodeVerification --> InspectionActive: Hash verified, session minted
        InspectionActive --> InspectionActive: Read queries allowed (assertWritable blocks writes)
        InspectionActive --> CashierOperating: Admin clicks 'End Inspection' (end_reason = 'logged_out')
        InspectionActive --> CashierOperating: 20m Idle Timeout (end_reason = 'idle_timeout')
        InspectionActive --> CashierOperating: 4h Hard Cap Reached (end_reason = 'hard_cap_timeout')
    }
```

---

## 4. Transition Triggers & Code Paths

1. **`Unpaired -> PairedActive (Relink Flow)`**:
   - The owner opens Settings > Security > Link a new device and picks the branch (`POST /app/relink-code` with `store_id`; owner of that store only, never an impersonation token). Support can issue one for the owner from the platform portal.
   - Server creates a single-use 8-character code, stores it with a 900-second TTL, bound to that `store_id`.
   - The device enters it under Settings > Data & sync > "Have a re-link code?". `consume` refuses unless the device's `X-Store-Id` matches the code's store (a till sending none is refused too), so it works for a device that already works as that branch, not a blank one. Server mints a device-scoped Sanctum token and returns the code's `store_id`.
   - Before saving the token the till checks its local stores against that store (same check as the email link). On a mismatch the token is not saved and `StoreSwitchConfirmDialog` opens (DEC-087). The spent code's token stays in the dialog's memory: if the check can't reach `GET /stores`, **Try again** re-runs only the check; Cancel, closing the dialog or a confirmed wipe signs that token out on the server (DEC-089).
   - Settings > Security > Devices lists each token with the branch from `user_devices.store_id`; the owner can rename it (`PUT /sessions/{id}/name`, `device_nicknames`) or sign it out.
2. **`Store switch on a device that already holds data`** (setup cloud sign-in, a new registration, `/start` links, Settings' cloud link):
   - Same account (any local store is one of the account's stores): nothing is deleted; the active store changes and a sync runs. Settings and the "Someone else" email sign-in also count the login user's own `store_id` (staff).
   - Every local store is one this device made and never pushed (its `stores` `INSERT` still queued): an account with no stores at all (empty `GET /stores` and no `store_id`) adopts it silently, as before. An account that already has stores, owned or as staff, does not: Settings shows `DeviceUploadConfirmDialog` (account email, store names, unsynced sales) with **Upload to this account** / **Cancel**, the token in memory until confirmed; the email sign-in refuses and points at Settings (DEC-089).
   - Otherwise `StoreSwitchConfirmDialog` opens while the new token is held in memory only. Unsynced sales or changes (counted locally) offer **Sync them first** with the old token, then **Delete and continue** with an owner or admin PIN only after that sync left something unsent. The new token is saved only after the wipe. From Settings, the wipe ends on Setup's sign-in (`/login?tab=setup&step=cloud`) with no token saved. The "Someone else" email sign-in refuses instead of switching. If the account's stores cannot be fetched and the local check (own `store_id`) does not settle it, every path says it couldn't check and saves nothing; Settings keeps the token in memory for **Try again**. See `client/AGENTS.md` ("Store switch guard"), DEC-036 and DEC-069.
   - A sale already pushed under the wrong account is refused `permission_denied` and stays parked in `_sync_queue` (A-520), so it still counts as unsent here.
3. **`InspectionActive Initiation`**:
   - Super Admin physically arrives at a store till during an audit.
   - Types their assigned 6-digit admin code. Server validates against `admin_till_codes.code_hash`.
   - Creates row in `admin_till_sessions` with `expires_at = now + 20min`.
   - Client receives inspection token and sets in-memory flag `dumos_till_inspection = true`.
4. **`Inspection Enforcement (assertWritable)`**:
   - Every write operation in the client (`insert()`, `update()`, `softDelete()`, `foldStockQuantities()`) passes through `assertWritable()`:
     ```typescript
     if (isTillInspectionSession()) {
       throw new Error("Cannot modify records during an active admin till inspection session");
     }
     ```
   - Automatically prevents auto-heal or cashier transactions from running in the background.
5. **`Session Termination`**:
   - Admin clicks "Exit Inspection", or client detects rolling idle timeout (20 mins) or hard ceiling (4 hours).
   - Server marks `ended_at = NOW()` and logs `end_reason`.
   - Client clears `dumos_till_inspection` and restores normal cashier mode.

---

## 5. Invariants & Illegal States

- **Invariant 1: Absolute Read-Only in Inspection**: While `dumos_till_inspection` is active, NO database mutations can occur on the physical till. Background sync pushes and stock auto-healing are suppressed.
- **Invariant 2: Single-Use Relink Codes**: Relink codes are purged from cache immediately upon first successful consumption.
- **Invariant 3: Hard Ceiling Cap**: An inspection session cannot be extended indefinitely by continuous activity; after 4 hours, termination is mandatory.
- **Invariant 4: No Silent Wipe of Unsynced Sales**: A store switch never deletes sales or changes that exist only on the device without a failed sync attempt and an owner or admin PIN, and never saves the new account's token before the wipe.
- **Impossible State**: An `admin_till_sessions` row with a non-null `ended_at` but a null `end_reason`.

---

## 6. Latent Edge-Case Bugs & Traps

1. **Inspection Storage Is Session-Scoped**: `dumos_till_inspection` lives in `sessionStorage` (`till-inspection.ts`), so browser restarts don't leave a till stranded in read-only mode.
2. **Token Device Mismatch & Rotation Grace**: If an API request carries a token whose `device_id` disagrees with `X-Device-Id`, requests are rejected (subject to the till token rotation grace window).
3. **Multi-Store Staff Login Collisions (`ambiguous_multi_store_match`)**: Because `getUsersByUsernameOrEmail()` scans all synced stores on the device, two stores sharing the exact same `username` and `PIN` on a multi-store device trigger an ambiguity block in [`auth-login.ts`](file:///Users/admin/Documents/Projects/DumosRx/client/lib/context/auth-login.ts). Staff may also log in via unique email (`username` or `email` + PIN / password / till code).
4. **Owner PIN Reset Never Relinks**: "Forgot PIN?" for a `store_owner` signs in with email and password only to call `/profile/set-pin`, then logs that token out in the background (the result does not wait for `/logout`, DEC-089). It never stores the token, links the device or switches store (`client/AGENTS.md`, "Owner PIN reset from the lock screen").
5. **Bare Device ID Presentation**: Presenting bare `DRX-` IDs in UI/logs without resolving against `user_devices.device_label` and `device_nicknames` violates Rule 6 and causes operator confusion during audit reviews.

---

## 7. Diagnostic Queries & State Verification (MySQL — set UTC session timezone first)

```sql
SET time_zone = '+00:00';

-- Find active admin till sessions that have exceeded their hard cap or expiration
SELECT id, admin_id, store_id, device_id, started_at, expires_at, ended_at
FROM admin_till_sessions
WHERE ended_at IS NULL AND (expires_at < UTC_TIMESTAMP() OR TIMESTAMPDIFF(HOUR, started_at, UTC_TIMESTAMP()) > 4);

-- Audit expired or revoked till codes
SELECT id, admin_id, label, last_used_at, revoked_at
FROM admin_till_codes
WHERE revoked_at IS NOT NULL;
```

