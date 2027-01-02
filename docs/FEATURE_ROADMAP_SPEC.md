# DumosRx Feature Roadmap & Implementation Spec

This document is the single home for everything we still **want to build**—both approved roadmap items and unapproved feature ideas (`Idea`, `To Investigate`, `Deferred`)—sorted by implementation difficulty (easiest first). The goal is to shift DumosRx from a "passive record-keeper" to an "active intelligence system."

Completed work does not belong here. When an item ships, remove it (or, if only part of it shipped, cut it down to the part still open, phrased as remaining work) and describe what the product now does in `docs/FEATURE_LIST.md` and `docs/SYSTEM_FEATURES_DOCUMENTATION.md`. Implementation notes and gotchas go in the relevant package's `AGENTS.md`, and bugs go in `docs/KNOWN_BUGS.md`.

---

## 🛡️ Architectural Rules & Safety Constraints

- **Navigation Principle:** All features must exist in exactly ONE primary entry point (no duplicates across tabs).
- **AI System Rule:** AI is NOT allowed to directly mutate state. All actions must go through a generated "intent → confirmation → execution" pipeline.
- **WhatsApp Architecture Rule:** WhatsApp must operate on read-only queries (safe) or queued write actions (confirmed in-app or via admin approval).
- **Internal Observability Requirement:** All systems must log user actions, system failures, sync events, and AI decisions. Critical for debugging offline-first sync issues and AI auditing.

---

## 🧭 Recommended next, from the 2026-10-18 sync architecture review

The review concluded the sync engine should **not** be rewritten: every defect the October audit found (A-271 → A-290 in `docs/FIXED_BUGS.md`) was local to a sound design. Still open from what it recommended:

1. **A two-device simulation harness**, asserting the three properties nothing tests end to end today: eventual agreement between two devices and the cloud, ledger consistency (a batch's quantity equals the sum of its movements on both sides), and no lost edit without a trace. The per-table agreement digest already computes the oracle; what is missing is a test that drives two clients against one server.
2. **Derived-quantity Stage 3 (retirement)** (`docs/superpowers/specs/2026-10-10-derived-stock-quantity-design.md`; Stages 0–2 have shipped): delete `deferred-stock-deltas.ts`, `_pending_stock_deltas` and the per-page drain, and demote `healStockIntegrity()` from repair to assertion. Stage 4 is optional and waits on field data. Soft-deleting `stock_movements`/`stock_batches` (A-283) depends on this design.

---

## 🟢 Quick Wins (hours – ~1 day)

### Record the guide videos

- **Current state:** the in-app Help & Support hub and the `dumosrx.com/guides` pages exist, and every guide carries a video placeholder (`web/lib/guides/`).
- **Remaining:** record the screen recordings and swap them in for the placeholders. This is authoring work, not engineering.

### PostHog Integration

- **Description:** Add PostHog (funnel analytics, session replays) alongside the live Sentry crash reporting.
- **Cost:** Free tier: 1M events/mo.
- **Effort:** ~half a day.

### Saturday Feature-Tip Email *(Idea)*

- **Current state:** The in-app role- and plan-aware `"Did you know?"` feature discovery card is shipped.
- **Remaining idea:** Occasional Saturday email highlighting underused features tailored to store owners (not yet scheduled for build).

---

## 🟡 Small (1–3 days)

### Payment Restriction (Deferred 2026-08-14)

- **Current state:** "Require Payment Destination Account" (`payment-settings-card.tsx`) only makes cashiers pick which bank/till account a payment landed in. Nothing restricts *which payment methods* are allowed, by whom, or above what amount.
- **Action:** If wanted, add a payment-method restriction layer (e.g. disable cash above ₦X, restrict certain methods to certain roles) as a separate setting from the destination-account toggle.
- **Effort:** ~1–2 days: new setting + enforcement at checkout, no new subsystem.

### Pricing groups / bulk-vs-unit pricing (Deferred 2026-08-14)

- **Current state:** bulk-unit conversion (`units_per_bulk`/`bulkUnit`) exists only in procurement. There is no way to sell a bulk unit at a different price than the base unit.
- **Source:** Flagged by Cynthia: selling e.g. a carton at a different per-unit price than a single piece.
- **Action:** Add a bulk selling price field alongside the unit selling price, and surface bulk-vs-unit as a line-item choice at checkout.
- **Effort:** ~2–3 days: schema + POS/checkout logic change on a core sale-item path.

### Pending-sync logout warning still counts the login's own audit row

- **Current state:** `getSyncQueueCount()` (`client/lib/db/queries/setup.ts`) already excludes automatic crash-report rows (`CRASH_REPORT_QUEUE_ROW_SQL`, see `docs/SYNC_CRASH_REPORT_POLICY.md`). It still counts every `audit_logs` row, and `logAction()` (`client/lib/db/core.ts`) queues one for every audit event including `LOGIN`, so the logout warning (`useAccountActions`) fires on a queue whose only content is the audit trail of the login that just happened.
- **Action:** extend the same filtering to low-value `audit_logs` actions (`LOGIN`/`LOGOUT`), or restrict the count to business-critical tables, and verify that real pending business data still warns. A best-effort sync attempt on logout can sit on top but does not replace the filter.
- **Effort:** ~half a day.

### "Import Messy Catalog & Count in DumosRx" Onboarding Playbook *(Idea, raised 2026-11-28)*

- **Problem:** Prospects on legacy tools (e.g. QuickBooks 2013) delay switching until they finish a painful manual stock-take (`CI-001`).
- **Value:** Shortens sales cycle by turning Cycle Count into an onboarding wedge rather than a prerequisite.
- **Next Step:** Validate messaging with Pharm Ify COUTH Ada and document in `docs/GTM_STRATEGY.md` if effective.

### Weight-Embedded EAN-13 Scale Barcode Parsing *(Idea)*

- **Idea:** Parse weight-embedded EAN-13 scale barcodes (`20`–`29` prefixes) for supermarkets and delis at POS checkout.

### "Stock looks wrong" flag for cashiers on tracked items *(Idea, raised 2026-12-10)*

- **Problem:** A cashier who finds the shelf empty while the app shows stock has no good move now that the Sold out toggle is limited to untracked items.
- **Idea:** A `"Stock looks wrong"` action on a tracked item's POS card (`process_sales`) that records who flagged it and what they saw, notifies a manager, and leaves the item sellable until a manager resolves it with a stock adjustment or cycle count.
- **Open questions:** Whether to keep the item sellable or block it until resolved, how it reaches the owner (Action Center card, notification, both), and whether it feeds the stock-loss metric (`docs/STOCK_LOSS_METRIC.md`).

### Store setting for selling past an expiry date: block, or warn and approve *(Idea, raised 2026-12-30)*

- **Problem:** A batch is sellable through its stored expiry date and blocked from the next local day (A-574, DEC-090). Medicines must stay a hard block, but some general-retail products carry a best-before date and stay usable after it, so a blanket block is too strict for those stores.
- **Idea:** One store setting, `expired_sale_policy`, with two values. `block` refuses the sale after the date (today's behaviour). `approve` warns at the POS and lets an owner or admin approve the sale with their PIN, using the same PIN pattern as the store-switch guard, and writes an audit row naming the batch, the approver and the cashier. Default by store type: pharmacy-like stores `block`, general retail `approve`. Existing stores keep `block`.
- **Why not three expiry types:** a per-batch expiry/use-by/best-before field means many more changes (batch forms, import, receiving, reports). A store-level policy is the smallest version; its limit is that one store can't treat medicines and best-before goods differently.
- **Open questions:** Where the setting lives (a new synced `stores` column needs the migration, `client/lib/db/schema.ts`, sync push/pull and an old-client compatibility plan per AGENTS.md section 11), whether expired batches stay out of the batch picker and FEFO by default, how the approval works offline, and whether the Daily close or a report should list sales made on approval.
- **Not decided:** Month-only imports stay stored as the 1st of the month on purpose (DEC-090). This idea does not change that.

### Maximum stock follow-ups *(Idea, raised 2027-01-02)*

- **Shipped:** per-product `max_stock_level`, the over-stock alert and the Suggested Order Qty on the Low stock & reorder report (see `docs/SYSTEM_FEATURES_DOCUMENTATION.md`).
- **Open:** subtract stock already on open purchase orders from the suggested quantity; a bulk "set maximum for all" (for example a multiple of the restock point); turning the reorder list straight into a draft purchase order.

---

## 🟠 Medium (3–5 days)

### Admin Overview and Trends redesign *(Designs ready, not started, raised 2026-12-29)*

- **Design files:** `refs/UI-UX-focused-redesigns/dumosrx-overview-and-trends/` (`BUILD-NOTES.md`, Overview in four states, Trends for 30 days, 6 months, 12 months and first weeks, desktop and mobile).
- **Scope:** store status rules, "Needs you", the four numbers, the stores table, the app panel and the Trends charts, per the build notes. The shared status layer from the Stores and Users work should drive it.
- **Next step:** plan it (tracked in `action-register.md` as ACT-054).

### Service Images

- **Current state:** product images shipped 2026-11-14 (`docs/PRODUCT_IMAGES_DESIGN.md`): one image per product in the catalog, POS tiles and storefront cards, stored in Cloudflare R2.
- **Remaining:** service images (`services.image_key` with the same presign/confirm/delete shape under `/app/services/{id}/image`), images on receipts and the customer display, and a "Download all images for offline" action for tills that must work offline from first launch.
- **Effort:** ~1–2 days.

### Product images: offline-first pending upload (follow-up to the product images PR)

- **Description:** Let a till attach a product photo while offline, including to a product created offline, and have it upload and relink itself once the device is online and the product has synced.
- **Today:** Upload, replace and remove are online-only, and an upload needs the product to exist on the server, so a product created offline cannot take a photo until it has synced (the panel says it has not finished syncing).
- **Shape:**
  - Keep the compressed image (at most 120KB) on the device, in IndexedDB beside the local database, and render it from there straight away.
  - A pending-upload queue (one entry per product; a new pick replaces the pending one; deleting the product clears it) uploads when online and the product has synced, then writes the returned `image_key` locally and drops the local copy.
  - Reuse the existing compress, presign, PUT and confirm path; failures retry with backoff and surface a "photo not uploaded yet" marker rather than blocking the sale or the product save.
- **Constraints:** `image_key` stays server-owned (never pushed by sync); the pending blob is never synced between devices, so other tills see the photo only after the upload lands; cap pending storage and show the device's pending count.
- **Effort:** ~2 days. Build after the R2 bucket pipeline has been verified on dev.

### Migration from other systems: what the product import does not cover yet

- **Current state:** Inventory's product import reads CSV and XLSX (every sheet of a workbook), auto-maps columns from known QuickBooks POS, Moniebook and DumosRx headers, lets the user confirm or correct the mapping (`import-mapping-dialog.tsx`), and warns about in-file duplicates. The old QuickBooks `.IIF` importer no longer exists.
- **Remaining:**
  - Legacy `.xls` files are refused with a "save it as .xlsx" message (`client/lib/utils/spreadsheet-io.ts`); QuickBooks 2013 exports `.xls`.
  - Only products import. Customers (with balances), suppliers and opening debts from the old system have no import path.
  - No migration report after an import (what was created, skipped, merged).
  - Confirm the whole path end to end against a real exported file from the client's QuickBooks and Moniebook stores; this was originally flagged as blocking her second store's move off Moniebook.
- **Effort:** ~3–5 days.

### AI Assistant: LLM phase (Phase 2+)

Phase 1, the offline intent router, has shipped (`client/AGENTS.md`, "In-app Assistant"). Always run `intentRouterBrain` locally first (~1 ms, offline-safe, zero quota).

- **Phase 2A — Online Function-Calling Fallback (`PO-010`, added 2026-12-06):** When `intentRouterBrain` returns `none` or `ambiguous` and the device is online, proxy `{ utterance, tool_schema }` through `laravel-server/` to a **Hugging Face function-calling model** (strictly returning `{ tool, args }` in `TOOL_REGISTRY`—no raw inventory, sales, customer names, or prescriptions sent), then execute locally through `authorizeToolCall()` against SQLite. Give the remote call a short timeout (~2–3s) so cold starts or 429s cleanly fall back to the local reply, and keep the server-side provider behind one adapter so Gemini/other providers can be swapped in without touching the client.
- **Phase 2B — Full LLM & AI Reorder Forecasting:** For open-ended questions and **AI Reorder Forecasting**, implement a second `AssistantBrain` behind the existing interface, reusing `AssistantTool` definitions in `client/lib/assistant/tools/` and falling back to the offline router when offline.

> **Architecture Decision (for the LLM phase): Use third-party LLM APIs, server-proxied (Hugging Face for function-calling fallback; Gemini/swappable adapter for full LLM phase).**

**Why NOT embed a local model:**

| Approach | Bundle Size Added | Works Offline | Quality | Monthly Cost |
| --- | --- | --- | --- | --- |
| Local model (llama.cpp/Ollama) | +2–8 GB | ✅ | Medium | Free |
| VPS-hosted LLM (self-hosted Ollama) | None | ❌ | Medium | ~$20–50/mo |
| **Third-party API (Gemini/GPT)** | **None** | **❌ (online-only)** | **Best** | **~$0–5/mo at low volume** |

**Chosen approach: Server-Proxied Gemini API**

- The client sends requests to a new Laravel endpoint (e.g. `POST /api/v1/ai/query`)
- The Laravel server calls the **Google Gemini API** and returns a structured response
- The API key is stored securely server-side (never exposed to the client)
- The LLM answers are clearly **online-only** (same as sync, backups, broadcasts: acceptable)

**Recommended Model: Google Gemini 1.5 Flash** (re-check current models and pricing before building)

- Extremely fast response times
- Structured JSON output support (required for action cards)
- **Free tier:** 15 requests/minute, 1 million tokens/day, 1,500 requests/day: enough for early-stage usage
- **Paid tier:** $0.075 per 1M input tokens, $0.30 per 1M output tokens: effectively cents per query

**Setup Requirements:**

1. Google AI Studio account → generate Gemini API key
2. Add `GEMINI_API_KEY` to Laravel `.env`
3. Install `google/generative-ai` PHP package (or use plain HTTP client)
4. Build `AiController` with `query`, `command`, and `action` endpoints
5. Add the LLM brain to the existing assistant panel (structured card output, not chat paragraphs). This must include **AI Reorder Forecasting** (e.g., analyzing sales velocity to predict when an item will run out and suggesting a purchase order).
6. Apply `throttle:20,1` middleware to AI routes to prevent abuse

**Cost Summary:**

- Development: ~3–5 days
- Running cost at 500 queries/day: **effectively $0** (within free tier)
- Running cost at 10,000 queries/day: ~**$1.50–3/month**

### Prepaid / Amortized Expense Recognition: Tier 2 (full accrual)

- **Current state:** Tier 1 smooths a prepaid expense across `covers_months` at read time; everywhere Net Profit is computed shows the smoothed figure.
- **Remaining:** a proper `prepaid_expenses` recognition ledger with real monthly rows generated automatically, so cash-flow reports can diverge correctly from smoothed P&L.
- **Revisit if:** there's demand for accountant-facing exports or a genuine cash-flow-vs-accrual distinction.
- **Effort:** ~3–5 days (new ledger table + migration + query rewrites).

### Online store: owner-chosen featured products (postponed 2026-11-14)

- **Current state:** the storefront home page's eight featured products are the store's best sellers, ranked automatically (`StorefrontCatalogService::getLandingProducts()`, refreshed nightly by `storefront:refresh-featured`). An owner cannot pin or hide a product from that row.
- **What to build:** a per-product "featured" flag (synced `products` column, client toggle) that pins flagged products ahead of the ranked best sellers. Postponed by the owner when the best-seller ranking shipped.

### Online store: real-time offline-POS stock guard on the last unit

- **Current state:** `StorefrontCheckoutService::availableQuantity()` already checks synced `stock_batches.quantity` minus pending `online_order_items` inside `Store::lockForUpdate()` (and auto-refunds unfulfillable Paystack payments via `refundUnfulfillableCheckout()`), stopping two *online* buyers from claiming the last synced unit. However, offline POS sales made on a till since its last sync are not subtracted until synced, so an online checkout can still claim a unit already sold offline at the counter.
- **Remaining:** A scoped design pass if offline-vs-online last-unit overselling becomes a real operational complaint (inherently constrained by offline-first sync latency).

### Online store: order progress statuses, then re-link Track Order and Prescription Upload

- **Current state:** a store can only move an online order from pending straight to fulfilled or cancelled. `/store/[slug]/track` and `/store/[slug]/prescription` work but are not linked from any storefront page, because there is no in-between progress to show.
- **Action:** add intermediate statuses (e.g. confirmed, ready for pickup, out for delivery) that a store can set from the POS online-orders screen, then link both pages again.

### Put Cloudflare in front of the API and the app (planned 2026-11-20, not urgent)

- **Why:** a stable edge certificate, caching for the static client, and rate-limit rules the owner controls in front of the shared server.
- **Not a fix for the 2026-11-20 block:** Namecheap said that block came from failed logins against services on the hosting account, which a web proxy does not cover (FTP, SSH, mail and cPanel logins go straight to the server). For web traffic the host would also see Cloudflare's addresses instead of the callers' and can block those. Plan it, never do it during an incident.
- **Prerequisites:** whitelist Cloudflare's published ranges at the host; make Laravel read the real client IP (trusted proxies, `CF-Connecting-IP`) so throttling, the audit log and device records keep the right address; keep the FTP deploy and the schema health check working; test long sync requests against Cloudflare's timeout; move the dev subdomains first.

---

### Product images: preview or adjust the square crop before upload (logged 2026-12-02)

- **Current state:** gallery uploads are centre-cropped to a square and shrunk to 512px with no preview; the camera path captures a square directly.
- **What to build:** first a "Use this / Choose another" preview of the cropped square after picking a file; a drag-and-zoom cropper only if cut-off products become a real complaint.
- **Why it is not urgent:** the automatic crop is fast, and a full cropper slows owners adding many products.
- **Effort:** ~half a day for the preview step; ~2-3 days for a full cropper with touch support. Idea only.

### Select mode with batch actions in the catalog and services list (logged 2026-12-02)

- **Current state:** the `Product actions` menu applies to the whole catalog (or the filtered rows); there is no way to pick specific rows.
- **What to build:** a select mode with a checkbox on every row and a batch action bar (list on the online store, remove from it, delete, later change category and print labels), products first, then services.
- **Why it is deferred:** the bulk online-store action applying to all products covers the main need for now.
- **Open questions:** selection across pages; delete safeguards for products with stock or sales history; the online listing cap and `show_online` rules; Enterprise-only services listing; mobile long-press and a bottom action bar.
- **Effort:** ~1 week with a design pass first. Idea only.

### Product images: on-demand lookup/generation & R2-linked catalog suggestions (logged 2026-12-06)

- **Current state:** stores upload or capture product photos manually; `client/lib/constants/suggestions.ts` initializes product metadata with no image.
- **What to build:**
  - Link suggested products in `suggestions.ts` (names/metadata only in the client bundle) to shared curated images hosted on Cloudflare R2 (`ProductImageService`) so picking a suggestion initializes a photo automatically.
  - Add a per-product on-demand image action: real candidate lookup (Open Food/Beauty Facts, stock APIs, or image search APIs—not raw HF text-to-image for regulated pharmacy packs) with owner preview-before-save, plus optional HF image generation for unbranded restaurant/custom items. Hold off on catalog-wide batch auto-fill for now.
- **Effort:** ~3–5 days (excluding R2 image curation). Idea only.

### Restaurant Menu Items — Phase 2 (Size Picker) (updated 2026-12-26)

- **Shipped (Phases 1A & 1B):** `restaurant` store type, untracked menu items (`track_stock = 0`), POS Sold-out toggle (`is_available`), `variant_group` size-group slot sharing, `sale_items.product_name` snapshot, unknown-profit handling (`DEC-010`), plus Phase 1B linked add-ons (`product_addons` sync, `is_addon` activation & standalone refusal, POS/storefront add-on pickers with `per_unit_quantity`, `parent_line_id` nesting, `return_items.sale_item_id` paired partial returns & cumulative refund caps, `DEC-011`).
- **Remaining to build:**
  - **Phase 2 (Size Picker):** the storefront menu shipped 2026-12-26 (one card per size group with size chips and a size-aware picker; `docs/superpowers/specs/2026-12-26-storefront-size-group-cards-design.md`). The home page's products followed on 2026-12-28 (one card per dish, counted by dish). Still to build: the POS size picker.

### Multi-Branch Staff Login Disambiguation *(To Investigate, raised 2026-11-28)*

- **Problem:** DB enforces `UNIQUE(store_id, username)`, multi-store devices sync all stores' `users` rows, and the till login screen only takes `username + PIN` with no store picker—causing `ambiguous_multi_store_match` collisions (`CI-002`).
- **Options to Evaluate:**
  1. Add a branch/store selector on login when `matches.length > 1` (or always on multi-store devices).
  2. Enforce unique usernames across an owner's fleet or assign one global staff account across multiple stores.
- **Dependencies:** Offline PIN login (`client/lib/context/auth-login.ts`) and staff sync (`docs/state-machines/11-staff-accounts-and-tombstones.md`).

### Sync activity follow-ups *(To Investigate, raised 2026-12-23)*

- **Shipped 2026-12-23:** the Sync activity design (`refs/UI-UX-focused-redesigns/DumosRx-sync-activity/`, see `docs/FEATURE_LIST.md`). Not built yet:
  1. **Other devices' stuck changes for the owner.** `DeviceQueueReport` already reaches the server; show "Counter 2 · 14 unsent · last seen 3 days ago" on the Branches and Security > Devices rows.
  2. **"Put them back on this device"** for a refused delete (A-483): restore the cloud's copy and drop the refused queue row in one transaction, after checking for local edits made since. Proposed, not built; the server-side soft delete in A-483 is the better fix.
  3. **Discard, if support ever needs it:** never for sales, payments or stock; revert the local record to the cloud's version in the same transaction; owner only; written to the activity log. Today only the super-admin `abandon` command exists, for telemetry tables.
  4. **Unpark after an app update.** Parked refusals resend when the record changes or on a manual Sync now, not yet automatically after an update.
  5. **A countdown for "We can't reach DumosRx".** The whole-sync retry has no stored next-attempt time, so the sentence says "on the next try".
  6. **Fix buttons that open the record** ("Open product" for a duplicate barcode). None of the reasons that stay in the queue today points at a record the user can edit; the drop-and-toast reasons (`email_in_use`, `draft_locked`, …) leave the queue at once.
  7. **Restore confirm with a count.** Restore says unsynced changes are lost but not how many; Re-download everything and sign-out already keep or count them.

### Admin Maintenance Mode: pause all till-to-cloud communication *(Idea, raised 2026-12-22, widened 2027-01-02)*

- **Status:** not built. The admin Maintenance tab (`AdminMaintenanceController`) only runs migrations, syncs roles and permissions and runs backups; nothing pauses tills. Store suspension and plan gates refuse one store's sync, not the platform's.
- **Problem:** When migrating infrastructure (for example, moving `laravel-server` and MySQL to a VPS) or doing server maintenance, active tills keep calling the API, risking partial writes during a DB cutover, noisy errors and retry exhaustion in `_sync_queue`. It is not only sync: the till also talks to the cloud for sign-in and session refresh, till sessions and PIN reset, licence and subscription status, billing, announcements and alerts, crash and client-error telemetry, feedback, online orders and storefront settings, inventory-unit lookup and conflicts, product-image config, dashboard and widget stats, peer freshness, counts and quantity reconciliation.
- **Idea:** A super-admin **Maintenance Mode** that stops every till-to-cloud call while POS keeps running in pseudo-offline mode: sales, stock and edits keep writing to local SQLite and queue in `_sync_queue` until the new server is live, then resume cleanly.
- **Shape to evaluate:** one gate in the client API layer (`lib/api/base-client.ts`, `retry-on-network-error.ts`) so no caller can bypass it, with the three kinds of call handled on purpose: sync and telemetry pause silently without burning retry counts, cloud-only actions (checkout, online orders, PIN reset, billing) say plainly that they are unavailable (DEC-026: never complete them locally and queue them), and sign-in and token refresh use a grace window so a till that was signed in before the pause stays usable.
- **Open questions:** How tills learn of the pause *before* the server goes away, since the flag cannot live on the server being moved (a structured `503` with `Retry-After` for tills that still reach it, plus a static flag on edge storage such as R2 or Cloudflare that survives the cutover, or a DNS record). How `LicenseGuard` behaves, because it must not lock tills or trip anti-backdating while the cloud is unreachable (never alter its logic without explicit instruction). How long tokens and the offline grace last, a calm banner for staff, what `web/` admin and the storefront show, and how resumption staggers so every till does not push at once (see the sync timing log and the audit-log pull fix, A-578, before a mass re-pull).

### Global products catalog: phase 2+ *(Idea, raised 2026-12-24)*

Phase 1 (internal, Super Admin only, read-only against stores) is built on `feat/global-products-catalog`; see `docs/superpowers/specs/2026-12-23-global-products-catalog-design.md`. Nothing below is built.

- **Review queue for low-confidence matches** *(Idea)*: the Possible matches tab is a read-only start (Same/Different only); a queue with ordering, bulk actions and keyboard shortcuts would replace it.
- **Decision history and undo list** *(Idea)*: the revert API exists but there is no list endpoint, so undo is only the toast and the Unarchive/Undo merge banners.
- **Sources and connectors** *(To Investigate)*: Open Food Facts, UPCitemdb, GS1. Needs the licence of each source checked first.
- **Publishing to clients** *(Deferred until ACT-015 and ACT-016)*: extend the versioned `nafdac_catalog` download; keep the bundled `client/lib/constants/suggestions.ts` fallback; add columns, never repurpose.
- **Paid access, API or external export** *(Deferred until ACT-015 and ACT-016)*: only after data-use rights for store-derived and NAFDAC data are confirmed; the internal Super Admin export shipped (DEC-057).
- **Server-sourced category and form options** *(Idea)*: the edit dialog lists are hard-coded (A-488).
- **Rebuild without a half-matched catalog** *(Idea)*: clear only matches of removed observations and observations on a `different` decision side, overwrite the rest in place, so a rebuild never leaves the whole catalog half-matched (needs the existing equivalence guards; A-489).
- **Looser retail matching rule** *(Idea)*: group retail items after dropping pack sizes and size codes from names; the exact-name rule would group 0 on today's local data (DEC-053, ACT-026).
- **Catalog enrichment (coverage)** *(Idea)*: raise the share of families with category, barcode and NAFDAC number from sources checked for licence first.
- **Local log redaction** *(Idea)*: Sentry is redacted globally; redact SQL bindings in local log files for catalog exceptions outside catch sites (A-492, ACT-028).
- **Import undo from the UI** *(Idea)*: `catalog:import undo` is CLI only.
- **Run history page** *(Idea)*: the panel shows only the last run per action.
- **Refuse a panel start during a CLI or scheduled run** *(To Investigate)*: today the skip is one-way (the commands skip while a panel run is active, not the reverse).
- **Parse pack sizes into variants from names** *(Idea)*: name hints read pack sizes but variants are still created from stored pack size only.
- **Unit-equivalence reconciliation** *(Idea)*: treat `0.5g` and `500mg` (and `ug`/`mcg`) as equal in matching; today admins merge.
- **Cost, stock and supplier aggregates** *(Idea)*: only if ever wanted; needs a new decision, DEC-050 excludes them.
- **Price history and trend** *(Idea)*: only the current selling price is stored per observation.
- **Masking policy for publishing and paid access** *(Idea)*: the Super Admin export chooses its masking per export (DEC-057); any future publish, API or paid artifact must still choose its own (ACT-025, ACT-031).
- **First-pass auto families as candidates in the same pass** *(Idea)*: observations matched earlier in a pass never see families created later in it (KNOWN_BUGS A-490).
- **Indexed `owner_id` on `catalog_decisions`** *(Idea)*: override/undo lookups scan JSON paths today.

## 🔴 Large (1+ week)

### Register configurations: real cash-session management (Deferred 2026-08-14)

- **Current state:** No cash-drawer/session concept exists. The dashboard's "End of Day" quick action opens Daily Close (`daily-close-report.tsx`), a **read-only report**: no opening float, no cash-count input, no discrepancy tracking, no session lock/unlock.
- **Action:** Decide whether real register-session management (open register with a starting float, log cash in/out during the shift, close with a counted-vs-expected reconciliation) is worth building, or whether the reporting-only version is intentional for this market.
- **Effort:** ~1 week+: new session state machine, cash-count UI, discrepancy reporting, and offline-sync implications (register sessions need to reconcile like everything else in the sync engine).
- **Design reference (2026-12-15):** the first revision of `refs/UI-UX-focused-redesigns/Reports-redesign-150126-155851/` had recorded-close designs (owner day closes with counted cash and reopen, a staff close-today flow with counting by note, transfer and POS-slip checks and a note when off, and staff past closes). Revision 2 removed them as out of scope; it keeps Daily Close read-only (`02-daily-close-owner`, `04-daily-close-staff`). The recorded close stays deferred until the open questions in `docs/project-knowledge/action-register.md` (ACT-010) are answered; the first-revision designs are in git history.
- **Backend needed:** a synced `till_closes` table (store, device, user, business day, opening float, expected cash, counted cash, per-denomination counts, check flags, note, closed_at, reopened_by/at) in `client/lib/db/schema.ts`, a Laravel migration and sync push/pull, plus a permission for reopen. Old clients must tolerate the table not existing.

### Controlled drugs register (logged 2026-12-15)

- **Current state:** `products.is_controlled` exists and sales, sale lines and stock movements are stored, but that is not enough for a register a regulator would accept.
- **Missing data:** for each issue, the patient's name and address, the prescriber's name, address and registration number, and the prescription reference (a sale's `prescription_id` is optional, `prescriptions` has `patient_name` and `doctor_name`/`doctor_license` but no addresses, and nothing forces a controlled product through a prescription); for each receipt, the supplier and invoice reference on the movement itself; a running balance per drug and form that cannot be edited or deleted after entry (today rows can be updated and soft-deleted, and stock is corrected by adjustments).
- **Action:** confirm the NAFDAC/PCN register format with a pharmacist customer, then add the missing fields and an append-only register table. Until then, the Reports list does not show a controlled drugs register.

### Staff who work in more than one store (logged 2026-11-19)

- **Current state:** a staff account belongs to exactly one store. The link is the single `users.store_id` column (`User::employerStore()` is a plain `belongsTo`), and the local `users` table is `UNIQUE(store_id, username)`. Owners can own several stores because ownership lives on the store (`stores.user_id`), which is why an owner can switch stores and a staff member, including an admin-role one, cannot. The only workaround today is a separate staff account per store with a different email or username.
- **What to build:** a staff-membership pivot (for example `store_staff`: user, store, role) so one person can hold a different role in each store, with `users.store_id` kept as their home store so shipped tills and the existing tenant resolution keep working (`.agents/AGENTS.md` §11). The server should accept an acting-store header for staff only when the pivot lists that store, as it already refuses an unverified `X-Store-Id` for owners. Then follow it through the sync scoping, the till's login user list, per-store permissions, the staff screens and the local schema (`npm run test:schema`).
- **Why it is large and sensitive:** it widens who can read each store's data. Tenant resolution (`ScopesToTenant`, `SyncOwnershipResolver`), sync pulls, the license check and the till login all assume one store per staff user today. Start with a read-only scoping pass that lists every place that reads `users.store_id` before any code is written.
- **Open questions:** one login across stores or linked per-store accounts; whether a person can have a different role per store; how a till (a device tied to a store) lets a multi-store staff member in; whether the staff-count or plan limits count a person once or once per store. Not verified: the staff-creation controller and the till login code were not read when this was logged.
- **Effort:** ~1 week+, with a security review.

### Owner accounts: sync every owned store on one till (logged 2026-12-01)

- **Current state:** a till syncs one store at a time. Pull windows are per store and each round sends one `X-Store-Id`, so when an owner switches a till to a sibling store and back, an interrupted pull can strand that store's movements without their batches (`A-434`).
- **What to build:** an opt-in, owner-account-only "sync all my stores" that completes each owned store's pull in turn, with staff tills kept single-store.
- **Cheaper first step:** resume an interrupted store's pull when it next becomes active, and pull `stock_batches` before `stock_movements` in a round. Not yet checked against the pull ordering.
- **Why it is not urgent:** `A-434` already stops the stranded rows from counting, reporting or rewinding; operationally, owners should use a store's own till for that store.
- **Open questions:** storage and first-sync cost on weak devices; whether the shared host copes with the extra pulls; how it interacts with per-store licensing and plan limits.
- **Effort:** ~3-5 days for the resume-on-switch step; ~1 week+ for full multi-store sync. Idea only.

### WhatsApp Integration System

> **Use Meta WhatsApp Cloud API directly (no middleman BSP needed).**

**Cost Breakdown (Nigeria-specific):**

| Conversation Type | First 1,000/month | After Free Tier |
| --- | --- | --- |
| User-initiated (service) | Free | ~$0.021/conversation |
| Business-initiated (utility/alerts) | Free | ~$0.034/conversation |
| Business-initiated (marketing) | Free | ~$0.042/conversation |

> A "conversation" = a 24-hour messaging window, not per-message. At typical store usage (alerts, stock queries), most interactions fall in the free tier for months.

**Estimated Monthly Cost at Scale:**

- 100 active stores, avg 20 WhatsApp interactions/month each = 2,000 conversations
- ~1,000 free + 1,000 × $0.021 = **~$21/month total platform cost**

**Setup Requirements (High Friction: plan 2–3 weeks):**

1. **Facebook Business Manager account**: must be verified (requires business docs: CAC, address, etc.)
2. **Meta Business Verification**: typically takes 3–7 business days
3. **Dedicated phone number**: cannot be a number already on personal/regular WhatsApp
4. **WhatsApp Cloud API access**: applied through Meta Developer Console
5. **Webhook endpoint**: add `POST /api/v1/webhooks/whatsapp` to Laravel
6. **Message templates**: pre-approved by Meta for business-initiated messages (24–48hr approval)

**Implementation Phases:**

- **Phase 1 (Alerts):** Low-stock alerts, expiry warnings, payment reminders: outbound only
- **Phase 2 (Queries):** Natural language queries ("how many paracetamol left?"): inbound, read-only
- **Phase 3 (Commands):** Queued write actions ("/reorder amoxicillin 50"): requires in-app confirmation

**Best paired with the AI Assistant.** Phase 2's read-only queries do not need an LLM: the offline intent router (`client/lib/assistant/`) already parses that class of question, so the work is routing a WhatsApp message into `answer()` rather than building a parser. Phase 3's write commands still need the confirmation flow described above.

**Effort:** 2–3 weeks, mostly external approval latency (Meta Business Verification), not engineering time.

### Open Banking Transaction Reconciliation

- **Description:** Integration with Nigerian Open Banking APIs (e.g., Mono, Okra).
- **Value:** Allows the store owner to link their corporate bank account. When a cashier logs a "Bank Transfer" payment on the POS, the system automatically checks the bank API to ensure the credit actually hit the account. This completely eliminates "fake transfer" fraud.
- **Effort:** Unestimated: external API integration + fraud-sensitive correctness requirements, realistically 1–2 weeks.

### Tauri Rust-Level Security Hardening

- **Description:** Moving all JWT license validation and decryption logic away from the React/Javascript frontend into the compiled Rust backend.
- **Value:** Ensures hackers cannot easily bypass the subscription lock. If a user tries to modify the frontend code to bypass the license check, the Rust core will refuse to allow access to the SQLite database.
- **Effort:** Unestimated: security-critical, needs careful design + review, realistically 1–2 weeks.

### SMS Aggregator Top-Up Wallet

- **Description:** Integrate with a Nigerian bulk SMS aggregator (like Termii or BulkSMSNigeria, rather than MTN's direct high-cost API) to power transactional SMS.
- **Value:** Store owners can "top up" their SMS wallet directly within DumosRx using Paystack to send receipts or refill reminders. This creates an additional passive revenue stream for the platform.
- **Effort:** Unestimated: payment integration (Paystack) + wallet balance/ledger logic + aggregator API, realistically ~1 week.

### Network-Effect Product Directory (Master Catalog Intelligence)

- **Trigger / Timing:** Revisit once active store count grows enough for meaningful cross-store barcode and product coverage (especially Nigerian pharmaceuticals and FMCG).
- **Description:** Aggregate anonymized, de-duplicated product metadata (GTIN/EAN barcode, canonical name, generic name, strength, dosage form, pack size, NAFDAC number, manufacturer, category) across onboarded DumosRx stores into a curated cloud **Master Product Directory** (syncing read-only snapshots or API lookups).
- **Value:** Turns every new store's barcode scans into instant, zero-typing onboarding (filling the coverage gap left by global food/beauty databases), standardizes product naming across branches, powers anonymized regional demand/price-band benchmarks, and enables future B2B supplier/distributor catalog matching.
- **Guardrails:** Strictly strip store-specific pricing, stock quantities, and supplier invoices; require consensus/verification thresholds before promoting crowd-contributed edits to the master directory.
- **Phase 2 — Narrow-Guide-Box NAFDAC OCR (`Idea`, `PO-014`):** Follow-up after Phase 1 text-based NAFDAC Greenbook prefill (`DEC-018`, shipped): guided camera crop box + NRN regex extraction so cashiers/pharmacists can scan printed `NRN` lines off packs when no barcode is available.
- **Phase 3 — Broader Retail Barcode & Pharma Enrichment (`Idea`):** Expand beyond NAFDAC Greenbook with universal barcode lookup (Open Food Facts / Open Beauty Facts / Open Products Facts / Open Pet Food Facts), commercial Nigerian pharma licensing (EMDEX), and clinical enrichment (DailyMed, RxNorm, PubChem, openFDA).

### Public Store Directory ("Stores Near You")

- **Trigger / Timing:** Ready to build whenever prioritized — does **not** require waiting for a large customer base.
- **Description:** A searchable public directory on `dumosrx.com/stores` listing pharmacies and retail stores by city/LGA/neighborhood, business vertical (Pharmacy, Supermarket, Beauty, Hardware, etc.), and opening hours. DumosRx can seed and curate public pharmacy/retail listings even for stores not yet using DumosRx (basic listing: name, address/area, phone, vertical), while giving **DumosRx customers exclusive directory superpowers**.
- **Customer-Only Directory Exclusives (vs. Unclaimed / Non-Customer Listings):**
  - **Verified DumosRx Store badge** and direct link to their live `/s/[slug]` online storefront.
  - **Real-time in-stock & service availability search** ("In stock now" / bookable services for Enterprise stores) so shoppers can find which nearby pharmacy actually has a drug in stock before leaving home.
  - **Instant WhatsApp, Pay-on-Delivery, or Paystack online ordering** directly from the directory card.
  - **Owner-controlled promotions, delivery radius/fees, and live holiday hours** synced from store settings.
  - **Inbound Acquisition Funnel:** Unclaimed non-customer listings display a subtle `"Own this pharmacy? Claim & launch your online store on DumosRx"` CTA.
- **Dependencies:** Store city/state/coordinates (opt-in location pin), curated directory seed table/admin CRUD, and `StorefrontEntitlements` opt-in for customer exclusives.

### Multi-Staff Concurrent Stock Audit Counting *(Deferred, per `CI-003` & `DEC-003`)*

- **Current state:** Single-owner/manager Cycle Count is shipped; `DEC-003` deferred multi-staff concurrent counting because owners typically enter counts while staff count shelves.
- **Idea:** Allow multiple staff devices to count sections concurrently and merge into one stock audit without overwriting each other.

### Web Push Notifications for the PWA *(Idea, raised 2026-12-15)*

- **Problem:** Outbound alerts are limited to email (plan-expiry reminders) and in-app Action Center cards.
- **Idea:** Web Push to installed PWAs (VAPID keys + queued Laravel jobs) for plan-expiry reminders, a daily low-stock / expiring-batch digest, and occasional `"Did you know?"` feature tips—each category separately toggleable.
- **Constraints & Open questions:** iOS requires installed PWA (16.4+); lock-screen text must stay generic (no sale/customer data); per-device vs. per-user delivery, quiet hours, role mapping, and dead-subscription expiry.

---

## 🛑 FUTURE ROADMAP: v2.0+ (Hold)

These change the core business model. Hold until core ERP/POS is dominant.

### 🔊 Voice Input System *(Hold)*

- **Risk:** HIGH FRUSTRATION: noisy retail environments + complex drug names = poor accuracy.
- **Mitigation if implemented:** Treat as experimental accelerator only, never primary input.

### 💊 Substitution Recommendation Engine *(Hold)*

- **Risk:** HIGH MEDICAL LIABILITY: wrong substitute suggestion is dangerous.
- **Safety requirements before building:** Confidence scores, mandatory retailer confirmation, ATC drug classification database, explicit "Retailer verification required" UI.

---

**Strategic Outcome Goal:**
A store operating system that doesn't just record operations, but actively runs and optimizes them.
