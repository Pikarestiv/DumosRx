# DumosRx Documentation Index

Navigational index for `docs/` and package documentation. **Do not load this directory wholesale** — follow [`AI_CONTEXT_POLICY.md`](AI_CONTEXT_POLICY.md) to retrieve only what your task needs.

> **Authority & Staleness Warning:** Current source code and migrations are always authoritative (`Authority #1`). Many Markdown files below have **not** been updated alongside late-November 2026 changes (noted by **Last Modified** date and status). Verify claims against source code before relying on any document marked *Verify vs Code* or *Needs Refresh*.

---

## 1. AI Context & Project Knowledge (Start Here)

| Document | Purpose | Last Modified | Status | Context Class |
|---|---|---|---|---|
| [`AI_CONTEXT_POLICY.md`](AI_CONTEXT_POLICY.md) | Canonical rules for ALWAYS READ, READ WHEN RELEVANT, NEVER AUTO-LOAD, token budget, and maintenance | 2026-12-01 | Current, Authoritative | **ALWAYS READ** (referenced by all agents) |
| [`project-knowledge/README.md`](project-knowledge/README.md) | Persistent project memory (`customer-insights`, `product-opportunities`, `action-register`, `decision-log`, `research-index`) | 2026-12-01 | Current | **READ WHEN RELEVANT** |

---

## 2. State Machines (`docs/state-machines/`)

Intended workflow transition maps (`12` workflows). **All 12 were authored 2026-11-11** — workflows changed after 2026-11-11 (notably `04`, `07`, `12`) may lag recent commits and must be checked against code until refreshed (`ACT-004`).

| File | Workflow | Last Modified | Freshness Status | Context Class |
|---|---|---|---|---|
| [`IMPLICIT_STATE_MACHINES.md`](IMPLICIT_STATE_MACHINES.md) | Overview & bug-verification guide across workflows | 2026-11-11 | Verify vs Code | READ WHEN RELEVANT |
| [`state-machines/01-pos-cart-and-sales.md`](state-machines/01-pos-cart-and-sales.md) | POS cart, checkout, voids, held sales | 2026-11-11 | Verify vs Code | READ WHEN RELEVANT |
| [`state-machines/02-inventory-stock-and-autoheal.md`](state-machines/02-inventory-stock-and-autoheal.md) | Products, batches, derived stock quantity, auto-heal | 2026-11-11 | Verify vs Code (batch edit/shelf location added post-11-11) | READ WHEN RELEVANT |
| [`state-machines/03-offline-sync-engine.md`](state-machines/03-offline-sync-engine.md) | Client push/pull, queue collapsing, pull cursors | 2026-11-11 | Verify vs Code | READ WHEN RELEVANT |
| [`state-machines/04-purchase-orders-and-receiving.md`](state-machines/04-purchase-orders-and-receiving.md) | Purchase orders, drafts, receiving, voiding | 2026-11-11 | **Needs Refresh** (predates PO lock/recovered copy/void receipt) | READ WHEN RELEVANT |
| [`state-machines/05-prescriptions-and-refills.md`](state-machines/05-prescriptions-and-refills.md) | Pharmacy prescriptions & refills | 2026-11-11 | Verify vs Code | READ WHEN RELEVANT |
| [`state-machines/06-device-linking-and-till-sessions.md`](state-machines/06-device-linking-and-till-sessions.md) | Device IDs, till codes, PIN login, inspection | 2026-11-11 | Verify vs Code | READ WHEN RELEVANT |
| [`state-machines/07-stock-audit-and-distributed-leases.md`](state-machines/07-stock-audit-and-distributed-leases.md) | Cycle count drafts, cloud leases, reconciliation | 2026-11-11 | **Needs Refresh** (predates `cloudSessionId`, row locking, 60s recovery) | READ WHEN RELEVANT |
| [`state-machines/08-reseller-commissions-and-payouts.md`](state-machines/08-reseller-commissions-and-payouts.md) | Reseller commissions & payouts | 2026-11-11 | Verify vs Code | READ WHEN RELEVANT |
| [`state-machines/09-customer-credit-and-debt.md`](state-machines/09-customer-credit-and-debt.md) | Customer credit balances & repayments | 2026-11-11 | Verify vs Code | READ WHEN RELEVANT |
| [`state-machines/10-store-licensing-and-fleet.md`](state-machines/10-store-licensing-and-fleet.md) | Subscription plans, offline JWT license, fleet lifecycle | 2026-11-11 | Verify vs Code | READ WHEN RELEVANT |
| [`state-machines/11-staff-accounts-and-tombstones.md`](state-machines/11-staff-accounts-and-tombstones.md) | Staff accounts, soft deletes, purged-user sweeping | 2026-11-11 | Verify vs Code | READ WHEN RELEVANT |
| [`state-machines/12-storefront-orders-and-intents.md`](state-machines/12-storefront-orders-and-intents.md) | Public storefront orders & Paystack payment intents | 2026-11-11 | **Needs Refresh** (predates service bookings & Starter/Pro tier split) | READ WHEN RELEVANT |

---

## 3. Product, Roadmap & Commercial Strategy

| Document | Purpose | Last Modified | Freshness Status | Context Class |
|---|---|---|---|---|
| [`FEATURE_LIST.md`](FEATURE_LIST.md) | Plain internal feature inventory | 2026-11-18 | **Needs Refresh** (misses post-Nov 18 storefront tiers, PO void/recovered copy, etc.) | READ WHEN RELEVANT |
| [`FEATURE_ROADMAP_SPEC.md`](FEATURE_ROADMAP_SPEC.md) | Unbuilt roadmap items (remove when shipped) | 2026-11-20 | Active (verify shipped items before building) | READ WHEN RELEVANT |
| [`SYSTEM_FEATURES_DOCUMENTATION.md`](SYSTEM_FEATURES_DOCUMENTATION.md) | Narrative user feature guide (overlaps `FEATURE_LIST.md` & `marketing/`) | 2026-11-27 | Recently Updated (Starter storefront & tiers) | READ WHEN RELEVANT |
| [`GTM_STRATEGY.md`](GTM_STRATEGY.md) | Go-to-market, pricing model, launch & lead strategy | 2026-11-18 | Active (verify pricing/Starter storefront vs latest plan config) | READ WHEN RELEVANT |
| [`TRACTION_SNAPSHOT.md`](TRACTION_SNAPSHOT.md) | Commercial metrics snapshot (dated 2026-11-17) | 2026-11-18 | Point-in-time (re-query DB before reusing) | READ WHEN RELEVANT |

---

## 4. Technical Architecture & Subsystem Guides

Read only the specific file(s) for the subsystem you are modifying, and check against current source code.

| Document | Covers | Last Modified | Freshness Status | Context Class |
|---|---|---|---|---|
| [`DATABASE_CONCURRENCY.md`](DATABASE_CONCURRENCY.md) | Web/PWA single-writer tab lock & `sql.js`/IndexedDB persistence | 2026-10-23 | Verify vs Code | READ WHEN RELEVANT |
| [`LOCAL_DB_INDEXES.md`](LOCAL_DB_INDEXES.md) | SQLite indexes in `schema-migrations.ts` and their queries | 2026-09-28 | **Needs Refresh** (check `schema-migrations.ts` directly) | READ WHEN RELEVANT |
| [`DEVICE_TABLE_AGREEMENT.md`](DEVICE_TABLE_AGREEMENT.md) | Device vs. cloud table agreement instrumentation | 2026-11-17 | Recent | READ WHEN RELEVANT |
| [`SYNC_PULL_PAGINATION.md`](SYNC_PULL_PAGINATION.md) | Server/client pull cursors & pagination | 2026-09-30 | Verify vs Code | READ WHEN RELEVANT |
| [`SYNC_CRASH_REPORT_POLICY.md`](SYNC_CRASH_REPORT_POLICY.md) | Crash telemetry (`logCrash`) sync behaviour | 2026-10-19 | Verify vs Code | READ WHEN RELEVANT |
| [`ADMIN_IMPERSONATION.md`](ADMIN_IMPERSONATION.md) | Super-admin store impersonation handoff (`AuthHandoffController`) | 2026-09-29 | Verify vs Code | READ WHEN RELEVANT |
| [`ADMIN_STORE_LIFECYCLE.md`](ADMIN_STORE_LIFECYCLE.md) | Super-admin Store Fleet search, details, deletion | 2026-11-09 | Verify vs Code | READ WHEN RELEVANT |
| [`STOCK_LOSS_METRIC.md`](STOCK_LOSS_METRIC.md) | Damage/write-off valuation metric (`getStockLossTotal`) | 2026-09-30 | Verify vs Code | READ WHEN RELEVANT |
| [`PRODUCT_IMAGES_DESIGN.md`](PRODUCT_IMAGES_DESIGN.md) | Product image upload, storage, and display | 2026-11-17 | Recent | READ WHEN RELEVANT |
| [`DOWNLOADS_MANIFEST.md`](DOWNLOADS_MANIFEST.md) | Installer availability/version/size manifest endpoints | 2026-09-30 | Verify vs Code | READ WHEN RELEVANT |
| [`storefront-redesign.md`](storefront-redesign.md) | Storefront redesign decisions & theme registry notes | 2026-11-24 | Recent | READ WHEN RELEVANT |
| [`STOREFRONT_REVIEW.md`](STOREFRONT_REVIEW.md) | Storefront audit findings (dated 2026-09-26) | 2026-11-24 | Point-in-time Audit | **NEVER AUTO-LOAD** |

---

## 5. Package Deep-Dive Manuals (Section-Targeted Only)

| File | Size | Rule |
|---|---|---|
| [`../client/AGENTS.md`](../client/AGENTS.md) | ~8,450 lines (~149k tok) | **NEVER read whole file.** `grep -n "^## "` and read only the matching section. |
| [`../laravel-server/AGENTS.md`](../laravel-server/AGENTS.md) | ~5,480 lines (~93k tok) | **NEVER read whole file.** `grep -n "^## "` and read only the matching section. |
| [`../web/AGENTS.md`](../web/AGENTS.md) | ~2,310 lines (~38k tok) | **NEVER read whole file.** `grep -n "^## "` and read only the matching section. |

---

## 6. Reference Logs, Specs, Plans & Binary Assets

| Path | Contents | Last Modified | Freshness Status | Context Class |
|---|---|---|---|---|
| [`KNOWN_BUGS.md`](KNOWN_BUGS.md) | Open bugs & engineering notes (~39k tok) | 2026-11-27 | Active Log (entries vary in age) | READ WHEN RELEVANT (search by ID/keyword; never read whole file) |
| [`FIXED_BUGS.md`](FIXED_BUGS.md) | Resolved bug archive (`A-*`, ~280k tok) | 2026-11-27 | Historical Archive | **NEVER AUTO-LOAD** (lookup by ID only) |
| [`CLIENT_COMMENTS.md`](CLIENT_COMMENTS.md) | Migrated rationale comments from `client/` (~136k tok) | 2026-11-18 | Reference Index (line numbers can drift) | **NEVER AUTO-LOAD** (lookup by `#anchor` only) |
| [`CLIENT_LIB_COMMENTS.md`](CLIENT_LIB_COMMENTS.md) | Migrated rationale comments from `client/lib/` (~111k tok) | 2026-11-24 | Reference Index (line numbers can drift) | **NEVER AUTO-LOAD** (lookup by `#anchor` only) |
| [`SYNC_SERVER_RATIONALE.md`](SYNC_SERVER_RATIONALE.md) | Migrated rationale comments from `SyncController` (~18k tok) | 2026-11-03 | Reference Index | **NEVER AUTO-LOAD** (lookup by symbol/section only) |
| [`BUG_REVIEW_PROMPT.md`](BUG_REVIEW_PROMPT.md) | Reusable checklist for full bug-review sweeps | 2026-09-24 | Utility Prompt | **NEVER AUTO-LOAD** |
| `superpowers/specs/` | Design specs (~24 files) | Varies | Verify vs Code (specs reflect design time) | READ WHEN RELEVANT |
| `superpowers/plans/` | Implementation plans & handoffs (~18 files) | Varies | Historical | **NEVER AUTO-LOAD** |
| `marketing/` | Customer feature copy & video plan (`README.md` + 10 pages) | 2026-09-03 / 09-28 | **Needs Refresh** (predates Oct–Nov features) | READ WHEN RELEVANT |
| `partner-sop/` | Partner SOP (`DumosRx-Partner-SOP.docx`) | 2026-11-17 | Static Binary Export | **NEVER AUTO-LOAD** |
| `storefront-redesign/` | Design PNG screenshots | Reference | Static Assets | **NEVER AUTO-LOAD** |
| `dumosrx-seed-*.md` | Manual product & PO seed fixtures | 2026-08-25 | Reference Fixtures | **NEVER AUTO-LOAD** |
| `*.pdf` | Exported client flyers & feature PDFs (3 files) | 2026-09-04 / 09-18 | **Stale Exports** (predate Oct–Nov changes) | **NEVER AUTO-LOAD** |
