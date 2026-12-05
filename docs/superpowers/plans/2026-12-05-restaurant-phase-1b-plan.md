# Restaurant Phase 1B (Linked Add-Ons, Cart Line Identity & Partial Returns) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enable restaurant stores to mark items as add-ons (`products.is_addon = 1`), link add-ons per dish/size with optional price overrides (`product_addons`), pick add-ons on both the till and the online storefront, store parent/child relationships on `online_order_items` and `sale_items` (`parent_line_id`), support exact partial returns (`return_items.sale_item_id`), and exclude add-ons from standalone menus and storefront listing caps.

**Architecture:** A new synced `product_addons` link table joins parent dishes (`parent_product_id`) to add-on items (`addon_product_id`) with an optional `price_override` and `sort_order`. Both POS (`use-pos-cart-store.ts`) and storefront (`web/lib/store/use-cart-store.ts`) adopt unique per-instance cart line IDs so identical dishes configured with different add-ons stay distinct lines without breaking repricing, held carts, or spot sourcing. On checkout/sale, parent rows persist before children so `online_order_items.parent_line_id` and `sale_items.parent_line_id` point to real parent UUIDs while keeping every row flat and self-contained (`unit_price`, `quantity`, `total_price`) for reports and unupdated tills. `return_items.sale_item_id` disambiguates partial returns across multiple parents sharing the same add-on `product_id`.

**Tech Stack:** Laravel 11 (PHPUnit, sqlite `:memory:` tests, PHPStan), Next.js/Tauri client (sql.js, Vitest, Playwright), Next.js web storefront (Vitest).

**Spec:** `docs/superpowers/specs/2026-12-05-restaurant-menu-items-design.md` (approved 2026-12-05, sections 4, 5, 6.6, 7, 8, 9). Phase 1A (`e2ecdbdd` on `dev`) is shipped; **Phase 2** (`docs/superpowers/plans/2026-12-05-restaurant-phase-2-plan.md`), required/min-max modifier groups, recipes, kitchen tickets, SyncGate minimum-version blocks, and `product_addons` pull version gates are **out of scope**.

**Review Gate:** Per design §6.6, Phase 1B implementation must not begin until the owner reviews and approves the cart identity, server checkout pricing/validation, sync, and partial-return pairing design in this plan.

---

## Global Constraints

- **Add-on isolation:**
  - `products.is_addon = 1` is allowed only on `restaurant` stores (`ProductBehaviourGuard`, mirroring `track_stock = 0`). Known non-restaurant stores revert `is_addon` to `NULL` on next push.
  - A product marked `is_addon = 1` **cannot** have its own child add-ons (`product_addons.parent_product_id`), and a product that already has child add-ons cannot be toggled to `is_addon = 1` until its links are removed.
  - Add-ons are **not sold alone** (design §5 #9): excluded from `StorefrontCatalogService::storeProducts()`, standalone POS catalog grids (`is_addon != 1`), and storefront checkout root `items`. They are valid online only inside a parent line's `addons[]` array and when linked in `product_addons`.
  - Add-ons **never consume online listing-cap slots** (`StorefrontListingCap`, `StorefrontListingTrimmer`, `client/lib/db/queries/product-visibility.ts`), regardless of their `show_online` value.
- **Per-parent-unit quantity rule (avoiding split-orphan confusion):**
  - Linked add-on quantities scale with their parent dish (`addon_quantity = per_unit_qty * parent_quantity`, where `per_unit_qty >= 1`). Changing a parent dish's quantity from `1` to `2` scales its linked add-ons proportionally.
  - All persisted child rows (`sale_items`, `online_order_items`) and storefront intent/order summaries still store **absolute quantities and line totals** (design §8 line 123: `"Add-on lines (1B) must stay flat in items, with per-line subtotal and absolute quantity"`).
- **Zero-cost, override-price, tax, discount, and loyalty semantics (resolves design §11):**
  - Effective add-on unit price is `link.price_override ?? addonProduct.selling_price`. `original_unit_price` on POS cart lines equals that effective price so `price-adjustment-sql.ts` never flags a `price_override` add-on as a price cut or markup.
  - `price_override = 0` or `selling_price = 0` is valid (`subtotal = 0`). Totals flow normally into `subtotal`, `discount`, `tax`, and `earnedPoints` (`totalAmount * pointsPerCurrency * tierMultiplier`).
  - Untracked add-ons (`track_stock = 0`) record `cost_price = NULL` (`Unknown` profit); tracked add-ons (e.g., bottled water) deduct FEFO batches and record batch `cost_price` as normal.
- **Return pairing & backward compatibility:**
  - New synced column `return_items.sale_item_id` (nullable UUID) identifies the exact `sale_items` line returned. Queries and restockers match `ri.sale_item_id = si.id` first and fall back to `(sale_id, product_id)` **only** where `ri.sale_item_id IS NULL`.
  - `.agents/AGENTS.md` rules apply: files < 350 lines, no explanatory comments, `DD/MM/YYYY`, no `window.confirm`, single-sentence Conventional Commits, **no `Co-Authored-By` trailer**.
- **Deploy order & DB safety:**
  - Server migration & sync/checkout deploys before client and web. Client and web must tolerate server payloads without `addons` or `parent_line_id` (treat as empty/null).
  - **Never run `php artisan migrate` or `npm run test:schema` against local MySQL without explicit owner approval (`.agents/AGENTS.md` §12).**

---

## Design Decisions & Code Pitfalls Resolved by Codebase Audit

1. **`StorefrontCatalogService::storeProducts()` is shared with checkout (`StorefrontCheckoutService.php:86`):**
   - Excluding `is_addon = 1` inside `storeProducts()` hides add-ons from public catalog/landing/categories, **which would cause `priceCart()` (line 86) to 404 when an add-on is ordered**.
   - **Resolution:** Exclude `is_addon` in `storeProducts()`, and resolve add-ons inside `priceCart()` via a dedicated `addonProductsForParents($store, $parentIds)` query joining `product_addons` where `addonProduct` belongs to the store/user, `_deleted = 0`, and `is_addon = true`. Note `show_online` on the add-on row does not block authorized parent-linked checkout (design §6.6).
2. **`StorefrontPaymentIntent::cartFingerprint()` (`StorefrontPaymentIntent.php:50-60`):**
   - Called both on raw submitted `$validated['items']` (in `refundUnfulfillableCheckout`) and on priced `$orderItems` (in `verifyPaystackPayment`), and previously collapsed all identical `product_id`s into one flat sum.
   - **Resolution:** Canonicalize both nested `items[].addons[]` and flat priced `$orderItems` (grouped by parent order line index / `_client_parent_index` and sorted `addon_product_id` counts) inside `cartFingerprint()` so Paystack verification and auto-refunds agree identically while preserving which add-ons belong to which parent.
3. **Stock availability aggregation (`StorefrontCheckoutService.php:51`, `use-fulfill-online-order-mutation.ts:39`, `use-pos-cart.ts:138`):**
   - All three currently check stock one line at a time. Two pizzas each with the same tracked bottled drink (or one standalone drink + one linked drink) can pass line-by-line while exceeding shelf stock.
   - **Resolution:** Aggregate total requested units per `product_id` across all root items and child add-ons before comparing against available stock (skipping products where `track_stock === false`). Enforced at storefront `checkAvailability()`, POS `addToCart`/`updateQuantity`, and `findOnlineOrderStockGaps()`.
4. **POS `CartItem` ID collisions & spot-sourcing split (`use-pos-cart-store.ts`, `use-pos-cart.ts`, `use-pos-held-transactions.ts`):**
   - `updateQuantity` (`use-pos-cart.ts:161`) looks up `products.find(m => m.id === id)` rather than `currentItem.product_id || id`.
   - `handleRecallTransaction` (`use-pos-held-transactions.ts:135-149`) overwrites `id: product.id` and drops `product_id`, `parent_cart_line_id`, and `price_override`.
   - `updateCartSpotSourcing` (`use-pos-cart-store.ts:287-307`) mutates `id` to `${baseProductId}:spot_sourced`.
   - **Resolution:** Introduce explicit `id` (`cartLineId`) + `product_id` + `parent_cart_line_id` + `per_unit_qty` + `price_override` on `CartItem`; pass `product_id` everywhere catalog lookup happens; preserve instance metadata in `held_transactions.items_json` (pruning orphaned children on recall); keep `spot_source_group` / boolean rather than encoding state in `id`. Note **root products with child add-ons** vs spot-sourcing: spot-sourced split applies per line using `source_group_id` or keeps instance `id` distinct from `product_id`.
5. **Web cart repricing deletion trap (`web/lib/store/use-cart-repricing.ts:46-83`):**
   - Repricing queries `/storefront/${slug}/products?ids=${items.map(i => i.id)}` and **deletes any item not returned**. Passing a cart `lineId` would wipe the customer's cart.
   - **Resolution:** Bump `use-cart-store` Zustand persist `version: 3` (migrating v2 items seamlessly), store `lineId` + `productId` + `addons[]`, query `/products?ids=` using unique `productId`s (only non-addon parents), refresh parent & linked `addons` (`price_override ?? addon.selling_price`) from `StorefrontProduct.addons`, and remove unavailable/unlinked items gracefully.
6. **Sync chunk ordering (`client/lib/db/sync-engine/push-queue-prep.ts`):**
   - `chunkPushQueue` (`SYNC_BATCH_SIZE = 50`) can split new `products` from `product_addons` or parent `sale_items` from child `sale_items` across batches.
   - **Resolution:** Order push queue so `categories` < `products` < `product_addons` < `sales` < parent `sale_items` < child `sale_items` < `sale_item_batches` < `returns` < `return_items`, and adjust chunk boundaries so dependent child rows aren't split into an earlier chunk than an unsynced parent in the same push.
7. **`PurgedUserRowSweeper` double FK on `product_addons` (`PurgedUserRowSweeper.php:46-53`):**
   - `CHILDREN['products']` only maps single-column children, whereas `product_addons` references `products` via both `parent_product_id` and `addon_product_id`.
   - **Resolution:** Sweep both `parent_product_id` and `addon_product_id` for `product_addons` during account/store purge.

---

## File Map

### Laravel (`laravel-server/`)
- Create `database/migrations/2026_12_06_000001_add_product_addons_and_line_parent_columns.php`
- Create `app/Models/ProductAddon.php`
- Modify `app/Models/Product.php` (`addons()` / `parentAddonLinks()`, keep `STOREFRONT_PUBLISHED_FIELDS` updated with `'is_addon'`)
- Modify `app/Models/SaleItem.php` (`$fillable`: add `product_name`, `parent_line_id`; relations `parentLine()`, `addonLines()`)
- Modify `app/Models/OnlineOrderItem.php` (`$fillable`: add `parent_line_id`; relations `parentLine()`, `addonLines()`)
- Modify `app/Models/SaleReturnItem.php` (`$fillable`: add `sale_item_id`)
- Modify `app/Services/Sync/ProductBehaviourGuard.php` (allow `is_addon` for `restaurant`, block non-restaurant, block `is_addon` + child contradiction)
- Modify `app/Http/Controllers/Api/App/SyncController.php` (`pull()` tables, `getModelForTable()`, `product_addons` guard)
- Modify `app/Services/Sync/PullTenantScope.php`, `SyncWriteAuthorizer.php`, `PushPayloadNormalizer.php`
- Modify `app/Services/Admin/Concerns/CountsSyncedTableRows.php`, `app/Services/Admin/PurgedUserRowSweeper.php`
- Modify `app/Services/Storefront/StorefrontListingCap.php`, `StorefrontListingTrimmer.php`, `StorefrontCatalogService.php`, `StorefrontCheckoutService.php`, `StorefrontInteractionService.php`
- Modify `app/Support/StorefrontCheckoutRules.php`, `app/Models/StorefrontPaymentIntent.php`, `app/Http/Resources/StorefrontProductResource.php`, `app/Services/Web/RecentTransactionLines.php`, `resources/views/emails/storefront/_order_summary.blade.php`
- Tests: `ProductAddonsSyncTest.php`, `ProductBehaviourGuardTest.php`, `StorefrontAddonsCapAndCatalogTest.php`, `StorefrontAddonCheckoutTest.php`, `OnlineOrderAddonsTest.php`, `SyncSchemaParityTest` verification

### Client (`client/`)
- Modify `lib/db/schema.ts`, `lib/db/schema-migrations.ts`, `lib/db/core.ts`, `lib/db/force-sync.ts`, `lib/db/sync-engine/push-queue-prep.ts`
- Modify `lib/types/product.ts`, `lib/types/sale.ts`, `lib/types/online-order.ts`
- Create `lib/db/queries/product-addons.ts`, `lib/utils/pos-cart-lines.ts`, `lib/utils/sale-lines-hierarchy.ts`
- Modify `lib/db/queries/products.ts`, `product-visibility.ts`, `inventory-sale-stock.ts`, `sales.ts`, `returns.ts`, `sale-line-summary-sql.ts`, `reports.ts`, `bi-metrics.ts`, `report-trends.ts`
- Create `components/products/menu-item-addons-editor.tsx`; modify `components/products/product-menu-item-fields.tsx`, `add-product-dialog.tsx`, `add-product-form-state.ts`, `types.ts`, `lib/hooks/use-save-product-mutation.ts`
- Create `components/pos/pos-addon-picker-dialog.tsx`; modify `lib/hooks/use-pos-cart-store.ts`, `use-pos-cart.ts`, `use-pos-add-to-cart.ts`, `use-pos-scan.ts`, `use-pos-held-transactions.ts`, `pos-sale-writer.ts`, `use-pos-product-filter.ts`, `components/pos/pos-product-list.tsx`, `pos-cart.tsx`, `pos-cart-item.tsx`, `cart-to-receipt-transaction.ts`, `sale-to-receipt-transaction.ts`, `receipt-view.tsx`, `transaction-details-dialog.tsx`, `transaction-items-view.tsx`, `online-orders-modal.tsx`, `lib/hooks/use-fulfill-online-order-mutation.ts`
- Modify `components/pos/return-dialog.tsx`, `lib/hooks/use-return-selection.ts`, `lib/hooks/use-process-return-mutation.ts`
- Modify `lib/constants/did-you-know-tips-catalog.ts`, `e2e/restaurant-menu-items.spec.ts`

### Web (`web/`)
- Modify `lib/types/storefront.ts`, `lib/store/use-cart-store.ts`, `lib/store/use-cart-repricing.ts`, `lib/storefront-cart-lines.ts`, `lib/storefront-messages-en.ts`, `lib/storefront-messages-fr.ts`
- Create `components/storefront/addon-picker-dialog.tsx`; modify `components/storefront/product-card.tsx`, `storefront-cart.tsx`, `checkout-form.tsx`, `order-confirmation.tsx`
- Modify `lib/guides/inventory-guides.ts`, `lib/guides/pos-guides.ts`, `lib/guides/storefront-guides.ts`, `__tests__/guides.test.ts`

---

## Tasks

### Server Track (`laravel-server/`)

- [ ] **Task 1: Server migration, `ProductAddon` model, and fillable/relation updates**
  - Create `database/migrations/2026_12_06_000001_add_product_addons_and_line_parent_columns.php`:
    - `product_addons`: `id` (`uuid()->primary()`), `store_id` (`uuid()->nullable()->index()`), `parent_product_id` (`uuid()->index()`), `addon_product_id` (`uuid()->index()`), `price_override` (`decimal(10, 2)->nullable()`), `sort_order` (`integer()->default(0)`), `timestamps()`, `softDeletes()`, `_version` (`integer()->default(1)`), `_synced` (`boolean()->default(0)`), `_synced_at` (`timestamp()->nullable()`), `_deleted` (`boolean()->default(0)`), plus index `['parent_product_id', 'addon_product_id']`.
    - `sale_items.parent_line_id` (`uuid()->nullable()->index()`).
    - `online_order_items.parent_line_id` (`uuid()->nullable()->index()`).
    - `return_items.sale_item_id` (`uuid()->nullable()->index()`).
  - Create `app/Models/ProductAddon.php` (soft deletes, `$guarded = []`, casts for `price_override => float`, `sort_order => integer`; `booted()` hook marking `parentProduct?->store?->markStorefrontDirty()` on saved/deleted).
  - Update `Product.php` (`STOREFRONT_PUBLISHED_FIELDS` includes `'is_addon'`; `addonLinks()` ordered by `sort_order`), `SaleItem.php` (`$fillable` adds `'product_name'`, `'parent_line_id'`; `parentLine()` / `addonLines()`), `OnlineOrderItem.php` (`$fillable` adds `'parent_line_id'`; `addonLines()`), `SaleReturnItem.php` (`$fillable` adds `'sale_item_id'`).
  - **Tests (`ProductAddonsSyncTest.php`):** model relations, `ProductAddon` dirtying parent store's storefront on save/delete, migration rollback cleanly drops columns/table.

- [ ] **Task 2: Sync engine registration, tenant scoping, ownership validation & `PurgedUserRowSweeper`**
  - `SyncController.php`: add `'product_addons'` to `pull()` `$tables` and `getModelForTable()`; pass `product_addons` through write validation.
  - `PushPayloadNormalizer.php`: add `'product_addons'` to `STORE_ID_BACKFILL_TABLES`.
  - `PullTenantScope.php`: scope `'product_addons'` to `Product::withTrashed()->select('id')->whereIn('store_id', $storeIds)` on `parent_product_id` (matching `stock_batches` tombstone rules).
  - `SyncWriteAuthorizer.php`: add `'product_addons' => 'parent_product_id'` to `PARENT_KEYS`, resolve store via `parent_product_id -> products.store_id`, and reject `product_addons` writes where `addon_product_id` belongs to another tenant/store or `parent_product_id === addon_product_id`.
  - `CountsSyncedTableRows.php`: register `'product_addons'` with matching tenant scoping.
  - `PurgedUserRowSweeper.php`: add `'product_addons'` sweeping both `parent_product_id` and `addon_product_id`.
  - `SyncSchemaParityTest`: confirm alignment once client schema is added in Task 7.
  - **Tests:** extend `TenantIsolationTest` / `ProductAddonsSyncTest` / `PurgedUserRowSweeper` test for cross-tenant link refusal, tombstone pull, and purge cleanup.

- [ ] **Task 3: Activate `is_addon` in `ProductBehaviourGuard` & exclude add-ons from caps/trim/catalog**
  - Update `ProductBehaviourGuard.php`:
    - Permit `is_addon = true` for `restaurant` stores; revert to `true -> null` for known non-restaurant stores (`belongsToKnownNonRestaurant()`).
    - Enforce: a product that already has active (`_deleted = false`, `deleted_at IS NULL`) `product_addons` child rows cannot be saved with `is_addon = true` (guard reverts `is_addon` to `null` and stamps withheld); pushing a `product_addons` link whose parent has `is_addon = true` or whose addon has `is_addon != true` is refused in `$failed`.
  - Exclude `is_addon = true` in:
    - `StorefrontListingCap::listedSellable()` and `withholdsListing()` (when `$model->getAttribute('is_addon')` is true, never withhold or consume a slot).
    - `StorefrontListingTrimmer::rankedGroups()` (do not rank, trim, or relist add-on rows).
    - `StorefrontCatalogService::storeProducts()` (add-ons never appear in landing cards, catalog search, category chips, `?ids=`, or best sellers).
  - **Tests (`ProductBehaviourGuardTest.php`, `StorefrontAddonsCapAndCatalogTest.php`):** `is_addon` allowed on restaurant, reverted on pharmacy, does not use a Starter (50) / Pro (300) slot, excluded from catalog & best sellers, mutual exclusion between being an add-on and having children.

- [ ] **Task 4: Expose linked add-ons on `StorefrontProductResource` and update `StorefrontCheckoutService` & `StorefrontPaymentIntent`**
  - Eager-load active `addonLinks.addonProduct` (`_deleted = 0`, not soft-deleted, `is_addon = true`, same store) in `StorefrontCatalogService` landing/catalog/`getProduct` payloads; expose `variant_group`, `track_stock`, `is_addon`, and `addons` array (`{ id, name, strength, selling_price, effective_price, is_available, in_stock, track_stock }`) in `StorefrontProductResource.php`. Note add-ons remain visible with `"Temporarily unavailable"` badge/disabled checkbox inside the picker if `is_available === false` or tracked stock `<= 0`.
  - Update `StorefrontCheckoutRules::itemRules()` to accept optional `items.*.addons` (`product_id`, `quantity >= 1`).
  - Update `StorefrontCheckoutService::priceCart()`:
    - Reject root `items.*.product_id` where `is_addon = true` (422 `"Add-ons cannot be ordered on their own."`).
    - Validate every `addons[]` entry belongs to `product_addons` for that parent, is `is_addon = true`, belongs to the same store, and is `is_available !== false`.
    - Price each addon via `link->price_override ?? addonProduct->selling_price`.
    - Preserve parent-child metadata in returned `$orderItems` (e.g. `_client_parent_key` on parent and `_parent_key` on children, stripped cleanly on `OnlineOrderItem` insert where parent rows are created individually to obtain real UUIDs before inserting child rows with `parent_line_id`).
  - Update `StorefrontCheckoutService::checkAvailability()`:
    - Sum requested units per `product_id` across all root items and add-ons before checking `availableQuantity($store, $productId)` (skipping `track_stock === false`, still enforcing `is_available !== false` on every product).
  - Update `StorefrontPaymentIntent::cartFingerprint()`:
    - Canonicalize both raw nested `items` and flattened `$orderItems` so Paystack initialization, callback/webhook verification, and `refundUnfulfillableCheckout` compare parent + child counts identically.
  - **Tests (`StorefrontAddonCheckoutTest.php`):** standalone addon refused (422), unlinked addon refused (422), `price_override` used instead of client price or base price (`$0` allowed), hidden `show_online = 0` linked addon still accepted through parent, aggregated tracked addon stock across two parents (422 + Paystack auto-refund if exceeded), `online_order_items.parent_line_id` persisted, Paystack fingerprint matches submitted vs priced shapes.

- [ ] **Task 5: Server order tracking, confirmation email & recent transaction lines nesting**
  - `StorefrontInteractionService::trackOrder()`: include `id` and `parent_line_id` on returned `items`.
  - `resources/views/emails/storefront/_order_summary.blade.php`: sort parents before children and indent child add-on rows under their parent.
  - `app/Services/Web/RecentTransactionLines.php`: select `COALESCE(sale_items.product_name, products.name)`, filter `whereNull('sale_items.deleted_at')`, and return `parent_line_id` ordered beneath parent.
  - **Tests (`OnlineOrderAddonsTest.php`, `RecentTransactionLinesTest`):** `trackOrder` returns `parent_line_id`, confirmation mail renders child add-ons indented under parent.

### Client Schema & Sync Track (`client/`)

- [ ] **Task 6: SQLite schema, migrations, wipe/force-sync & push chunk ordering**
  - Update `lib/db/schema.ts`: add `product_addons` table (`id, store_id, parent_product_id, addon_product_id, price_override, sort_order, created_at, updated_at, _version, _synced, _synced_at, _deleted`), `sale_items.parent_line_id`, and `return_items.sale_item_id`.
  - Update `lib/db/schema-migrations.ts`: add `"product_addons"` to `STORE_SCOPED_TABLES`, add `ensureProductAddonsTable()`, add column migrations for `sale_items.parent_line_id` and `return_items.sale_item_id`, add `READ_PATH_INDEXES` for `product_addons(parent_product_id)`, `sale_items(parent_line_id)`, `return_items(sale_item_id)`.
  - Update `lib/db/core.ts` (`LOCAL_WIPE_TABLES`) and `lib/db/force-sync.ts` (`FORCE_SYNC_TABLES`) to include `"product_addons"`.
  - Update `lib/db/sync-engine/push-queue-prep.ts`: sort `categories -> products -> product_addons -> sales -> parent sale_items -> child sale_items -> sale_item_batches -> returns -> return_items`, keeping newly queued parent-child pairs coherent across chunks.
  - **Tests (`menu-item-schema-migration.test.ts`, `push-queue-prep` test, Laravel `SyncSchemaParityTest`):** clean migration on existing v-1 DB, column parity across SQLite & Laravel.

### Client Catalog & Product Form Track (`client/`)

- [ ] **Task 7: Queries for `product_addons`, visibility exclusion, and standalone POS hiding**
  - Create `lib/db/queries/product-addons.ts`: `getAddonsForProduct(parentId)`, `getAddonsMapForStore(storeId)`, `saveProductAddonsForParent(parentId, storeId, links)` (sync-tracked insert/update/soft-delete), `copyAddonsToCategory(sourceLinks, categoryId, excludeProductId, storeId)` (one-time snapshot copy excluding `is_addon = 1`).
  - Update `lib/db/queries/products.ts` (`getProductsWithStock` selects `is_addon` + linked addon count) & `use-pos-product-filter.ts` (hide `is_addon === true` from POS Products grid so add-ons aren't sold standalone, while keeping them searchable/visible in Catalog).
  - Update `lib/db/queries/product-visibility.ts`: exclude `COALESCE(is_addon, 0) = 1` in `countListedProducts()`, `previewBulkListing()`, and `setProductsShowOnline()`.
  - **Tests (`product-visibility-size-groups.test.ts` extension, `product-addons-queries.test.ts`):** cap ignores add-ons, bulk publish skips add-ons, POS grid hides add-ons.

- [ ] **Task 8: Product form `is_addon` switch, linked add-ons editor & Copy/Apply shortcuts**
  - Update `lib/types/product.ts`, `components/products/types.ts`, `add-product-form-state.ts`, `use-save-product-mutation.ts` (remove `delete localPayload.is_addon;` line 32; support `is_addon: 1 | null` only when `restaurant`, and persist `product_addons` cleanly using a pre-generated product UUID on Add).
  - Create `components/products/menu-item-addons-editor.tsx` (< 300 lines) and wire into `ProductMenuItemFields`:
    - `"Is an add-on"` switch (restaurant stores; disabled if item has linked child add-ons; if non-restaurant store already has `is_addon`, allow switching off).
    - Linked add-ons selector (`addon_product_id` list of `is_addon = 1` items, optional `price_override`, sort order up/down, remove).
    - **"Copy add-ons from another item"** dropdown/dialog and **"Apply to menu section"** action (using custom AlertDialog confirmation, no `window.confirm`).
  - **Tests (`product-form-menu-item-fields.test.tsx`, `save-product-track-stock.test.ts` updated):** toggling `is_addon`, adding/removing/overriding add-ons, copying from item & applying to section, preventing add-on from linking children or self.

### Client POS, Receipts, Online Orders & Partial Returns Track (`client/`)

- [ ] **Task 9: POS cart instance IDs, aggregated stock, add-on picker & held carts**
  - Update `lib/hooks/use-pos-cart-store.ts` & `use-pos-cart.ts`:
    - Each root line gets a unique instance `id` (`cartLineId`) + `product_id`; child add-ons store `parent_cart_line_id`, `per_unit_qty`, and `price_override`.
    - Scaling parent quantity updates linked children proportionally (`child.quantity = child.per_unit_qty * newParentQty`). Removing parent removes children (with atomic multi-row Undo).
    - `repriceCartFromCatalog` resolves by `product_id`, preserving `price_override` when non-null.
    - `updateQuantity` resolves product by `currentItem.product_id || id` and validates tracked stock using summed demand per `product_id` across the whole cart.
    - Refactor `updateCartSpotSourcing` away from mutating `id` to `:spot_sourced` suffix (use `is_spot_sourced` flag + separate instance `id`, keeping root-parent safety).
  - Update `use-pos-add-to-cart.ts` & create `components/pos/pos-addon-picker-dialog.tsx`:
    - If a tapped item has linked `product_addons`, open the add-on picker (pre-showing base item price, optional extras with checkboxes/qty/override prices, and "Add with extras" / "Just this item"). Selecting matching add-on configuration increments that existing cart instance; different configurations add a new cart instance.
    - Refuses picking unavailable (`is_available === false`) or out-of-stock tracked add-ons inside the picker.
  - Update `pos-product-list.tsx` (`cartQuantityMap` sums by `product_id`), `pos-cart.tsx` & `pos-cart-item.tsx` (render child add-ons indented below parent with price & edit-extras trigger).
  - Update `use-pos-held-transactions.ts`: preserve `id`, `product_id`, `parent_cart_line_id`, `per_unit_qty`, `price_override` across Hold/Recall and prune orphaned children if a parent vanished.
  - **Tests (`pos-cart-addon-instances.test.tsx`, `pos-cart-reprices-from-catalog.test.ts`, `pos-spot-sourcing*.test.ts`):** two pizzas with different extras stay separate instances, proportional scaling, price_override survives catalog reprice & reseller toggle, aggregated stock across two parents blocks oversell, held cart preserves links, spot sourcing unaffected.

- [ ] **Task 10: Checkout `parent_line_id` persistence, receipts, online-order fulfillment & SQLite reports**
  - Update `lib/db/queries/inventory-sale-stock.ts` (`writeSaleItemStock` / `recordSaleItemStock` accepts optional `parentLineId` and writes `sale_items.parent_line_id`) and `lib/hooks/pos-sale-writer.ts` (insert parents first, map parent `cartLineId -> created saleItemId`, pass `parentLineId` when inserting children; keep `$0` / `price_override` prices intact cleanly).
  - Create `lib/utils/sale-lines-hierarchy.ts`: `orderSaleLinesHierarchy()` keeping parent lines in order with children immediately beneath their parent.
  - Update `lib/db/queries/sales.ts`, `cart-to-receipt-transaction.ts`, `sale-to-receipt-transaction.ts`, `receipt-view.tsx`, `proforma-preview-dialog.tsx`, `transaction-details-dialog.tsx`, `transaction-items-view.tsx`: indent/prefix child add-ons under parent across receipt, proforma, thermal/A4 printouts, and transaction details.
  - Update `online-order.ts`, `online-orders-modal.tsx`, `use-fulfill-online-order-mutation.ts`:
    - Aggregate `findOnlineOrderStockGaps()` requested qty per `product_id`.
    - Order parents/children visually in modal; map `OnlineOrderItem.id -> created SaleItem.id` for `parent_line_id` on fulfilment.
  - Update `sale-line-summary-sql.ts` so summary item counts (`SALE_UNIT_COUNT_SQL`) count parent/standalone items cleanly (without inflating dish count by topping count).
  - **Tests (`pos-sale-addon-persistence.test.ts`, `use-fulfill-online-order-mutation.test.ts`):** `sale_items.parent_line_id` points to parent, tracked addon deducts FEFO while untracked dish records `cost_price = NULL`, aggregated fulfilment stock gap catches shared tracked drinks, receipt orders children under parents.

- [ ] **Task 11: Paired Partial Returns (`return_items.sale_item_id`)**
  - Update `lib/db/queries/sales.ts` (`getTransactionDetails` computes `returned_quantity` per `sale_items.id` using `ri.sale_item_id = si.id`, with legacy fallback only for `ri.sale_item_id IS NULL`).
  - Update `lib/db/queries/returns.ts` (`recordReturn` & `recordReturnDisposition`): store `sale_item_id` on every new `return_items` row; scope `alreadyProcessed` stock restoration checks by `sale_item_id` when present (preserving `sale_item_batches` layer restoration for tracked add-ons and skipping restock for untracked lines).
  - Update `components/pos/return-dialog.tsx` & `lib/hooks/use-return-selection.ts`:
    - Display parent lines with indented child add-on rows under them.
    - Key return selection state by `sale_item_id` (parent dish line IDs vs individual child add-on line IDs) so two parents with identical `addon_product_id` can be returned independently!
    - Provide quick toggle/action when selecting a parent (`Also select linked extras`) while still allowing: (a) returning parent + extras, (b) returning parent only (extras kept), or (c) returning individual extras only.
  - Update `reports.ts`, `bi-metrics.ts`, `report-trends.ts`, `sales.ts`: prefer `ri.sale_item_id = si.id` for `returned_cogs` joins with legacy `(sale_id, product_id)` fallback when `ri.sale_item_id IS NULL`.
  - **Tests (`return-paired-addons.test.tsx`, `sales-returned-quantity.test.ts`):** exact partial-return scenarios from design §6.6 — (1) return pizza only, (2) return 1 of 2 extras on a single pizza, (3) return extras on pizza #1 without altering returnable cap on pizza #2, (4) proportional discount/tax & loyalty clawback math, (5) `$0` add-on returns cleanly, (6) tracked add-on restores correct `sale_item_batches` layer while untracked parent does not restock.

### Web Storefront Track (`web/`)

- [ ] **Task 12: Web cart instance IDs, repricing, add-on picker, checkout & order confirmation**
  - Update `web/lib/types/storefront.ts`: add `variant_group`, `track_stock`, `is_addon`, `addons` to `StorefrontProduct` and `id`, `parent_line_id` to order items.
  - Update `web/lib/store/use-cart-store.ts` (`version: 3` persist migration): instance `lineId`, `productId`, `addons[]`, matching config merge, increment/decrement/remove, clear.
  - Update `web/lib/store/use-cart-repricing.ts`: fetch `/products?ids=` using deduplicated root `productId`s (never `lineId`!), refresh parent prices AND linked addon `effective_price`, drop unavailable/removed items/addons safely.
  - Create `web/components/storefront/addon-picker-dialog.tsx` & wire into `product-card.tsx`: when a product has linked `addons`, clicking `+` opens picker (showing availability/stock status per add-on, `price_override`, quantity per unit); without add-ons, one-tap `+` stays instant.
  - Update `web/components/storefront/storefront-cart.tsx` & `checkout-form.tsx` & `web/lib/storefront-cart-lines.ts`: render chosen add-ons under each cart/summary row, emit `{ product_id, quantity, addons: [...] }` to `/checkout/initialize` and `/checkout`, keep `PendingCheckout` storage compatible.
  - Update `web/components/storefront/order-confirmation.tsx` + `storefront-messages-{en,fr}.ts`: nest child add-ons cleanly beneath their parent in both confirmation UI and formatted WhatsApp order text (`"2 x Margherita Pizza (Large) (+ 2 x Extra Cheese)"`).
  - **Tests (`storefront-addon-cart.test.tsx`, `checkout-redirect-and-reprice.test.tsx`, `checkout-form.test.tsx`, `order-confirmation.test.tsx`):** instance deduplication, repricing preserves `price_override` & doesn't delete on `lineId`, checkout payload includes nested `addons`, confirmation & WhatsApp message nest children cleanly.

### Docs, Tips, Guides & Final Verification Track

- [ ] **Task 13: Documentation, guides, tips & Playwright E2E coverage**
  - Update `web/lib/guides/{inventory-guides,pos-guides,storefront-guides}.ts` (+ `__tests__/guides.test.ts` count if adding guide/sections): document `is_addon`, linking add-ons with price overrides, Copy/Apply shortcuts, POS & online add-on picker, and partial returns of items with extras.
  - Update `client/lib/constants/did-you-know-tips-catalog.ts`: add tip for linked add-ons & menu extras (`manage_products`, `"In restaurant stores"`).
  - Update `docs/FEATURE_LIST.md`, `docs/SYSTEM_FEATURES_DOCUMENTATION.md`, `docs/FEATURE_ROADMAP_SPEC.md` (move 1B out, keep Phase 2 & `Later`), `docs/state-machines/{01-pos-cart-and-sales,12-storefront-orders-and-intents}.md`, `{laravel-server,client,web}/AGENTS.md`, `docs/project-knowledge/decision-log.md` (`DEC-011`), `docs/project-knowledge/action-register.md`.
  - Extend `client/e2e/restaurant-menu-items.spec.ts`: cover configuring an add-on product + linking to parent dish, picking add-ons at POS, cash sale + receipt snapshot indentation, and partial return (pizza only vs add-on only).

- [ ] **Task 14: Pre-merge verification**
  - `laravel-server`: `php artisan test`, `composer run analyse`, `./vendor/bin/pint --test` (plus owner-approved `php artisan migrate`).
  - `client`: `npx tsc --noEmit`, `npx vitest run`, `eslint`, Playwright E2E, plus owner-approved `npm run test:schema`.
  - `web`: `npx tsc --noEmit`, `npx vitest run`, `eslint`.
  - Logged-in browser checks across owner / sales_staff / auditor and mobile (`375px`) + desktop (`1280px`) viewports.
