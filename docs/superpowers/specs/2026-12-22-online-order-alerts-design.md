# Online order alerts and single-claim fulfilment (Design)

Status: design, not implemented. Date: 2026-12-22. Revision 4: final adjustments after the owner's decisions.

- Sections 3, 4 and 4A are verified findings. Section 4A traces storefront stock reservation and lists the bugs found.
- Section 2A states the connectivity principle and checks every flow against it.
- Sections 5.3 (snapshot field checklist), 5.6 (recovery), 5.7 (idempotency matrix) and 10 (phantom repair) hold the revision-4 changes.
- Section 9 is the interface the device-tracking design aligns to.
- Section 16 is the decision log.

> **Known limitation: double-selling a device is detected, not prevented.** An offline till that hasn't received a reservation can sell the same physical device through ordinary POS. That offline sale is kept. The conflict is detected when it syncs, alerts are raised (in-app, plus email; D-33), and a manager resolves it through an audited workflow (the device design's Reassign). Reservations and allocations only reduce how often this happens. No text in this design, in the guides or in the UI may say they prevent double-selling.

## 1. Owner report and decisions so far

- **Report:** an online order appeared only in the bell. Clicking it showed "No online orders found". There was no dedicated place to find online orders.
- **Owner decisions (recorded in section 16):**
  - Fulfilling an online order requires an internet connection and a server claim. Regular POS sales stay offline-first.
  - The claim is a 5-minute renewable lease with explicit release.
  - The chime is on by default and can be turned off per device.
  - Permissions are enforced on the server, with a compatibility path for old apps.
  - A crashed fulfilment must be recoverable from another till without a duplicate sale.

## 2. Summary of the design

1. **Bug fix:** online-order calls send `X-Store-Id`. The cache is per store and refreshes when the list opens. A request failure shows an error state, never "No online orders found".
2. **Alerts:** a layout-level hook checks the active store's pending orders every 60 s. It drives a toast with View, a chime (on by default, per device), badges on the POS nav item and on a new Online Orders button beside Held Sales, and Action Center items. The count is the server's `pending` state; dismissing a notification doesn't change it.
3. **Fulfilment** has three steps.
   - **Claim:** the server locks the order for one user on one till. It issues a `claim_token` with a 5-minute lease, renewable up to a 30-minute total hold, and mints `fulfilment_sale_id`.
   - **Plan:** the till computes the full sale (every row and every id) in memory and writes nothing.
   - **Complete:** the till sends the token and that plan, the **sale snapshot**. The server stores the snapshot, marks the order `fulfilled`, and only then does the till write those exact rows locally. They reach the server through normal sync.
4. **Recovery:** the snapshot lives on the server, so any authorised till can write the identical rows if the original till never records the sale. Identical ids make a double write harmless: the server's existing resent-insert handling turns a second copy into a no-op and applies no second stock change.
5. **Old apps:**
   - The server ships first.
   - Old apps can't see the claim, so the server shows them claimed orders as `packed`. Their modal only offers Fulfil on `pending` orders.
   - The server refuses a second online-order sale and its stock movements at push, and alerts the owner.
   - The shims retire on the existing device version census.

## 2A. Connectivity principle

DumosRx is offline-first, except for functionality that inherently depends on the online storefront. Those operations need a live server connection and a server confirmation. They are never completed locally and queued as if they had succeeded. If the connection is lost, the user is told, and the operation stays incomplete.

- **Online-only:**
  - online checkout and order placement;
  - retrieving and managing online orders (list, mark ready, cancel);
  - claim, renew, release and takeover;
  - allocating devices;
  - complete (fulfilment);
  - recovery;
  - phantom repair (section 10).
- **Offline-first, unchanged:** regular POS sales, stock intake, adjustments and counts, transfers, and reports.
- **The device design defines two further classes, also online-only:**
  - **Identify-and-sell:** a new device needs server verification before it is sold. This is an owner-sanctioned exception; a device that is already verified sells offline.
  - **Server-decided reconciliations:** the serial "different devices" resolution and the audited IMEI override. They disable themselves offline and are never queued as done.

Each flow, checked against the principle:

| Flow | Behaviour that complies |
|---|---|
| List and badge | Fetched only while online. Offline, the list shows "You're offline" (never an empty list), and the badge shows its last count muted, marked "last checked HH:mm". Display only; nothing can be acted on |
| Claim | No request while offline. "Online orders need an internet connection." Nothing is cached as claimed |
| Renew failure (offline or a network error) | The dialog shows "Connection lost. Your hold ends at HH:mm. Nothing has been recorded." and Confirm is disabled. After `claim_expires_at` (server time, as last returned), the dialog treats the claim as lapsed. When back online it must claim again (5.5) |
| Release on Cancel, close or unload | Best effort (`fetch` with `keepalive`). If it fails, the claim still lapses on the server within 5 minutes. Release is never queued for later, because a release replayed after a new claim could release someone else's claim. The token check makes that harmless, but there is no reason to queue it |
| Complete | Requires a 200. A timeout leaves the order in a local **"result unknown"** state. The UI says "We couldn't confirm with the server whether this order was fulfilled. Reconnect to check. Nothing has been recorded on this till." The till retries with the same token only when online, and writes nothing until the server answers. This is a pending question to the server, not a queued success |
| Applying the snapshot locally | Happens only after the server confirmed fulfilment. The sale rows then upload through ordinary sync, like any sale. The fulfilment itself is already settled on the server, so this is not completing locally |
| Recovery (original till or a manager) | Online only. It calls the server, pulls, then applies. Offline, the action is disabled with the reason |
| Cancel and mark ready | Online only and server-confirmed, as today. A failure shows an error and leaves the order unchanged. There is no optimistic local status |
| Allocate (device Phase 2) | Online only. A failure keeps the previous server-side set, and the UI shows the server's set, not the local selection |
| Phantom repair | Needs the server to confirm the duplicate first (section 10). Offline, the action is disabled |

## 3. Verified findings: the bug

| # | Finding | Evidence |
|---|---|---|
| RC-1 | The three online-order calls send no `X-Store-Id`. For an owner (`users.store_id` is null by design) the server falls back to an unordered "first" store, so a multi-store owner gets an empty list for other branches | `client/lib/api/client-fleet-billing.ts:144-159`; `base-client.ts:113-119`; `OnlineOrderController.php:35-48`; header support tested at `OnlineOrderControllerTest.php:101` |
| RC-2 | `isError` is never read. An error, or a request paused under `networkMode: "offlineFirst"`, renders "No online orders found" | `online-orders-modal.tsx:53-63,139`; `query-client.ts:10` |
| RC-3 | The query key `["online_orders"]` has no store, `staleTime` is 5 minutes, and the modal is always mounted, so the list goes stale and can show another store's orders | `query-keys.ts:168-172`; `query-client.ts:11`; `dashboard-layout.tsx:244` |
| C-1 | Notifications are per user, with no store or order id | `create_notifications_table.php`; `StorefrontCheckoutService.php:314-319`; `NotificationController.php:41-44` |
| C-2 | The bell is the only way into the online-orders list. There is no POS entry, badge, toast or sound | grep `useOnlineOrdersModal` |
| C-3 | Fulfilment marks only the caller's notification read | `OnlineOrderController.php:190-193` |
| C-4 | The guide claims orders appear "in real time" on POS | `web/lib/guides/operations-guides.ts:175` |

Which root cause hit this owner depends on Q1.

## 4. Verified findings: sales, sync and idempotency

- **The server never creates sales** (no `Sale::create` in `app/`). Sales are written on the till by `insert()` and pushed.
- **Today's fulfilment is local-first.** The till writes the sale with a random id and `transaction_number = 'ONL-{orderId}'` (`use-fulfill-online-order-mutation.ts:56-76`), then calls `/fulfill`, whose `commitTransition` (lock, then `pending` only) answers a repeat with a 409. A second till writes its own sale before it receives that 409.
- **Duplicate sales at push.** `sales.transaction_number` is unique (`2024_01_20_000005_create_sales_system_tables.php:61`). A duplicate `sales` INSERT throws and is recorded as `failed` (`SyncController.php:603-617`); there is no special duplicate handling for sales. **Unverified:** that sale's other rows (`sale_items`, `stock_movements`) are separate changes and are probably accepted, which would deduct stock twice.
- **Resent inserts are idempotent (verified).**
  - The existence probe turns an INSERT whose id already exists into an UPDATE (`SyncController.php:221-229`, logged as "accepted without writing").
  - A stock movement's batch delta is recorded only on the genuine-insert path (`SyncController.php:345-351`, applied at `:592-596`).
  - The same movement id pushed twice therefore moves stock once. The recovery design (5.6) rests on this.
- **Stock-batch quantity on the server** is changed by deltas from pushed movements (`StockBatchDeltaApplier`), with the batches locked in id order (A-217).
- **Order status enum:** `pending | packed | fulfilled | cancelled`. `packed` is unused by the API.
- **Stock reservation:** `availableQuantity()` holds stock for `pending` orders (`StorefrontCheckoutService.php:32-45`).
- **The old modal offers Fulfil only for `pending`** (`online-orders-modal.tsx:204`). The section 10 masking relies on this.
- **Old clients send no `X-App-Version` on online-order calls.** These calls don't use `syncHeaders()`, so a missing header identifies a legacy caller.
- **Version census:** `UserDeviceTracker` records `app_version` per device (`UserDeviceTracker.php:42,65`). The `LegacySaleWithoutStockGate` and `LegacyServicesPullGate` `INTRODUCED_IN` pattern already exists. The client is `0.0.43`.
- **Till identity:** the API token is the linked device account, usually the owner. Staff sign in by PIN locally (`auth-login.ts:143-178`). The cashier reaches the server only through the client-asserted `X-Acting-User-Id`, which `UserDeviceTracker::resolveActingUserId` accepts only for members of the store. `permission:` middleware checks the token user.
- **Precedents:**
  - Locked status checks: `commitTransition`, `AuditSessionService` with `assertLeaseHeld`.
  - Lease plus heartbeat: `audit_sessions.lease_expires_at` with a 300 s lease and a 60 s heartbeat.
  - A pushed row confirming server state: `StockAudit` `created` calls `confirmSyncCompletion` (`StockAudit.php:48`).
  - Optional columns tolerated before their migration runs: `PurchaseOrderLockFence::lockColumnsExist`.

## 4A. Verified findings: how storefront stock is reserved today

All references are to `laravel-server/app/Services/Storefront/StorefrontCheckoutService.php` unless stated otherwise.

- **Product-level, computed on read, no reservation rows.** `availableQuantity()` (`:32-45`) returns `SUM(stock_batches.quantity)` for the product, over batches where `store_id` is the branch **or `NULL`**, minus `SUM(online_order_items.quantity)` for that product over orders of that branch with `order_status = 'pending'`. There is no reservation table, counter or batch-level hold, and no batch is chosen at checkout.
- **Checked twice.**
  - Once in `priceCart()` (`:162`).
  - Again inside the `placeOrder()` transaction (`:257-265`), after `Store::lockForUpdate()` (`:258`). That lock serialises checkouts per branch, so two customers can't both pass the second check for the last unit.
  - `track_stock === false` and `is_available === false` products are handled in `checkAvailability()` (`:52-82`).
  - Demand is summed per product across a cart's parent and add-on lines (`:55-61`).
- **When stock is taken:** the moment the `online_orders` row (`order_status = 'pending'`) and its items commit (`:275-289`).
- **When it is released:** implicitly, when `order_status` leaves `pending`. That happens on fulfil (`OnlineOrderController::commitTransition`), on store cancel, or on the expiry command (`ExpireUnpaidOnlineOrders.php:27-33`, unpaid and not `ready_at`, under a lock at `:51-60`). No release write exists or is needed.
- **When stock is actually deducted:** only when the till's sale `stock_movements` arrive by sync push and `StockBatchDeltaApplier` applies them. The server never deducts stock for an online order itself.

**Bugs found:**

| ID (to assign) | Bug | Evidence | Fix |
|---|---|---|---|
| R-1 (real, today) | **The storefront over-reports stock between fulfilment and the sale reaching the cloud.** Fulfilment moves the order out of `pending`, so its quantity stops counting as reserved at once. The stock movements only land when the till pushes, which takes seconds normally, hours for a till going offline, and never for an orphan. In that window the storefront offers the same units again | `:38-42` counts `pending` only; the deduction comes through push | Count `fulfilled` orders with `sale_recorded_at IS NULL` as still reserved: `whereIn('order_status', ['pending'])->orWhere(fulfilled ∧ sale_recorded_at null)`. This uses the R1 column. Legacy fulfils by old apps have no snapshot but still get `sale_recorded_at` through the `ONL-` match, so they are covered too. A hard cutoff (say 24 h) stops a lost orphan reserving stock forever, and the orphan alert covers it |
| R-2 (likely) | **Expired stock is sold online.** `availableQuantity()` sums every batch with no expiry filter. The till's fulfil check (`findOnlineOrderStockGaps` → `getBatchesForProduct`; the oversell dialog says "unexpired stock") excludes expired batches. A customer can buy stock that exists only in expired batches, and the till then shows a shortfall | `:34-36`; `client/lib/hooks/use-fulfill-online-order-mutation.ts:33-68`; `online-orders-modal.tsx` dialog text | Exclude batches with `expiry_date < today` (store timezone) for products that track expiry. Confirm the exact rule against `getBatchesForProduct` before fixing |
| R-3 (to check) | **`orWhereNull('store_id')` counts store-less batches in every branch.** For a product whose legacy batches have no store, every branch's storefront counts the same units | `:35` | Check whether any NULL-store batches remain after the `StorelessProductAttributor` repairs. If none remain, drop the clause. Otherwise attribute them first |

R-1 belongs in online-order R1, because the new claim flow already writes `sale_recorded_at`. R-1 to R-3 are logged in `docs/KNOWN_BUGS.md` as A-471 to A-473.

**How this fits with per-device allocations (the rule for the device design):**
- **Allocated devices are a subset of quantity that is already reserved.** A pending order's line quantity is already subtracted at the product level, so allocating a device must **not** subtract it again. Doing so would double-count.
- **For unit-tracked products, use the device design's formula (its 6.8.3):**

  ```
  quantity side = Σ batch quantity − committed      (committed = pending lines + R-1's fulfilled-but-unrecorded lines)
  device side   = count(available devices) − Σ quantity of pending lines with no live allocation yet
  storefront available = min(quantity side, device side)
  ```

  - "Available devices" means live, verified and not `unconfirmed`. It excludes devices allocated under a live claim and devices named in a fulfilled order's snapshot whose sale is unrecorded, which is R-1 at device level.
  - This equals my earlier form, `min(batches, devices including allocated) − committed`: allocated devices are removed once, either from the pool or through the demand.
  - The `min` covers both directions. Stock with no device registered against it can't be sold online if the product requires a device at fulfilment. Devices that are unverified or in conflict don't count.
- **It can go negative.** POS sales (offline or not), write-offs or count shortfalls after orders were placed can reduce stock below what's reserved. A negative value means over-reserved. The storefront shows it as out of stock (`< requested` already does this). Pending orders are not cancelled automatically; the till's existing stock-gap dialog surfaces the shortfall when someone fulfils. With devices, `complete`'s `unit_unavailable` check refuses a device that is gone.
- **Product-level and device-level counts can disagree.** They do so legitimately when there are unregistered units, pending, conflicted or `unconfirmed` devices, or offline sales not yet pushed. The `min` rule means the storefront never offers more than either count allows. The till's device picker is the authority at fulfilment.

## 5. Architecture

### 5.1 Data model (server only, never synced, so the AGENTS §5 schema-parity rule doesn't apply)

**`online_orders`**: new nullable columns. No enum change.

| Column | Type | Meaning |
|---|---|---|
| `claim_token` | uuid | Fence. Set on claim and cleared on release or complete |
| `claimed_at` | timestamp | Start of the current hold. Drives the 30-minute cap |
| `claim_expires_at` | timestamp | Server `now()` + 300 s on claim and renew. Never MySQL `NOW()` (AGENTS §7) |
| `claimed_by_user_id`, `claimed_device_id`, `claimed_device_label` | uuid/string | Who and which till, shown as a name plus a device label, never a bare DRX id |
| `fulfilment_sale_id` | uuid | Minted once on the first claim and never changed |
| `fulfilment_snapshot` | json (longtext) | The exact rows to write, sent with `complete` (5.3) |
| `fulfilled_at`, `fulfilled_by_user_id`, `fulfilled_device_id`, `fulfilled_claim_token` | | Stamped by `complete` |
| `sale_recorded_at` | timestamp | Set when a pushed `sales` row with `id = fulfilment_sale_id` (or `transaction_number = ONL-{id}`) lands |
| `recovered_by_user_id`, `recovered_device_id`, `recovered_at` | | Last recovery write (5.6). Audit only |
| `duplicate_sale_ids` | json | Sale ids refused as second online-order sales (section 10). Used to refuse their child rows |

**`notifications`**: nullable `store_id` and `online_order_id`. `/alerts` returns `storeId`, `onlineOrderId` and `link = /pos?panel=online-orders&order={id}`.

**Audit trail:** each claim event (section 9) writes one row to the existing `activity_logs` (`ActivityLog`) with the order id, user and device. This answers "who handled it" with no new table.

### 5.2 Relationships

```mermaid
erDiagram
    stores ||--o{ online_orders : "store_id (branch chosen at checkout)"
    online_orders ||--o{ online_order_items : online_order_id
    online_orders ||--o| sales : "fulfilment_sale_id = sales.id; transaction_number = ONL-{order id}"
    online_orders ||--|| fulfilment_snapshot : "embedded json: sale + sale_items + sale_item_batches + stock_movements + sale_services"
    sales ||--o{ sale_items : sale_id
    sale_items ||--o{ sale_item_batches : sale_item_id
    sales ||--o{ stock_movements : "reference_id"
    users ||--o{ online_orders : "claimed_by / fulfilled_by / recovered_by"
    notifications }o--o| stores : "store_id (new)"
    notifications }o--o| online_orders : "online_order_id (new)"
```

### 5.3 The sale snapshot

- **The plan.** `recordSaleItemStock()` today chooses batches by FEFO, computes cost, writes rows, and mints random ids, all in one step. It splits into:
  - `planOnlineOrderSale(order, saleId)`, which only reads local data and returns every row the sale would write, ids included. Child ids come from `generateId()` once, inside the plan.
  - `applySalePlan(plan)`, which inserts exactly those rows through `insert()` in one `transaction()`, so audit logging, the sync queue and cache invalidation behave as today.
  - POS checkout keeps calling the combined path, and only online orders use the split. This is the one change to the shared sale writer. Its tests must show that both paths produce the same rows for the same input.
- **Contents:** the `sales` row (`id = fulfilment_sale_id`, `transaction_number = ONL-{orderId}`, `store_id`, totals, payment, `user_id` = the acting user), plus the `sale_items`, `sale_item_batches`, `stock_movements` (including oversell and owed rows) and `sale_services` rows, each with its id. Plus `schema_version: 1` and the `X-App-Version` that produced it.
- **Server validation at `complete`** (a trust boundary):
  - The sale id equals `fulfilment_sale_id`, and the transaction number is `ONL-{id}`.
  - Every row's `store_id` is the order's store, and every `stock_batch_id` belongs to that store.
  - Product lines match the order lines in product and quantity, and the totals equal `total_amount`.
  - The size is capped at 256 KB, and an online order holds at most 50 lines.
  - The server doesn't recompute FEFO or cost. Those stay with the till, as for every POS sale.
  - **Device lines** (products with `unit_tracking`, from device Phase 1):
    - **Structural check (422):** each line has exactly `quantity` −1 sale movements carrying `inventory_unit_id`, with no unit repeated. Each unit is in the order's `store_id` and has the line's `product_id`.
    - **State check (409 `unit_unavailable`):**
      - Each unit has server-derived `on_hand = 1` and `identity_status = 'verified'`.
      - It is not `unconfirmed`, unless the snapshot marks it `picked_by: "scan"` (D-26; scan only, never typed or list).
      - It is not **held elsewhere**. That means two things: it isn't allocated under another order's live claim, and it isn't named in another **fulfilled** order's snapshot while that order's `sale_recorded_at IS NULL`. The second is R-1 at device level: until that sale syncs, the device still reads `on_hand = 1`.
      - In Phase 2 it must also equal this order's live allocation set.
      - The error names the device (IMEI or serial plus product), never a bare id.
    - **How each device was picked (422):** each device carries `picked_by`, one of `"scan"`, `"typed"` or `"list"`.
      - A `"typed"` entry must carry `confirmed_by_user_id`: a manager entering a PIN on that till. The confirmer must belong to the store, be the owner or hold `manage_online_store`, and not be the packer (the claim's acting user). Otherwise the server returns 422.
      - Each accepted typed entry writes an `ONLINE_ORDER_DEVICE_TYPED_ENTRY` activity log.
      - The PIN is checked on the till, so the confirmer id is client-asserted. This is the same trust level as `X-Acting-User-Id` (section 8).
    - **Device pick record** (audit and receipt reprints only): per device, `inventory_unit_id`, `picked_by`, `confirmed_by_user_id`, and the identifiers as committed (`imei_1`, `imei_2`, `serial_number`). It is never applied to `inventory_units`, so neither `complete` nor recovery can change a device's identity. It counts toward the 256 KB cap.
    - **Placement:** both run after the token checks and before any write, under the order lock plus `lockForUpdate` on each `inventory_units` row in id order.
- **Why a snapshot:** recovery needs the same rows with the same ids on any till. The till can't re-derive them later, because the batch choice and cost depend on the stock at that moment.

**Determinism rules (verified against the writer):**
- **Recovery never re-runs the plan.**
  - `applySalePlan` writes the snapshot's values as given. It never reads current prices, cost, tax settings, `allow_sale_without_stock`, FEFO order or `movementLogIsComplete()`.
  - That last one decides whether oversell compensation rows are written (`client/lib/db/queries/inventory-sale-stock.ts:217-219`), and it differs between devices, so the snapshot records the result: the rows themselves.
- **Server validation at `complete` compares, never recomputes.** It checks the snapshot against the stored order (product ids, quantities, unit prices, totals, store) and checks scope (batches and devices in the store). It doesn't derive FEFO, cost, tax or discounts.
- **`insert()` keeps a supplied `id` and `created_at`, and always stamps `updated_at = now`** (`client/lib/db/base-helpers.ts:125-133`). It fills `store_id` only when missing (`:139-141`).
  - The snapshot therefore carries `id`, `created_at` and `store_id` for every row.
  - `updated_at` may differ on a recovering till. That is harmless, because the second push is a resent insert treated as an update.
- **Local batch quantities aren't in the snapshot.** `insert("stock_movements")` rebuilds the batch from its movements (`base-helpers.ts:99-117,168`), so applying the movements is enough.

**Field checklist** (`client/lib/db/schema.ts`). Every listed column is carried verbatim. Sync bookkeeping columns (`_version`, `_synced`, `_synced_at`, `_deleted`, `updated_at`) are not.

| Table | Fields the snapshot must carry |
|---|---|
| `sales` (1 row) | `id` (= `fulfilment_sale_id`), `transaction_number` (= `ONL-{orderId}`), `store_id`, `customer_id` (null today; online customers go in `notes`), `user_id` (acting user), `prescription_id`, `subtotal`, `tax_amount`, `tax_percentage`, `discount_total`, `discount_percentage`, `discount_amount`, `discount_type`, `total_amount`, `amount_paid`, `change_given`, `payment_method`, `payment_details` (split payments live here; there is no separate payments table), `payment_status`, `transaction_date`, `notes`, `points_earned`, `points_redeemed`, `receipt_printed`, every `is_reseller_sale` and `reseller_*` and `markup_type` column (null or 0 for online orders, but carried, not defaulted), `created_at` |
| `sale_items` (per line) | `id`, `sale_id`, `product_id`, `product_name` (label snapshot), `parent_line_id` (add-on hierarchy, mapped to the snapshot's own line ids), `stock_batch_id`, `quantity`, `unit_price`, `list_price`, `cost_price`, `discount_amount`, `total_price`, `store_id` if store-scoped, `created_at` |
| `sale_item_batches` (per line and batch) | `id`, `sale_item_id`, `stock_batch_id`, `quantity`, `created_at` |
| `stock_movements` (sale, oversell compensation, owed and backorder, and device rows) | `id`, `stock_batch_id`, `product_id`, `movement_type`, `quantity`, `unit_cost`, `total_cost`, `reference_id` (= sale id), `reference_type`, `reason`, `performed_by`, `movement_date`, `status`, `store_id`, `inventory_unit_id` (device Phase 1), `created_at` |
| `sale_services` (per booked service) | `id`, `store_id`, `sale_id`, `service_id`, `service_name`, `quantity`, `unit_price`, `total_price`, `notes`, `created_at` |
| Device pick records (device Phase 1, not table rows) | Per device: `inventory_unit_id`, `picked_by`, `confirmed_by_user_id`, `imei_1`, `imei_2`, `serial_number` as committed (device spec 6.8.2) |
| Envelope | `schema_version`, producing `X-App-Version`, `order_id`, `claim_token` hash (for the audit), `planned_at` |

- **Forward compatibility:** a column that later joins one of these tables must be added to the plan and the checklist, or it will be defaulted on recovery. A test (below) fails when `schema.ts` gains a column on these tables that the snapshot builder doesn't emit.
- **Tests:**
  - **Equivalence:** for the same input, the combined POS path and plan-then-apply write identical rows (excluding `updated_at`).
  - **Recovery determinism:** apply a snapshot on a second database after changing product prices, tax settings, cost, `allow_sale_without_stock` and batch order. The rows must be byte-identical to the original apart from `updated_at`.
  - **Server:** `complete` refuses snapshots whose lines, unit prices or totals disagree with the order. It accepts a correct snapshot without computing FEFO or cost.
  - **Schema guard:** the column-coverage test above.

### 5.4 Endpoints

All of these live under `/app`. Each sends `syncHeaders()`, is scoped by `resolveOrderStoreId()`, and runs in a `DB::transaction` with `lockForUpdate()` on the order row.

| Endpoint | Behaviour |
|---|---|
| `GET /app/online-orders?status=pending` | Existing. Adds the claim fields and `sale_state` (`none`, `awaiting`, `orphaned` or `recorded`; see 5.6). From device Phase 2 it also adds `allocated_unit_ids` for each order with a live claim. That list is display data: online tills use it to refuse those devices at the POS. For callers with no `X-App-Version`, claimed orders are shown as `order_status: "packed"` (section 10) |
| `GET /app/online-orders/awaiting-sale` | Fulfilled orders in this store with `sale_recorded_at IS NULL`, with snapshots. Recovery uses it |
| `POST …/{id}/claim` | Answers by state:<br>• not `pending`: 409 `not_pending`, with who fulfilled it and when.<br>• live claim held by another user or device: 409 `claimed`, with `{user_name, device_label, expires_at}`.<br>• free, expired, or same user and device: new token, `claimed_at = now`, `expires = now + 300 s`, `fulfilment_sale_id ??= uuid`. Returns 200 with the token, sale id, `claim_expires_at`, `hold_ends_at = claimed_at + 1800 s`, and the order with its items. |
| `POST …/{id}/claim/renew` `{claim_token}` | Token matches and not expired: `expires = min(now + 300 s, claimed_at + 1800 s)`, then 200.<br>Expired: 409 `claim_expired`.<br>Token mismatch: 409 `claim_lost`, with the holder.<br>At the cap (the new `expires` would not move): 409 `claim_hold_limit` |
| `POST …/{id}/claim/allocate` `{claim_token, units: [{online_order_item_id, inventory_unit_id}]}` (device Phase 2) | Token checks as for `renew` (`claim_expired` / `claim_lost`). Then, under the order lock plus `lockForUpdate` on each unit in id order, each device is checked as at `complete` (5.3, state check). The call **replaces** this order's allocation set, all or nothing, so repeating it is idempotent. An empty list clears the set. It never extends the lease; `renew` stays trivial. Failures: 409 `unit_unavailable` naming the device; 422 for a structural mismatch |
| `POST …/{id}/claim/release` `{claim_token}` | Clears the claim if the token matches. Always 200, so it is idempotent and safe as a fire-and-forget call |
| `POST …/{id}/claim/takeover` | Owner or `manage_online_store` only. Like `claim`, but replaces a live claim held by someone else and logs both users |
| `POST …/{id}/complete` `{claim_token, payment_confirmed, snapshot}` | Checks in this order:<br>(1) `fulfilled` with `fulfilled_claim_token = token`: 200 replay, returning the stored snapshot.<br>(2) not `pending`: 409 `not_pending`.<br>(3) token mismatch: 409 `claim_lost`.<br>(4) `claim_expires_at < now`: 409 `claim_expired`.<br>(5) snapshot structurally invalid: 422.<br>(5a) a device fails the state check: 409 `unit_unavailable` naming the device (5.3).<br>(6) otherwise: `order_status = fulfilled`, store the snapshot, set the fulfilled stamps and `payment_status = paid` if confirmed, clear the claim, and mark the order's notifications read for all store users. Returns 200 `{order, snapshot}` |
| `POST …/{id}/recover` | Owner, or a user holding `manage_online_store` (D-28), enforced on the server. The order must be `fulfilled` with `sale_recorded_at IS NULL` and a snapshot. It stamps `recovered_*`, writes an `ONLINE_ORDER_SALE_RECOVERED` activity log (user, device and label, order, sale id), and returns the snapshot. It isn't a lock; writing twice is harmless (5.6) |
| `POST …/{id}/resume` | For the original till only (`X-Device-Id = fulfilled_device_id`), any user with `process_sales`. It returns the snapshot so the till can finish its own interrupted write (5.6) and logs `ONLINE_ORDER_SALE_RESUMED` |
| `POST …/{id}/cancel` `{claim_token?}` | New. Requires `void_refund_sales`, enforced on the server (D-29). Refused with 409 `claimed` if another user holds a live claim, unless the caller sends that claim's own token. It runs the existing `commitTransition`, refund and notify path |
| `POST …/{id}/fulfill` (legacy) | Section 10. Its `status: cancelled` branch gets the same permission check, log-only for callers without a version header and enforced for new versions |

Replay is checked before expiry, so a retry that arrives after the lease lapsed still gets the result the server already committed.

### 5.5 Claim token lifecycle: renewal, release, expiry

```mermaid
stateDiagram-v2
    [*] --> NoClaim
    NoClaim --> Held: claim (token T1, expires now+5m, hold ends claimed_at+30m)
    Held --> Held: renew(T1) every 60s while dialog open and staff active
    Held --> NoClaim: release(T1) on Cancel, close, sign-out, store switch, page unload
    Held --> Lapsed: no renew for 5m (idle, crash, offline, tab hidden) or 30m hold reached
    Lapsed --> Held: claim again (new token T2; T1 dead forever)
    Lapsed --> NoClaim: (nothing happens; lapse is computed from claim_expires_at at read time)
    Held --> HeldByOther: takeover by owner/manager (T1 dead)
    Held --> Completed: complete(T1) while live
    Lapsed --> Completed: only as replay of a complete(T1) that already committed
    Completed --> [*]
```

- **Renew:** while the fulfil dialog is open, the tab is visible, and there was interaction in the last 5 minutes, the client calls `renew` every 60 s (the audit heartbeat cadence).
  - Expiry stays at 5 minutes from the last renew, so an abandoned dialog frees the order within 5 minutes.
  - The 30-minute total hold stops a dialog left open on a shared till from blocking the order indefinitely.
- **Hold limit reached** (`claim_hold_limit`): the dialog says "This order has been held for 30 minutes. Claim it again to continue." Claiming again works if nobody else has taken it, gives a new token, and resets `claimed_at`. The cap ensures someone else gets a chance at that point; it isn't a hard ban.
- **Release:** on Cancel, dialog close, sign-out, store switch, and `pagehide`. The call is `fetch(…, { keepalive: true })` because it needs the Authorization header, which `sendBeacon` can't carry. Release failures are ignored, and the lease covers them.
- **Expiry mid-processing** (renew got `claim_expired`, or the till was offline long enough):
  - The client shows "Your hold on this order lapsed. Nothing has been recorded." and disables Confirm.
  - If the dialog is still active, it claims again automatically:
    - Success: a new token. The client re-runs the stock check and the plan (stock may have changed) and asks the staff member to confirm again.
    - 409 `claimed`: "Ada is handling this on Front till."
    - 409 `not_pending`: "Already fulfilled by Ada on Front till at 21/12/2026 02:01 PM."
- **Renew after expiry:** always 409 `claim_expired`, even if nobody else claimed. A dead token never comes back, which keeps the fence rule to one line: only the current live token can complete.
- **Expiry during an in-flight `complete`:** the server evaluates expiry under the row lock. If `complete` committed first, retries replay it. If expiry came first, the till gets 409 `claim_expired`, and nothing was written on either side.
- **Ambiguous `complete` failures** (timeout, dropped response): the client keeps `{orderId, claim_token, snapshot}` in `localStorage` (`dumosrx.onlineOrderClaim.{storeId}`) and retries `complete` with the same token **before** any new claim. A replay means it committed, so the till applies the returned snapshot. A 409 means it didn't commit, so nothing was recorded, and the client offers to claim again.

### 5.6 Crash recovery from any till

**`sale_state`** (computed on the server):

| State | Rule |
|---|---|
| `awaiting` | `fulfilled`, `sale_recorded_at IS NULL`, `fulfilled_at` within the last 10 minutes |
| `orphaned` | The same, but older than 10 minutes. Ten minutes is several sync rounds, enough for a healthy till to push |
| `recorded` | `sale_recorded_at` is set |
| (none) | Not fulfilled |

**Detection** (D-30: detection only raises an alert; recovery is never automatic):
- **On the fulfilling till (resume):**
  - On start, and on every 60 s poll while online, the till finds orders it fulfilled itself that have no local sale.
  - It finishes its own interrupted write through `resume`. This is the tail of a fulfilment the server already confirmed, on the same device, and not recovery of an orphan, so it runs without a manager. It is logged.
  - If the owner wants even this to be manual, it becomes a "Finish recording" button. That is a one-line change (Q8).
- **On other tills,** `usePendingOnlineOrders` sees `orphaned` orders in the list response.
  - They appear in the online-orders list with a red "Sale not recorded" tag. They also appear in the Action Center as `critical`: "Online order #… was fulfilled on {device label} but its sale never reached the cloud."
  - The owner and the users with `manage_online_store` get an in-app notification. Nothing is recovered until a manager presses Recover.

**Who can recover:** the owner, or a user holding `manage_online_store` (D-28). The server enforces it, and every recovery writes an activity log. Cashiers see the alert with "Ask a manager".

**Recovery workflow (another till):**
1. The till must be online, then runs a sync pull first (pattern of `usePreAuditSync`), so the snapshot's `stock_batch_id`s exist locally.
2. `POST recover`, which returns the snapshot.
3. If a sale with `id = fulfilment_sale_id` already exists locally (it was pulled), the till does nothing.
4. Otherwise it runs `applySalePlan(snapshot)` with the original ids, then a normal sync push.
5. The server's `Sale` `created` hook sets `sale_recorded_at`, and every till shows `recorded`.

Recovery writes local rows directly, so a batch named in the snapshot that is missing after the pull can't be recorded. That case is refused in the 422 row of the table below.

**Why no duplicates:**
- **The same `sales.id`:** a second push of the row becomes an UPDATE through the existence probe, not a second sale.
- **The same `transaction_number`:** it belongs to the same row, so the unique rule never fires. The unique rule fires only for a *different* sale id carrying `ONL-{id}`, which only an old app produces (section 10).
- **The same `stock_movements.id`:** the batch delta applies only on a genuine insert (`SyncController.php:345-351`), so stock moves once on the server.
- **On each till:** a pulled row with an id that already exists locally updates in place. Local batch quantities converge through the normal pull, as for any synced movement. **Inference:** this relies on pull applying server batch quantities, as it does today (A-217). Cover it with a two-device test.

**Failure cases:**

| Case | Outcome |
|---|---|
| Original till crashed before writing; another till recovers; the original never returns | One sale, written by the recovery till. Done |
| The original returns later, never having written | Its recovery job sees `recorded` (or a local copy pulled with the same id) and skips |
| The original had written locally but couldn't push (offline for days); another till recovers meanwhile | Both hold identical rows. The second push to arrive is a resent insert, a no-op with no second stock change |
| Two managers recover at once on different tills | Identical rows again. Harmless, and the `recovered_*` stamps show the last one |
| A snapshot names a batch missing on the recovering till after the pull | 422 locally: "This till hasn't received the stock records yet. Sync and try again." Nothing is written |
| A snapshot names an `inventory_unit_id` missing on the recovering till after the pull | Same 422, worded for devices. Nothing is written |
| A snapshot's devices changed state since `complete` (for example, a device sold at the POS offline meanwhile) | A warning dialog lists each device and its current state. The manager confirms, and the **original** snapshot is applied unchanged: the goods were already handed over, and re-planning would break idempotency. The device design's `sold_twice` detection then shows the anomaly for Reassign |
| A plan is applied after stock changed (a POS sale in between on the same till) | The rows are applied as planned, so a batch may go negative. The existing oversell and auto-heal path handles it (state machine 02), and the order is not re-planned. Planning and applying happen seconds apart on the original till, and recovery must apply the original plan to stay idempotent |
| A legacy-fulfilled order (old app) with no snapshot | No Recover button. It reads "Fulfilled on an older app; its sale arrives when that till syncs". After 24 hours it says "Ring the sale at POS if that till is lost" (a manual fallback, D-9) |
| The server is down when recovery is pressed | Nothing happens, and the UI says that a connection is needed |

### 5.7 Idempotency matrix

Every call below runs under `lockForUpdate` on the `online_orders` row, plus the `inventory_units` rows in id order for device calls. Racing calls are therefore serialised: "racing" in the table means the second caller sees the first caller's committed state.

| Operation | Repeat with the same input | Racing with another caller | Outcome that can't leave stale state |
|---|---|---|---|
| **claim** | The same user and device re-claim. That issues a **new** token, so the old one is dead. A client that lost the response and retries gets a fresh token, and the lost one can never complete | The second caller gets 409 `claimed` with the holder. If the first claim has lapsed, the second wins with a new token | One live token at most, because the column holds one value |
| **renew** | Idempotent. Each call sets `expires = min(now + 300, claimed_at + 1800)` | Against a takeover or a new claim: 409 `claim_lost`. Against expiry: 409 `claim_expired` | A dead token is never revived. Renew never creates a claim |
| **release** | Always 200. The second call is a no-op | A release with an old token after someone else claimed matches nothing (token check), so the new claim survives | A release can only clear its own token |
| **expiry** | Derived from `claim_expires_at < now()` on read. Nothing runs, so nothing repeats | The expiry command (`ExpireUnpaidOnlineOrders`) skips orders with a live claim. An expired claim gives no protection | No timer or cron leaves a claim half-cleared. Allocations under a dead token are ignored everywhere and cleared on the next write to the order |
| **allocate** (device Phase 2) | It replaces the set, so repeating it gives the same set | With a stale token: 409. If another order claims the same device: the device lock serialises them, and the loser gets 409 `unit_unavailable` | Allocations count only while their `claim_token` equals the order's live token. A release, expiry or takeover voids them with no cleanup write |
| **complete** | The same token after a commit gets a 200 replay with the stored snapshot. The order doesn't transition again | The loser sees `not_pending` (already fulfilled) or `claim_lost` | `fulfilled` happens once, and `fulfilment_sale_id` is fixed |
| **cancel** | Once not `pending`: 409 `not_pending`. Refunds run only for the caller that made the transition (`commitTransition`, A-82) | Against a live foreign claim: 409 `claimed`. Against `complete`: whichever locks first wins, and the other sees `not_pending` | Cancel clears any claim and voids its allocations |
| **recover / resume** | It returns the same snapshot. Applying it writes the same ids. A local copy that already exists is skipped | Two tills both write identical ids. The server's existence probe turns the second copy into a no-op, and stock moves once (`SyncController.php:221-229,345-351`) | One `sales` row, one set of movements |
| **legacy fulfill** | Once fulfilled: 409, as today | Against a live foreign claim: 409. The duplicate guard (section 10) contains what that client already wrote locally | It can't fulfil an order under a live new-client claim |

A stale claim can't survive, because the token column holds one value, every mutating call compares it under the lock, and the live state is computed from `claim_expires_at` on read. A stale allocation can't survive, because allocations are counted only under the live token. No cleanup job is needed for either.

### 5.8 Alerts

- **`usePendingOnlineOrders()`** in `DashboardLayout`:
  - **Enabled when:** cloud-linked, online, the storefront is on, and the user has `process_sales`.
  - **Polling:** every 60 s, plus focus and reconnect.
  - **Cache key:** `onlineOrders.pending(storeId)`.
  - It also runs the original-till recovery job.
- **Count:** server `pending` only. Read and dismissed notifications don't change it.
- **Seen set:** `localStorage["dumosrx.seenOnlineOrderIds.{storeId}"]`. It controls toasts and chimes, not counts, and isn't synced. Each till alerts once per order. The first run seeds the set silently, except for orders under 10 minutes old.
- **Toast:** sonner, 15 s, with View. Several new orders are grouped into one toast. It is non-blocking, so the scanner keeps working.
- **Chime:** **on by default**, device-local, set under device settings (pattern of `use-time-format-preference.ts`, with a sanitiser that defaults to `true`). It plays once per alerting poll and never loops. A `play()` rejection under autoplay policy is swallowed.
- **Badges:**
  - The sidebar POS item, using the Inventory chip pattern (`dashboard-sidebar.tsx:134-151`).
  - The bottom-nav POS button, which is `lg:hidden` (`mobile-bottom-nav.tsx:90-108`).
  - The new header button beside Held Sales (`pos-layout-header.tsx:196-218`).
  - The chips show "50+" when `has_more` is true and are muted while offline.
- **Outside POS:** every dashboard page, for the active store, for the store's staff and the owner with `process_sales`. A notification for another of the owner's stores shows "Switch store to handle it".
- **Deep link:** `/pos?panel=online-orders&order={id}`.
- **Action Center:** "{n} online orders waiting" (`warning`; `critical` after 30 minutes) and "Online order sale not recorded" (`critical`, manager action).

## 6. Order lifecycle (server-enforced)

```mermaid
stateDiagram-v2
    [*] --> Pending: placeOrder() (stock reserved)
    state Pending {
        [*] --> Unclaimed
        Unclaimed --> Claimed: claim
        Claimed --> Claimed: renew / same-holder reclaim / takeover
        Claimed --> Unclaimed: release / lapse
    }
    Pending --> Fulfilled: complete(live token + valid snapshot) | legacy fulfill (no foreign live claim)
    Pending --> Cancelled: store cancel (no foreign live claim) | ExpireUnpaidOnlineOrders (skips live claims)
    state Fulfilled {
        [*] --> Awaiting
        Awaiting --> Orphaned: 10 min, no sale pushed
        Awaiting --> Recorded: sales row pushed
        Orphaned --> Recorded: original till pushes or a manager recovers
    }
```

`packed` stays unused for new clients. For legacy callers it is only a display mask (section 10) and is never stored.

### 6.1 Fulfilment sequence

```mermaid
sequenceDiagram
    autonumber
    actor S as Staff
    participant T as Till A
    participant API as Server
    participant L as Till A SQLite
    participant B as Till B (manager)
    S->>T: Fulfil
    alt offline
        T-->>S: "Needs an internet connection." No request, no write
    end
    T->>API: claim
    API-->>T: 200 {token T1, sale_id, expires, hold_ends}
    loop every 60s while dialog active
        T->>API: renew(T1)
    end
    T->>L: stock check + planOnlineOrderSale (reads only)
    S->>T: Confirm
    T->>API: complete(T1, snapshot)
    API-->>T: 200 {snapshot}
    T->>L: applySalePlan(snapshot) in one transaction
    T->>API: sync push (sale + children)
    API->>API: Sale created hook: sale_recorded_at
    Note over T,API: If Till A dies between complete and push...
    API-->>B: list shows sale_state = orphaned after 10 min
    B->>API: recover
    API-->>B: snapshot
    B->>B: pull, then applySalePlan(snapshot) with the same ids
    B->>API: sync push, sale_recorded_at set
    Note over T,API: Till A returns later: same ids, so its push is a no-op
```

## 7. Offline and conflict behaviour

| Situation | Behaviour |
|---|---|
| Till offline | Fulfil, renew and recover are disabled with "Online orders need an internet connection, so two people can't fulfil the same one." The list shows an offline state, not an empty state. Regular POS is unchanged |
| Two tills press Fulfil together | The row lock admits one. The other gets "Ada is handling this on Front till" |
| Holder idle for 5 minutes or longer | The lease lapses and anyone can claim. The old holder's Confirm gets `claim_expired`, and nothing was written |
| Takeover | The old token is dead, so the old holder's `complete` gets `claim_lost`, and nothing was written there |
| Response lost on `complete` | The retry with the same token replays the result. There is never a second sale |
| Crash after `complete` | Recovery (5.6), from the same till or another |
| An old app fulfils while a new till holds a claim | The old app saw the order as `packed` and has no Fulfil button. If its modal was opened before the claim, `/fulfill` gets 409, and section 10 contains the damage |
| A POS sale for the online customer rung up by hand | Not detectable (state machine 12, illegal state 2). The Online Orders button makes the correct path obvious |

## 8. Permissions

| Action | Requirement |
|---|---|
| See alerts, badges and the button; list, claim, renew, release, complete, mark ready | `process_sales` |
| Take over a live claim | Owner or `manage_online_store` |
| Resume the original till's own interrupted write | `process_sales`, on the fulfilling device only |
| Recover an orphaned sale on another till | Owner or `manage_online_store` (D-28). Every recovery is logged |
| Cancel an order (it refunds paid orders) | `void_refund_sales`, enforced on the server (D-29), using the same rollout as below |
| Repair a blocked duplicate sale on a till (section 10) | Owner or `void_refund_sales`. Logged |
| Receive orphan and duplicate alerts | Owner and `manage_online_store` holders |

- **Who is checked:** the server checks the user named in `X-Acting-User-Id`, if they belong to the store, and otherwise the token user. The header is asserted by the client, so this is defence in depth against stale or buggy clients, not a boundary against a tampered one. Per-cashier tokens are out of scope (D-13).
- **Rollout:** superseded 2026-12-23. Every check enforces 403 from the start, for every caller. No store took online orders yet and the PWA reports `0.0.43` for every build, so a log-only phase keyed on `X-App-Version` protected no one and could never switch on.

## 9. Interface for device reservations (for the device-tracking design to align to)

The device-tracking design (`2026-12-22-individual-device-tracking-design.md`) may tie unit allocation to this claim. This section is the whole contract; nothing else couples the two designs.

**Fields** (server, `online_orders`; returned on list, claim, renew and complete):

| Field | Meaning for reservations |
|---|---|
| `id`, `store_id` | The order and its fulfilling branch. A unit must belong to `store_id` |
| `claim_token` | Never returned to anyone except the holder. Allocation writes must present it |
| `claimed_by_user_id`, `claimed_device_id`, `claimed_device_label` | The holder |
| `claimed_at`, `claim_expires_at`, `hold_ends_at` (derived) | The lease. A claim is live iff `claim_token IS NOT NULL AND claim_expires_at >= now()` (server clock) |
| `order_status` | `pending`, `fulfilled` or `cancelled` |
| `fulfilment_sale_id`, `fulfilment_snapshot` | The sale. Unit movements (`stock_movements.inventory_unit_id`) travel inside the snapshot, so recovery replays them with the same ids |
| `sale_recorded_at` | When the sale reached the cloud |

**Events.** Each event writes an `activity_logs` row. No event bus.

| Event | Trigger | Reservation consequence |
|---|---|---|
| `claimed` | claim, same-holder re-claim, takeover | Units may now be allocated under this token. A takeover voids the old token's allocations |
| `allocated` (device Phase 2) | `claim/allocate` | Replaces this order's allocation set, after the 5.3 state check per device |
| `renewed` | renew | Allocation stays held |
| `released` | release | Allocations under that token are void |
| `expired` | Derived, not stored: `claim_expires_at < now()` when read | Allocations under the dead token are void. Evaluate lazily, with no cron |
| `completed` | complete | The snapshot's unit movements become the sale. Each unit must still pass the state check under the same locks: in the store, matching product, server-derived `on_hand = 1`, `identity_status = 'verified'`, not `unconfirmed` (scan exception, D-26), not allocated elsewhere, and, in Phase 2, equal to this order's allocation set |
| `cancelled` | store cancel or expiry command | Allocations void |

**Polling field:** `allocated_unit_ids` on `GET /app/online-orders` (device Phase 2), for orders with a live claim.

**Allocation idempotency and races:** the device design's matrix (its 6.8.1) is authoritative, and this design agrees with it. In summary:
- An allocation counts only while the order is `pending`, its token equals the order's token, and `claim_expires_at ≥ now()`. All three are read under the order lock, and nothing is stored as void.
- "Held elsewhere" adds devices in another fulfilled order's unrecorded snapshot (5.3).
- Repeats and races resolve as in 5.7.
- One race is not serialised: `complete` against a POS sale push of the same device, because sync upload doesn't lock device rows. That race is caught after the fact by sold-twice detection, as is any offline double sale.

**What a till knows offline:** only its last successful poll, which includes the claim holder, `claim_expires_at` and `allocated_unit_ids` as of that moment. That is display data, never authority.
- An online till refuses POS sales of devices in `allocated_unit_ids`. That list can be up to 60 s stale, so `complete`'s server check is the real guard.
- An offline till must treat every online order as not fulfillable.
- It can't know current allocations, and an offline POS sale of an allocated device can't be blocked. The device design's `sold_twice` detection handles it after sync.

**Sold-twice alerts (D-33; the device design owns detection, this design owns delivery):**
- When the server sees a device's derived `on_hand` drop below 0, it raises **one** alert per device and incident. That happens on push, when a second sale movement for that device lands.
  - An in-app notification (with `store_id`) goes to the owner and managers.
  - An email goes through the existing mailer (the `StorefrontOrderNotifier::deliver` pattern).
- The alert links to the device's Reassign workflow. Reassign is audited and resolves it.
- **Email preference:** a per-user setting, "Email me when a device is sold twice", on by default for the owner and off for others, so other users opt in. The in-app alert always shows.
- Alert wording says the device "was sold twice" and asks for a check. It never implies that a reservation should have prevented it.

**Rules for the device design:**
- Keep allocations server-only, for example `online_order_unit_allocations(online_order_id, online_order_item_id, inventory_unit_id, claim_token)`.
- Write them only through `claim/allocate`. Void them on release, expiry, takeover and cancel. Consume them at `complete`.
- **Don't add a stored reservation or stock status to units.** Availability and allocation are derived: from movements, and from the live claim. The server-owned `identity_status` (`NULL` / `verified` / `conflict`) is an identity-verification result, not a stock or reservation state. It is allowed and required.
- Long-lived reservations visible to offline tills are deferred (D-14).

## 10. Old-app compatibility and rollout

**What old apps (≤ 0.0.43, and any build without `syncHeaders()` on these calls) can and can't do:**
- **Can:** list orders, mark ready, cancel, and fulfil unclaimed orders through `/fulfill` with today's local-first behaviour.
- **Can't:** see claims, renew, recover, or send a snapshot.
- **Risk:** they still write a local sale before the server answers.

**Server-side shims, shipped first:**
1. **Masking:** on `GET /app/online-orders` with no `X-App-Version`, orders with a live claim are returned as `order_status: "packed"`. The old modal shows no Fulfil button for them (`online-orders-modal.tsx:204`). It is display only and never stored.
2. **Legacy `/fulfill`:** refused with 409 while a foreign live claim exists. Otherwise it behaves as today, plus the fulfilled stamps (no snapshot, so no recovery; 5.6).
3. **Duplicate detection at push:**
   - When a `sales` INSERT with `transaction_number LIKE 'ONL-%'` hits the unique violation, the server adds that sale id to the order's `duplicate_sale_ids` and logs `online_order_duplicate_sale` with store, device and version.
   - It notifies the owner and managers: "{device label} recorded a second sale for online order #…; it was blocked."
   - In the same and later pushes, it refuses `sale_items`, `sale_services` and `sale_item_batches` whose parent is in that list, and `stock_movements` whose `reference_id` is in it, with reason `online_order_duplicate`. The duplicate never reaches cloud stock or revenue.
   - What remains is a **phantom sale** in that old till's own SQLite. A pull doesn't delete local-only rows. The phantom repair below removes it.
4. **Permission gate:** log-only for legacy callers.

**Phantom repair: blocked duplicate sales (D-32; owner: phantoms must not stay indefinitely)**

- **Why it needs a new app version.** The only existing remote mechanism is `SyncCommandService` (laravel-server/AGENTS.md, "Sync commands"). It is super_admin-only, touches `_sync_queue` only, and its `abandon` allowlist deliberately excludes sales. An old app can't run new repair code, so the repair runs when that till updates. Rollout step 4 makes updating unavoidable: old tills can't fulfil, and they see "update the app".
- **What the server keeps:** per order, `duplicate_sale_ids` entries of `{sale_id, device_id, device_label, app_version, detected_at, repaired_at, repaired_by_user_id}`. A new `GET /app/online-orders/duplicate-sales` returns this device's unrepaired entries (by `X-Device-Id`).
- **Who:** the owner, or a user holding `void_refund_sales`, on the till that holds the phantom. The repair removes revenue from that till's local books.
  - Everyone on that till sees a blocking banner (not a modal) in POS: "This till has a sale for online order #… that was already fulfilled on another till. The cloud blocked it. A manager must remove it from this till."
  - The same item appears in the Action Center for managers. Owners and managers also get the server notification, with the device label.
- **How it removes the local rows safely.** The repair is online-only.
  1. Call `POST …/duplicate-sales/{sale_id}/verify`. The server confirms that the sale id is in `duplicate_sale_ids` and is **absent** from server `sales`. It returns the list of child record ids it refused.
     - If the server holds that sale id (it was accepted), the repair stops: "This sale is real", logged.
     - The server, not the till, decides what is a phantom.
  2. In one local `transaction()`:
     - Soft-delete (`softDelete()`) the phantom `sales` row, its `sale_items`, `sale_item_batches`, `sale_services`, and the `stock_movements` with `reference_id` equal to that sale id. `softDelete` on movements rebuilds each touched batch's quantity from its remaining movements (`client/lib/db/base-helpers.ts:99-117,168`), so local stock returns to its true value without a hand-computed delta.
     - Then remove every `_sync_queue` entry for those record ids: the original INSERTs and the DELETEs just queued. It also removes the quantity-only `stock_batches` updates those deletes produced. The server never had these rows, so nothing about them may be pushed.
  3. Pull the affected `stock_batches` (the table's force-pull path), so each till's batch quantity matches the cloud.
  4. Call `POST …/duplicate-sales/{sale_id}/repaired` with the user, device and row counts. The server stamps `repaired_*` and writes an `ONLINE_ORDER_DUPLICATE_REPAIRED` activity log. A local `audit_logs` row is written too.
- **Sync:** nothing about the phantom syncs. Only the audit rows and the activity log record the repair.
- **Duplicates from before R1** (from before the guard existed): the cloud may already hold their child rows and stock changes. The repair doesn't cover them. Support has to investigate them, using `sales.transaction_number LIKE 'ONL-%'` duplicate attempts in the logs. Log this as a KNOWN_BUGS item when the design is implemented.
- **Verify in R1:** whether the client's refused-row handling (PG-18 path) retries refused rows forever. The repair removes the queue entries either way.

**Rollout sequence:**

| Step | Action | Gate to the next step |
|---|---|---|
| 0 | Migration-only server deploy (nullable columns on `online_orders` and `notifications`) | `GET /health?schema=1` true. Server code tolerates missing columns through `Schema::hasColumn` checks |
| 1 | Server code: new endpoints, shims 1 to 4, `Sale` hook, notification fields | Server tests green in production-like CI |
| 2 | Client release `INTRODUCED_IN` (claim flow, alerts, recovery) | Release published |
| 3 | A system broadcast to storefront-enabled stores: "Update DumosRx so two tills can't fulfil the same online order." Watch the `user_devices.app_version` census and the `online_order_duplicate_sale` logs | Two weeks, and no new-client false denials in the permission logs |
| 4 | Enforce permissions for new versions. For legacy callers, mask **all** pending orders as `packed`, with a `customer_name` suffix " (update the app to fulfil)" so the reason is visible on old tills. Old tills can then no longer fulfil, so they can no longer create duplicates | Census: no active device below `INTRODUCED_IN` for 30 days. An active device is one seen in 30 days |
| 5 | Retire the shims: legacy `/fulfill` returns 410, and the masking code goes. Keep the duplicate-refusal guard; it is cheap and protects against a till restored from an old backup | — |

- **Why no hard minimum-version block on `/fulfill` before step 4:** an old app writes its local sale *before* calling. Rejecting the call doesn't prevent the sale; it only hides it from the server's fulfilment state. Masking prevents the attempt instead, which is the only lever the server has over an old client.
- **Smaller deployments:** a store that runs only old apps keeps fulfilling in steps 1 to 3, exactly as today.

## 11. Implementation phases

| Release | Scope | Estimate |
|---|---|---|
| **R1** (ships as one: alerts without claims would raise the duplicate rate) | Bug fix (RC-1/2/3); notification fields and the bell's other-store prompt and deep link; mark-read for all store users; step 0 migration; claim, renew, release, takeover, complete (with snapshot validation), recover and awaiting-sale; `sale_state`; `Sale` hook; shims 1 to 4; the expiry command skips live claims; activity-log events; the client planOnlineOrderSale/applySalePlan split; the new fulfil dialog with renew, release, keepalive and the ambiguous-retry store; the recovery job and the manager Recover action; `usePendingOnlineOrders`; the POS header button; sidebar and bottom-nav badges; toast; chime (on by default) and its setting; permission gate (log-only); tests; docs | Server ~3 days, client ~3.5 days, tests and docs ~1.5 days: **~8 days** |
| **R1 additions (revision 4)** | R-1 reservation fix; `resume` vs manager-only `recover` with activity logs; the server-enforced `cancel` endpoint (`void_refund_sales`); orphan alerts to managers; phantom repair (server verify, repaired endpoints, client purge transaction, queue cleanup, batch re-pull, banner and Action Center item); snapshot coverage, determinism and idempotency-matrix tests | ~2.5 days (repair ~1.5, the rest ~1) |
| **R2** | Action Center items, a 10-minute re-toast for still-pending orders, offline "last checked" badge state | ~1 day |
| **R3** (calendar-gated) | Rollout steps 4 and 5 | ~0.5 day, after 2 weeks and then 30 days of census |
| **With device-tracking Phase 1** | The fulfil-dialog device picker (scan, typed with a manager PIN, or list). Unit movements and pick records in the snapshot. The `complete` device checks (including held-elsewhere through unrecorded snapshots) and `unit_unavailable`. The recovery 422 and warning for devices. The device side of the storefront availability formula. Sold-twice alert delivery (in-app and email, with the preference) | ~2.5 days, inside that project; it depends on R1 |
| **With device-tracking Phase 2** | `claim/allocate`, the allocations table, voiding on release, expiry and takeover, `allocated_unit_ids` in the poll, the POS refusal of allocated devices on online tills | ~1.5 days, inside that project |
| **Deferred** | Dedicated Online Orders page (history, pagination, filters); a packed status for new clients; cross-store live counts; quiet hours; long-lived unit reservations; server-side materialisation of snapshots | Not estimated |

R1 is now **~10.5 days**: ~8 days, plus ~2.5 days for revision 4.

- The first ~8 days covered the snapshot, the sale-writer split, recovery from any till, renewal and the duplicate guard.
- **The smallest safe cut** is ~7 days: the bug fix, claim with renew, release and complete (snapshot included), resume on the original till, the R-1 fix, the masking shim, and the POS button and badge.
- Manager recovery, the duplicate guard, the phantom repair, toast and chime would follow within about a week.
- Don't ship the toast before claims.
- Don't retire old apps (rollout step 4) before the phantom repair ships.

## 12. Tests (per `.agents/skills/strict-testing/SKILL.md`)

- **Server: claims**
  - claim, renew and release paths;
  - renew after expiry → `claim_expired`;
  - renew at the cap → `claim_hold_limit`;
  - same-holder re-claim;
  - takeover permission and token death;
  - `complete` checks in order: replay after expiry, `not_pending`, `claim_lost`, `claim_expired`, invalid snapshot (foreign batch, wrong totals, wrong sale id or number, oversize) → 422;
  - expiry command skips live claims.
- **Server: recovery and sync**
  - `sale_state` transitions at 10 minutes;
  - recover permission;
  - the `Sale` hook sets `sale_recorded_at`;
  - pushing the snapshot rows twice from two devices produces one sale and one stock change per batch;
  - a legacy duplicate `ONL-` sale with children: the sale and every child refused, no stock change, owner notified.
- **Server: reservation, permissions and idempotency (revision 4)**
  - R-1: a fulfilled order without a recorded sale still reduces `availableQuantity()`, until the sale lands or the 24-hour cutoff passes;
  - `cancel` requires `void_refund_sales` (log-only for legacy callers, enforced for new versions);
  - `recover` requires the owner or `manage_online_store`, and every call is logged;
  - `resume` works only from `fulfilled_device_id`;
  - orphan detection only notifies and never writes a sale;
  - one test per row of the 5.7 matrix (repeat and race);
  - phantom repair: `verify` refuses when server `sales` holds the id; `repaired` is stamped once and logged;
  - device checks: a typed entry without a confirmer, or with the packer as confirmer, gets 422; a valid typed entry is logged; a device in another order's unrecorded snapshot gets 409 `unit_unavailable`; pick records count toward the size cap.
- **Client: phantom repair**
  - the purge removes the sale and all children in one transaction;
  - local batch quantity returns to the movement-derived value;
  - no queue entry for the purged ids survives;
  - nothing is purged when `verify` fails or the till is offline.
- **Server: compatibility and notifications**
  - masking applies only to header-less callers;
  - legacy `/fulfill` gets 409 under a foreign claim;
  - permission gate log-only vs enforce;
  - `Schema::hasColumn` degradation;
  - notification fields, the link, and mark-read for all users.
- **Server: devices** (with the device project)
  - `complete` refuses a foreign-store unit, a wrong product, a wrong count or a repeated unit (422);
  - `complete` refuses a sold, unverified or conflicted unit, or one allocated elsewhere (409 `unit_unavailable`);
  - an `unconfirmed` unit is accepted only when the snapshot marks it as scanned;
  - Phase 2: allocate replaces the set atomically, the set is voided on release, expiry and takeover, `complete` requires the set to match, and `allocated_unit_ids` appears only for live claims.
- **Client: fulfilment**
  - no SQLite write before the `complete` 200;
  - a 409 writes nothing;
  - the ambiguous retry reuses the token before any re-claim;
  - plan and apply produce rows identical to the combined path for the same input;
  - apply skips when the sale id exists;
  - the recovery job on the original till;
  - manager recovery pulls first and refuses on missing batches;
  - renew stops when idle or hidden;
  - release on close and unload (keepalive).
- **Client: alerts and the bug fix**
  - toast once per id, grouped;
  - chime default on, rejection swallowed, toggle off;
  - badges;
  - RC-1/2/3 regressions.
- **Manual:**
  - two browsers fulfilling one order;
  - kill one tab between `complete` and push, then recover from the other and reopen the first;
  - an old build against the new server;
  - a two-store owner;
  - a `sales_staff` user;
  - offline mid-dialog.

## 13. Docs to update with the code (AGENTS §2)

- `client/AGENTS.md`, "Online storefront orders": replace "Don't re-invert" with the claim, plan, complete, apply rule and the recovery contract.
- `laravel-server/AGENTS.md`: claim endpoints, snapshot validation, the shims and their retirement gate, the duplicate guard.
- `docs/state-machines/12-storefront-orders-and-intents.md`: sections 6 and 6.1, and the invariants (one live claim; `fulfilled` only through a live-token `complete` or a legacy `fulfill`; one sale per order).
- `docs/state-machines/03-offline-sync-engine.md`: the ONL- duplicate guard.
- `web/lib/guides/operations-guides.ts:175,214`.
- A new did-you-know POS tip (`permission: "process_sales"`, with the storefront `gate`).
- `docs/FEATURE_LIST.md` and `SYSTEM_FEATURES_DOCUMENTATION.md`.
- `docs/FIXED_BUGS.md` for RC-1/2/3 and the cross-till duplicate. Grep for A-ID collisions first.
- `docs/KNOWN_BUGS.md`: R-2 (expired stock sold online), R-3 (store-less batches counted in every branch), and duplicates from before R1 that need support investigation. R-1 moves straight to `FIXED_BUGS.md` with R1.
- The repo connectivity-principle doc (maintained by the coordinator) and the guides: wording that says reservations reduce double selling, never prevent it.
- `docs/project-knowledge/decision-log.md` for D-4, D-8, D-15, D-21, D-22 and D-27 to D-33.

## 14. Risks

- **Changes to the shared sale writer.** Splitting `recordSaleItemStock()` touches the POS checkout path. Equivalence tests are required.
- **Stale plans.** A plan applied after stock moved can drive a batch negative. The existing oversell and auto-heal path covers it, but the margin shows a shortfall.
- **Local convergence after two tills write identical rows** is inferred from the pull behaviour and needs a two-device test.
- **Old-till phantoms** stay in that till's local data until the till updates and a manager runs the repair (section 10). An old app can't be repaired remotely. Rollout step 4 forces the update.
- **`X-Acting-User-Id` is client-asserted.**
- **Chime autoplay:** browsers and some Tauri webviews block audio before a gesture, so a till reopened to a lock screen may stay silent until the first tap. The toast and badges still show.
- **Chime on shared and overnight tills:** a chime at any hour, or staff muting it and forgetting. It never loops, the toggle is per device, and quiet hours are deferred (D-15).
- **Typed device entry needs a second person.** A one-person branch has no second person, so the owner packing alone can't confirm their own typed IMEI (Q9). Scanning still works.
- **Device check at `complete` vs concurrent pushes.** Sync push doesn't lock `inventory_units` rows. A POS sale of the same device pushed in the same instant can therefore pass `complete`'s `on_hand = 1` check. The window is milliseconds online and unbounded for offline tills. Detection is the device design's `sold_twice`.
- **The server-side `unconfirmed` check** needs the server to evaluate the product's unattributed count shortfall from synced movement status. Confirm in the device project that this is a cheap query.
- **Snapshot size and trust.** It is validated and capped at the boundary. It holds only the store's own rows.

## 15. Open questions

- Q1: does the reporting owner have more than one store? That decides which root cause they hit.
- Q8: should the original till's own resume (finishing a write the server already confirmed, on the same device) stay automatic, or become a "Finish recording" button? I recommend automatic, logged; it is not orphan recovery.
- Q9: on a one-person branch, may the owner confirm their own typed IMEI (for example by entering it twice, logged), or is scan-only acceptable there? The pilot is one branch.
- Q10: should the R-1 24-hour cutoff for orphan reservations be 24 hours?

Closed by owner decision:
- Q2: lease (D-21, D-31).
- Q3: cancel uses `void_refund_sales` (D-29); recovery uses the owner or `manage_online_store` (D-28).
- Q4: phantoms must be repaired (D-32).
- Q5: recovery from another till (D-9).
- Q6: 10 minutes, alert only (D-30).
- Q7: 30-minute cap (D-31).
- Chime on by default (D-15).

Q1 is partly answered: there is one confirmed pilot branch (D-27). It is still unknown whether the reporting owner has more than one store.

## 16. Decision log

| # | Proposal (source) | Decision | Reason |
|---|---|---|---|
| D-1 | Modal popup on arrival (owner) | Rejected | Steals focus mid-checkout and from the scanner. A toast plus chime gives the awareness without the interruption |
| D-2 | Action Center item (owner) | Accepted, R2 (the orphaned-sale alert is R1 work) | `AlertItem.onAction` exists |
| D-3 | POS badge and entry inside POS (owner; brief A6) | Accepted, R1 | Existing chip patterns. The bottom nav is needed for widths below lg |
| D-4 | Keep local-first fulfilment (`client/AGENTS.md`) | Reversed, deliberately | Local-first writes before the server can refuse, which causes the duplicate. Server-first was banned only because a lost local write was unrecoverable, and the snapshot plus recovery removes that |
| D-5 | Server writes the sale itself | Rejected | It would duplicate FEFO, cost and oversell logic in PHP and create a second writer of stock |
| D-6 | Hold an unconfirmed local sale out of sync | Rejected | It would need new sync-queue states |
| D-7 | Fence by token or by version integer | Token plus lease | One unguessable token fences stale holders and proves replays. A version number adds nothing |
| D-8 | Online-only fulfilment (owner) | Accepted | Only the server can arbitrate between tills |
| D-9 | Recovery from another till (owner review) | Accepted: snapshot plus same ids, manager-only, after 10 minutes | Revision 2's "original till only" depended on the till coming back; the owner rejected that. Identical ids make repeat writes no-ops through the existing resent-insert path |
| D-10 | A `claimed` status | Rejected | It would release the stock reservation and confuse old apps. Claim fields stay orthogonal |
| D-11 | Use `packed` for new clients | Deferred | It needs product input. It is used only as a legacy display mask (section 10) |
| D-12 | Alerts outside POS (brief A7) | Accepted for the active store on all pages. Cross-store live counts deferred | The bell already covers other stores |
| D-13 | Server-side `process_sales` (owner) | Accepted, log-only first, then version-gated | The till token is the owner's, so the check uses the acting-user header |
| D-14 | Long-lived device reservations visible offline | Deferred | An offline POS can't be blocked. Allocation lives inside the claim (section 9) |
| D-15 | Chime off by default (brief A8) | Overridden by the owner: on by default, per-device toggle | Unattended tills are why orders were missed. Autoplay and quiet-hour risks are in section 14 |
| D-16 | `store_id` and `order_id` on notifications (brief A4) | Accepted | Nullable columns on a server-only table |
| D-17 | Server state as the count; dismissing doesn't change it (A9, A10) | Accepted | The count is server `pending` |
| D-18 | Header, per-store cache, error vs empty (A1–A3) | Accepted, R1 | RC-1 to RC-3 |
| D-19 | Toast (A5) | Accepted; ships with claims | Faster alerts without claims would raise the duplicate rate |
| D-20 | Generic idempotency-key header | Rejected | The claim token and the sale id are the idempotency keys |
| D-21 | 5-minute renewable lease with explicit release (owner review) | Accepted: renew every 60 s while active, 30-minute hold cap, keepalive release, no resurrection after expiry | Matches the audit lease cadence. The cap and the idle stop keep shared tills from holding orders indefinitely |
| D-22 | Minimum-version hard block on legacy `/fulfill` | Rejected before step 4; masking instead | Old apps write their sale before calling, so a refusal doesn't stop the sale. Masking removes the button |
| D-24 | `claim/allocate` endpoint (device spec 17.1) | Accepted, device Phase 2 | Section 9 validated allocations that nothing wrote. A separate endpoint keeps `renew` trivial. Replace-the-set semantics make it idempotent |
| D-25 | Device checks at `complete`, `allocated_unit_ids` in the poll, recovery 422 and warning, wording for `identity_status`, picker in device Phase 1 (device spec 17.2–17.7) | Accepted | They close gaps without new mechanisms. Recovery only warns and never re-plans, because the goods were already handed over |
| D-26 | Require "not `unconfirmed`" at `complete` (device spec 17.5) | Accepted with a scan exception | The device spec's own `sellable_by_scan` allows `unconfirmed` when the device is scanned, because scanning proves it is present. Refusing it at `complete` would make online fulfilment stricter than the POS for the same physical act. `picked_by: "scan"` is client-asserted, the same trust level as a POS scan |
| D-23 | Server materialises snapshots into MySQL directly (recovery without any till) | Deferred | It would bypass the push pipeline (delta applier, restamper, pull windows), a second write path. Till-based recovery reuses the pipeline. Revisit if stores with one till lose devices in practice |
| D-27 | Pilot scope (owner) | One confirmed pilot branch; design for many branches | Everything stays branch-scoped (`store_id`, `X-Store-Id`). Nothing assumes a multi-branch pilot. Cross-branch features stay deferred |
| D-28 | Who recovers (owner) | Owner or `manage_online_store`, server-enforced, every recovery logged | Recovery writes revenue and stock. `void_refund_sales` dropped from recovery |
| D-29 | Who cancels (owner) | `void_refund_sales`, server-enforced (new `cancel` endpoint; legacy path log-only until shims retire) | Cancelling refunds paid orders |
| D-30 | Orphan handling (owner) | 10-minute detection raises an alert only; no automatic recovery on other tills | The original till finishing its own confirmed write (`resume`) is kept automatic and logged, because it isn't recovery. Flagged as Q8 in case the owner wants that manual too |
| D-31 | Lease (owner) | 5-minute renewable lease, 30-minute cap | As D-21 |
| D-32 | Phantom duplicates (owner): a repair is required | A server-verified, manager-run purge on the affected till after it updates (section 10) | `SyncCommandService` deliberately can't delete sales, and old apps can't run new code. The server decides what counts as a phantom. Local stock is rebuilt from movements, and queue entries are removed so nothing pushes |
| D-33 | Sold-twice alerts (owner) | In-app alert plus email to owner and managers. Email is a per-user setting, on by default for the owner | Detection belongs to the device design; this design owns delivery. Opt-in for other users limits noise |
| D-34 | Device spec 17.8: typed entry needs a confirmer who isn't the packer | Accepted, with Q9 raised | Correct as a control. On a one-person pilot branch it blocks typed entry when only the owner is present |
| D-35 | Device spec 17.9–17.14 (pick records, matrix reference, availability formula, copy rule, connectivity classes, held-elsewhere through unrecorded snapshots) | Accepted | 17.14 closes a real gap: R-1 at device level. The availability formula matches 4A's form |

## 17. Final recommendation

- **Scope:** R1 as one release, in the server-first order of section 10 (migration, server, client). R2 follows. R3 runs on the calendar and the census.
- **Dependencies:** the migration-only deploy; the census of `user_devices.app_version`; device-tracking Phase 1 for the device picker and checks, which depends on this R1's snapshot; device-tracking Phase 2 for allocations; product input for the deferred Online Orders page.
- **Estimate:**

| Item | Estimate |
|---|---|
| R1 | ~10.5 developer-days, or ~7 for the smallest safe cut |
| R2 | ~1 day |
| R3 | ~0.5 day, spread over roughly 6 weeks of rollout gates |
| Device seam | ~4 days inside that project: ~2.5 in device Phase 1 (picker with typed confirmation, snapshot movements and pick records, `complete` checks including unrecorded snapshots, recovery, availability formula, sold-twice alert delivery), ~1.5 in device Phase 2 (allocate, poll field, POS refusal) |
