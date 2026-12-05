# Action Register

Non-code follow-ups, validations, business outreach, and operational commitments. Do not duplicate code implementation checklists or bug trackers here.

## Open Actions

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

### ACT-006 — Pre-Launch Checks for Restaurant Menu Items Phase 1A
- **Source:** `docs/superpowers/plans/2026-12-05-restaurant-phase-1a-plan.md` Task 19 (2026-12-05)
- **Owner:** Founder
- **Status:** Open
- **Priority:** High (before rolling out `restaurant` store flags to live tills)
- **Items:**
  1. Confirm via `user_devices` that every restaurant store's tills run a build carrying Phase 1A before enabling `track_stock = 0` or `is_available = 0`.
  2. Confirm PWA reload behaviour (`Update now` banner) on target browser tills after deployment.
  3. Approve and run `php artisan migrate` and `cd client && npm run test:schema` against local MySQL (and production `php artisan migrate` during deploy) for the `products` (`track_stock`, `is_available`, `variant_group`, `is_addon`) and `sale_items.product_name` columns.
  4. Verify permission-gated Phase 1A UI (`ProductMenuItemFields`, `PosAvailabilityToggle`, unknown-profit reports, and `restaurant` storefront ordering) in a real logged-in browser.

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
