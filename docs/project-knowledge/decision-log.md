# Decision Log

Significant product, business, operational, and architectural decisions. Link to canonical specs/docs rather than duplicating them.

## Decisions

### DEC-001 — Documentation Rationalisation & Progressive AI Context Policy
- **Date:** 2026-12-01
- **Status:** Accepted
- **Decision:** Keep existing technical/historical documents (`docs/FIXED_BUGS.md`, `docs/CLIENT_COMMENTS.md`, `docs/CLIENT_LIB_COMMENTS.md`, and the 3 large package `AGENTS.md` files) in place to preserve existing links, but stop auto-loading them. Govern all AI agents via [`../AI_CONTEXT_POLICY.md`](../AI_CONTEXT_POLICY.md) with a ~1,500–2,500 token `ALWAYS READ` baseline and section-targeted retrieval for package manuals.
- **Amendment (2026-12-02):** `docs/superpowers/plans/` was later removed (shipped build scripts, recoverable from git history); the one section worth keeping, the Android widget snapshot schema, moved into its spec.
- **Reason:** `docs/` exceeded 1.1M tokens and the three package `AGENTS.md` files totalled ~280k tokens (~149k in `client/AGENTS.md` alone), causing severe unnecessary context consumption on ordinary tasks.

### DEC-002 — Storefront Tier Entitlements, Listing Caps & Owner Opt-In
- **Date:** 2026-11-27
- **Status:** Shipped (on `dev` / PR #407)
- **Decision:** Gate storefront capabilities by effective plan (`starter`: opt-in via `owner_opted_in_at`, 50 online products, WhatsApp + pay on delivery, auto-relist on upgrade; `pro`: 300 online products, nightly rebuild, non-relisted popularity trim; `enterprise`: unlimited, on-demand rebuild, custom branding/Paystack).
- **Canonical Docs:** `laravel-server/config/storefront_entitlements.php`, `laravel-server/AGENTS.md` ("Storefront plan entitlements"), `web/AGENTS.md` ("Payment-aware storefront wording").

### DEC-003 — Stock Audit UX Overhaul & Intelligence Feature Scope
- **Date:** 2026-12-01
- **Status:** Accepted (Approved for build)
- **Decisions:**
  1. **Background Pre-Audit Sync with Change Summary:** Open the cached catalog immediately on Cycle Count launch instead of blocking behind a spinner; sync in the background and show the user both sync progress and an explicit summary of *if and what stock changed* when sync finishes.
  2. **Scan-to-Jump + `+/-` Steppers (No Scan-to-`+1`):** Scanning a barcode in Cycle Count jumps to and focuses that product rather than incrementing `+1` per scan; add POS-style `+`/`-` buttons around `Counted Qty` and optional **Blind Count** mode.
  3. **Defer Multi-Staff Concurrent Audit Sessions:** Hold off on section-level multi-till write concurrency because store owners generally enter audit figures themselves while staff count shelves (`CI-003`).
  4. **In-Place Modal Pencils for Audit Cost & Selling Price:** Remove inline `Counted Cost` / `Counted Selling` inputs and diff columns from Cycle Count to narrow table width; render pencil icons on `Cost Price` (opening the batch cost breakdown/edit modal in place) and `Selling Price` (opening the edit product modal in place).
  5. **Multi-Location Product Support:** Allow products to match multiple locations (comma-separated `products.location` plus distinct `stock_batches.location` values) so items stored in 2–3 places filter accurately.
  6. **Approved Intelligence, Traceability & Discovery Features:** Build Dead Stock (`30/60/90d`) + Will-Expire-Before-Sold report, inline PO Supplier Price History cue, Instant Batch-to-Customer Recall Traceability, lightweight Multi-Branch PO Rebalance -> Stock Transfer cue, Customer-Linked `Requested Products` arrival prompt, role- & plan-aware in-app `"Did you know?"` tips, and optional GS1 DataMatrix / barcode prefill. Keep Saturday `"Did you know?"` email as an unapproved `Idea` (`PO-006`).

### DEC-004 — Cycle Count: flag rows counted during a background sync instead of rebasing them
- **Date:** 2026-12-01
- **Status:** Accepted (owner decision on PR #408 review finding 5)
- **Decision:** Keep the background pre-count sync (the A-211 mitigation stays; counting is not blocked behind the pull). When a row was counted while the pull was running and its system quantity changed, do not guess which baseline the counter meant and do not move a ticked "matches" row. Flag it "Stock changed during sync, confirm your count", show the entered value next to the new system quantity (hidden in Blind Count), and hold Review/Submit until every flagged row is confirmed or re-entered.
- **Reason:** Whether a count taken mid-sync already reflects the sales the pull brought in is unknowable on the device; silently rebasing could post a wrong delta either way. A one-tap human confirmation is cheaper than either reverting to a blocking pull or guessing.
- **Canonical Docs:** `client/AGENTS.md` ("Counting on a device that is behind sync"), `docs/KNOWN_BUGS.md` A-211.

### DEC-005 — `show_online` is the single publish flag; `products.is_active` is deprecated
- **Date:** 2026-12-02
- **Status:** Accepted (owner decision, after A-439)
- **Decision:** Whether a product is on the online storefront is controlled by `products.show_online` alone, and the flag must never be on while the product is not actually displayed. Stock and expiry stay derived at read time and each screen filters on them itself. `products.is_active` stops gating anything; retire the column when no shipped client writes it.
- **Reason:** `is_active` had no deliberate writer; the only thing that set it to 0 was the A-439 dialog bug, which hid 296 products while their Show Online switch read on. One flag the owner can see and toggle is the only honest control.
- **How the flag stays truthful:** per-product conditions are enforced on the sync write path (controlled drug, plan listing cap) with a version stamp so tills pull the correction, and the dialog disables the switch with a reason. Store-level conditions (online store switched off, plan without a storefront, suspended store) hide the whole storefront and are named next to the switch.
- **Compat / when the shim can retire:** the server keeps the column and accepts `is_active` in pushes. Drop it only after every till runs a build containing A-440 (no client then reads or writes it) and the push payload allow-list and the client schema are updated in the same change, with a schema test run (`npm run test:schema`).
- **Canonical Docs:** `docs/FIXED_BUGS.md` A-440 and A-439, `laravel-server/AGENTS.md` ("Which products a storefront lists", "Online listing cap"), `client/AGENTS.md` (A-439 paragraph, "Listing cap").

### DEC-006 — A new web version is offered, not forced
- **Date:** 2026-12-02
- **Status:** Accepted (owner-approved design)
- **Decision:** When a new service worker takes over an open browser/PWA page, show a persistent, non-blocking notice ("A new version is ready", Update now / Later) instead of reloading. Later re-reminds every 15 minutes and lets the next route change apply the update as a full page load, unless a screen has registered unsaved work (`registerUnsavedWork` / `useUnsavedWork` in `client/lib/utils/reload-guard.ts`). A failed chunk load still reloads once per build, after flushing registered saves.
- **Reason:** The automatic reload wiped work held only in React state (A-444). A modal would interrupt a cashier mid-sale, so the notice is a toast. A route change is the natural safe point. Screens that autosave locally (PO drafts, cycle counts) are not registered; their flush hooks already cover a reload. The POS cart (while it has items or the payment dialog is open), the Add/Edit product dialog, stock receiving and a failing PO autosave are registered as unsaved work. The check runs after the route change, so it mainly protects work that survives navigation; a screen left behind has already dropped its React state, as before.
- **Not applied to:** the Tauri desktop and Android apps, which bundle the client and update through `components/tauri/auto-updater.tsx` (desktop: silent patch download then "Restart to Apply"; major versions ask first; Android: a prompt to install the new build).
- **Canonical Docs:** `client/AGENTS.md` ("Updates are offered, not forced"), `docs/FIXED_BUGS.md` A-444.

### DEC-007 — Desktop download is parked behind a flag; the PWA is the promoted install path
- **Date:** 2026-12-04
- **Status:** Accepted (owner decision)
- **Decision:** The dashboard "Install the App" action card promotes the PWA only (browser install prompt, or the iPhone Safari Add to Home Screen steps). The desktop download is a separate "Desktop Download" action card (owner only, hidden in Tauri and in a standalone PWA, routes to `/settings/system`) that is never built while `SHOW_DESKTOP_DOWNLOAD_CARD` in `client/lib/constants/action-center-flags.ts` is `false`. Flip it once a Tauri-first decision is made.
- **Reason:** A "Desktop download" link inside the install card made the card taller than its text area and broke its padding; the PWA is the path being promoted for now.
- **Still reachable:** Settings > System keeps the desktop download, and the install card falls back to it ("View Options") when the browser offers no install prompt and it is not iPhone Safari.
- **Canonical Docs:** `docs/FEATURE_LIST.md` (Action Center), `client/lib/hooks/get-the-app-alert.ts`.

### DEC-008 — Store subdomains via an Apache rewrite onto the existing static export
- **Date:** 2026-12-03
- **Status:** Accepted (owner decision). Runtime shell / SSR deferred until a VPS.
- **Decision:** `{label}.dumosrx.com` serves the prebuilt storefront at `/s/{label}/` through `web/public/.htaccess` (internal rewrite, the address bar keeps the subdomain). The cPanel wildcard `*.dumosrx.com` points at the same `/dumosrx.com` docroot. The static generation and storefront rebuild pipeline stay as they are. Reserved labels (`App\Support\ReservedStoreSlugs`, mirrored in `web/lib/storefront-host.ts` and the `.htaccess`, pinned equal by tests) can no longer be taken as store slugs.
- **Reason:** Shared hosting (Apache + PHP, no Node) cannot run SSR, and converting the storefront to a client-rendered SPA or adding a PHP metadata injector would lose prerendered SEO metadata or add a second rendering path to maintain. The rewrite is a few lines of config on what already works.
- **Not done / conditions:** no force-HTTPS rule ships until a certificate covers the wildcard (cPanel AutoSSL cannot issue wildcard certificates; plan is Cloudflare Universal SSL + Origin CA, runbook in `web/AGENTS.md`, not yet executed); the snippet and its enable condition are in `web/AGENTS.md`. A Paystack payment started on a subdomain returns to that subdomain (A-451). Rejected for now: SPA conversion, PHP injector, SSR. The runtime shell (`docs/superpowers/specs/2026-12-03-runtime-storefront-shell-design.md`) is deferred until a VPS and is not the plan of record; rebuild frequency is handled by the debounce (ACT-005). A longer debounce delays when a new store's storefront and subdomain first go live.
- **Canonical Docs:** `web/AGENTS.md` ("Store subdomains"), `laravel-server/AGENTS.md` ("Store subdomains: CORS and reserved slugs").

### DEC-009 — Storefront services move down to Starter (and Pro)
- **Date:** 2026-12-05
- **Status:** Accepted (owner decision)
- **Decision:** `services_on_storefront` is `true` for Starter, Pro and Enterprise in `laravel-server/config/storefront_entitlements.php` (Free stays `false`). Pro was flipped with Starter so a higher plan never has less than a lower one. Services still only show when the super admin switch `storefronts.show_services` is on; nothing else about the services listing or booking changed.
- **Reason:** Owner decision 2026-12-05 to make listing and booking services online part of the entry storefront.
- **Considered and deferred:** moving storefront entitlements into the admin plan editor (SystemConfig `subscription_plans`) so they can change without a deploy. The flip was made in code instead; entitlements stay config-driven and the till keeps reading them from the server's computed `storefront_entitlements` map.
- **Compatibility:** the server is authoritative (`StorefrontPresenter::showsServices()`, `GET /storefront/{slug}/services`); old tills only render the server's map, so they need no update. A downgrade to Free hides services with the whole storefront and leaves `show_services` saved.
- **Canonical Docs:** `laravel-server/AGENTS.md` ("Storefront plan entitlements"), `docs/state-machines/12-storefront-orders-and-intents.md`.

### DEC-010 — Restaurant Menu Items Phase 1A Foundation (Untracked Dishes, Sold-Out Toggle, Size Groups & Snapshots)
- **Date:** 2026-12-05
- **Status:** Accepted (Phase 1A implemented on branch `worktree-agent-a1ca39f91e517f4d2`)
- **Decision:** Split Restaurant Menu Items support so **Phase 1A** ships the core foundation first:
  1. Nullable product flags (`products.track_stock`, `products.is_available`, `products.variant_group`, `products.is_addon`) where `NULL` keeps existing pharmacy/retail defaults (tracked, available, normal item). `ProductBehaviourGuard` normalizes `variant_group`, forces `is_addon = NULL` until Phase 1B, and reverts `track_stock = false` for non-restaurant stores or items holding non-zero active batch stock.
  2. Dedicated `'restaurant'` store type (`StoreTypes::IDS`, POS/storefront menu terminology, `market` storefront preset).
  3. Untracked made-to-order sales bypass batch deduction, `stock_movements`, and cycle counts; uncosted sale lines (`cost_price IS NULL`) report profit/margin as unknown (`null` / `—`) instead of `100%`.
  4. `sale_items.product_name` stores the sale-time dish + size snapshot (`formatSaleLineLabel`), resolved via `resolveSaleLineName()`.
  5. `PosAvailabilityToggle` toggles `is_available`, blocking POS add/checkout and showing `"Temporarily unavailable"` on the storefront while retaining the item's online slot; `variant_group` items share one atomic online listing-cap slot across POS and server trimming/relist (including A-441 counting fixes).
- **Explicitly Deferred (Not Built in Phase 1A):** Phase 1B (`product_addons`, add-on pickers on POS & storefront, add-ons-not-sold-alone enforcement, `parent_line_id` cart line instances, paired partial returns), Phase 2 (size-group picker), kitchen tickets, recipes/BOM, SyncGate minimum-version blocks, and Tauri updater changes.
- **Canonical Docs:** `docs/superpowers/specs/2026-12-05-restaurant-menu-items-design.md`, `laravel-server/AGENTS.md` ("Menu-item product flags"), `client/AGENTS.md` ("Menu-item sales, availability toggle & snapshots"), `web/AGENTS.md` ("Storefront chrome and display conventions").

### DEC-011 — Restaurant Linked Add-Ons Phase 1B (`per_unit_quantity`, `parent_line_id`, `sale_item_id`)
- **Date:** 2026-12-05
- **Status:** Accepted (Phase 1B implemented on branch `dev`)
- **Decision:** Implement linked optional add-ons across Laravel, SQLite POS, and public storefront:
  1. `product_addons` table with DB unique constraint on `(parent_product_id, addon_product_id)` and idempotent reactivation of soft-deleted links; pulled to tills only for `restaurant` stores and `super_admin`.
  2. `products.is_addon` activated for `restaurant` stores, hidden from public storefront catalog slots and refused on standalone POS/storefront checkout.
  3. Storefront & API contract standardized on `items[].addons[] = { product_id, per_unit_quantity }` (server computes `per_unit_quantity * parent_quantity` and prices via `price_override ?? selling_price`), while `sale_items.parent_line_id` and `online_order_items.parent_line_id` preserve parent/child pairing on receipts, POS cart instances (`lineId`), and order confirmation/WhatsApp summaries.
  4. `return_items.sale_item_id` enables two-pass exact + deterministic FIFO return attribution (`returns-attribution.ts`) and enforces a cumulative refund cap (`sale.total_amount - alreadyRefundedAmount`) across partial returns.
- **Canonical Docs:** `docs/superpowers/plans/2026-12-05-restaurant-phase-1b-plan.md`, `docs/state-machines/01-pos-cart-and-sales.md`, `docs/state-machines/12-storefront-orders-and-intents.md`.

### DEC-012 — Universal Non-Pharmacy Untracked Products & Estimated Unit Cost (`default_cost_price`)
- **Date:** 2026-12-06
- **Status:** Accepted
- **Decision:** Expand `track_stock = false` from `restaurant`-only to all 12 non-pharmacy business verticals and add an optional manual cost fallback for untracked items:
  1. **Vertical defaults & pharmacy safeguard:** `pharmacy` remains enforced `track_stock = true` (hidden in the product form, reverted on server by `ProductBehaviourGuard`); `restaurant` defaults newly created products to `track_stock = false`; all other 11 non-pharmacy verticals default new products to `track_stock = true` while allowing made-to-order items to toggle tracking off (subject to 0 active positive batch stock). Existing products retain their flags across non-pharmacy store category changes, and linked add-ons (`is_addon` / `product_addons`) stay `restaurant`-only.
  2. **Nullable `products.default_cost_price` (Estimated Unit Cost):** Shown in the product form only when stock tracking is disabled (`track_stock = false`), strictly distinguishing `NULL` (unknown cost -> profit `null`/`—`) from explicit `0` (`cost_price = 0`) and positive estimated costs. No POS cart cost override or `sale_items` provenance column in v1.
  3. **Authoritative snapshot lifecycle:** Tracked products continue using FIFO/FEFO batch costing exclusively even if `default_cost_price` is populated; untracked POS sales, cart repricing, add-on fallback lines, offline sync queues, and online order fulfilment (`useFulfillOnlineOrderMutation`) snapshot `default_cost_price` into `sale_items.cost_price` once at sale/fulfilment time without rewriting past sales on later product edits or duplicate fulfilment.
  4. **Accounting & schema notes:** Net Profit subtracts both `COGS` (`sale_items.cost_price`) and `Expenses`, so the product form warns users not to double-log direct materials for an item with an Estimated Unit Cost under Expenses. `sale_items.stock_batch_id IS NULL` is not treated as sole proof of an untracked item (spot-sourced lines also have `NULL` batch IDs); reports inspect `sale_items.cost_price IS NULL` and return disposition inspects `products.track_stock`.
- **Canonical Docs:** `laravel-server/AGENTS.md` ("Menu-item product flags"), `client/AGENTS.md` ("Menu-item sales, availability toggle & snapshots").

### DEC-013 — Business Info follow-ups: one profile card, neutral registration label, one completeness count
- **Date:** 2026-12-10
- **Status:** Accepted (on a local branch, not yet merged)
- **Decision:** (1) Merge the "This store" card into the "Business profile" card, because every field is the store's own and two cards confused owners; the instant-save switches stay and keep their "Saved" pill. (2) Label `registration_number` "Business registration number", not "CAC", because Cameroon stores exist; the column is unchanged. (3) The settings card, the dashboard checklist dialog and the Action Center alert all count completeness with `lib/business-profile-completeness.ts`. (4) Leaving Business Info with unsaved edits asks first, and a store-profile refetch no longer overwrites typed text (A-460). (5) The business type card follows the picker redesign, with confirm-step copy checked against the code: the change is per store, not "for everyone on every branch".
- **Canonical Docs:** `client/AGENTS.md` ("Business Info settings page").

### DEC-014 — Settings revamp: three scopes, two save patterns, owner-only Billing
- **Date:** 2026-12-10
- **Status:** Accepted (implemented on a worktree branch off `dev`, not yet merged); open questions below need the owner's call
- **Decision:** (1) Settings is grouped Account / This branch / This device, plus Danger zone, from one nav config (`client/components/settings/settings-nav-items.ts`). (2) New URL slugs (`my-profile`, `checkout`, `receipts`, `online-store`, `stock-alerts`, `units`, `data-sync`, `app-updates`); every old slug is an alias in `SETTINGS_TAB_ALIASES` that redirects, and static export still builds the old pages. (3) Preferences save instantly with a Saved pill; records use Edit then Cancel / Save changes. (4) Billing is owner-only (`store_owner`, `super_admin`) on the client; the `manage_billing` key stays in the catalog for shipped clients but no longer opens Billing for staff. (5) The branch switcher reuses the app-wide `switchStore`, so picking a branch in Settings switches the device's active branch (POS drafts cleared, queries reset), exactly like the dashboard header; no settings-only branch scope was added. (6) Fleet KPIs and Send daily summary moved to Reports > Branches, gated by `manage_store_settings` as before.
- **Scope findings (verified in code):** currency, VAT, reseller commission, receipt fields, stock-alert switches, custom units, auto-sync and the colour theme all live on the `stores` row (per branch); categories are store-scoped (`STORE_SCOPED_TABLES`); light/dark mode and paper width are per device; `staff_can_request_transfers` is per branch although it sits on the account-level Branches page. Scope chips label the mismatches instead of moving data.
- **Follow-up (2026-12-10, same day):** point (4) is superseded by DEC-015 (Billing is owner or Manage billing, enforced on the server). Auto-sync and colour theme stay per branch, labelled with scope chips (no per-device conversion). "Let staff request transfers" moved from Branches to Checkout, where its per-branch scope matches the page. Help & support joined the sidebar for every role. Switching branch with items at checkout now asks to hold or discard the sale first; held sales are per branch (`held_transactions.store_id`). The app-wide "till" wording list awaits approval in `till-wording-audit.md` (ACT-008).
- **Open questions:** Reset PIN as its own staff row action.
- **Canonical Docs:** `client/AGENTS.md` ("Settings structure (2026-12-10 revamp)"), `docs/FEATURE_LIST.md` (Settings).

### DEC-015 — Billing access is delegable through Manage billing
- **Date:** 2026-12-10
- **Status:** Accepted (on a worktree branch off `dev`, not yet merged)
- **Decision:** (1) Billing (plans, payment, coupons, billing history, referrals) is open to the account owner and to anyone whose role holds `manage_billing`. The server enforces it with the `billing` middleware (`CanManageBilling`, `App\Services\BillingAccess`) on `/subscription/{pay,verify,validate-coupon,billing-history,referral-stats}`; `/subscription/status` and `/verify-license` stay open because every device needs them. A denied call returns 403 with "Only the owner, or someone the owner allows, can manage billing." so older apps show that text. (2) A delegate acts on the owner's account: payments, coupons, history and referral credit resolve through `SubscriptionService::getSubscriptionOwner()`, so a subscription never lands on a staff user. (3) Off by default for every built-in role, Admin included: the client and server Admin defaults now exclude the key, and migration `2026_12_10_000001_strip_unused_manage_billing_from_permission_groups` removes it from every existing group (default and custom) with a `_version` bump. Nobody loses real access, because the key granted nothing before. (4) Danger zone and cloud data reset never consult `manage_billing`; they keep their own checks. There is no cancel-subscription endpoint today; when one is added it must be owner-only. (5) The Roles label is "Manage billing"; the Billing page chip reads "Owner and billing access".
- **Known gaps:** a staff member with the `admin` role is an unrestricted grantor on the server (`SyncPayloadSanitizer`), so an Admin with "Manage roles" can grant themselves Manage billing. An old client that seeds a brand-new store's default groups still includes the key in Admin.
- **Follow-up (2026-12-10):** plan and renewal links (locked-feature "Upgrade Plan", the licence-blocked card, Branches "See plans" and "Upgrade Plan", the Action Center renew alert) go to Billing only for the owner or a Manage billing holder; everyone else gets "Contact account manager" to Help & support (`useBillingLink`). The licence guard lets `/settings/help-support` through like Billing, so a blocked device can still reach the account manager.
- **Canonical Docs:** `laravel-server/AGENTS.md` ("Billing access (manage_billing)"), `client/AGENTS.md` ("Settings structure (2026-12-10 revamp)").

### DEC-016 — Cloud data reset is owner-only
- **Date:** 2026-12-10
- **Status:** Accepted (on a worktree branch off `dev`)
- **Decision:** `POST /dashboard/reset` (Settings > Danger zone > Cloud data) now requires the account owner (`BillingAccess::isOwner`: `store_owner`, `super_admin`, or a user who owns a store). The staff `admin` role used to get through on both server and client. The client gate is `checkCanResetCloudData` (`store_owner`, `super_admin`). Older apps that still show the buttons to an Admin get a 403 with "Only the account owner can reset cloud data.", which their existing error toast shows. The device-only Factory Reset keeps its `factory_reset` permission.
- **Canonical Docs:** `laravel-server/AGENTS.md` ("Billing access (manage_billing)"), `tests/Feature/DashboardResetScopingTest.php`.

### DEC-017 — Native scrollbars, hidden only on touch strips
- **Date:** 2026-12-10
- **Status:** Accepted (on a worktree branch off `dev`); supersedes the opt-in `--primary` `.stable-scrollbar` thumb and `.hover-scrollbar`
- **Decision:** every scroller uses the browser's own scrollbar, styled only with `scrollbar-width: thin` and a `scrollbar-color` from the `--muted-foreground` token, plus a slim `::-webkit-scrollbar` fallback (size, colour, radius). No JS scrollbar library or `ScrollArea`. `.stable-scrollbar` now only reserves the gutter. Scrollbars are never force-hidden for mouse or trackpad users; `.touch-hide-scrollbar` hides them under `(pointer: coarse)` only, on horizontal tab, chip and metric strips where swiping, edge fades or a clipped item are the affordance. The full list is in `client/AGENTS.md`.
- **Why:** the 11px `--primary` thumb looked heavy and out of place (settings sidebar), the hover-only bar hid the affordance, and devices without a touchscreen or two-finger scrolling need a visible bar.
- **Canonical Docs:** `client/AGENTS.md` ("Scrollbars are native"), `client/__tests__/native-scrollbars.test.ts`.

### DEC-018 — NAFDAC Greenbook Reference Catalog, Text Prefill & GTIN Bridge (Phase 1)
- **Date:** 2026-12-08
- **Status:** Accepted
- **Decision:** (1) Keep `client/lib/constants/suggestions.ts` lightweight with top curated items; store the full 12,408-record NAFDAC Greenbook dataset in a separate read-only SQLite reference table (`nafdac_catalog`) synced incrementally/by snapshot-pinned version from Laravel (`catalog:import-nafdac` + `GET /api/v1/app/catalog/nafdac`) so tills update without app rebuilds and without bloating the JS bundle. (2) Normalize NAFDAC numbers by stripping hyphens/spaces/`NAFDAC REG. NO.` prefixes (`A41234` matches `A4-1234`), support lookup from **both** Product Name and NAFDAC No. inputs, handle 1-to-many matches cleanly with explicit `greenbook_product_id` disambiguation, never overwrite already-entered fields, and keep exact-match Greenbook status validation (`Active`, `Ongoing Renewal`, `Expired`, `Withdrawn`, `Not found`) as a soft badge rather than a hard save block. (3) Record store-verified `{ barcode, store_id, greenbook_product_id }` links (isolated from demo stores and read-only impersonation sessions) when stores save a barcode alongside a Greenbook match to bootstrap a Nigerian GTIN ↔ NAFDAC directory. (4) Defer narrow-guide-box NAFDAC OCR to Phase 2 (`PO-014`).
- **Canonical Docs:** `docs/FEATURE_ROADMAP_SPEC.md` ("Network-Effect Product Directory (Master Catalog Intelligence)").

### DEC-019 — Reports redesign: client-only first, recorded till closes wait for a backend design
- **Date:** 2026-12-15
- **Status:** Accepted (branch `feat/reports-redesign`, not merged)
- **Decision:** the Claude Chat Reports redesign is built on the existing local-SQLite reports only: a grouped report list with the open report inline (filters per report, freshness note, summary totals, a "Generated" line, one Print / Export menu) and daily sales bars on Analytics. The design's recorded till closes (counted cash, float, per-cashier close, owner reopen, staff past closes), its "New" reports, Excel and WhatsApp export, a branch filter, and counting split payments under each method are deferred.
- **Why:** none of the deferred items has data behind it today. Till closes need a new synced table and permissions, and the design's assumptions (per-cashier till, ₦5,000 float) are unconfirmed. Showing "New" reports that can't open would be noise.
- **Canonical Docs:** `docs/superpowers/specs/2026-12-15-reports-redesign-design.md`, `client/AGENTS.md` ("Reports: on-screen view").

### DEC-020 — Reports round 2: split payments count per method, six new local reports, Daily Close as a day list, Branches under Analytics
- **Date:** 2026-12-15
- **Status:** Accepted (branch `feat/reports-redesign`, not merged)
- **Decision:** (1) A payment method filter includes a split sale under every method it used and counts only that method's part: the method's split amount over all splits, with change handed back taken off the cash split, applied as a weight to sale-level money (revenue, tax, COGS, refunds, uncosted revenue). Counts (transactions, units) are not weighted. Unfiltered totals are unchanged. Detailed Sales keeps each sale's full Total and adds a "Paid by Method" column when filtered. `transfer` also matches legacy `mobile`. (2) Near-expiry & expired, Low stock & reorder, Stock adjustments, Returns & refunds, VAT summary and Prescriptions dispensed (pharmacy stores) are built from local data. Voids are not a report because the POS never voids a sale. The controlled drugs register is deferred (data gap in `docs/FEATURE_ROADMAP_SPEC.md`). "Day closes" is the Daily Close tab, not a report. (3) Daily Close lists days and opens a day's existing summary; recorded closes wait for ACT-010. (4) Branches moved from its own tab into Analytics (same existing `/dashboard/stats` endpoint); old `?tab=branches` links open Analytics.
- **Why:** each choice uses data the device already holds; nothing needed a new endpoint or synced column.
- **Canonical Docs:** `docs/superpowers/specs/2026-12-15-reports-redesign-design.md`, `client/AGENTS.md` ("Reports: on-screen view").

### DEC-021 — Reports round 3: revision-2 design, shared formatting and period, staff My day page
- **Date:** 2026-12-15
- **Status:** Accepted (branch `feat/reports-redesign`, not merged)
- **Decision:** One money formatter and rounding rule (`formatReportMoney`) and one "Last 30 days" default (`defaultReportRange`) across reports, Analytics and Daily Close. Daily Close is read-only: a day list with quiet days and a day page with nine tappable numbers; profit there follows `view_financial_reports`. Staff get a read-only `/my-day` page gated by the existing `run_daily_close` key, showing only their own sales; no float is shown because none is stored. The Reporting Center keeps its filled pill tabs (the design's underline tabs were not adopted, at the user's request).
- **Why:** consistent numbers between screens, and no screen showing a figure the app doesn't store.
- **Canonical Docs:** `docs/superpowers/specs/2026-12-15-reports-redesign-design.md` (Round 3), `client/AGENTS.md` ("Reports: on-screen view").

### DEC-022 — Daily Close opens on today's close
- **Date:** 2026-12-15
- **Status:** Accepted (branch `feat/reports-redesign`, not merged)
- **Decision:** the owner Daily Close tab lands on today's day page; the list of days is one tap away ("All days", `view=days`). Supersedes the round-2/3 list-first landing in DEC-020/DEC-021.
- **Why:** most visits ask "how did today go?"; the arrows cover yesterday; the list is for scanning a period.
- **Canonical Docs:** `docs/superpowers/specs/2026-12-15-reports-redesign-design.md` (Round 4), `client/AGENTS.md` ("Daily Close lands on today").

### DEC-023 — POS scan mode: camera decoder choice
- **Date:** 2026-12-19
- **Status:** Proposed (branch `feat/pos-scan-mode`; confirm with a device spike before adopting)
- **Decision:** Scan mode gets its own camera component built on the `barcode-detector` ponyfill (native `BarcodeDetector` where the browser has it, `zxing-wasm` otherwise), reading frames from our own `<video>` and decoding only the scan-frame crop. The shared `CameraScannerDialog` (html5-qrcode) is **not** edited: it is also used by the product form and the stock-batch audit ledger step, and keeps working unchanged. Migrating those callers is a separate follow-up once the new scanner is proven.
- **Why:** html5-qrcode is a JS port of ZXing that went from 2.3.8 (2023-04) to 2.3.9 (2026-12-06) with nothing between, so it is not abandoned but is effectively unmaintained. Decoding runs on the main thread in JS, which is slow on low-end phones and weak at continuous 1D scanning. `zxing-wasm` is actively released and decodes in WASM. The ponyfill gives native speed on Chrome/Android and the same API everywhere else (Safari/iOS and the Tauri WKWebView have no native detector).
- **Constraints:** the `zxing-wasm` `.wasm` file defaults to a CDN fetch; it must be self-hosted and precached so scanning works offline. Restrict formats to EAN-13/EAN-8/UPC-A/UPC-E/Code128. Add no dependency until the spike confirms the gain.
- **Amendments (2026-12-19 review):** (1) choose native vs WASM by `BarcodeDetector.getSupportedFormats()` covering every required format, not by whether the global exists, and by feature detection rather than platform sniffing (Tauri uses WebView2 on Windows but WKWebView on macOS); (2) the spike must establish whether the WASM decode runs on the main thread and, if so, move it to a Web Worker; (3) add `data_matrix` to the formats and keep the raw decoded value, including GS1 group separators, with parsing left to `lib/utils/gs1-parser.ts`; (4) self-host the `.wasm` that matches the installed `zxing-wasm` version, point `prepareZXingModule` at it, precache it in the service worker and test a cold offline start; (5) the scanner takes `onScan` and `formats` props and knows nothing about POS or inventory screens.
- **Acceptance test:** one attendant scans 30-50 products back to back on a low-end Android phone, in poor light and with damaged labels, with no UI freezes, missed reads or duplicate lines.
- **Spike (before adopting):** compare html5-qrcode and `barcode-detector` on one low-end Android and one iPhone, with the same 10 real product barcodes: time to first read, misreads, and CPU while holding a code in frame.
- **Spike outcome (2026-12-19, desk only):** adopted `barcode-detector@3.2.6` (pulls `zxing-wasm@3.1.9`) behind a small `ScanDecoder` interface (`client/lib/barcode/scan-decoder.ts`). Findings: (1) the ponyfill's WASM decode is synchronous inside `detect()` and so runs on whatever thread calls it; it is moved to a module Web Worker, which Turbopack bundles correctly in the static export (`turbopack-worker` bootstrap plus a chunk holding zxing), and frames are sent as transferred `ImageData` so the worker needs no `OffscreenCanvas`; (2) native `BarcodeDetector` is used only when `getSupportedFormats()` covers all six formats, by feature detection; (3) the `.wasm` (958 KB, 414 KB gzipped) is self-hosted at `public/vendor/zxing-wasm/3.1.9/zxing_reader.wasm` through `prepareZXingModule({ overrides: { locateFile } })`, is picked up by the postbuild precache manifest like `sql-wasm.wasm`, and a test pins its SHA-256 to `ZXING_WASM_SHA256`; the Tauri CSP already allows `wasm-unsafe-eval` and `worker-src 'self'`; (4) the ponyfill stays out of the main bundle (only the worker chunk contains it). The html5-qrcode adapter fallback was not needed. **Not done:** the on-device comparison (time to first read, misreads, CPU) on a low-end Android and an iPhone, which no one could run from the desk; status stays Proposed until it is.
- **html5-qrcode retired (2026-12-19):** `CameraScannerDialog` (product form, stock audit) now runs on the same `BarcodeCamera` and decoder, with `qr_code` added to its formats to keep what html5-qrcode read. `html5-qrcode` is removed from `client/package.json` and the lockfile, and no shipped bundle contains it; the paragraphs above that call the dialog html5-qrcode based describe the state before this change.
- **Scan mode inputs (2026-12-19, phases 2-3):** the camera is one of three inputs into `handleScannedCode`; USB/Bluetooth scanners (`hid`, via the existing keyboard-wedge timings of 50 ms and 4 characters rather than the spec's 35 ms and 6, kept because they are proven in the field and covered by tests) and the Barcode box (`manual`) are never deduped. On desktop the scanner is the main input and the camera a fallback that can be paused.
- **Canonical Docs:** `client/AGENTS.md` "Barcode Scanning on the POS", `client/components/pos/camera-scanner-dialog.tsx` (existing), `refs/UI-UX-focused-redesigns/pos-scan-redesign-191226-103457/CLAUDE-CODE-PROMPT.md`.

### DEC-024 — Time format is a device-local preference, 12-hour by default; header clock seconds restored
- **Date:** 2026-12-22
- **Status:** Accepted (on `dev`)
- **Decision:** Settings > Appearance > Time offers 12-hour (default) or 24-hour times and a "Show seconds in the header clock" switch (default on). Both live in localStorage (`drx_time_format_preference`, `useTimeFormatPreference`), are not synced and need no migration. `formatDateSafe` rewrites `HH:mm` / `HH:mm:ss` / `HH:mm:ss.SSS` to `hh:mm a` / `hh:mm:ss a` / `hh:mm:ss.SSS a` in 12-hour mode (never inside quoted literals); `formatDateExact` keeps the pattern as written. Printed receipts, PDF "generated" stamps and Analytics busiest-times labels follow the preference (revised 2026-12-22 after review). Only CSV/XLSX export date-time columns, machine-read or persisted strings, the license clock-tamper readout and server-formatted times stay 24-hour. Report PDF table date-time cells follow the preference too (ACT-012, fixed 2026-12-23: the PDF path asks `getRows` for `"display"` dates while CSV keeps `formatDateExact`). Stored values are versioned (v1) and sanitised on load, and other open tabs follow a change through the `storage` event. The header clock ticks every second again (every minute boundary when seconds are hidden); seconds had been removed on 2026-12-15 (commit 4a1a93a1) to avoid distraction on the Reports page, and anyone who wants that back turns the switch off.
- **Why:** most customers read 12-hour time; a per-device choice suits shared tills where staff differ.
- **Canonical Docs:** `client/AGENTS.md` ("Settings structure", Time format bullet), `.agents/AGENTS.md` section 6.

### DEC-025 — Trust proxy headers only from Cloudflare's published ranges, never `*`
- **Date:** 2026-12-22
- **Status:** Accepted (on `dev`, PR #424)
- **Decision:** Laravel trusts `X-Forwarded-For` and `X-Forwarded-Proto` only when the peer is inside Cloudflare's published IPv4/IPv6 ranges (`laravel-server/config/cloudflare.php`). It never trusts `*` and does not read `CF-Connecting-IP`.
- **Why:** once `api.dumosrx.com` is proxied (ACT-013) every request reaches the origin from a Cloudflare IP, so without this every till behind Cloudflare would share one `throttle:sync` bucket. Trusting `*` would let a direct caller forge `X-Forwarded-For` to dodge rate limits and fake log IPs. The ranges need an occasional manual refresh.
- **Canonical Docs:** `laravel-server/AGENTS.md` ("Trusted proxies: Cloudflare's ranges only"), ACT-013.

### DEC-026 — Offline-first everywhere except what inherently needs the online storefront
- **Date:** 2026-12-22
- **Status:** Accepted (principle; specs in `docs/superpowers/specs/` apply it)
- **Decision:** DumosRx stays offline-first. Only functionality that inherently depends on the online storefront needs an active server connection and server confirmation: storefront checkout and order placement, retrieving and managing online orders, claiming/renewing/releasing fulfilment claims, allocating devices to online orders, completing fulfilment and recovering a fulfilment. These are never completed locally and queued as if they had succeeded; if the connection drops, the user is told and the operation stays incomplete. Regular POS sales, stock intake, adjustments, counts, transfers, reports and branch operations keep working offline.
- **Known limitation:** an offline till cannot know about a reservation it has not received, so it can sell a device that an online order has reserved. The offline sale is preserved, the conflict is detected at sync, and an auditable manager workflow resolves it. Reservations reduce double-selling; they do not eliminate it, and no UI or customer wording may claim otherwise.
- **Why:** keeps the core product usable on unreliable connections (see ACT-013) while still letting online commerce be strictly consistent, and stops unnecessary internet dependencies creeping into offline workflows.
- **Canonical Docs:** `.agents/AGENTS.md` section 5, `docs/superpowers/specs/2026-12-22-online-order-alerts-design.md`, `docs/superpowers/specs/2026-12-22-individual-device-tracking-design.md`.

### DEC-027 — Online orders are fulfilled server-first through a claim lease and a sale snapshot
- **Date:** 2026-12-23
- **Status:** Implemented on `feat/online-orders-device-tracking` (online-order design R1), not yet merged
- **Decision:** a till claims an online order (5-minute renewable lease, renewed every 60 s while the dialog is active, 30-minute cap, keepalive release, no revival after expiry), plans the sale locally without writing, and writes it only after the server's `complete` stores the snapshot. Recovery from any till replays the snapshot with its original ids; only the owner or `manage_online_store` may recover another till's orphan, and orphans only raise an alert (10 minutes). Cancel needs `void_refund_sales`. Old apps are contained by masking claimed orders as `packed`, refusing their `/fulfill` under a live claim, and refusing a second `ONL-` sale and its children at push, with a server-verified manager purge on the till. Reverses the old "local first" rule (design D-4); records D-8, D-15, D-21, D-22, D-27 to D-33 of that design.
- **Implementation choices:** refused duplicates live in a server-only `online_order_duplicate_sales` table rather than a JSON column, so child rows are checked by index on every push; renewals are not written to the activity log; a claim is refused (`sale_exists`) when an old app's sale already reached the cloud for a still-pending order; an expired claim offers "Claim again" in the dialog rather than reclaiming silently.
- **Canonical Docs:** `docs/superpowers/specs/2026-12-22-online-order-alerts-design.md`, `laravel-server/AGENTS.md` ("Online-order claims, snapshots and the duplicate guard"), `client/AGENTS.md` ("Online storefront orders"), `docs/state-machines/12-storefront-orders-and-intents.md`.

### DEC-028 — Device tracking Phase 1 foundation ships ahead of its remaining screens
- **Date:** 2026-12-23
- **Status:** Implemented on `feat/online-orders-device-tracking`, not yet merged
- **Decision:** device tracking Phase 1 ships complete apart from the count done summary's link to the attention panel: data model, sync, identity settlement, push rules, sold-twice incidents with capped emails and an evening summary, storefront availability, `complete` device checks, the till's writers, and the screens (product flag, Register devices with the branch check, POS picker, scan and identify-and-sell, receipts, per-device returns and transfers, attribution and Reassign, Find IMEI with timeline, conflicts with the serial and owner-only IMEI decisions, device alert email setting).
- **Implementation choices:** identify-and-sell starts from the device picker (it needs the product to choose a batch), not from a bare scan of an unknown number; Hold sale uses the existing Hold button rather than a third button on the pending strip; a cart line stores `unit_picks` (`{id, pickedBy}`) rather than the design's `unit_ids`, because the scan-only exception for unconfirmed devices needs to know how each device was picked; a device's stock label comes from its last exit movement, so a reassigned sale's wrong device reads "sold" again; the online fulfil dialog treats a fast keystroke burst as a scan.
- **Canonical Docs:** `docs/superpowers/specs/2026-12-22-individual-device-tracking-design.md`, `client/AGENTS.md` ("Individual device tracking"), `laravel-server/AGENTS.md` ("Individual devices: identity settlement and push rules").

### DEC-029 — Online device holds live only under the claim and are detected, not enforced, against offline tills
- **Date:** 2026-12-23
- **Status:** Implemented on `feat/online-orders-device-tracking` (device-tracking Phase 2 allocations), not yet merged
- **Decision:** devices picked while fulfilling an online order are held on the server through `claim/allocate`, only while the claim is live; every hold is server-confirmed and nothing is held locally. Online tills see held devices in the 60-second poll and refuse them; offline tills can't, so a held device sold at the till is kept and opens an audited reservation incident that closes when the order picks another device, is fulfilled or cancelled, or a manager closes it with a note. Once an order holds devices, `complete` must use exactly them.
- **Implementation choices:** the incident reuses `inventory_unit_conflicts` with `type = 'reservation'` and the order id in `value`, instead of a new table; an order that never allocates (a till on the Phase 1 flow) still completes with the Phase 1 per-device checks.
- **Canonical Docs:** `laravel-server/AGENTS.md` ("Individual devices"), `client/AGENTS.md` ("Individual device tracking"), `docs/state-machines/12-storefront-orders-and-intents.md`, DEC-026.

### DEC-030 — Online-order permissions and the device pull are not version-gated
- **Date:** 2026-12-23
- **Status:** Implemented on `feat/online-orders-device-tracking`, not yet merged
- **Decision:** every online-order permission check enforces 403 for every caller, and `inventory_units` is pulled by every bundle. The R1 log-only rollout (`ONLINE_ORDER_ENFORCE_PERMISSIONS`) and `LegacyInventoryUnitsPullGate` both compared `X-App-Version` with `0.0.44`, but the PWA reports `0.0.43` for every build and the number is rarely bumped, so the gates withheld the feature from new tills and could never enforce. No store takes online orders yet and the PWA catches up quickly, so there is no old-client population to protect. If a gate is ever needed, key it off the build (`X-Build-Sha`, or a capability the build declares), never the semver. Supersedes the rollout in section 8 of the online-order design.
- **Canonical Docs:** `laravel-server/AGENTS.md` ("Online-order claims, snapshots and the duplicate guard", "Individual devices"), DEC-027.

### DEC-031 — Device locks come before the first plain read
- **Date:** 2026-12-23
- **Status:** Implemented on `feat/online-orders-device-tracking`, not yet merged; needs a two-connection MySQL check
- **Decision:** `allocate` and `complete` lock the order row, then the devices named in the request in id order, before reading anything else, and retry on deadlock. Other orders' rows are read without locks. Under MySQL REPEATABLE READ the snapshot starts at the first plain read, so taking device locks first means a racing order's committed hold is visible; share-locking other orders' rows (tried first) could deadlock two orders and was removed.
- **Canonical Docs:** `laravel-server/AGENTS.md` ("Lock order for devices").

### DEC-32 — The global products catalog is read-only against stores and server-only
- **Date:** 2026-12-24
- **Status:** Implemented on `feat/global-products-catalog`, not yet merged
- **Decision:** Store `products` are read with SELECT only, identity columns only (never cost, stock or supplier; selling price was added by DEC-38, which partly supersedes the original "never price"). All `catalog_*` tables are server-only MySQL tables: no link columns on `products`, no change to `client/lib/db/schema.ts`, the sync manifest or sync push/pull. A test snapshots every table in `SyncController::PULL_TABLES` before and after refresh and admin actions. Alphanumeric barcodes normalise to null (not valid GTINs).
- **Canonical Docs:** `docs/superpowers/specs/2026-12-23-global-products-catalog-design.md`, `laravel-server/AGENTS.md` ("Global products catalog").

### DEC-33 — Catalog phase 1 is internal only; the refresh job stays off in production
- **Date:** 2026-12-24
- **Status:** Implemented on `feat/global-products-catalog`, not yet merged; production enablement awaits the owner (ACT-015, ACT-016)
- **Decision:** No publishing to clients, API, export or paid access until rights to each source (client-derived identity data, NAFDAC Greenbook) are confirmed, assessed separately for internal processing and external redistribution. `CATALOG_REFRESH_ENABLED` defaults off and gates `catalog:refresh`, `catalog:rebuild` and the schedule (and `catalog:import` in production); keep it off in production until the client agreements are confirmed to permit internal processing. Phase 2 (publishing) would extend the versioned `nafdac_catalog` download and keep the bundled `suggestions.ts` fallback.
- **Canonical Docs:** `docs/superpowers/specs/2026-12-23-global-products-catalog-design.md`, `docs/FEATURE_ROADMAP_SPEC.md` ("Global products catalog: phase 2+").

### DEC-34 — Catalog identity is family and variant, matching is conservative, corrections are permanent and reversible
- **Date:** 2026-12-24
- **Status:** Implemented on `feat/global-products-catalog`, not yet merged
- **Decision:** A family is one medicine (brand/generic, strength, form); a variant is a pack with its own barcode and NAFDAC number, so pack sizes are never collapsed. Matching groups automatically only on high confidence; a conflict outranks a high match; name similarity alone never groups; uncertain matches are shown, not grouped. Matches are disposable and rebuildable (`catalog:rebuild`); admin decisions (same, different, ignore, override incl. archive, merge) are stored permanently, win over the matcher, survive refresh and rebuild, and are undone newest-first through `DELETE /admin/catalog/decisions/{id}`. Source precedence is You > NAFDAC > Suggestions > Store; category is You > NAFDAC only.
- **Canonical Docs:** `docs/superpowers/specs/2026-12-23-global-products-catalog-design.md`, `laravel-server/AGENTS.md` ("Global products catalog").

### DEC-35 — Purging a store erases that store's catalog observations
- **Date:** 2026-12-24
- **Status:** Implemented on `feat/global-products-catalog`, not yet merged
- **Decision:** A hard store purge deletes that store's `catalog_observations`, their `catalog_matches` and its `catalog_refresh_state` (a privacy erasure, rather than the tombstone used for a deleted product). DumosRx-owned catalog tables (families, variants, field values, decisions) remain; decisions may then reference purged observations and the resolver tolerates the dangling keys.
- **Canonical Docs:** `laravel-server/AGENTS.md` ("Global products catalog"), `laravel-server/app/Services/Admin/AdminStoreDeletionService.php`.

### DEC-36 — Catalog audit rows live in a server-only `catalog_audit_logs` table
- **Date:** 2026-12-24
- **Status:** RESOLVED by the owner on 2026-12-24 (option B); implemented on `feat/global-products-catalog`, not yet merged. Supersedes the earlier platform-scoped `activity_logs` exception.
- **Decision:** Catalog decisions are audited in `catalog_audit_logs` (migration `2026_12_24_000006`), a server-only table that is not in the sync manifest and has no `store_id` column. Catalog code writes nothing to any synced table, `activity_logs` included, which is the literal reading of the catalog's "no synced-table writes" rule. Options considered: A (keep `CATALOG_` rows in `activity_logs` with `store_id` NULL, relying on the `audit_logs` pull scope) and C (no log row at all). A was rejected because it made correctness depend on the pull scope never including NULL `store_id`; C was rejected because `catalog_decisions` alone does not record who reverted what or the bulk `batch_id` per row.
- **Consequences:** The Activity Log screens (web and app) no longer show catalog actions; the audit lives only in `catalog_audit_logs` (`actor_id`, `action`, `subject_type` `catalog_decision`, `subject_id`, `batch_id`, `properties.type`). Rows created during local testing under the old exception can be moved with `php artisan catalog:audit-migrate-legacy` (dry run by default; `--apply` copies `activity_logs` rows with a `CATALOG_` prefix and NULL `store_id` and deletes them in one transaction). Nothing runs it automatically.
- **Canonical Docs:** `docs/superpowers/specs/2026-12-23-global-products-catalog-design.md` (Constraints), `laravel-server/AGENTS.md` ("Global products catalog").

### DEC-37 — Catalog runs execute as client-driven bounded batches, not queue jobs
- **Date:** 2026-12-24
- **Status:** Implemented (backend and web panel, browser-verified locally 2026-12-24) on `feat/global-products-catalog`, not yet merged
- **Decision:** The Catalog data panel's import, refresh, reconcile and rebuild actions run as `catalog_runs` rows stepped by the browser: each request executes one batch bounded by `catalog.run_budget_seconds` (15 s) from a stored cursor, and all work is idempotent so a dropped or stale run can be continued or restarted. Queue jobs were rejected because production is shared hosting with no queue worker; one long request was rejected because of the host's request time limit. One active run per action (unique `active_action`) and one step at a time per run (cache lock); 15 minutes without a heartbeat marks a run abandoned; the CLI/scheduled refresh and rebuild skip while a panel run of the same family is active. The existing production gate and commands are unchanged.
- **Canonical Docs:** `docs/superpowers/specs/2026-12-24-catalog-data-panel-design.md`, `laravel-server/AGENTS.md` ("Global products catalog").

### DEC-38 — The Super Admin catalog page shows store names and selling prices; exports decide masking
- **Date:** 2026-12-24
- **Status:** Implemented on `feat/global-products-catalog`, not yet merged; production enablement still awaits ACT-015
- **Decision:** Owner decision (sole Super Admin viewer): the catalog page may show store names and selling prices. This partly supersedes the "no prices or store names" constraint of DEC-032 to DEC-036 for the admin page and its API only. Cost, stock quantities, supplier data and customer data stay excluded everywhere. Anything exported, published, synced to devices or sold must choose its own masking per artifact and still excludes store names and prices unless that artifact's design says otherwise. The refresh now also reads and copies `products.selling_price` (SELECT only), which widens what is extracted and sharpens ACT-015. Store names, currency and demo/deleted flags are read from `stores` at query time, never copied.
- **Canonical Docs:** `docs/superpowers/specs/2026-12-24-catalog-prices-names-parsing-design.md`, `laravel-server/AGENTS.md` ("Global products catalog").

### DEC-39 — Catalog price statistics rules
- **Date:** 2026-12-24
- **Status:** Implemented on `feat/global-products-catalog`, not yet merged
- **Decision:** Statistics use selling price only, per currency and never mixed across currencies, over observations with price > 0 (0 means the store never priced it). Demo stores and soft-deleted stores are excluded. Averages use integer cents with half-up rounding (no bcmath). Prices are per base unit as each store sells it. A price-only change updates the stored price but does not trigger re-matching (the price is not in the identity fingerprint).
- **Canonical Docs:** `docs/superpowers/specs/2026-12-24-catalog-prices-names-parsing-design.md`, `laravel-server/AGENTS.md` ("Global products catalog").

### DEC-40 — Catalog name hints are conservative
- **Date:** 2026-12-24
- **Status:** Implemented on `feat/global-products-catalog`, not yet merged
- **Decision:** Strength and form parsed from a product name (`CatalogNameHints`) fill only blank observation fields and are never persisted over store values. A hint reaches `high` only when the remainder name tokens are identical and exactly one candidate family has equal strength and form; with several qualifying families the result stays `possible`. A name that contradicts a stored strength or form disables hints for that product. Bare numbers are never strengths ("Mixtard 30", "Augmentin 625"). Units are not reconciled (`0.5g` vs `500mg`).
- **Canonical Docs:** `docs/superpowers/specs/2026-12-24-catalog-prices-names-parsing-design.md`, `laravel-server/AGENTS.md` ("Global products catalog").

### DEC-41 — Catalog retail matching exists but is disabled and dry-run only
- **Date:** 2026-12-24
- **Status:** Implemented on `feat/global-products-catalog`, not yet merged; the looser rule is an open owner decision (ACT-026)
- **Decision:** `CatalogRetailMatcher` (ordinary retail goods whose names carry no strength or form) is not wired into `CatalogMatchService` and returns `disabled` unless `CATALOG_RETAIL_MATCHING_ENABLED` is true (default false); `catalog:retail-dry-run` reports what it would do using SELECT only. A local dry run on real data (APP_ENV=local, database `dumosrx`, 2026-12-24) found 1,074 possible matches, 761 retail-shaped and 0 that would group: items with exactly equal names already share an identity key and group as `high`, and every remaining retail item differs from its candidate by a token (size codes such as `m/s`, pack sizes in the name such as `45g`, typos). A looser rule (equality after dropping pack sizes and size codes from names) is NOT built.
- **Canonical Docs:** `laravel-server/AGENTS.md` ("Global products catalog").

### DEC-42 — Catalog bulk review actions: explicit items, one batch, one-step undo
- **Date:** 2026-12-24
- **Status:** Implemented (backend and web) on `feat/global-products-catalog`, not yet merged; not browser-verified (ACT-029)
- **Decision:** Possible matches support confirm, keep as separate product and ignore on up to 50 explicitly named observations; there is no "ignore all". `keep_separate` and `new_product` are the same operation. Each apply is one transaction, each item an ordinary decision tagged with one `batch_id`, and one DELETE undoes the whole batch. Undo safety: the auto family/variant a batch created is deleted only if no other observation, match or later decision uses it, in either undo order; an archived family that keep-separate re-activated stays active until the next rebuild. Items already grouped, ignored or separate, or without exactly one candidate, are skipped with a reason rather than failing the batch.
- **Canonical Docs:** `laravel-server/AGENTS.md` ("Global products catalog"), `web/AGENTS.md` ("Admin Global Products catalog page").

### DEC-43 — Catalog exceptions are reported sanitised
- **Date:** 2026-12-24
- **Status:** Implemented on `feat/global-products-catalog`, not yet merged; gap reduced: a global Sentry `before_send` now redacts uncaught query exceptions, log files remain (A-492, ACT-028)
- **Decision:** Catalog catch sites report `CatalogSafeReport::sanitize($e)`, so no SQL, bindings, product names or prices reach Sentry or logs (a `QueryException` message embeds its bound values). Exceptions that escape outside those sites (commands, scheduler) still reach local logs raw, but `SentryRedactor::beforeSend` strips SQL from any query exception in Sentry events.
- **Canonical Docs:** `laravel-server/AGENTS.md` ("Global products catalog").

### DEC-44 — All catalog audit writes go through one seam
- **Date:** 2026-12-24
- **Status:** Implemented on `feat/global-products-catalog`, not yet merged
- **Decision:** Every catalog audit write goes through `CatalogAudit` (`record` for decisions, `export`/`updateExport` for exports, DEC-45, `copyLegacy` for the legacy migration command), so the audit target is chosen in one place. Since DEC-036 was resolved (option B) it writes only to `catalog_audit_logs`; a source scan test fails if catalog services or `AdminCatalog*` controllers reference `ActivityLog`.
- **Canonical Docs:** `laravel-server/AGENTS.md` ("Global products catalog").

### DEC-45 — Catalog export: identity-only by default, prices and store names opt-in per export, CSV from the server, XLSX in the browser, audited, injection-safe
- **Date:** 2026-12-24
- **Status:** Owner decision of 2026-12-24; implemented (backend and web) on `feat/global-products-catalog`, not yet merged; not browser-verified
- **Decision:** A Super Admin can export the catalog (one row per variant, the current list filters) as CSV or XLSX. An export is the data-egress boundary DEC-38 deferred, so masking is chosen per export: identity columns and a store count by default, with "Include price statistics" (per-currency min/avg/max and priced stores, DEC-39 rules) and "Include store names" (non-demo, first 20 then "+N more") as explicit, unchecked-by-default opt-ins behind a "don't share outside DumosRx" warning. In the UI both CSV and XLSX are assembled in the browser from the audited paged JSON feed (XLSX with `exceljs`, because the server has no spreadsheet library or declared `ext-zip`), so a file is only saved after the last page arrives and a failed page saves nothing: a truncated export can never look successful. The server's streamed CSV (`format=csv`) remains as the scripted/API path, audited the same way, and signals failure in-band only: a mid-stream error is reported sanitised, the file ends with an `EXPORT FAILED: this file is incomplete. Do not use it.` row and the audit row records `completed: false` with the rows written (the worker is never killed and the connection is not aborted). Both browser formats hold all rows in memory (XLSX is practical to about 20k rows, CSV well past 50k). Each export writes exactly one `CATALOG_EXPORT` row to `catalog_audit_logs` with the options, filters and row count and no exported data; JSON continuation pages reuse the audited options. Every text cell starting with `=`, `+`, `-`, `@`, tab or CR is prefixed with `'` on both sides. Starts are throttled to 6 a minute per admin. The audit row's `row_count` is kept for both paths (the stream on completion or failure; the browser feed adds each served page's rows and sets `completed` when the last page is served). A live `export_id` can be replayed by the same admin for its 60 minute window without a new audit row (same data, same actor, options cannot be widened); accepted. `store_count` counts like the list page (demo and soft-deleted stores included) while `priced_stores` and store names exclude them. `exceljs@4.4.0` pulls `unzipper` (Zip Slip, high) and `uuid` (moderate) advisories; neither is reachable from a write-only workbook build in the browser, recheck when exceljs ships a fix (ACT-032). Supersedes ACT-025 and part (2) of ACT-026; who may receive an export stays open (ACT-031).
- **Canonical Docs:** `laravel-server/AGENTS.md` ("Global products catalog", Export), `web/AGENTS.md` ("Admin Global Products catalog page", Export).

### DEC-46 — Stores do not see admin impersonation or suspension rows (owner decision pending)
- **Date:** 2026-12-24
- **Status:** Interim ruling by the coordinator, reversible; awaiting the owner's decision (transparency vs support trust)
- **Decision:** `ADMIN_IMPERSONATION`, `ADMIN_IMPERSONATION_END`, `ACCOUNT_SUSPENSION` and `ACCOUNT_UNSUSPENSION` rows carry `store_id` so they show in the admin Store Details activity, but they are excluded from the store devices' `audit_logs` pull and from `/dashboard/summary` recent activities. Separately, the dashboard never serialises an actor's user record (names only) and hides super-admin actors (`visibleToCurrentOperator`). To reverse, drop an action from `ActivityLog::ADMIN_ONLY_ACTIONS`; rows already written then sync on the next full pull.
- **Canonical Docs:** `docs/ADMIN_IMPERSONATION.md` ("Audit rows"), `laravel-server/AGENTS.md` ("Admin: owner vs. staff accounts").
- **Phase 6 note (2026-12-25, O11 default):** widened to the admin-issued sign-in rows: `ADMIN_ONBOARDING_LINK_ISSUED`, `ADMIN_DEMO_LINK_ISSUED`, `TILL_RELINK_CODE_ISSUED_BY_ADMIN` (its description carried the admin's email to the store's dashboard) and the new redemption rows `ADMIN_ONBOARDING_LINK_USED` / `ADMIN_DEMO_LINK_USED`. Also applied to the store Activity log (`GET /logs`) and the non-super-admin `GET /alerts`. New relink rows no longer put the admin's email in the description, but relink rows already synced to devices keep it: nothing tombstones or scrubs existing device copies. Reversible the same way.

### DEC-47 — Admin "New password" sends the forgot-password reset link instead of creating a temporary password (D3)
- **Date:** 2026-12-24
- **Status:** Owner decision D3 from the stores-and-users redesign; implemented on `feat/global-products-catalog` (A-497), not yet merged
- **Decision:** The admin action emails the same reset link as forgot-password (60 minutes, single use) and never generates, stores, emails or returns a password. The current password keeps working until the link is used, so for a compromised login the admin must also turn off sign-in or revoke sessions. A user with no email gets a 422; there is no password fallback. The audit row, notification and link are written in one transaction, which also rolls back queued mail only while `QUEUE_CONNECTION=database`; set `after_commit` on the queue connection before moving to redis or sqs.
- **Canonical Docs:** `laravel-server/AGENTS.md` ("Admin "New password": a reset link, never a password (A-497)"), `docs/FIXED_BUGS.md` A-497.

### DEC-48 — "Needs you first" leaves out dormant, never-paid, test and suspended stores (owner decision pending)
- **Date:** 2026-12-24
- **Status:** Ruled by the coordinator for the stores-and-users redesign phase 4; owner confirmation pending; reversible (one `match` in `StoreStatusSnapshotWriter::needsRank()` and one config value, no schema change)
- **Decision:** A lapsed owner ranks 2 only if they ever held a non-trial subscription or their last subscription ended under 30 days ago. Offline ranks 2 only while the last contact is over 48 hours and under 30 days old (exactly 48 hours and exactly 30 days both rank 4); beyond that the store is dormant and ranks 4. Test and Suspended stores always rank 4. The 30 days is `store_status.needs_you_max_age_days`. Without this, every abandoned trial and long-dead store held rank 2 for ever and could fill page 1 of the list.
- **Canonical Docs:** `laravel-server/AGENTS.md` ("Store status and sync state (one function)").

### DEC-49 — One server function decides a store's sync state and its five-word status; the list reads a cache
- **Date:** 2026-12-24
- **Status:** Owner decisions D1, D2 and O1–O6 from the stores-and-users redesign phase 4; implemented on `feat/global-products-catalog`, not yet merged
- **Decision:** `StoreStatus/` (server) is the only place that decides sync state (`stuck`, red/amber differs, offline, catching up, stopped reporting, no local copy, not measured, agrees) and the status (Sync failing / Offline / Setting up / Quiet / Selling); the web renders it and holds no sync logic. D1: there is no per-attempt log, so "Sync failing" means a stuck queue report or a whole-push `server_error`/`store_limit_exceeded` rejection since the last accepted push, both within 24h (the handoff's "last 3+ attempts failed" is not measurable server-side and was dropped). D2: the list sorts and counts from a server-only `store_status_snapshots` table refreshed after pushes and refusals (throttled to 5 minutes), report deletions, subscription and store changes, and hourly. Thresholds: red stock = value off by more than 1% (O4: records mismatches are amber); a device silent for 14 days leaves the badge, separate from the 48h "not comparable" rule; a selling weekday has a sale in 2 of the last 4 weeks (O5). O2: Offline over 48h ranks 2, Setting up over 3 days ranks 3 (narrowed by DEC-48). O3: the list shows Suspended in place of the status, which is still computed. O6: production migrates and backfills only with clearance (ACT-036).
- **Canonical Docs:** `laravel-server/AGENTS.md` ("Store status and sync state (one function)", "Server-side sort and filter"), `web/AGENTS.md` ("The badge"), `docs/DEVICE_TABLE_AGREEMENT.md` ("What the operator sees"), `docs/FIXED_BUGS.md` A-511.

### DEC-50 — A manual plan payment extends from the paid-to date, also when the plan changes; trials are not paid time
- **Date:** 2026-12-25
- **Status:** Owner confirmation pending. O2, O3 and O4 are the phase 5 plan's recommended defaults, not owner rulings; implemented as such on `feat/global-products-catalog` (A-513), not yet merged; reversible in `ManualPlanActivation::newEndDate()`
- **Decision:** O2: a payment recorded by an admin runs the chosen plan from now to the later of now and the owner's paid-to date, plus the month or year bought; the days left on the old plan carry over to the new one. O3: the dialog's "Starts" is read-only and no subscription row is future-dated. O4: "How they paid" is Transfer, Cash, Card (POS), Mobile money or Other, stored in `payment_transactions.metadata.payment_method` (nullable; older bundles send nothing). A running free trial is not carried over: the paid plan starts now and the trial ends. Grant trial keeps refusing to cut short a longer paid plan. Plans belong to the owner, so the change applies to every one of their stores. Online checkout renewals do not follow this yet (A-514). **For the owner to choose:** on a plan change the remaining paid days carry over to the new plan unchanged, day for day. An upgrade therefore gives premium time at the old plan's price: an owner with Starter yearly paid to December 2027 (₦30,000) who pays one Enterprise month (₦15,000) on 25/12/2026 gets Enterprise to January 2028. The alternative is proration: convert the remaining value at the new plan's daily rate, so those Starter days become fewer Enterprise days (and a downgrade becomes more days). The dialog says "The days left on {plan} carry over" either way, so the admin sees it before recording.
- **Canonical Docs:** `laravel-server/AGENTS.md` ("Manual plan activation keeps the paid days"), `docs/FIXED_BUGS.md` A-513.

### DEC-51 — The store Sync tab shows one row per device from the server's own verdicts (owner decisions pending)
- **Date:** 2026-12-25
- **Status:** Owner confirmation pending. O1–O10 are the stores-and-users phase 7 plan's defaults, not owner rulings; implemented as such on `feat/global-products-catalog`, not yet merged; each is reversible in the web wording or `config/store_status.php` without a schema change
- **Decision:** O1: amber = any unit or batch difference; red = also a value difference above 1% of the larger of cloud and device stock at cost at report time, or any stuck change; a value-only difference stays "Match" and the compare panel says "Cost prices differ". O2: no stock at cost, and no "no cost price" inference, for admins who are not super admins (colours still shown); the legacy `stock-divergence` endpoint keeps values for one release, then gets gated. O3: Remove forgets the device's three reports and logs it; it doesn't revoke the device or its sign-in, and is offered only for stopped devices. O4: the App column says "Older build" from the build hash, never "N versions behind". O5: "{n} waiting", not "sending now", since the server only knows what was queued at report time. O6: the stopped group dates show dd/MM/yyyy without the time (the time is in the tooltip), on purpose against the timestamps rule. O7: the Remove confirm says how many changes were waiting at the last report and that Remove doesn't lose them. O8: Last 7 days uses UTC days, as `sync_health_daily` is stored, unlabelled. O9: the Sync Settings card left the Sync tab; its data stays in the payload. O10: a stuck count of exactly 50 from an old client reads "50 or more" until the device updates (A-517).
- **Canonical Docs:** `web/AGENTS.md` ("Store Sync tab: one row per device"), `laravel-server/AGENTS.md` ("Store status and sync state (one function)"), `docs/DEVICE_TABLE_AGREEMENT.md` ("What the operator sees").

### DEC-52 — The store Activity tab shows one event per sale, merged across cashiers (owner decisions pending)
- **Date:** 2026-12-25
- **Status:** Owner confirmation pending. O1, O2 and O4–O7 are the stores-and-users phase 8 plan's defaults, not owner rulings; the server side is implemented as such on `feat/global-products-catalog`, not yet merged; O3 is web-only.
- **Decision:** O1: back-to-back sales on the same store-local day merge into one line across cashiers, with per-cashier counts (top 3, then "+N more"); any other event between two sales starts a new line. O2: sync events ("sync stopped", conflicts) stay out of the feed. O4: event times are store-local 24-hour `HH:mm` from the server, with ISO instants for the tooltip. O5: no device line, because audit rows don't record the device. O6: sale totals for super admins only. O7: a stock count reads "Stock count, N products changed", because only changed products are written. O3: no "See sales/count/prices/delivery" links, because no admin page shows a store's sales, counts or deliveries; Raw log is the way in (web, built that way). The web also puts Payments beside Activity from `xl`, not `lg`, so the feed is not squeezed at 1024.
- **Canonical Docs:** `laravel-server/AGENTS.md` ("Store Activity tab: one event per sale"), `web/AGENTS.md` ("Store details is five tabs…", `activity`).
