# State Machine 04: Purchase Orders & Stock Receiving Lifecycle

> Verified against code: `2026-12-01`

## 1. Domain Context & Entities
Procurement handles vendor purchasing, multi-till draft editing with optimistic locking, incremental or full delivery receipt into `stock_batches`, receipt voiding, short-closing partially received orders, catalog repricing, and supplier payables.

Key entities:
- **Purchase Orders & Lines**: `purchase_orders`, `purchase_order_items` ([`procurement.ts`](file:///Users/admin/Documents/Projects/DumosRx/client/lib/db/procurement.ts), client SQLite `po_id` / server `purchase_order_id`)
- **Multi-Till Drafts & Locks**: [`procurement-draft.ts`](file:///Users/admin/Documents/Projects/DumosRx/client/lib/db/procurement-draft.ts), [`procurement-recovered-copy.ts`](file:///Users/admin/Documents/Projects/DumosRx/client/lib/db/procurement-recovered-copy.ts), [`PurchaseOrderLockFence.php`](file:///Users/admin/Documents/Projects/DumosRx/laravel-server/app/Services/Sync/PurchaseOrderLockFence.php)
- **Receiving, Short-Close & Reversal**: [`procurement-receiving.ts`](file:///Users/admin/Documents/Projects/DumosRx/client/lib/db/procurement-receiving.ts), [`procurement-close.ts`](file:///Users/admin/Documents/Projects/DumosRx/client/lib/db/procurement-close.ts), [`procurement-void-receipt.ts`](file:///Users/admin/Documents/Projects/DumosRx/client/lib/db/procurement-void-receipt.ts)
- **Generated Stock**: `stock_batches`, `stock_movements` (`'purchase'` inbound, `'adjustment'` with `reference_type = 'purchase_order_reversal'` on void)

---

## 2. Governing State Fields & Enums

### Order Status & Editability
- `purchase_orders.status` (`PURCHASE_ORDER_STATUSES`):
  - `'pending'`: Editable draft; no inventory impact.
  - `'sent'`: Dispatched to supplier; editable and receivable.
  - `'partially_received'`: Some units received into `stock_batches`; still receivable (`isReceivablePurchaseOrderStatus`), or can be closed short.
  - `'received'`: All ordered quantities fulfilled; immutable receipt state unless a receipt batch is voided.
  - `'closed'`: Closed short from `'partially_received'`; `total_amount` re-priced to received value; further receiving blocked.
- `purchase_orders.type`: `'standard'` vs `'immediate'` (`ORDER_TYPE_WRITTEN_FOR_OLD_TILLS`).
- **Draft Lock Columns** (`purchase_orders`, migration `2026_11_19_000001`): `editing_device_id`, `editing_device_label`, `editing_user_id`, `editing_at` (`FRESH_MINUTES = 10` on server; clamped to server UTC clock).

### Payment Status
- `purchase_orders.payment_status`: `'unpaid'` | `'partially_paid'` | `'paid'`, derived from `amount_paid` vs `total_amount` (`derivePaymentStatus` / `Paid in full` helper).

---

## 3. State Transition Diagram

```mermaid
stateDiagram-v2
    [*] --> Pending: Create draft (saveDraftOrder)
    Pending --> Sent: Supplier assigned / dispatched
    Pending --> Received: Immediate Purchase (atomic PO + batches + movements)

    Sent --> PartiallyReceived: Partial delivery received
    Pending --> PartiallyReceived: Partial delivery received
    PartiallyReceived --> PartiallyReceived: Next partial receipt
    PartiallyReceived --> Received: All lines fulfilled
    PartiallyReceived --> Closed: closePurchaseOrderShort() (re-priced to received)

    PartiallyReceived --> Sent: Void only receipt (if unsold & no backorder settlement)
    PartiallyReceived --> Pending: Void only receipt (no supplier)
    Received --> PartiallyReceived: Void one batch receipt

    state "Multi-Till Draft Lock Fence" as Lock {
        Unlocked --> Locked: Device opens editable draft (editing_device_id set)
        Locked --> Unlocked: Device exits / releases or 10-min lease stales
        Locked --> RecoveredCopy: Contested push rejected (draft_locked / version_conflict)
    }
```

---

## 4. Transition Triggers & Code Paths

1. **Draft Editing & Lock Fence (`saveDraftOrder` + `PurchaseOrderLockFence`)**:
   - The unified order screen saves via `saveDraftOrder` (`procurement-draft.ts`) and maintains `editing_device_id` + `editing_at` heartbeat while open, releasing on exit and pruning empty drafts (`procurement-empty-drafts.ts`).
   - On sync push, [`PurchaseOrderLockFence::refuses()`](file:///Users/admin/Documents/Projects/DumosRx/laravel-server/app/Services/Sync/PurchaseOrderLockFence.php#L41-L64) blocks `purchase_order_items` mutations (except receiving `quantity_received` updates and `DELETE`) if another device holds an `editing_at` lock within `10` minutes (`reason: 'draft_locked'`).
   - When the client push handler sees `draft_locked`, `version_conflict`, or `stale_timestamp` on a `'pending'`/`'sent'` order, [`preserveRejectedOrderEdits()`](file:///Users/admin/Documents/Projects/DumosRx/client/lib/db/procurement-recovered-copy.ts#L77-L84) clones the rejected local work into a new `'pending'` recovered copy draft so edits are never lost.
2. **Receiving (`procurement-receiving.ts`)**:
   - Requires `isReceivablePurchaseOrderStatus(status)` (`pending`, `sent`, `partially_received`).
   - Increments `purchase_order_items.quantity_received`, inserts deterministic `stock_batches` + positive `'purchase'` `stock_movements` (`reference_type = 'purchase_order'`), optionally updates `products.selling_price` (`reprice`), and settles pending backorders. Transitions order to `'partially_received'` or `'received'`.
3. **Close Short (`closePurchaseOrderShort()` in `procurement-close.ts`)**:
   - Guarded to `status === 'partially_received'`. Recomputes `receivedTotal`, sets `status = 'closed'`, updates `total_amount = receivedTotal`, preserves `amount_paid`, and re-derives `payment_status` via `derivePaymentStatus(amountPaid, receivedTotal)`.
4. **Void Receipt (`voidPurchaseOrderReceipt()` in `procurement-void-receipt.ts`)**:
   - Blocked (`ReceiptBlock`) if already voided (`'already_voided'`), if batch settled backorders (`'settled_backorders'`), or if `batch_quantity < received_units` (`'partly_sold'`).
   - Otherwise writes an idempotent negative `'adjustment'` movement (`id = deterministicId("po_receipt_reversal", batchId)`, `reference_type = 'purchase_order_reversal'`), decrements `purchase_order_items.quantity_received`, and resets `purchase_orders.status` (`'partially_received'`, `'sent'`, or `'pending'`).

---

## 5. Invariants & Illegal States
- **Invariant 1 (No Unlinked Inbound Movements):** Every positive `'purchase'` `stock_movements` row from procurement references a valid `purchase_orders.id`.
- **Invariant 2 (Closed-Short Finality):** A `'closed'` PO is excluded from `isReceivablePurchaseOrderStatus` and cannot receive more units.
- **Invariant 3 (Safe Reversal Only):** Receipt voiding is forbidden once any unit from that batch has been sold (`batch_quantity < units`) or allocated to settle a backorder.
- **Invariant 4 (No Silent Lock Loss):** Refused edits from a contested till must become a local recovered draft copy rather than being discarded.

---

## 6. Known Traps & Caveats
1. **Stale Received Quantity Gap (`A-406`):** Check `docs/KNOWN_BUGS.md#A-406` for edge cases around stale quantity reads when voiding a receipt.
2. **Client vs. Server Foreign Key Name:** Client SQLite `purchase_order_items` uses `po_id`, whereas Laravel MySQL uses `purchase_order_id` (`SyncController` translates).

---

## 7. Diagnostic Queries (Client SQLite / Server MySQL)

```sql
-- Server MySQL (use purchase_order_id): POs marked 'received' with unfulfilled lines
SELECT po.id, po.status, SUM(poi.quantity_ordered) AS ordered, SUM(poi.quantity_received) AS received
FROM purchase_orders po
JOIN purchase_order_items poi ON poi.purchase_order_id = po.id
WHERE po.status = 'received' AND po.deleted_at IS NULL
GROUP BY po.id
HAVING received < ordered;

-- Server MySQL: POs still in 'pending' that already have purchase movements
SELECT po.id, po.status, sm.id AS movement_id, sm.quantity
FROM purchase_orders po
JOIN stock_movements sm ON sm.reference_id = po.id AND sm.reference_type = 'purchase_order'
WHERE po.status = 'pending' AND sm.deleted_at IS NULL;
```
