# Global Products Catalog Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the admin Global Products page into a Super Admin directory of product families and variants built by read-only observation of store products, with permanent reversible admin corrections.

**Architecture:** Server-only MySQL catalog tables (outside the sync manifest). A scheduled job copies identity fields of store `products` into `catalog_observations` (SELECT only), a matcher groups them into variants, and `catalog_decisions` are applied last. The web admin page reads only catalog tables.

**Tech Stack:** Laravel (laravel-server/), Next.js admin (web/), existing `nafdac_products` catalog, PHPUnit-style tests under `laravel-server/tests/Feature` (follow `NafdacCatalogTest.php`).

**Spec:** `docs/superpowers/specs/2026-12-23-global-products-catalog-design.md`

## Global Constraints

- Store `products` and every synced table are read with SELECT only. No new columns on them, no changes to `client/lib/db/schema.ts`, sync push/pull or the sync manifest.
- Never copy price, cost, stock or supplier into catalog tables or responses; never return store names beside prices.
- All new routes use `role:super_admin` plus a Policy; UI hides controls via the permission check.
- Lists paginate at 50. Files under 350 lines. No explanatory comments. No `NOW()`/`CURRENT_TIMESTAMP()` in raw SQL or migrations.
- Dates via `formatDateSafe(value, "dd/MM/yyyy HH:mm", fallback)`; house card classes `bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm`; Playfair headings; Shadcn Select; emerald/navy, no arbitrary hex.
- Field precedence: You > NAFDAC > suggestions file > store observations. Category: only You > NAFDAC, else "Uncategorised". Conflicting store-only values stay unresolved and keep provenance.
- Before writing or editing any test, read `.agents/skills/strict-testing/SKILL.md`.
- Commit messages: single-sentence Conventional Commits, no body, no Claude attribution trailer.
- Never run `migrate`/`fresh`/tinker writes against the real `.env` DB; use `php artisan test`.

## Review Focus

- A store product with blank strength/form/pack size: stays low-confidence, is never name-parsed or auto-grouped. (Task 5)
- Same barcode in two stores but conflicting strength: not grouped, shown as "conflict". (Task 5)
- A `same`/`different` decision pointing at a store product later soft-deleted or resynced: still resolves, no crash. (Task 8)
- A store with 100k products: refresh chunks and never loads all rows into memory. (Task 6)
- Re-running refresh and a full rebuild repeatedly: same catalog counts, no duplicate families or variants. (Task 8)
- Names with case, accents, punctuation, "Tabs"/"Tablets", "500 mg" vs "500mg": normalise to the same key. (Task 4)

## File Structure

- `laravel-server/database/migrations/2026_12_24_*_create_catalog_*_tables.php`: the seven tables.
- `laravel-server/app/Models/Catalog/{CatalogProduct,CatalogVariant,CatalogObservation,CatalogMatch,CatalogDecision,CatalogFieldValue,CatalogImport}.php`
- `laravel-server/app/Services/Catalog/`: `CatalogNormalizer`, `CatalogFingerprint`, `CatalogMatcher`, `CatalogImportService`, `CatalogObservationRefresher`, `CatalogMatchService`, `CatalogDecisionService`, `CatalogFieldResolver`, `CatalogQueryService`.
- `laravel-server/app/Console/Commands/CatalogRefresh.php`, `CatalogImport.php`; schedule in `routes/console.php`.
- `laravel-server/app/Http/Controllers/Api/Admin/AdminCatalogController.php`, `app/Policies/CatalogPolicy.php`, routes in `routes/api.php`.
- `laravel-server/tests/Feature/Catalog/` and `tests/Concerns/AssertsStoreTablesUntouched.php`.
- `web/app/admin/products/` split into `page.tsx`, `catalog-table.tsx`, `catalog-filters.tsx`, `missing-cards.tsx`, `product-panel.tsx`, `edit-product-dialog.tsx`, `possible-matches.tsx`, plus `web/lib/hooks/use-admin-catalog.ts`.

### Task 1: Remove store-writing `standardize` and the legacy page data

**Files:**
- Modify: `laravel-server/app/Services/Admin/AdminCatalogService.php` (delete `standardizeCatalog`, `getGlobalProducts`, `getProductMetrics`), `laravel-server/app/Http/Controllers/Api/Admin/AdminPlatformController.php:98-128` (delete `standardize`; repoint `products` later in Task 10), `laravel-server/routes/api.php:258`, `web/app/admin/products/page.tsx`, `web/app/admin/products/global-products-table.tsx`
- Test: `laravel-server/tests/Feature/Admin/AdminStandardizeRemovedTest.php`

**Interfaces:**
- Produces: no `POST /admin/products/standardize` route (404).

- [ ] **Step 1:** Write `test_standardize_route_is_gone` asserting a super_admin `POST /api/admin/products/standardize` returns 404, and `test_products_never_written` using the helper from Task 3 once available (add that assertion in Task 3).
- [ ] **Step 2:** Run `php artisan test --filter=AdminStandardizeRemovedTest`; expect FAIL.
- [ ] **Step 3:** Delete the route, controller method and service method; remove the standardize mutation and button from the web page; grep `standardize` across `web/` and `client/` to confirm no other caller.
- [ ] **Step 4:** Run the test; expect PASS. Run `cd web && npx tsc --noEmit`.
- [ ] **Step 5:** `git commit -m "fix(admin): remove the products standardize endpoint that wrote to live store rows"`

### Task 2: Catalog schema and models

**Files:**
- Create: the migration and models listed in File Structure.
- Test: `laravel-server/tests/Feature/Catalog/CatalogSchemaTest.php`

**Interfaces:**
- Produces tables: `catalog_products(id, brand, generic_name, strength, dosage_form, category, manufacturer, status active|archived, merged_into_id nullable, timestamps)`; `catalog_variants(id, catalog_product_id, pack_size, barcode nullable, nafdac_number nullable, greenbook_product_id nullable, status, merged_into_id nullable, timestamps)`; `catalog_observations(id, store_id, store_product_id, name, generic_name, strength, dosage_form, pack_size, barcode, nafdac_number, manufacturer, fingerprint char(64), removed_at nullable, observed_at; unique(store_id, store_product_id))`; `catalog_matches(observation_id unique, variant_id nullable, confidence enum high|possible|conflict|none, differences json)`; `catalog_decisions(id, type same|different|ignore|override|merge, target json, actor_id, reverted_at nullable, timestamps)`; `catalog_field_values(id, owner_type, owner_id, field, value, source You|NAFDAC|Suggestions|Store, source_ref nullable)`; `catalog_imports(id, source, status, reverted_at nullable, timestamps)`; `catalog_import_rows(id, import_id, owner_type, owner_id, action created|updated, before json nullable)` (one row per touched record, so undo is per-row and no large JSON column); `catalog_refresh_state(store_id pk, watermark_at nullable, last_reconciled_at nullable)`. `catalog_products` and `catalog_variants` also get `identity_key char(64) unique` and `origin auto|import|manual`.
- Excluded from sync: none of these appear in the sync manifest or `SyncRowStamp`.

- [ ] **Step 1:** Write `test_catalog_tables_exist_with_unique_observation_key` (Schema::hasColumns per table, duplicate `(store_id, store_product_id)` insert throws).
- [ ] **Step 2:** Run it; expect FAIL.
- [ ] **Step 3:** Create the migration (use `useCurrent`-free timestamps; no raw `NOW()`), and Eloquent models with `$guarded = []` per house style.
- [ ] **Step 4:** Run the test; expect PASS. Run `npm run test:schema` in `client/` to confirm no sync schema drift.
- [ ] **Step 5:** `git commit -m "feat(catalog): add server-only catalog tables and models"`

### Task 3: Read-only guard test helper

**Files:**
- Create: `laravel-server/tests/Concerns/AssertsStoreTablesUntouched.php`
- Test: `laravel-server/tests/Feature/Catalog/ReadOnlyGuardTest.php`

**Interfaces:**
- Produces: `protected function assertStoreTablesUntouched(callable $action): void` which hashes every row of every synced store table before and after `$action` and fails on any difference. Derive the table list from the actual sync manifest (locate it first, e.g. by grepping the sync controller/services for the registered table list; do not hand-pick tables), plus `stores`.

- [ ] **Step 1:** Write `test_guard_covers_every_manifest_table` (asserts the helper's table list equals the manifest), `test_helper_detects_a_write` (action updates a product; helper must fail via `expectException(AssertionFailedError::class)`) and `test_helper_passes_for_noop`.
- [ ] **Step 2:** Run; expect FAIL (trait missing).
- [ ] **Step 3:** Implement the trait using `DB::table($t)->orderBy('id')->get()` serialised and `md5`d.
- [ ] **Step 4:** Run; expect PASS.
- [ ] **Step 5:** `git commit -m "test(catalog): add helper proving store tables stay untouched"`

### Task 4: Normalizer and fingerprint

**Files:**
- Create: `laravel-server/app/Services/Catalog/CatalogNormalizer.php`, `CatalogFingerprint.php`
- Test: `laravel-server/tests/Unit/Catalog/CatalogNormalizerTest.php`

**Interfaces:**
- Produces: `CatalogNormalizer::name(?string): string`, `::strength(?string): string` (`"500 mg"`, `"500MG"` become `"500mg"`), `::form(?string): string` (`Tabs`/`Tablet(s)` become `tablet`), `::packSize(?string): string`, `::barcode(?string): ?string`; `CatalogFingerprint::for(array $identity): string` (sha256 of the normalised identity fields in fixed order).

- [ ] **Step 1:** Write tests: `test_strength_variants_normalise_equal` (`"500 mg"`, `"500MG"`, `"500mg."` equal), `test_form_synonyms`, `test_accents_and_case_in_names`, `test_fingerprint_changes_when_name_changes_and_not_when_price_would` (price is not an input), `test_blank_inputs_return_empty_not_error`.
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement with `mb_strtolower`, transliteration via `Str::ascii`, whitespace/punctuation collapse, a small synonym map for form words.
- [ ] **Step 4:** Run; expect PASS.
- [ ] **Step 5:** `git commit -m "feat(catalog): add identity normalisation and fingerprint"`

### Task 5: Matcher

**Files:**
- Create: `laravel-server/app/Services/Catalog/CatalogMatcher.php`, `laravel-server/tests/fixtures/catalog/matching-cases.json`
- Test: `laravel-server/tests/Unit/Catalog/CatalogMatcherTest.php`

**Interfaces:**
- Consumes: `CatalogNormalizer`.
- Produces: two separate results. `CatalogMatcher::matchFamily(array $observation, array $family): FamilyMatch` decides same medicine from normalised brand/generic, strength and form (`confidence` `high|possible|conflict|none`). `CatalogMatcher::matchVariant(array $observation, array $variant): VariantMatch` runs only within a matched family and decides the pack from pack size, barcode and NAFDAC number (`same|new_variant|conflict`, plus `differences`). A barcode or NAFDAC number that matches a variant is decisive for variant identity unless pack size conflicts (then `conflict`); different pack sizes with the same family become `new_variant`. Family rules: NAFDAC number or barcode equal groups as `high` only if normalised strength and form do not conflict, else `conflict`; name similarity alone is at best `possible`; blank strength/form never yields `high`.

- [ ] **Step 1:** Write data-driven tests from the fixture file covering: Panadol Extra 500mg pack 12 and "Panadol Extra Tabs 500mg" pack 12 are the same family and same variant; pack 24 is the same family, `new_variant`; Panadol Extra 250mg is a different family; DS vs TS vs Forte same brand are `none`/`possible`; same name different strength `none`; same barcode different strength `conflict`; pack of 12 vs 24 with same family are different variants; blank strength is at most `possible`; barcode+NAFDAC both equal and compatible `high`.
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement the rule hierarchy; name similarity via normalised token overlap, thresholds as class constants.
- [ ] **Step 4:** Run; expect PASS.
- [ ] **Step 5:** `git commit -m "feat(catalog): add conservative product matcher with fixtures"`

### Task 6: Import (suggestions + NAFDAC) with undo

**Files:**
- Create: `laravel-server/app/Services/Catalog/CatalogImportService.php`, `app/Console/Commands/CatalogImport.php`, committed `laravel-server/database/seeders/data/suggestions.json` and committed export script `client/scripts/export-suggestions-seed.ts` (run with `npx tsx`, reads `client/lib/constants/suggestions.ts`, never modifies it, writes the JSON with a header holding the source file's sha256)
- Test: `laravel-server/tests/Feature/Catalog/CatalogImportTest.php`

**Interfaces:**
- Produces: `CatalogImportService::importSuggestions(string $path): CatalogImport`, `::importNafdac(): CatalogImport` (variants reference `greenbook_product_id`; no NAFDAC row copied), `::undo(CatalogImport $import): void`. Both idempotent (second run creates nothing). Flags a strength more than 10x its family median as a `source_ref` warning. Undo replays `catalog_import_rows` in reverse. NAFDAC values are resolved at read time through `greenbook_product_id` joined to `nafdac_products`; resolved values cached on catalog rows are refreshed when `nafdac_products.catalog_version` changes, and no NAFDAC row is copied.

- [ ] **Step 1:** Write `test_suggestions_import_is_idempotent`, `test_nafdac_import_references_not_copies`, `test_export_script_is_deterministic_and_leaves_suggestions_ts_unchanged`, `test_nafdac_values_resolve_through_greenbook_id_without_copy`, `test_undo_restores_prior_state`, `test_never_overwrites_you_values`, `test_import_and_undo_do_not_touch_store_tables` (helper).
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement with chunked reads and a snapshot of touched ids on `catalog_imports.snapshot`.
- [ ] **Step 4:** Run; expect PASS.
- [ ] **Step 5:** `git commit -m "feat(catalog): add idempotent undoable catalog imports"`

### Task 7: Observation refresh

**Files:**
- Create: `laravel-server/app/Services/Catalog/CatalogObservationRefresher.php`, `app/Console/Commands/CatalogRefresh.php`; Modify: `laravel-server/routes/console.php`
- Test: `laravel-server/tests/Feature/Catalog/CatalogObservationRefreshTest.php`

**Interfaces:**
- Consumes: `CatalogFingerprint`.
- Produces: `CatalogObservationRefresher::refresh(bool $reconcile = false): RefreshStats`. The watermark lives per store in `catalog_refresh_state` and advances only after that store's refresh succeeds. Chunk per store (`where store_id = ...` then `chunkById`); verify product id uniqueness first and never assume ids are unique across stores. Incremental mode reads products with `updated_at` after the watermark (include `orWhereNull('updated_at')`); reconcile mode (nightly, `catalog:refresh --reconcile`; the command aborts with a message when `config('catalog.refresh_enabled')` is false, so manual production runs are blocked too; tests enable it explicitly) compares ids, `updated_at` and fingerprint for every product, upserts changes, and marks observations `removed_at` for deleted/missing products. Soft-deleted products and soft-deleted stores are not skipped: their observations get `removed_at` set (tombstones) and stay resolvable by decisions. Selects identity columns only, via `->chunkById(1000)`.

- [ ] **Step 1:** Write `test_new_product_creates_observation`, `test_name_change_with_null_updated_at_is_caught_by_reconcile`, `test_deleted_product_and_deleted_store_become_tombstones`, `test_watermark_is_per_store_and_advances_only_on_success`, `test_command_refuses_when_flag_off`, `test_same_product_id_in_two_stores_is_two_observations`, `test_no_price_cost_or_stock_columns_stored`, `test_refresh_does_not_touch_store_tables` (helper), `test_large_store_is_chunked` (assert max query row count).
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement; schedule incremental `everyFifteenMinutes()` and reconcile `dailyAt` off-peak, both `withoutOverlapping()` and both gated by `config('catalog.refresh_enabled')` (env `CATALOG_REFRESH_ENABLED`, default false) until the owner confirms client agreements permit internal processing; add `test_scheduled_refresh_is_off_by_default`.
- [ ] **Step 4:** Run; expect PASS.
- [ ] **Step 5:** `git commit -m "feat(catalog): refresh read-only store observations with fingerprint reconcile"`

### Task 8: Matching service and decisions

**Files:**
- Create: `CatalogMatchService.php`, `CatalogDecisionService.php`, `CatalogFieldResolver.php`
- Test: `laravel-server/tests/Feature/Catalog/CatalogMatchingTest.php`, `CatalogDecisionTest.php`

**Interfaces:**
- Consumes: `CatalogMatcher`, `CatalogObservation`, `CatalogDecision`.
- Produces: `CatalogMatchService::matchObservation(CatalogObservation): CatalogMatch` (high match attaches to variant; no candidate creates a new family and variant with "Store scan" provenance; `possible`/`conflict` stored unattached with candidate ids in `differences`), `::rebuild(): void`. Auto-created families and variants are keyed by `identity_key` (hash of normalised brand/generic/strength/form for a family; family key plus normalised pack size, barcode and NAFDAC number for a variant) with `origin = auto`, and matching reuses an existing row with the same key instead of creating one. Rebuild clears `catalog_matches` only; auto entries left with no observations and no decisions are archived, never duplicated. Family merge also merges variants whose `identity_key` collides; variant merge is a separate operation. `CatalogDecisionService::same(array $observationKey, int $variantId, int $actorId)` where `target = {observation: {store_id, store_product_id}, variant_id}`, `::different(array $keyA, array $keyOrVariantB, int $actorId)` where `target = {a: {observation}, b: {observation} or {variant_id}}`, `::ignore(array $key, int $actorId)`, `::override(string $ownerType /* family|variant */, int $ownerId, string $field, string $value, int $actorId)`, `::mergeFamilies(int $absorbedId, int $survivorId, int $actorId)`, `::mergeVariants(int $absorbedId, int $survivorId, int $actorId)`, `::revert(int $decisionId, int $actorId)`; each writes a `catalog_audit_logs` row (DEC-048 option B; originally an `ActivityLog` row). `CatalogFieldResolver::resolve(owner): array` returns value or `unresolved` plus all competing values with provenance.

- [ ] **Step 1:** Write tests: `test_unmatched_observation_creates_family_and_variant`, `test_rebuild_three_times_leaves_counts_and_associations_identical`, `test_refresh_then_rebuild_creates_no_duplicate_families_or_variants`, `test_family_merge_collapses_duplicate_variants`, `test_pack_24_becomes_new_variant_of_same_family`, `test_second_store_observation_joins_it`, `test_possible_match_is_not_grouped_but_listed`, `test_same_decision_survives_rebuild`, `test_different_decision_blocks_high_match`, `test_ignore_excludes_observation`, `test_override_beats_nafdac_and_import_never_overwrites`, `test_decision_for_removed_store_product_still_resolves`, `test_revert_restores_previous_match`, `test_merge_and_undo`, `test_conflicting_store_manufacturers_stay_unresolved_with_provenance`, `test_category_ignores_store_and_suggestions`, `test_every_decision_and_revert_leaves_store_tables_untouched` (helper, one case each for override, merge, archive, same, different, ignore, revert).
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement; rebuild clears `catalog_matches` only, then re-applies decisions last.
- [ ] **Step 4:** Run; expect PASS.
- [ ] **Step 5:** `git commit -m "feat(catalog): match observations and apply reversible admin decisions"`

### Task 9: Query service for the page

**Files:**
- Create: `laravel-server/app/Services/Catalog/CatalogQueryService.php`
- Test: `laravel-server/tests/Feature/Catalog/CatalogQueryTest.php`

**Interfaces:**
- Produces: `list(array $filters, int $page): LengthAwarePaginator` (50 per page; filters `search`, `missing` in `category|barcode|nafdac|details`, `status`, `source`), `missingCounts(): array` (read from a cached/pre-computed row, not four live COUNTs per load), `detail(int $familyId): array` (variants, field values with provenance, stores carrying it as counts only, per-store differences, possible matches; never prices), `possibleMatches(int $page)` returning both `possible` matches and identity `conflict`s, each with the candidate ids and differing fields, plus a count of unmatched-with-candidates observations so none accumulate undiscoverably.

- [ ] **Step 1:** Write tests: `test_list_paginates_at_50`, `test_search_by_name_barcode_nafdac`, `test_missing_filter`, `test_detail_has_no_price_or_cost_keys`, `test_detail_shows_store_counts_not_names_with_prices`, `test_query_count_is_constant_per_page` (assert query log size).
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement with indexed normalised columns for search (add to Task 2 migration if missing) and eager loading.
- [ ] **Step 4:** Run; expect PASS.
- [ ] **Step 5:** `git commit -m "feat(catalog): add paginated catalog query service"`

### Task 10: Admin API

**Files:**
- Create: `AdminCatalogController.php`, `app/Policies/CatalogPolicy.php`; Modify: `routes/api.php` (replace `/products` route), delete the old `products` action
- Test: `laravel-server/tests/Feature/Admin/AdminCatalogControllerTest.php`

**Interfaces:**
- Consumes: Tasks 8-9 services.
- Produces routes under the existing admin group, all `role:super_admin`: `GET /admin/catalog`, `GET /admin/catalog/families/{id}`, `GET /admin/catalog/possible-matches`, `PATCH /admin/catalog/families/{id}` and `PATCH /admin/catalog/variants/{id}` (override; family fields: brand, generic, strength, form, category, manufacturer; variant fields: pack size, barcode, NAFDAC number), `POST /admin/catalog/families/{id}/archive`, `POST /admin/catalog/variants/{id}/archive`, `POST /admin/catalog/families/merge`, `POST /admin/catalog/variants/merge`, `POST /admin/catalog/decisions` (same/different/ignore, payload shapes as in Task 8), `DELETE /admin/catalog/decisions/{id}` (revert).

- [ ] **Step 1:** Write tests: each route 403 for non-super_admin and for a platform admin with `manage_platform` only, 200 for super_admin; validation rejects bad decision types; archive, merge, override and revert do not change any store row (helper); a family field cannot be patched through the variant route and vice versa.
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement thin controller delegating to services; OpenAPI attributes in the surrounding style.
- [ ] **Step 4:** Run `php artisan test --filter=Catalog`; expect PASS.
- [ ] **Step 5:** `git commit -m "feat(catalog): add super-admin catalog API"`

### Task 11: Web admin page

**Files:**
- Create/Modify: the `web/app/admin/products/` files and `web/lib/hooks/use-admin-catalog.ts` per File Structure; delete `global-products-metrics.tsx`.
- Test: `web/` component tests following the neighbouring admin test style; browser check.

**Interfaces:**
- Consumes: Task 10 routes via the existing admin API client (no hard-coded URLs).
- Produces: tabs Catalog and Possible matches (the second lists both uncertain matches and identity conflicts with a count badge); missing cards acting as URL-state filters; row shows ingredient, strength, form, maker under the name and a variant count; panel shows variants, provenance chips (NAFDAC, Store scan, Suggestions file, You), "Conflicting" fields, store counts; edit dialog uses Shadcn Select and sets "You" provenance; Same/Different buttons on possible matches; merge and undo with `AlertDialog` (no `window.confirm`). Styling follows Global Constraints, mobile follows the 1024px breakpoint.

- [ ] **Step 1:** Write tests: filter state round-trips through the URL, rows render at 50 per page, panel never renders a price, conflicting field renders "Conflicting".
- [ ] **Step 2:** Run `cd web && npx vitest run app/admin/products`; expect FAIL.
- [ ] **Step 3:** Implement hooks (TanStack Query) separate from components; keep each file under 350 lines.
- [ ] **Step 4:** Run tests and `npx tsc --noEmit`; then verify in a real logged-in browser as super_admin and as a non-super_admin (controls hidden).
- [ ] **Step 5:** `git commit -m "feat(admin): rebuild global products page as the catalog directory"`

### Task 12: Docs and knowledge

**Files:**
- Modify: `laravel-server/AGENTS.md` (catalog section), `web/AGENTS.md` (admin catalog section), `docs/FEATURE_LIST.md`, `docs/KNOWN_BUGS.md` and `docs/FIXED_BUGS.md` (move the "every category is General" bug and the `standardize` write), `docs/project-knowledge/decision-log.md` (read-only catalog decision, internal-only phase 1, family/variant), `docs/project-knowledge/action-register.md` (client-agreement check, NAFDAC reuse rights), `docs/state-machines/` if a catalog note fits.
- Not needed: `web/lib/guides/` and Did-you-know tips, since this is a Super Admin-only page, not a store-facing feature.

- [ ] **Step 1:** Update each file in the same branch; grep headings only, never load the full AGENTS files.
- [ ] **Step 2:** `git commit -m "docs: document the global products catalog and record its decisions"`

## Self-Review

- Spec coverage: families/variants (T2, T5, T8), unmatched creation and possible matches (T8, T9, T11), decision targets table (T8), fingerprint reconcile (T7), conflicting values and category rule (T8), NAFDAC reference-not-copy (T6), standardize removal (T1), read-only proof (T3 plus helper use in T1, T6-T10), Super Admin gating (T10, T11), docs (T12). Production refresh stays off until the owner confirms client agreements permit it; the schedule entry in T7 must be gated by a config flag defaulting off.
- Types: `MatchResult`, `RefreshStats`, `CatalogImport` and decision method names are used identically across tasks.
