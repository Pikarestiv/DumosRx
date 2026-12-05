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
- Missing cost on an untracked item is "unknown", never 100% profit. Pharmacy and other tracked items keep today's maths.
- `.agents/AGENTS.md`: files < 350 lines where you create them; no explanatory comments; dates `DD/MM/YYYY`; no `window.confirm`; one-sentence Conventional Commit, no body.
- Commit messages in this plan carry no `Co-Authored-By` trailer (owner rule).
- Deploy order: Laravel (migration + guards + checkout) → web storefront → client. The web and client must tolerate a server response without the new fields (treat missing as NULL).
- **Never run `php artisan migrate` against the local MySQL, nor `npm run test:schema` (it reads local MySQL through tinker and only passes once the migration is applied), without the owner's explicit approval (`.agents/AGENTS.md` §12).** `php artisan test` is safe (sqlite `:memory:`). Never touch production.

## Review Focus

1. **Size-group key spelling.** MySQL compares `variant_group` case-insensitively, SQLite case-sensitively, so "Pizza " and "pizza" would count as one group on the server and two on the till. Normalise to `trim` + lowercase on both write paths (Task 4, Task 13) and pin it in both packages' tests.
2. **Item marked sold out while already in a cart or a held sale.** The cart refuses to add it; the plan also refuses to complete a sale containing it (Task 11 test `refuses to complete a sale with a line marked unavailable after it was added`) so a cashier sees why rather than the storefront and till disagreeing.
3. **An online order containing an untracked item reaches the till.** `findOnlineOrderStockGaps` would report every untracked line as a gap; Task 10 pins that it does not.
4. **A full-row resend from a device whose local row still has `track_stock` NULL** (force-sync or identity reconcile before its first re-pull). Version checks should keep the server's `0`; Task 2 pins it for the equal-version and lower-version cases.
5. **Receipt reprint of a sale made before the update** (`sale_items.product_name` NULL) must show the live name and, outside pharmacies, the live size, without ever showing the size twice for a new snapshot (Task 9).

---

## Design vs. code disagreements found while planning (resolved in the tasks)

| Design says | Code says | Plan does |
|---|---|---|
| A-455: `PushRowWriter :57-64` "repeats the reset after the fill" | `applyNotNullColumnDefaults()` works on the model after `forceFill`; on UPDATE the model already holds the stored value, so it only fills a genuinely empty column. The reset comes from `PushPayloadNormalizer::normalizePushPayload()` lines 147-157 injecting `pack_size = 1` / `unit_of_measure = 'piece'` into the payload. | Task 2 deletes the normaliser's product default block; the model-level fill in `PushRowWriter` keeps INSERTs NOT NULL-safe. Tests prove both. |
| Listing cap lives in `StorefrontListingTrimmer` / `StorefrontCatalogService` | The count and the over-cap refusal live in `app/Services/Storefront/StorefrontListingCap.php` (`listedCount()`, `withholdsListing()`); the catalog service has no cap logic. The till has its own counts in `client/lib/db/queries/product-visibility.ts`. | Task 5 changes `StorefrontListingCap` + `StorefrontListingTrimmer`; Task 14 changes the client counts. |
| `storefront-appearance.tsx` is a web file | It is `client/components/settings/store/storefront-appearance.tsx` (`presetFor()`). | Task 3 edits the client file. |
| Terminology Map can rename catalog → Menu, "In stock" → "Available", "Out of stock" → "Sold out" | `client/lib/context/store-terminology.ts` has only five keys: `product`, `products`, `registration_number`, `category`, `stock`. There is no catalog / in-stock / out-of-stock key on the till. | Task 17 maps the five existing keys; storefront In stock / Out of stock wording is done in web messages (Task 16). Adding new till keys is an open question. |
| Client pull window is rewound "via `rewindPullWindow`" | `rewindPullWindow()` (`client/lib/db/sync-engine/pull-window.ts:143`) uses the live DB handle and spends the 3-rewind budget (`MAX_PULL_WINDOW_REWINDS`), then restores the baseline. Schema migrations run earlier through a `DbAdapter`. | Task 8 clears the `products` watermark inside `runSchemaMigrations` with the same SQL effect (`last_synced_at = NULL, server_cursor = NULL`) only when the columns were just added, without touching the rewind budget. |
| "Bump `_version` / `_synced_at` on any non-sync endpoint writing `is_available`" | No server endpoint outside sync push writes `products.is_available` (checked `app/Http/Controllers`, `app/Services`; only the listing cap/trimmer and admin catalog repair write products, all via `SyncRowStamp::for('products')`). | Nothing to build; Task 18 records the rule in `laravel-server/AGENTS.md`. |
| Unknown profit for "an untracked item with no cost price" | `products` has no `cost_price` column on either side (dropped 2026-06-28); cost comes only from batches, and an untracked item has none. So in 1A every untracked sale line is uncosted. | Task 10 writes `sale_items.cost_price = NULL` for uncosted untracked lines; Task 15 reports them as unknown. Adding a per-product cost is an open question. |
| Storefront WhatsApp text shows the size | The text is built from the order lookup's `product_name`, which `StorefrontInteractionService` (line 69) fills from the live `products.name`; `online_order_items` has no name snapshot. | Task 6 appends the size there for non-pharmacy stores; no online-order snapshot column in 1A. |
| `sale_items.product_name` column name | Every till query that names a line does `SELECT si.*, m.name AS product_name` (`client/lib/db/queries/sales.ts:14, 24, 75`). Adding a column called `product_name` makes `si.*` and the alias collide; which one wins depends on the driver. | Task 9 renames the join alias (`live_name`), selects the snapshot as `snapshot_name`, resolves `product_name` in TypeScript, and pins it with a test. Keeping the design's name; see open question 3. |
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
- Modify `lib/db/queries/products.ts` (`getProductsWithStock`), `lib/hooks/use-pos-cart.ts`, `components/pos/pos-product-card.tsx`
- Modify `lib/db/queries/inventory-alerts.ts`, `lib/db/queries/inventory-stats.ts`, `lib/db/batch-quantity.ts`, `lib/db/sync-engine/stock-integrity.ts`, `lib/db/queries/procurement.ts`
- Modify `lib/hooks/use-save-product-mutation.ts`, `components/products/product-additional-details-fields.tsx`, `components/products/add-product-form-state.ts`, `components/products/types.ts`
- Modify `lib/db/queries/product-visibility.ts`
- Modify `lib/db/queries/reports.ts`, `lib/db/queries/bi-metrics.ts`, `lib/hooks/use-bi-data.ts`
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
- Modify: `laravel-server/app/Services/Sync/PushPayloadNormalizer.php:150-155` (delete the `pack_size` / `unit_of_measure` defaults; keep the `PRODUCT_SYNC_FORBIDDEN_FIELDS` loop)
- Test: `laravel-server/tests/Feature/ProductPartialUpdateDefaultsTest.php`
- Docs: move A-455 from `docs/KNOWN_BUGS.md` (entry and any summary/order table rows) to `docs/FIXED_BUGS.md`

**Interfaces:** none new. `PushRowWriter::applyNotNullColumnDefaults()` stays as the only default-filler.

- [ ] **Step 1: Write the failing tests**
  - `test_a_partial_update_leaves_pack_size_and_unit_of_measure_alone`: seed a product with `pack_size = '12'`, `unit_of_measure = 'box'`, `_version = 3`; push UPDATE payload `{id, show_online: false, _version: 3}` → `pack_size === '12'`, `unit_of_measure === 'box'`, `show_online === false`. (Fails today: becomes `1` / `'piece'`.)
  - `test_a_partial_update_leaves_every_menu_item_column_alone`: product with `track_stock = false` (restaurant store), `is_available = false`, `variant_group = 'margherita'`; UPDATE `{id, selling_price: 4500, _version}` → all three unchanged.
  - `test_an_old_clients_full_row_resend_leaves_the_new_columns_alone`: same product; push an **INSERT** (the resent-insert path used by `client/lib/db/force-sync.ts` and `reconcile-identity.ts`) carrying every pre-1A column and none of the new keys, equal `_version` → new columns unchanged.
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
- Modify: `laravel-server/app/Http/Controllers/Api/App/SyncController.php` (INSERT branch ~line 320 and UPDATE branch ~line 501, beside `$listingCap->withholdsListing()`)
- Test: `laravel-server/tests/Feature/ProductBehaviourGuardTest.php`

**Interfaces:**
- Produces: `ProductBehaviourGuard::corrects(string $table, Model $model): bool` — on `products` only: sets `track_stock = true` when it is `false` and the row's store is not a restaurant (store-less rows count as not a restaurant); sets `is_addon = null` when truthy; sets `variant_group` to `mb_strtolower(trim(...))`, or `null` when blank. Returns true when it changed `track_stock` or `is_addon` (so the controller re-stamps). Caches store type per store id like `StorefrontListingCap::$caps`.
- Consumes: `StorefrontListingCap::stampWithheld(Model $model)` to move a corrected row past the pushed version so the till pulls the server value back (same mechanism as the listing-cap withhold).

- [ ] **Step 1: Write the failing tests**
  - `test_a_pharmacy_cannot_turn_stock_tracking_off`: pharmacy store, INSERT `track_stock: 0` → row `track_stock === true`; the row is re-versioned so the till pulls it back (assert it exactly as `StorefrontOnlineListingCapTest::test_turning_a_product_on_past_the_cap_is_refused_and_the_till_pulls_it_back_off` does).
  - Same for UPDATE on an existing pharmacy product, and for `general`, `supermarket`, `hardware` via a data provider.
  - `test_a_restaurant_can_turn_stock_tracking_off`: restaurant store, UPDATE `track_stock: 0` → `false`, response version equals stored version.
  - `test_add_on_flag_is_refused_for_every_store_until_phase_1b`: restaurant store, INSERT `is_addon: 1` → stored `null`.
  - `test_a_size_group_key_is_trimmed_and_lowercased`: `variant_group: '  Margherita '` → `'margherita'`; `''` → `null`.
  - `test_a_stale_tills_sale_of_an_untracked_item_is_accepted`: push a `sales` + `sale_items` pair for an untracked restaurant product with `stock_batch_id: null` → both rows stored, no `failed` entry (no push-side refusal).

- [ ] **Step 2: Run to verify failure**
  Run: `cd laravel-server && php artisan test --filter=ProductBehaviourGuardTest`
  Expected: FAIL (`false` stored for the pharmacy).

- [ ] **Step 3: Implement** the guard, resolve it next to `$listingCap` in `SyncController::push()`, call `$guardCorrected = $behaviourGuard->corrects($change['table_name'], $model);` right before `$model->save()` at both sites, and call `$listingCap->stampWithheld($model)` when either `$listingWithheld` or `$guardCorrected` is true (one stamp).

- [ ] **Step 4: Run to verify pass, plus Task 1's pending test and the sync suites**
  Run: `cd laravel-server && php artisan test --filter='ProductBehaviourGuardTest|MenuItemColumnsSyncTest|SyncEndpointTest|StorefrontOnlineListingCapTest' && composer run analyse`
  Expected: PASS, no new PHPStan errors.

- [ ] **Step 5: Commit**
  ```bash
  git add laravel-server/app/Services/Sync/ProductBehaviourGuard.php laravel-server/app/Http/Controllers/Api/App/SyncController.php laravel-server/tests/Feature/ProductBehaviourGuardTest.php laravel-server/tests/Feature/MenuItemColumnsSyncTest.php
  git commit -m "feat: refuse untracked stock outside restaurant stores and the add-on flag on sync push"
  ```

## Task 5: Server listing cap treats a size group as one atomic slot

**Files:**
- Modify: `laravel-server/app/Services/Storefront/StorefrontListingCap.php` (`listedCount()`, `withholdsListing()`)
- Modify: `laravel-server/app/Services/Storefront/StorefrontListingTrimmer.php` (`trimToCap()`, `relistTrimmed()`, `rankedIds()`)
- Test: `laravel-server/tests/Feature/StorefrontSizeGroupListingCapTest.php`

**Interfaces:**
- Produces: `StorefrontListingCap::listedCount(string $storeId): int` = `COUNT(DISTINCT CASE WHEN variant_group IS NULL THEN id END) + COUNT(DISTINCT variant_group)` over `show_online = true` rows of the store (portable to MySQL and sqlite).
- Produces: `StorefrontListingTrimmer::rankedGroups(Store $store, bool $listed, bool $onlyRemembered = false): Collection<int, Collection<int, string>>` (private) — the existing `rankedIds` ordering, folded in PHP into groups keyed by `variant_group ?? id`, each group ranked at its best member's position. `trimToCap` slices groups after `$cap` and flattens; `relistTrimmed` takes whole groups while slots remain.

- [ ] **Step 1: Write the failing tests** (Pro cap, use `fillToCap()` style from `StorefrontOnlineListingCapTest`; set the cap via config to 3 for readability if the existing tests do so, otherwise seed to `cap - n`)
  - `test_a_size_group_uses_one_slot`: Small/Medium/Large with `variant_group = 'margherita'` listed + cap-1 singles → `listedCount === cap`.
  - `test_a_new_size_joins_a_listed_group_at_the_cap`: at cap with the group listed, INSERT a fourth size `show_online: 1` in the group → stays listed, no withhold stamp.
  - `test_a_new_group_past_the_cap_is_withheld_whole`: at cap, push Small then Medium of a new group → both `show_online === false`.
  - `test_a_trim_never_splits_a_group`: over cap; the group's best seller ranks just inside the cut, its other sizes have no sales → after `trimToCap()` all three sizes are listed (or all three unlisted when the group ranks outside); assert no store ends with a group whose members disagree on `show_online`.
  - `test_a_trim_keeps_exactly_cap_slots`: listed slot count after trim `=== cap`.
  - `test_a_relist_restores_whole_groups_only`: Enterprise upgrade with fewer free slots than remembered groups → every relisted group fully listed, every other remembered group fully unlisted.
  - `test_groups_are_per_store`: same `variant_group` in two stores counts once in each.

- [ ] **Step 2: Run to verify failure**
  Run: `cd laravel-server && php artisan test --filter=StorefrontSizeGroupListingCapTest`
  Expected: FAIL (`listedCount` counts 3 for the group).

- [ ] **Step 3: Implement.** In `withholdsListing()`, after the existing `getOriginal('show_online')` early return, return false when the model has a `variant_group` and another listed, non-deleted row of the same store shares it.

- [ ] **Step 4: Run to verify pass**
  Run: `cd laravel-server && php artisan test --filter='StorefrontSizeGroupListingCapTest|StorefrontOnlineListingCapTest|StorefrontListingTrimTest|StorefrontStarterTierTest'`
  Expected: PASS (existing cap tests unchanged: rows without a group still count one each).

- [ ] **Step 5: Commit**
  ```bash
  git add laravel-server/app/Services/Storefront/StorefrontListingCap.php laravel-server/app/Services/Storefront/StorefrontListingTrimmer.php laravel-server/tests/Feature/StorefrontSizeGroupListingCapTest.php
  git commit -m "feat: count a size group as one online listing slot and never trim or relist part of a group"
  ```

## Task 6: Storefront catalog, resource and checkout honour the two availability checks

**Files:**
- Modify: `laravel-server/app/Http/Resources/StorefrontProductResource.php` (add `is_available`; for `track_stock === false` omit `stock_quantity` and set `in_stock` to the availability)
- Modify: `laravel-server/app/Models/Product.php::scopeInStockFirstAt()` (untracked ranks as in stock)
- Modify: `laravel-server/app/Services/Storefront/StorefrontCheckoutService.php::checkAvailability()`
- Modify: `laravel-server/app/Services/Storefront/StorefrontInteractionService.php` (line ~69 order item `product_name`)
- Test: `laravel-server/tests/Feature/StorefrontMenuItemAvailabilityTest.php`

**Interfaces:**
- Produces: resource fields `is_available: bool` (NULL → true), `in_stock: bool` = `is_available && (untracked || stock > 0)`; `stock_quantity` absent for untracked rows.
- Produces: `checkAvailability(Store, array $orderItems, array $productNames): ?JsonResponse` — loads `track_stock`, `is_available` for the order's product ids once; returns 422 `"{name} is not available right now."` for `is_available === false`; skips the quantity check for `track_stock === false`. Still called both in `priceCart()` and inside the `placeOrder()` transaction.

- [ ] **Step 1: Write the failing tests**
  - `test_an_untracked_item_with_no_stock_is_listed_as_in_stock`: GET the public products endpoint → item `in_stock === true`, no `stock_quantity` key.
  - `test_an_untracked_item_is_not_demoted_by_in_stock_first_ordering`: alphabetically-first tracked item at 0 stock, untracked item "Z" → "Z" precedes it.
  - `test_an_unavailable_item_shows_not_in_stock_even_with_stock`: tracked, 10 on hand, `is_available = false` → `in_stock === false`, `is_available === false`.
  - `test_checkout_accepts_an_untracked_item_with_no_stock`: place order with quantity 3 → 201/200, order total re-priced from `products.selling_price` (send a tampered price in the payload; assert stored unit price is the DB price).
  - `test_checkout_refuses_an_unavailable_untracked_item`: `track_stock = false`, `is_available = false` → 422 with message containing the product name; no `online_orders` row.
  - `test_checkout_refuses_an_unavailable_tracked_item_with_stock` → 422.
  - `test_an_item_marked_unavailable_between_pricing_and_placing_is_refused`: flip `is_available` after `priceCart` (call service methods directly) → `placeOrder` throws `StorefrontStockUnavailableException`.
  - `test_a_pharmacy_item_still_needs_stock`: tracked pharmacy item at 0 → 422 "Insufficient stock" (unchanged).
  - `test_the_order_lookup_names_the_size_outside_pharmacies`: restaurant order for "chicken pizza" size "Medium" → lookup `items[0].product_name === 'chicken pizza – Medium'`; pharmacy with strength "500mg" → `'paracetamol'` unchanged.

- [ ] **Step 2: Run to verify failure**
  Run: `cd laravel-server && php artisan test --filter=StorefrontMenuItemAvailabilityTest`
  Expected: FAIL.

- [ ] **Step 3: Implement.** In `scopeInStockFirstAt` order by `CASE WHEN products.track_stock = 0 THEN 1 ELSE (<existing subquery>) END`. Use the en dash separator `' – '` (U+2013, as in the design example) everywhere a size is appended, server and client.

- [ ] **Step 4: Run to verify pass, plus storefront suites**
  Run: `cd laravel-server && php artisan test --filter='StorefrontMenuItemAvailabilityTest|StorefrontCatalogPaginationTest|StorefrontListingTest|StorefrontOrderLifecycleTest|StorefrontControllerTest|StorefrontInteractionTest'`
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

## Task 8: Client schema, migrations, types and the one-time products re-pull

**Files:**
- Modify: `client/lib/db/schema.ts` (`products`: `track_stock INTEGER, is_available INTEGER, variant_group TEXT, is_addon INTEGER` after `show_online`; `sale_items`: `product_name TEXT` after `product_id`)
- Modify: `client/lib/db/schema-migrations.ts` (`SYNC_COLUMN_MIGRATIONS` entries for both tables, no `DEFAULT`; new `repullProductsWhenMenuColumnsArrive(adapter)` wired in `runSchemaMigrations`)
- Modify: `client/lib/types/product.ts` (`Product`, `NewProductPayload`: `track_stock?: number | null; is_available?: number | null; variant_group?: string | null; is_addon?: number | null`; `POSProduct`: `track_stock: boolean; is_available: boolean; variant_group: string | null`), `client/lib/types/sale.ts` (`SaleItemDetail.product_name` stays; no new field needed)
- Test: `client/__tests__/menu-item-schema-migration.test.ts`

**Interfaces:**
- Produces: on a database whose `products` lacked `track_stock` before this run, every `_sync_state` row with `table_name = 'products'` ends with `last_synced_at = NULL`, `server_cursor = NULL`, `rewound_from = COALESCE(rewound_from, last_synced_at)`, `rewind_count` unchanged. Detect "lacked" with `PRAGMA table_info(products)` **before** `runSyncColumnMigrations`; apply the reset **after** `scopeSyncStateToStore`.

- [ ] **Step 1: Write the failing tests** (real sql.js via `makeSqlJsAdapter`, as in `diagnose-legacy-schema.test.ts`)
  - `adds the menu-item columns to a legacy database`: build a DB from a pre-1A `products`/`sale_items` CREATE, run `runSchemaMigrations` → PRAGMA lists all five columns; existing rows read NULL.
  - `clears the products pull watermark once when the columns arrive`: seed `_sync_state` rows for `products` (two stores) and `sales` → after migration, both products rows `last_synced_at IS NULL`, `rewind_count` unchanged; the `sales` row untouched.
  - `does not clear the watermark again on the next start`: run migrations twice; set a new watermark between runs → second run leaves it.
  - `a fresh database is not rewound`: SCHEMA_SQL database (columns present from the start) with a watermark → untouched.

- [ ] **Step 2: Run** `cd client && npx vitest run __tests__/menu-item-schema-migration.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the test, then `cd client && npx vitest run __tests__/*schema* __tests__/pull-window-rewind-budget.test.ts && npx tsc --noEmit` — Expected: PASS.
- [ ] **Step 5: Schema parity against MySQL (owner approval required).** Ask the owner: "May I run `php artisan migrate` on the local MySQL to apply `2026_12_05_000001_…` so `npm run test:schema` can compare columns?" Only after an explicit yes: `cd laravel-server && php artisan migrate` then `cd client && npm run test:schema`, expected "schemas in sync". Without approval, record in the PR that `test:schema` was not run and why.
- [ ] **Step 6: Commit**
  ```bash
  git add client/lib/db/schema.ts client/lib/db/schema-migrations.ts client/lib/types/product.ts client/__tests__/menu-item-schema-migration.test.ts
  git commit -m "feat: add the menu-item columns to the till database and re-pull products once when they arrive"
  ```

## Task 9: Sale line label and the `sale_items.product_name` snapshot

**Files:**
- Create: `client/lib/utils/sale-line-label.ts`
- Modify: `client/lib/db/queries/inventory-sale-stock.ts` (`RecordSaleItemStockParams.productName?: string | null`, written in both `insert("sale_items", …)` calls)
- Modify: `client/lib/hooks/pos-sale-writer.ts` (`SaleWriteInput.storeType: StoreType`; pass `productName: saleLineLabel(item.name, item.strength, storeType)`), its caller `client/lib/hooks/use-pos-payment.ts` (pass `storeType` from `useStore()`)
- Modify: `client/lib/hooks/use-fulfill-online-order-mutation.ts` (pass `productName` from `item.product`; `storeType` from the hook's caller)
- Modify: `client/lib/db/queries/sales.ts` (`getSaleItems`, `getTransactionDetails` and its fallback: replace `m.name as product_name` with `si.product_name AS snapshot_name, m.name AS live_name, m.strength AS live_strength`, so no select list carries two `product_name` columns; then set each row's `product_name` with `resolveSaleLineName`), `client/lib/db/queries/sale-line-summary-sql.ts` (`SALE_LINE_NAMES_SQL`: `COALESCE(si.product_name, pr.name)`)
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
- [ ] **Step 2: Run** `cd client && npx vitest run __tests__/sale-line-label.test.ts __tests__/sale-item-name-snapshot.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.** Update every caller `tsc` flags for the new `storeType` arguments.
- [ ] **Step 4: Run** the two tests plus `cd client && npx vitest run __tests__/pos-* __tests__/receipt-* __tests__/deleted-product-* && npx tsc --noEmit` — Expected: PASS (the deleted-product history tests still name lines).
- [ ] **Step 5: Commit**
  ```bash
  git add client/lib/utils/sale-line-label.ts client/lib/db/queries/inventory-sale-stock.ts client/lib/hooks/pos-sale-writer.ts client/lib/hooks/use-pos-payment.ts client/lib/hooks/use-fulfill-online-order-mutation.ts client/lib/db/queries/sales.ts client/lib/db/queries/sale-line-summary-sql.ts client/components/pos/sale-to-receipt-transaction.ts client/components/pos/cart-to-receipt-transaction.ts client/__tests__/sale-line-label.test.ts client/__tests__/sale-item-name-snapshot.test.ts
  git commit -m "feat: snapshot the sold item description with its size on each sale line and show sizes on till receipts"
  ```

## Task 10: Untracked items skip stock at sale, return and online-order fulfilment

**Files:**
- Modify: `client/lib/db/queries/inventory-sale-stock.ts::writeSaleItemStock()` (read `track_stock` for `productId`; when `0`, take the existing `isSpotSourced` branch: `stock_batch_id: null`, no movements, `cost_price: costPrice > 0 ? costPrice : null`)
- Modify: `client/lib/db/queries/returns.ts::recordReturnDisposition()` (return early, before batch lookups, when the product's `track_stock` is `0`)
- Modify: `client/lib/hooks/use-fulfill-online-order-mutation.ts::findOnlineOrderStockGaps()` (skip untracked lines)
- Test: `client/__tests__/untracked-menu-item-stock.test.ts`

**Interfaces:**
- Produces: `productTracksStock(productId: string): Promise<boolean>` in `client/lib/db/queries/inventory-sale-stock.ts` (exported; NULL/1 → true) reused by returns and fulfilment.

- [ ] **Step 1: Write the failing tests** (real sql.js)
  - `selling an untracked item at zero stock writes one line and no stock`: product `track_stock = 0`, no batches, sell 3 → one `sale_items` row with `stock_batch_id IS NULL`, `quantity = 3`, `cost_price IS NULL`; `stock_batches` count 0; `stock_movements` count 0; no `backorder` movement even with `recordShortfallAsOwed: true`.
  - `a tracked item still deducts` (same call with `track_stock` NULL → batch quantity drops; guards against inverted logic).
  - `returning an untracked item restocks nothing`: then return 2 → no `stock_batches` created, no `stock_movements`; the `returns`/`return_items` rows exist (written by the caller under test via `use-process-return-mutation`'s exported writer if one exists, else assert only on `recordReturnDisposition`'s side effects).
  - `an online order of an untracked item has no stock gap`: `findOnlineOrderStockGaps` → `[]` for an untracked line, one gap for a tracked line with 0 stock.
- [ ] **Step 2: Run** `cd client && npx vitest run __tests__/untracked-menu-item-stock.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** it plus `cd client && npx vitest run __tests__/record-sale-item-stock-* __tests__/pos-spot-sourcing* __tests__/returns-* __tests__/oversell-compensation.test.ts` — Expected: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add client/lib/db/queries/inventory-sale-stock.ts client/lib/db/queries/returns.ts client/lib/hooks/use-fulfill-online-order-mutation.ts client/__tests__/untracked-menu-item-stock.test.ts
  git commit -m "feat: sell, return and fulfil untracked menu items without touching stock batches"
  ```

## Task 11: Till cart and POS card: skip stock for untracked, refuse unavailable, one-tap toggle

**Files:**
- Modify: `client/lib/db/queries/products.ts::getProductsWithStock()` (map `track_stock: m.track_stock !== 0`, `is_available: m.is_available !== 0`, `variant_group`)
- Modify: `client/lib/hooks/use-pos-cart.ts` (`addToCart`, `updateQuantity`: refuse with `toast.error(\`${displayName(name)} is marked unavailable\`)` when `!product.is_available`; skip every stock comparison when `!product.track_stock`)
- Modify: `client/lib/hooks/pos-sale-writer.ts` (before writing, throw a user-facing error when any cart product line's current `is_available` is `0`)
- Modify: `client/components/pos/pos-product-card.tsx` (greyed with a "Sold out" / `t("stock")`-independent badge when unavailable; no stock count when untracked; a toggle button with `aria-label="Mark {name} available"` / `"Mark {name} sold out"` shown only with `manage_products`, calling `update("products", id, { is_available: 0 | 1 })` and invalidating the POS products query)
- Test: `client/__tests__/pos-menu-item-availability.test.tsx`

**Interfaces:**
- Consumes: `POSProduct.track_stock`, `POSProduct.is_available` (Task 8).

- [ ] **Step 1: Write the failing tests** (component integration with real Zustand cart and a real sql.js DB; mock only `sonner`'s toast boundary as existing POS tests do)
  - `adds an untracked item at zero stock without a stock warning` (no "out of stock" toast; cart line quantity 1; raising to 20 is allowed).
  - `refuses an unavailable item even with stock`.
  - `refuses an unavailable untracked item`.
  - `refuses to complete a sale with a line marked unavailable after it was added` (add, then `UPDATE products SET is_available = 0`, complete → no `sales` row, error message names the item).
  - `a cashier without manage_products does not see the sold-out toggle`; `a manager taps it and the card greys out` (assert `products.is_available = 0` and `_synced = 0` in the DB and the card's accessible state).
  - `a pharmacy tracked item at zero stock is still refused` (unchanged path).
- [ ] **Step 2: Run** `cd client && npx vitest run __tests__/pos-menu-item-availability.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** it plus `cd client && npx vitest run __tests__/pos-* && npx tsc --noEmit` — Expected: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add client/lib/db/queries/products.ts client/lib/hooks/use-pos-cart.ts client/lib/hooks/pos-sale-writer.ts client/components/pos/pos-product-card.tsx client/__tests__/pos-menu-item-availability.test.tsx
  git commit -m "feat: sell untracked items at the till without stock checks and let managers mark any item sold out"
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
- Modify: `client/components/products/product-additional-details-fields.tsx` (label `"Size"` when `storeType === "restaurant"`, else `"Strength / Size"`; "Part of a size group" input shown for `restaurant`, `fashion`, `beauty`, `general`, hidden for pharmacy; "Track stock" switch shown only for `restaurant`, disabled with the hint "Sell or adjust the remaining stock to zero first" when the product is tracked and has stock on hand)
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

## Task 14: Till listing counts and bulk listing treat size groups atomically

**Files:**
- Modify: `client/lib/db/queries/product-visibility.ts` (`countListedProducts`, `previewBulkListing().listed` / `toList` in slots; `setProductsShowOnline(true, maxToList)` slices **groups** (key `variant_group ?? id`, order by first member's `name, id`) so a group is listed whole or not at all)
- Test: `client/__tests__/product-visibility-size-groups.test.ts`

- [ ] **Step 1: Write the failing tests** (real sql.js): three sizes in one group + two singles → `countListedProducts() === 3` when all listed; `setProductsShowOnline(true, 2)` from all-unlisted lists either the whole group or none of it and reports `changed` in rows, `skippedCap` in rows; preview `toList` counts slots.
- [ ] **Step 2: Run** `cd client && npx vitest run __tests__/product-visibility-size-groups.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** (same distinct-count expression as Task 5).
- [ ] **Step 4: Run** it plus `cd client && npx vitest run __tests__/*listing* __tests__/*show-online*` — Expected: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add client/lib/db/queries/product-visibility.ts client/__tests__/product-visibility-size-groups.test.ts
  git commit -m "feat: count size groups as one listing slot on the till and list them whole"
  ```

## Task 15: Unknown profit for uncosted lines

**Files:**
- Modify: `client/lib/db/queries/reports.ts::fetchProfitLossReportData()` (new per-month `uncosted` = `SUM(si.total_price) WHERE si.cost_price IS NULL`; Gross Profit and Margin % computed on `revenue - uncosted`; when `uncosted >= revenue` both show `"Unknown"`; new column `"Revenue Without Cost"`)
- Modify: `client/lib/db/queries/bi-metrics.ts` (an `uncostedRevenueData` query alongside `cogsData`) and `client/lib/hooks/use-bi-data.ts` (expose `uncostedRevenue`; `grossProfit` / margin exclude it; `grossMarginKnown: boolean`)
- Modify: the P&L tab and BI card that render these (find with `grep -rn "Margin %\|grossProfit" client/components/reports client/components/dashboard`) to print "Unknown" and a one-line note "Some items have no cost price" rather than a percentage
- Test: `client/__tests__/unknown-profit-uncosted-lines.test.ts`

- [ ] **Step 1: Write the failing tests** (real sql.js)
  - month with only untracked uncosted sales (₦10,000) → `"Gross Profit" === "Unknown"`, `"Margin %" === "Unknown"`, `"Revenue Without Cost" === "10000.00"`.
  - mixed month: tracked ₦6,000 with cost ₦4,000 + uncosted ₦4,000 → Gross Profit `"2000.00"`, Margin computed on ₦6,000 (net of expenses as today), never `100.0%`.
  - a pharmacy line with `cost_price = 0` (not NULL) keeps today's maths (pins the anti-goal: no pharmacy change).
  - BI: `useBIData`'s exported calculation (or `getBIMetrics`) returns `grossMarginKnown === false` for the uncosted-only window.
- [ ] **Step 2: Run** `cd client && npx vitest run __tests__/unknown-profit-uncosted-lines.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** it plus `cd client && npx vitest run __tests__/finance-reports* __tests__/daily-close-* __tests__/profit-loss-* __tests__/bi-*` — Expected: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add client/lib/db/queries/reports.ts client/lib/db/queries/bi-metrics.ts client/lib/hooks/use-bi-data.ts client/__tests__/unknown-profit-uncosted-lines.test.ts
  git commit -m "feat: report profit as unknown for sale lines without a cost instead of counting them as pure profit"
  ```
  (add the two UI files to `git add`)

## Task 16: Web storefront: sizes, availability labels and restaurant copy

**Files:**
- Modify: `web/lib/types/storefront.ts` (`strength?: string | null; is_available?: boolean`)
- Modify: `web/lib/storefront-product.ts::stockHint()` (`is_available === false` → `{ kind: "out" }` before reading `stock_quantity`)
- Modify: `web/components/storefront/product-card.tsx` (new prop `storeType?: string | null`; title `name – strength` outside pharmacies; cart line `name` stored with the size; hint labels use `stock.in.restaurant` / `stock.out.restaurant` for restaurants and `stock.unavailable` when `is_available === false` elsewhere), and pass `storeType` from `featured-products.tsx` and `storefront-catalog-view.tsx`
- Modify: `web/lib/storefront-copy.ts` (`RESTAURANT_COPY` in `COPY_BY_TYPE`, `"tagline.restaurant"` in `TAGLINE_BY_TYPE`)
- Modify: `web/components/storefront/ordering-steps.tsx` (`kind` from a `Map` of store type → `"pharmacy" | "restaurant" | "retail"`; prop becomes `storeType` or keep `isPharmacy` and add `isRestaurant`, whichever the two callers already have)
- Modify: `web/lib/storefront-messages-en.ts`, `web/lib/storefront-messages-fr.ts` (new keys: `tagline.restaurant`, `stock.in.restaurant` = "Available", `stock.out.restaurant` = "Sold out", `stock.unavailable` = "Temporarily unavailable", `steps.choose.body.restaurant`, `steps.collect.body.restaurant`; French equivalents)
- Test: `web/__tests__/storefront-menu-items.test.tsx`, extend `web/__tests__/storefront-product.test.ts`

- [ ] **Step 1: Write the failing tests**
  - `stockHint({ is_available: false, stock_quantity: 10 })` → `out`; `stockHint({ in_stock: true })` (untracked, no quantity) → `in`; a response without `is_available` behaves as today.
  - Restaurant card: heading "Chicken Pizza – Medium", label "Available", Add enabled at no `stock_quantity`; unavailable → "Sold out", Add disabled (`getByRole("button", { name: /add/i })` toBeDisabled).
  - Hardware card unavailable → "Temporarily unavailable".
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
- Modify: `client/lib/context/store-terminology.ts` (`BY_TYPE` entry `"restaurant"`: `product: "Menu item"`, `products: "Menu items"`, `registration_number: "Reg. No"`, `category: "Menu section"`, `stock: "Stock"`)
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
- `client/lib/constants/did-you-know-tips-catalog.ts`: `id: "mark-item-sold-out"`, `permission: "manage_products"`, no gate (all plans); `id: "restaurant-made-to-order-items"`, `permission: "manage_products"`, no gate, text says "In restaurant stores". Run `cd client && npx vitest run __tests__/did-you-know-*` and `cd web && npx vitest run __tests__/guides.test.ts`.
- `docs/FEATURE_LIST.md`, `docs/SYSTEM_FEATURES_DOCUMENTATION.md` (Phase 1A as shipped; online add-ons explicitly "not yet").
- `laravel-server/AGENTS.md` sections `### Store types` (line ~943) and `### Online listing cap` (line ~2047), plus a short new section "Menu-item product flags" (guard, NULL semantics, the rule that any future non-sync writer of `is_available` must stamp `SyncRowStamp::for('products')`). Read only those sections.
- `client/AGENTS.md`: grep `^## ` for the product form section (`## Catalog actions, product form and camera`) and the POS/spot-sourcing section; add the untracked-stock path, the `sale_items.product_name` snapshot and `resolveSaleLineName`.
- `web/AGENTS.md` `## Storefront chrome and display conventions`: size display, availability labels.
- `docs/state-machines/01-pos-cart-and-sales.md` (untracked lines, sold-out refusal, snapshot) and `docs/state-machines/12-storefront-orders-and-intents.md` (two availability checks at checkout).
- `docs/project-knowledge/decision-log.md`: **DEC-010** (re-grep `DEC-[0-9]*` across `dev` before writing; parallel branches can take the same id) recording the approved 1A decisions and the not-built list from design §8.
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
- [ ] Before switching any store to `restaurant`: the owner (or someone with clearance) reads `SELECT device_id, device_label, app_version, last_synced_at FROM user_devices WHERE store_id = ?` and confirms every till of that store reports the new version (pair each `DRX-…` id with its label).
- [ ] On a real restaurant till PWA: confirm the new bundle is actually running after an update (DEC-006: a new version is offered, not forced). Close and reopen the installed app, accept the update prompt, and check the version in Settings matches; record what was needed in `docs/project-knowledge/action-register.md`.
- [ ] Browser check (permission-gated UI, `.agents/AGENTS.md` §9): as a cashier and as a manager on a restaurant store, verify the sold-out toggle visibility, an untracked sale at zero stock, a sold-out refusal, and a storefront order of an untracked item.

---

## Open questions for the owner (each changes what gets built)

1. **Cost for untracked items.** With no `products.cost_price`, every untracked menu item will always report profit as "Unknown". Do you want a per-item cost field for untracked items in 1A (a new synced column and a form field), or is "Unknown" acceptable until later?
2. **Till wording beyond the five existing terms.** The till has no "catalog", "In stock" or "Out of stock" term keys. Should 1A add them (and find every hard-coded use), or is "Menu items / Menu section" plus storefront wording enough for launch?
3. **Column name `sale_items.product_name`.** It collides with the `product_name` alias used across till queries; the plan keeps the name and rewrites those queries. A distinct name (for example `sold_name`) would be safer for future queries. Keep the design's name?
4. **Sold-out toggle placement.** The plan puts it on the POS product card for `manage_products` users only. Should cashiers (`process_sales`) be able to mark an item sold out during service?
5. **Server enforcement of "no switch to untracked while stock is on hand".** The plan blocks it on the till only (server stock can lag the till). Is a client-only block acceptable?
6. **A-441 (controlled products count toward the listing cap).** Task 5 rewrites `listedCount()`; fixing A-441 there is one extra `where`. Include it, or keep 1A strictly scoped?

## Risks

- **Rewritten sale-item queries** (Task 9) touch every receipt, the transaction list search and returns; a mistake shows wrong names on past receipts. Mitigated by the deleted-product history tests and the new snapshot tests.
- **Full products re-pull on the first start after the update** costs one larger pull per till (~9 tills). Unsynced local product edits must survive a re-pull; the pull merge rule was not re-verified for this plan.
- **Stale tills** keep refusing untracked items at stock 0, keep selling sold-out items and restock returns into phantom batches until updated; Task 7 and Task 12 keep their phantom batches out of reports, and the pre-launch check gates restaurant enablement.
- **Old tills drop `sale_items.product_name` on pull**: a sale made on an updated till and viewed on an old till shows the live name; once the old till updates, rows it re-pushes (full-row resend) would send no `product_name` key and leave the server value alone (Task 2 test pattern), but its local copy stays NULL until the row changes server-side. Acceptable for 1A; noted.
- **Group ranking in PHP** (Task 5) loads the store's product ids, as today's `rankedIds` already does; fine at the 300/50 caps, revisit for very large catalogues.
- **`SyncController.php` is 904 lines**; this plan adds a few lines at two call sites and does not split it.
- **DEC id and A- id collisions** with parallel branches (known quirk): re-grep on `dev` before committing Task 18 and Task 2's FIXED_BUGS move.

## Not verified while planning

- Which query feeds the stock-audit count sheet (Task 12 names the files to search).
- Where the after-sale receipt dialog gets its line names (`pos-receipt-dialog.tsx` via `saleToReceiptTransaction` or the cart); Task 9 changes both mappers so either path is covered, but the call sites were not traced.
- Whether `featured-products.tsx` and `storefront-catalog-view.tsx` already hold the store's `store_type` to pass down (Task 16).
- How the till pull merge treats a full re-pull over rows with `_synced = 0`.
- Whether `StorefrontOrderNotifier` and the till's online-orders modal print item names that should also carry the size.
- Laravel-side sales reports: none found that compute profit from `sale_items.cost_price`; admin stock reports (`StockDivergenceService`) read batches only, so untracked items (no batches) should not appear, but phantom batches from stale tills would.
- The exact location in `use-pos-payment.ts` where `writeSaleTransaction` is called (Task 9 adds `storeType` there).
