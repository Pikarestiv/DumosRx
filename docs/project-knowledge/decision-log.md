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

### DEC-032 — An admin can queue one plan behind the current one; ending a trial starts it
- **Date:** 2026-12-25
- **Status:** Implemented on `feat/admin-plan-scheduling-end-trial`, not yet merged
- **Decision:** `activate-plan` takes `start` = `now` (default, unchanged: expires every active row and starts now) or `after_current`, which creates the paid row with the new `subscriptions.status = 'scheduled'`, `start_date` = the latest-ending current row's `end_date` and `end_date` one month/year after that, leaving the current row untouched. A new status rather than an `active` row with a future `start_date`, so every reader that filters `status = 'active'` (metrics, worklists, reminders, license verification) ignores the queued row without being edited. The resolver reads `status IN ('active','scheduled') AND start_date <= now`, so the handover happens on the exact second with no gap even if `subscriptions:activate-scheduled` (every five minutes) has not flipped the row yet. **One queued plan per account**: a second `after_current`, an `activate-plan` `now` and a `grant-trial` are all refused with 422 while one is queued, because each would overlap the queued term and the resolver would then hide part of it; there is no cancel action yet (an admin who queued by mistake has to wait for it to start, or end the trial in front of it). `end-trial` expires the active trial with `end_date = now`; a plan queued behind it moves forward to the end of the latest row still covering the account (or starts immediately when nothing does) and keeps its full term (both dates shift), so no Free gap opens; with nothing covering and nothing queued the account drops to Free with no grace. `assertNothingScheduled()` locks the owner's `users` row first so two concurrent requests cannot both queue a plan. The payment row and referral reward are recorded at activation time, because the money was received then.
- **Canonical Docs:** `laravel-server/AGENTS.md` ("Scheduled plans and ending a trial from admin"), `web/AGENTS.md` ("Subscriptions (Phase 3, 2026-10-07)"), `docs/state-machines/10-store-licensing-and-fleet.md`.

### DEC-033 — Storefront size groups are paged by dish on the server, behind an opt-in flag
- **Date:** 2026-12-26
- **Status:** Implemented on `feat/storefront-size-group-cards`, not yet merged
- **Decision:** the storefront menu shows one card per `variant_group` with size chips (hybrid of chips and a picker; chips alone or a picker alone were rejected). Grouping happens in the catalog endpoint, not the browser, so a dish is never split across the 50-item pages and totals and category counts count dishes. The grouped shape (a dish item carrying `sizes`) is opt-in with `?group=sizes`; without it the response only gains the additive `variant_group` field, so older cached web bundles are unaffected, and `ids=` lookups stay flat for cart repricing. The POS still shows sizes separately. Addendum 2026-12-28 (`feat/storefront-featured-size-groups`): the home page's landing list takes the same opt-in flag (`GET /storefront/{slug}?group=sizes`, always sent by the web build) and returns dishes, capped at 50 dishes with every listed size of each, and `product_count` by dish. A dish ranks in stock first when any size is, then by the sum of its sizes' best-seller scores (its total sales, not its best size), then name. The nightly featured hash is taken over the top 8 dishes.
- **Canonical Docs:** `docs/superpowers/specs/2026-12-26-storefront-size-group-cards-design.md`, `laravel-server/AGENTS.md` ("Storefront size-group cards"), `web/AGENTS.md` (storefront chrome, "Size-group cards").

### DEC-034 — A manual activation's rebate is recorded beside the cash, never added to it
- **Date:** 2026-12-27
- **Status:** Implemented on `feat/admin-plan-rebate`, not yet merged
- **Decision:** the admin Activate Paid Plan dialog takes an optional rebate (₦) and a short reason (max 120). They land on the activation's `payment_transactions` row as `rebate_amount` / `rebate_reason` (nullable; `NULL` = no rebate, old rows included). `amount` keeps meaning the cash received, so revenue totals and every revenue/analytics query keep summing `amount`, and the referrer's reward stays a percentage of `amount` only, never cash plus rebate (a rebate is money the platform did not receive). A reason is required when the rebate is above zero; a reason with no positive rebate is rejected with a 422 rather than silently dropped, and a rebate of 0 is stored as no rebate. A positive rebate is at least ₦0.01 with at most 2 decimal places (no exponent notation) and at most ₦9,999,999,999.99, the `decimal(12,2)` column limit, so a sub-kobo value can never be stored as 0.00; the dialog applies the same rules. Reasons are trimmed of Unicode spaces and the BOM on both sides. Same authorisation as the activation itself (`grant_trials` or super_admin). A plan queued with `after_current` carries its rebate because its payment row is written at queue time and is the same row once the plan starts. The store owner's own Billing history shows the rebate and its reason: it is their discount, not internal data, and the dialog says so under the reason field. Rebates are shown with kobo when they have any (₦12,500.50); `amount` formatting is unchanged.
- **Example:** an Enterprise trial store paid ₦50,000 after a ₦30,000 referral rebate: `amount` 50,000, `rebate_amount` 30,000, revenue counts 50,000, a 10% referral reward is ₦5,000.
- **Canonical Docs:** `laravel-server/AGENTS.md` ("Rebates on manual plan activation"), `web/AGENTS.md` ("Subscriptions (Phase 3, 2026-10-07)").

### DEC-035 — Memorable demo slugs work only off production
- **Date:** 2026-12-29
- **Status:** Implemented on `feat/dev-demo-slug`, not yet merged
- **Decision:** a demo store may carry a short `demo_slug` so `{app}/start/<slug>` signs in as its owner, but only when the server is not running in production (`app()->isProduction()` is false). Production answers every slug with the key path's uniform 404 and refuses to set one (422). The 48-character `#key=` link is unchanged and remains the only demo link on production. Reason: a slug is meant to be remembered and typed, so it is guessable and carries none of the key's secrecy; that is acceptable only where the store data is fake (dev and staging). A 10-requests-a-minute per-IP limit on slug requests slows guessing. No separate dev-only credential path was added: a slug works only for stores flagged `is_demo`, and dev accounts are not flagged automatically.
- **Canonical Docs:** `docs/ADMIN_IMPERSONATION.md#demo-login-links`, `laravel-server/AGENTS.md` (`POST /auth/demo-link/consume`), `client/AGENTS.md` ("Sign-in links").

### DEC-036 — Linking a device to another store never deletes unsynced sales by accident
- **Date:** 2026-12-29
- **Status:** Implemented on `fix/store-switch-never-deletes-unsynced-sales`, not yet merged
- **Decision:** a device keeps its data when any of its stores belongs to the account signing in (another branch on the device, or a branch of the same account not on it yet). Otherwise the new account's token stays in memory until the wipe is confirmed, so Cancel or closing the app leaves the old one. Unsynced sales and changes are counted locally (offline); cloud-refused changes count as unsynced. The dialog offers **Sync them first** (old token, old store) and **Cancel**; **Delete and continue** appears only after a sync was tried and failed, and needs the PIN of an owner or admin on the device, because the screen is reachable from a locked device with any DumosRx account. The counts are read again right before deleting. Nothing unsynced keeps the short confirm.
- **Why:** customers run several branches on one device, and the old check compared only the first local store, so linking the second branch wiped both. Holding the token back also closes a silent loss: a push of the old store's rows under the new account's token is refused `permission_denied`, which the client drops and settles as if delivered.
- **Canonical Docs:** `client/AGENTS.md` ("Store switch guard"), `docs/state-machines/06-device-linking-and-till-sessions.md`.

### DEC-037 — An owner resets a forgotten PIN with their email and password, online only
- **Date:** 2026-12-29
- **Status:** Implemented on `feat/owner-pin-reset`, not yet merged
- **Decision:** "Forgot PIN?" on a `store_owner`'s lock screen asks for their DumosRx email and password and a new PIN, saves it through `POST /profile/set-pin` using a throwaway sign-in that is logged out at once, then updates that user's local hash and signs them in. The device's token, cloud link, branch and data are never touched, and the signed-in account must be the selected profile. It needs internet; normal unlock stays offline. Other roles still ask an admin (Settings > Staff), including admin-role staff with a password: they have an owner who can do it. Wrong passwords have their own counter.
- **Canonical Docs:** `client/AGENTS.md` ("Owner PIN reset from the lock screen"), `laravel-server/AGENTS.md` ("`POST /profile/set-pin`: the owner's forgotten-PIN reset").

### DEC-038 — The auto-sync daemon lives in the dashboard layout, and the sidebar pill stays until that has been live
- **Date:** 2026-12-29
- **Status:** Implemented on `refactor/auto-sync-daemon-in-layout`, not yet merged
- **Decision:** step 1 of the dashboard redesign's sync work (brief section 2). Exactly one auto-sync daemon runs, from `<AutoSyncDaemon />` mounted once in `DashboardLayout`; every sync indicator only displays and runs Sync now, and their run state is one shared store. Nothing visible changes, except that settings pages now auto-sync too (they mounted no indicator before) and a phone runs one daemon instead of up to three. Step 2 (the header sync button on every page) and step 3 (removing the sidebar pill) are separate changes, and step 3 must wait until this has been live without problems.
- **Canonical Docs:** `client/AGENTS.md` ("The sync indicator").

### DEC-039 — One definition of expired, expiring, out of stock and low for counts, badge and lists
- **Date:** 2026-12-29
- **Status:** Implemented on `fix/shared-expiry-and-stock-attention-counts`, not yet merged
- **Decision:** an **expired** batch is active (`is_active` 1 or NULL), holds stock (`quantity > 0`) and is dated before today's **local** date; an **expiring** batch is the same, dated from today to today plus the shop's `expiry_warning_days` (default 90). The predicates live once in `client/lib/db/queries/stock-attention-sql.ts`. Needs attention counts **products**, not batches, so every count equals the length of the catalog list its button opens; `getStockAttention()` also returns the expired and expiring **batch** counts, the expired stock value and the nearest expiry date for the row's second line. **Out of stock** and **low** only cover items sold in the last 30 days, tracked, with a reorder level above 0; on hand uses the sale path's dispensable rule (active, not past `date('now')`). The full low-stock list stays on the catalog's Low Stock filter and in Reports. The sidebar Inventory badge is expired plus out-of-stock-and-sold, uncapped.
- **Canonical Docs:** `client/AGENTS.md` ("Shared expiry and stock attention definition"), `docs/FIXED_BUGS.md` (A-521).

### DEC-040 — The dashboard's Sales today is gross, like Daily close; refunds show beside it
- **Date:** 2026-12-29
- **Status:** Data layer implemented on `feat/dashboard-today-data-layer`, not yet merged; the dashboard cards are a separate change
- **Decision:** "Sales today" on the dashboard and "Total sales" on Daily close are the same gross figure (sum of the day's sales, refunds not taken off). Refunds show beside it, never inside it, and Daily close gains a "Sales after refunds" line (gross minus refunds). The dashboard's payment split is gross too and uses the same split rule as Daily close's on-screen method cards (`daySalesTotals` / `salePaymentParts`), so refunds never change it and the parts always add up to Sales today. A refund keeps being charged to the original sale's method in Daily close's cash figure for now; recording how a refund was actually paid (cash, transfer, card) is deferred, and until then "cash expected" is wrong whenever a transfer or card sale is refunded in cash. Anyone without `view_reports` gets only their own numbers (the same rule that sends them from Daily close to My day), and My day opens with `process_sales` or `run_daily_close`.
- **Canonical Docs:** `client/AGENTS.md` ("Dashboard Today data and Daily close's Sales after refunds"), brief in `refs/UI-UX-focused-redesigns/dumosrx-dashboard-291226-130025/`.

### DEC-041 — One header sync badge on every page, saying when the last sync is over a day old
- **Date:** 2026-12-29
- **Status:** Implemented on `feat/dashboard-header-and-sync-button`, not yet merged
- **Decision:** step 2 of the dashboard redesign's sync work (brief section 2, after DEC-038). The POS's `SyncIndicator variant="badge"` is the one header sync button: in the dashboard header on desktop and phone (beside the greeting on phones) and in the settings header, because settings pages have no dashboard header or sidebar and showed no sync state at all. Exactly one badge mounts per page; no second component was built. When the last sync is more than 24 hours old and nothing is waiting, the badge says "Synced 3 days ago" in grey instead of the bare Up to date, Offline or Can't reach cloud badge; counts, stuck, sign-in and syncing keep their own text. The sidebar pill is unchanged (step 3 removes it once DEC-038 has been live without problems). On phones the dashboard header drops New Sale. Header tap targets are 44 px on touch, reversing the 36 px assistant and bell from 2026-11-22.
- **Canonical Docs:** `client/AGENTS.md` ("Dashboard header", the "Badge" bullet under sync activity).


### DEC-042 — One dashboard page with permission checks; Needs attention replaces the Action Center's stock cards
- **Date:** 2026-12-29
- **Status:** Implemented on `feat/dashboard-redesign-core`, not yet merged; header, recent activity, setup and tip cards are parallel changes
- **Decision:** the dashboard is one page whose sections each check permissions, not a separate staff dashboard. Anyone without `view_reports` sees only their own figures (Your sales today, Cash taken), a "To do" list of online orders and the **store's** parked sales (not per-user, because the customer may come back to a different cashier), a Daily close card to `/my-day` and their own sales today; none of the store-wide sales, profit, stock value or activity reads run for them. Profit and Stock value need `view_financial_reports` and are left out, never shown locked. "Orders today" is gone (it was the sale count on Sales today, and it leaked a store-wide count to staff). Needs attention lists expired, online orders (hidden offline), out of stock, expiring and low, in that order, only when non-zero; unsent changes stay with the sync button. Quick actions are six (Scan, Add stock, Daily close, Reorder, Add expense, Reports), three per row, filtered by permission; "End of Day" is renamed Daily close. Branches today is left out until a server endpoint exists.
- **Canonical Docs:** `client/AGENTS.md` ("Dashboard page: Today cards, Needs attention, Quick actions, staff view"), DEC-039, DEC-040.

### DEC-043 — Dashboard activity says what happened; setup and tips are small, dismissible, per-user cards
- **Date:** 2026-12-29
- **Status:** Implemented on `feat/dashboard-activity-setup-tip-cards`, not yet merged
- **Decision:** Recent activity is grouped by local day and names the thing (first item and quantity, supplier, product), then method or status and who; a minus sign and red only when money went out (refunds, expenses), an unreceived order's amount in grey, no amount on a new product. Sales staff without `view_activity_log` load only their own rows. Finish setting up (Business info, Expiry dates, Install) is for `manage_store_settings`; its ✕ hides it for that user on that device for 30 days. The always-on trial card goes: the trial is the setup card's first row, only in the last 7 days and only with `manage_billing`. The tip card shows one tip a day (date + user, no "already used" tracking), its ✕ hides tips until the next day, tips outside the user's permissions are skipped and plan-locked tips show only to people who can upgrade. Tip text is kept to 120 characters.
- **Canonical Docs:** `client/AGENTS.md` ("Dashboard Recent activity, Finish setting up and the daily tip").
