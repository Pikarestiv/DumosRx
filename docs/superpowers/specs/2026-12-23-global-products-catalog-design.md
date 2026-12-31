# Global Products Catalog — Design

Status: implemented on `feat/global-products-catalog`, not yet merged. Source material: `refs/UI-UX-focused-redesigns/DumosRx-global-products/` (brief + mockups).

## Intent

Turn the admin Global Products page into the interface of a DumosRx-owned product directory. The directory is built by reading what client stores carry, matching near-identical products across stores, and enriching them from trusted sources (NAFDAC, the existing suggestions file). It will later feed the suggestions engine, barcode lookup and possibly paid access.

Why: the page today lists raw per-store rows (10 per page), shows "General" as every category, has stub actions, and tells us nothing about which products exist across the fleet.

## Goals

- A catalog of global products, each with ingredient, strength, form, pack size, category, barcode, NAFDAC number, manufacturer and per-field provenance (NAFDAC, Store, Suggestions file, You).
- Each global product shows which stores carry it and how each store's version differs ("essentially the same, differs in pack size").
- Conservative automatic matching. Admin corrections are permanent and survive every refresh.
- Fast, server-paginated (50 per page) admin page, Super Admin only.

## Non-goals (phase 1)

- Publishing versions to clients, replacing `client/lib/constants/suggestions.ts`, paid or shared export, subscriptions or an API.
- Low-confidence review queue, external source connectors (Open Food Facts, UPCitemdb, GS1), keyboard shortcuts, bulk "look up details".
- Cost, stock, supplier or customer data in catalog surfaces. Amended 2026-12-24 (owner decision, DEC-050): the Super Admin page may show store names and selling prices; published or exported artifacts decide masking themselves.

## Anti-goals

- Anything that writes to a store's data or any synced table. No link columns on `products`, no changes to `client/lib/db/schema.ts`, sync push/pull or the sync manifest.
- Store prices or store names reaching anything published or exported without that artifact's own masking decision (amended 2026-12-24, DEC-050).
- A wrong match harming a store. Matching output is disposable.

## Constraints

- **Read-only extraction.** Store `products` are read with SELECT only. A test snapshots the store tables before and after every refresh and admin action and asserts nothing changed.
- **Remove existing writes.** `AdminCatalogService::standardizeCatalog()` and `POST /admin/products/standardize` (with its UI button) overwrite blank `generic_name`/`manufacturer` on live synced rows. Remove them in phase 1.
- **Backward compatibility.** No shipped client is affected: no synced schema change, no new endpoints the clients call.
- **Audit.** Decisions are audited in the server-only `catalog_audit_logs` table (not synced, no `store_id`); catalog code writes nothing to `activity_logs` or any other synced table, so the Activity Log screens show no catalog actions (DEC-048, owner chose option B on 2026-12-24). Archive is stored as an `override` of the pseudo-field `status`.
- **Later decisions.** Retail matching is disabled and dry-run only (DEC-053); bulk review actions and their undo rules are in DEC-054.
- **Access.** All new routes behind `role:super_admin`, with a Policy and a test; UI hides controls via the permission check.
- **House rules.** Restyle mockups to emerald/navy, Playfair headings, house card classes, Shadcn Select, `formatDateSafe` dates, 50-row pages, files under 350 lines, no inline comments, never a bare `DRX-` id.
- **MySQL timezone.** No `NOW()`/`CURRENT_TIMESTAMP()` in raw SQL or migrations.
- **Reuse.** A server NAFDAC catalog already exists (`nafdac_products`, `nafdac_barcode_links`, `NafdacCatalogService`, client-cached `nafdac_catalog` with `catalog_version`). Read it as a source; extend it later for publishing rather than building a parallel system.

## Approaches considered

- **A. Match live on each page load.** Simple storage, but slow at fleet scale; counts and "missing field" filters are impractical.
- **B. Server-only catalog tables, rebuildable matches, permanent decisions (chosen).** Fast page, matching can be improved and re-run, corrections survive.
- **C. Seed once and curate by hand.** Simplest, but does not track what stores carry and drifts from them.

Chosen: B, with refinements adopted after a second opinion: a separate observations table and incremental refresh.

## Design (B)

All tables are server-only MySQL tables, outside the sync manifest.

| Table | Purpose | Persistence |
|---|---|---|
| `catalog_products` | Product family, e.g. "Panadol Extra 500mg Tablets": brand, generic, strength, form, category, manufacturer, each with per-field source; `name_key`/`strength_key` for candidate lookup | Permanent |
| `catalog_variants` | Sellable variant of a family, e.g. pack of 12, 24 or 48: pack size, barcode, NAFDAC number, optional `greenbook_product_id`, `split_from_id` (a variant split off by a `different` decision) | Permanent |
| `catalog_observations` | Read-only copy of identity fields of store products: store id, store product id, name, generic name, strength, form, pack size, barcode, NAFDAC number, manufacturer, identity fingerprint, observed-at, plus `selling_price` (added 2026-12-24, migration 000005, not in the fingerprint). Never cost, stock or supplier | Refreshable |
| `catalog_matches` | Observation to variant, confidence, and the computed differences | Rebuildable |
| `catalog_decisions` | Admin corrections with explicit targets (see below); actor, time, reversible | Permanent |
| `catalog_field_values` | Competing values per field with provenance, so conflicts stay visible | Permanent |
| `catalog_imports`, `catalog_import_rows` | Idempotent, undoable imports (first: `suggestions.ts` and NAFDAC) with before/after snapshots per row | Permanent |
| `catalog_refresh_state` | Per-store refresh watermark | Refreshable |

Per-field source is kept in `catalog_field_values`; the resolved value is cached on the family or variant row for search and filtering.

### Identity: family and variant

A family groups what is the same medicine (brand/generic, strength, form). A variant is a distinct sellable pack with its own barcode and NAFDAC registration. Different pack sizes are never collapsed: they are variants of one family. Matching targets variants; pages show families with their variants.

### Relationship to existing NAFDAC tables

`nafdac_products` stays the single NAFDAC representation. Catalog variants reference it by `greenbook_product_id` and read NAFDAC values through that reference; NAFDAC rows are not copied into catalog tables. Resolved values cached on catalog rows are refreshed when `nafdac_products.catalog_version` changes. `nafdac_barcode_links` is read, not replaced.

### Flow

1. **Import.** One-time idempotent import of `suggestions.ts` and NAFDAC rows into `catalog_products`, with sanity checks (for example a 10x strength outlier flag). Undoable.
2. **Refresh.** A scheduled job reads store products with SELECT, upserts `catalog_observations` for changed rows, and re-runs matching for affected observations only. A full rebuild command exists.
3. **Match.** Compare normalized brand/name, generic, strength, form, pack size, barcode and NAFDAC number. Only high-confidence matches group automatically. Name similarity alone never groups (DS/TS/Forte, strengths and pack sizes differ). Differences are stored per match.
   - **Unmatched observations** create a new family and variant with store provenance ("Store scan"). Later observations match them under the same rules. Store-created entries never override NAFDAC or suggestions values.
   - **Variant rule:** a matching NAFDAC number with a different pack size is a new variant (a NAFDAC number admits new pack barcodes); the same pack with a matching NAFDAC number but a different barcode is a conflict.
   - **Uncertain matches** are never grouped. They are stored as "possible matches" and shown on the product panel (rows carry `candidates`) and a basic "Possible matches" list (read-only suggestions with "Same"/"Different" actions). The full review workflow is phase 2.
4. **Decisions applied last.** Refresh and rebuild never delete decisions. Each is audited (`catalog_audit_logs`, see Constraints) and reversible; undo restores the prior matching state.

| Decision | Target | Behaviour |
|---|---|---|
| `same` | observation key (store id, store product id) plus a target variant | Forces that observation into the variant, overriding the matcher |
| `different` | two keys: an observation and another observation or variant | Forbids those two being grouped, even if the matcher says otherwise |
| `ignore` | observation key | Excludes the observation from matching and counts |
| `override` | catalog field (family or variant) | Pins the field to the admin value, source "You" |
| `merge` | absorbed family or variant and survivor | Sets `merged_into_id`; undo restores both. Family merges also record `moved`, `collapsed` and `merged_into_moved` (variants already merged into a moved variant) so a later merge on top blocks the undo |

Decisions take precedence over matcher output, and survive refreshes, merges and full rebuilds.
5. **Page.** Catalog tab (the family detail also returns `merged_variants`, `archive_decision_id` and `merge_decision_id` so archive and merge stay undoable): list, search, filter (state in URL), "missing" cards from pre-computed counts, side panel with stores carrying it (counts and differences, no prices (amended 2026-12-24, DEC-050: the Super Admin page now shows store names and selling prices)), edit with "You" provenance, archive, duplicates merge with undo. Mobile follows the 1024px breakpoint.

Archive affects only the catalog entry; it never hides anything from a store.

## Phase 1 scope

Catalog tables and import, observation refresh with high-confidence matching, the four decision types, the new read-only page, removal of `standardize`, the read-only test, the matching fixture tests. Fixture set covers DS/TS/Forte, strength and pack-size differences and barcode conflicts.

## Later phases

Review queue for low-confidence matches, sources and connectors, publishing (extend the versioned `nafdac_catalog` download, keep the bundled `suggestions.ts` fallback, never repurpose columns), paid access.

## Resolved after builder review

Answered by the codebase:
- Store `products` already has structured `name`, `generic_name`, `manufacturer`, `nafdac_number`, `dosage_form`, `strength`, `pack_size`, `barcode`, `category_id`, `updated_at`, `deleted_at`. No name parsing in phase 1: a blank field lowers confidence and is never guessed. (Superseded 2026-12-24: conservative name hints fill blank strength/form for matching only, see `2026-12-24-catalog-prices-names-parsing-design.md`.)
- `nafdac_products` has `strength`, `dosage_form`, `pack_size`, `manufacturer_name`, `category`, `normalized_nrn` and a stable key `greenbook_product_id`, so its import is idempotent without parsing.
- `standardize` is called only by the web admin page (`web/app/admin/products/page.tsx`); no shipped client uses it. Remove the route, service method and button outright, with no stub.

Calls made (owner may override):
- **Source of `suggestions.ts`.** Export once to a JSON seed under `laravel-server/database/seeders/data/`. The bundled client file stays untouched until the publishing phase.
- **Source precedence per field.** You (override) > NAFDAC > suggestions file > store observations. A later import never overwrites a "You" value. When store observations disagree and no trusted source exists (for example two manufacturers), the canonical field stays unresolved, each competing value is kept with its provenance in `catalog_field_values`, and the page shows it as "Conflicting".
- **Which store products count.** Skip soft-deleted products (`deleted_at`/`_deleted`) and soft-deleted stores. A product deleted in a store marks its observation removed; the row is kept as a tombstone so decisions still resolve.
- **Changed-row detection.** `updated_at` watermark plus a nightly full reconcile of ids, `updated_at` and an identity-field fingerprint (hash of the identity fields) stored on each observation, so a changed name is caught even when an older client left `updated_at` NULL or stale. Acceptable staleness: 24 hours. Full rebuild is the safety net.
- **Match hierarchy.** A NAFDAC number or barcode match groups automatically only when strength and form do not conflict. A conflict never auto-groups; it is shown as "conflict" on the product panel. Name similarity alone never groups.
- **Decision anchors.** `same`, `different` and `ignore` reference the observation key (store id, store product id); product ids are client-generated and stable across resyncs. `override` and `archive` reference the catalog product.
- **Merge.** A merge sets `merged_into_id` on the absorbed catalog product and records a decision for undo; it is not a bulk `same`. Archived products stay hidden even when new observations match them. If matching later disagrees with a merge, the decision wins and the page shows the stored decision.
- **Category.** Deliberately an exception to the general precedence: only You > NAFDAC. The suggestions file has no category and store `category_id` values are per-store, so neither is used. Otherwise "Uncategorised" (never "General").
- **"Missing" cards.** Category, barcode, NAFDAC number, and ingredient/strength/form/pack size, as in the mockups.

## Open items for the builder

- Exact normalization and confidence thresholds; tune against fixtures.
- Refresh cadence and how changed rows are detected without writing to stores (use `updated_at`/sync stamps already on `products`).
- Exact column types, indexes (normalized columns or FULLTEXT for search) and migration names.
- Docs to update in the same change: `laravel-server/AGENTS.md`, `web/AGENTS.md`, `docs/FEATURE_LIST.md`, `docs/KNOWN_BUGS.md` -> `FIXED_BUGS.md` for the "General" category bug, `docs/project-knowledge/decision-log.md`.

## Permissions and data use

Phase 1 is internal and Super Admin only. No publishing, API access, external exports or paid redistribution until rights to each source are established (the internal Super Admin export, DEC-057, is the one exception), assessed separately for internal processing and external redistribution.

## Open decisions for the owner

- **Before the refresh job runs against production:** confirm the client agreements permit extracting product names, barcodes and other identity fields into our internal catalog. Until confirmed, build and test locally only.

- Data-use basis for store-derived names and barcodes in anything published or sold.
- NAFDAC Greenbook reuse permission before selling.
