# Customer Insights

Verified customer feedback, operational friction, and recurring patterns. Never invent feedback or treat assumptions as confirmed requests.

## Active Insights

### CI-001 — Legacy QuickBooks users stall migration to finish stock-taking first
- **Date / Source:** 2026-11-28 (WhatsApp conversation with Pharm Ify COUTH Ada, referred by Ada at Nest Pharmacy)
- **Business Type:** Pharmacy
- **Observation:** Prospect plans to complete full physical stock-taking in QuickBooks 2013 (cracked desktop) before migrating to DumosRx so she starts with clean numbers.
- **Workaround / Friction:** Doing a full count inside legacy desktop software creates double work (count in QB -> export/import -> reconcile again) and delays onboarding.
- **Product / GTM Implication:** Importing an imperfect product list first and running Cycle Count inside DumosRx lets staff count from phones/tills while selling, updating stock, cost, and selling prices in one pass.
- **Related Feature:** `client/components/stock-batch/stock-audits.tsx`, product import (`client/components/stock-batch/import-export-actions.tsx`)
- **Status:** Open (outreach suggested)

### CI-002 — Multi-store device login fails when staff share username + PIN across branches
- **Date / Source:** 2026-11-28 (production support report)
- **Business Type:** Multi-branch store
- **Observation:** A staff member who previously logged in cleanly was blocked with `"This username and PIN match staff at more than one store on this device..."` (`client/lib/context/auth-login.ts:194`).
- **Root Cause:** `getUsersByUsernameOrEmail()` searches all synced `users` rows on the device without store scoping. Once a second branch with an identical `username` + `PIN` (e.g. default PIN or common role username) syncs onto the same device, login cannot disambiguate `store_id`.
- **Workaround:** Change either the username or PIN on one branch in **Settings → Staff**, or use a single-store-scoped device.
- **Related Feature:** `client/lib/context/auth-login.ts`, `client/lib/db/queries/auth.ts`
- **Status:** Workaround communicated; UX decision tracked in `PO-002`

### CI-003 — Store owners enter stock audit counts while staff count shelves across multiple locations
- **Date / Source:** 2026-11-27 & 2026-12-01 (Nest Agidi store — Cynthia; founder operational confirmation)
- **Business Type:** Pharmacy / Retail
- **Observation:**
  1. Full physical stock audits currently take **2–3 days per store** and run across active trading/deploys.
  2. **Who enters data:** Store owners typically oversee the audit and enter counts into the stock audit table themselves while staff physically count the shelves (so multi-staff concurrent write sessions are low priority right now).
  3. **Counting mechanics:** Scanning 10 packets one-by-one (`scan-to-+1`) is slower than counting 10 by eye and typing `10` (or stepping with `+`/`-`); barcode scanning should **jump to the product**, not auto-increment.
  4. **Multi-location reality:** A single product frequently sits in **2–3 physical places** in the same store (e.g., front shelf, dispensary, back store room).
- **Related Feature:** `client/components/stock-batch/stock-audits.tsx`, `client/lib/hooks/use-stock-audit-draft.ts`, `laravel-server/app/Services/Audit/AuditSessionService.php`
- **Status:** Confirmed; driving `DEC-003` and `PO-001` implementation

### CI-004 — Owners want a stock ceiling and a ready-to-send order list, not only a low-stock warning
- **Date / Source:** 2027-01-02 (Nest Pharmacy — Cynthia, feature request)
- **Business Type:** Pharmacy
- **Observation:** A restock point alone does not warn an owner who has over-bought, and the low stock report did not say how many to order, so the order list to hand a supplier was worked out by hand.
- **Related Feature:** `products.max_stock_level`, the over-stock row in Needs attention, Suggested Order Qty on the Low stock & reorder report (`docs/SYSTEM_FEATURES_DOCUMENTATION.md`).
- **Status:** Shipped 2027-01-02 (version 1 ignores open purchase orders; follow-ups in `docs/FEATURE_ROADMAP_SPEC.md`)
