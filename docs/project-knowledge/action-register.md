# Action Register

Non-code follow-ups, validations, business outreach, and operational commitments. Do not duplicate code implementation checklists or bug trackers here.

## Open Actions

### ACT-054 — Pick Up the Admin Overview and Trends Redesign
- **Source:** Owner request (2026-12-29); design handoff `refs/UI-UX-focused-redesigns/dumosrx-overview-and-trends/` (`BUILD-NOTES.md`, desktop and mobile PNGs and HTML)
- **Owner:** Platform
- **Status:** Open (designs delivered, nothing planned or built)
- **Priority:** Medium
- **Outcome needed:** Plan and build the redesigned admin Overview and Trends pages from the handoff, in the same order as the Stores and Users work: planner, backend, web, independent reviews, browser check. Reuse the shared store status layer (`StoreOperatingStatus`, `store_status_snapshots`, DEC-049) instead of a second status function, and check the notes' "Moved off Overview" list against the Stores and Users pages already rebuilt. Plan file goes in `.superpowers/sdd/` as `phase11-plan.md`; re-grep DEC, ACT and A ids on `dev`, `origin/dev` and unmerged `fix/*` branches before writing any.
- **Notes:** The Stores and Users redesign (phases 1 to 10) is built and reviewed on `dev` but not browser-checked (ACT-037, 040, 051); finish those checks before or alongside this work.

### ACT-050 — Remove the Deprecated Delete User Endpoint
- **Source:** Platform users phase 10, O5 (2026-12-29)
- **Owner:** Platform
- **Status:** Open
- **Priority:** Low
- **Outcome needed:** One release after the redesigned Users page (no Delete action, W3) reaches production, check `USER_DELETION` activity rows: once none is recent, remove `DELETE /admin/users/{id}`, `AdminUserService::deleteUser()`/`assertDeletionAllowed()`, the `can_delete` row flag (keep `canDeleteUser()` only if something else reads it), `AdminUserDeletionGuardsTest`, and update `laravel-server/AGENTS.md` "Deleting a platform user".

### ACT-051 — Browser-Check the Platform Users Redesign
- **Source:** Platform users phase 10 plan V1 (2026-12-29), rule §9
- **Owner:** Platform
- **Status:** Open
- **Priority:** Medium
- **Outcome needed:** After the web tasks land, check `/admin/users/` on `localhost:3001` as a super admin, a `platform_admin` and an `agent` (never production): 1440/1024/390 widths against designs 12–17 and phone 11–13, refresh with `?user=`, the per-role controls in plan §2, and Add to team sending the invite to the local mail log.

### ACT-052 — Decide the Till Experience for a Turned-Off Owner
- **Source:** Platform users phase 10 S0 (2026-12-29)
- **Owner:** Platform
- **Status:** Open
- **Priority:** Medium
- **Outcome needed:** S0 confirmed that a till on a turned-off owner's token gets 403 `ACCOUNT_SUSPENDED` and the client shows the store-suspended screen with the store suspension wording (`base-client.ts` writes `status = 'Suspended'` to every local store), although the store is not suspended. Check in a browser (local only) what the till shows and whether the app keeps reloading while the owner is off (the 403 handler calls `window.location.reload()` and the background stores pull runs on every load), then decide whether the client should show "the owner's sign-in is turned off" instead and stop retrying until Refresh. Also confirm "Refresh Account Status" unlocks after reactivation without a full reload.

### ACT-053 — Check Production Super Admins Before Shipping the A-572 Fix
- **Source:** Phase 10 S4 (2026-12-29)
- **Owner:** Owner (rule §12: agents never touch production)
- **Status:** Open
- **Priority:** High
- **Outcome needed:** Before the deploy that ships the `CheckAccountStatus` change, run a read-only `SELECT id, email, role, is_active FROM users WHERE role = 'super_admin' AND deleted_at IS NULL` (plus any user whose `role_id` points at the `super_admin` role) on production. Until A-572, a super admin with `is_active = 0` kept working on an unexpired token; after the deploy they get 403 `ACCOUNT_SUSPENDED` at once. If someone who still needs access is inactive, reactivate them first (with explicit clearance), and make sure at least one active super admin can sign in.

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

### ACT-041 — Retire the Plain-String Onboarding Link Cache Value
- **Source:** Phase 6 S4 (2026-12-25)
- **Owner:** Platform
- **Status:** Open
- **Priority:** Low
- **Outcome needed:** `DemoLinkService` now caches an onboarding key as `{store_id, admin_id}` and `storeById()` still accepts the old plain store-id string, because keys issued before the deploy live up to `onboarding_link_ttl_minutes` (30). One release after Phase 6 S4 reaches production, drop the string branch in `storeById()` and the `a_key_issued_before_the_cache_held_the_admin_still_redeems_and_logs_no_issuer` test, and update `docs/ADMIN_IMPERSONATION.md` "One-time onboarding links".

### ACT-042 — Gate the Legacy Store Detail Stock Value for Non-Super Admins
- **Source:** Phase 6 S1 (2026-12-25), owner decision O1 default
- **Owner:** Platform
- **Status:** Open
- **Priority:** Low
- **Outcome needed:** `GET /admin/stores/{id}` still sends `counts.stock_value` and `operational_metrics.stock_value`/`stock_value_raw` to every `view_platform_data` caller, although the list and the new `overview.stock_at_cost` hide stock at cost from non-super admins. One release after the Phase 6 store page (which reads `overview`) reaches production, send those keys to super_admin only and update `laravel-server/AGENTS.md` ("Admin: owner vs. staff accounts, and the store detail endpoint").

### ACT-043 — Apply the `sync_failures` Device Columns Migration Locally and in Production
- **Source:** Phase 7 S2 (2026-12-25)
- **Owner:** Owner (rule §12: agents never migrate a real database)
- **Status:** Open
- **Priority:** High
- **Outcome needed:** Run `2026_12_25_000001_add_device_columns_to_sync_failures_table` (nullable `device_id`, `app_version`, index `(store_id, reason, created_at)`) on the local MySQL before the Phase 7 browser check, and in production as part of the deploy that ships Phase 7. Until it runs, refusal rows save without the device and app version and the Sync tab names no device (`SyncFailure::hasDeviceColumns()` guard). Once it has run everywhere, remove that guard and its pre-migration test (`SyncFailureDeviceColumnsMissingTest`).

### ACT-044 — Investigate Why iOS Devices Stop Sending Table Reports
- **Source:** Phase 7 plan §6 (2026-12-25)
- **Owner:** Platform
- **Status:** Open
- **Priority:** Medium
- **Outcome needed:** `sync-devices` merges a device's three reports by their newest `reported_at`, so an iOS device with a fresh stock report and a weeks-old table report shows as live with Records "Old report". Find out why the table fingerprint stops arriving from iOS (payload size, a skipped code path, a thrown error swallowed by the reporter) and fix it separately.

### ACT-045 — Look Into the "3 More Units, ₦0 Difference" Stock Drift and the Slow Cloud API Badge
- **Source:** Phase 7 plan §6 (2026-12-25), seen in the Sync tab design handoff
- **Owner:** Platform
- **Status:** Open
- **Priority:** Low
- **Outcome needed:** two hints outside the Sync tab: devices showing extra units with no value difference (units without a cost price) and a "Cloud API 2361 ms" latency badge. Confirm whether either reflects a live problem and log a bug or close this.

### ACT-046 — Browser-Check the Store Sync Tab and Bring Back Two Lost Notes
- **Source:** Phase 7 W1–W6 (2026-12-25), rule §9
- **Owner:** Platform
- **Status:** Open
- **Priority:** Medium
- **Outcome needed:**
  - After the owner applies ACT-043's migration locally, check the Sync tab on `localhost:3001` as a super admin and as a `platform_admin` holding `view_platform_health`, never against production: designs `05`/`06` at 1440 and 1024 and phone `05` at 390, light and dark; keyboard through ⌄, ⋮, The error, See, the stopped group and Remove, with focus returning to the trigger; run `accesslint:accessibility-scan`.
  - The old Device Table Agreement panel showed "N products name a category that no longer exists" (`unresolvable_category_products` from `table-agreement`); `sync-devices` doesn't carry it, so the Sync tab no longer shows it. Decide whether to add it to `sync-devices.summary` or drop it.
  - `not_comparable` reads "Old report" for both a stale report and a device with no local copy of the store; the old panels told those apart ("No local copy"). Decide whether `sync-devices` should say which.
  - Also gone with the old panels, each defensible under O3/O9 but for the owner to confirm: the 30-day daily history (the tab shows 7 days); the flat list of every refusal (now reached only through a reason seen in the last 7 days, so `cross_store_reference`, `sync_throttled` and older reasons have no way in); a stopped device's stuck items (only its waiting count shows, and Remove forgets them); deleting one stale stock report of a live device (the old per-report DELETE routes still exist server-side). The See dialog pages through all of a reason's recorded history and says so; decide whether `?reason=` should take a 7-day window instead.

### ACT-049 — Apply the Storefront Transfer Details Migration Locally and in Production
- **Source:** Phase 9 S2 (2026-12-29)
- **Owner:** Owner (rule §12: agents never migrate a real database)
- **Status:** Open
- **Priority:** High
- **Outcome needed:** Run `2026_12_29_000002_add_transfer_details_to_storefronts` (four nullable columns on `storefronts`, no data change) on the local MySQL before the Phase 9 browser check (V1), and in production with the deploy that ships the web Storefront tab redesign. Until it runs, an admin save of the bank fields still composes `payment_instructions` (`Storefront::hasTransferColumns()`), but the fields themselves are not kept, so the form reloads them empty.

### ACT-047 — Apply the `activity_logs` (store_id, created_at) Index Migration Locally and in Production
- **Source:** Phase 8 S2 (2026-12-25)
- **Owner:** Owner (rule §12: agents never migrate a real database)
- **Status:** Open for the timing check only. The migration is applied in production: the admin Maintenance tab read "Nothing pending" on 2027-01-02, which also covers `2026_12_29_000002_add_store_transaction_date_index_to_sales` (`sales` on `store_id, transaction_date`)
- **Priority:** High
- **Outcome needed:** Run `2026_12_25_000002_add_store_created_index_to_activity_logs` on the local MySQL before the Phase 8 browser check, and in production as part of the deploy that ships Phase 8, in a quiet hour on shared hosting (`ADD INDEX` on the biggest per-store table). Apply it before the web Activity tab ships. Until it runs, the tab still works but reads a smaller budget per page (2,000 rows, `truncated: true` with a cursor to continue) because each read filesorts the store's history. Also still owed: time a page on a copy of a large store (plan §6), as super admin and as a `platform_admin` (the `visibleToCurrentOperator` `NOT EXISTS`), with and without the index; if slow, lower `StoreActivityFeed::READ_BUDGET` or cache super-admin user ids.

### ACT-040 — Browser-Check the Admin Stores List, Its Row Menu and Its Dialogs
- **Source:** Phase 5 W1–W7 (2026-12-25), rule §9; numbered ACT-038 on the feature branch until dev took that ID for the Year-in-Review email
- **Owner:** Platform
- **Status:** Open
- **Priority:** Medium
- **Outcome needed:** On the local stack (`localhost:3001`, local migrations and `stores:refresh-status` already run), in a real logged-in browser, never against production:
  - Compare `/admin/stores` with designs `01` at 1440 and 1024 and phone `01` at 390, in light and dark mode.
  - Open "Help them sign in" from a row menu and from a store page's Actions menu, and compare with desktop `10` and phone `09`. Below 640px it must be a bottom sheet, the close button must be a 44px target, and Done must be full width.
  - As a super admin, the dialog offers Sign-in link (Demo link on a test store), Till re-link code and New password. Picking an option must send no request (check the network tab); only the button does.
  - As an admin holding only `reset_user_passwords`, the dialog offers only New password.
  - As an admin holding only `impersonate_store`, it offers the link and the code but not New password.
  - As an admin holding neither, the menu has no "Help them sign in" item.
  - A store with no owner shows "This store has no owner account, so there is no one to help sign in."
  - Press Make sign-in link and close at once on a throttled connection, then open another store: no link may appear.
  - Row menu (desktop `02`, phone `02`): seven items in three groups for a super admin; at 1024 and 1440 it opens below its kebab and flips above near the bottom without covering the header; at 390 the card's kebab opens a bottom sheet titled with the store, and each item closes it and opens its dialog. WhatsApp owner opens `wa.me` in a new tab. The store page's Actions menu adds Billing history, Activity log, Archive and Delete. Suspend on a store whose owner has two stores names the other store.
  - Delete (desktop `11`, phone `10`) from a store page's Actions menu: the counts match the store, the amber line names the device, "Delete for good" stays off until the name is typed, "Archive instead" opens Archive. Do not press Delete for good on a store you need.
  - Change plan (desktop `09`, phone `08`): prices from the plan settings, the end date and button text change with plan and duration, a non-naira store must type the amount, a bottom sheet below 640px, keyboard only and dark mode.

  Only jsdom tests have run.

### ACT-048 — Retire the Legacy `DumosRx` Purge Confirmation
- **Source:** Phase 5 S4 (2026-12-25), owner ruling O5
- **Owner:** Platform
- **Status:** Open
- **Priority:** Low
- **Outcome needed:** `DELETE /admin/stores/{id}/purge` accepts the store name (trimmed, any case) and, for one release only, the old literal `DumosRx` so shipped admin bundles keep working. One release after the web Delete dialog that types the store name reaches production, check the `STORE_PURGED` rows' `properties.confirmation`: once no recent row says `legacy_phrase`, remove `AdminStoreDeletionController::LEGACY_PURGE_CONFIRMATION` and its test case, and update `docs/ADMIN_STORE_LIFECYCLE.md` "Permanent delete (purge)".

### ACT-037 — Browser-Check the Store Sync Badge for Both Admin Kinds
- **Source:** Phase 4 T8, rule §9 (2026-12-24)
- **Owner:** Platform
- **Status:** Open
- **Priority:** Medium
- **Outcome needed:** On a local or dev build with the snapshot migration applied, open a store with a stuck or disagreeing device as a super_admin and check the Sync tab shows the server badge ("N stuck" red, "N differ" amber) and "Sync Health" shows the same level, not "Healthy". Then as a platform admin holding `view_platform_data` but not `view_platform_health`, check there is no Sync tab, no badge, and no `table-agreement`/`stock-divergence` request. Only jsdom tests have run.

### ACT-036 — Migrate and Backfill `store_status_snapshots` on Production
- **Source:** Phase 4 store status cache (2026-12-24, owner decision O6)
- **Owner:** Platform
- **Status:** Open
- **Priority:** Medium
- **Outcome needed:** The deploy does not run migrations (the host has no SSH; `deploy-backend.yml` only checks the schema and fails the release when it is behind), so in the same sitting as the deploy run the pending migrations `2026_12_24_000010_create_store_status_snapshots_table` and `2026_12_24_000011_add_list_columns_to_store_status_snapshots_table` (the list's sales, product, stock and plan columns) from Admin > Maintenance > Pending migrations. Until then every push, refused push, store creation, suspension, test-store toggle and subscription change logs a "Store status refresh … skipped" warning (the writes themselves still succeed), and the hourly `stores:refresh-status` fails on its first query and exits non-zero (one scheduler error an hour). If only `000010` has run, refreshes still work, the list figures stay null, the Trial tab is empty and the plan filter uses its old query. After `000011` has run and before the first refresh, every snapshot's plan columns are null, so the Plan filter (in old admin bundles too) and the Trial tab return nothing and the list figures are blank; the plan filter also changes meaning for old bundles (it now includes owners in grace and matches a lapsed owner's last plan). So run `php artisan stores:refresh-status` (after a `--dry-run`) right after migrating rather than waiting for the hourly run; this stays an owner step with clearance. In the same sitting, check read-only that `stores`, `users`, `user_devices` and `store_status_snapshots` share one collation (`SELECT TABLE_NAME, TABLE_COLLATION FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('stores','users','user_devices','store_status_snapshots');`): the stores list joins and compares their uuid columns, and a hand-made table on another collation would raise "Illegal mix of collations". Maintenance can only run `migrate`, so the backfill is the next hourly scheduler run; if a same-day backfill is wanted, run `php artisan stores:refresh-status --dry-run` then `php artisan stores:refresh-status` wherever artisan can be reached. It writes only the new server-only `store_status_snapshots` table, which is not synced and holds no customer data, but it is still a production write and needs clearance (rule §12). Until the migration runs the store list and export keep working (`StoreStatusListFields` checks the table once per request): rows have `operating_status: null`, `status_counts` are all `unknown`, and `needs_you` falls back to id order. After the migration and before the backfill, every store without a snapshot sorts last (rank 5) with a sale count of 0, so `needs_you` is effectively id order; the hourly scheduler run backfills it within the hour. The command has not been run against any real database, local or production.

### ACT-035 — Count Production Stores Still on UTC, Then Decide on a Time Zone Backfill
- **Source:** A-502 fix (2026-12-24)
- **Owner:** Platform
- **Status:** Open
- **Priority:** Medium
- **Outcome needed:** New stores now get a time zone from their currency at creation, but every existing store is still `UTC`, so "today" in end-of-day mails, storefront checkout hours and admin metrics starts an hour late for WAT stores. Run read-only on production: `SELECT currency, COUNT(*) FROM stores WHERE timezone = 'UTC' OR timezone IS NULL GROUP BY currency;`. Local DB: 3 of 3 stores UTC, all NGN. Then decide whether to backfill (NGN → `Africa/Lagos`, XAF → `Africa/Douala`, the map in `App\Support\StoreTimezones`). No backfill code was written; a backfill is a production write and needs explicit clearance. `stores.timezone` is server-only, so it has no sync impact.

### ACT-034 — Clear Stored Plaintext Temporary Passwords From Production
- **Source:** A-495 and A-497 fixes (2026-12-24)
- **Owner:** Platform
- **Status:** Open
- **Priority:** High
- **Outcome needed:** Before the fix, every forced password reset wrote the temporary password into `notifications.message` and the `ADMIN_NOTIFICATION` row of `activity_logs.description`. The local DB holds 0 such rows; production was not checked. Count first with `SET time_zone = '+00:00'; SELECT COUNT(*) FROM notifications WHERE message LIKE '%temporary password is:%'; SELECT COUNT(*) FROM activity_logs WHERE action = 'ADMIN_NOTIFICATION' AND description LIKE '%temporary password is:%'; SELECT COUNT(*) FROM jobs WHERE payload LIKE '%temporary password is%';`, then, after a backup, `UPDATE notifications SET message = 'Your password has been reset by an administrator. Your temporary password was sent to your email address. Please change it immediately after signing in.' WHERE message LIKE '%temporary password is:%'; UPDATE activity_logs SET description = REGEXP_REPLACE(description, 'Your temporary password is: [^ ]+\\.', 'Your temporary password was sent to your email address.') WHERE action = 'ADMIN_NOTIFICATION' AND description LIKE '%temporary password is:%';`. Any affected user whose temporary password is still their current one should get a fresh reset. Since A-497 no new password is generated, so also check `failed_jobs` (`SELECT COUNT(*) FROM failed_jobs WHERE payload LIKE '%temporary password is%';`) and, after a backup, delete those rows and any matching `jobs` rows once the A-497 deploy is live; they hold the plaintext of every forced reset whose email failed.

### ACT-033 — Check Production for Store Owners or Staff Holding a Platform Role
- **Source:** A-494 fix (2026-12-24)
- **Owner:** Platform
- **Status:** Open
- **Priority:** High
- **Outcome needed:** Run read-only on production: `SELECT u.id, u.email, u.role FROM users u JOIN stores s ON s.user_id = u.id WHERE u.role IN ('super_admin','platform_admin','agent') OR u.role IN (SELECT slug FROM roles WHERE is_system = 0);`, `SELECT id, email, role FROM users WHERE store_id IS NOT NULL AND (role IN ('super_admin','platform_admin','agent') OR role IN (SELECT slug FROM roles WHERE is_system = 0));` and `SELECT created_at, description, properties FROM activity_logs WHERE action = 'USER_PROFILE_UPDATED' AND properties LIKE '%"role"%';`. Local DB: 0 owners with a platform role. Any hit is an owner or staff member who was given platform access and needs a decision.

### ACT-032 — Run the Catalog Export Queries Against Real MySQL
- **Source:** Catalog export build (2026-12-24, DEC-057)
- **Owner:** Platform
- **Status:** Open
- **Priority:** Medium
- **Outcome needed:** Run a CSV and an XLSX export with both switches on against a local MySQL copy with realistic volume: check the keyset paging (`id > ?` over the filtered family subquery), the distinct store-name query, browser CSV and XLSX opening in Excel with ₦ and accents, browser memory on the largest real export, the streamed `format=csv` through Apache/LiteSpeed (no buffering, BOM intact) including a forced mid-stream failure (confirm the file ends with the `EXPORT FAILED` row and the audit row says `completed: false`), and the `catalog-export` throttle. Also recheck `npm audit` for `exceljs@4.4.0`'s `unzipper` (Zip Slip, high) and `uuid` (moderate) advisories when exceljs releases a fix; neither is reachable from the browser's write-only workbook build. Only SQLite tests have run (extends ACT-018).

### ACT-031 — Decide Who May Receive a Catalog Export and on What Terms
- **Source:** Catalog export build (2026-12-24, DEC-057)
- **Owner:** Business
- **Status:** Open
- **Priority:** Medium
- **Outcome needed:** Before any export file leaves DumosRx, decide who may receive one and on what terms. Client agreements on their product data apply to every export, and doubly to exports with prices or store names (clients' commercial data). Until decided, exports stay internal (the dialog warns about this).

### ACT-030 — Record That the Catalog Migrations and Runs Touched Only the Local Database
- **Source:** Catalog work on `feat/global-products-catalog` (2026-12-24)
- **Owner:** Platform
- **Status:** Open (record, no action unless this is wrong)
- **Priority:** Low
- **Outcome needed:** Migration `2026_12_24_000005`, the reconcile, refresh, rebuild and imports were applied ONLY to the local MySQL database `dumosrx` (APP_ENV=local). Production was not touched; the production migration and first reconcile follow ACT-023.

### ACT-029 — Browser-Verify Catalog Bulk Actions and Missing-Field Display
- **Source:** Catalog bulk actions and missing-vs-different display (2026-12-24)
- **Owner:** Platform
- **Status:** Open
- **Priority:** Medium
- **Outcome needed:** As Super Admin, select rows on Possible matches, run confirm, keep as separate and ignore, check the skip text and the single Undo, and check the sticky selection bar and that blank fields show on their own muted line, not as "Different". As a lower role (needs a non-Super Admin session) confirm the checkboxes and bulk endpoints are unavailable. Extends ACT-019 and ACT-024; only jsdom and backend tests have run.

### ACT-028 — Sanitise Catalog Exceptions That Escape Outside Catalog Catch Sites
- **Source:** Safe exception reporting (2026-12-24, DEC-055, A-492)
- **Owner:** Platform
- **Status:** Open
- **Priority:** Low
- **Outcome needed:** Sentry events are now redacted globally (`SentryRedactor::beforeSend`); decide whether to also add a reportable for `QueryException` messages that mention `catalog_` tables so Laravel's own log files stop holding the raw SQL, or close this as accepted.

### ACT-027 — Decide the DEC-048 Audit Option
- **Source:** DEC-048 (2026-12-24)
- **Owner:** Business
- **Status:** Closed 2026-12-24 (owner chose B)
- **Priority:** Medium
- **Outcome needed:** Done: catalog audit moved to the server-only `catalog_audit_logs` table. Remaining local step for the owner: after migrating `2026_12_24_000006` on the local database, run `php artisan catalog:audit-migrate-legacy` (dry run) and then `--apply` to move the `CATALOG_` test rows out of `activity_logs`. Production has no such rows until the branch ships.

### ACT-026 — Decide Whether to Loosen the Catalog Retail Rule, and Whether to Build a Super Admin CSV Export
- **Source:** Retail dry run (DEC-053) and export discussion (2026-12-24)
- **Owner:** Business
- **Status:** Open for (1) only; (2) decided 2026-12-24 and built (DEC-057)
- **Priority:** Low
- **Outcome needed:** (1) Whether to drop pack sizes and size codes from names in the retail rule, given the dry run would group 0 today. (2) Whether to build a Super Admin CSV export; design questions: identity-only columns by default, explicit opt-in switches for price statistics and store names, streamed response, audited, never published (extends ACT-025).

### ACT-025 — Decide What Exports Mask When Exports Are Built
- **Source:** Catalog prices and store names decision (2026-12-24, DEC-050)
- **Owner:** Business
- **Status:** Closed for exports 2026-12-24 (DEC-057: identity only by default, prices and store names opt-in per export); still open for any future publish or paid access
- **Priority:** Low
- **Outcome needed:** Before any catalog export, publish or paid access exists, decide per artifact whether store names and selling prices are masked or excluded.

### ACT-024 — Re-Verify Catalog Prices, Store Names, Page Size and Name Hints in a Browser
- **Source:** Catalog prices, names and name hints build (2026-12-24)
- **Owner:** Platform
- **Status:** Open
- **Priority:** Medium
- **Outcome needed:** As `super_admin`, confirm the Avg price column, the panel price card and store names, the Possible matches tab, the "Rows per page" selector (10/25/50, URL state) and that name-hint matches group as expected; as a lower admin role confirm the page and `/admin/catalog` calls are refused. Only jsdom and backend tests have run (extends ACT-019).

### ACT-023 — Run a Reconcile After Migrating `2026_12_24_000005` So Existing Observations Get Prices
- **Source:** Catalog prices and store names build (2026-12-24)
- **Owner:** Platform
- **Status:** Open
- **Priority:** Medium
- **Outcome needed:** After running migration `2026_12_24_000005` (adds `catalog_observations.selling_price`) on any database that already holds observations, run Reconcile once (panel or `catalog:refresh --reconcile`, needs `CATALOG_REFRESH_ENABLED`) so existing observations pick up their prices; incremental refresh only updates rows the watermark touches.

### ACT-022 — MySQL Strict-Mode Test of `catalog:import nafdac` Before First Production Use
- **Source:** Catalog data panel (2026-12-24)
- **Owner:** Platform
- **Status:** Open
- **Priority:** Medium
- **Outcome needed:** On local MySQL with strict mode, run `catalog:import nafdac` with a real long `active_ingredients` value and a 255-character strength and pack size; SQLite tests cannot catch over-length values.

### ACT-021 — Re-Run the Empty Catalog Migrations on Local and Dev Databases
- **Source:** Catalog data panel (2026-12-24)
- **Owner:** Platform
- **Status:** Open
- **Priority:** Medium
- **Outcome needed:** `2026_12_24_000001` was edited in place before release (columns widened, `generic_name` text; `split_from_id` in 000003, `catalog_runs` in 000004). Any local or dev database that ran an earlier version must roll back the empty catalog migrations and re-run them: `php artisan migrate:rollback --path=database/migrations/<file>` for 000002 then 000001, then `php artisan migrate`, because `migrate` alone will not apply in-place edits. No production database has run them.

### ACT-020 — Confirm `cache_locks` Exists in Production MySQL Before Enabling the Catalog Panel
- **Source:** Catalog data panel (2026-12-24)
- **Owner:** Platform
- **Status:** Open
- **Priority:** High
- **Outcome needed:** Run `SHOW TABLES LIKE 'cache_locks'` on production MySQL (read-only). The per-run step lock uses `Cache::lock` and production runs `CACHE_STORE=database`; the repo has no cache or `cache_locks` migration. If the table is missing, the first step (inside `POST /admin/catalog/runs`) returns a 500 limited to that route (not site-wide) and leaves a `running` run holding `active_action`; for up to 15 minutes (until it goes stale) every Start returns that run, its steps fail again, and `catalog:refresh` / `catalog:rebuild` skip, so verify `cache_locks` BEFORE using the panel in production.

### ACT-019 — Verify the Admin Global Products Page in a Browser as Super Admin and a Lower Role
- **Source:** Global products catalog build (2026-12-24)
- **Owner:** Platform
- **Status:** Open
- **Priority:** Medium
- **Outcome needed:** Log in as `super_admin` and confirm the list, panel, edit, archive, merge, undo toasts and banners and Possible matches tab work; log in as a lower admin role and confirm the page and `/admin/catalog` calls are refused. Only jsdom and backend tests have run so far.

### ACT-018 — Run the Catalog Migrations and JSON-Path Queries on MySQL
- **Source:** Global products catalog build (2026-12-24)
- **Owner:** Platform
- **Status:** Open
- **Priority:** Medium
- **Outcome needed:** Run migrations `2026_12_24_00000{1,2,3}` and the `catalog_decisions` JSON-path and `whereJsonContains` queries on a local MySQL copy; they were only tested on SQLite. Check timings of the `none`-confidence possible-match query and the first fleet-wide refresh.

### ACT-017 — Dry-Run the Catalog Import and First Refresh on a Local Copy
- **Source:** Global products catalog build (2026-12-24)
- **Owner:** Platform
- **Status:** Open
- **Priority:** Medium
- **Outcome needed:** Against a local copy of production data with `CATALOG_REFRESH_ENABLED=true`, run `catalog:import suggestions`, `catalog:import nafdac` and the first `catalog:refresh`, then review counts and possible matches before anything runs in production. Do not run against `dumosrx.com`/`api.dumosrx.com`.

### ACT-016 — Confirm NAFDAC Greenbook Reuse Rights Before Any Redistribution
- **Source:** Global products catalog design (2026-12-23)
- **Owner:** Business
- **Status:** Open
- **Priority:** Medium
- **Outcome needed:** Establish what reuse the NAFDAC Greenbook data permits before any catalog data derived from it is published, exported or sold. Internal Super Admin use is unaffected.

### ACT-015 — Confirm Client Agreements Permit Internal Extraction of Product Identity Data, Selling Prices and Store Names
- **Source:** Global products catalog design (2026-12-23)
- **Owner:** Business
- **Status:** Open
- **Priority:** High
- **Outcome needed:** Confirm the client terms permit reading product names, barcodes and other identity fields, selling prices and store names into the internal catalog (DEC-050 widened this from identity fields only). Until confirmed, keep `CATALOG_REFRESH_ENABLED` off in production (DEC-045). Cost, stock and supplier data are never extracted.

### ACT-038 — Send the 2026 Year-in-Review Email
- **Source:** `wrapped:send` command (2026-12-24)
- **Owner:** Founder
- **Status:** Open
- **Priority:** Medium
- **Outcome needed:** Send every qualifying store owner their 2026 year in review. A scheduler entry sends it automatically 00:00-00:10 Lagos on 01/01/2027 (`wrapped:send --all`; host cron every 5 minutes, so the window covers a late start). Before then, on the production server:
  - **Set `WRAPPED_BCC`** in the server `laravel-server/.env` to the address that should get a blind copy of every real send, then run `php artisan config:cache` if config is cached. `--bcc=EMAIL` on a manual run overrides it. Test sends (`--to`) are never blind-copied.
  - **Confirm cron calls `php artisan schedule:run`** (every 5 minutes on the host). Without it the scheduled send never fires and you must run step 4 by hand.
  - **Remove the schedule entry after 01/01/2027:** delete the `wrapped:send --all` entry in `laravel-server/routes/console.php` and `tests/Feature/Wrapped/WrappedScheduleTest.php`.

  To check or send by hand, run from `laravel-server/` on the production server shell, in this order:
  1. **Preview who would get it (sends nothing):** `php artisan wrapped:send --all --dry-run`. Check the table: owner, store, numbers, skip reasons.
  2. **Test with real data, to yourself only:** `php artisan wrapped:send --store=<STORE_ID> --to=<you@example.com>`. Repeat per test store. For an owner with several stores use `--user=<OWNER_ID> --to=<you@example.com>`. The subject gets a `[TEST] ` prefix; the owner is never mailed and never marked as sent. Look at it on a phone.
  3. **Send to specific owners (optional):** `php artisan wrapped:send --store=<STORE_ID>` or `--user=<OWNER_ID>`; both can be repeated. Add `--dry-run` first to check.
  4. **Send to everyone:** `php artisan wrapped:send --all`. Without `--all` or a filter the command refuses and sends nothing.
  5. **If any send fails:** re-run the same command. Owners already mailed are skipped, the rest are retried.
  - **Do not run `php artisan cache:clear`, deploy, or change the cache driver between runs:** each can delete the `wrapped:2026:sent:{owner id}` markers (kept 90 days), and a re-run would then mail owners again. Every real send is also logged as `Year-in-review email sent` in `storage/logs`, so you can see who was mailed. If a send prints "could not record it", do not re-run for that owner.
  - **What counts:** completed and part-paid sales (only the amount received on part-paid ones), minus refunds; unpaid (`pending`), failed and refunded sales are excluded.
  - **Who is skipped:** blank or `@local.dumosrx.com` emails, inactive users, owners already mailed, owners with no counted 2026 sale, and owners whose only stores are demo stores ("demo store only"). Demo stores are left out of every email; a mixed owner gets only their real stores. A `--store` or `--user` that matches no owner now prints "No owner matched ..." and exits with an error instead of "Sent: 0".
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
