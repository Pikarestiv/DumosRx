# Product Opportunities

Unapproved feature ideas, UX improvements, and competitor patterns. Brainstorming here is **not** roadmap approval—once approved, move or link the item into [`../FEATURE_ROADMAP_SPEC.md`](../FEATURE_ROADMAP_SPEC.md).

Allowed statuses: `Idea` | `To Investigate` | `Under Evaluation` | `Approved` | `In Development` | `Shipped` | `Deferred` | `Rejected`

## Opportunities

### PO-001 — Stock Audit (Cycle Count) Speed & UX Optimisation
- **Status:** `In Development` (approved 2026-12-01; see `DEC-003`)
- **Approved Scope:**
  1. Open cached stock immediately while syncing in background, surfacing sync status + post-sync summary of *if and what changed*.
  2. Optional **Blind Count** mode toggle.
  3. **Scan-to-Jump** (USB/Bluetooth wedge + camera barcode locates product; no scan-to-`+1`) + POS-style **`+` / `-` steppers** on `Counted Qty`.
  4. **Multi-location support** (comma-separated `products.location` + distinct `stock_batches.location` values) with a Location filter pill.
  5. **Pencil modal triggers** on `Cost Price` (opens batch cost breakdown/edit modal in place) and `Selling Price` (opens edit product modal in place), removing wide inline price-edit/diff columns.
- **Deferred Sub-Items:** Multi-staff concurrent audit writing (`Deferred` per `CI-003` — owners enter counts while staff count shelves).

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

### PO-004 — Optional Product MRZ / GS1 DataMatrix & Barcode Prefill
- **Status:** `Approved` (optional convenience prefill, 2026-12-01)
- **Scope:** Parse GS1 DataMatrix `(01)` GTIN + `(17)` Expiry + `(10)` Batch/Lot offline and optionally look up barcode metadata (local cross-store / Open Food & Beauty Facts when online), **prefilling fields only when found** without blocking manual entry.

### PO-005 — Approved Retail & Pharmacy Intelligence Suite
- **Status:** `Approved` (2026-12-01; see `DEC-003` & [`../FEATURE_ROADMAP_SPEC.md`](../FEATURE_ROADMAP_SPEC.md))
- **Approved Items:**
  1. **Dead Stock (`30/60/90d`) & Will-Expire-Before-Sold** capital exposure report.
  2. **Inline PO Supplier Price History** (`"Last bought at ₦X from Supplier A (vs ₦Y from B)"`).
  3. **Instant Drug Recall / Batch-to-Customer Traceability** (`sale_item_batches` lookup).
  4. **Lightweight Multi-Branch PO Rebalance Cue** -> 1-click Stock Transfer.
  5. **Customer-Linked `Requested Products` (Special Orders)** -> arrival prompt on PO receiving.
- **Remaining Unapproved Idea:** Weight-embedded EAN-13 scale barcode parsing (`20`–`29` prefixes) for supermarkets (`Idea`).

### PO-006 — Role- & Plan-Aware "Did You Know?" Tips + Optional Saturday Digest Email
- **Status:** In-app card `Approved`; Saturday email `Idea` (raised 2026-12-01)
- **In-App Card (`Approved`):** Rotating `"Did you know?"` feature discovery card filtered strictly by the viewer's role permissions (never advertise features a staff role cannot access), and badged with plan availability (`"Available on Pro & Enterprise"` / `"Enterprise"`) when gated by subscription tier.
- **Saturday Feature-Tip Email (`Idea`):** Occasional Saturday email highlighting underused features tailored to store owners (`Idea` — thinking out loud, not yet scheduled for build).
