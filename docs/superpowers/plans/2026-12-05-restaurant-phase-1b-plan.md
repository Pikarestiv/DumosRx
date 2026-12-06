# Restaurant Phase 1B (Linked Add-Ons, Cart Line Identity & Partial Returns) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enable restaurant stores to mark items as add-ons (`products.is_addon = 1`), link add-ons per dish/size with optional price overrides (`product_addons`), pick add-ons on both the till and the online storefront, store parent/child relationships on `online_order_items` and `sale_items` (`parent_line_id`), support exact partial returns (`return_items.sale_item_id`) with deterministic refund/tax/discount/loyalty math, and block standalone add-on sales across all entry paths.

**Architecture:** A new synced `product_addons` link table joins parent dishes (`parent_product_id`) to add-on items (`addon_product_id`) with an optional `price_override` and `sort_order`. Both POS (`use-pos-cart-store.ts`) and storefront (`web/lib/store/use-cart-store.ts`) use unique per-instance cart line IDs so identical dishes configured with different add-ons remain distinct cart instances without breaking repricing, held carts, or spot sourcing. On storefront checkout, customers submit `per_unit_quantity` per add-on and the server computes the authoritative absolute child quantity (`per_unit_quantity * parent_quantity`) and unit price (`price_override ?? selling_price`). On checkout/sale, parent rows persist before children so `online_order_items.parent_line_id` and `sale_items.parent_line_id` point to real parent UUIDs while keeping every row flat and self-contained (`unit_price`, `quantity`, `total_price`) for reports and compatibility. `return_items.sale_item_id` disambiguates partial returns across multiple parents sharing the same add-on `product_id`.

**Tech Stack:** Laravel 11 (PHPUnit, sqlite `:memory:` tests, PHPStan, Pint), Next.js/Tauri client (sql.js, Vitest, Playwright), Next.js web storefront (Vitest).

**Spec:** `docs/superpowers/specs/2026-12-05-restaurant-menu-items-design.md` (approved 2026-12-05, sections 4, 5, 6.6, 7, 8, 9). Phase 1A (`e2ecdbdd` on `dev`) is shipped; **Phase 2** (`docs/superpowers/plans/2026-12-05-restaurant-phase-2-plan.md`), required/min-max modifier groups, recipes, kitchen tickets, SyncGate minimum-version blocks, and version-based pull gates are **out of scope**.

**Review Gate:** Phase 1B implementation does not start until the owner and independent reviewer approve this revised plan.

---

## Global Constraints

### 1. Add-on isolation & standalone refusal (every entry path)
- `products.is_addon = 1` is accepted only for `restaurant` stores (`ProductBehaviourGuard`, mirroring `track_stock = 0`). Known non-restaurant stores revert `is_addon` to `NULL` on push.
- Mutual exclusion: a product marked `is_addon = 1` **cannot** have child rows in `product_addons`; a product with active child rows in `product_addons` **cannot** become `is_addon = 1`.
- Add-ons are **not sold alone** (design §5 #9):
  - **Storefront:** Excluded from `StorefrontCatalogService::storeProducts()` and rejected with `422` if submitted as a root `items.*.product_id`. Authorized only inside a valid parent line's `addons[]` array via an active `product_addons` link.
  - **POS (every entry path, not just grid UI):** Hidden from the standalone POS product grid (`use-pos-product-filter`), AND explicitly rejected in shared cart insertion (`use-pos-cart.ts::addToCart`, which handles tiles, search, quick-add, and `use-pos-scan.ts` barcode scans), guarded during held-cart recall (`use-pos-held-transactions.ts::handleRecallTransaction`), and blocked inside `pos-sale-writer.ts::writeSaleTransaction` so no unlinked `is_addon = 1` row can persist with `parent_line_id IS NULL`.
- Add-ons **never consume online listing-cap slots** (`StorefrontListingCap`, `StorefrontListingTrimmer`, `client/lib/db/queries/product-visibility.ts`), regardless of `show_online`.

### 2. Explicit Add-On Quantity Contract (`per_unit_quantity` → absolute `quantity`)
- **API & Web Cart Contract:** Storefront `POST /storefront/{slug}/checkout` and `/checkout/initialize` accept:
  ```json
  {
    "items": [
      {
        "product_id": "<parent_uuid>",
        "quantity": 2,
        "addons": [
          { "product_id": "<addon_uuid>", "per_unit_quantity": 2 }
        ]
      }
    ]
  }
  ```
- **Authoritative Server Calculation:** For each `addon` entry (`per_unit_quantity` integer, `min:1`), the server computes:
  - `addon_unit_price = link.price_override ?? addonProduct.selling_price`
  - `absolute_addon_quantity = per_unit_quantity * parent_quantity` (e.g., `2` Chicken Pizzas × `2` Extra Cheese per pizza = `4` Extra Cheese portions stored as `online_order_items.quantity = 4` with `subtotal = addon_unit_price * 4`).
- **POS Cart Rule:** Each configured POS parent instance stores child add-on `per_unit_qty` and computed `quantity = per_unit_qty * parent_qty`. Scaling a parent dish's quantity updates its linked children proportionally. Two parent items of the same `product_id` with different add-on configurations remain separate cart instances.

### 3. Partial Return Calculation & Legacy Attribution Rules
- **Sale-time data is authoritative:** Partial return calculations use **only** values persisted on the original `sales` and `sale_items` rows (`sale.subtotal`, `sale.tax_amount`, `sale.discount_amount` / `discount_total`, `sale.points_earned`, `sale.points_redeemed`, `sale_items.unit_price`, `sale_items.total_price`, `sale_items.discount_amount`), never current catalog prices or current store tax rates.
- **Line subtotal for return calculation:**
  - `pos-sale-writer.ts` and `inventory-sale-stock.ts` never populate `sale_items.discount_amount` (it stays `0`); all discounts (fixed, percentage, and loyalty redemption) are stored on the sale header (`sales.discount_total`, `sales.tax_amount`, `sales.subtotal`).
  - Matching `return-dialog.tsx` and `use-process-return-mutation.ts`, each returned line's subtotal is `roundMoney((saleItem.unit_price || 0) * returnQuantity)` (for menu items/add-ons, `unit_price` already stores `price_override ?? selling_price`, and `$0` add-ons contribute `0`).
- **Sale-level discount & tax proration (`calculateProportionalRefund`):**
  - `selectedSubtotal = SUM((saleItem.unit_price || 0) * returnQuantity) + SUM(returned services)`
  - `returnShare = sale.subtotal > 0 ? selectedSubtotal / sale.subtotal : 0`
  - `taxShare = returnShare * (sale.tax_amount || 0)`
  - `discountShare = returnShare * (sale.discount_total ?? sale.discount_amount ?? 0)`
  - `rawRefund = roundMoney(Math.max(0, selectedSubtotal + taxShare - discountShare))`
  - **Cumulative cap across partial returns:** Clamp `totalRefund = Math.min(rawRefund, roundMoney(Math.max(0, sale.total_amount - alreadyRefundedAmount)))` so multi-step partial returns can never refund more than `sale.total_amount` due to rounding (e.g., ₦7,000 pizza + ₦500 cheese + ₦1,000 chicken with ₦500 sale discount → `subtotal = 8500`, returning ₦1,000 chicken refunds `roundMoney(1000 - 500 * 1000/8500) = ₦941.18`, and returning the rest later caps cleanly at ₦8,000 total).
- **Loyalty clawback & redeemed points restore:**
  - `returnShare = sale.subtotal > 0 ? selectedSubtotal / sale.subtotal : 0` (covering returned items + services) fed into `calculateReturnPointsAdjustment(sale.points_earned, sale.points_redeemed, returnShare)`.
- **Pairing & Legacy Attribution (`return_items.sale_item_id`):**
  - Every new return writes `return_items.sale_item_id = saleItem.id`.
  - When computing `returned_quantity` per `sale_items` row in `getTransactionDetails()`:
    1. First compute exact returns `exactReturned(si.id) = SUM(ri.quantity WHERE ri.sale_item_id = si.id)`.
    2. Compute legacy un-paired pool `legacyPool(product_id) = SUM(ri.quantity WHERE r.sale_id = si.sale_id AND ri.product_id = si.product_id AND ri.sale_item_id IS NULL)`.
    3. Distribute `legacyPool(product_id)` FIFO across rows sharing `product_id` using remaining capacity `si.quantity - exactReturned(si.id)`, decrementing `legacyPool` as attributed so a legacy `sale_item_id IS NULL` return row is **never** counted against multiple lines.

### 4. Sync Scoping, Idempotency & `deleted_at` Convention
- **Restaurant-only sync pull for `product_addons` (no version framework):** `SyncController::pull()` (and `CountsSyncedTableRows`) includes `'product_addons'` **only when at least one store in the caller's scoped store list has `StoreTypes::normalize(store_type) === 'restaurant'`** (or for `super_admin`). Existing pharmacy, supermarket, and hardware tills never receive `product_addons` and never log unknown-table crashes.
- **Idempotent `product_addons` link creation & reactivation:** Only one row per `(parent_product_id, addon_product_id)` pair may exist, enforced at the database level (`unique(['parent_product_id', 'addon_product_id'])` in MySQL and `UNIQUE(parent_product_id, addon_product_id)` in SQLite) as well as in application logic (`ProductAddonLinkService` and client `saveProductAddonsForParent`). Saving, `"Apply to menu section"`, and sync pushes look up existing rows including trashed/`_deleted = 1` rows and reactivate/update in place (`_deleted = 0`, `deleted_at = null`, bumped `_version`) rather than inserting duplicates under concurrent writes or sync retries.
- **`deleted_at` vs `_deleted` parity (`SyncSchemaParityTest` clarity):** Verified in `SyncSchemaParityTest.php` and `verify-schema-sync.ts`: every synced Laravel table uses MySQL `softDeletes()` (`deleted_at`) alongside `_deleted` / `_version` / `_synced` / `_synced_at`, whereas **SQLite (`client/lib/db/schema.ts`) never stores `deleted_at`** on any synced table (using `_deleted INTEGER DEFAULT 0` instead). `product_addons` follows this exact repo convention (`softDeletes()` + `_deleted` in MySQL; `_deleted` only in SQLite).
- `.agents/AGENTS.md` compliance: files < 350 lines, no explanatory comments, `DD/MM/YYYY`, no `window.confirm`, single-sentence Conventional Commits, **no `Co-Authored-By` trailer**.
- **Never run `php artisan migrate` or `npm run test:schema` against local MySQL without explicit owner approval (`.agents/AGENTS.md` §12).**

---

## File Map

### Laravel (`laravel-server/`)
- Create `database/migrations/2026_12_06_000001_add_product_addons_and_line_parent_columns.php`
- Create `app/Models/ProductAddon.php`, `app/Services/Sync/ProductAddonLinkService.php`
- Modify `app/Models/Product.php`, `SaleItem.php`, `OnlineOrderItem.php`, `SaleReturnItem.php`, `StorefrontPaymentIntent.php`
- Modify `app/Services/Sync/ProductBehaviourGuard.php`, `PullTenantScope.php`, `SyncWriteAuthorizer.php`, `PushPayloadNormalizer.php`
- Modify `app/Http/Controllers/Api/App/SyncController.php`
- Modify `app/Services/Admin/Concerns/CountsSyncedTableRows.php`, `app/Services/Admin/PurgedUserRowSweeper.php`
- Modify `app/Services/Storefront/StorefrontListingCap.php`, `StorefrontListingTrimmer.php`, `StorefrontCatalogService.php`, `StorefrontCheckoutService.php`, `StorefrontInteractionService.php`
- Modify `app/Support/StorefrontCheckoutRules.php`, `app/Http/Resources/StorefrontProductResource.php`, `app/Services/Web/RecentTransactionLines.php`, `resources/views/emails/storefront/_order_summary.blade.php`

### Client (`client/`)
- Modify `lib/db/schema.ts`, `lib/db/schema-migrations.ts`, `lib/db/core.ts`, `lib/db/force-sync.ts`, `lib/db/sync-engine/push-queue-prep.ts`
- Modify `lib/types/product.ts`, `lib/types/sale.ts`, `lib/types/online-order.ts`
- Create `lib/db/queries/product-addons.ts`, `lib/utils/sale-lines-hierarchy.ts`, `lib/utils/returns-attribution.ts`
- Modify `lib/db/queries/products.ts`, `product-visibility.ts`, `inventory-sale-stock.ts`, `sales.ts`, `returns.ts`, `sale-line-summary-sql.ts`, `reports.ts`, `bi-metrics.ts`, `report-trends.ts`, `lib/utils/pos-calculations.ts`
- Create `components/products/menu-item-addons-editor.tsx`; modify `components/products/product-menu-item-fields.tsx`, `add-product-dialog.tsx`, `add-product-form-state.ts`, `types.ts`, `lib/hooks/use-save-product-mutation.ts`
- Create `components/pos/pos-addon-picker-dialog.tsx`; modify `lib/hooks/use-pos-cart-store.ts`, `use-pos-cart.ts`, `use-pos-add-to-cart.ts`, `use-pos-held-transactions.ts`, `pos-sale-writer.ts`, `use-pos-product-filter.ts`, `components/pos/pos-product-list.tsx`, `pos-cart.tsx`, `pos-cart-item.tsx`, `cart-to-receipt-transaction.ts`, `sale-to-receipt-transaction.ts`, `receipt-view.tsx`, `transaction-details-dialog.tsx`, `transaction-items-view.tsx`, `online-orders-modal.tsx`, `lib/hooks/use-fulfill-online-order-mutation.ts`
- Modify `components/pos/return-dialog.tsx`, `lib/hooks/use-return-selection.ts`, `lib/hooks/use-process-return-mutation.ts`
- Modify `lib/constants/did-you-know-tips-catalog.ts`, `e2e/restaurant-menu-items.spec.ts`

### Web (`web/`)
- Modify `lib/types/storefront.ts`, `lib/store/use-cart-store.ts`, `lib/store/use-cart-repricing.ts`, `lib/storefront-cart-lines.ts`, `lib/storefront-messages-en.ts`, `lib/storefront-messages-fr.ts`
- Create `components/storefront/addon-picker-dialog.tsx`; modify `components/storefront/product-card.tsx`, `storefront-cart.tsx`, `checkout-form.tsx`, `order-confirmation.tsx`
- Modify `lib/guides/inventory-guides.ts`, `lib/guides/pos-guides.ts`, `lib/guides/storefront-guides.ts`, `__tests__/guides.test.ts`

---

## Tasks (Test-First, Small Focused Steps)

### Server Track (`laravel-server/`)

- [x] **Task 1: Migration, `ProductAddon` model, fillable fields & idempotent link helper**
  - **Files:** Create `database/migrations/2026_12_06_000001_add_product_addons_and_line_parent_columns.php`, `app/Models/ProductAddon.php`, `app/Services/Sync/ProductAddonLinkService.php`; modify `app/Models/Product.php`, `SaleItem.php`, `OnlineOrderItem.php`, `SaleReturnItem.php`; create `tests/Feature/ProductAddonModelTest.php`.
  - **Behaviour:**
    - `product_addons` columns: `id` (`uuid()->primary()`), `store_id` (`uuid()->nullable()->index()`), `parent_product_id` (`uuid()->index()`), `addon_product_id` (`uuid()->index()`), `price_override` (`decimal(10, 2)->nullable()`), `sort_order` (`integer()->default(0)`), `timestamps()`, `softDeletes()`, `_version` (`default 1`), `_synced` (`default 0`), `_synced_at` (`nullable()`), `_deleted` (`default 0`), plus DB unique constraint `$table->unique(['parent_product_id', 'addon_product_id'])`.
    - Nullable UUID indexed columns: `sale_items.parent_line_id`, `online_order_items.parent_line_id`, `return_items.sale_item_id`.
    - `ProductAddonLinkService`: idempotently resolves existing `(parent_product_id, addon_product_id)` row (including trashed/`_deleted = true`), preventing duplicate active links and reactivating soft-deleted links when re-added.
    - `ProductAddon::booted()` dirties `parentProduct?->store?->markStorefrontDirty()` on save/delete; `Product::STOREFRONT_PUBLISHED_FIELDS` adds `'is_addon'`. `SaleItem::$fillable` adds `'product_name'`, `'parent_line_id'`; `OnlineOrderItem::$fillable` adds `'parent_line_id'`; `SaleReturnItem::$fillable` adds `'sale_item_id'`.
  - **Verify:** `php artisan test --filter=ProductAddonModelTest`.

- [x] **Task 2: Sync push/pull, restaurant-only pull scoping, idempotent push dedup & purge**
  - **Files:** Modify `app/Http/Controllers/Api/App/SyncController.php`, `app/Services/Sync/PullTenantScope.php`, `SyncWriteAuthorizer.php`, `PushPayloadNormalizer.php`, `app/Services/Admin/Concerns/CountsSyncedTableRows.php`, `app/Services/Admin/PurgedUserRowSweeper.php`; create `tests/Feature/ProductAddonsSyncTest.php`.
  - **Behaviour:**
    - `SyncController::pull()` & `CountsSyncedTableRows`: include `'product_addons'` **only if** the caller is `super_admin` OR at least one store in `$tenantScope['storeIds']` normalizes to `'restaurant'` (`StoreTypes::normalize($store->store_type) === 'restaurant'`). Pharmacy, supermarket, and hardware tills never receive `'product_addons'`.
    - `PullTenantScope`: scope `'product_addons'` via `Product::withTrashed()->select('id')->whereIn('store_id', $storeIds)` on `parent_product_id`.
    - `SyncWriteAuthorizer`: `PARENT_KEYS['product_addons'] = 'parent_product_id'`, validate `parent_product_id !== addon_product_id`, verify `addon_product_id` belongs to the same store/tenant, and ensure mutual exclusion (`parent` must not have `is_addon = 1`, `addon` must have `is_addon = 1`).
    - On sync push INSERT of `product_addons`, if an active or trashed row already matches `(parent_product_id, addon_product_id)`, `SyncController::push()` delegates to `ProductAddonLinkService` / ID remapping (`$idMap`) so retries/duplicate saves never create duplicate active links.
    - `PurgedUserRowSweeper`: sweep `product_addons` by **both** `parent_product_id` and `addon_product_id`.
  - **Verify:** `php artisan test --filter=ProductAddonsSyncTest`.

- [x] **Task 3: Activate `is_addon` in `ProductBehaviourGuard` & exclude add-ons from caps, trim & catalog**
  - **Files:** Modify `app/Services/Sync/ProductBehaviourGuard.php`, `StorefrontListingCap.php`, `StorefrontListingTrimmer.php`, `StorefrontCatalogService.php`; modify `tests/Feature/ProductBehaviourGuardTest.php`, create `tests/Feature/StorefrontAddonsCapAndCatalogTest.php`.
  - **Behaviour:**
    - `ProductBehaviourGuard`: allow `is_addon = true` on `restaurant` stores; revert to `null` on known non-restaurant stores; revert `is_addon = true` to `null` if product already has active child `product_addons`.
    - Exclude `is_addon = true` from `StorefrontListingCap::listedSellable()` & `withholdsListing()`, `StorefrontListingTrimmer::rankedGroups()`, and `StorefrontCatalogService::storeProducts()`.
  - **Verify:** `php artisan test --filter="ProductBehaviourGuardTest|StorefrontAddonsCapAndCatalogTest"`.

- [x] **Task 4: Storefront `addons` payload, `per_unit_quantity` checkout validation & `cartFingerprint`**
  - **Files:** Modify `app/Http/Resources/StorefrontProductResource.php`, `app/Services/Storefront/StorefrontCatalogService.php`, `app/Support/StorefrontCheckoutRules.php`, `app/Services/Storefront/StorefrontCheckoutService.php`, `app/Models/StorefrontPaymentIntent.php`; create `tests/Feature/StorefrontAddonCheckoutTest.php`.
  - **Behaviour:**
    - `StorefrontCatalogService`: eager-load active `addonLinks.addonProduct` (`_deleted = 0`, `is_addon = true`, same store); `StorefrontProductResource` exposes `addons[]` (`id`, `name`, `strength`, `selling_price`, `effective_price`, `is_available`, `in_stock`, `track_stock`).
    - `StorefrontCheckoutRules`: allow `items.*.addons` array (`product_id` UUID distinct, `per_unit_quantity` integer `min:1`).
    - `StorefrontCheckoutService::priceCart()`: reject root `is_addon = 1` (`422`), look up add-ons via dedicated `addonProductsForParents()` query (ignoring add-on `show_online`, enforcing `_deleted = 0`, `is_addon = 1`, `product_addons` link, `is_available !== false`), compute `addon_unit_price = link->price_override ?? addon->selling_price` and `quantity = per_unit_quantity * parent_quantity`, preserve parent linkage metadata for `OnlineOrderItem` insert (`parent_line_id`).
    - `checkAvailability()`: aggregate requested quantities across all root items and add-ons by `product_id` before checking `availableQuantity()`.
    - `StorefrontPaymentIntent::cartFingerprint()`: canonicalize both nested `{ product_id, quantity, addons: [{ product_id, per_unit_quantity }] }` and priced flat `$orderItems` identically so `verifyPaystackPayment()` and `refundUnfulfillableCheckout()` match even across multiple instances of the same dish with different extras.
  - **Verify:** `php artisan test --filter=StorefrontAddonCheckoutTest`.

- [x] **Task 5: Online order tracking, confirmation email & recent transaction lines nesting**
  - **Files:** Modify `app/Services/Storefront/StorefrontInteractionService.php`, `resources/views/emails/storefront/_order_summary.blade.php`, `app/Services/Web/RecentTransactionLines.php`; create `tests/Feature/OnlineOrderAddonsTest.php`.
  - **Behaviour:** expose `id` and `parent_line_id` in `trackOrder()`, render indented add-on sub-lines in confirmation emails, and order `RecentTransactionLines::forSale()` parents before children with `COALESCE(sale_items.product_name, products.name)`.
  - **Verify:** `php artisan test --filter=OnlineOrderAddonsTest`.

### Client Schema & Queries Track (`client/`)

- [x] **Task 6: SQLite schema, migrations, wipe/force-sync & push queue ordering**
  - **Files:** Modify `lib/db/schema.ts`, `lib/db/schema-migrations.ts`, `lib/db/core.ts`, `lib/db/force-sync.ts`, `lib/db/sync-engine/push-queue-prep.ts`; update `client/__tests__/menu-item-schema-migration.test.ts`, create `client/__tests__/push-queue-parent-order.test.ts`.
  - **Behaviour:** add `product_addons` table (without `deleted_at`, using `_deleted` per SQLite convention, with `UNIQUE(parent_product_id, addon_product_id)`), `sale_items.parent_line_id`, `return_items.sale_item_id`, `READ_PATH_INDEXES`, `STORE_SCOPED_TABLES`, `LOCAL_WIPE_TABLES`, `FORCE_SYNC_TABLES`, and deterministic push ordering (`products < product_addons`, `sales < parent sale_items < child sale_items < sale_item_batches < returns < return_items`) without splitting newly queued parent-child pairs across 50-row chunk boundaries.
  - **Verify:** `cd client && npx vitest run __tests__/menu-item-schema-migration.test.ts __tests__/push-queue-parent-order.test.ts` + `cd ../laravel-server && php artisan test --filter=SyncSchemaParityTest`.

- [x] **Task 7: Idempotent `product-addons` queries, cap exclusion & POS grid hiding**
  - **Files:** Create `lib/db/queries/product-addons.ts`; modify `lib/db/queries/products.ts`, `lib/db/queries/product-visibility.ts`, `lib/hooks/use-pos-product-filter.ts`; update `__tests__/product-visibility-size-groups.test.ts`, create `__tests__/product-addons-queries.test.ts`.
  - **Behaviour:**
    - `saveProductAddonsForParent` and `copyAddonsToCategory`: check existing `(parent_product_id, addon_product_id)` links (active and `_deleted = 1`), updating/reactivating in place and soft-deleting removed links so repeated saves/applies never duplicate rows.
    - Exclude `COALESCE(is_addon, 0) = 1` from `countListedProducts()`, `previewBulkListing()`, `setProductsShowOnline()`, and standalone POS product grid (`use-pos-product-filter.ts`).
  - **Verify:** `cd client && npx vitest run __tests__/product-addons-queries.test.ts __tests__/product-visibility-size-groups.test.ts`.

### Client Product Form Track (`client/`)

- [x] **Task 8: Product form `is_addon` switch, linked add-ons & `price_override` editor**
  - **Files:** Modify `lib/types/product.ts`, `components/products/types.ts`, `add-product-form-state.ts`, `lib/hooks/use-save-product-mutation.ts`, `components/products/product-menu-item-fields.tsx`, `add-product-dialog.tsx`; create `components/products/menu-item-addons-editor.tsx`; update `__tests__/product-form-menu-item-fields.test.tsx`, `__tests__/save-product-track-stock.test.ts`.
  - **Behaviour:** remove `delete localPayload.is_addon;`, persist `is_addon: 1 | null` in `restaurant` stores, prevent `is_addon = 1` when child add-ons exist, pre-generate UUID on Add New so linked `product_addons` with `price_override` and `sort_order` save in one transaction.
  - **Verify:** `cd client && npx vitest run __tests__/product-form-menu-item-fields.test.tsx __tests__/save-product-track-stock.test.ts`.

- [x] **Task 9: `"Copy add-ons from another item"` & `"Apply to menu section"` shortcuts**
  - **Files:** Modify `components/products/menu-item-addons-editor.tsx`, `add-product-dialog.tsx`; create `__tests__/menu-item-addon-shortcuts.test.tsx`.
  - **Behaviour:** allow copying add-on links into the current item editor from another menu item, and applying current add-ons across non-addon items in the same category via custom `AlertDialog` confirmation (no `window.confirm`), using idempotent upsert/reactivation per target dish.
  - **Verify:** `cd client && npx vitest run __tests__/menu-item-addon-shortcuts.test.tsx`.

### Client POS, Receipts & Online Fulfilment Track (`client/`)

- [x] **Task 10: POS Cart instance identity, proportional scaling, aggregated stock & repricing**
  - **Files:** Modify `lib/hooks/use-pos-cart-store.ts`, `lib/hooks/use-pos-cart.ts`, `components/pos/pos-product-list.tsx`; create `__tests__/pos-cart-addon-instances.test.ts`, update `__tests__/pos-cart-reprices-from-catalog.test.ts`, `__tests__/pos-spot-sourcing*.test.ts`.
  - **Behaviour:** unique `id` (`cartLineId`), `product_id`, `parent_cart_line_id`, `per_unit_qty`, `price_override`; scaling parent scales child quantities (`per_unit_qty * parent_qty`); removing parent removes children with atomic Undo; `repriceCartFromCatalog` keeps `price_override`; `updateQuantity` looks up product by `currentItem.product_id || id` and validates tracked stock using summed demand per `product_id`; `cartQuantityMap` sums by `product_id`; refactor `updateCartSpotSourcing` off `:spot_sourced` suffix mutation.
  - **Verify:** `cd client && npx vitest run __tests__/pos-cart-addon-instances.test.ts __tests__/pos-cart-reprices-from-catalog.test.ts __tests__/pos-spot-sourcing*.test.ts`.

- [x] **Task 11: Standalone add-on block on all POS paths, held-cart recall & `PosAddonPickerDialog`**
  - **Files:** Create `components/pos/pos-addon-picker-dialog.tsx`; modify `lib/hooks/use-pos-cart.ts` (`addToCart`), `use-pos-add-to-cart.ts`, `use-pos-held-transactions.ts`, `lib/hooks/pos-sale-writer.ts`, `components/pos/pos-cart.tsx`, `pos-cart-item.tsx`; create `__tests__/pos-addon-picker-and-guards.test.tsx`.
  - **Behaviour:**
    - Reject standalone `is_addon === true` inside `use-pos-cart.ts::addToCart` (blocks scan, search, tile, quick-add), strip/refuse unlinked add-ons on `handleRecallTransaction()`, and throw validation error in `pos-sale-writer.ts` if any `is_addon = 1` line lacks `parent_line_id`.
    - `use-pos-held-transactions.ts` preserves `id`, `product_id`, `parent_cart_line_id`, `per_unit_qty`, `price_override` on Hold/Recall and prunes orphaned children if a parent vanished.
    - Clicking/scanning an item with linked add-ons opens `PosAddonPickerDialog`, showing `per_unit_qty`, effective prices, and unavailable/out-of-stock states; cart renders children indented under parent.
  - **Verify:** `cd client && npx vitest run __tests__/pos-addon-picker-and-guards.test.tsx`.

- [x] **Task 12: Sale `parent_line_id` persistence, receipts & online-order fulfilment**
  - **Files:** Create `lib/utils/sale-lines-hierarchy.ts`; modify `lib/db/queries/inventory-sale-stock.ts`, `lib/hooks/pos-sale-writer.ts`, `lib/db/queries/sales.ts`, `sale-line-summary-sql.ts`, `cart-to-receipt-transaction.ts`, `sale-to-receipt-transaction.ts`, `receipt-view.tsx`, `proforma-preview-dialog.tsx`, `transaction-details-dialog.tsx`, `transaction-items-view.tsx`, `online-order.ts`, `online-orders-modal.tsx`, `lib/hooks/use-fulfill-online-order-mutation.ts`; create `__tests__/pos-sale-addon-persistence.test.ts`, update `__tests__/use-fulfill-online-order-mutation.test.ts`.
  - **Behaviour:** write parent `sale_items` first and link children via `parent_line_id`; format receipts/proformas/details with indented add-ons; aggregate online-order stock gaps per `product_id` and map `online_order_items.parent_line_id -> sale_items.parent_line_id`; count parent/standalone items cleanly in `SALE_UNIT_COUNT_SQL`.
  - **Verify:** `cd client && npx vitest run __tests__/pos-sale-addon-persistence.test.ts __tests__/use-fulfill-online-order-mutation.test.ts`.

### Client Paired Partial Returns Track (`client/`)

- [x] **Task 13: Return pairing (`sale_item_id`), refund math, legacy fallback & COGS**
  - **Files:** Create `lib/utils/returns-attribution.ts`; modify `lib/utils/pos-calculations.ts`, `lib/db/queries/sales.ts`, `lib/db/queries/returns.ts`, `lib/hooks/use-process-return-mutation.ts`, `lib/db/queries/reports.ts`, `bi-metrics.ts`, `report-trends.ts`; create `__tests__/return-paired-calculations.test.ts`, update `__tests__/sales-returned-quantity.test.ts`.
  - **Behaviour:**
    - Persist `return_items.sale_item_id`; apply exact Global Constraint §3 math (original sale-time unit/net prices, proportional sale discount/tax, cumulative `sale.total_amount` refund clamp, loyalty `returnShare` across returned items + services).
    - Implement two-pass attribution (`exactReturned` by `sale_item_id`, then `legacyPool` `sale_item_id IS NULL` FIFO without double-counting across sibling lines).
    - Scope `recordReturnDisposition()` `alreadyProcessed` lookup by `sale_item_id` when set so tracked add-ons restore only their own batch layers while untracked lines skip restocking.
    - Prefer `ri.sale_item_id = si.id` in `returned_cogs` joins with legacy fallback.
  - **Verify:** `cd client && npx vitest run __tests__/return-paired-calculations.test.ts __tests__/sales-returned-quantity.test.ts`.

- [x] **Task 14: Return Dialog parent/child selection UI**
  - **Files:** Modify `components/pos/return-dialog.tsx`, `lib/hooks/use-return-selection.ts`; create `__tests__/return-dialog-addons.test.tsx`.
  - **Behaviour:** render child add-ons indented below parent in `ReturnDialog`, key selection strictly by `sale_items.id`, offer optional `"Include linked extras"` helper on parent toggle while permitting parent-only, child-only, or independent multi-parent partial returns, and surface cumulative refund cap accurately.
  - **Verify:** `cd client && npx vitest run __tests__/return-dialog-addons.test.tsx`.

### Web Storefront Track (`web/`)

- [x] **Task 15: Web cart store v3 (`lineId`, `productId`, `addons[]`) & safe repricing**
  - **Files:** Modify `web/lib/types/storefront.ts`, `web/lib/store/use-cart-store.ts`, `web/lib/store/use-cart-repricing.ts`; create `web/__tests__/storefront-addon-cart.test.ts`, update `__tests__/checkout-redirect-and-reprice.test.tsx`.
  - **Behaviour:** Zustand persist v3 migration; distinct `lineId` per add-on configuration; `useCartRepricing` requests `/products?ids=` with deduplicated root `productId`s (never `lineId`!), refreshes parent & linked `price_override` prices from `StorefrontProduct.addons`, drops unavailable/unlinked entries without corrupting valid lines.
  - **Verify:** `cd web && npx vitest run __tests__/storefront-addon-cart.test.ts __tests__/checkout-redirect-and-reprice.test.tsx`.

- [x] **Task 16: Web `AddonPickerDialog`, cart display & checkout submission (`per_unit_quantity`)**
  - **Files:** Create `web/components/storefront/addon-picker-dialog.tsx`; modify `web/components/storefront/product-card.tsx`, `storefront-cart.tsx`, `checkout-form.tsx`, `web/lib/storefront-cart-lines.ts`; update `__tests__/checkout-form.test.tsx`, create `__tests__/storefront-addon-picker.test.tsx`.
  - **Behaviour:** products with `addons` open `AddonPickerDialog` (`per_unit_quantity`), cart/checkout display chosen add-ons under parent with computed totals, and `checkoutLine()` submits `addons: [{ product_id, per_unit_quantity }]`.
  - **Verify:** `cd web && npx vitest run __tests__/storefront-addon-picker.test.tsx __tests__/checkout-form.test.tsx`.

- [x] **Task 17: Order confirmation UI & bilingual WhatsApp message nesting**
  - **Files:** Modify `web/components/storefront/order-confirmation.tsx`, `web/lib/storefront-messages-en.ts`, `web/lib/storefront-messages-fr.ts`; update `__tests__/order-confirmation.test.tsx`.
  - **Behaviour:** display add-ons indented under their parent item and nest add-ons in the formatted WhatsApp summary (`"2 x Chicken Pizza (Medium) (+ 4 x Extra Cheese)"`).
  - **Verify:** `cd web && npx vitest run __tests__/order-confirmation.test.tsx`.

### Docs, Tips, Guides & Final Verification Track

- [x] **Task 18: Guides, `"Did you know?"` tips, `AGENTS.md`, state machines, decision log & Playwright E2E**
  - Update `web/lib/guides/{inventory-guides,pos-guides,storefront-guides}.ts` & `__tests__/guides.test.ts`; add restaurant add-on tip in `client/lib/constants/did-you-know-tips-catalog.ts`; update `docs/FEATURE_LIST.md`, `SYSTEM_FEATURES_DOCUMENTATION.md`, `FEATURE_ROADMAP_SPEC.md`, state machines `01` & `12`, `{laravel-server,client,web}/AGENTS.md`, `decision-log.md` (`DEC-011`), `action-register.md`.
  - Extend `client/e2e/restaurant-menu-items.spec.ts` to cover creating add-ons, linking with `price_override`, POS picker + standalone refusal on scan/recall, receipt nesting, and partial return (`pizza only` vs `1 of 2 extras`).
  - **Verify:** `cd web && npx vitest run __tests__/guides.test.ts` and `cd client && npx vitest run __tests__/did-you-know-*`.

- [x] **Task 19: Full verification & logged-in browser checks** (owner-approved local MySQL `php artisan migrate` + `npm run test:schema` tracked in `ACT-007`)
  - `laravel-server`: `php artisan test`, `composer run analyse`, `./vendor/bin/pint --test` (plus owner-approved `php artisan migrate`).
  - `client`: `npx tsc --noEmit`, `npx vitest run`, `eslint`, Playwright E2E (`restaurant-menu-items.spec.ts` across viewports and roles), plus owner-approved `npm run test:schema`.
  - `web`: `npx tsc --noEmit`, `npx vitest run`, `eslint`.
