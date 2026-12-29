# Catalog Data Panel — Short Design

Status: approved in conversation 2026-12-24 ("Add the panel"); builds on `2026-12-23-global-products-catalog-design.md`.

## Intent

A Super Admin cannot populate or refresh the catalog without a terminal, so a fresh catalog looks broken ("No products match these filters"). Add a "Catalog data" panel on the Global Products page that shows what the catalog holds and runs the import, refresh and rebuild steps from the UI.

## Goals

- One panel on the catalog page (Super Admin only) showing: families, variants, observed store products, possible/conflict/unmatched counts, last run per action with its outcome, and whether refresh is enabled.
- Buttons: Import suggestions, Import NAFDAC, Refresh from stores, Reconcile stores, Rebuild matches. Each shows progress, ends in a plain-language outcome, and stays available after a failure.
- An empty catalog shows an empty-catalog state pointing at the panel, not "No products match these filters".

## Non-goals

- Undoing an import from the UI (stays `catalog:import undo`), scheduling UI, a run history page beyond the last run per action, any change to matching rules.

## Constraints

- Same absolute rules as the catalog: stores only read, no synced-table writes (this feature adds no ActivityLog rows; the `catalog_runs` table is the audit trail, with `requested_by`), no cost/stock/supplier data in any response (prices and store names allowed on the admin page since 2026-12-24, DEC-050), `role:super_admin` + `CatalogPolicy` on every route.
- The production gate stands: Refresh, Reconcile and Rebuild require `config('catalog.refresh_enabled')`; imports follow the existing rule (refused in production while it is off). When off, the panel shows why in plain words instead of failing.
- Hosting: production is shared hosting with no queue worker and a request time limit; existing maintenance actions run synchronously via `Artisan::call`. Do not depend on a queue worker.

## Approach

Rejected: queue jobs (no worker on the host, jobs would never run); one long request (time-limit risk on 12k NAFDAC rows).

Chosen: **client-driven bounded batches.** `POST /admin/catalog/runs {action}` creates (or resumes) a `catalog_runs` row and executes the first batch; `POST /admin/catalog/runs/{id}/step` executes the next. Each request works for at most a fixed time budget (about 20 s) then returns `{status: running|succeeded|failed, processed, total, message}`; the UI loops until done. Work is resumable from a cursor stored on the run, and all actions are idempotent (imports reuse identity keys, refresh upserts by fingerprint, rebuild re-matches), so a dropped connection or a stale run can simply be continued or restarted.

- `catalog_runs`: id uuid, action (`import_suggestions|import_nafdac|refresh|reconcile|rebuild`), status (`running|succeeded|failed|abandoned`), cursor json, processed, total nullable, summary json (counts only), error_code (fixed safe code, never server text), requested_by (uuid), started_at, heartbeat_at, finished_at. One active run per action (cache or DB lock); a run with no heartbeat for 15 minutes is `abandoned` and may be restarted.
- Services gain batch entry points that take a cursor and a time budget and return the next cursor; existing commands call them in a loop so command behaviour is unchanged. An import spans batches under one `catalog_imports` row so undo still covers all of it.
- `GET /admin/catalog/data`: counts, last run per action, active run, `refresh_enabled`.
- Web: a collapsible "Catalog data" card above the tabs; confirm dialog before any run (states what it will do and that refresh only reads store products); progress bar; fixed safe messages; refetches list, counts and tabs when a run finishes; buttons hidden for non-super_admin; one run at a time in the UI.

## What is left to the builder

Batch sizes and the exact time budget, cursor shapes per action, lock mechanism, copy for the messages, and tests.
