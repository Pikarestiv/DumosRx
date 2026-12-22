# Research Index

Lightweight index of existing research, audits, and external references. Links to canonical files rather than repeating their contents.

## Technical & Architecture Research
- **Web/PWA SQLite & IndexedDB Concurrency:** [`../DATABASE_CONCURRENCY.md`](../DATABASE_CONCURRENCY.md) — single-writer tab lock, full `sql.js` persistence lifecycle, and replacement options (Tauri uses native SQLite, not `sql.js`).
- **Local SQLite Indexing:** [`../LOCAL_DB_INDEXES.md`](../LOCAL_DB_INDEXES.md) — index inventory and query rationale for `client/lib/db/schema-migrations.ts`.
- **Implicit State Machines & Bug Verification:** [`../IMPLICIT_STATE_MACHINES.md`](../IMPLICIT_STATE_MACHINES.md) and [`../state-machines/`](../state-machines/) — 12 domain workflow maps.
- **Bug Review Methodology:** [`../../.agents/skills/bug-review/SKILL.md`](../../.agents/skills/bug-review/SKILL.md) — systematic multi-pass review protocol.

## Product & Market Research
- **Storefront UX & Security Audit (2026-09-26):** [`../STOREFRONT_REVIEW.md`](../STOREFRONT_REVIEW.md) — storefront-only audit findings and verification notes.
- **Go-To-Market & Competitive Landscape:** [`../GTM_STRATEGY.md`](../GTM_STRATEGY.md) — commercial rollout, pricing model, and market positioning.
- **Traction Snapshot (2026-11-17):** [`../TRACTION_SNAPSHOT.md`](../TRACTION_SNAPSHOT.md) — point-in-time commercial metrics (re-verify before external reuse).
- **Approved Feature Specs:** [`../superpowers/specs/`](../superpowers/specs/) — design rationale and trade-offs for shipped/approved features.
- **POS & Inventory Competitor Feature Benchmark (2026-12-01):** Evaluated QuickBooks Desktop Enterprise, Shopify POS (Sidekick), Square for Retail, Lightspeed Retail (Forecast Mode, Special Orders), Zoho Inventory (embedded/GS1 barcodes, composite items), Odoo Inventory (bins, putaway, FEFO), and Loyverse, alongside GS1 DataMatrix `(01)/(17)/(10)` and Open Food/Beauty Facts barcode lookup — shipped items recorded in [`../FEATURE_LIST.md`](../FEATURE_LIST.md) and [`decision-log.md`](decision-log.md) (`DEC-003`), remaining unbuilt ideas in [`../FEATURE_ROADMAP_SPEC.md`](../FEATURE_ROADMAP_SPEC.md).
