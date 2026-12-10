# Restaurant Phase 2 (Size-Group Picker & Richer Add-On Management) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Group products that share a `variant_group` into a single card on both the public storefront and the POS till with a size-first configuration picker (which seamlessly hands into that size's linked add-ons from Phase 1B), add server-side variant grouping so storefront pagination counts groups cleanly, and give restaurant/retail owners bulk add-on management & impact visibility.

**Architecture:** Reuses `products.variant_group` (shipped in Phase 1A) and `product_addons` / cart instance identity (shipped in Phase 1B) with **zero schema migrations required**. On the server, `StorefrontCatalogService` queries group representatives by `COALESCE(variant_group, id)` and attaches every online-listed member as `variants[]` on `StorefrontProductResource` so `product_count` and paginated catalog pages match visual cards 1:1. On `web/` and `client/`, grouped cards show `"From ₦…"` pricing and open a unified Size + Add-On picker dialog; scanning a specific barcode on POS still resolves that exact size SKU directly.

**Tech Stack:** Laravel 11 (PHPUnit, PHPStan), Next.js/Tauri client (sql.js, Vitest, Playwright), Next.js web storefront (Vitest).

**Prerequisites:**
- Phase 1A (`e2ecdbdd` on `dev`): `products.variant_group` normalization (`trim` + lowercase), atomic `variant_group` listing caps & trimming (`StorefrontListingCap`, `StorefrontListingTrimmer`), `products.is_available`.
- Phase 1B (`docs/superpowers/plans/2026-12-05-restaurant-phase-1b-plan.md`): `product_addons`, cart instance IDs (`cartLineId`, `lineId`), POS & storefront add-on pickers.

**Out of Scope (deferred to `Later` in design §6.7 / §7):** required or min/max modifier groups, automatic takeaway packs as required add-ons, ingredient recipes / BOM deduction, and kitchen display tickets (KDS).

---

## Global Constraints

- **No database schema changes:** `variant_group` and `product_addons` already carry all required persistence. Sync push/pull and offline storage continue unchanged.
- **Backward compatibility for pre-Phase 2 storefronts & API payloads:**
  - `StorefrontController::show` and `products` accept a `?grouped=1` flag (or keep top-level `id`, `name`, `selling_price`, `addons` populated from the default/primary variant) alongside `variants[]`, so any cached older static `web` export still renders a valid card without crashing.
  - Note: explicit `?ids=...` lookups from `useCartRepricing` **must always return ungrouped individual `id` rows** (even when `grouped=1`) so repricing refreshes exact ordered size IDs (`Medium`, `Large`) cleanly.
- **Server-side grouping eliminates page-split bugs:**
  - Client-side grouping of paginated 48-row pages in `StorefrontCatalogView` (`CATALOG_PAGE_SIZE = 48`) would split a dish's `Small` and `Large` rows across pages and skew `meta.total` vs displayed cards. Grouping inside `StorefrontCatalogService` ensures **1 `variant_group` = 1 card = 1 listing slot**, matching `StorefrontListingCap::listedCount()`.
- **Exact barcode scanning stays instant:**
  - Grouping POS tiles by `variant_group` applies to the **visual grid/search cards**; scanning a specific size's barcode with USB/camera scanner resolves that exact SKU directly (opening its add-on picker only if that size has linked `product_addons`).
- **Category consistency on mixed-category size groups:**
  - If two sizes in a `variant_group` accidentally sit in different categories, grouping picks a deterministic representative (in-stock/available first, then lowest selling price, then name/id) and still surfaces all sizes inside the picker.
- **Code quality:** `.agents/AGENTS.md` limits apply (files < 350 lines, no explanatory comments, no `window.confirm`, single-sentence Conventional Commits without `Co-Authored-By`).

---

## File Map

### Laravel (`laravel-server/`)
- Create `app/Services/Storefront/StorefrontVariantGrouper.php`
- Modify `app/Services/Storefront/StorefrontCatalogService.php` (grouped landing, paginated catalog, best-seller ranking over `variant_group`, ungrouped `?ids=` lookup for cart repricing, eager-loading variants' `addons` and `category`)
- Modify `app/Http/Resources/StorefrontProductResource.php` (emit `variants[]` + `min_price` / `has_price_range` when grouped variants are attached)
- Modify `app/Http/Controllers/Api/Public/StorefrontController.php` (`?grouped=1` / default grouped mode while keeping `?ids=` ungrouped)
- Tests (create): `tests/Feature/StorefrontGroupedVariantsTest.php`; extend `StorefrontProductCountTest.php`

### Web (`web/`)
- Modify `lib/types/storefront.ts` (`StorefrontProductVariant`, optional `variants?: StorefrontProductVariant[]` on `StorefrontProduct`)
- Create `lib/storefront-variants.ts` (`pickDefaultVariant`, `priceRangeLabel`, `groupAvailabilityLabel`)
- Create `components/storefront/variant-addon-picker-dialog.tsx` (size radio/chip selector + live per-size Phase 1B `addons[]` selector + `"Add to cart"` with quantity)
- Modify `components/storefront/product-card.tsx` (display `"From ₦…"` when variants have distinct prices, `"Available"` / `"Temporarily unavailable"` across sizes, `"N sizes"` hint, open `VariantAddonPickerDialog` on click/tap when `variants.length > 1` or `addons.length > 0`)
- Modify `components/storefront/featured-products.tsx` & `storefront-catalog-view.tsx` (pass `grouped=1`, handle `?ids=` ungrouped repricing untouched)

### Client (`client/`)
- Create `lib/utils/pos-variant-groups.ts` (`groupPosProducts()`, pure grouping & sorting by `variant_group`, price range helper, availability count helper)
- Create `components/pos/pos-variant-picker-dialog.tsx` (size selector with per-size live price, tracked stock or `Sold out` status, per-size inline `AvailabilityToggle` for `process_sales` staff, and linked add-ons section updated live when selecting a size)
- Modify `components/pos/pos-product-card.tsx` & `components/pos/pos-product-list.tsx` & `lib/hooks/use-pos-add-to-cart.ts` (render grouped cards when `variants.length > 1`, aggregate `cartQuantityMap` badge across all sizes in the group)
- Create `components/products/bulk-addons-manager-dialog.tsx` & `lib/db/queries/addon-impact.ts` (reverse lookup `"Used on N dishes"` / affected dishes warning when marking sold out or deleting an add-on, bulk assign/remove add-ons & override pricing across selected categories/items)
- Modify `components/products/product-database-filters.tsx` (add `"Manage Add-Ons & Sizes"` entry in `Product actions` menu for restaurant/size-group stores, gated on `manage_products`) & `components/products/add-product-dialog.tsx` (`is_addon` / delete warning naming affected parent dishes)
- Modify `lib/constants/did-you-know-tips-catalog.ts`, `web/lib/guides/{inventory-guides,pos-guides,storefront-guides}.ts`, `web/__tests__/guides.test.ts`, `client/e2e/restaurant-menu-items.spec.ts`

---

## Tasks

### Server Track (`laravel-server/`)

- [ ] **Task 1: Server-side `variant_group` grouping & variant-level add-on loading**
  - Create `app/Services/Storefront/StorefrontVariantGrouper.php`:
    - Given a store's `storeProducts($store)` scope (already excluding controlled items and `is_addon = true`), pick one representative row per `COALESCE(variant_group, id)` (ordering: `in_stock / available` first, lowest `selling_price`, `name`, `id`).
    - Batch-load all online-visible members for the page's non-null `variant_group` values, plus their `category` and Phase 1B `addonLinks.addonProduct`.
  - Update `StorefrontCatalogService.php`:
    - `getLandingProducts($store)`: when grouped, rank `variant_group` keys by 90-day summed best sellers across all sizes in the group (matching `StorefrontListingTrimmer` group ranking from Phase 1A!), take up to `MAX_STOREFRONT_PRODUCTS` (50) **groups**, and attach `variants`.
    - `paginateProducts($store, ...)`: paginate over `COALESCE(variant_group, id)` groups when `?grouped=1` so a page of 48 cards never splits a dish's sizes; keep `?ids=...` **explicitly ungrouped** so `useCartRepricing` always resolves exact ordered size IDs.
    - `onlineProductCount($store)`: return grouped count when `grouped=1` (matching `StorefrontListingCap::listedCount()`), or explicit count otherwise.
  - Update `StorefrontProductResource.php`: when `variants` relation/attribute is populated with members, serialize `variants: [...]` (`id`, `name`, `strength`, `selling_price`, `is_available`, `in_stock`, `stock_quantity`, `track_stock`, `addons`), plus `min_price` / `max_price`.
  - **Tests (`StorefrontGroupedVariantsTest.php`):** 3-size `variant_group` collapses into 1 landing/shop card, pagination counts 1 group cleanly without splitting sizes across pages, unavailable size stays inside `variants[]` while available sizes keep group orderable, when *all* sizes are `is_available = false` the grouped card reports unavailable, and `?ids=` returns individual flat sizes for cart repricing.

### Web Storefront Track (`web/`)

- [ ] **Task 2: Storefront size-group card display & unified Size + Add-On picker**
  - Update `web/lib/types/storefront.ts` & create `web/lib/storefront-variants.ts`:
    - `priceRangeLabel()`: `"₦4,500"` when all variants share a price or single item, `"From ₦3,500"` when sizes differ in price.
    - `pickDefaultVariant()`: first available & in-stock variant (smallest price first), else first variant.
    - `groupAvailabilityStatus()`: `"Temporarily unavailable"` when all variants have `is_available === false`; `"Out of stock"` when all available tracked variants are out of stock; otherwise available.
  - Create `web/components/storefront/variant-addon-picker-dialog.tsx`:
    - Displays dish title, photo/icon tile, size selector buttons (`strength || name` + price + `"Sold out"`/`"Out of stock"` disabled indicator per size), dynamically swaps the Phase 1B `addons[]` checklist & price overrides for the selected size, and shows live total = `(selectedVariant.price + addonsTotal) * qty`.
    - Adds selected variant (`productId`, `name`, `strength`) + chosen `addons[]` (`per_unit_quantity`) into `useCartStore` matching Phase 1B's checkout contract.
  - Update `web/components/storefront/product-card.tsx`, `featured-products.tsx`, `storefront-catalog-view.tsx`:
    - Request `grouped=1` on landing & catalog fetches; keep `?ids=` repricing unchanged.
    - If `variants.length > 1` or `addons.length > 0`, clicking card / `+` opens `VariantAddonPickerDialog` (using Phase 1B picker when ungrouped with add-ons); otherwise retains instant `+` add-to-cart.
    - Render `"From ₦…"` badge and size count caption (e.g., `"3 sizes"`).
  - **Tests (`storefront-variant-picker.test.tsx`, `storefront-catalog.test.tsx`):** card shows `"From ₦3,500"` and `"3 sizes"`, switching sizes updates price & available size-specific add-ons, sold-out size disabled while other sizes remain selectable, cart receives exact chosen variant UUID and add-ons.

### Client POS & Bulk Management Track (`client/`)

- [ ] **Task 3: POS grouped `variant_group` cards & combined Size + Add-On picker**
  - Create `client/lib/utils/pos-variant-groups.ts` (< 120 lines):
    - `groupPosProducts(filteredProducts)`: merges non-null `variant_group` items appearing in the current filtered list into `{ kind: 'group', groupKey, leadProduct, variants, minPrice, maxPrice }` while leaving ungrouped items flat; preserves search matches if a user searches `"Margherita Large"`.
  - Create `client/components/pos/pos-variant-picker-dialog.tsx`:
    - Lists all sizes in the group with live price, stock badge (for tracked sizes) / `"Available"` vs `"Sold out"` status, and an inline `AvailabilityToggle` per size (`process_sales` permission) so cashiers can mark just `"Large"` sold out inside the picker without leaving POS.
    - Selecting a size loads its Phase 1B linked `product_addons`, lets cashier toggle extras + set quantity, validates aggregated cart demand across tracked items/add-ons, and adds the configured instance to cart.
  - Update `components/pos/pos-product-list.tsx`, `pos-product-card.tsx`, `lib/hooks/use-pos-add-to-cart.ts`:
    - Sum cart badge quantities (`cartQuantityMap`) across all `variants` in a grouped card.
    - Clicking a grouped card opens `PosVariantPickerDialog`; keep barcode scanning resolving the exact scanned SKU directly (bypassing size selection, opening `PosAddonPickerDialog` only if that SKU has linked add-ons, and preserving `addToCart()`'s standalone-addon refusal).
  - **Tests (`pos-variant-group-picker.test.tsx`):** multi-size group collapses into 1 POS tile, aggregated cart badge sums sizes, toggling one size Sold out disables only that size while keeping other sizes selectable, barcode scan adds exact size without ambiguity.

- [ ] **Task 4: Bulk add-on management, override editing & add-on impact awareness (`client/`)**
  - Create `client/lib/db/queries/addon-impact.ts`:
    - `getParentDishesUsingAddon(addonId, storeId)`: counts & lists parent menu items currently linked to `addonId` (used to show `"Used on 8 menu items"` in Catalog details & confirmation warnings when marking `Sold out`, toggling `is_addon` off, or deleting).
    - `bulkApplyAddons({ targetProductIds, links, mode: 'add' | 'replace', storeId })`: idempotent batch sync-tracked writes inside one SQLite transaction (reactivating soft-deleted links on `(parent_product_id, addon_product_id)` without creating duplicates).
  - Create `client/components/products/bulk-addons-manager-dialog.tsx` (< 320 lines):
    - Reachable from Catalog `Product actions` menu (`"Manage Add-Ons & Sizes"`, `manage_products` gated, shown in `restaurant` stores or stores with size groups).
    - Lets owner select menu section(s) or multi-select dishes, attach/remove add-ons in bulk, adjust `price_override` across a category, and review dishes sharing a `variant_group` before saving.
  - Update `product-database-filters.tsx` & `add-product-dialog.tsx`: wire menu entry and show `"Used on N menu items"` warning on deleting or toggling off `is_addon` (using AlertDialog, never `window.confirm`).
  - **Tests (`bulk-addons-manager.test.tsx`, `addon-impact.test.ts`):** bulk add/replace across category, impact count reflects linked dishes, non-`manage_products` roles do not see toolbar action.

### Docs, Tips, Guides & Final Verification Track

- [ ] **Task 5: Documentation, guides, tips, Playwright E2E & verification**
  - Update `web/lib/guides/{inventory-guides,pos-guides,storefront-guides}.ts` & `web/__tests__/guides.test.ts`: describe grouped size picker on POS & storefront and bulk add-on manager.
  - Update `client/lib/constants/did-you-know-tips-catalog.ts`: add tip for grouped size picker & bulk add-on manager (`manage_products`, `"In restaurant stores"`).
  - Update `docs/FEATURE_LIST.md`, `docs/SYSTEM_FEATURES_DOCUMENTATION.md`, `docs/FEATURE_ROADMAP_SPEC.md` (mark Phase 2 shipped, leave `Later` items), `{laravel-server,client,web}/AGENTS.md`, `docs/project-knowledge/decision-log.md` (`DEC-012`), `docs/project-knowledge/action-register.md`.
  - Extend `client/e2e/restaurant-menu-items.spec.ts`: seed `Small`/`Medium`/`Large` sharing `variant_group = 'margherita'`, verify single grouped card on POS, pick `Large` + add-on inside size-group picker, complete checkout, and verify bulk add-on assignment under `Product actions`.
  - Run full verification across `laravel-server` (`php artisan test`, PHPStan, Pint), `client` (`tsc`, `vitest`, `eslint`, Playwright E2E — plus `npm run test:schema` parity check), and `web` (`tsc`, `vitest`, `eslint`), plus mobile/desktop logged-in browser checks.
