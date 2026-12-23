# Individual device tracking: IMEI and serial numbers (Design)

Status: Revision 4 (2026-12-22). This is research and design only: nothing here is implemented, and there is no implementation plan yet.

Revision 4 makes these changes:
- It applies the connectivity principle and maps every flow against it (section 1.1).
- It states the known offline-reservation limitation prominently (section 1.2) and specifies the sold-twice resolution workflow (section 6.11).
- It records owner decisions 1 and 7–10:
  - a single confirmed pilot branch;
  - serial conflicts resolved under `adjust_stock_counts`;
  - Identify and sell runs without blocking the till, with a 20-second maximum timeout;
  - a physical scan is preferred for fulfilment, and typed entry needs a manager's confirmation;
  - sold-twice alerts go in-app and by email.
- It adds the allocation idempotency matrix (section 6.8.1), the device fields in the recovery snapshot (section 6.8.2), and the storefront reservation rule, reconciled with the online-order `placeOrder()` trace (section 6.8.3).

Revision 3 did two things:
- It aligns with the final online-order design, `docs/superpowers/specs/2026-12-22-online-order-alerts-design.md` revision 3: the claim token, the snapshot, recovery, and its section 9. Changes that design still needs are listed in section 17.
- It applies the owner's decisions of 2026-12-22. Newly registered devices must be verified by the server before they are sold. Managers resolve serial-number conflicts. IMEI exceptions are an explicit, audited override. A stock count may finish with discrepancies, and the devices affected leave availability. Branch transfers stay in Phase 1.

The pilot is **one confirmed branch** (owner decision C1). The architecture supports multiple branches, but nothing assumes a multi-branch pilot. Transfers stay in Phase 1 because a second branch would otherwise corrupt history from its first day (section 6.4). Record the prospect in `docs/project-knowledge/customer-insights.md` when the conversation is written up.

## 1. Executive summary

Phone and gadget shops need to know which physical device they hold, sold, took back or moved. Phones are identified by IMEI; laptops, TVs and consoles by serial number.

DumosRx counts stock by quantity. `stock_batches.quantity` is derived from an append-only `stock_movements` log. This design adds device identity on top of that ledger and does not change the quantity model.

1. **`inventory_units`** (new, synced). Each row is one physical device during one stay in one store's stock.
   - It holds `imei_1`, `imei_2` and `serial_number`.
   - `store_id`, `product_id` and `stock_batch_id` cannot change after insert.
2. **`stock_movements.inventory_unit_id`** (new column). Every exit or re-entry of a device is a ±1 movement on its batch that carries the unit id.
   - A device's stock state is derived, never stored: `on_hand = 1 + Σ` of its movements.
   - Movements already merge cleanly across tills, so offline sales, returns and transfers need no new merge logic.
3. **`products.unit_tracking`** (`NULL` / `'imei'` / `'serial'`) is set per product row and works in every store type. The existing `electronics` store type only supplies defaults.
4. **Identity is checked by the server, per business.** Two server-only tables do this.
   - `inventory_unit_identifiers` holds the claims: one row per business, identifier kind and value.
   - `inventory_unit_conflicts` holds conflict records that stay open until someone resolves them.
   - The server sets each device row's `identity_status` (`verified` or `conflict`), and tills pull it.
   - **Only a `verified` device can be sold**, and a verified device stays sellable offline. A device registered on a till shows as "Waiting for cloud check" until the server verifies it.
   - Nothing is ever refused at push. One conflicting row cannot fail anything else in the same sync batch.
5. **Online orders.** Device allocations exist only on the server, under the online-order claim token. They hold for the 5-minute renewable lease (renewed every 60 s, capped at 30 minutes). Allocated device ids are published in the online-order poll so that online tills can warn. Completing the order checks every device again under the order's row lock.
   - **Allocations do not prevent double selling.** An offline till cannot see an allocation, so it can still sell an allocated device (section 1.2).
   - If the offline sale reaches the server first, the order's `complete` is refused for that device, and staff pick another.
   - If it arrives later, the device is recorded as sold twice, alerts go out, and a manager resolves it through an audited workflow (section 6.11).
   - Neither sale is ever undone automatically.
6. **Permissions.** No new permission keys. `sales_staff` sell verified devices under `process_sales`. Registration, corrections, attribution and conflict resolution stay with inventory roles. A push guard enforces this on the server.

**First release (section 12):**
- the product flag;
- registering devices (bulk scan, dual IMEI, warnings for a bad check digit), with server verification;
- selling by IMEI or serial at the POS, and IMEI or serial on receipts;
- unit-aware returns and branch transfers;
- identity claims and conflict resolution, including the audited IMEI override;
- attribution of stock count shortfalls, with the "unconfirmed" availability state;
- search and history;
- online-order fulfilment that puts the exact device in the snapshot, checked at `complete`.

This takes **about 6 weeks** for one developer, including tests, and depends on online-order R1. Allocations during the claim, inline IMEI capture on receipt, the scan-based count, the adjust-stock picker and identifier import come in Phase 2 (about 2.75 weeks). Warranty is Phase 3.

### 1.1 Connectivity principle

DumosRx is offline-first. The only exception is functionality that depends on the online storefront: that needs an active server connection and server confirmation, and it is never completed locally and queued as though it were done. Every flow in this design is classified below.

| Flow | Class | Behaviour without a connection |
|---|---|---|
| Registering devices (intake, PO receipt link, register dialog) | Offline-first | Saved locally as "Waiting for cloud check". The branch lookup (2 s) is skipped and the dialog says so |
| Selling a **verified** device at the POS | Offline-first | Works |
| Identify and sell (an unregistered device at the POS) | **Owner-sanctioned exception** (decision 1): a new device must be server-verified before sale | The device is registered locally and stays pending; that line cannot be paid. Everything else on the till keeps working (6.3) |
| Returns, exchanges, identifying a returned device | Offline-first | Works. An identified returned device stays pending until verified |
| Branch transfers | Offline-first | Works, with verification inherited (6.4) |
| Stock counts, adjustments, attribution, Reassign, Merge, fixing a number, removing a registration | Offline-first | Work. They are ordinary synced writes, and the server settles them on push |
| Search, history, Units needing attention (local part), reports | Offline-first | Work on local data |
| Resolving a serial conflict as different devices; the IMEI override | **Server decision** | Disabled, labelled "Needs an internet connection". It decides between records the till cannot see, and nothing on the till waits on it |
| Business-wide conflict list | Server read | Shows local items only, labelled as such |
| Storefront checkout, online-order list, claim, renew, release, allocate, complete, recovery | **Storefront-dependent** (principle) | Disabled. Nothing is written locally (online-order sections 5 and 7) |
| Sold-twice alerts | Server-raised, then pulled | The local derived state shows the anomaly as soon as both sales are on this till. Email needs the server |

Server decisions (the two conflict resolutions) are a third class that the principle text does not list. Section 17 asks that the repo principle say so.

### 1.2 Known limitation: online reservations cannot stop an offline sale

**An offline till that has not received an online-order reservation can sell the same physical device at the POS.** No design can prevent this while POS sales work offline. Reservations narrow the window; they do not eliminate double selling, and no screen, guide or tip may claim that they do. When it happens:
- the offline sale is kept;
- the conflict is detected when it syncs (the device's `on_hand` goes below zero, or the order's `complete` is refused if the POS sale arrives first);
- alerts go in-app and by email (6.11);
- a manager resolves it through an audited workflow (6.11).

The same holds for two tills selling one verified device offline.

## 2. Findings from the existing codebase

All of this was checked in code on `dev` at `fddb39a7`.

| Area | What exists | Where |
|---|---|---|
| Store types | 13 ids, including **`electronics`** ("Electronics & Phones"). There is no `phone_gadget_store` | `laravel-server/app/Support/StoreTypes.php`, `client/lib/constants/store-types.ts`, `web/lib/constants/store-types.ts` |
| Per-product behaviour flags | Nullable `products.track_stock`, `is_available`, `variant_group`, `is_addon`. `ProductBehaviourGuard::corrects()` normalises them on push and re-versions the row | `client/lib/db/schema.ts` L30-33, `laravel-server/app/Services/Sync/ProductBehaviourGuard.php`, DEC-010/011/012 |
| Variants | There is no variants table. Each variant is a `products` row, linked by `variant_group` (DEC-010) | `docs/superpowers/specs/2026-12-05-restaurant-menu-items-design.md` |
| Barcode | `products.barcode` is matched by `findScanMatches()`. `detectIdentifier()` knows GTIN (8/12/13/14 digits) and NAFDAC numbers; a 15-digit IMEI matches neither | `client/lib/pos/scan-pipeline.ts`, `client/lib/utils/detect-identifier.ts` |
| Quantity model | `quantity = MAX(0, Σ movements)` per batch on client and server (A-217). The server forces `quantity = 0` on INSERT and strips it from UPDATE | `laravel-server/AGENTS.md` "A batch's quantity is derived from its log" |
| Movements | `movement_type` is VARCHAR(50). `status` already carries workflow flags (transfer `needs_review`/`reviewed`). `HIDDEN_MOVEMENT_TYPES` keeps bookkeeping rows out of owner lists | `client/lib/db/movement-types.ts`, `client/lib/db/queries/stock-transfers.ts` |
| POS sale | `writeSaleTransaction()` → `recordSaleItemStock()`: FEFO, then `sale_items`, `sale_item_batches` and `−n` `'sale'` movements | `client/lib/hooks/pos-sale-writer.ts`, `client/lib/db/queries/inventory-sale-stock.ts` |
| Sale voids | **There is no per-sale void on the client.** Stock returns only through returns. Server-side, a void is an admin soft delete or the `DashboardService` reset, which hard-deletes movements | `use-process-return-mutation.ts`, `DashboardService.php` L640-660 |
| Returns | `return_items.sale_item_id`. `recordReturnDisposition()` restocks onto the consumed batches; discards are an `'adjustment'` with `stock_batch_id = null` | `client/lib/db/queries/returns.ts` |
| PO receiving | One deterministic batch plus one `+N` `'purchase'` movement per line receipt. Voiding a receipt is refused once the batch is partly sold | `client/lib/db/procurement-receiving.ts`, `procurement-void-receipt.ts` |
| Transfers | `transferStock()` runs as one immediate local transaction on a device that holds both stores. It writes `transfer_out` at the source, then a new batch plus `transfer_in` on a different product row (`findDestProductId`). Staff transfers get `needs_review` | `client/lib/db/queries/stock-transfers.ts`, `stock-transfer-dest-product.ts` |
| Cycle counts | `submitStockAudit()` writes per-product `'adjustment'` movements; cloud sessions hold a lease | `client/lib/db/queries/inventory-adjustments.ts`, `docs/state-machines/07-*` |
| Push error isolation | Each change runs in its own savepoint. Any exception rolls back that change only and adds it to `$failed`. Batch deltas and restamps run after the loop, then the outer commit. Unknown exception text is canonicalised to `server_error`. The client parks the change and retries it (A-165) | `SyncController::push()` ~L170-630, `laravel-server/AGENTS.md` "Sync push refusals are recorded once…" |
| Unique-index patterns | `product_addons`: unique key, plus `ProductAddonLinkService::saveOrRecoverConflict()`, which catches `UniqueConstraintViolationException` and revives the winner. `sales.transaction_number`: unique with no recovery (the online-order design now catches `ONL-` collisions at push) | `ProductAddonLinkService.php`, online-order spec section 10 |
| Business scope | `SyncOwnershipResolver::resolveOwnershipIdentity()` gives `ownerId` and the owner's `storeIds`. Pulls are per store (`X-Store-Id`) | `PullTenantScope.php` |
| Cross-store writes | A movement against a batch outside the caller's scope is refused `forbidden` (A-287). A child repointed to a foreign parent is refused (A-325) | `SyncWriteAuthorizer.php` |
| Server permission guard on push | `StockBatchWriteGuard::refuses()` lets owner, admin and super admin through, otherwise checks the group, and refuses with `permission_denied`. The client drops that silently | `StockBatchWriteGuard.php`, `client/lib/db/sync-engine/push-conflict-toasts.ts` |
| Permission catalogue | Role bundles live in `PermissionGroupSeeder`. Only `admin` and `manager` hold `approve_stock_transfers`, `manage_online_store` and `void_refund_sales` by default. `specialist` holds `manage_products`, `adjust_stock_counts`, `receive_purchase_orders` and `edit_batch_details`. `sales_staff` holds `process_sales` but no inventory key. A new key needs a catalogue version and an old-bundle shim (`LegacyStockQuantitiesGrant`) | `laravel-server/app/Services/PermissionGroupSeeder.php` |
| Version gate | `LegacyServicesPullGate::INTRODUCED_IN`. The client is at `0.0.43` | `laravel-server/app/Services/Sync/LegacyServicesPullGate.php` |
| Client pull of unknown tables | Skipped, but logs a crash every time (`pull.ts` L183). Unknown columns are dropped | `client/lib/db/sync-engine/pull.ts` |
| Online orders (final design) | Server-first. The till claims (5-minute lease, renewed every 60 s, 30-minute cap), plans the sale locally (`planOnlineOrderSale`), and sends `complete` with the full snapshot; the server validates it under `lockForUpdate`. Only then does the till apply the plan (`applySalePlan`). Recovery from another till replays the same snapshot ids. Section 9 asks for server-only allocations under the claim token and no stored unit status | online-order spec sections 5.3–5.6, 9 |

There is no IMEI, serial or warranty concept anywhere in the code today.

## 3. Current product and inventory architecture

```mermaid
erDiagram
    stores ||--o{ products : "store_id (catalogue per store)"
    products ||--o{ stock_batches : product_id
    stock_batches ||--o{ stock_movements : "quantity = MAX(0, sum)"
    sales ||--o{ sale_items : sale_id
    sale_items ||--o{ sale_item_batches : sale_item_id
    returns ||--o{ return_items : return_id
    sale_items ||--o{ return_items : "sale_item_id (DEC-011)"
    purchase_orders ||--o{ purchase_order_items : po_id
```

A batch is many interchangeable units at one cost, and a movement carries ±N. Nothing links a sale line to a physical item. This design fills that gap without changing what a batch means.

## 4. Data model

### 4.1 Alternatives

| | A. Identifiers on `stock_batches` (one batch per device) | **B. `inventory_units` + `stock_movements.inventory_unit_id`** | C. B plus a generic synced `unit_identifiers` child table |
|---|---|---|---|
| Integrity | Breaks what a batch means: costing, FEFO, receipt voids, A-148 | Ledger untouched; state derived | Same as B |
| Migration | High | Low, no backfill | Medium: a parent-scoped child in push order, pull scope and table agreement |
| Offline fit | Poor | Excellent | Same as B, with more rows |
| Scan speed | Batch lookup | Three indexed columns | One index plus a join |
| Extensibility | None | One nullable column per new identifier kind | Most general |

**B is the choice.** The one-row-per-identifier structure that uniqueness needs lives in a server-only table (`inventory_unit_identifiers`). That gives C's uniqueness benefit without a second synced table or a join on every till scan.

### 4.2 Schema

**`products.unit_tracking`**: TEXT / `string(20)`, nullable.
- `NULL`: quantity only.
- `'imei'`: IMEI 1 required; IMEI 2 and serial optional.
- `'serial'`: serial required.
- Any other value is normalised to `NULL`, and it is forced to `NULL` when `track_stock = false`.

**`stock_movements.inventory_unit_id`**: TEXT / `uuid`, nullable, indexed. When it is set, `|quantity| = 1` and `stock_batch_id` is the unit's batch.

**`inventory_units`** (synced, store-scoped):

| Column | Written by | Notes |
|---|---|---|
| `id` | client | UUID |
| `store_id`, `product_id`, `stock_batch_id` | client, **immutable** | |
| `imei_1`, `imei_2`, `serial_number` | client; editing needs `edit_batch_details` | Normalised on both sides |
| `source_unit_id` | client | The row this one continues (a transfer) |
| `registered_via` | client | `'stock'` \| `'purchase_order'` \| `'pos'` \| `'transfer'` \| `'return'` |
| `registered_reference_id`, `registered_by`, `notes` | client | |
| `identity_status` | **server** (the client writes `NULL` to its local copy only, see 7.2) | `NULL` = not yet checked; `'verified'`; `'conflict'` |
| `identity_conflict_id` | **server** | The open `inventory_unit_conflicts.id` |
| `created_at`, `updated_at`, `deleted_at`, `_version`, `_synced`, `_synced_at`, `_deleted` | standard | |

- **Server-owned columns** are stripped from client payloads in `PushPayloadNormalizer`, as `STORE_SYNC_FORBIDDEN_FIELDS` are. When the server changes one, it re-versions the row so tills pull it.
- `identity_status` describes identity, not stock or reservation state. It does not conflict with online-order section 9's "no stored unit status" rule, which concerns reservations. Section 17 asks that design to say so.
- Revision 2 had `reserved_order_id` / `reserved_until` columns. They are **removed**: allocations now live on the server under the claim token (6.8).
- **Indexes.** Client: `(product_id)`, `(stock_batch_id)`, `(imei_1)`, `(imei_2)`, `(serial_number)`, and `stock_movements(inventory_unit_id)`. These go in `READ_PATH_INDEXES`, not `SCHEMA_SQL` (see the comment at `schema.ts` L69). The server has the same indexes, composite with `store_id`. **There is no unique index on `inventory_units`.**

**`inventory_unit_identifiers`** (server-only, never synced):

| Column | Notes |
|---|---|
| `id`, `owner_user_id` (`stores.user_id`), `kind` (`'imei'` \| `'serial'`), `value` (normalised) | |
| `holder_unit_id` | The registration that currently holds the identifier |
| `updated_at` | |
| **unique** `(owner_user_id, kind, value)` | One row per identifier per business. Its row lock serialises every decision about that identifier |

**`inventory_unit_conflicts`** (server-only, never synced):

| Column | Notes |
|---|---|
| `id`, `owner_user_id`, `type` (`'identity'` \| `'sold_twice'`), `kind`, `value`, `holder_unit_id`, `conflicting_unit_id` | For `sold_twice`, `holder_unit_id` is the device and `conflicting_unit_id` is `NULL` |
| `sale_ids` | JSON, `sold_twice` only: the sales that exited the device |
| `detected_at`, `resolved_at`, `resolved_by_user_id`, `resolved_device_id`, `resolved_device_label` | |
| `resolution` | Identity: `'fixed_identifier'` \| `'removed_registration'` \| `'merged'` \| `'superseded'` (automatic) \| `'distinct_devices'` (serial only) \| `'imei_override'` (owner only, 7.6). Sold twice: `'reassigned'` \| `'refunded'` \| `'lost'` (6.11) |
| `note` | Required for `distinct_devices` and `imei_override` |
| `override_snapshot` | JSON, `imei_override` only: both units' identifiers, stores, products and movement counts at the moment of override |
| `open_key` | Nullable, set to `conflicting_unit_id|kind|value` while the conflict is open. **Unique**, which gives at most one open conflict per pair (a stand-in for the partial index MySQL lacks) |

**`online_order_unit_allocations`** (server-only, never synced; Phase 2; shape from online-order section 9):

| Column | Notes |
|---|---|
| `id`, `online_order_id`, `online_order_item_id`, `inventory_unit_id`, `claim_token`, `created_at` | An allocation counts only while its `claim_token` equals the order's live claim token. It is never stored as "expired"; that is computed when read |
| unique `(online_order_id, inventory_unit_id)` | |

Deliberately not added:
- a stored stock or reservation status for units;
- `sale_items.inventory_unit_id` (the sale's unit movements are the link);
- a condition column ("UK used" is its own product row);
- warranty columns (Phase 3).

### 4.3 Relationships

```mermaid
erDiagram
    products ||--o{ stock_batches : product_id
    products ||--o{ inventory_units : "product_id (immutable)"
    stock_batches ||--o{ inventory_units : "stock_batch_id (cost)"
    stock_batches ||--o{ stock_movements : stock_batch_id
    inventory_units ||--o{ stock_movements : "inventory_unit_id (±1)"
    inventory_units ||--o| inventory_units : "source_unit_id (transfer chain)"
    inventory_unit_identifiers }o--|| inventory_units : "holder_unit_id (server-only)"
    inventory_unit_conflicts }o--|| inventory_units : "holder / conflicting (server-only)"
    online_orders ||--o{ online_order_unit_allocations : "online_order_id + live claim_token (server-only)"
    online_order_unit_allocations }o--|| inventory_units : inventory_unit_id
    online_orders ||--o| sales : "fulfilment_sale_id; snapshot carries unit movements"
    sales ||--o{ stock_movements : "reference_id (sale)"
    returns ||--o{ stock_movements : "reference_id (return)"
```

### 4.4 Derived unit state

```
on_hand(u)    = (u._deleted ? 0 : 1) + Σ m.quantity  over movements m with inventory_unit_id = u.id, not deleted
last(u)       = latest such movement by (movement_date, created_at)
superseded(u) = another non-deleted unit names u as source_unit_id
live(u)       = on_hand(u) ≥ 1 and not superseded(u)
verified(u)   = identity_status = 'verified' and the local row has no pending identity edit (7.2),
                or u was created by a transfer from a verified source with the same identifiers (6.4)
unconfirmed(u)= u's product and store have an unattributed count shortfall (6.6)
available(u)  = live ∧ verified ∧ ¬unconfirmed ∧ ¬allocated to a live online claim (server) / not shown as allocated in the last poll (till)
sellable_by_pick(u) = available(u)
sellable_by_scan(u) = live ∧ verified ∧ (unconfirmed allowed: scanning the device proves it is present)
```

| Stock state | Rule |
|---|---|
| In stock | `on_hand = 1` |
| Sold | `0`, last movement is `sale` |
| Transferred | `0`, last movement is `transfer_out` (or superseded) |
| Written off | `0`, last movement is `adjustment` / `damaged` / `expired` / `unit_attribution` |
| Voided | `_deleted = 1` |
| Sold twice (anomaly) | `on_hand < 0` |
| Over-returned (anomaly) | `on_hand > 1` |

Registering a device writes no movement: the batch's purchase, import or transfer already counted the stock. Per batch, `unregistered(b) = b.quantity − count(units of b with on_hand = 1)`.
- If it is above zero, the stock has no identifiers yet, which is legitimate.
- If it is below zero, stock left without a unit being named, and someone must attribute it (6.6).

### 4.5 Device lifecycle

```mermaid
stateDiagram-v2
    state "Stock state (derived from movements)" as Stock {
        [*] --> InStock: register (no movement) / transfer in (new row)
        InStock --> Sold: sale −1
        Sold --> InStock: return +1
        Sold --> WrittenOff: return +1, then damage −1
        InStock --> WrittenOff: adjustment −1 / unit_attribution pair
        WrittenOff --> InStock: found (adjustment +1)
        InStock --> Transferred: transfer_out −1 (destination gets a new row)
        InStock --> Voided: soft delete (no movements yet)
        Sold --> SoldTwice: second sale synced
        SoldTwice --> Sold: Reassign
    }
    state "Identity (server-owned, pulled)" as Identity {
        [*] --> Pending: registered on a till (identity_status NULL)
        Pending --> Verified: push, server settles, pull
        Pending --> Conflict: another live registration holds the identifier
        Conflict --> Verified: fixed / removed / merged / superseded / distinct (serial) / IMEI override (owner)
        Verified --> Pending: identifier edited locally
    }
    state "Availability (derived on read)" as Avail {
        [*] --> Available: live ∧ verified
        Available --> Unconfirmed: count shortfall on this product unattributed
        Unconfirmed --> Available: shortfall attributed
        Available --> Allocated: online claim allocates it (server; poll shows it)
        Allocated --> Available: release / claim lapses / takeover / cancel
        Allocated --> [*]: complete (sale movement in snapshot)
    }
```

### 4.6 Device movements

```mermaid
flowchart LR
    PO[PO receipt / import: batch +N] -. no unit movement .-> REG[Register devices: inventory_units rows, identity pending]
    REG -->|push + settle + pull| VER[Verified]
    VER -->|POS sale or online complete| S["sale −1 (unit id)"]
    S -->|return| R["return +1 (unit id)"]
    R -->|faulty| D["adjustment −1 (unit id)"]
    VER -->|transfer| TO["transfer_out −1 (unit id) at source"]
    TO --> TI["destination: new row, source_unit_id, inherits verified; batch transfer_in +N"]
    CNT[Count shortfall: adjustment −N, status needs_attribution] --> ATT["unit_attribution pair: +1 batch, −1 unit"]
    OLD[Old-till or online-legacy sale without unit: −N] --> ATT
```

## 5. Tracking-mode architecture

- **Per product row.** Variants are product rows (DEC-010). A dual-SIM phone is **one** unit holding `imei_1` and `imei_2`. A scan matches either column, and the server claims both IMEIs for that one unit.
- **Barcode stays separate.** `products.barcode` identifies the model and is shared by every device of that model. Scanning it finds the product and then asks which device. Scanning an IMEI or serial finds the device directly.
- **Store type.** `electronics` expands "Track each unit" in the product form and preselects `'imei'` for phone and tablet categories. Other non-restaurant types show it collapsed; `restaurant` hides it. Nothing else branches on store type. A pharmacy may track serial-numbered devices.
- **Server guard.** `ProductBehaviourGuard` normalises `unit_tracking` and forces `NULL` when `track_stock = false`. Turning the flag on while stock exists leaves that stock unregistered. Turning it off keeps the units as history.

## 6. Workflows

### 6.1 Product setup

- The Stock section of the product form gets "Track each unit: None / IMEI / Serial" (`manage_products`).
- Turning it on shows: "N units in stock have no IMEI yet. Register them before selling."
- Barcodes are unaffected. Product import and export get an optional `unit_tracking` column.

### 6.2 Intake and registration

Intake never needs an identifier. A sale always needs a **verified** one.

**Register devices** dialog. It opens from product details, from "Units needing attention", and from the PO receipt-complete screen.
1. Shows unregistered capacity per batch (oldest first) and lets staff pick a batch, or takes the default.
2. Bulk scan field (`useScanBurst`). A "Two IMEIs per device" toggle sends the next scan into `imei_2`. Multi-line paste is accepted.
3. Live validation:
   - IMEI: digits only, 15 digits, Luhn check. A failed Luhn check is a **warning** that needs "I've checked this number".
   - `imei_1 ≠ imei_2`.
   - Serial: normalised.
   - Rows are capped at the batch's capacity.
   - **Blocked** if the identifier is live in any store held on this till.
   - Labelled, not blocked, if it matches a device that is no longer live (sold, returned or traded in): it may be registered again.
   - When online, `GET /app/inventory-units/lookup` (2 s timeout) checks the business's other branches. A live match there blocks: "In stock at Branch X. Transfer it instead."
4. Saves one local transaction of `insert("inventory_units", …)` calls with local `identity_status = NULL`. No movements are written.
5. **After saving**, the dialog triggers an immediate sync push and pull (`sync(true)`). Each row shows "Waiting for cloud check" and turns to "Verified" or "Conflict" when the pull lands. Offline, rows stay pending and the dialog says "These devices can be sold after this till syncs."
6. Identifier corrections while in stock need `edit_batch_details` and make the device pending again. A device with no movements can be soft-deleted.

### 6.3 POS sale

1. **Picking.** A unit-tracked product (card, search or model barcode) opens a **device picker**:
   - It lists `available` devices of this store.
   - It shows pending ("Waiting for cloud check"), conflicted ("Under review") and unconfirmed ("Not confirmed at last count, scan the device to sell") devices greyed out with their reason.
   - The line quantity equals the number of devices picked.
2. **Scanning.** When a scan misses every barcode, the POS looks it up across the three identifier columns in this store:

   | Scan result | POS behaviour |
   |---|---|
   | `sellable_by_scan` | Add the device |
   | Pending | "Registered, waiting for the cloud check. Connect to sync, or ask a manager." Not added |
   | Conflict | "Under review: this IMEI is recorded twice." Not added |
   | Sold, transferred or written off | Say so. Not added |
   | In another local store | "In stock at Branch X" |
   | Shown as allocated in the last online-order poll | "Being packed for online order #… by Ada on Front till." Not added. This is display data from the last poll and can be stale; respected, but not a guarantee (1.2, 6.8) |
   | Unknown, with unregistered stock | **Identify and sell** (step 4) |

3. **Held carts.** `CartItem.unit_ids` is saved in `held_transactions.items_json`. Recalling a held cart re-checks each device.
4. **Identify and sell.** A new device must be verified by the server before sale (owner decision 1). 20 s is a **maximum timeout, not a blocking wait** (owner decision 8).
   - Staff scan or type the identifier. The till creates the device locally (`registered_via = 'pos'`, within unregistered capacity) and adds it to the cart as a **pending line**: a spinner and "Checking with the cloud…". A targeted push-then-pull for that row runs in the background.
   - While the check runs, **the till keeps working**. Staff can add other items (including other verified devices), pick the customer, apply discounts, and take payment details. Only **Pay** is disabled, with the tooltip "Waiting for the cloud check on IMEI …".
   - `verified`: the line turns normal and Pay is enabled. The device is ordinary from then on.
   - `conflict`: the line turns amber ("This IMEI is already recorded. A manager must review it") and must be removed before Pay. The conflict appears in Units needing attention.
   - **Timeout (20 s) or offline:** the line shows "Couldn't check with the cloud" with three options:
     - **Retry:** run the check again.
     - **Remove line:** sell the rest of the cart now. The device stays registered and pending, and it verifies at the next sync.
     - **Hold sale:** park the cart in held sales with the pending line. Recalling it re-checks the device.
   - Cancelling the cart leaves the registration in place (pending). Staff can remove it from Units needing attention, which needs `edit_batch_details`.
   - Guidance (tooltip and guide): "Register phones when they arrive so they're ready to sell offline."
5. `recordSaleItemStock({ unitIds })` skips FEFO. It re-checks `sellable` in the same transaction and writes:
   - one `sale_items` row;
   - `sale_item_batches` per batch;
   - **one `'sale'` −1 movement per device**, with `inventory_unit_id`.

   If any device is no longer sellable, the sale aborts and nothing is written.
6. `writeSaleTransaction()` refuses a unit-tracked line without units (`UnitRequiredError`), except spot-sourced lines.
7. Receipts, transaction details and reprints show "IMEI … / …" or "S/N …" under the line (`cart-to-receipt-transaction.ts`, `sale-to-receipt-transaction.ts`, `receipt-view.tsx`).

### 6.4 Branch transfers (Phase 1)

**Why Phase 1.** One branch is known and more are possible. Deferring transfers would cost data integrity, not convenience:
- Without unit transfers, moving a phone means either a quantity transfer, which breaks identity at both ends, or a write-off at A plus registration at B.
- A write-off plus registration breaks history and reads as a loss in `docs/STOCK_LOSS_METRIC.md` when a loss reason is chosen.
- That registration at B would also start as pending and could raise a false conflict while A's write-off is still unsynced.

`transferStock()` already does the hard part, so this is about 3 days of work.

**Flow.** The user picks devices; only `live ∧ verified` devices are offered. One local transaction, under today's transfer permissions and `needs_review` rules, writes:
1. a `'transfer_out'` −1 movement per device on its source batch, with the unit id and `reference_id = transferId`;
2. the destination product, via `findDestProductId` or `createDestProduct`, which copies `unit_tracking`;
3. a new `TRANSFER-…` batch plus one `'transfer_in'` +N movement;
4. **a new `inventory_units` row per device** on the destination batch: same identifiers, `source_unit_id` set, `registered_via = 'transfer'`.

**Verification is inherited.** The destination row is the same verified device continuing, not a new registration. It counts as verified on the till while its source row is verified and the identifiers match.
- This is the one exception to "new rows must be server-verified", and it stays inside the owner's rule: that rule is about newly registered devices.
- The server settles the destination row as the holder through the `source_unit_id` handover (7.3), and the next pull confirms `verified`.
- If the server instead marks it `conflict`, that wins.

**Server.** The handover means the destination row takes the claim even if the source's `transfer_out` arrives later or is parked by a scope refusal. In the parked case, Units needing attention shows "Transfer of IMEI … not confirmed at the source branch". Quantity `transferStock()` refuses unit-tracked products and sends the user to the picker.

### 6.5 Returns and exchanges

- **Picking devices.** The return dialog ticks which of the sale's devices are coming back. `recordReturnDisposition({ unitIds })` then:
  - **Restock:** a `'return'` +1 per device on its batch. The device is live again. It stays verified unless the server re-settles it into a conflict, for example if the same IMEI was re-registered elsewhere in the meantime.
  - **Faulty:** a `'return'` +1 and an `'adjustment'` −1 (`Damage: …`), both carrying the unit id.
- **An exchange** is a return plus a new sale.
- **"Identify the returned unit"**, for sales made without a unit (old till, or sold before tracking was on), registers the device after its `'return'` movement with `registered_via = 'return'`. It is pending until verified.
- **No void path.** There is no client sale void, so returns are the only way a sold device comes back into stock.

### 6.6 Stock counts and attribution

**Attribution** ties a stock change that named no unit to the devices it actually involved. It is needed whenever `unregistered(b) < 0`: old-till sales, quantity counts, quantity adjustments, imports, and legacy online fulfilment.

1. **Counts stay quantity-based**, and `submitStockAudit()` keeps its contract. A count **may finish with discrepancies** (owner decision 4).
   - A shortfall on a unit-tracked product writes its `'adjustment'` movement with **`status = 'needs_attribution'`**, reusing the existing column the way transfers use `needs_review`.
   - A surplus creates unregistered capacity, which leads to Register devices.
2. **State while unresolved.** While a product has unattributed shortfall in a store, every live device of it in that store is **`unconfirmed`** (4.4). This is derived from the synced movement status, so every till agrees.
   - Unconfirmed devices are left out of online availability and allocation.
   - They are left out of the picker list.
   - They are left out of the expected set of the next count.
   - They can still be **sold by scanning**: scanning proves the device is present, and blocking a phone in the cashier's hand would only push the sale off the books.
   - The product shows "N devices not confirmed at last count". Action Center keeps a warning open for each unresolved count.
   - **Counts are not blocked.** This replaces revision 2's "block the next count".
3. **Attribute.** The done summary (`audit-done-summary.tsx`), product details and Action Center open "Which devices are missing?". Staff tick the missing devices. Each tick writes an **attribution pair** on that device's batch: `+1` with no unit and `−1` with the unit, both `movement_type = 'unit_attribution'`, with `reference_id` pointing at the source movement. When the ticks equal the shortfall, the source movement's status becomes `'attributed'` and the remaining devices are confirmed.
   - The pair nets to zero on the batch, so A-148 is unaffected.
   - `unit_attribution` joins `HIDDEN_MOVEMENT_TYPES`, so it stays out of movement lists and stock value but appears in the device timeline.
4. **Reassign** applies when a device is recorded as sold twice. Staff pick the device the second sale really handed over; the system writes a `unit_attribution` +1 on the wrong device and −1 on the right one. The sale itself is never edited, and receipts already printed are flagged for reprint.
5. Phase 2 adds "Check units" (a scan-based count) and the unit picker in `adjust-stock-flow.tsx`. Both make most attributions unnecessary.

### 6.7 Search and history

- **Units tab** on product details: counts by stock, identity and availability state, plus "Units needing attention", which lists pending devices, conflicts, unconfirmed devices, unregistered capacity and anomalies.
- **"Find IMEI / serial"** on the inventory page.
- **Device timeline:** registrations, verification and conflict events, movements and the transfer chain. Times use `formatDateSafe(…, "dd/MM/yyyy HH:mm")`, which follows the device's 12/24-hour preference.

### 6.8 Online storefront orders (interface to the online-order design)

Fulfilment requires a connection and the server's confirmation (online-order D-8). It works through the claim token's lifecycle:

| Step | Rule |
|---|---|
| **Claim** | `claim` gives the token: a 5-minute lease from server `now()`, renewed every 60 s while the dialog is active, capped at 30 minutes from `claimed_at`. Any device allocations under an earlier token of this order are dead |
| **Allocate** (Phase 2) | The fulfil dialog's device picker sends `{claim_token, units: [{online_order_item_id, inventory_unit_id}]}` (section 17 asks for this endpoint). Under the order row lock plus a lock on each unit, the server checks for each device: it is in the order's `store_id`; it matches the line's product; its server-derived `on_hand = 1`; `identity_status = 'verified'`; it is not `unconfirmed` unless picked by scan (`picked_by: "scan"`, matching `sellable_by_scan` in 4.4; a device picked from a list stays refused when `unconfirmed`); and no other order holds it under a live claim. Then it replaces this order's allocation set (all or nothing, idempotent) |
| **Renew** | Allocations stay held. Nothing is re-validated until `complete` |
| **Release** | Explicit release, Cancel, close, sign-out, store switch or `pagehide`: the allocations under that token are void. The rows may stay; they are dead because the token is no longer live |
| **Expire** | Computed on read: `claim_expires_at < now()` or the 30-minute cap reached makes the token dead, and its allocations void. No cron job and no stored "expired" |
| **Takeover / re-claim** | The new token voids the old allocations. The new holder allocates again; the picker pre-fills the previous devices if they are still available |
| **Complete** | The snapshot's unit movements (`'sale'` −1 with `inventory_unit_id`) must match the live allocations exactly. Each device is re-checked under the same row lock as above, including the scan exception for `unconfirmed` (online-order D-26). `picked_by` is client-asserted, the same trust the POS gives a scan. On success the snapshot is stored, and the allocations are consumed: kept as history and no longer counted, because the order is `fulfilled`. If a device fails the re-check: 409 `unit_unavailable` with the device. Nothing is written, and staff pick again |
| **Cancel** | Store cancel or the unpaid-expiry command: allocations void |
| **Phase 1** (before the allocate endpoint) | The picker feeds `planOnlineOrderSale()`, and `complete` runs the same per-device re-check against the snapshot. That is correct, but there is no visible hold while packing |

**Protecting a reserved device from a sale at another till:**
- **Online tills.** `GET /app/online-orders` (polled every 60 s) returns `allocated_unit_ids` per order with a live claim (section 17). The POS refuses those devices in picks and scans, naming the order and holder. This is display data, not authority: it can be up to 60 s stale.
- **The server is the authority.** `complete` re-checks every device. A POS sale of an allocated device that reaches the server first makes that device's `on_hand` 0, so `complete` is refused for it with `unit_unavailable`.
- **Scan preferred, typed entry with manager confirmation** (owner decision 9). The fulfil picker records each device with a `picked_by` value:

  | `picked_by` | How the device was picked | Confirmation | Treatment of `unconfirmed` devices (D-26) |
  |---|---|---|---|
  | `"scan"` | Physical scan of the device's barcode | None | Accepted: the scan shows the device is present |
  | `"typed"` | IMEI or serial typed by hand, for example when the label won't scan | A manager confirms on the same till: they choose themselves and enter their PIN (`ConfirmDialog requirePin` + `verifyPin()`). The manager must hold `manage_online_store` or be the owner (online-order section 8), and may not be the packer | Refused. Typing is not proof that the device is present, so attribute the count shortfall first |
  | `"list"` | Ticked from the list (Phase 2 allocations only) | None | Refused |

  - The snapshot entry for a typed device carries `confirmed_by_user_id`.
  - `complete` refuses a `"typed"` entry without one (422), and writes an `activity_logs` row `ONLINE_ORDER_DEVICE_TYPED_ENTRY` (order, device, packer, confirming manager, till).
  - `picked_by` is asserted by the client, the same trust the POS gives a scan and the same trust as `X-Acting-User-Id`.
  - A packer has to hold the phone they scan, so a sold-twice record after a scanned fulfilment almost always means a recording error at the other till, not two customers with one phone.

**An offline till that has not received the allocation.** It cannot block the sale, and the sale is kept. What happens next depends on which reaches the server first:

| Sequence | Outcome |
|---|---|
| The till's sale syncs **before** `complete` | `complete` gets 409 `unit_unavailable` for that device. The fulfiller sees "IMEI … was sold at {device label} at {time}. Pick another device." The online customer gets a different phone, and nothing was written for the order |
| The till's sale syncs **after** `complete` | Both sales stand: the money was taken twice, once per customer. The device's `on_hand` is −1 (sold twice). Settlement (7.3 rule 8) opens a sold-twice incident and raises the alerts in 6.11. **Nobody's sale is undone automatically.** Resolution follows 6.11 |

**Recovery snapshot** (online-order 5.6). Another till applies the same snapshot with the original sale id and row ids:
- **Unit movements replay with the same ids.** A second copy is a resent insert and a no-op, so each device's stock changes once.
- **No unit rows travel in the snapshot.** Fulfilment only allocates devices that already exist and are verified. The recovering till must hold the snapshot's `inventory_unit_id`s locally after its pre-recovery pull. If one is missing, recovery is refused like a missing batch (422): "This till hasn't received the device records yet. Sync and try again."
- **A device in the snapshot may have changed state since `complete`** (sold at a POS offline, returned, transferred or written off). The snapshot is still applied as planned: the online-order rule is that recovery never re-plans, and the server already committed this sale. The device then reads sold twice, or below zero if it was transferred. Settlement raises the alert described above. Before applying, the recovery dialog lists such devices: "These devices have changed since the order was fulfilled; they will need reassigning."
- **Identity checks** run as normal on the recovering till's push, triggered by the unit movements. They never refuse the movements.

#### 6.8.1 Allocation idempotency and races

An allocation counts only while **all** of these hold:
- `order_status = 'pending'`;
- the order's `claim_token` equals the allocation's `claim_token`;
- `claim_expires_at ≥ now()` on the server clock.

All three are read from the order row under its lock. Nothing is stored as "expired" or "void", so no cleanup job is needed, and no stale allocation can stay counted: any change of token, lapse of lease, or exit from `pending` ends the allocation by definition.

"Held elsewhere" checks use the same predicate on the other order's row, **plus** devices named in a fulfilled order's snapshot while `sale_recorded_at IS NULL` (6.8.3). That condition ends by itself once the sale is recorded, because the device's `'sale'` movement then makes `on_hand` 0.

| Operation (repeated or racing) | Outcome |
|---|---|
| `allocate(T, set)` sent twice | Second call replaces the set with the same set. Idempotent |
| `allocate` by two orders for the same device at once | Each takes its order row lock, then the device row lock (`lockForUpdate`, devices in id order). The second sees the first's live allocation and gets 409 `unit_unavailable` |
| `allocate(T)` after T lapsed, was released, or was taken over | 409 `claim_expired` / `claim_lost` (the token checks come first, as for `renew`). Nothing written |
| `renew(T)` | Allocations unchanged. A renew after expiry gets 409 `claim_expired`; the dead token's allocations were already not counting |
| `release(T)` sent twice, or after `complete` | Always 200. The claim is cleared once; allocations under T stop counting the moment the token is cleared |
| Lease lapses (no renew for 5 min, or the 30-minute cap) | Allocations stop counting at that instant, computed on read |
| Takeover / re-claim (new token T2) | T allocations stop counting. T2 has none until it allocates; the picker pre-fills T's devices if still available |
| `complete(T)` sent twice | The second is the replay (online-order 5.4 check 1) and returns the stored snapshot. Allocations are already consumed. No second movement, because the ids are the same |
| `complete(T)` racing `release(T)` or the lapse | Both serialise on the order row lock. Whichever commits first wins; the loser gets 409 (or the replay). Allocations are either consumed with the sale or no longer counting |
| `complete(T)` racing a POS sale push of the same device | Not serialised: sync upload does not lock device rows (section 17, seam risks). Caught afterwards by sold-twice (6.11) |
| `cancel` racing `complete` | Serialised on the order row. A cancelled order's allocations stop counting (`order_status ≠ pending`) |
| Recovery `applySalePlan` repeated | Same movement ids, so it is a no-op. Allocations are not involved; the order is already `fulfilled` |

#### 6.8.2 Recovery snapshot: device fields, replayed exactly

The snapshot is applied exactly as committed and **nothing is recomputed**: no FEFO, no cost, no device choice, no identity check that could change a row. These are the device-related fields:

| Snapshot element | Device fields | Applied to |
|---|---|---|
| `stock_movements` row per device | `id`, `inventory_unit_id`, `stock_batch_id`, `product_id`, `store_id`, `movement_type = 'sale'`, `quantity = −1`, `unit_cost`, `total_cost`, `reference_id` / `reference_type` (the sale), `movement_date` | Inserted with the same id |
| `sale_item_batches` | `stock_batch_id`, `quantity` (= number of devices from that batch) | Inserted with the same id |
| `sale_items` | `quantity` (= number of devices), `cost_price` (average of the devices' batch costs at plan time) | Inserted with the same id |
| Per-device pick record (not a table row) | `inventory_unit_id`, `picked_by`, `confirmed_by_user_id`, and **the identifiers as committed** (`imei_1`, `imei_2`, `serial_number`) | Audit and receipt reprint only. **Never written to `inventory_units`**, so recovery cannot change a device's identity |

- No `inventory_units` rows travel in the snapshot.
- A receipt reprinted from the order shows the identifiers as committed, even if a device's identifier was corrected later. The device timeline shows both.

#### 6.8.3 Storefront stock reservation and device allocation

This is reconciled with the online-order design's traced findings (its section 4A, revision after the `placeOrder()` trace). That section states that reservation is **product-level, computed on read, with no reservation rows**:
- `availableQuantity()` is the batch sum minus the quantities of `pending` orders.
- It is checked again inside `placeOrder()` under `Store::lockForUpdate()`.
- It is released implicitly when the order leaves `pending`.
- Its R-1 fix also counts fulfilled orders with `sale_recorded_at IS NULL` as still reserved.

The device design builds on that rule and does not replace it:
- **At checkout, nothing changes** for unit-tracked products apart from the availability formula. No device is chosen, and no device row is touched.
- **Availability formula for unit-tracked products:**

  ```
  quantity side = Σ batch quantity − committed                       (committed per online-order 4A, including R-1)
  device side   = count(available devices) − Σ quantity of pending order lines that have no live allocation yet
  storefront available = min(quantity side, device side)
  ```

  Available devices are the server-side `available` devices of 4.4. They exclude devices allocated under a live claim **and devices named in the snapshot of a fulfilled order whose sale is not yet recorded** (`sale_recorded_at IS NULL`). Those devices' `'sale'` movements haven't arrived yet, so `on_hand` still reads 1. This is the device-level version of R-1, and nothing is subtracted twice: an order whose devices are excluded is not also subtracted on the device side.
- **Specific devices are chosen only at claim time** (Phase 2 allocations) **or at `complete`** (Phase 1).
- **The same "held elsewhere" rule applies to allocation and `complete` checks.** A device is held elsewhere if it is allocated under another order's live claim, or named in another fulfilled order's unrecorded snapshot. Without the second condition, a device fulfilled online but not yet synced could be allocated to a second order.
- **Store-less batches** (online-order R-3) do not affect devices, because every device row has a `store_id`. Expired-batch selling (R-2) is irrelevant to devices in practice. If a unit-tracked batch has an expiry date, the 4A fix applies to the quantity side.

### 6.9 Receipt voids and resets

- `voidPurchaseOrderReceipt()` soft-deletes the batch's devices when all of them are live. Otherwise it refuses with `'units_moved'`.
- The `DashboardService` reset deletes the store's `inventory_units`.
- A purge removes the units through their `store_id`. It must also remove claims, conflicts and allocations, which are keyed by owner or order, so add those to `AdminStoreDeletionService` explicitly.

### 6.10 Warranty (Phase 3)

`products.warranty_months`. "Warranty until" is computed from the sale date. A claims log only if a customer asks for it.

### 6.11 Sold twice: detection, alerts and resolution

This workflow is the answer to the limitation in 1.2.

**Detection.**
- **On the server:** settlement rule 8 (7.3) runs whenever a push makes a device's `on_hand` go below zero. It opens one **sold-twice incident** per device: an `inventory_unit_conflicts` row with `type = 'sold_twice'`, the device, and both sale ids. It runs whatever the sales' origin: POS and POS, POS and online, recovery and POS.
- **On every till:** the derived state shows "Sold twice" as soon as both sales are present, offline included.

**Alerts** (owner decision 10).
- **In-app, for everyone who can act:** an Action Center item (`critical`) and a bell notification for the owner and for users of that store with `adjust_stock_counts`. Example: "IMEI … was recorded as sold twice: sale #… on Front till and online order #…".
- **Email:**
  - Default **on** for the owner; managers opt in.
  - Configured by the store setting `stores.device_alert_emails`: `NULL` = owner only (the default), `'owner_and_managers'`, or `'off'`. It is a new synced store column and follows the schema-parity rule.
  - At most one email per incident. Past 10 incidents a day for a store, the rest are batched into one daily summary.
  - Sent through the existing notifier pattern (`StorefrontOrderNotifier`).

**Who resolves:** users with `adjust_stock_counts` (owner, admin, manager and specialist by default). A refund also needs the existing return permissions.

**Options**, shown together with both sales, their tills, times, customers and receipts:

| Option | When | What is written |
|---|---|---|
| **Reassign** one sale to the device that customer actually received | The usual case: one cashier recorded the wrong device | A `unit_attribution` pair: +1 on this device and −1 on the real one, with `reference_id` = the sale. The sale is not edited, and its receipt is flagged for reprint |
| **Return / refund** one sale | That customer got no device (for example, the sale was rung but nothing was handed over) | The normal return flow, with the device ticked: `'return'` +1 |
| **Record as lost** | Neither customer can be identified with another device, and the device is gone | A `unit_attribution` +1 (no stock effect) and an `'adjustment'` −1 with a loss reason (`STOCK_LOSS_METRIC`), with a required note |

**Closing and audit.**
- The incident closes automatically when `on_hand` is back at 0 or above (settlement re-checks on push).
- It records the resolving user, device and label, the chosen option, a note (required for "lost"), and links to the movements written.
- An `activity_logs` row `INVENTORY_UNIT_SOLD_TWICE_RESOLVED` is written, and the device timeline shows the incident and its resolution permanently.
- An open incident keeps the device out of `available`.

## 7. Identity, uniqueness and conflicts

### 7.1 Why a simple unique index is not enough

These are verified in code:
- **A refusal parks the device row while its sale still lands.** A unique violation inside the per-change savepoint becomes `server_error` and parks for ever (A-165). Meanwhile the sale's −1 movement, which only references the device, is accepted.
- **Dual IMEI.** Two unique columns do not catch `imei_1` of A equalling `imei_2` of B.
- **"Live" is derived from movements**, which arrive out of order.
- **The row carries no business id.**

So uniqueness is enforced through a server-only claims table, used as a lock and an arbiter, not as a rejection.

### 7.2 Layers

| Layer | Behaviour |
|---|---|
| Till, registration | Blocks identifiers that are live locally. When online, also blocks identifiers live at another branch |
| Till, local identity | `insert()` and identifier edits write `identity_status = NULL` to the local row. The server strips that field from the payload, so it only marks the local copy as pending. `verified(u)` needs `identity_status = 'verified'` **and** `_synced = 1` with no queued edit for the row |
| Push | Device INSERT, UPDATE and DELETE are **always accepted**, apart from scope (7.7) and permission (8). Settlement runs after the per-change loop |
| Pull | Settlement re-versions changed rows, so tills receive `verified` or `conflict` |
| Sale | Needs `verified` (owner decision 1). **A verified device can be sold offline.** A pending device cannot |
| Conflicted device | Cannot be sold, allocated or counted as available. Its history stays |

### 7.3 Settlement (`UnitIdentityService::settle`, server)

**When it runs.** For every `(owner, kind, value)` touched in a push: identifiers of inserted, edited or deleted devices (old and new values), and of devices named by pushed movements. It runs after the per-change loop and after `applyStockBatchDeltas()`, inside the outer transaction, in sorted key order. Each key runs in its own savepoint with try/catch: a failure goes to Sentry and never rolls back the push. A daily `inventory-units:settle` sweep retries keys that failed, and sets `verified` on any pending row whose settlement never ran.

```
1. Insert-or-ignore the claim row (owner, kind, value); SELECT … FOR UPDATE.
2. candidates = non-deleted devices in the owner's stores with that value (imei: imei_1 or imei_2),
   excluding pairs resolved as 'distinct_devices' or 'imei_override'.
3. live(u) via a locking SUM of its movements (sharedLock, as A-217). Superseded devices are not live.
4. holder := current holder if live;
     else the candidate whose source_unit_id = current holder (transfer handover);
     else the earliest-registered live candidate (created_at, then id);
     else (nobody live) the latest candidate, kept for history.
5. Every other live candidate with no open conflict on this key: open a conflict (unique open_key makes it idempotent).
6. Auto-resolve as 'superseded' an open conflict whose holder stopped being live because of a movement dated
   before the conflicting registration (the phone left first; the syncs arrived in the other order).
7. Project: a conflicting side with an open conflict → 'conflict'; every other candidate → 'verified'.
   Re-version only the rows that changed.
8. Anomaly hook: if a touched device now has on_hand < 0, open a sold-twice incident (idempotent via open_key) and
   raise the alerts in 6.11. If an open incident's device is back at on_hand ≥ 0, close it, recording the movements.
```

**Lock order.** A push already locks batches in id order at its first movement. Settlement takes claim locks later, in sorted order. Every push therefore takes batch locks before claim locks, so two pushes cannot deadlock.

**Lifecycle scope.** A sold, transferred, written-off or voided registration is not live and does not compete. A phone sold and later traded in registers cleanly as a new row. A phone that moves to a different business never meets this business's claims.

**Conflicts are sticky.** They stay open until someone resolves them, or rule 6 applies.

**Effect of owner decision 1.** A newly registered device can never be sold before verification, so a conflicting registration has normally made no sale. The worst case of revision 2, a duplicate already sold offline, now happens only through old-till quantity sales, which attribution handles.

### 7.4 Worked cases

| Case | Outcome |
|---|---|
| Two branches register the same IMEI offline | Both rows are accepted and both are pending, so neither can be sold. The first to settle becomes verified; the other is conflicted. That branch sees "Under review" |
| Phone sold at A, traded in at B, and B syncs first | B conflicts with A's still-live holder. When A's sale syncs, rule 6 auto-resolves the conflict and B is verified |
| Two tills in one store sell the same verified device offline | Not an identity conflict. The device reads sold twice and the rule 8 alert fires. Fixed with Reassign; both sales stand |
| Transfer, with the destination row arriving first | Rule 4 hands the claim over. The device stays verified throughout |
| Short serial shared by two brands | Conflict. A manager resolves it as `distinct_devices` (7.6) |
| Cloned or grey-market IMEI | Conflict. The only exception route is the owner's audited override (7.6) |
| Identifier edited | Old and new keys both re-settle. The device is pending until the pull |

### 7.5 Reconciliation workflow

The **Device conflicts** screen shows local items offline. Online, it shows the business-wide list from `GET /app/inventory-units/conflicts`.

Normal resolutions:

| Action | How | Permission |
|---|---|---|
| Fix the number | Synced identifier edit | `edit_batch_details` |
| Remove registration | Synced soft delete; only allowed with no movements | `edit_batch_details` |
| Merge (legacy movements on the duplicate) | Attribution pair, then delete | `adjust_stock_counts` |
| Different devices (serial only) | `POST /app/inventory-units/conflicts/{id}/resolve` with a required note | `adjust_stock_counts` (7.6) |

The first three work offline and take effect when the server settles them. "Different devices" is a server decision and needs a connection.

### 7.6 Serial resolution and the IMEI override

- **Serial conflicts: `adjust_stock_counts`** (owner decision 7). This is inventory reconciliation, not a transfer.
  - **Default holders:** admin, manager and **specialist**. `sales_staff` and auditors don't have it.
  - **Specialists:** specialists can therefore resolve serial conflicts, alongside merge, attribution and sold-twice. A store that wants managers only removes `adjust_stock_counts` from the specialist group, which also removes their stock adjustments. That is the consistent outcome: whoever may correct stock may reconcile its identities.
  - **No PIN step-up.** This is the same trust level as a stock adjustment, which needs none. The audit comes from the required note, the resolving user, device and label in the conflict row, and an `activity_logs` row `INVENTORY_UNIT_SERIAL_DISTINCT`.
- **IMEI exceptions (owner decision 3).** There is no "accept as is" in the normal list. A separate **"Record an IMEI exception"** action sits behind the conflict's "More" menu.
  - It explains that an IMEI identifies one device worldwide and that this records two devices sharing one (cloned or grey-market stock).
  - **Who:** the `store_owner` session only, with a fresh PIN confirmation (the `ConfirmDialog requirePin` + `verifyPin()` pattern from `device-danger-zone.tsx`; the server endpoint also checks the acting user is the owner).
  - **What is recorded** (`POST /app/inventory-units/conflicts/{id}/override`):
    - `resolution = 'imei_override'`, a required reason of at least 20 characters, the owner's user id, the device id and label, and the time;
    - `override_snapshot`, with both devices' identifiers, stores, products and movement counts;
    - an `activity_logs` row `INVENTORY_UNIT_IMEI_OVERRIDE`;
    - a notification to managers.
  - **Effect:** both devices become verified, and this key ignores the pair. Both device timelines show "IMEI exception recorded by {owner}" for good.
  - **Not reversible from the UI.** Support can reopen it by clearing the resolution, which sets `open_key` again.

### 7.7 Other push validation

- **`inventory_units` rows:**
  - scoped through `store_id` and the product (`PARENT_KEYS` gets `inventory_units.product_id`);
  - `store_id`, `product_id` and `stock_batch_id` are immutable (`forbidden`);
  - `InventoryUnitGuard` normalises identifiers and refuses a row with none as `invalid`;
  - the server-owned fields are stripped.
- **Movements carrying `inventory_unit_id`:**
  - `isUnitOutsideScope()` refuses another business's device (`forbidden`); an unknown device fails open;
  - a product or batch mismatch, or `|quantity| ≠ 1`, is accepted and reported to Sentry;
  - `unit_attribution` movements need `adjust_stock_counts`.
- **No identifier dedupe.** `findDuplicateInsertConflict()` must not dedupe devices by identifier.
- **Registration.** The table joins `STORE_ID_BACKFILL_TABLES`, `getModelForTable()`, `PullTenantScope` (`whereIn('store_id')`), `CountsSyncedTableRows` / `TableAgreementService`, and the pull list (ungated since 2026-12-23; see section 11).

## 8. Permissions

No new permission keys: a new key needs a catalogue version and an old-bundle shim (`LegacyStockQuantitiesGrant`).

| Action | Permission | `sales_staff` default |
|---|---|---|
| View devices and history; scan; pick a device in a sale | `process_sales` (or any inventory key) | Yes |
| Sell a verified device (online or offline) | `process_sales` | Yes |
| Identify and sell (connection needed) | `process_sales` | Yes |
| Identify a returned device | `process_sales` | Yes |
| Fulfil an online order and allocate devices | `process_sales` (online-order section 8) | Yes |
| Register devices outside a sale | `receive_purchase_orders`, `adjust_stock_counts` or `manage_products` | No |
| Edit an identifier, remove a registration | `edit_batch_details` | No |
| Attribute, reassign, merge; resolve a sold-twice incident | `adjust_stock_counts` | No |
| Transfer devices | `request_stock_transfers` / `approve_stock_transfers` | Request only |
| Set `unit_tracking` | `manage_products` | No |
| Resolve a serial conflict as different devices | `adjust_stock_counts` | No |
| Confirm a typed IMEI or serial at online fulfilment | Owner or `manage_online_store`, PIN on the till, not the packer | No |
| Device alert email setting | `manage_store_settings` | No |
| IMEI exception override | `store_owner` only, with step-up | No |

**Server enforcement: `InventoryUnitWriteGuard`** (the `StockBatchWriteGuard` pattern):
- A device INSERT with `registered_via` of `'pos'` or `'return'` needs `process_sales`; any other source needs a registration key.
- An identifier edit needs `edit_batch_details`. The guard compares against the stored row, so resent INSERTs pass.
- A DELETE needs `edit_batch_details` and is refused `unit_has_history` when the device has movements.
- `unit_attribution` movements need `adjust_stock_counts`.
- The two conflict endpoints check their own rules.
- Refusals use `permission_denied`.
- The `'pos'` route cannot prove a sale took place. That is bounded because the device stays pending until verified, it needs unregistered capacity, and `registered_by` and the audit log record who did it.
- Old clients never write devices, so no shim is needed.

## 9. API and database changes (all three layers must match)

| Layer | Change |
|---|---|
| Client schema | `inventory_units` in `SCHEMA_SQL`, created for existing installs through `schema-migrations.ts` (`tryRun`). `products.unit_tracking` and `stock_movements.inventory_unit_id` in `SYNC_COLUMN_MIGRATIONS`. Indexes in `READ_PATH_INDEXES`. Then `npm run test:schema` |
| Client registries | `STORE_SCOPED_TABLES`, `LOCAL_WIPE_TABLES`, `FORCE_SYNC_TABLES`, `reconcile-identity.ts`, `PUSH_ORDER_RANK` (rank 2), pull ordering |
| Client domain | New `client/lib/db/queries/inventory-units-{register,state,attribution}.ts`, each under 350 lines, plus `identifier-normalise.ts`. Changes to `recordSaleItemStock`, `planOnlineOrderSale`, `recordReturnDisposition`, `transferStock`, `voidPurchaseOrderReceipt`, `submitStockAudit` (`needs_attribution`), and `HIDDEN_MOVEMENT_TYPES` |
| Server migrations | Release 0, migration only (A-225): `inventory_units`, `inventory_unit_identifiers`, `inventory_unit_conflicts` (with `type` and `sale_ids`), `products.unit_tracking`, `stock_movements.inventory_unit_id`, `stores.device_alert_emails` (synced: also in client `schema.ts` and sync). Phase 2: `online_order_unit_allocations` |
| Server code | `InventoryUnit` model; `InventoryUnitGuard`, `InventoryUnitWriteGuard`, `UnitIdentityService` with its sweep command; `isUnitOutsideScope()`; `ProductBehaviourGuard`; the server-owned field strip; registry entries (7.7); `InventoryUnitLookupService` plus `GET …/lookup`, `GET …/conflicts`, `POST …/conflicts/{id}/resolve`, `POST …/conflicts/{id}/override`; snapshot validation of unit movements at `complete` (`picked_by`, `confirmed_by_user_id`); sold-twice incidents, alerts and email (`SoldTwiceNotifier`); reset and purge handling. Phase 2: `UnitAllocationService` plus the allocate endpoint and `allocated_unit_ids` in the online-order list |

Existing response shapes don't change. The online-order list and `complete` gain fields and checks (section 17).

## 10. UI and screens

| Screen | Change | Phase |
|---|---|---|
| Product form | "Track each unit" | 1 |
| Product details | Units tab; Units needing attention | 1 |
| Register devices dialog | Bulk scan, dual IMEI, Luhn warning, capacity, pending → verified status | 1 |
| POS device picker and scan | States and reasons; Identify and sell as a pending cart line (Retry / Remove / Hold), with Pay disabled only for that line | 1 |
| Sold-twice incident panel | Both sales; Reassign / Refund / Record as lost; audit | 1 |
| Settings, notifications | "Device alert emails": Owner (default) / Owner and managers / Off | 1 |
| Receipts and transaction views | IMEI / S/N | 1 |
| Return dialog | Device ticks; identify the returned device | 1 |
| Transfer dialog and requests | Device picker | 1 |
| Count done summary | "Which devices are missing?" | 1 |
| Device conflicts | Normal resolutions; "Record an IMEI exception" behind More | 1 |
| Inventory page | Find IMEI / serial, timeline | 1 |
| Online-order fulfil dialog | Scan-to-pick devices into the plan; typed entry with manager PIN; `unit_unavailable` handling; recovery-dialog warning | 1 |
| Online-order fulfil dialog, POS | Allocation during the claim; POS "being packed" refusal | 2 |
| Receive PO item card | Inline capture | 2 |
| Audit "Check units", adjust-stock picker | — | 2 |

House design rules apply (`.agents/AGENTS.md` §6). Pending devices carry a muted "Waiting for cloud check" chip, conflicted ones an amber "Under review" chip, and unconfirmed ones "Not confirmed at count". Every chip has a tooltip (1000 ms) explaining what will clear it. **Copy rule:** no screen, guide or tip says reservations "prevent" or "stop" double selling. Allocation copy says "being packed" and "held while the order is open", and the guide states the 1.2 limitation. Guides go in `web/lib/guides/inventory-guides.ts` and `pos-guides.ts`, and tips in `did-you-know-tips-catalog.ts`.

## 11. Migration and backward compatibility

- **Opt-in, no backfill**, no repurposed columns.
- **Deploy order:**
  1. a migration-only release, then check `GET /health?schema=1`;
  2. server code;
  3. client.
- **Dependency on online-order R1.** Device Phase 1's fulfilment piece needs R1's claim, `complete` and snapshot. If R1 slips, unit-tracked products are hidden from storefront checkout ("Available in store") until it ships. That is a one-line gate in `StorefrontCheckoutRules`.
- **Old tills:**
  - The table is pulled by every bundle (2026-12-23: the version gate was dropped, since the PWA still reports `0.0.43` and a semver gate withheld the table from new tills too); a bundle without the table skips it, and old clients drop the new columns.
  - Old-client product resends keep `unit_tracking` (add a `ProductPartialUpdateDefaultsTest` case). Old-client movement UPDATEs keep `inventory_unit_id` (add a test).
  - Old-till quantity sales and counts of unit-tracked products end up as `unregistered < 0`, then attribution.
  - Old apps' legacy `/fulfill` of a unit-tracked order has no units, which also leads to attribution.
- **Before switching tracking on**, the product form warns about tills below `INTRODUCED_IN`, using `user_devices`. Not built: dropped with the version gate (DEC-030).

## 12. Implementation phases and estimates

| Phase | Scope | Estimate (one developer, tests included) |
|---|---|---|
| **0** | Migration-only release | 0.5 day plus deploy |
| **1** | Product flag; device sync; verification flow and pending UI; register dialog; POS picker, scan and non-blocking identify-and-sell; receipts; returns; transfers with inherited verification; claims, settlement, conflicts, the serial resolution and the audited override; write guard; attribution with `unconfirmed`; sold-twice incidents, alerts, email setting and resolution; search and history; fulfil picker (scan, or typed with manager PIN) into the snapshot with the `complete` re-check and recovery handling; voids and resets; docs | **≈ 6 weeks** (server identity, sync and endpoints ≈ 8 d; sold-twice incidents and email ≈ 1.5 d; client sync and domain ≈ 7 d; transfers ≈ 3 d; client UI ≈ 8 d; attribution, conflicts and incident UI ≈ 3.5 d; docs ≈ 1 d), plus 20% for review rounds |
| **2** | Allocations under the claim token plus the endpoint; `allocated_unit_ids` in the poll and the POS refusal (≈ 1.5 d of the online-order seam); inline capture on receipt; "Check units"; adjust-stock picker; identifier import and export | ≈ 2.75 weeks |
| **3** | Warranty | ≈ 3 days |

Dependencies:
- Phase 0 comes before everything.
- Online-order R1, including RC-1 store scoping, comes before the Phase 1 fulfilment piece; otherwise the storefront gate in section 11 applies.
- The online-order seam is about 4 days in total, all counted in this project's phases: ≈ 2.5 d in Phase 1 (the picker into the snapshot, unit checks at `complete`, typed-entry confirmation and the per-device pick record) and ≈ 1.5 d in Phase 2 (allocate, poll field, POS refusal).

## 13. Deferred features

| Feature | Decision | Why |
|---|---|---|
| Allocation during the claim, and the POS "being packed" refusal | Phase 2 | Phase 1 is already correct through the `complete` re-check. Allocation adds a visible hold |
| Long-lived reservations visible offline | Not planned (matches online-order D-14) | An offline POS cannot be blocked |
| Inline IMEI capture on receipt, "Check units", adjust-stock picker, identifier import | Phase 2 | Attribution keeps data correct meanwhile |
| Warranty | Phase 3 | Derivable from the sale date |
| Unit condition (UK used) | Not planned; use a product row | Owner decision |
| Generic identifier table | On demand | No third identifier kind has been asked for |
| Selling at zero for unit lines | Not supported | — |
| Selling pending devices offline | Not supported | Owner decision 1 |

## 14. Risks and open questions

Risks:
- **Identify and sell needs a connection.** A shop under the carrier-IP blocks (ACT-013) cannot sell a phone that was never registered. Mitigation: register at intake, which the receipt screen prompts for.
- **The offline allocation gap** (1.2) is inherent. It is detected, alerted and resolved through 6.11, never silently.
- **Email noise** from sold-twice incidents: one email per incident, a daily summary past 10, and the owner can switch it off.
- **A recovery snapshot naming devices that changed** creates sold-twice records by design. The dialog warns first.
- **Settlement failures** are isolated and swept. Devices stay pending, which is the safe state.
- **Rule 6 trusts device `movement_date`.** A bad clock can keep a conflict open (safe) or, rarely, close a real one.
- **Unconfirmed devices** reduce online availability until someone attributes the shortfall.
- **Scope.** About 6 plus 2.75 weeks for a one-branch pilot. Confirm commitment.

Open questions:
1. Should "Record as lost" for a sold-twice incident also need the owner's PIN, given it writes a stock loss? Proposed: no, the same trust as a loss adjustment.
2. Should the typed-entry confirmer be barred from being the packer (proposed), or does that make one-person shifts impossible? If so, allow the owner to confirm their own entry, with the log noting it.

Closed in revision 4: serial resolution permission (C7: `adjust_stock_counts`); the 20 s wait (C8: maximum timeout, non-blocking); fulfilment picking (C9: scan preferred, typed with manager confirmation); sold-twice notification (C10: in-app plus email, configurable, default on for the owner); branch scope (C1: one pilot branch).

Closed in revision 3:
- Verification before sale (owner decision 1).
- Who resolves serials (decision 2, permission chosen above).
- The IMEI exception (decision 3).
- Counts with discrepancies (decision 4).
- Branch count and transfers (decision 5).
- The reservation lease (online-order D-21).

## 15. Decision log

| Item | Decision | Reason |
|---|---|---|
| Original: `phone_gadget_store` | Rejected; reuse `electronics` | It already exists, and behaviour hangs off the product flag |
| Original: barcode as a tracking mode | Rejected; barcode stays a model-level lookup | It is shared by every device of a model |
| Original: tracking per variant | Rejected; per product row | Variants are product rows |
| Alternatives A / B / C | B chosen | Section 4.1 |
| Dual SIM as one unit | Accepted | — |
| Intake without IMEI | Accepted | — |
| Sales staff selling without inventory rights | Accepted, with no new key | Catalogue versioning and the risk of old bundles stripping a new key |
| Quantity counts plus attribution | Accepted | — |
| UK used as a product row | Accepted | — |
| Luhn failure as a warning | Accepted | — |
| Rev 1: no server uniqueness | Withdrawn (rev 2) | The owner requires server validation |
| `active_identifier_key` partial unique on devices | Rejected | Section 7.1 |
| Quarantine state, separate conflicts table, uniqueness per business, lifecycle scope | Accepted (rev 2) | Section 7 |
| Rev 1: transfers deferred | Reversed; Phase 1 (rev 2, kept in rev 3) | Section 6.4 |
| Rev 2: unverified devices sellable offline | **Reversed by owner decision 1** | Verified devices sell offline; new ones wait for the server check. Consequence accepted: Identify and sell needs a connection |
| Transfer destination rows must be re-verified | **Rejected (pushback on a literal reading of decision 1)** | The device is the same verified one continuing, not a new registration. Making it wait would stop sales of transferred phones at an offline branch for no integrity gain. The server confirms through the handover, and a conflict still wins |
| Serial conflicts by managers (decision 2) | Rev 3: `approve_stock_transfers`. **Superseded by C7** | — |
| Serial conflicts under `adjust_stock_counts` (C7) | Accepted | It is inventory reconciliation. Knock-on: specialists hold it by default; no PIN step-up, same trust as adjustments; audited by note, user, device and activity log |
| One confirmed pilot branch (C1) | Accepted; multi-branch stays in the architecture; transfers stay Phase 1 | A second branch would corrupt history from its first day without unit transfers, and they are cheap (6.4) |
| 20 s identify-and-sell wait (C8) | Accepted as a maximum timeout: a pending cart line, only Pay disabled, Retry / Remove / Hold | The till stays usable during the check |
| Scan preferred, typed with manager confirmation (C9) | Accepted: `picked_by` = `scan` \| `typed` (manager PIN, `confirmed_by_user_id`, activity log) \| `list` | `typed` is not proof of presence, so D-26's `unconfirmed` exception stays scan-only |
| Sold-twice alerts (C10) | Accepted: in-app for the owner and `adjust_stock_counts` holders; email via `stores.device_alert_emails`, default owner only | Limits noise; one email per incident |
| Sold-twice resolution workflow | Accepted: server incident, three options, audited, auto-closes when `on_hand ≥ 0` | It is how 1.2 is resolved |
| Connectivity principle (A) | Applied (1.1). Identify and sell is an owner-sanctioned exception; the two conflict resolutions are server decisions | The principle text should name these (section 17) |
| "Reservations prevent double selling" in copy | Rejected (B) | Not true offline. Copy rule in section 10 |
| No casual IMEI accept (decision 3) | Accepted: removed from normal resolutions; an owner-only, step-up, audited override, reason required, snapshot kept | — |
| Count discrepancies may remain (decision 4) | Accepted: `needs_attribution` movement status, plus the derived `unconfirmed` availability. Rev 2's next-count block withdrawn | — |
| Unconfirmed devices fully unsellable | **Rejected (pushback)** | Scanning a device proves it is present. Blocking the phone in hand only moves the sale off the books. Unconfirmed devices are excluded from the list, online availability, allocation and count expectations |
| Rev 2: reservation columns on `inventory_units` | **Withdrawn** | They conflicted with online-order section 9. Allocations are now server-only under the claim token |
| Reservation lease | 5-minute renewable lease, renewed every 60 s, 30-minute cap (online-order D-21; decision 5) | — |
| Allocation validated only at `complete` | Phase 1 only | Correct, but no visible hold. Phase 2 adds allocate plus the poll field |
| Scan required to pick at fulfilment | Refined by C9 | Scan is preferred; typed entry is allowed with manager confirmation |
| Recovery re-planning when a device changed state | Rejected | Online-order rule: recovery applies the committed plan. Changed devices become sold-twice records with a warning first |
| Stored unit stock status | Rejected | It would be last-writer-wins. `identity_status` is identity only and server-authored |
| Server refusing sales of conflicted or allocated devices | Rejected | Money is already taken offline. Accept, then reconcile |

## 16. Docs the implementation must update

- **State machines.** `docs/state-machines/`:
  - `01` (unit lines, verification gate);
  - `02` (units, `unit_attribution`, `needs_attribution`, `unconfirmed`);
  - `03` (new table, server-owned columns, settlement after the loop);
  - `04` (receipt voids);
  - `07` (count discrepancies);
  - `12` (allocations under the claim, the `complete` re-check).
- **`laravel-server/AGENTS.md`:**
  - "Sync engine (server side)";
  - "Menu-item product flags";
  - "Stock batch deltas are store-scoped";
  - "Every pulled table soft-deletes";
  - a new "Device identity claims" section;
  - "Store types".
- **`client/AGENTS.md`:**
  - "Database & sync architecture";
  - "Barcode Scanning on the POS";
  - "Online storefront orders";
  - a new unit-sales section.
- **Other docs:**
  - `docs/DEVICE_TABLE_AGREEMENT.md`;
  - `docs/STOCK_LOSS_METRIC.md`;
  - `docs/project-knowledge/decision-log.md`;
  - `customer-insights.md`;
  - `docs/FEATURE_LIST.md` and `docs/SYSTEM_FEATURES_DOCUMENTATION.md`;
  - guides and tips.

**Pharmacy interactions:**
- FEFO and expiry are unaffected for products with `unit_tracking = NULL`. Unit lines skip FEFO.
- NAFDAC and GTIN handling (DEC-018) is untouched.
- Prescriptions are untouched.
- Forced `track_stock = true` is compatible with unit tracking.

## 17. Changes the online-order design needs (not edited here)

1. **Allocate endpoint** (Phase 2). Section 9 says allocations are "validated only inside claim, renew, complete and release", but no endpoint writes them. Add `POST …/{id}/claim/allocate {claim_token, units[]}`, which replaces the allocation set and checks each device under the order lock plus a lock on each unit. Alternatively, let `renew` carry the set, though a separate endpoint keeps renew trivial.
2. **`allocated_unit_ids`** per order with a live claim, in `GET /app/online-orders`, so online tills can refuse those devices at the POS. This is display data, in line with section 9's "what a till knows".
3. **Snapshot validation at `complete` (5.3).**
   - For unit-tracked lines, the unit movements must equal the line quantity and match the live allocations (Phase 2), or pass the per-device check (Phase 1).
   - Every `inventory_unit_id` must be in the order's store and match the line's product.
   - Add the 409 reason `unit_unavailable`, naming the device.
   - Add the device checks to the order in which section 5.4 runs `complete`'s checks: after the token checks, before writing.
4. **Section 9 wording.** "Don't add a stored unit status" should say it means reservation or stock status. The server-owned `identity_status` is an identity verification result and is required.
5. **Section 9 events.** `completed` should require `identity_status = 'verified'` and `on_hand = 1`, and not `unconfirmed` unless the snapshot marks the device `picked_by: "scan"` (applied as online-order D-26, matching `sellable_by_scan` in 4.4). A Phase 2 allocation picked from a list stays refused when `unconfirmed`.
6. **Recovery (5.6).** Refuse with 422 when a snapshot names an `inventory_unit_id` missing on the recovering till after the pull, as for batches. Show the "devices changed since fulfilment" warning before applying.
7. **Phase table (section 11).** The fulfil-dialog device picker and the unit movements in the snapshot move to **device Phase 1** (about 1.5 days of a ~3-day seam, included in the Phase 1 estimate). Allocations, the allocate endpoint, the poll field and the POS refusal stay with device Phase 2 (about 1.5 days, now added to Phase 2).

**Status:** the online-order design applied items 1 to 7, with item 5 as amended above (its D-26).

**New in revision 4 (not yet applied there):**
8. **`picked_by` values** become `"scan"` \| `"typed"` \| `"list"`. A `"typed"` entry carries `confirmed_by_user_id`. `complete` refuses `"typed"` without a confirmer, or with the packer as confirmer, with 422. It accepts a confirmer only if they are the owner or hold `manage_online_store` and belong to the store. It writes `ONLINE_ORDER_DEVICE_TYPED_ENTRY`. D-26's `unconfirmed` exception stays **scan only**.
9. **Snapshot device record.** Per device: `inventory_unit_id`, `picked_by`, `confirmed_by_user_id`, and the identifiers as committed. This is for audit and reprint only, and is never applied to `inventory_units`. Snapshot validation should accept it, and count it in the 256 KB cap.
10. **The allocation idempotency matrix** (6.8.1) should be mirrored, or referenced, in its section 9. That includes the `complete`-versus-POS-push race already listed as a seam risk.
11. **Storefront availability** for unit-tracked products: the formula in 6.8.3. It builds on 4A and R-1, and adds device exclusion for unrecorded fulfilled snapshots.
14. **"Held elsewhere" at `complete` and allocate** must also exclude devices named in another fulfilled order's snapshot while `sale_recorded_at IS NULL`. Otherwise a device fulfilled online but not yet synced can be fulfilled again. This is the device-level version of its R-1.
12. **Copy:** no "prevents double selling" wording in the fulfil dialog, the guides or the tips.
13. **The connectivity principle text** (repo docs, maintained by the coordinator) should list two further classes besides storefront-dependent work:
    - the owner-sanctioned "new device needs server verification before sale" exception;
    - server-decided reconciliations (serial "different devices", the IMEI override). These disable themselves offline and are never queued as done.

**Seam risks the online-order design recorded:**
- **Sync upload does not lock device rows.** A POS sale pushed at the same moment as `complete` can pass the `complete` re-check. Only the `sold_twice` detection (7.3 rule 8) catches it afterwards. The outcome is the same as the offline case in 6.8: both sales stand, managers are alerted, and someone reassigns.
- **The server-side `unconfirmed` check needs a cheap query** for unattributed shortfall per product and store: `stock_movements` with `status = 'needs_attribution'` for that product and store. Index `(product_id, status)` or reuse the store and product indexes. Keep it to one query per `complete` or allocate, not one per device.

## Final recommendation

**Scope:**
- Phase 0 and Phase 1: devices as an identity layer over the unchanged ledger.
- Server identity claims per business, with sticky, quarantined conflicts.
- Server verification before a new device can be sold, while verified devices sell offline.
- Unit-aware returns and transfers, the latter with inherited verification.
- Attribution, with an `unconfirmed` availability state so counts can finish with discrepancies.
- An owner-only, audited IMEI override.
- Online fulfilment that puts the scanned (or manager-confirmed typed) device in the snapshot, re-checked at `complete`.
- Sold-twice detection, alerts and an audited resolution workflow, the stated answer to the offline-reservation limitation (1.2).

Phase 2 adds allocations under the claim token, plus the operational pickers.

**Dependencies:** the migration-only release; online-order R1 (claim, `complete`, snapshot, store scoping); the section 17 changes to the online-order design before Phase 2.

**Estimate:** Phase 1 ≈ 6 weeks, Phase 2 ≈ 2.75 weeks, Phase 3 ≈ 3 days, one developer, tests included.
