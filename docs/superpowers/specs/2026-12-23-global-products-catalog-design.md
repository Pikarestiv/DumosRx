# Global Products Catalog — Design

Status: draft for approval. Source material: `refs/UI-UX-focused-redesigns/DumosRx-global-products/` (brief + mockups).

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
- Any price, cost, stock, supplier or store-identifying commercial data in catalog surfaces.

## Anti-goals

- Anything that writes to a store's data or any synced table. No link columns on `products`, no changes to `client/lib/db/schema.ts`, sync push/pull or the sync manifest.
- Store prices ever appearing beside store names, or reaching anything published.
- A wrong match harming a store. Matching output is disposable.

## Constraints

- **Read-only extraction.** Store `products` are read with SELECT only. A test snapshots the store tables before and after every refresh and admin action and asserts nothing changed.
- **Remove existing writes.** `AdminCatalogService::standardizeCatalog()` and `POST /admin/products/standardize` (with its UI button) overwrite blank `generic_name`/`manufacturer` on live synced rows. Remove them in phase 1.
- **Backward compatibility.** No shipped client is affected: no synced schema change, no new endpoints the clients call.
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
| `catalog_products` | Canonical global product; field values with per-field source | Permanent |
| `catalog_observations` | Read-only copy of identity fields of store products: store id, store product id, name, generic name, strength, form, pack size, barcode, NAFDAC number, manufacturer, observed-at. Never price, cost, stock or supplier | Refreshable |
| `catalog_matches` | Observation to catalog product, confidence, and the computed differences | Rebuildable |
| `catalog_decisions` | Admin corrections: same, different, field override, ignore; actor, time, reversible | Permanent |
| `catalog_imports` (+ rows) | Idempotent, undoable imports (first: `suggestions.ts` and NAFDAC) with before/after snapshots | Permanent |

Per-field source is recorded on `catalog_products` for phase 1; a separate sources table can come later.

### Flow

1. **Import.** One-time idempotent import of `suggestions.ts` and NAFDAC rows into `catalog_products`, with sanity checks (for example a 10x strength outlier flag). Undoable.
2. **Refresh.** A scheduled job reads store products with SELECT, upserts `catalog_observations` for changed rows, and re-runs matching for affected observations only. A full rebuild command exists.
3. **Match.** Compare normalized brand/name, generic, strength, form, pack size, barcode and NAFDAC number. Only high-confidence matches group automatically. Name similarity alone never groups (DS/TS/Forte, strengths and pack sizes differ). Differences are stored per match.
4. **Decisions applied last.** `same` forces grouping, `different` forbids it, `override` pins a catalog field, `ignore` excludes an observation. Refresh and rebuild never delete decisions. Each decision is audited (Activity Log) and reversible.
5. **Page.** Catalog tab: list, search, filter (state in URL), "missing" cards from pre-computed counts, side panel with stores carrying it (counts and differences, no prices), edit with "You" provenance, archive, duplicates merge with undo. Mobile follows the 1024px breakpoint.

Archive affects only the catalog entry; it never hides anything from a store.

## Phase 1 scope

Catalog tables and import, observation refresh with high-confidence matching, the four decision types, the new read-only page, removal of `standardize`, the read-only test, the matching fixture tests. Fixture set covers DS/TS/Forte, strength and pack-size differences and barcode conflicts.

## Later phases

Review queue for low-confidence matches, sources and connectors, publishing (extend the versioned `nafdac_catalog` download, keep the bundled `suggestions.ts` fallback, never repurpose columns), paid access.

## Resolved after builder review

Answered by the codebase:
- Store `products` already has structured `name`, `generic_name`, `manufacturer`, `nafdac_number`, `dosage_form`, `strength`, `pack_size`, `barcode`, `category_id`, `updated_at`, `deleted_at`. No name parsing in phase 1: a blank field lowers confidence and is never guessed.
- `nafdac_products` has `strength`, `dosage_form`, `pack_size`, `manufacturer_name`, `category`, `normalized_nrn` and a stable key `greenbook_product_id`, so its import is idempotent without parsing.
- `standardize` is called only by the web admin page (`web/app/admin/products/page.tsx`); no shipped client uses it. Remove the route, service method and button outright, with no stub.

Calls made (owner may override):
- **Source of `suggestions.ts`.** Export once to a JSON seed under `laravel-server/database/seeders/data/`. The bundled client file stays untouched until the publishing phase.
- **Source precedence per field.** You (override) > NAFDAC > suggestions file > store observations. A later import never overwrites a "You" value.
- **Which store products count.** Skip soft-deleted products (`deleted_at`/`_deleted`) and soft-deleted stores. A product deleted in a store marks its observation removed; the row is kept as a tombstone so decisions still resolve.
- **Changed-row detection.** `updated_at` watermark plus a nightly full reconcile of ids and `updated_at`, to catch rows older clients left NULL or stale. Acceptable staleness: 24 hours. Full rebuild is the safety net.
- **Match hierarchy.** A NAFDAC number or barcode match groups automatically only when strength and form do not conflict. A conflict never auto-groups; it is shown as "conflict" on the product panel. Name similarity alone never groups.
- **Decision anchors.** `same`, `different` and `ignore` reference the observation key (store id, store product id); product ids are client-generated and stable across resyncs. `override` and `archive` reference the catalog product.
- **Merge.** A merge sets `merged_into_id` on the absorbed catalog product and records a decision for undo; it is not a bulk `same`. Archived products stay hidden even when new observations match them. If matching later disagrees with a merge, the decision wins and the page shows the stored decision.
- **Category.** Catalog category comes from the NAFDAC category where known, else "Uncategorised" (never "General"), with admin override. Store `category_id` values are per-store and are not used.
- **"Missing" cards.** Category, barcode, NAFDAC number, and ingredient/strength/form/pack size, as in the mockups.

## Open items for the builder

- Exact normalization and confidence thresholds; tune against fixtures.
- Refresh cadence and how changed rows are detected without writing to stores (use `updated_at`/sync stamps already on `products`).
- Exact column types, indexes (normalized columns or FULLTEXT for search) and migration names.
- Docs to update in the same change: `laravel-server/AGENTS.md`, `web/AGENTS.md`, `docs/FEATURE_LIST.md`, `docs/KNOWN_BUGS.md` -> `FIXED_BUGS.md` for the "General" category bug, `docs/project-knowledge/decision-log.md`.

## Open decisions for the owner (not blocking phase 1)

- Data-use basis for store-derived names and barcodes in anything published or sold.
- NAFDAC Greenbook reuse permission before selling.
