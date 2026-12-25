# Action Register

Non-code follow-ups, validations, business outreach, and operational commitments. Do not duplicate code implementation checklists or bug trackers here.

## Open Actions

### ACT-039 — Clear the Landing Page Redesign for Launch
- **Source:** Landing page redesign brief (`refs/DumosRx-landing-page/brief.md`, 2026-12-25); page built on `feat/landing-page-revamp`
- **Owner:** Founder
- **Status:** Open
- **Priority:** High
- **Outcome needed:** Every item in the brief's "Before it goes live" list is done or removed from the page:
  - Cynthia and Favour approve, word for word, what the page reports about them (no quote marks unless they send their own words), and Cynthia is happy with "they kept failing her" being public.
  - Their photos, if they want them (the page currently has no photo circles).
  - A card for Chiamaka once she has something to say.
  - Confirm remote help is offered on every plan, and in which hours.
  - Cutis and Divamax agree to have their stores shown and linked.
  - "1,928 beauty products" (a 25/12/2026 count): load it live or remove it.
  - Swap `public/images/landing/logo-white.webp` (made from `logo-white.png`) for the original logo file in white.
  - Analytics events: trial click, WhatsApp click (with section), demo used, plan tab.
  - Confirm the Enterprise backup wording ("15 minutes or less"; the code's interval is 0, meaning on every change) and the live Pro interval (seed says 30 minutes, the admin defaults and till fallback say 15).
  - Brief's "Fix elsewhere": FAQ payment methods and "end-to-end encryption" claims, support hours vs Enterprise "24/7 support", label the support number vs the WhatsApp sales number, and the word "Till" in the FAQ and guides. The Billing plan cards (`web/lib/constants/subscription-plans.ts`) still say Starter syncs every 30 minutes and Enterprise is "real-time", which the seeded config does not match.

### ACT-038 — Send the 2026 Year-in-Review Email
- **Source:** `wrapped:send` command (2026-12-24)
- **Owner:** Founder
- **Status:** Open
- **Priority:** Medium
- **Outcome needed:** Between 25/12/2026 and 01/01/2027, send every qualifying store owner their 2026 year in review. Run from `laravel-server/` on the production server shell, in this order:
  1. **Preview who would get it (sends nothing):** `php artisan wrapped:send --all --dry-run`. Check the table: owner, store, numbers, skip reasons.
  2. **Test with real data, to yourself only:** `php artisan wrapped:send --store=<STORE_ID> --to=<you@example.com>`. Repeat per test store. For an owner with several stores use `--user=<OWNER_ID> --to=<you@example.com>`. The subject gets a `[TEST] ` prefix; the owner is never mailed and never marked as sent. Look at it on a phone.
  3. **Send to specific owners (optional):** `php artisan wrapped:send --store=<STORE_ID>` or `--user=<OWNER_ID>`; both can be repeated. Add `--dry-run` first to check.
  4. **Send to everyone:** `php artisan wrapped:send --all`. Without `--all` or a filter the command refuses and sends nothing.
  5. **If any send fails:** re-run the same command. Owners already mailed are skipped, the rest are retried.
  - **Do not run `php artisan cache:clear`, deploy, or change the cache driver between runs:** each can delete the `wrapped:2026:sent:{owner id}` markers (kept 90 days), and a re-run would then mail owners again. Every real send is also logged as `Year-in-review email sent` in `storage/logs`, so you can see who was mailed. If a send prints "could not record it", do not re-run for that owner.
  - **What counts:** completed and part-paid sales (only the amount received on part-paid ones), minus refunds; unpaid (`pending`), failed and refunded sales are excluded.
  - **Who is skipped:** blank or `@local.dumosrx.com` emails, inactive users, owners already mailed, owners with no counted 2026 sale.
  - **Needs:** the command must be deployed to production first (`dev` → `main`); no migration is involved. Production sends need the founder's own clearance. Nothing has been sent from any environment yet. Technical detail: "Year-in-review email" in `laravel-server/AGENTS.md`.

### ACT-014 — Run a Personalised Field-Sales Campaign in Awka and Amawbia (Not a Bulk Message)
- **Source:** Owner chat with ChatGPT about cold outreach to businesses found on billboards (2026-12-23)
- **Owner:** Business
- **Status:** Open
- **Priority:** Medium
- **Outcome needed:** Secure about five demos from the first batch instead of broadcasting. Phone numbers stay in a private sales spreadsheet, not in this repo.
  - **Approach (preferred by the owner):** introduce DumosRx in one short message, then ask two questions: do they use any software for sales and inventory today, and what challenges or limits have they hit with it. The answers double as market research. Do not push a switch from an existing system; ask what they wish it did better, which is where DumosRx differs. Ask the owner or manager, and get permission before sending follow-up details on WhatsApp.
  - **Not a bulk send:** no bulk WhatsApp or SMS blast to the whole list. Reasons raised: unsolicited bulk messages risk blocks or restrictions on the business WhatsApp number (WhatsApp's business messaging policy expects recipient permission), Nigerian data protection guidance treats direct marketing as needing consent, and generic broadcasts convert poorly. Both policy points came from the chat and are unchecked: verify the WhatsApp Business Messaging Policy and the NDPC 2025 General Application and Implementation Directive before quoting them.
  - **Priority order:** pharmacies first (Amawbia cluster: Nistel, Makhillz, Greenlyne, Right Health; plus Pharmcore in Awka; then Joez, Picadaily, Pharm Ezumike, Resol), then Magduke Pharmaceutical (establish whether it runs retail outlets or wholesale), then supermarkets (Roselife, Anabel Maranatha), then gadget shops (Exodus Homes & Gadgets, Samtop Gadgets, RBTech), and telecom retailers last (Bigwiz, Maranatha Communications). Start with five pharmacies. Exodus and Samtop are already known on WhatsApp, so a normal business conversation is fine.
  - **Open gaps:** UPS Pharmacy (Amawbia) and Man of God Pharmacy (Awka) still have no contact number. A few numbers were noted with question marks and need verifying. Two numbers at one business are one lead, not two.
  - **Pitch variants:** pharmacy (sales, stock, expiry tracking, low-stock alerts, staff monitoring, remote monitoring) versus supermarkets and gadget stores (general retail POS, inventory and the online storefront).
  - **Tracker columns:** business, location, phone, decision maker, current system, pain point, status (not contacted, visited, interested, demo scheduled, converted), WhatsApp permission, next follow-up.
  - **Record the answers:** write real answers into `customer-insights.md` as they arrive (anonymised, never invented). Combine with the referral programme and personal introductions.

### ACT-013 — Put the API Behind Cloudflare Proxy (Carrier-IP Firewall Blocks)
- **Source:** Cutis Aesthetics sync failures on an MTN 5G ODU router (2026-12-22)
- **Owner:** Platform
- **Status:** Open
- **Priority:** Medium
- **Outcome needed:** Cloudflare runs DNS for `dumosrx.com` but `api.dumosrx.com` is DNS-only (grey cloud): it resolves straight to the Namecheap origin (68.65.120.126), with no `cf-ray` header, so the host firewall sees carrier IPs and can block shared MTN addresses. Plan: (1) turn on the proxy (orange cloud) for `api`; (2) set SSL/TLS to Full (strict), the origin Sectigo cert is valid; (3) trust Cloudflare proxy headers in Laravel so `throttle:sync` limits and logs key on the real client IP, not Cloudflare's: Done on dev (2026-12-22), ranges need an occasional refresh; proxy switch still pending (DEC-025, `X-Forwarded-For` from Cloudflare ranges only, see `laravel-server/AGENTS.md`); (4) check the 100 s proxy timeout and 100 MB upload cap against large sync pushes and backups. Do not switch it on right before a release: step 3 changes how every till is rate limited. Interim fix (2026-12-22): Namecheap support whitelists the subdomain `api.dumosrx.com` in Imunify360 (turns off incoming traffic checks for it; malware scanning stays on) because carrier IPs change and per-IP whitelists do not hold; the host cannot let the owner manage whitelists. After the proxy goes live, keep that whitelist or also ask the host to whitelist Cloudflare's published IP ranges, since the origin will then see Cloudflare IPs. Universal SSL for the storefront wildcard needs proxied (orange cloud) records, so this can be done together with the wildcard SSL plan in DEC-008's runbook (`web/AGENTS.md`). Before the proxy: a blocked network needs a different network or a host-side whitelist. Diagnosis note: `GET /api/v1/health` returned ok from the affected network, so confirm the block (or a device-level cause) before attributing a failure to the router.

### ACT-012 — Report PDF Table Dates Ignore the Time Format Preference
- **Source:** DEC-024 review (2026-12-22)
- **Owner:** Client
- **Status:** Completed (`2026-12-23`)
- **Priority:** Low
- **Outcome:** Fixed. `getRows()` in `client/lib/hooks/use-report-export.ts` takes a `dateTimeStyle` (`"export"` default, `"display"`); the report PDF and print path asks for `"display"`, so its date-time cells use `formatDateSafe` and follow the device preference (`22/12/2026 01:43 PM`, or `13:43` in 24-hour mode). CSV export and the on-screen report table keep `"export"` (`formatDateExact`, 24-hour). Calendar-only columns stay date-only. Covered by `client/__tests__/report-export-datetime-24h.test.ts`.

### ACT-011 — Decide who sees profit on Daily Close, and whether staff keep the store-wide day view
- **Source:** Reports redesign round 3 (2026-12-15)
- **Owner:** Founder
- **Status:** Open
- **Priority:** Medium
- **Items:**
  1. The day page now shows profit to anyone with `view_financial_reports` (owner, manager and auditor by default). Should managers see profit, or only the owner?
  2. Sales staff now land on their own `/my-day` page, but `/reports?tab=daily_close` still shows them the whole store's day. Keep that, or limit staff to their own sales?

### ACT-010 — Decide how a recorded till close should work before it is built
- **Source:** Reports redesign round 2 (2026-12-15), `docs/superpowers/specs/2026-12-15-reports-redesign-design.md`
- **Owner:** Founder
- **Status:** Open
- **Priority:** Medium
- **Items:**
  1. Per-cashier close or one close for the whole store? (The design assumes one per cashier's till; most stores share one drawer between staff.)
  2. Opening float: a fixed store setting (the design assumes ₦5,000), entered each morning, or none?
  3. Who may close (every role with `run_daily_close`, or a new permission) and who may reopen a closed day (the design says owner only).
  4. Whether a counted close must lock the day's sales from edits and refunds, or only record the count.
  5. What staff see of past closes: only their own sales (revision-2 design `04-daily-close-staff` assumes this) or the whole store.

### ACT-001 — Post-Merge Production Verification for PR #407 (Storefront Tiers & Audit Locking)
- **Source:** Release vetting (2026-11-27 / 2026-11-28)
- **Owner:** Unassigned (Founder / Operator)
- **Status:** Open
- **Priority:** High
- **Items:**
  1. Confirm `php artisan migrate` ran on production (`applied_plan`, `owner_opted_in_at` / `opted_in_by`, `storefront_trimmed_listings`).
  2. Confirm Sentry `ParseError` (`7871118035`, mid-FTP-upload read race on `SyncController.php`) did not recur after `Deploy Laravel Backend` finished.
  3. Watch Sentry for `sync-items` MySQL deadlocks and `/app/storefront/opt-in` errors.
  4. Enable Starter `store_url` and pricing/ad copy in the super-admin plan editor when ready to launch Starter storefronts.

### ACT-002 — Dev Environment Browser & MySQL Audit Smoke Check
- **Source:** Dev browser smoke test (2026-11-27)
- **Owner:** Unassigned
- **Status:** Open
- **Priority:** Medium
- **Reason:** `app.dev.dumosrx.com` passed, but `dev.dumosrx.com` (`/`, pricing, `/register` mobile `store_type` `<select>`, `/guides`, `/admin`) was not tested because Chrome DevTools MCP lacked tab-navigation tools, and live dev MySQL `audit_sessions` locking was not exercised directly.

### ACT-003 — WhatsApp Follow-Up with Pharm Ify COUTH Ada
- **Source:** Lead outreach review (2026-11-28)
- **Owner:** Unassigned (Founder)
- **Status:** Open
- **Priority:** Medium
- **Reason:** Offer importing her QuickBooks 2013 product list first and running stock-taking inside DumosRx Cycle Count (`CI-001`, `PO-003`).

### ACT-005 — Decide the storefront rebuild cadence
- **Source:** Owner review of the Actions list (2026-12-04): `Deploy Public Website` ran about every 15 minutes through the working day.
- **Owner:** Founder
- **Status:** Open (waiting on the owner's cadence number and the read-only production check below)
- **Priority:** Medium
- **Reason:** `storefront:rebuild-if-dirty` runs every 15 minutes and any product name/price/`show_online`/`is_controlled`/`image_key` edit or store profile edit on an online store triggers a full build.
- **Decided (2026-12-04):** the runtime storefront shell is deferred until a VPS (DEC-008, `docs/superpowers/specs/2026-12-03-runtime-storefront-shell-design.md`), so the debounce is the relief for now, not a stopgap before an approved shell.
- **Recommendation (not applied):** a 30-60 minute debounce. A longer debounce also delays when a brand-new store's storefront and its `{label}.dumosrx.com` subdomain first go live, because both are prebuilt pages that only exist after a rebuild. Change the schedule only once the owner names the number.
- **Still to do:** pick the cadence; check read-only in production which store is dirtying the rebuild (needs clearance).

### ACT-008 — Approve the "till" wording list
- **Source:** Settings follow-up batch (2026-12-10)
- **Owner:** Founder
- **Status:** Open
- **Priority:** Medium
- **Items:**
  1. Review `docs/project-knowledge/till-wording-audit.md` (56 strings across client, server and web) and approve or edit the suggested replacements.
  2. Decide the cash-drawer term for the rows marked ⚑ (end-of-day and spot-sourcing cash), which "device" does not fit.

### ACT-009 — Settings follow-up release checks
- **Source:** Settings follow-up batch (2026-12-10, DEC-015)
- **Owner:** Founder
- **Status:** Open
- **Priority:** High (before the dev → main PR)
- **Items:**
  1. Run `php artisan migrate` on deploy: `2026_12_10_000001_strip_unused_manage_billing_from_permission_groups` removes `manage_billing` from every permission group (it granted nothing before). After it runs, only the owner can open Billing until they grant "Manage billing" to a role.
  2. Browser-test as owner, as an Admin without Manage billing, and as a role with it: Billing visibility, plan purchase as the delegate (lands on the owner's subscription), 403 copy on an older build.
  3. Browser-test branch switch with items at checkout (Hold / Discard / Cancel, desktop dialog and mobile sheet), Security Devices (rename, sign out, sign out all), Link a new device with two branches, and Staff → Activity log filters and Load more.

### ACT-007 — Pre-Launch Checks for Restaurant Menu Items Phase 1B
- **Source:** `docs/superpowers/plans/2026-12-05-restaurant-phase-1b-plan.md` Task 18/19 (2026-12-05)
- **Owner:** Founder
- **Status:** Open
- **Priority:** High (before enabling `is_addon = true` or `product_addons` links on live restaurant stores)
- **Items:**
  1. Run production `php artisan migrate` during deploy (`2026_12_06_000001_add_product_addons_and_line_parent_columns` + `2026_12_06_000001_add_default_cost_price_to_products_table`; run `cd client && npm run test:schema` after migrating).
  2. Confirm every till of target restaurant stores runs the Phase 1B build before linking add-ons (so stale clients do not fail pulling `product_addons` or sell `is_addon` items standalone).
  3. Verify storefront add-on picker checkout + nested order confirmation + WhatsApp summary on a real browser after deployment.

### ACT-006 — Pre-Launch Checks for Restaurant Menu Items Phase 1A
- **Source:** `docs/superpowers/plans/2026-12-05-restaurant-phase-1a-plan.md` Task 19 (2026-12-05)
- **Owner:** Founder
- **Status:** Open
- **Priority:** High (before rolling out `restaurant` store flags to live tills)
- **Items:**
  1. Confirm via `user_devices` that every restaurant store's tills run a build carrying Phase 1A before enabling `track_stock = 0` or `is_available = 0`.
  2. Confirm PWA reload behaviour (`Update now` banner) on target browser tills after deployment.
  3. Run production `php artisan migrate` during deploy (`2026_12_05_000001_add_menu_item_columns_to_products_and_sale_items` + `cd client && npm run test:schema` already passed on local MySQL `2026-12-05`).
  4. Verify live `restaurant` storefront ordering in a real browser (`client` permission-gated POS/Catalog/Unknown-profit role flows passed via Playwright Chromium `e2e/restaurant-menu-items.spec.ts` `2026-12-05`).
  5. **Mixed-version risk (now all non-pharmacy verticals, DEC-012):** a till on a build older than Phase 1A ignores `products.track_stock`, so it treats every new untracked product as tracked with 0 stock on that till. SyncGate minimum-version blocks are deferred (DEC-010), so nothing stops an old till from pulling these products. Until then, check `user_devices` app versions for a store before its first `track_stock = 0` product and ask stragglers to update. **Retire this item** once every active device in `user_devices` reports a Phase 1A+ build, or once SyncGate enforces a minimum client version that includes Phase 1A, whichever comes first.

### ACT-004 — Targeted Refresh of Stale Documentation
- **Source:** Documentation audit (2026-12-01)
- **Owner:** AI Context & Docs Pass
- **Status:** Completed (`2026-12-01`)
- **Priority:** Medium
- **Outcome:** All 4 priority batches refreshed against current code:
  1. ~~`docs/state-machines/`~~ — **Done (`2026-12-01`)**: audited all 12 files and updated `02`, `03`, `04`, `06`, `07`, `10`, `11`, and `12`.
  2. ~~`docs/FEATURE_LIST.md` & `docs/FEATURE_ROADMAP_SPEC.md`~~ — **Done (`2026-12-01`)**: updated inventory (procurement autosave/lock/void/close-short, batch details, storefront tiers, 12 verticals, R2 backups) and trimmed shipped concurrency note in roadmap.
  3. ~~`docs/LOCAL_DB_INDEXES.md` & `docs/DATABASE_CONCURRENCY.md`~~ — **Done (`2026-12-01`)**: updated `READ_PATH_INDEXES` (`19` indexes), added `tab-lock.ts` handoff status update in `DATABASE_CONCURRENCY.md`, and updated `SYNC_PULL_PAGINATION.md` (`forceFullResync()` store-scoping).
  4. ~~`docs/marketing/*.md`~~ — **Done (`2026-12-01`)**: fixed plan-tier labels, 12 business verticals, storefront tiers, procurement autosave/void/close-short, and multi-currency wording. *(Static `docs/*.pdf` exports from 2026-09 remain marked stale under `NEVER AUTO-LOAD` until regenerated.)*
