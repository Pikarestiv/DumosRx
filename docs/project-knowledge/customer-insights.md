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

### CI-003 — Production live store operating multi-day stock audit during deploys
- **Date / Source:** 2026-11-27 (Nest Agidi store — Cynthia)
- **Business Type:** Pharmacy
- **Observation:** Stores run multi-day / active stock audits across live releases. Any schema migration, sync cursor change, or background `products` mutation (`StorefrontListingTrimmer`) must never discard local `stock_audit_drafts` or create sync deadlocks on `audit_sessions`.
- **Related Feature:** `client/lib/hooks/use-stock-audit-draft.ts`, `laravel-server/app/Services/Audit/AuditSessionService.php`
- **Status:** Verified safe on `dev` (`fad170fe`); ongoing operational constraint
