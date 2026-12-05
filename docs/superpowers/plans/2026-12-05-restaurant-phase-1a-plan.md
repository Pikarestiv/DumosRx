# Restaurant Phase 1A (Menu-Item Foundation) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a `restaurant` store sell made-to-order items that do not track stock, mark any store's item temporarily unavailable, show sizes everywhere a line is named, snapshot the sold description on `sale_items`, and count a size group as one online listing slot, without changing pharmacy behaviour.

**Architecture:** Five new nullable columns (`products.track_stock`, `products.is_available`, `products.variant_group`, `products.is_addon`, `sale_items.product_name`), NULL meaning the old behaviour. The server enforces the rules at the sync push choke point (a guard beside the existing listing-cap withhold) and at storefront checkout; the client takes the existing no-batch branch in `writeSaleItemStock` for untracked items; the listing cap counts `COALESCE(variant_group, id)` groups and trims/relists whole groups.

**Tech Stack:** Laravel 11 (PHPUnit, sqlite `:memory:` tests), Next.js/Tauri client (sql.js, Vitest), Next.js web storefront (Vitest).

**Spec:** `docs/superpowers/specs/2026-12-05-restaurant-menu-items-design.md` (approved 2026-12-05, commit 780dae60). Phase 1B (add-ons, `parent_line_id`, cart instance ids, partial returns), phase 2 (size picker), recipes, kitchen tickets, any SyncGate minimum-version block, any `product_addons` pull gate and the Tauri updater are **out of scope**.

## Global Constraints

- NULL or 1 = tracked / available / normal item; only an explicit `0` (or `1` for `is_addon`) changes behaviour. Never use PHP `empty()` on these columns (`empty(0) === true`).
- `track_stock = 0` is accepted only for stores whose `StoreTypes::normalize(store_type) === 'restaurant'`; `is_addon = 1` is refused for every store until 1B.
- Business availability (`is_available = 0`) is enforced at the till cart and at storefront checkout for every store type. Inventory availability is skipped only when `track_stock = 0`.
- Push must never refuse a sale row because of these flags (stale tills' offline sales must land).
- Missing cost on an untracked item is "Unknown", never zero cost and never 100% profit; no `standard_cost` column in 1A (owner, 2026-12-05). Pharmacy and other tracked items (including spot-sourced lines with cost 0) keep today's maths.
- Availability wording is independent of inventory: an item can be Available with 0 stock and Unavailable with stock. Till terms: restaurant = "Available" / "Sold out", every other store type = "Available" / "Unavailable". Storefront non-restaurant wording = "Unavailable".
- Any user with `process_sales` may toggle `is_available` (`manage_products` not required); the toggle writes an `audit_logs` row through `update()`.
- Online-order fulfilment on the till never refuses a line because it was marked unavailable after the customer ordered (the order is already accepted/paid).
- Backward compatibility is kept minimal (about 3 customers, 9 PWAs, no restaurants): no pull re-wind, no version gate.
- `.agents/AGENTS.md`: files < 350 lines where you create them; no explanatory comments; dates `DD/MM/YYYY`; no `window.confirm`; one-sentence Conventional Commit, no body.
- Commit messages in this plan carry no `Co-Authored-By` trailer (owner rule).
- Deploy order: Laravel (migration + guards + checkout) → web storefront → client. The web and client must tolerate a server response without the new fields (treat missing as NULL).
- **Never run `php artisan migrate` against the local MySQL, nor `npm run test:schema` (it reads local MySQL through tinker and only passes once the migration is applied), without the owner's explicit approval (`.agents/AGENTS.md` §12).** `php artisan test` is safe (sqlite `:memory:`). Never touch production.

## Review Focus

1. **Size-group key spelling.** MySQL compares `variant_group` case-insensitively, SQLite case-sensitively, so "Pizza " and "pizza" would count as one group on the server and two on the till. Normalise to `trim` + lowercase on both write paths (Task 4, Task 13) and pin it in both packages' tests.
2. **Item marked unavailable while already in a cart or a held sale.** The cart refuses to add it; the sale writer refuses to complete a sale containing it, including a resumed held sale (Task 11 tests) so the cashier sees why.
3. **An online order containing an untracked or later-unavailable item reaches the till.** `findOnlineOrderStockGaps` would report every untracked line as a gap, and an availability check there would strand a paid order; Task 10 pins that neither happens.
4. **A full-row resend from a device whose local row still has `track_stock` NULL** (force-sync or identity reconcile). Version checks should keep the server's `0`; Task 2 pins it for the equal-version and lower-version cases.
5. **Receipt reprint of a sale made before the update** (`sale_items.product_name` NULL) must show the live name and, outside pharmacies, the live size, without ever showing the size twice for a new snapshot (Task 9).

---

## Design vs. code disagreements found while planning (resolved in the tasks)

| Design says | Code says | Plan does |
|---|---|---|
| A-455: `PushRowWriter :57-64` "repeats the reset after the fill" | `applyNotNullColumnDefaults()` (`PushRowWriter.php:58-63`) works on the model after `forceFill`; on UPDATE the model already holds the stored value, so it only fills a genuinely empty column. The reset comes from `PushPayloadNormalizer::normalizePushPayload()` lines 151-156 injecting `pack_size = 1` / `unit_of_measure = 'piece'` into the payload. | Task 2 deletes the normaliser's product default block; the model-level fill in `PushRowWriter` keeps INSERTs NOT NULL-safe. Tests prove both. |
| Listing cap lives in `StorefrontListingTrimmer` / `StorefrontCatalogService` | The count and the over-cap refusal live in `app/Services/Storefront/StorefrontListingCap.php` (`listedCount()`, `withholdsListing()`); the catalog service has no cap logic. The till has its own counts in `client/lib/db/queries/product-visibility.ts`. | Task 5 changes `StorefrontListingCap` + `StorefrontListingTrimmer`; Task 14 changes the client counts. |
| `storefront-appearance.tsx` is a web file | It is `client/components/settings/store/storefront-appearance.tsx` (`presetFor()`). | Task 3 edits the client file. |
| Terminology Map can rename catalog → Menu, "In stock" → "Available", "Out of stock" → "Sold out" | `client/lib/context/store-terminology.ts` has only five keys: `product`, `products`, `registration_number`, `category`, `stock`. | Owner decision: Task 11 adds `available`, `unavailable`, `unavailable_toast`, `mark_available`, `mark_unavailable` (restaurant: Available / Sold out; others: Available / Unavailable), independent of inventory status; Task 17 maps the five existing keys for restaurants. A "catalog" key is not added (no till screen uses that word as a term). |
| Client pull window is rewound "via `rewindPullWindow`" when the columns are added | No server row has a non-NULL value in the new columns until an updated till or the updated server writes one, so an old till's dropped columns lose nothing. | Owner decision: no re-pull work. Design §8 item 4 updated. |
| "Bump `_version` / `_synced_at` on any non-sync endpoint writing `is_available`" | No server endpoint outside sync push writes `products.is_available` (checked `app/Http/Controllers`, `app/Services`; only the listing cap/trimmer and admin catalog repair write products, all via `SyncRowStamp::for('products')`). | Nothing to build; Task 18 records the rule in `laravel-server/AGENTS.md`. |
| Unknown profit for "an untracked item with no cost price" | `products` has no `cost_price` column on either side (dropped 2026-06-28); cost comes only from batches, and an untracked item has none. Six COGS readers treat NULL cost as 0. | Owner decision: every untracked line is uncosted in 1A and shows "Unknown"; no `standard_cost` column. Task 10 writes `cost_price = NULL` for `track_stock = 0` lines only; Task 15 changes every COGS reader. |
| Design §6.2 / §9 "switching tracked to untracked is blocked while stock is on hand" (no layer named) | (new) | Owner decision: enforced on the till (Task 13) and on the server (Task 4). |
| A-441 out of scope | `listedCount()` and `rankedIds()` count `is_controlled = 1` rows; Task 5 rewrites both. | Owner decision: fixed in Task 5 (server) and Task 14 (till). The other half of A-441 (an INSERT omitting `show_online` takes the MySQL default true while `withholdsListing()` reads the null attribute) stays out of scope as a follow-up. |
| Storefront WhatsApp text shows the size | The text is built from the order lookup's `product_name`, which `StorefrontInteractionService` (line 69) fills from the live `products.name`; `online_order_items` has no name snapshot. | Task 6 appends the size there for non-pharmacy stores; no online-order snapshot column in 1A. |
| `sale_items.product_name` column name | Four till queries in `client/lib/db/queries/sales.ts` do `si.*, m.name as product_name`: `getSaleItems` (line 14), `getTransactionDetails` (24) and its fallback (76), and `getDailyCloseData`'s items query (281). Adding a column called `product_name` makes `si.*` and the alias collide; which one wins depends on the driver. | Task 9 renames the join alias (`live_name`), selects the snapshot as `snapshot_name`, resolves `product_name` in TypeScript, and pins it with a test. Keeping the design's name; see open question 3. |
| The storefront hides out-of-stock by `in_stock` | `web/lib/storefront-product.ts` `stockHint()` reads `stock_quantity` first, so an untracked item with 0 batches would show "Out of stock" and disable Add. | Task 6 omits `stock_quantity` for untracked items; Task 16 adds `is_available` to `stockHint()`. |
| (not in design) | `Product::STOREFRONT_PUBLISHED_FIELDS` decides what dirties the baked storefront HTML; it lacks `strength` today and would lack `is_available` / `track_stock`. | Task 1 adds them so a sold-out toggle reaches the published page. |
| (not in design) | `client/lib/hooks/use-fulfill-online-order-mutation.ts` `findOnlineOrderStockGaps()` blocks fulfilment of any line without batches. | Task 10 skips untracked lines. |
| Order "Laravel StoreTypes first, … restaurant type/terminology later" | `client/__tests__/store-types.test.tsx` and `web/__tests__/store-types.test.tsx` parse `StoreTypes::IDS` and fail the moment the server list changes; the server guard (Task 4) needs `'restaurant'` to survive `StoreTypes::normalize()`. | Task 3 adds the type to all three allow-lists and the preset default in one commit; terminology and copy follow in Tasks 16-17. |

---

## File map

Laravel (`laravel-server/`)
- Create `database/migrations/2026_12_05_000001_add_menu_item_columns_to_products_and_sale_items.php`
- Modify `app/Models/Product.php` (casts, `STOREFRONT_PUBLISHED_FIELDS`, `scopeInStockFirstAt`)
- Modify `app/Services/Sync/PushPayloadNormalizer.php` (delete lines 150-155 product defaults)
- Create `app/Services/Sync/ProductBehaviourGuard.php`
- Modify `app/Http/Controllers/Api/App/SyncController.php` (two call sites next to `withholdsListing`, lines ~320 and ~501)
- Modify `app/Support/StoreTypes.php`, `app/Support/StorefrontThemes.php`
- Modify `app/Services/Storefront/StorefrontListingCap.php`, `StorefrontListingTrimmer.php`, `StorefrontCheckoutService.php`, `StorefrontInteractionService.php`
- Modify `app/Http/Resources/StorefrontProductResource.php`
- Modify `app/Services/Sync/OversellCompensationService.php`
- Tests (create): `tests/Feature/MenuItemColumnsSyncTest.php`, `tests/Feature/ProductPartialUpdateDefaultsTest.php`, `tests/Feature/ProductBehaviourGuardTest.php`, `tests/Feature/StorefrontSizeGroupListingCapTest.php`, `tests/Feature/StorefrontMenuItemAvailabilityTest.php`; extend `tests/Feature/CompensateOversellsTest.php`

Client (`client/`)
- Modify `lib/db/schema.ts`, `lib/db/schema-migrations.ts`, `lib/types/product.ts`, `lib/types/sale.ts`
- Modify `lib/constants/store-types.ts`, `lib/context/store-terminology.ts`, `components/settings/store/storefront-appearance.tsx`
- Create `lib/utils/sale-line-label.ts`
- Modify `lib/db/queries/inventory-sale-stock.ts`, `lib/hooks/pos-sale-writer.ts`, `lib/hooks/use-fulfill-online-order-mutation.ts`, `lib/db/queries/returns.ts`, `lib/db/queries/sales.ts`, `lib/db/queries/sale-line-summary-sql.ts`, `components/pos/sale-to-receipt-transaction.ts`, `components/pos/cart-to-receipt-transaction.ts`
- Modify `lib/db/queries/products.ts` (`getProductsWithStock`), `lib/hooks/use-pos-system.ts`, `lib/hooks/use-pos-cart.ts`, `components/pos/pos-product-card.tsx`, `components/pos/barcode-disambiguation-dialog.tsx`, `components/activity-log/describe-activity.ts`, `lib/db/queries/stock-transfer-dest-product.ts`
- Modify `lib/db/queries/inventory-alerts.ts`, `lib/db/queries/inventory-stats.ts`, `lib/db/batch-quantity.ts`, `lib/db/sync-engine/stock-integrity.ts`, `lib/db/queries/procurement.ts`
- Modify `lib/hooks/use-save-product-mutation.ts`, `components/products/product-additional-details-fields.tsx`, `components/products/add-product-form-state.ts`, `components/products/types.ts`
- Modify `lib/db/queries/product-visibility.ts`
- Create `lib/db/queries/uncosted-sql.ts`, `lib/utils/sale-line-profit.ts`; modify `lib/db/queries/reports.ts`, `lib/db/queries/bi-metrics.ts`, `lib/hooks/use-bi-data.ts`, `lib/db/queries/finance.ts`, `lib/hooks/use-finance-data.ts`, `lib/db/queries/report-trends.ts`, `lib/hooks/use-daily-close-data.ts`, `components/pos/transaction-summary-grid.tsx`
- Modify `lib/constants/did-you-know-tips-catalog.ts`

Web (`web/`)
- Modify `lib/constants/store-types.ts`, `lib/storefront-themes.ts`, `lib/types/storefront.ts`, `lib/storefront-product.ts`, `lib/storefront-copy.ts`, `lib/storefront-messages-en.ts`, `lib/storefront-messages-fr.ts`, `components/storefront/product-card.tsx`, `components/storefront/ordering-steps.tsx`, `components/storefront/featured-products.tsx`, `components/storefront/storefront-catalog-view.tsx`, `lib/guides/storefront-guides.ts`, `lib/guides/inventory-guides.ts`, `lib/guides/pos-guides.ts`

---

## Task 1: Server columns, model casts and published fields

**Files:**
- Create: `laravel-server/database/migrations/2026_12_05_000001_add_menu_item_columns_to_products_and_sale_items.php`
- Modify: `laravel-server/app/Models/Product.php` (`$casts`, `STOREFRONT_PUBLISHED_FIELDS`)
- Test: `laravel-server/tests/Feature/MenuItemColumnsSyncTest.php`

**Interfaces:**
- Produces: `products.track_stock` (boolean, nullable, no default), `products.is_available` (boolean, nullable, no default), `products.variant_group` (string 100, nullable, index `(store_id, variant_group)`), `products.is_addon` (boolean, nullable, no default), `sale_items.product_name` (string 255, nullable). `Product` casts the three flags to `boolean` (NULL stays NULL).

- [ ] **Step 1: Write the failing tests** (copy the push/pull helpers from `tests/Feature/StorefrontOnlineListingCapTest.php::push()`)
  - `test_a_pushed_product_insert_keeps_the_menu_item_columns`: push INSERT with `track_stock: 0, is_available: 0, variant_group: 'margherita', is_addon: null` for a store whose `store_type` is `'restaurant'` → `products` row has `track_stock === false`, `is_available === false`, `variant_group === 'margherita'`, `is_addon === null`. Set the store's type with `DB::table('stores')->update(['store_type' => 'restaurant'])` in setUp so the test keeps passing once Task 4's guard exists.
  - `test_a_product_pushed_without_the_new_columns_stores_null_for_each`: INSERT with no new keys → all four columns `null`.
  - `test_a_pulled_product_carries_the_new_columns`: pull `products` → the row's JSON has `track_stock`, `is_available`, `variant_group`, `is_addon` keys.
  - `test_a_pushed_sale_item_keeps_its_product_name_snapshot`: push `sale_items` INSERT with `product_name: 'chicken pizza – Medium'` → stored verbatim; a second sale item without the key stores `null`.
  - `test_marking_a_product_unavailable_dirties_its_storefront`: an `online_store_enabled` store, update `is_available` to false through `Product::update()` → `stores.storefront_dirty_at` is not null. Same for `strength`.

- [ ] **Step 2: Run to verify failure**
  Run: `cd laravel-server && php artisan test --filter=MenuItemColumnsSyncTest`
  Expected: FAIL (`no such column: track_stock` / `product_name`).

- [ ] **Step 3: Implement**
  Migration `up()` adds the five columns with `->nullable()` and no `->default()`, `after('show_online')` for the products columns and `after('product_id')` for `product_name`; `down()` drops them (index first). Add `'track_stock' => 'boolean', 'is_available' => 'boolean', 'is_addon' => 'boolean'` to `$casts`; add `'strength', 'is_available', 'track_stock'` to `STOREFRONT_PUBLISHED_FIELDS`. Do not add the columns to `$attributes` (NULL must stay NULL).

- [ ] **Step 4: Run to verify pass**
  Run: `cd laravel-server && php artisan test --filter=MenuItemColumnsSyncTest`
  Expected: PASS. Do not run `php artisan migrate`.

- [ ] **Step 5: Commit**
  ```bash
  git add laravel-server/database/migrations/2026_12_05_000001_add_menu_item_columns_to_products_and_sale_items.php laravel-server/app/Models/Product.php laravel-server/tests/Feature/MenuItemColumnsSyncTest.php
  git commit -m "feat: add track_stock, is_available, variant_group, is_addon and the sale line name snapshot columns on the server"
  ```

## Task 2: Fix A-455 (partial product UPDATE resets pack_size and unit_of_measure)

**Files:**
- Modify: `laravel-server/app/Services/Sync/PushPayloadNormalizer.php` lines 151-156 (the two `if (empty($payload['pack_size']))` / `if (empty($payload['unit_of_measure']))` blocks inside `if ($change['table_name'] === 'products')`; grep `pack_size` to find them; keep the `PRODUCT_SYNC_FORBIDDEN_FIELDS` loop)
- Test: `laravel-server/tests/Feature/ProductPartialUpdateDefaultsTest.php`
- Docs: move A-455 from `docs/KNOWN_BUGS.md` (entry and any summary/order table rows) to `docs/FIXED_BUGS.md`

**Interfaces:** none new. `PushRowWriter::applyNotNullColumnDefaults()` stays as the only default-filler.

- [ ] **Step 1: Write the failing tests**
  - `test_a_partial_update_leaves_pack_size_and_unit_of_measure_alone`: seed a product with `pack_size = '12'`, `unit_of_measure = 'box'`, `_version = 3`; push UPDATE payload `{id, show_online: false, _version: 3}` → `pack_size === '12'`, `unit_of_measure === 'box'`, `show_online === false`. (Fails today: becomes `1` / `'piece'`.)
  - `test_a_partial_update_leaves_every_menu_item_column_alone`: product with `track_stock = false` (restaurant store), `is_available = false`, `variant_group = 'margherita'`; UPDATE `{id, selling_price: 4500, _version}` → all three unchanged.
  - `test_an_old_clients_full_row_resend_leaves_the_new_columns_alone`: same product; push an **INSERT** (the resent-insert path used by `client/lib/db/force-sync.ts` and `reconcile-identity.ts`) carrying every pre-1A column except `pack_size` / `unit_of_measure` (an old till's local row can lack them) and none of the new keys, equal `_version` → it takes `SyncController`'s resent-insert branch (`$isResentInsert`, the INSERT-on-existing-row conversion to UPDATE); assert `pack_size === '12'`, `unit_of_measure === 'box'` **and** the new columns unchanged. Add `test_an_explicit_blank_pack_size_is_filled_not_kept`: a resend carrying `pack_size: ''` is a real write, so it becomes `1` through `PushRowWriter` (NOT NULL column); this is intended.
  - `test_a_stale_full_row_resend_with_null_flags_does_not_reset_them`: resend INSERT carrying `track_stock: null, is_available: null` with `_version` one lower than the server → server keeps `false` / `false` (version conflict path).
  - `test_an_insert_without_pack_size_still_gets_the_defaults`: INSERT with no `pack_size` / `unit_of_measure` → `'1'`/`1` and `'piece'`.
  - `test_an_explicit_zero_flag_is_not_turned_into_a_default`: UPDATE `{id, is_available: 0, _version}` → `is_available === false` (guards against an `empty()`-based default).

- [ ] **Step 2: Run to verify failure**
  Run: `cd laravel-server && php artisan test --filter=ProductPartialUpdateDefaultsTest`
  Expected: the two pack_size/unit tests FAIL with `'1' !== '12'`.

- [ ] **Step 3: Implement** — delete the two `if (empty(...))` blocks inside `if ($change['table_name'] === 'products')`. Nothing else.

- [ ] **Step 4: Run to verify pass, plus the sync suites**
  Run: `cd laravel-server && php artisan test --filter=ProductPartialUpdateDefaultsTest && php artisan test tests/Feature/SyncEndpointTest.php tests/Feature/SyncControllerSeamCharacterizationTest.php tests/Feature/StorefrontOnlineListingCapTest.php`
  Expected: PASS.

- [ ] **Step 5: Move A-455 to FIXED_BUGS** (include the test file name and that the fix removes the normaliser block; `PushRowWriter` was not resetting). If a GitHub issue mirrors A-455, reference it as `Fixes #NNN` in the PR body (per the issues workflow).

- [ ] **Step 6: Commit**
  ```bash
  git add laravel-server/app/Services/Sync/PushPayloadNormalizer.php laravel-server/tests/Feature/ProductPartialUpdateDefaultsTest.php docs/KNOWN_BUGS.md docs/FIXED_BUGS.md
  git commit -m "fix: stop a partial product update from resetting pack_size and unit_of_measure (A-455)"
  ```

## Task 3: The `restaurant` store type in every allow-list and its default preset

**Files:**
- Modify: `laravel-server/app/Support/StoreTypes.php` (`IDS`: insert `'restaurant'` before `'other'`)
- Modify: `laravel-server/app/Support/StorefrontThemes.php::defaultPresetFor()` (`restaurant` → `'market'`)
- Modify: `client/lib/constants/store-types.ts` (`{ value: "restaurant", label: "Restaurant & Food", icon: UtensilsCrossed }` before `other`)
- Modify: `web/lib/constants/store-types.ts` (same value/label, before `other`)
- Modify: `web/lib/storefront-themes.ts::resolveStorefrontPreset()` and `client/components/settings/store/storefront-appearance.tsx::presetFor()` (restaurant → `market`)
- Test: `laravel-server/tests/Feature/StorefrontEntitlementsTest.php` (extend), `client/__tests__/store-types.test.tsx`, `web/__tests__/store-types.test.tsx`, `web/__tests__/storefront-themes.test.ts`, `client/__tests__/storefront-appearance.test.tsx`

**Interfaces:**
- Produces: store type id `"restaurant"` (exact string) accepted by `StoreTypes::rule()` and `normalizeStoreType()`.

- [ ] **Step 1: Write the failing tests**
  - Server: `test_a_starter_restaurant_gets_the_market_preset` — a Starter store with `store_type = 'restaurant'` → `forStore()['allowed_presets'] === ['market']`; and `StoreTypes::normalize('restaurant') === 'restaurant'` asserted through a store-settings update request that saves `store_type: 'restaurant'` and reads it back (not a constant test).
  - Web: `expect(resolveStorefrontPreset(undefined, "restaurant").id).toBe("market")`.
  - Client: storefront appearance renders the Market style as selected for a `store_type: "restaurant"` settings payload with no chosen preset.
  - The two drift tests need no edit; they fail as soon as the server list changes, which is the check.

- [ ] **Step 2: Run to verify failure**
  Run: `cd laravel-server && php artisan test --filter=StorefrontEntitlementsTest`; `cd web && npx vitest run __tests__/storefront-themes.test.ts __tests__/store-types.test.tsx`; `cd client && npx vitest run __tests__/storefront-appearance.test.tsx __tests__/store-types.test.tsx`
  Expected: new assertions FAIL.

- [ ] **Step 3: Implement** the list entries and the three preset mappings (pharmacy → clinic, restaurant → market, else workshop; keep each a one-line conditional or a small `Map`, no `obj[key]`).

- [ ] **Step 4: Run all of Step 2 again**. Expected: PASS.

- [ ] **Step 5: Commit**
  ```bash
  git add laravel-server/app/Support/StoreTypes.php laravel-server/app/Support/StorefrontThemes.php laravel-server/tests/Feature/StorefrontEntitlementsTest.php client/lib/constants/store-types.ts client/components/settings/store/storefront-appearance.tsx client/__tests__/storefront-appearance.test.tsx web/lib/constants/store-types.ts web/lib/storefront-themes.ts web/__tests__/storefront-themes.test.ts
  git commit -m "feat: add the restaurant store type with the market storefront style as its default"
  ```

## Task 4: Server guard for `track_stock`, `is_addon` and `variant_group`

**Files:**
- Create: `laravel-server/app/Services/Sync/ProductBehaviourGuard.php`
- Modify: `laravel-server/app/Http/Controllers/Api/App/SyncController.php` (the two `$listingWithheld = $listingCap->withholdsListing(...)` lines, currently 320 and 501; grep `withholdsListing`)
- Modify: `client/lib/db/queries/stock-transfer-dest-product.ts::createDestProduct()` (copy `variant_group`; the source is already normalised; `track_stock` and `is_available` are not copied, so the destination starts tracked and available)
- Test: `laravel-server/tests/Feature/ProductBehaviourGuardTest.php`, `client/__tests__/stock-transfer-variant-group.test.ts`

**Interfaces:**
- Produces: `ProductBehaviourGuard::corrects(string $table, Model $model): bool` — on `products` only, in this order:
  1. `variant_group` → `mb_strtolower(trim(...))`, blank → `null`.
  2. `is_addon` truthy → `null`.
  3. `track_stock === false` on a row whose `store_id` names a **known** store with `StoreTypes::normalize(store_type) !== 'restaurant'` → `true`. A store-less row (`store_id` NULL; `StorelessProductAttributor` attributes stores by batches, and untracked items have none) is **left alone**. This applies on every write of the row, so if a restaurant later changes type, its untracked items revert to tracked lazily on their next write (with zero stock), and the product form shows the Track stock switch whenever a product is currently untracked so the owner can turn it back on in any store type (Task 13).
  4. Stock-on-hand block: `getOriginal('track_stock') !== false` (tracked or NULL), new value `false`, and `SUM(quantity)` of the product's `stock_batches` with `is_active = true` and `deleted_at IS NULL` is `> 0` → `true`.
  Returns true when any of the four changed the model (including a `variant_group` normalisation), so the controller re-stamps. Caches store type per store id like `StorefrontListingCap::$caps`.
- Consumes: `StorefrontListingCap::stampWithheld(Model $model)` to move a corrected row past the pushed version so the till pulls the server value back (same mechanism as the listing-cap withhold).

- [ ] **Step 1: Write the failing tests**
  - `test_a_pharmacy_cannot_turn_stock_tracking_off`: pharmacy store, INSERT `track_stock: 0` → row `track_stock === true`; the row is re-versioned so the till pulls it back (assert it exactly as `StorefrontOnlineListingCapTest::test_turning_a_product_on_past_the_cap_is_refused_and_the_till_pulls_it_back_off` does).
  - Same for UPDATE on an existing pharmacy product, and for `general`, `supermarket`, `hardware` via a data provider.
  - `test_a_restaurant_can_turn_stock_tracking_off`: restaurant store, UPDATE `track_stock: 0` → `false`, response version equals stored version.
  - `test_add_on_flag_is_refused_for_every_store_until_phase_1b`: restaurant store, INSERT `is_addon: 1` → stored `null`.
  - `test_a_size_group_key_is_trimmed_and_lowercased_and_restamped`: `variant_group: '  Margherita '` → `'margherita'` and the row re-versioned (till pulls the normalised key); `''` → `null`.
  - `test_a_storeless_product_keeps_its_untracked_flag`: INSERT with no `store_id` from a multi-store session (follow `SyncPushStoreIdBackfillTest`'s set-up for a row that stays store-less) and `track_stock: 0` → stays `false`.
  - `test_a_known_non_restaurant_store_gets_it_corrected` (pair to the store-less case).
  - `test_an_untracked_item_reverts_on_its_next_write_after_the_store_stops_being_a_restaurant`: restaurant product `track_stock = false`; change the store to `general`; push UPDATE `{selling_price}` → `track_stock === true`, re-stamped.
  - `test_stock_tracking_cannot_be_turned_off_while_stock_is_on_hand`: restaurant, tracked product with an active batch of 5 → UPDATE `track_stock: 0` → stays `true`, re-stamped; with batches summing 0 (or only inactive / soft-deleted batches holding stock) → becomes `false`.
  - `test_an_already_untracked_product_is_not_blocked_by_a_phantom_batch`: original `false`, a stale till's phantom batch of 3 → an UPDATE keeping `track_stock: 0` stays `false` (the block only applies to the tracked → untracked switch).
  - `test_switching_off_before_the_same_pushs_stock_draining_sale_self_corrects`: one push containing, in order, the product UPDATE `track_stock: 0` and then the `stock_movements` / `stock_batches` changes that take the batch to 0 → the product ends **tracked** and re-stamped (the batch still held stock when the product row was written); a second push of `track_stock: 0` then succeeds. Document in `laravel-server/AGENTS.md` that the till re-pulls the tracked value and the owner simply switches again.
  - `test_a_stale_tills_sale_of_an_untracked_item_is_accepted`: push a `sales` + `sale_items` pair for an untracked restaurant product with `stock_batch_id: null` → both rows stored, no `failed` entry (no push-side refusal).
  - Client `stock-transfer-variant-group.test.ts`: transferring a product with `variant_group = 'margherita'` to a store that never carried it creates the destination row with the same `variant_group`, `track_stock` NULL and `is_available` NULL.

- [ ] **Step 2: Run to verify failure**
  Run: `cd laravel-server && php artisan test --filter=ProductBehaviourGuardTest`
  Expected: FAIL (`false` stored for the pharmacy).

- [ ] **Step 3: Implement** the guard, resolve it next to `$listingCap` in `SyncController::push()`, call `$guardCorrected = $behaviourGuard->corrects($change['table_name'], $model);` right before `$model->save()` at both sites, and call `$listingCap->stampWithheld($model)` when either `$listingWithheld` or `$guardCorrected` is true (one stamp).

- [ ] **Step 4: Run to verify pass, plus Task 1's pending test and the sync suites**
  Run: `cd laravel-server && php artisan test --filter='ProductBehaviourGuardTest|MenuItemColumnsSyncTest|SyncEndpointTest|StorefrontOnlineListingCapTest|SyncPushStoreIdBackfill' && composer run analyse` and `cd client && npx vitest run __tests__/stock-transfer-variant-group.test.ts __tests__/*transfer*`
  Expected: PASS, no new PHPStan errors.

- [ ] **Step 5: Commit**
  ```bash
  git add laravel-server/app/Services/Sync/ProductBehaviourGuard.php laravel-server/app/Http/Controllers/Api/App/SyncController.php laravel-server/tests/Feature/ProductBehaviourGuardTest.php client/lib/db/queries/stock-transfer-dest-product.ts client/__tests__/stock-transfer-variant-group.test.ts
  git commit -m "feat: refuse untracked stock outside restaurants or while stock is on hand, and the add-on flag, on sync push"
  ```

Import path: `client/lib/db/queries/product-import.ts` and `client/lib/utils/product-import-export.ts` carry no `strength`, `variant_group`, `track_stock` or `is_available` field today (verified: the `ProductField` union is name, category, supplier, cost_price, selling_price, quantity, reorder_level, barcode, show_online), so there is nothing to normalise on import in 1A. Export (`client/lib/db/queries/product-export.ts`) is not extended either: `client/__tests__/product-export-import-round-trip.test.ts` requires every `EXPORT_COLUMNS` entry to map back to an import field, so adding an export column means adding an import field. Server `AdminCatalogService` only repairs `generic_name` / `manufacturer` and needs no change.

## Task 5: Server listing cap treats a size group as one atomic slot, and stops counting controlled products (A-441)

**Files:**
- Modify: `laravel-server/app/Services/Storefront/StorefrontListingCap.php` (`listedCount()`, `withholdsListing()`)
- Modify: `laravel-server/app/Services/Storefront/StorefrontListingTrimmer.php` (`trimToCap()`, `relistTrimmed()`, `rankedIds()`)
- Test: `laravel-server/tests/Feature/StorefrontSizeGroupListingCapTest.php`, extend `laravel-server/tests/Feature/StorefrontOnlineListingCapTest.php` and `StorefrontListingTrimTest.php` for A-441
- Docs: move A-441 from `docs/KNOWN_BUGS.md` to `docs/FIXED_BUGS.md` in this commit (its entry, plus any summary/order table rows; a grep on 780dae60 found only the heading entry). Record in the FIXED entry that only the counting/ranking half is fixed, server here and the till counts in Task 14; the other half (an INSERT omitting `show_online` takes the MySQL default true while `withholdsListing()` reads the null attribute, and the till's `previewBulkListing` mirror of it) stays open: re-log it as a new `A-` id (re-grep the highest id across `dev` and open branches first; `worktree-agent-af286c04c68577923` already uses A-456).

**Interfaces:**
- Produces: `StorefrontListingCap::listedCount(string $storeId): int` = `COUNT(DISTINCT CASE WHEN variant_group IS NULL THEN id END) + COUNT(DISTINCT variant_group)` over rows of **that `store_id`**, `show_online = true`, `is_controlled = false`, `deleted_at IS NULL` (Eloquent's soft-delete scope; keep it). Portable to MySQL and sqlite.
- Produces: `StorefrontListingTrimmer::rankedGroups(Store $store, bool $listed, bool $onlyRemembered = false): Collection<int, Collection<int, string>>` (private) replacing `rankedIds` — the existing popularity ordering over the store's non-deleted, `is_controlled = false` rows, folded in PHP into groups keyed by `variant_group ?? id`, each group ranked at its best member's position. `trimToCap` slices groups after `$cap` and flattens.
- `relistTrimmed` ranks groups from **all** members of a remembered group, not only the remembered rows: when a remembered row has a `variant_group`, every unlisted, non-controlled member of that group in the same store is relisted with it (a size added after the trim must not come back partial). Slots are counted in groups.

- [ ] **Step 1: Write the failing tests** (Pro cap, use `fillToCap()` style from `StorefrontOnlineListingCapTest`; set the cap via config to 3 for readability if the existing tests do so, otherwise seed to `cap - n`)
  - `test_a_size_group_uses_one_slot`: Small/Medium/Large with `variant_group = 'margherita'` listed + cap-1 singles → `listedCount === cap`.
  - `test_a_new_size_joins_a_listed_group_at_the_cap`: at cap with the group listed, INSERT a fourth size `show_online: 1` in the group → stays listed, no withhold stamp.
  - `test_a_new_group_past_the_cap_is_withheld_whole`: at cap, push Small then Medium of a new group → both `show_online === false`.
  - `test_a_trim_never_splits_a_group`: over cap; the group's best seller ranks just inside the cut, its other sizes have no sales → after `trimToCap()` all three sizes are listed (or all three unlisted when the group ranks outside); assert no store ends with a group whose members disagree on `show_online`.
  - `test_a_trim_keeps_exactly_cap_slots`: listed slot count after trim `=== cap`.
  - `test_a_relist_restores_whole_groups_only`: an upgrade that `relistsTrimmedOnUpgrade()` allows (copy the set-up from `StorefrontListingTrimTest`) with fewer free slots than remembered groups → every relisted group fully listed, every other remembered group fully unlisted.
  - `test_a_size_added_after_the_trim_is_relisted_with_its_group`: trim takes the whole margherita group off; then a new "XL" size of the group is pushed (withheld, not remembered) → after the upgrade relist, all four sizes are listed.
  - `test_groups_are_per_store`: same `variant_group` in two stores counts once in each, and a listed member in store B does not let a new member in store A skip the cap check in `withholdsListing()`.
  - `test_a_soft_deleted_member_does_not_count_or_hold_a_slot`: delete the only listed member of a group → `listedCount` drops by one, and a new member of that group at the cap is withheld.
  - A-441 regressions: `test_a_listed_controlled_product_is_not_counted` (`show_online = 1`, `is_controlled = 1` → not in `listedCount`); `test_a_controlled_product_does_not_block_a_sellable_one_at_the_cap` (cap minus one sellable + one listed controlled → a new sellable product is listed); `test_a_trim_never_ranks_or_keeps_a_controlled_product` (it is neither kept nor counted among the `$cap` kept); `test_a_controlled_member_does_not_inflate_a_group` (group of two sellable sizes + one controlled row sharing the key counts one slot; a group whose only listed member is controlled counts zero).

- [ ] **Step 2: Run to verify failure**
  Run: `cd laravel-server && php artisan test --filter=StorefrontSizeGroupListingCapTest`
  Expected: FAIL (`listedCount` counts 3 for the group).

- [ ] **Step 3: Implement.** In `withholdsListing()`, after the existing `getOriginal('show_online')` early return, return false when the model has a `variant_group` and another listed, non-controlled, non-deleted row **with the same `store_id`** shares it.

- [ ] **Step 4: Run to verify pass**
  Run: `cd laravel-server && php artisan test --filter='StorefrontSizeGroupListingCapTest|StorefrontOnlineListingCapTest|StorefrontListingTrimTest|StorefrontStarterTierTest'`
  Expected: PASS (existing cap tests unchanged: rows without a group still count one each).

- [ ] **Step 5: Move A-441** to FIXED_BUGS (and log the left-over half under a fresh id, as above).

- [ ] **Step 6: Commit**
  ```bash
  git add laravel-server/app/Services/Storefront/StorefrontListingCap.php laravel-server/app/Services/Storefront/StorefrontListingTrimmer.php laravel-server/tests/Feature/StorefrontSizeGroupListingCapTest.php laravel-server/tests/Feature/StorefrontOnlineListingCapTest.php laravel-server/tests/Feature/StorefrontListingTrimTest.php docs/KNOWN_BUGS.md docs/FIXED_BUGS.md
  git commit -m "feat: count a size group as one online listing slot, never trim or relist part of a group, and stop counting controlled products (A-441)"
  ```

## Task 6: Storefront catalog, resource and checkout honour the two availability checks

**Files:**
- Modify: `laravel-server/app/Http/Resources/StorefrontProductResource.php` (add `is_available`; for `track_stock === false` omit `stock_quantity` and set `in_stock` to the availability)
- Modify: `laravel-server/app/Models/Product.php::scopeInStockFirstAt()` (untracked ranks as in stock)
- Modify: `laravel-server/app/Services/Storefront/StorefrontCheckoutService.php::checkAvailability()`
- Modify: `laravel-server/app/Services/Storefront/StorefrontInteractionService.php` (line ~69 order item `product_name`)
- Test: `laravel-server/tests/Feature/StorefrontMenuItemAvailabilityTest.php`

**Interfaces:**
- Produces: resource fields `is_available: bool` (NULL → true), `in_stock: bool` = `is_available && (track_stock === false || stockQuantity() > 0)`; `stock_quantity` absent for untracked rows. Every query feeding the resource already selects `products.*` (`scopeWithStockAt` adds `products.*` when no columns are set; `getLandingProducts` selects `products.*` explicitly), so `track_stock` / `is_available` are on the model; add a resource test through both the landing and the paginated endpoint so a future narrowed select fails loudly.
- Produces: `checkAvailability(Store, array $orderItems, array $productNames, ?Collection $products = null): ?JsonResponse` — `priceCart()` passes the `$products` collection it already loaded (`storeProducts()->whereIn(...)->get()->keyBy('id')`); the `placeOrder()` transaction re-check reloads `track_stock`, `is_available` with one `Product::whereIn('id', …)->get(['id','track_stock','is_available'])->keyBy('id')` because availability may have changed since pricing. Returns 422 `"{name} is not available right now."` for `is_available === false`; skips the quantity check for `track_stock === false`. A 422 from either call already flows into `StorefrontPaymentService::refundUnfulfillableCheckout()` for a Paystack-paid checkout (`StorefrontCheckoutService` lines ~166-174 and ~242), so no new refund code.

- [ ] **Step 1: Write the failing tests**
  - `test_an_untracked_item_with_no_stock_is_listed_as_in_stock`: GET the public products endpoint → item `in_stock === true`, no `stock_quantity` key.
  - `test_an_untracked_item_is_not_demoted_by_in_stock_first_ordering`: alphabetically-first tracked item at 0 stock, untracked item "Z" → "Z" precedes it.
  - `test_an_unavailable_item_shows_not_in_stock_even_with_stock`: tracked, 10 on hand, `is_available = false` → `in_stock === false`, `is_available === false`.
  - `test_checkout_accepts_an_untracked_item_with_no_stock`: place order with quantity 3 → 201/200, order total re-priced from `products.selling_price` (send a tampered price in the payload; assert stored unit price is the DB price).
  - `test_checkout_refuses_an_unavailable_untracked_item`: `track_stock = false`, `is_available = false` → 422 with message containing the product name; no `online_orders` row.
  - `test_checkout_refuses_an_unavailable_tracked_item_with_stock` → 422.
  - `test_an_item_marked_unavailable_between_pricing_and_placing_is_refused`: flip `is_available` after `priceCart` (call service methods directly) → `placeOrder` throws `StorefrontStockUnavailableException`.
  - `test_a_paystack_paid_order_for_an_item_flipped_unavailable_is_refunded`: using `StorefrontPaystackLifecycleTest`'s fake Paystack boundary, mark the item unavailable after payment initialisation, then verify/complete → the refund call is made (assert on the faked HTTP boundary, as that test does) and no `online_orders` row exists.
  - `test_a_pharmacy_item_still_needs_stock`: tracked pharmacy item at 0 → 422 "Insufficient stock" (unchanged).
  - `test_the_order_lookup_names_the_size_outside_pharmacies`: restaurant order for "chicken pizza" size "Medium" → lookup `items[0].product_name === 'chicken pizza – Medium'`; pharmacy with strength "500mg" → `'paracetamol'` unchanged.

- [ ] **Step 2: Run to verify failure**
  Run: `cd laravel-server && php artisan test --filter=StorefrontMenuItemAvailabilityTest`
  Expected: FAIL.

- [ ] **Step 3: Implement.** In `scopeInStockFirstAt` order by `CASE WHEN products.track_stock = 0 THEN 1 ELSE (<existing subquery>) END`. Use the en dash separator `' – '` (U+2013, as in the design example) everywhere a size is appended, server and client.

- [ ] **Step 4: Run to verify pass, plus storefront suites**
  Run: `cd laravel-server && php artisan test --filter='StorefrontMenuItemAvailabilityTest|StorefrontCatalogPaginationTest|StorefrontListingTest|StorefrontOrderLifecycleTest|StorefrontControllerTest|StorefrontInteractionTest|StorefrontPaystackLifecycleTest|StorefrontPaymentReconciliationTest'`
  Expected: PASS.

- [ ] **Step 5: Commit**
  ```bash
  git add laravel-server/app/Http/Resources/StorefrontProductResource.php laravel-server/app/Models/Product.php laravel-server/app/Services/Storefront/StorefrontCheckoutService.php laravel-server/app/Services/Storefront/StorefrontInteractionService.php laravel-server/tests/Feature/StorefrontMenuItemAvailabilityTest.php
  git commit -m "feat: let storefront checkout sell untracked items and always refuse items marked unavailable"
  ```

## Task 7: Oversell compensation skips untracked products

**Files:**
- Modify: `laravel-server/app/Services/Sync/OversellCompensationService.php::deficits()` (add `->where(fn ($q) => $q->whereNull('p.track_stock')->orWhere('p.track_stock', true))`)
- Test: `laravel-server/tests/Feature/CompensateOversellsTest.php` (add a case)

- [ ] **Step 1: Write the failing test** `test_an_untracked_products_phantom_batch_is_not_a_deficit`: restaurant product `track_stock = false` with a phantom batch a stale till created (negative movements, quantity ≤ inbound) → dry run lists nothing for it; a tracked product with the same shape is still listed.
- [ ] **Step 2: Run** `cd laravel-server && php artisan test --filter=CompensateOversellsTest` — Expected: new test FAIL.
- [ ] **Step 3: Implement** the where clause.
- [ ] **Step 4: Run** the same command — Expected: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add laravel-server/app/Services/Sync/OversellCompensationService.php laravel-server/tests/Feature/CompensateOversellsTest.php
  git commit -m "fix: leave untracked products out of oversell compensation"
  ```

**Server checkpoint:** `cd laravel-server && php artisan test && composer run analyse` must pass before any client task merges. The server ships first.

## Task 8: Client schema, migrations and types

No pull re-wind (owner, 2026-12-05): no server row holds a non-NULL value in the new columns until an updated till or the updated server writes one, so nothing is lost by old tills having dropped the columns.

**Files:**
- Modify: `client/lib/db/schema.ts` (`products`: `track_stock INTEGER, is_available INTEGER, variant_group TEXT, is_addon INTEGER` after `show_online`; `sale_items`: `product_name TEXT` after `product_id`)
- Modify: `client/lib/db/schema-migrations.ts` (`SYNC_COLUMN_MIGRATIONS` entries for both tables, no `DEFAULT`)
- Modify: `client/lib/types/product.ts` (`Product`, `NewProductPayload`: `track_stock?: number | null; is_available?: number | null; variant_group?: string | null; is_addon?: number | null`; `POSProduct`: `track_stock?: boolean; is_available?: boolean; variant_group?: string | null`, optional here so `tsc` passes at this commit; Task 11 fills them in `getProductsWithStock` and treats `undefined` as true)
- Test: `client/__tests__/menu-item-schema-migration.test.ts`

- [ ] **Step 1: Write the failing test** (real sql.js via `makeSqlJsAdapter`, as in `diagnose-legacy-schema.test.ts`)
  - `adds the menu-item columns to a legacy database`: build a DB from a pre-1A `products`/`sale_items` CREATE, run `runSchemaMigrations` twice (idempotent) → PRAGMA lists all five columns; existing rows read NULL.

- [ ] **Step 2: Run** `cd client && npx vitest run __tests__/menu-item-schema-migration.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the test, then `cd client && npx vitest run __tests__/*schema* && npx tsc --noEmit` — Expected: PASS.
- [ ] **Step 5: Schema parity against MySQL (owner approval required).** Ask the owner: "May I run `php artisan migrate` on the local MySQL to apply `2026_12_05_000001_…` so `npm run test:schema` can compare columns?" Only after an explicit yes: `cd laravel-server && php artisan migrate` then `cd client && npm run test:schema`, expected "schemas in sync". Without approval, record in the PR that `test:schema` was not run and why.
- [ ] **Step 6: Commit**
  ```bash
  git add client/lib/db/schema.ts client/lib/db/schema-migrations.ts client/lib/types/product.ts client/__tests__/menu-item-schema-migration.test.ts
  git commit -m "feat: add the menu-item columns to the till database"
  ```

## Task 9: Sale line label and the `sale_items.product_name` snapshot

**Files:**
- Create: `client/lib/utils/sale-line-label.ts`
- Modify: `client/lib/db/queries/inventory-sale-stock.ts` (`RecordSaleItemStockParams.productName?: string | null`, written in both `insert("sale_items", …)` calls)
- Modify: `client/lib/hooks/pos-sale-writer.ts` (`SaleWriteInput.storeType: StoreType`; pass `productName: saleLineLabel(item.name, item.strength, storeType)`), its caller `client/lib/hooks/use-pos-payment.ts` (pass `storeType` from `useStore()`)
- Modify: `client/lib/hooks/use-fulfill-online-order-mutation.ts` (pass `productName` from `item.product`; `storeType` from the hook's caller)
- Modify: `client/lib/db/queries/sales.ts` at **every** site that pairs `si.*` with `m.name as product_name` (grep `si\.\*` and `as product_name`; on 780dae60: `getSaleItems` line 14, `getTransactionDetails` lines 23-24, its fallback line 76, and `getDailyCloseData`'s items query line 281): replace `m.name as product_name` with `si.product_name AS snapshot_name, m.name AS live_name, m.strength AS live_strength`, so no select list carries two `product_name` columns; then set each row's `product_name` with `resolveSaleLineName`. `resolveSaleLineName` is the **only** way a sale line's display name is produced from a stored sale; no consumer reads `live_name` directly. Each of the four functions gains a `storeType: StoreType` parameter., `client/lib/db/queries/sale-line-summary-sql.ts` (`SALE_LINE_NAMES_SQL`: `COALESCE(si.product_name, pr.name)`)
- Modify: `client/components/pos/sale-to-receipt-transaction.ts`, `client/components/pos/cart-to-receipt-transaction.ts` (use the label helper; `saleToReceiptTransaction` gains a `storeType` argument)
- Test: `client/__tests__/sale-line-label.test.ts`, `client/__tests__/sale-item-name-snapshot.test.ts`

**Interfaces:**
- Produces: `saleLineLabel(name: string, size: string | null | undefined, storeType: StoreType): string` — pharmacy → `name`; otherwise `name – size` when size is non-blank after trim, else `name`.
- Produces: `resolveSaleLineName(row: { snapshot_name?: string | null; live_name?: string | null; live_strength?: string | null }, storeType: StoreType): string` — snapshot if non-null, else `saleLineLabel(live_name ?? "Unknown Item", live_strength, storeType)`. `getSaleItems` / `getTransactionDetails` take `storeType` and return `product_name` already resolved, so existing consumers keep reading `product_name`.

- [ ] **Step 1: Write the failing tests**
  - Pure: `saleLineLabel("chicken pizza", "Medium", "restaurant") === "chicken pizza – Medium"`; pharmacy with `"500mg"` → `"paracetamol"`; `""`, `"  "`, `null`, `undefined` size → bare name.
  - DB (real sql.js, pattern of `record-sale-item-stock-atomicity.test.ts`):
    - `stores the displayed name with its size at sale time`: write a sale for a restaurant product "chicken pizza"/"Medium" → `SELECT product_name FROM sale_items` = `"chicken pizza – Medium"`.
    - `a renamed product does not rewrite a past receipt`: then `UPDATE products SET name = 'pepperoni', strength = 'Large'` → `getTransactionDetails(saleId, "restaurant").items[0].product_name === "chicken pizza – Medium"`.
    - `a pre-update line falls back to the live name and size`: insert a `sale_items` row with `product_name` NULL → `"pepperoni – Large"`; for `"pharmacy"` → `"pepperoni"`.
    - `never shows the size twice`: snapshot row + live strength present → exactly one `" – "`.
    - `SALE_LINE_NAMES_SQL uses the snapshot` (transaction list search string contains the snapshot after a rename).
    - `the daily close lists the snapshot name` (`getDailyCloseData(date, "restaurant")` items after a rename) and `getSaleItems` likewise, so all four sites are pinned.
- [ ] **Step 2: Run** `cd client && npx vitest run __tests__/sale-line-label.test.ts __tests__/sale-item-name-snapshot.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.** Update every caller `tsc` flags for the new `storeType` arguments.
- [ ] **Step 4: Run** the two tests plus `cd client && npx vitest run __tests__/pos-* __tests__/receipt-* __tests__/deleted-product-* __tests__/daily-close-* && npx tsc --noEmit` — Expected: PASS (the deleted-product history tests still name lines).
- [ ] **Step 5: Commit**
  ```bash
  git add client/lib/utils/sale-line-label.ts client/lib/db/queries/inventory-sale-stock.ts client/lib/hooks/pos-sale-writer.ts client/lib/hooks/use-pos-payment.ts client/lib/hooks/use-fulfill-online-order-mutation.ts client/lib/db/queries/sales.ts client/lib/db/queries/sale-line-summary-sql.ts client/components/pos/sale-to-receipt-transaction.ts client/components/pos/cart-to-receipt-transaction.ts client/__tests__/sale-line-label.test.ts client/__tests__/sale-item-name-snapshot.test.ts
  git commit -m "feat: snapshot the sold item description with its size on each sale line and show sizes on till receipts"
  ```

## Task 10: Untracked items skip stock at sale, return and online-order fulfilment

**Files:**
- Modify: `client/lib/db/queries/inventory-sale-stock.ts::writeSaleItemStock()` (read `track_stock` for `productId`; when `0`, write the same no-batch row as the `isSpotSourced` branch — `stock_batch_id: null`, no movements — but with `cost_price: costPrice > 0 ? costPrice : null`. The spot-sourced branch keeps `cost_price: costPrice || 0` unchanged, so pharmacy spot-sourced lines keep today's maths.)
- Modify: `client/lib/db/queries/returns.ts::recordReturnDisposition()` (return early, before batch lookups, when the product's `track_stock` is `0`)
- Modify: `client/lib/hooks/use-fulfill-online-order-mutation.ts::findOnlineOrderStockGaps()` (skip untracked lines). Fulfilment must **not** check `is_available`: the customer already ordered (and may have paid); a line marked unavailable afterwards is still fulfilled through `recordSaleItemStock`.
- Test: `client/__tests__/untracked-menu-item-stock.test.ts`

**Interfaces:**
- Produces: `productTracksStock(productId: string): Promise<boolean>` in `client/lib/db/queries/inventory-sale-stock.ts` (exported; NULL/1 → true) reused by returns and fulfilment.

- [ ] **Step 1: Write the failing tests** (real sql.js)
  - `selling an untracked item at zero stock writes one line and no stock`: product `track_stock = 0`, no batches, sell 3 → one `sale_items` row with `stock_batch_id IS NULL`, `quantity = 3`, `cost_price IS NULL`; `stock_batches` count 0; `stock_movements` count 0; no `backorder` movement even with `recordShortfallAsOwed: true`.
  - `a tracked item still deducts` (same call with `track_stock` NULL → batch quantity drops; guards against inverted logic).
  - `a spot-sourced pharmacy line without a cost still records cost 0, not NULL` (`isSpotSourced: true`, `costPrice: 0`, `track_stock` NULL → `cost_price === 0`).
  - `returning an untracked item restocks nothing`: sell 3, then call `recordReturnDisposition({ saleItemId, productId, returnQuantity: 2, discardQuantity: 0, costPrice: 0, returnId, saleId, performedBy })` directly → `stock_batches` count stays 0 and `stock_movements` count stays 0. Then the same call with `discardQuantity: 2` → still no `stock_movements` row (an untracked discard is not a stock loss).
  - `an online order of an untracked item has no stock gap`: `findOnlineOrderStockGaps` → `[]` for an untracked line, one gap for a tracked line with 0 stock.
  - `an online order line marked unavailable after ordering is still fulfilled`: product `is_available = 0`, tracked with stock 5 → run the fulfilment mutation's exported writer (the function `useFulfillOnlineOrderMutation` wraps; export it if it is not) → a `sales` row and a `sale_items` row exist and stock dropped by the ordered quantity.
- [ ] **Step 2: Run** `cd client && npx vitest run __tests__/untracked-menu-item-stock.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** it plus `cd client && npx vitest run __tests__/record-sale-item-stock-* __tests__/pos-spot-sourcing* __tests__/returns-* __tests__/oversell-compensation.test.ts` — Expected: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add client/lib/db/queries/inventory-sale-stock.ts client/lib/db/queries/returns.ts client/lib/hooks/use-fulfill-online-order-mutation.ts client/__tests__/untracked-menu-item-stock.test.ts
  git commit -m "feat: sell, return and fulfil untracked menu items without touching stock batches"
  ```

## Task 11: Till cart and POS card: skip stock for untracked, refuse unavailable, one-tap toggle for cashiers

**Files:**
- Modify: `client/lib/db/queries/products.ts::getProductsWithStock()` (lines ~129-143: map `track_stock: m.track_stock !== 0`, `is_available: m.is_available !== 0`, `variant_group: m.variant_group ?? null`)
- Modify: `client/lib/context/store-terminology.ts` (new keys on `GENERAL` and every `BY_TYPE` entry: `available: "Available"`, `unavailable: "Unavailable"`, `unavailable_toast: "{name} is unavailable right now"`, `mark_available: "Mark available"`, `mark_unavailable: "Mark unavailable"`; the `restaurant` entry (created here, completed in Task 17) uses `unavailable: "Sold out"`, `unavailable_toast: "{name} is sold out"`, `mark_unavailable: "Mark sold out"`). The caller replaces `{name}`; no other interpolation.
- Modify: `client/lib/hooks/use-pos-system.ts::handleAddToCart()` (line ~233; before the `product.stock <= 0 && !canSellWithoutStock` spot-source branch at ~241: refuse unavailable items with the toast, then skip the spot-source dialog entirely when `product.track_stock === false`). Barcode scans reach it through `client/lib/hooks/use-pos-scan.ts` → `addToCart` prop, which `use-pos-system.ts` sets to `handleAddToCart` (line ~264), so scans are covered by the same check.
- Modify: `client/lib/hooks/use-pos-cart.ts` (`addToCart` including its `options.isSpotSourced` branch, the existing-line `updateQuantity` branch, and `updateSpotSourcing` (~237-243, which removes a line when shelf stock is 0): refuse unavailable items with `t("unavailable_toast")`; skip every stock comparison and never remove the line for shelf stock when `product.track_stock === false`)
- Modify: `client/components/pos/barcode-disambiguation-dialog.tsx` (line ~57-73 "{n} in stock": show `t("available")` / `t("unavailable")` for untracked items instead of a count, and the unavailable label for any unavailable item)
- Modify: `client/components/pos/spot-source-dialog.tsx` (must never open for an untracked item; assert through `handleAddToCart`; no change expected in the dialog itself unless it re-checks stock)
- Modify: `client/lib/hooks/pos-sale-writer.ts` (before writing, re-read `is_available` of every product line and throw `new Error(unavailableToast.replace("{name}", displayName))`; `SaleWriteInput` gains `unavailableToast: string`, passed from `useStore().t("unavailable_toast")` by `use-pos-payment.ts`)
- Modify: `client/components/pos/pos-product-card.tsx` (greyed with a `t("unavailable")` badge when unavailable, whatever the stock; `t("available")` and no count when untracked and available; a toggle button labelled `t("mark_unavailable")` / `t("mark_available")` with `aria-label` including the item name, shown to users with `process_sales` (`manage_products` not required), calling `update("products", id, { is_available: 0 | 1 }, { action: "MARK_UNAVAILABLE" | "MARK_AVAILABLE" })` and invalidating the POS products query)
- Modify: `client/components/activity-log/describe-activity.ts` (`ACTION_VERBS` gains `MARK_UNAVAILABLE: "Marked unavailable"`, `MARK_AVAILABLE: "Marked available"`, so the products branch renders `Marked unavailable product "Chicken Pizza"`)
- Test: `client/__tests__/pos-menu-item-availability.test.tsx`, extend `client/__tests__/activity-log-descriptions.test.ts`

**Interfaces:**
- Consumes: `POSProduct.track_stock`, `POSProduct.is_available` (Task 8, optional; `undefined` means true).
- Verified: sync push does not gate `products` writes by permission (only `StockBatchWriteGuard` checks permissions, for batch cost), so a cashier's toggle syncs without server changes.
- Produces: terminology keys `available`, `unavailable`, `unavailable_toast`, `mark_available`, `mark_unavailable` (Task 16 does not use them; the storefront has its own messages).

- [ ] **Step 1: Write the failing tests** (component integration with real Zustand cart and a real sql.js DB, driving `handleAddToCart` from `usePosSystem` rather than `addToCart` alone; mock only `sonner`'s toast boundary as existing POS tests do)
  - `adds an untracked item at zero stock without opening the spot-source dialog` (no spot-source dialog, no "out of stock" toast; cart line quantity 1; raising to 20 via `updateQuantity` is allowed; `updateSpotSourcing(id, null)` does not remove it).
  - `a scanned barcode of an untracked item is added` (through `use-pos-scan`'s handler).
  - `refuses an unavailable item even with stock` (toast text "Chicken Pizza is sold out" for a restaurant, "Hammer is unavailable right now" for hardware).
  - `refuses an unavailable untracked item`; `refuses raising the quantity of an existing line once the item is unavailable`; `refuses adding an unavailable item as spot-sourced`.
  - Independence: `an untracked item at 0 stock reads Available`; `a tracked item with 10 in stock marked unavailable reads Unavailable (Sold out for restaurants) and is refused`; `a tracked item at 0 stock that is available is still treated as out of stock by the existing stock path` (labels and stock status do not leak into each other).
  - `refuses to complete a sale with a line marked unavailable after it was added` (add, then `UPDATE products SET is_available = 0`, complete → no `sales` row, error message names the item).
  - `refuses to complete a resumed held sale containing an item marked unavailable while it was held` (hold, mark unavailable, resume, complete).
  - Toggle: `a cashier with process_sales but not manage_products sees and uses the toggle` → `products.is_available = 0`, `_synced = 0`, and one `audit_logs` row with `action = 'MARK_UNAVAILABLE'`, `table_name = 'products'`; `a user without process_sales does not see the toggle`.
  - Activity log: `describeActivity({ table_name: "products", action: "MARK_UNAVAILABLE", details: JSON.stringify({ name: "chicken pizza" }) })` → `Marked unavailable product "Chicken Pizza"`.
  - `a pharmacy tracked item at zero stock still opens the spot-source dialog` (unchanged path).
- [ ] **Step 2: Run** `cd client && npx vitest run __tests__/pos-menu-item-availability.test.tsx __tests__/activity-log-descriptions.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** it plus `cd client && npx vitest run __tests__/pos-* __tests__/activity-log-* __tests__/store-types.test.tsx && npx tsc --noEmit` — Expected: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add client/lib/db/queries/products.ts client/lib/context/store-terminology.ts client/lib/hooks/use-pos-system.ts client/lib/hooks/use-pos-cart.ts client/components/pos/barcode-disambiguation-dialog.tsx client/lib/hooks/pos-sale-writer.ts client/components/pos/pos-product-card.tsx client/components/activity-log/describe-activity.ts client/__tests__/pos-menu-item-availability.test.tsx client/__tests__/activity-log-descriptions.test.ts
  git commit -m "feat: sell untracked items at the till without stock checks and let cashiers mark any item unavailable"
  ```

## Task 12: Untracked items leave the stock lists and integrity checks

**Files (each gets `AND COALESCE(<alias>.track_stock, 1) = 1` or a join to `products` with it):**
- `client/lib/db/queries/inventory-alerts.ts::getLowStockAlerts()`
- `client/lib/db/queries/inventory-stats.ts::getStockBatchStats()` (low/critical counts)
- `client/lib/db/batch-quantity.ts::getBatchDeficits()` (feeds `getOversoldAlerts()`)
- `client/lib/db/sync-engine/stock-integrity.ts::verifyStockIntegrity()` (batches query)
- `client/lib/db/queries/procurement.ts::getActiveProductsForPO()`
- the stock-audit product source (locate with `grep -rn "FROM products" client/lib/hooks/use-audit-sheet-source.ts client/lib/hooks/use-audit-counting.ts`; not verified which query feeds the count sheet)
- Test: `client/__tests__/untracked-items-stock-lists.test.ts`

- [ ] **Step 1: Write the failing tests** (real sql.js; one tracked low-stock product and one untracked product with `reorder_level = 10`, 0 stock, plus a phantom negative batch for the untracked one)
  - low-stock alerts list only the tracked one; stats `critical_stock_count === 1`; oversold alerts exclude the untracked phantom batch; `verifyStockIntegrity().batches` excludes it; PO product list excludes it; the audit sheet source excludes it.
- [ ] **Step 2: Run** `cd client && npx vitest run __tests__/untracked-items-stock-lists.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the filters (shared constant `TRACKS_STOCK_SQL = (alias: string) => \`COALESCE(${alias}.track_stock, 1) = 1\`` in `client/lib/db/queries/inventory-sale-stock.ts` beside `productTracksStock`).
- [ ] **Step 4: Run** it plus `cd client && npx vitest run __tests__/stock-* __tests__/get-oversold-alerts.test.ts` — Expected: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add client/lib/db/queries/inventory-alerts.ts client/lib/db/queries/inventory-stats.ts client/lib/db/batch-quantity.ts client/lib/db/sync-engine/stock-integrity.ts client/lib/db/queries/procurement.ts client/lib/db/queries/inventory-sale-stock.ts client/__tests__/untracked-items-stock-lists.test.ts
  git commit -m "feat: keep untracked menu items out of low-stock, oversold, purchase order, audit and integrity lists"
  ```
  (add the audit source file to `git add` once located)

## Task 13: Product form: Track stock (restaurant only), size group, and the blocked switch

**Files:**
- Modify: `client/components/products/types.ts`, `client/components/products/add-product-form-state.ts` (form fields `trackStock: boolean` default true, `variantGroup: string`; map to `track_stock: trackStock ? null : 0`, `variant_group: normalised or null`)
- Modify: `client/components/products/product-additional-details-fields.tsx` (label `"Size"` when `storeType === "restaurant"`, else `"Strength / Size"`; "Part of a size group" input shown for `restaurant`, `fashion`, `beauty`, `general`, hidden for pharmacy; "Track stock" switch shown for `restaurant`, and in any store type while the product is currently untracked (so an owner whose store stopped being a restaurant can turn tracking back on; Task 4's guard also reverts it on the next write); disabled with the hint "Sell or adjust the remaining stock to zero first" when the product is tracked and has stock on hand. The server enforces the same block (Task 4).)
- Modify: `client/lib/hooks/use-save-product-mutation.ts::saveProductToLocalDb()` (on edit with `track_stock === 0`: when the stored row is tracked and `SUM(active, non-deleted batch quantity) > 0`, throw `Error("Stock tracking can only be turned off when no stock is on hand.")`; normalise `variant_group` with `trim().toLowerCase()`, blank → null; never write `is_addon`)
- Test: `client/__tests__/product-form-menu-item-fields.test.tsx`, `client/__tests__/save-product-track-stock.test.ts`

- [ ] **Step 1: Write the failing tests**
  - DB: `refuses to stop tracking while stock is on hand` (5 on hand → throws, row still tracked); `allows it at zero stock`; `switching back to tracked leaves stock at zero` (no batch created); `normalises the size group key` (`"  Margherita "` → `"margherita"`, `""` → NULL); `never writes is_addon` (payload carrying `is_addon: 1` → column stays NULL).
  - Component: restaurant store shows "Size", "Track stock" and "Part of a size group"; pharmacy shows "Strength / Size" and neither switch nor group; fashion shows the group field but not "Track stock".
- [ ] **Step 2: Run** `cd client && npx vitest run __tests__/product-form-menu-item-fields.test.tsx __tests__/save-product-track-stock.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** them plus `cd client && npx vitest run __tests__/add-product-form-controlled.test.ts __tests__/product-form-details-persistence.test.tsx && npx tsc --noEmit` — Expected: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add client/components/products/types.ts client/components/products/add-product-form-state.ts client/components/products/product-additional-details-fields.tsx client/lib/hooks/use-save-product-mutation.ts client/__tests__/product-form-menu-item-fields.test.tsx client/__tests__/save-product-track-stock.test.ts
  git commit -m "feat: add the track stock switch for restaurants and the size group field to the product form"
  ```

## Task 14: Till listing counts and bulk listing treat size groups atomically and skip controlled products (A-441, till half)

**Files:**
- Modify: `client/lib/db/queries/product-visibility.ts` (`countListedProducts` and `previewBulkListing().listed`: add `COALESCE(is_controlled, 0) = 0` and count slots; `toList` in slots; `setProductsShowOnline(true, maxToList)` slices **groups** (key `variant_group ?? id`, order by first member's `name, id`) so a group is listed whole or not at all)
- Test: `client/__tests__/product-visibility-size-groups.test.ts`

- [ ] **Step 1: Write the failing tests** (real sql.js): three sizes in one group + two singles → `countListedProducts() === 3` when all listed; `setProductsShowOnline(true, 2)` from all-unlisted lists either the whole group or none of it and reports `changed` in rows, `skippedCap` in rows; preview `toList` counts slots. A-441: a `show_online = 1, is_controlled = 1` row is not in `countListedProducts()` nor `previewBulkListing().listed`; a controlled row sharing a group key does not add a slot.
- [ ] **Step 2: Run** `cd client && npx vitest run __tests__/product-visibility-size-groups.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** (same distinct-count expression as Task 5).
- [ ] **Step 4: Run** it plus `cd client && npx vitest run __tests__/*listing* __tests__/*show-online*` — Expected: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add client/lib/db/queries/product-visibility.ts client/__tests__/product-visibility-size-groups.test.ts
  git commit -m "feat: count size groups as one listing slot on the till, list them whole, and stop counting controlled products (A-441)"
  ```

## Task 15: Unknown profit for uncosted lines, in every COGS reader

Rule: a line with `sale_items.cost_price IS NULL` (only untracked lines after Task 10) has unknown cost. Its revenue is excluded from every gross-profit and margin figure and reported separately as "Revenue without cost"; when all revenue in a figure is uncosted, the profit/margin shows "Unknown". Lines with `cost_price = 0` (pharmacy, spot-sourced, legacy) keep today's maths.

**Shared pieces** (create `client/lib/db/queries/uncosted-sql.ts`):
- `COSTED_LINE_SQL = (alias: string) => \`${alias}.cost_price IS NOT NULL\``
- `UNCOSTED_REVENUE_SQL = (alias: string) => \`SUM(CASE WHEN ${alias}.cost_price IS NULL THEN ${alias}.total_price ELSE 0 END)\``
- `lineGrossProfit(item: { cost_price: number | null; total_price: number; quantity: number }): number | null` in `client/lib/utils/sale-line-profit.ts` (NULL cost → `null`)
- `formatKnownMoney(value: number | null, format: (n: number) => string): string` → `"Unknown"` for null.

**COGS readers that treat NULL cost as zero today, each changed and each tested** (grep `cost_price` under `client/lib/db/queries` and `cost_price ||` / `med_cost_price ||` under `client/lib/hooks` and `client/components` to confirm nothing new appeared):
1. `client/lib/db/queries/reports.ts::fetchProfitLossReportData()` — per-month `uncosted`; "Gross Profit" / "Margin %" on `revenue - uncosted`; new column "Revenue Without Cost".
2. `client/lib/db/queries/bi-metrics.ts` (`cogsData` sits beside a new `uncostedRevenueData`) and `client/lib/hooks/use-bi-data.ts` (lines ~82-86 `grossProfit = netSales - totalCogs`: subtract uncosted revenue first; expose `uncostedRevenue`, `grossMarginKnown`).
3. `client/lib/db/queries/finance.ts::getCurrentMonthCOGS()` (line ~51) and its consumer `client/lib/hooks/use-finance-data.ts`.
4. `client/lib/db/queries/report-trends.ts::getAdvancedMonthlySalesData()` (monthly `cogs`, line ~25).
5. `client/lib/db/queries/sales.ts::getDailyCloseData()` items (line ~281, already rewritten in Task 9) and its consumer `client/lib/hooks/use-daily-close-data.ts` (lines ~189 and ~204 `item.cost_price || item.med_cost_price || 0`).
6. `client/components/pos/transaction-summary-grid.tsx` (line ~9 `item.med_cost_price || 0`) — per-sale profit shows "Unknown" for an uncosted line.
- UI: the P&L tab, BI card, finance card, trends chart tooltip and daily-close PDF (`client/components/reports/daily-close/daily-close-pdf.tsx`) print "Unknown" plus "Some items have no cost price" where a margin would be.
- Test: `client/__tests__/unknown-profit-uncosted-lines.test.ts`

- [ ] **Step 1: Write the failing tests** (real sql.js; one fixture shared by all six readers: tracked ₦6,000 with cost ₦4,000, untracked ₦4,000 with NULL cost, and a pharmacy line ₦1,000 with cost 0, all in one month and one day)
  - P&L: Gross Profit excludes the ₦4,000 (`"3000.00"`: 6,000 + 1,000 − 4,000), "Revenue Without Cost" `"4000.00"`, Margin over ₦7,000; a month with only the untracked line → `"Unknown"` for Gross Profit and Margin, never `100.0%`.
  - BI: `grossProfit === 3000`, `uncostedRevenue === 4000`; untracked-only window → `grossMarginKnown === false`.
  - Finance card COGS/gross figure, monthly trends `cogs` paired with uncosted revenue, daily close profit (₦3,000, uncosted ₦4,000), and transaction summary grid ("Unknown" on the untracked line, ₦1,000 profit on the pharmacy line).
  - Anti-goal pin: with the untracked line removed, every reader returns exactly what it returned before this task (pharmacy cost-0 line still counts as ₦1,000 profit).
- [ ] **Step 2: Run** `cd client && npx vitest run __tests__/unknown-profit-uncosted-lines.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** it plus `cd client && npx vitest run __tests__/finance-reports* __tests__/daily-close-* __tests__/profit-loss-* __tests__/bi-* __tests__/reports-* && npx tsc --noEmit` — Expected: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add client/lib/db/queries/uncosted-sql.ts client/lib/utils/sale-line-profit.ts client/lib/db/queries/reports.ts client/lib/db/queries/bi-metrics.ts client/lib/hooks/use-bi-data.ts client/lib/db/queries/finance.ts client/lib/hooks/use-finance-data.ts client/lib/db/queries/report-trends.ts client/lib/db/queries/sales.ts client/lib/hooks/use-daily-close-data.ts client/components/pos/transaction-summary-grid.tsx client/components/reports client/__tests__/unknown-profit-uncosted-lines.test.ts
  git commit -m "feat: report profit as unknown for sale lines without a cost in every profit figure instead of counting them as pure profit"
  ```
  This task is the largest; if a session runs out, split after reader 3 (commit 1-3, then 4-6) with the same test file growing.

## Task 16: Web storefront: sizes, availability labels and restaurant copy

**Files:**
- Modify: `web/lib/types/storefront.ts` (`strength?: string | null; is_available?: boolean`)
- Modify: `web/lib/storefront-product.ts::stockHint()` (`is_available === false` → `{ kind: "out" }` before reading `stock_quantity`)
- Modify: `web/components/storefront/product-card.tsx` (new prop `storeType?: string | null`; title `name – strength` outside pharmacies; cart line `name` stored with the size; hint labels use `stock.in.restaurant` / `stock.out.restaurant` for restaurants and `stock.unavailable` when `is_available === false` elsewhere), and pass `storeType` from `featured-products.tsx` and `storefront-catalog-view.tsx`
- Modify: `web/lib/storefront-copy.ts` (`RESTAURANT_COPY` in `COPY_BY_TYPE`, `"tagline.restaurant"` in `TAGLINE_BY_TYPE`)
- Modify: `web/components/storefront/ordering-steps.tsx` (`kind` from a `Map` of store type → `"pharmacy" | "restaurant" | "retail"`; prop becomes `storeType` or keep `isPharmacy` and add `isRestaurant`, whichever the two callers already have)
- Modify: `web/lib/storefront-messages-en.ts`, `web/lib/storefront-messages-fr.ts` (new keys: `tagline.restaurant`, `stock.in.restaurant` = "Available", `stock.out.restaurant` = "Sold out", `stock.unavailable` = "Unavailable" (owner pick for non-restaurants; matches the till term), `steps.choose.body.restaurant`, `steps.collect.body.restaurant`; French equivalents)
- Test: `web/__tests__/storefront-menu-items.test.tsx`, extend `web/__tests__/storefront-product.test.ts`

- [ ] **Step 1: Write the failing tests**
  - `stockHint({ is_available: false, stock_quantity: 10 })` → `out`; `stockHint({ in_stock: true })` (untracked, no quantity) → `in`; a response without `is_available` behaves as today.
  - Restaurant card: heading "Chicken Pizza – Medium", label "Available", Add enabled at no `stock_quantity`; unavailable → "Sold out", Add disabled (`getByRole("button", { name: /add/i })` toBeDisabled).
  - Hardware card unavailable with 10 in stock → "Unavailable", Add disabled; an untracked restaurant card with no stock reads "Available" (availability independent of stock).
  - Pharmacy card with strength "500mg" → heading without the strength.
  - Adding the restaurant item puts `"chicken pizza – Medium"` (or the display-cased equivalent the cart already uses) in `useCartStore` for that slug.
  - Ordering steps for a restaurant render the restaurant bodies; the i18n parity test (`storefront-i18n.test.ts`) still passes with the French keys.
- [ ] **Step 2: Run** `cd web && npx vitest run __tests__/storefront-menu-items.test.tsx __tests__/storefront-product.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.** Copy text stays plain and factual (no claims about delivery times the store has not set).
- [ ] **Step 4: Run** `cd web && npx vitest run __tests__/storefront-* && npx tsc --noEmit` — Expected: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add web/lib/types/storefront.ts web/lib/storefront-product.ts web/components/storefront/product-card.tsx web/components/storefront/featured-products.tsx web/components/storefront/storefront-catalog-view.tsx web/lib/storefront-copy.ts web/components/storefront/ordering-steps.tsx web/lib/storefront-messages-en.ts web/lib/storefront-messages-fr.ts web/__tests__/storefront-menu-items.test.tsx web/__tests__/storefront-product.test.ts
  git commit -m "feat: show sizes, sold-out and available labels and restaurant wording on the storefront"
  ```

## Task 17: Till terminology for restaurants

**Files:**
- Modify: `client/lib/context/store-terminology.ts` (complete the `BY_TYPE` entry `"restaurant"` created in Task 11: `product: "Menu item"`, `products: "Menu items"`, `registration_number: "Reg. No"`, `category: "Menu section"`, `stock: "Stock"`)
- Test: `client/__tests__/store-types.test.tsx` (extend the terminology case)

- [ ] **Step 1: Write the failing test**: rendering the product list header for a restaurant store shows "Menu items" and the category filter "Menu section" (component-level, through `useStore().t`), not a test of the Map constant.
- [ ] **Step 2: Run** `cd client && npx vitest run __tests__/store-types.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same — Expected: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add client/lib/context/store-terminology.ts client/__tests__/store-types.test.tsx
  git commit -m "feat: call products menu items and categories menu sections in restaurant stores"
  ```

## Task 18: Documentation and knowledge updates

**Files:**
- `web/lib/guides/inventory-guides.ts` (new guide `restaurant-menu-items`: track stock off, sizes and size groups, sold-out toggle, unknown profit), `web/lib/guides/storefront-guides.ts` (sold-out and size-group slot counting in the plan guides' listing-cap text), `web/lib/guides/pos-guides.ts` (sold-out toggle at the till). Do not describe add-ons.
- `client/lib/constants/did-you-know-tips-catalog.ts`: `id: "mark-item-unavailable"`, `permission: "process_sales"`, no gate (all plans; wording "Sold out" for restaurants is not possible in a static tip, so say "Mark an item unavailable (Sold out in restaurants)"); `id: "restaurant-made-to-order-items"`, `permission: "manage_products"`, no gate, text says "In restaurant stores". Run `cd client && npx vitest run __tests__/did-you-know-*` and `cd web && npx vitest run __tests__/guides.test.ts`.
- `docs/FEATURE_LIST.md`, `docs/SYSTEM_FEATURES_DOCUMENTATION.md` (Phase 1A as shipped; online add-ons explicitly "not yet").
- `laravel-server/AGENTS.md` sections `### Store types` (line ~943) and `### Online listing cap` (line ~2047), plus a short new section "Menu-item product flags" (guard, NULL semantics, the rule that any future non-sync writer of `is_available` must stamp `SyncRowStamp::for('products')`). Read only those sections.
- `client/AGENTS.md`: grep `^## ` for the product form section (`## Catalog actions, product form and camera`) and the POS/spot-sourcing section; add the untracked-stock path, the `sale_items.product_name` snapshot and `resolveSaleLineName`.
- `web/AGENTS.md` `## Storefront chrome and display conventions`: size display, availability labels.
- `docs/state-machines/01-pos-cart-and-sales.md` (untracked lines, sold-out refusal, snapshot) and `docs/state-machines/12-storefront-orders-and-intents.md` (two availability checks at checkout).
- `docs/project-knowledge/decision-log.md`: **DEC-010** (free on `dev` at 780dae60; re-grep `DEC-[0-9]*` across `dev` and open worktree branches before writing; parallel branches can take the same id. Same for `A-` ids: `dev`'s highest is A-455 and branch `worktree-agent-af286c04c68577923` already uses A-456) recording the approved 1A decisions and the not-built list from design §8.
- `docs/project-knowledge/action-register.md`: the pre-launch checklist (Task 19) as an open action owned by the owner.
- `docs/FEATURE_ROADMAP_SPEC.md`: if a restaurant item exists, move 1A out; leave 1B/2 in.

- [ ] **Step 1:** Make the edits.
- [ ] **Step 2:** Run `cd web && npx vitest run __tests__/guides.test.ts && npx tsc --noEmit` and `cd client && npx vitest run __tests__/did-you-know-* && npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 3: Commit**
  ```bash
  git add web/lib/guides client/lib/constants/did-you-know-tips-catalog.ts docs laravel-server/AGENTS.md client/AGENTS.md web/AGENTS.md
  git commit -m "docs: document restaurant menu items phase 1A in the guides, tips, feature docs, state machines and decision log"
  ```

## Task 19: Release and pre-launch checklist (no code)

- [ ] Full gates: `cd laravel-server && php artisan test && composer run analyse`; `cd client && npx tsc --noEmit && npx vitest run`; `cd web && npx tsc --noEmit && npx vitest run`.
- [ ] Owner-approved only: local `php artisan migrate` + `cd client && npm run test:schema`.
- [ ] Deploy the server (migration runs on deploy) before web and client; confirm the production migration ran before publishing the client. Nobody touches production from this plan without the owner.
- [ ] The pre-launch device check stays, but no extra gating is built (owner, 2026-12-05: no version gate, no re-pull, no SyncGate block). Before switching any store to `restaurant`: the owner (or someone with clearance) reads `SELECT device_id, device_label, app_version, last_synced_at FROM user_devices WHERE store_id = ?` and confirms every till of that store reports the new version (pair each `DRX-…` id with its label).
- [ ] On a real restaurant till PWA: confirm the new bundle is actually running after an update (DEC-006: a new version is offered, not forced). Close and reopen the installed app, accept the update prompt, and check the version in Settings matches; record what was needed in `docs/project-knowledge/action-register.md`.
- [ ] Browser check (permission-gated UI, `.agents/AGENTS.md` §9): as a cashier with `process_sales`, as a user without it, and as a manager on a restaurant store, verify the sold-out toggle visibility and its Activity Log line, an untracked sale at zero stock, a sold-out refusal, and a storefront order of an untracked item.

---

## Owner decisions recorded after the plan review (2026-12-05)

The six questions from the first draft are decided:
1. Untracked items show profit "Unknown" in 1A, never zero; no `standard_cost` column (Tasks 10, 15).
2. Till terminology gains `available`, `unavailable`, `unavailable_toast`, `mark_available`, `mark_unavailable`; restaurant = Available / Sold out, every other type = Available / Unavailable; independent of inventory (Task 11). Storefront non-restaurant wording is "Unavailable" (Task 16).
3. Keep `sale_items.product_name`; rename the join alias at every `sales.ts` site; `resolveSaleLineName` is the single consumer path (Task 9).
4. Any `process_sales` user may toggle availability; the change is audited and shown in the Activity Log (Task 11).
5. The tracked → untracked block while stock is on hand is enforced on the till (Task 13) and the server (Task 4).
6. A-441 (counting/ranking half) is fixed in Tasks 5 and 14; the `show_online` INSERT-default half is a separate follow-up.
Also: `is_available` for all store types, `track_stock = 0` restaurant-only; no pull re-wind (Task 8); local migrations and `test:schema` only with explicit approval.

## Open questions for the owner

None that change what gets built. One judgement call is flagged for review rather than asked: Task 4 reverts a former restaurant's untracked items to tracked on their next write (not all at once when the store type changes).

## Risks

- **Rewritten sale-item queries** (Task 9) touch every receipt, the transaction list search and returns; a mistake shows wrong names on past receipts. Mitigated by the deleted-product history tests and the new snapshot tests.
- **No re-pull:** an old till that pulled a product written by the updated server (for example `is_available = 0`) drops the column and keeps its watermark, so after it updates it still reads NULL (available) until that product changes again. Accepted by the owner given the fleet size; the pre-launch device check covers restaurant tills, and the next toggle re-sends the row.
- **Server stock-on-hand block** can revert a legitimate switch when the same push carries the product change before the stock-draining sale (Task 4 test); the till re-pulls the tracked value and the owner switches again.
- **Stale tills** keep refusing untracked items at stock 0, keep selling sold-out items and restock returns into phantom batches until updated; Task 7 and Task 12 keep their phantom batches out of reports, and the pre-launch check gates restaurant enablement.
- **Old tills drop `sale_items.product_name` on pull**: a sale made on an updated till and viewed on an old till shows the live name; once the old till updates, rows it re-pushes (full-row resend) would send no `product_name` key and leave the server value alone (Task 2 test pattern), but its local copy stays NULL until the row changes server-side. Acceptable for 1A; noted.
- **Group ranking in PHP** (Task 5) loads the store's product ids, as today's `rankedIds` already does; fine at the 300/50 caps, revisit for very large catalogues.
- **`SyncController.php` is 904 lines**; this plan adds a few lines at two call sites and does not split it.
- **DEC id and A- id collisions** with parallel branches (known quirk): re-grep on `dev` before committing Task 18 and Task 2's FIXED_BUGS move.

## Not verified while planning

- Which query feeds the stock-audit count sheet (Task 12 names the files to search).
- Where the after-sale receipt dialog gets its line names (`pos-receipt-dialog.tsx` via `saleToReceiptTransaction` or the cart); Task 9 changes both mappers so either path is covered, but the call sites were not traced.
- Whether `featured-products.tsx` and `storefront-catalog-view.tsx` already hold the store's `store_type` to pass down (Task 16).
- Whether `StorefrontOrderNotifier` and the till's online-orders modal print item names that should also carry the size.
- Laravel-side sales reports: none found that compute profit from `sale_items.cost_price`; admin stock reports (`StockDivergenceService`) read batches only, so untracked items (no batches) should not appear, but phantom batches from stale tills would.
- The exact location in `use-pos-payment.ts` where `writeSaleTransaction` is called (Task 9 adds `storeType` there).
