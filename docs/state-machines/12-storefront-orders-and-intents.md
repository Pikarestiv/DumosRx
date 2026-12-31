# State Machine 12: Storefront Entitlements, Orders & Payment Intents

> Verified against code: `2026-12-23`

## 1. Domain Context & Entities
Public storefronts (`web/app/s/[store_slug]`) let customers browse catalogs, view branches, upload prescriptions, book services (Enterprise), and place orders via WhatsApp, pickup/pay-on-delivery, bank transfer, or Paystack/Flutterwave. Capabilities are computed dynamically from the store owner's subscription plan at read time (`StorefrontEntitlements`).

Key entities:
- **Storefront Config & Trimmed Cache**: `storefronts` (`applied_plan`, `owner_opted_in_at`, `opted_in_by`), `storefront_trimmed_listings` ([`Storefront.php`](file:///Users/admin/Documents/Projects/DumosRx/laravel-server/app/Models/Storefront.php))
- **Entitlements & Trimming**: [`storefront_entitlements.php`](file:///Users/admin/Documents/Projects/DumosRx/laravel-server/config/storefront_entitlements.php), [`StorefrontEntitlements.php`](file:///Users/admin/Documents/Projects/DumosRx/laravel-server/app/Services/Storefront/StorefrontEntitlements.php), [`StorefrontListingCap.php`](file:///Users/admin/Documents/Projects/DumosRx/laravel-server/app/Services/Storefront/StorefrontListingCap.php), [`StorefrontListingTrimmer.php`](file:///Users/admin/Documents/Projects/DumosRx/laravel-server/app/Services/Storefront/StorefrontListingTrimmer.php), [`StorefrontPlanWatcher.php`](file:///Users/admin/Documents/Projects/DumosRx/laravel-server/app/Services/Storefront/StorefrontPlanWatcher.php)
- **Payment Intents & Orders**: `storefront_payment_intents`, `online_orders`, `online_order_items` (`parent_line_id` links child add-on order lines to parent dish lines; `StorefrontAddonPricer` validates `product_addons` links and prices `addons[].per_unit_quantity` server-side) ([`StorefrontController.php`](file:///Users/admin/Documents/Projects/DumosRx/laravel-server/app/Http/Controllers/Api/Public/StorefrontController.php), [`StorefrontCheckoutService.php`](file:///Users/admin/Documents/Projects/DumosRx/laravel-server/app/Services/Storefront/StorefrontCheckoutService.php), [`StorefrontPaymentService.php`](file:///Users/admin/Documents/Projects/DumosRx/laravel-server/app/Services/Storefront/StorefrontPaymentService.php))

---

## 2. Governing State Fields & Enums

### Storefront Plan Entitlements (`config/storefront_entitlements.php`)
- **`free`**: `storefront_enabled = false`.
- **`starter`**: Opt-in (`owner_opted_in_at` via owner `/app/storefront/opt-in` or admin enable), `max_online_products = 50`, `checkout_whatsapp = true`, `checkout_pay_on_delivery = true`, `services_on_storefront = true` (2026-12-05, DEC-009), 1 store-type preset, scheduled daily rebuild (`03:00` `Africa/Lagos`), auto-relists trimmed items on upgrade (`relist_trimmed_on_upgrade_plans`).
- **`pro`**: `max_online_products = 300`, curated presets (`storefront.pro_allowed_presets` or fallback), adds `checkout_transfer_mobile_money`, keeps `services_on_storefront`, scheduled daily rebuild, trims excess `show_online` items without auto-relist tracking.
- **`enterprise`**: `max_online_products = null` (unlimited), all presets + custom accent colour, Paystack/Flutterwave online payments, visitor language switch, `rebuild_mode = 'on_demand'`, `remove_powered_by_badge`.

### Payment Intent Verification (`storefront_payment_intents`)
- `status`: `'pending'` | `'paid'` | `'consumed'` | `'refunded'` | `'abandoned'` (`CLAIMABLE_STATUSES` covers claimable pre-consumed states).
- `items`: Canonical JSON snapshot of cart lines (supports both `product_id` and `service_id`).

### Online Orders (`online_orders`)
- `fulfilment_method`: `'pickup'` | `'delivery'` (gated by `storefront->delivery_available`).
- `payment_method`: `'in_store'` | `'transfer'` | `'paystack'` (gated by `StorefrontEntitlements::checkoutRefusal` + `storefront->pay_on_delivery`).
- Transfer text: the public payload and the order lookup (transfer orders only) read `storefronts.payment_instructions` live, not from the order. Since 2026-12-29 a super admin may save it as `transfer_bank_name`, `transfer_account_number`, `transfer_account_name` and `transfer_note`, which the server composes into `payment_instructions` (`StorefrontTransferDetails`); sending a different `payment_instructions` alone clears those fields (the same text resent keeps them). See laravel-server/AGENTS.md, "Transfer details as fields".
- `payment_status`: `'pending'` | `'paid'` | `'failed'` | `'refunded'`.
- `order_status`: `'pending'` | `'packed'` | `'fulfilled'` | `'cancelled'`. `packed` is never stored; it is only the display mask an app without `X-App-Version` sees for a live claim.
- Claim (orthogonal to `order_status`): `claim_token`, `claimed_at`, `claim_expires_at`, `claimed_by_user_id`, `claimed_device_id`/`_label`. Live iff `claim_token IS NOT NULL AND claim_expires_at >= now()`, computed on read.
- Fulfilment: `fulfilment_sale_id` (minted on first claim, never changed), `fulfilment_snapshot`, `fulfilled_at`/`_by_user_id`/`_device_id`/`_device_label`/`_claim_token`, `sale_recorded_at` (stamped by `Sale::created`), `recovered_*`, `orphan_notified_at`. `sale_state` is derived: `awaiting` (< 10 min), `orphaned`, `recorded`, `none`.
- `online_order_unit_allocations` (server-only): devices held for an order under its claim token; counted only while the order is pending, the token matches and the lease is live.
- `online_order_duplicate_sales` (server-only): second `ONL-` sales refused at push and their refused child ids.

---

## 3. State Transition Diagram

```mermaid
stateDiagram-v2
    [*] --> StorefrontGated: Request resolves branch + StorefrontEntitlements
    StorefrontGated --> StoreUnavailable: !online_store_enabled or !storefront_enabled or suspended

    [*] --> DirectOrder: payment_method = in_store or transfer
    DirectOrder --> OrderPending: Stock reserved & online_order created (payment_status = pending)

    [*] --> IntentMinted: payment_method = paystack (items JSON snapshot stored)
    IntentMinted --> GatewayPending: Redirect to Paystack
    GatewayPending --> IntentAbandoned: Customer abandons checkout
    GatewayPending --> IntentPaid: Webhook / API verification succeeds
    IntentPaid --> IntentConsumed: placeOrder() locks Store + Intent -> creates online_order (paid)
    IntentPaid --> IntentRefunded: Stock exhausted / item unavailable -> refundUnfulfillableCheckout()

    state "Fulfillment (online_orders)" as Fulfillment {
        OrderPending --> OrderPending: claim / renew / release / lapse / takeover (claim fields only)
        OrderPending --> OrderFulfilled: complete(live token + valid snapshot) | legacy /fulfill (no live claim)
        OrderPending --> OrderCancelled: cancel (void_refund_sales, no foreign live claim) | expiry command (skips live claims)
        OrderFulfilled --> SaleRecorded: till pushes sales row (sale_recorded_at)
        OrderFulfilled --> SaleOrphaned: 10 min with no sale (alert only)
        SaleOrphaned --> SaleRecorded: original till resumes or a manager recovers
    }
```

---

## 4. Transition Triggers & Code Paths

1. **Plan Entitlement & Listing Cap Enforcement**:
   - Public reads go through `StorefrontController::publishedBranch()`, enforcing `online_store_enabled`, not suspended, and `$entitlements['storefront_enabled']` (including `hasOwnerOptedIn()` on opt-in plans).
   - `StorefrontPlanWatcher::reconcile()` (on `storefront:rebuild-if-dirty`, every 15 min) detects `storefronts.applied_plan !== effectivePlan`, trims excess `show_online` rows via `StorefrontListingTrimmer::trimToCap()` (keeping top best sellers from the last window and bumping `SyncRowStamp`), and relists `storefront_trimmed_listings` on upgrade when allowed (`starter`).
   - `SyncController::push` checks `StorefrontListingCap::withholdsListing()` so tills cannot turn `show_online` on past a store's cap.
2. **Cart Pricing, Linked Add-Ons & Service Booking (`StorefrontCheckoutService::priceCart` + `StorefrontAddonPricer`)**:
   - Validates all root `product_id` items against `catalogService->storeProducts($store)` (rejecting standalone `is_addon = true` products via `AddonNotAllowedException`), validates linked `addons[].product_id` entries via `product_addons` (allowing `show_online = false` add-ons when linked, computing absolute qty as `per_unit_quantity * parent_quantity`, pricing from `price_override ?? addon.selling_price`), and validates `service_id` items via `bookableServices()`.
   - Runs check #1 of `is_available` for both parent dishes and chosen add-ons: `is_available === false` fails availability (`Temporarily unavailable`), while untracked items (`track_stock === false`) bypass stock-quantity limits as long as they remain available.
   - `availableQuantity()` subtracts `pending` `online_order_items` quantities (including child add-on rows) from `stock_batches.quantity` for tracked items, and aggregates demanded units across repeated parent/add-on appearances in the same cart.
3. **Paystack Verification & Auto-Refund (`placeOrder` + `StorefrontPaymentService`)**:
   - Inside `DB::transaction`, `placeOrder()` locks `Store` (`lockForUpdate`), re-runs `checkAvailability()` (check #2 of both `is_available` and tracked stock), locks `StorefrontPaymentIntent`, marks intent `'consumed'` with `online_order_id` and `consumed_at`, creates `online_orders` + `items`, notifies store staff, and dispatches `StorefrontOrderNotifier`.
   - If stock runs out, a product is marked unavailable (`is_available = false`), or a product disappears between payment and `placeOrder()`, `refundUnfulfillableCheckout()` verifies transaction ownership + cart fingerprint and automatically issues a gateway refund, marking intent `'refunded'`.

4. **Server-first fulfilment (`OnlineOrderFulfilmentController`, 2026-12-23)**: the till claims, plans the sale locally without writing, sends `complete` with the snapshot, and writes the server's copy only after a 200. Recovery hands the same snapshot to the original till (`resume`) or a manager (`recover`). See `laravel-server/AGENTS.md`, "Online-order claims, snapshots and the duplicate guard".
5. **Reservation (`availableQuantity`)**: unexpired, active batches of the branch (or with no store, A-473), minus `pending` lines and `fulfilled` lines whose sale has not reached the cloud within 24 h of `fulfilled_at` (A-471).

---

## 5. Invariants & Illegal States
- **Invariant 1 (Reference Replay Immunity):** A Paystack reference can transition into `'consumed'` / `online_orders` at most once (`PaymentReferenceAlreadyUsedException` / unique constraint).
- **Invariant 2 (Cart Snapshot Integrity):** Paid intent items must match the submitted cart fingerprint; tampered carts fail verification.
- **Invariant 3 (Plan Feature Isolation):** Public endpoints derive active checkout methods, services visibility, theme presets, and badge visibility from `StorefrontEntitlements` at read/checkout time—no silent tier bypasses.
- **Invariant 4 (Subscription Isolation):** Storefront payments use `storefront_payment_intents`, never `payment_transactions`.
- **Invariant 5 (One live claim):** the token column holds one value and every mutating call compares it under the row lock; a dead token never revives.
- **Invariant 6 (One way to fulfil):** `fulfilled` is reached only through `complete` with the live token, or legacy `/fulfill` with no live claim.
- **Invariant 8 (Holds follow the claim):** a device held for an online order is held only by the live claim; no stored reservation state exists and no cleanup job is needed. Holds reduce double selling but cannot stop an offline till: a held device sold at the till opens a reservation incident and both sales stand.
- **Invariant 7 (One sale per order):** the cloud keeps one `ONL-{order}` sale; a second is refused with all its children at push (`online_order_duplicate`).

---

## 6. Known Traps & Caveats
1. **Webhook vs Redirect Race:** `verifyPaystackPayment()` falls back to gateway API verification if the webhook hasn't updated the intent before redirect callback returns.
2. **Double Depletion on In-Store Settlement:** Ringing up a paid/pending online order separately at the POS without linking the online order deducts stock twice. Not detectable; the POS Online Orders button makes the right path obvious.
3. **Old-app phantom:** an old app writes its local sale before calling `/fulfill`, so a refused duplicate stays in that till's SQLite until a manager removes it there (POS banner, `repairPhantomSale`). Duplicates from before 2026-12-23 may already be in the cloud (KNOWN_BUGS).

---

## 7. Diagnostic Queries (MySQL)

```sql
-- Consumed payment intents without a linked online order
SELECT id, reference, amount, status, consumed_at, online_order_id
FROM storefront_payment_intents
WHERE status = 'consumed' AND online_order_id IS NULL;

-- Paystack orders marked paid without a matching consumed intent
SELECT oo.id, oo.total_amount, oo.paystack_reference, oo.payment_status
FROM online_orders oo
LEFT JOIN storefront_payment_intents spi ON spi.reference = oo.paystack_reference
WHERE oo.payment_method = 'paystack'
  AND oo.payment_status = 'paid'
  AND (spi.id IS NULL OR spi.status != 'consumed');
```
