# State Machine 07: Multi-Till Stock Audit & Distributed Lease Sessions

> Verified against code: `2026-12-01`

## 1. Domain Context & Entities
Physical cycle counts can span long sessions across multiple tills/phones. DumosRx combines offline-first local SQLite drafts, live stock-baseline re-reads at the moment each shelf row is counted, and a server-enforced distributed lease over `audit_sessions` to prevent two tills from overwriting the same count.

Key entities:
- **Cloud Audit Sessions & Items**: `audit_sessions`, `audit_session_items` ([`AuditSession.php`](file:///Users/admin/Documents/Projects/DumosRx/laravel-server/app/Models/AuditSession.php), [`AuditSessionService.php`](file:///Users/admin/Documents/Projects/DumosRx/laravel-server/app/Services/Audit/AuditSessionService.php), [`AuditSessionItemWriter.php`](file:///Users/admin/Documents/Projects/DumosRx/laravel-server/app/Services/Audit/AuditSessionItemWriter.php))
- **Client Drafts & Hooks**: `stock_audit_drafts` / `stock_audit_draft_items` ([`use-stock-audit-draft.ts`](file:///Users/admin/Documents/Projects/DumosRx/client/lib/hooks/use-stock-audit-draft.ts), [`use-cloud-audit-session.ts`](file:///Users/admin/Documents/Projects/DumosRx/client/lib/hooks/use-cloud-audit-session.ts), [`use-pre-audit-sync.ts`](file:///Users/admin/Documents/Projects/DumosRx/client/lib/hooks/use-pre-audit-sync.ts), [`use-audit-counting.ts`](file:///Users/admin/Documents/Projects/DumosRx/client/lib/hooks/use-audit-counting.ts))
- **Reconciled Ledger**: `stock_audits`, `stock_batches`, `stock_movements` ([`inventory-adjustments.ts`](file:///Users/admin/Documents/Projects/DumosRx/client/lib/db/queries/inventory-adjustments.ts))

---

## 2. Governing State Fields & Lease Controls

### Cloud Session Status & Lease (`audit_sessions`)
- `status` (`AuditSession` constants):
  - `'in_progress'` (`STATUS_IN_PROGRESS`)
  - `'completion_pending_sync'` (`STATUS_COMPLETION_PENDING_SYNC` — submitted locally, awaiting `stock_audits` row arrival in `sync/push`)
  - `'completed'` (`STATUS_COMPLETED`)
  - `'abandoned'` (`STATUS_ABANDONED`)
- `active_till_id`: Device ID holding the write lease (`X-Device-Id`).
- `active_user_id`: User holding/renewing the lease.
- `lease_version`: Integer incremented on takeover (`1` on creation).
- `lease_expires_at`: UTC timestamp (`LEASE_DURATION_SECONDS = 300`, renewed by client heartbeat every `60_000` ms).
- `submitted_stock_audit_id`: UUID of the first `stock_audits` adjustment record emitted on submit (used to transition `'completion_pending_sync' -> 'completed'`).

### Local Pre-Audit Sync & Audit Status
- `usePreAuditSync` state: `'syncing' | 'ready' | 'stale' | 'failed'` (`PRE_COUNT_PULL_DEADLINE_MS = 60_000`, `MAX_ATTEMPTS = 3`).
- `stock_audits.status`: `'reconciled'` (set directly inside `submitStockAudit()`).

---

## 3. State Transition Diagram

```mermaid
stateDiagram-v2
    [*] --> PreSyncing: Open Cycle Count (sync(true), 60s deadline)
    PreSyncing --> Ready: Pull succeeds
    PreSyncing --> Failed: Timeout / error (auto-recovers on APP_EVENTS.syncCompleted)
    PreSyncing --> Stale: Offline or user confirms "Count anyway"
    Failed --> Ready: Background pull completes (2s poll + event)

    Ready --> InProgress: startSession() or resume active session
    Stale --> InProgress: Offline draft works locally; cloud init retries on 'online'

    state "Cloud Lease (audit_sessions)" as Cloud {
        InProgress --> InProgress: heartbeat (60s) & upsertSyncedItems (1.5s debounce)
        InProgress --> InProgress: takeoverSession() [increments lease_version anytime]
        InProgress --> Abandoned: abandonSession() ("Start over")
        InProgress --> CompletionPendingSync: completeSession() before stock_audits pushed
        InProgress --> Completed: completeSession() when StockAudit already on server
        CompletionPendingSync --> Completed: confirmSyncCompletion() on sync push OR 24h grace expiry
    }
```

---

## 4. Transition Triggers & Code Paths

1. **Pre-Audit Background Sync & Catalog Reconciliation (`usePreAuditSync` + `useAuditSheetSource`)**:
   - Loads cached SQLite catalog rows immediately so staff can start counting without a blank wait wall while `'syncing'` runs in the background, and surfaces a post-sync diff banner (`computeAuditSyncDiff`) reporting whether and which products' quantities changed. Blocks editing and submission (`isBlockedBySync`) **only** when `'failed'` (after 60s / error while online); a recovery listener transitions `'failed' -> 'ready'` once background pull lands.
   - `reconcileAuditDraftWithCatalog` (`audit-reconciliation.ts`) refreshes uncounted items, appends new products, marks missing ones `isDeleted: true`, and preserves all already-counted rows (`countedQty`, `baselineQty`). Optional **Blind Count** hides `systemQty`/`diff` in the UI without altering `baselineQty` capture.
   - Local drafts store `cloudSessionId` so resuming never recreates an already-completed session across tills.
2. **Cloud Session Init, Locking & Item Sync (`AuditSessionService` + `AuditSessionItemWriter`)**:
   - `startSession` locks the parent `Store` row (`lockForUpdate`), settles expired `'completion_pending_sync'` sessions (`PENDING_SYNC_GRACE_HOURS = 24`), and inserts initial items in chunks of `200`.
   - `heartbeat`, `syncBatchItems`, `takeoverSession`, `completeSession`, and `abandonSession` all run inside `DB::transaction(..., 3)` with `AuditSession::lockForUpdate()` **before** verifying `status === 'in_progress'`, `active_till_id`, and `lease_version` (`assertLeaseHeld`, returning HTTP `409` on mismatch).
   - `upsertSyncedItems()` sorts dirty items by `product_id` (`sortKeys(SORT_STRING)`) before `200`-row upserts to avoid MySQL gap/row lock deadlocks.
3. **Live Count Baseline (`useAuditCounting::countRow`)**:
   - Applies immediate optimistic state (`applyOptimisticCount`), guarded by `createCountSequencer()`, then re-reads SQLite `getProductStockQuantity(id)` to capture live `baselineQty` (`applyCountBaseline`) at the moment of counting so ongoing POS sales don't create phantom variances.
4. **Freshness Warning & Submission (`StockAudits` + `submitStockAudit`)**:
   - Review step checks `useCountFreshness(countedProductIds)`; if movements occurred after counting, **Submit audit** stays disabled until `staleAcknowledged` is checked.
   - Inside one SQLite `transaction`, `submitStockAudit` writes `stock_audits` (`'reconciled'`), updates batch `cost_price` and `products.selling_price`, and applies `diff` via `applyStockAdjustmentDelta` (creating `AUDIT-*` batch if positive, or deducting FEFO + expired-batch fallback if negative).
   - Calls `cloud.complete(auditIds?.[0] || null)` and clears the local draft. Server sets `'completion_pending_sync'` until `SyncController` sees the pushed `stock_audits` row and calls `confirmSyncCompletion()`.

---

## 5. Invariants & Illegal States
- **Invariant 1 (Locked Lease Check):** `heartbeat`, `syncBatchItems`, and `completeSession` must always lock the `AuditSession` row before validating `lease_version`.
- **Invariant 2 (Monotonic Lease Versions):** Requests with stale `lease_version` or non-matching `active_till_id` are rejected with `AuditSessionConflictException` (HTTP `409`).
- **Invariant 3 (Only Adjusted Non-Deleted Items Post):** `selectAdjustedAuditItems` excludes `isDeleted` items and unchanged rows (`diff === 0 && costDiff === 0 && sellingDiff === 0`).
- **Invariant 4 (No Completed Session Without Timestamp):** `'completed'` sessions always have `completed_at` set.

---

## 6. Known Traps & Caveats
1. **Stale Pre-Sync Freshness (`A-211`):** Counting offline or clicking "Count anyway" compares against local stock as of the last sync until `useCountFreshness` flags stale movements at review.
2. **MySQL Row-Locking vs SQLite Tests:** `AuditSessionSyncItemsLockingTest` exercises lock logic in SQLite; monitor Sentry for `sync-items` deadlocks under concurrent MySQL load.

---

## 7. Diagnostic Queries (MySQL — run `SET time_zone = '+00:00';` first)

```sql
SET time_zone = '+00:00';

-- Active audit sessions whose 5-minute lease has already expired
SELECT id, store_id, name, active_till_id, lease_version, lease_expires_at
FROM audit_sessions
WHERE status = 'in_progress' AND lease_expires_at < UTC_TIMESTAMP();

-- Sessions stuck in completion_pending_sync
SELECT id, store_id, submitted_stock_audit_id, last_synced_at
FROM audit_sessions
WHERE status = 'completion_pending_sync';
```
