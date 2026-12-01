# Product Opportunities

Unapproved feature ideas, UX improvements, and competitor patterns. Brainstorming here is **not** roadmap approval—once approved, move or link the item into [`../FEATURE_ROADMAP_SPEC.md`](../FEATURE_ROADMAP_SPEC.md).

Allowed statuses: `Idea` | `To Investigate` | `Under Evaluation` | `Approved` | `In Development` | `Shipped` | `Deferred` | `Rejected`

## Opportunities

### PO-001 — Stock Audit (Cycle Count) Speed & UX Optimisation
- **Status:** `To Investigate` (raised 2026-12-01)
- **Problem:**
  1. `usePreAuditSync` hides the count sheet behind a blocking spinner for up to 60s on slow networks before the user can even browse/search.
  2. `useCloudAuditSession.initSession` sends every product (`localItems.map(toCloudItem)`) on initial `POST /app/audit-sessions` even when uncounted.
  3. Counting uses manual `EditableNumberCell` (tap/type/blur) with no hardware/camera barcode scan auto-increment, no quick "Match" / keyboard Enter-to-next-row flow, and no per-category progress breakdown.
  4. `submitStockAudit` queries `getProductStockQuantity` and `getBatchesForProduct` sequentially per adjusted item.
- **Value:** Faster shelf counting for large catalogs (e.g. Nest Agidi, new QuickBooks switchers) and better mobile usability.
- **Dependencies / Risks:** Must preserve live `baselineQty` re-read accuracy (`useAuditCounting`) and multi-till `audit_sessions` lease integrity (`docs/state-machines/07-stock-audit-and-distributed-leases.md`).

### PO-002 — Multi-Branch Staff Login Disambiguation
- **Status:** `To Investigate` (raised 2026-11-28)
- **Problem:** DB enforces `UNIQUE(store_id, username)`, multi-store devices sync all stores' `users` rows, and the till login screen only takes `username + PIN` with no store picker—causing `ambiguous_multi_store_match` collisions (`CI-002`).
- **Options to Evaluate:**
  1. Add a branch/store selector on login when `matches.length > 1` (or always on multi-store devices).
  2. Enforce unique usernames across an owner's fleet or assign one global staff account across multiple stores.
- **Dependencies:** Offline PIN login (`client/lib/context/auth-login.ts`) and staff sync (`docs/state-machines/11-staff-accounts-and-tombstones.md`).

### PO-003 — "Import Messy Catalog & Count in DumosRx" Onboarding Playbook
- **Status:** `Idea` (raised 2026-11-28)
- **Problem:** Prospects on legacy tools (e.g. QuickBooks 2013) delay switching until they finish a painful manual stock-take (`CI-001`).
- **Value:** Shortens sales cycle by turning Cycle Count into an onboarding wedge rather than a prerequisite.
- **Next Step:** Validate messaging with Pharm Ify COUTH Ada and document in `docs/GTM_STRATEGY.md` if effective.
