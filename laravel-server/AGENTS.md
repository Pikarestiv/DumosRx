# AGENTS.md: DumosRx Laravel Server

This file exists so any AI (or human) picking up this repo cold can get
oriented quickly. Keep it updated when architecture, conventions, or the
current focus of work change — see `client/AGENTS.md` and `web/AGENTS.md`
for the sibling packages' versions of this same file and the same
maintenance expectation. A stale doc here is worse than no doc: fix it in
the same change that makes it wrong, don't defer it. The standing rule for
that — including moving a fixed finding from `docs/KNOWN_BUGS.md` into
`docs/FIXED_BUGS.md` in the same change — lives in `.agents/AGENTS.md` §2.

## What this is

Laravel 11 (PHP ^8.2) API backing two separate frontends: **`client/`** (the
offline-first Tauri/Next.js POS app, synced via a bidirectional delta sync
engine) and **`web/`** (marketing site, store-owner dashboard stubs, and the
platform admin panel). Auth is Sanctum personal access tokens throughout —
no session-based web auth for the API itself.

Repo relationship: this is one of three sibling packages. `client/`'s
`scripts/verify-schema-sync.ts` diffs its local SQLite schema against this
repo's MySQL schema and expects `../laravel-server` to be checked out as a
sibling directory — don't rename or relocate this repo relative to `client/`
without updating that.

## Architecture

- **Controllers vs. Services:** Controllers (`app/Http/Controllers/Api/`)
  are routing/HTTP only; business logic belongs in `app/Services/`
  (`SubscriptionService`, `AdminAlertService`, `Payment/`, `Web/`). Don't
  let a controller grow business logic just because it's convenient —
  that's the one architectural rule `tests/Feature/ArchitectureTest.php`
  exists to keep honest (currently only asserts core tables exist; the
  Controller/Service separation itself is enforced by review, not a test).
- **Admin platform services — one domain each, never a god-service.** The
  original `AdminPlatformService` carried six unrelated responsibilities in
  590 lines (past §4's 350-line limit) and was split in Phase 1 of the admin
  panel work (`docs/superpowers/specs/2026-10-06-admin-panel-phase-1-design.md`):
  `AdminSummaryService` (the Overview payload), `AdminHealthService`
  (health probes + the Sentry issue feed), `AdminCatalogService` (removed; the
  global catalog now lives under "Global products catalog" below) and `AdminActivityService`
  (platform-wide activity log + global search). `AdminPlatformController`
  is a thin delegator over the four. Add a new admin aggregation as its own
  service rather than growing one of these — Phases 2-6 (sync health,
  subscription lifecycle, trends, maintenance runner) each add one.
  - `AdminFleetMetricsService` holds fleet-wide roll-ups; `AdminRevenueService`
    is the **canonical definition of platform revenue** (successful
    `PaymentTransaction` rows). Overview's old "Platform Revenue" stat summed
    `Sale::total_amount`, i.e. tenant GMV — never reintroduce that as a
    platform-revenue figure.
  - **Money is reported per currency and never converted.** `App\Support\CurrencyTotals::fromPairs()`
    is the single grouping helper; it uppercases ISO codes and buckets blank
    ones under `NGN`. There is deliberately no FX table — a converted total
    would mean owning stale-rate risk. Note that `stores.currency` and
    `payment_transactions.currency` are both `NOT NULL` (the former defaults
    to `'NGN'`), so a true null is unreachable; the helper's fallback guards
    blank strings and future callers, not existing rows.
  - **Overview's people and subscription counts are store-owner-scoped.**
    "Active Users" counts `role = 'store_owner'` only, with active store staff
    (`admin`, `manager`, `specialist`, `sales_staff`, `auditor`) on its
    sub-line; platform roles (`super_admin`, `platform_admin`, `agent`) appear
    in neither. It previously counted everyone except `super_admin`, i.e. the
    platform's own staff plus every store's employees. "Active Subscriptions"
    counts **distinct `user_id`**, not subscription rows, and excludes trials
    (they get the sub-line) — a row count reported one owner once per
    subscription they had ever held.
  - **Sync recency is not account status.** `AdminSummaryService`'s recent-stores
    map keeps `sync_status` under its own key, separate from the store's real
    `status` column, because an earlier version overwrote `status` with the
    recency guess and left Recent Stores contradicting the Store Fleet list for
    the same store. A clock-skewed offline device can push a future
    `last_sync_at` (the sync controller trusts the client's clock), so it is
    clamped to `now()` before the diff.
  - **Host readings live behind `App\Support\HostMetrics`, and that seam is
    load-bearing.** `loadAverage()`, `memory()` and `disk()` each return `null`
    when the host cannot measure them, and `AdminHealthService` takes the class
    by constructor injection so tests can bind a stub and exercise **both**
    branches. Without the seam the honesty tests were tautologies: they asserted
    whichever branch the machine running the suite happened to take, so the
    production case (`shell_exec` disabled on the shared host) was exercised
    nowhere, and a regression to a zero-instead-of-null reading could not fail
    the build. Keep new host-dependent readings behind this class.
  - **`databaseConnectMs` must issue a real statement.** It runs
    `DB::select('select 1')`, not `DB::connection()->getPdo()`: `getPdo()`
    returns the already-resolved PDO instance (auth middleware has hit the DB
    long before this runs), so timing it brackets a property read and reports
    ~0ms on every host, healthy or not. The figure replaced a hardcoded
    `"42ms"`, so a number that cannot vary is the same defect wearing a
    different value.
  - **The activity-log reads in `getSystemHealth()` are guarded.** The Database
    probe exists to report a dead connection; reading `ActivityLog` unguarded
    straight after the timer meant a genuinely-down database threw a
    `QueryException` out of the method and the operator got a generic 500
    instead of "Database: Degraded" — the one case the probe is for.
  - **There is no `database.load` figure.** The old one was
    `min(100, max(5, $activityRowsInLastMinute * 2))` rendered as a percentage
    bar: it floored an idle platform at 5% and saturated at 100% after ~50 rows,
    and was not a load measurement in any unit. It was removed in Phase 1's
    review pass alongside the fake CPU percentage. Don't reintroduce a
    synthesised percentage here; report `database.status`, or a real figure
    such as `Threads_connected` against `max_connections`.
  - **`AdminHealthService::getRecentErrors()` needs `SENTRY_API_TOKEN`**, an
    internal-integration token scoped to `event:read`/`project:read`. It must
    never reach the browser: `web/` is a static export with no server of its
    own to keep a secret in, which is why this is proxied server-side at all.
- **Controller namespaces** roughly mirror caller: `Api/App/*` (client/,
  the POS sync+business endpoints), `Api/Web/*` (web/'s dashboard-adjacent
  endpoints), `Api/Admin/*` (platform admin panel), `Api/Public/*`
  (unauthenticated storefront).
- **Multi-tenancy — read this before adding any tenant-scoped endpoint:**
  tenant-owned data (products, categories, suppliers, customers, stock,
  sales, ...) is always stored under the **store owner's** `user_id`, never
  a staff member's own id. A staff user has `store_id` set; resolving which
  tenant they belong to means looking up `Store::where('id',
  $user->store_id)->value('user_id')`, not using `$user->id` directly.
  **`stores.user_id` is authoritative and `users.store_id` is only the
  fallback, never the other way round.** A non-null `users.store_id` does
  NOT prove the caller is staff: owners created before 2026-09-22 carry a
  stale one (see `docs/FIXED_BUGS.md` A-127), so branching on it first
  silently narrows a multi-store owner to one store. Resolve ownership by
  asking whether the user owns any `Store` **first**, and only consult
  `users.store_id` for a user who owns none —
  `SyncOwnershipResolver::resolveOwnershipIdentity()` is the reference
  implementation, and the migration
  `2026_10_01_000000_clear_store_id_on_store_owners` clears the historical
  poisoning. Use
  the `App\Http\Controllers\Concerns\ScopesToTenant` trait
  (`tenantOwnerId($request)`) — don't hand-roll this lookup. Before this
  trait existed, `ProductController`/`CategoryController`/
  `SupplierController`/`CustomerController` had no tenant scoping at all
  (any authenticated user could see every store's data) or scoped by the
  wrong id for staff accounts; see `tests/Feature/TenantIsolationTest.php`
  for the regression coverage and exact failure shape.
  **Service classes are the trait's blind spot.** `ScopesToTenant` takes a
  `Request`, so classes under `app/Services/` can't use it and hand-roll the
  same lookup instead — `Web/DashboardService` and `Api/App/SaleController`
  both repeat it across several methods, which is exactly how one copy drifts.
  `DashboardService::resetData()` (the destructive `POST /dashboard/reset`)
  scoped every delete by `$user->id` directly until 2026-09-26: harmless for a
  `store_owner` (their own id *is* the tenant owner id) but a silent zero-row
  no-op returning `{"status":"success"}` for the real, assignable non-owner
  `admin` staff role the controller's gate also admits. It now goes through a
  private `tenantOwnerId($user)` mirroring the trait; regression coverage in
  `tests/Feature/DashboardResetScopingTest.php`. The other three read methods
  in that file (`getSummary`/`getStats`/`getWidgetSnapshot`) resolve through
  shared helpers (`resolveDashboardStores`, `resolveDashboardOwnerId`,
  `resolveDashboardUserIds`): store owners see all their owned branches, while
  assigned staff (e.g. `manager`, `auditor`) are scoped strictly to their assigned
  `store_id` and never see other branches. Furthermore, `DashboardController` gates
  view access so that non-reporting staff roles (`sales_staff`, `specialist` without
  `view_reports`/`view_financial_reports`) are refused with HTTP 403, preventing
  accidental leaks of store-wide revenue, margins, or inventory valuation.
  Regression coverage in `tests/Feature/DashboardAuthorizationAndScopingTest.php`.
- **Roles & permissions (`User::hasRole()`/`hasPermission()`, `app/Models/User.php`):**
  `hasRole($role)` checks three things, any of which can match: the flat
  `role` string column, the `userRole` relation's `slug` (a `Role` model,
  separate from the `role` column), and a special-case alias where
  `role === 'store_owner'` also satisfies `hasRole('admin')`. `super_admin`
  bypasses `CheckPermission` and `CheckSubscription` middleware entirely.
  `hasPermission($slug)` resolves in four ordered steps, and the order is the
  whole security model — do not reorder it:
  1. `hasRole('super_admin')` → `true` unconditionally, before anything else
     is read. A super_admin can never be locked out of anything by any
     permission edit.
  2. A direct `permission_user` row for this user+slug → return that row's
     `granted` boolean and stop. **A `granted = false` row denies even when
     the user's role grants the slug.** This denial-overrides-role rule is
     the single most important semantic in the delegation feature: the
     per-admin override UI writes `false` rows, and a role default can never
     win them back. Deleting the row (not writing a third state) is what
     restores "inherited".
  3. The `userRole` relation's `permission_role` rows (plus the
     `store_owner` → `admin` role alias).
  4. Finally, a fallback through the flat `role` **string** column, resolved
     to a `Role` by slug — this exists because plenty of accounts carry a
     `role` string with a null `role_id`, so skipping it would silently
     under-grant them.
  Checked via the `permission:<name>` middleware alias
  (`CheckPermission.php`), which has the same `super_admin` bypass.
  Account-level gating (`is_active`, subscription status) is separate:
  `account_status` (`CheckAccountStatus`) and `subscription:<feature>`
  (`CheckSubscription`) middleware.
- **Platform admin delegation (the 5-slug catalog, 2026-10-01).**
  `User::DELEGATABLE_PERMISSIONS` is the *entire* catalog a superadmin can
  hand out from the admin panel, and what each slug gates:
  `view_platform_data` (the stores/users/activity-log read endpoints),
  `send_notifications` (per-user notify, bulk notify, the broadcast/announcement
  group), `reset_user_passwords` (force-reset), `manage_account_status`
  (suspend/reactivate a store or a user, and - since 2026-10-10 - publish or
  unpublish a store's online storefront via `PUT /admin/stores/{id}/storefront`,
  `AdminStoreStorefrontController`/`AdminStoreStorefrontService`, since
  suspending a store already takes its storefront offline; enabling a store
  with no `store_slug` is refused, and the public endpoints still re-check the
  owner's `store_url` entitlement. **The same endpoint and the same permission
  also set `store_slug`**, via an optional `store_slug` in the body — the slug
  is a public URL, so it is refused on a collision checked `withTrashed()`, on
  a value that slugifies to empty or over 100 chars, and when `Store::saving()`
  silently reverts it under the 6-month cooldown; see `web/AGENTS.md`, "The same
  card sets the slug") and `impersonate_store`. **The storefront theme is not
  under `manage_account_status`:** `PUT /admin/stores/{id}/storefront/theme`
  (`AdminStoreStorefrontController::updateTheme`, 2026-11-13) is
  `role:super_admin` only, because the owner asked that only the super admin
  pick themes for now. It validates against `App\Support\StorefrontThemes::IDS`
  (mirrored and pinned by `web/__tests__/storefront-themes.test.ts`), writes
  `storefronts.theme` on the owner's row (created lazily through
  `StorefrontCatalogService::storefrontForStore()`, refused with a 422 when
  the store has no slug and no storefront yet), and stamps
  `storefronts.style_dirty_at`. It deliberately does **not** dirty the owner's
  stores (changed 2026-11-14): `storefront_dirty_at` is what the 15-minute
  `storefront:rebuild-if-dirty` schedule fires on, and the owner wants style
  changes shipped by hand. Re-sending the current theme is a no-op. The store detail payload carries
  `storefront.theme` and `storefront.available_themes`, plus the settings below
  and `pending_rebuild`, true when either the store's `storefront_dirty_at` or
  the storefront's `style_dirty_at` is set.
  **`PUT /admin/stores/{id}/storefront/settings`** (`updateSettings`,
  `role:super_admin`) writes any subset of `accent` (`#RRGGBB`, upper-cased),
  `tagline` (140), `whatsapp`, `pickup_minutes` (1-1440) and `opening_hours`
  (`mon..sun`, each null or `{open, close}` as `HH:MM`, open before close), null
  clears one, and stamps `style_dirty_at` only when something changed.
  **`POST /admin/storefront/rebuild`** (`rebuild`, `role:super_admin`) sends the
  environment's rebuild dispatch (`STOREFRONT_REBUILD_EVENT`, see the pipeline
  section below) through `StorefrontRebuildDispatcher`, the one
  class that talks to GitHub (`GITHUB_TOKEN`/`GITHUB_REPO`; the scheduled
  command uses it too): 202 on acceptance, 502 when GitHub refuses, 503 when
  the server has no credentials. With `STOREFRONT_REBUILD_TOKEN` set it records
  the request and leaves the flags until the workflow's
  `/internal/storefront/rebuild-complete` callback, which now also clears
  `style_dirty_at` up to the dispatch time; without one it clears them at once.
  **Owner control (2026-11-14): `GET/PUT /app/storefront-settings`**
  (`Api\App\StorefrontSettingsController`, inside the `subscription` group; since
  2026-11-24 the PUT needs the `owner_self_edit_look` storefront entitlement,
  Enterprise only, instead of `subscription:custom_branding`; see "Storefront
  plan entitlements"). **Off per store by default:**
  `storefronts.owner_style_enabled` is switched on by a super admin (admin settings
  endpoint, Storefront tab checkbox) because every owner save queues a full
  automatic rebuild. While off, GET answers `{allowed: false}` and PUT 403s with
  a message to contact the account manager; an owner can never set the flag.
  Owner only: a user with a
  `store_id` (staff) gets 403. It serves the owner's first slugged store, accepts
  `theme` only from the plan's `allowed_presets` (every preset on Enterprise) plus every
  field above and `locale` / `enabled_locales` (`StorefrontLocales::IDS`, pinned
  by the web), and, unlike the admin endpoints, **does** queue the debounced
  automatic rebuild (`Product::markStorefrontsDirty`) because an owner has no
  rebuild button. Validation lives once in `StorefrontSettingsRules` and writes
  go through `StorefrontStyleService::apply()`, shared with the admin endpoint.
  `GET /storefront/{slug}/products` also accepts `ids` (up to 100 comma-separated
  product ids, only online-listed products of the branch come back) so a cart can
  be re-priced however deep in the catalogue it sits; the `show` payload's `store`
  block carries the branch `timezone` for the open/closed status. A WhatsApp
  number must be `+` then digits. A manual rebuild never overwrites an outstanding
  unconfirmed request time (until the confirmation timeout), so the callback of
  the first build cannot mark changes that build never fetched as shipped, and a
  callback that finds no recorded request time clears nothing (one extra rebuild
  beats a lost change). Flipping `owner_style_enabled` alone does not stamp
  `style_dirty_at`, since nothing visible changed.
  **Services (2026-11-16).** `storefronts.show_services` (default false, super admin
  only) makes `GET /storefront/{slug}/services` return the branch's active `services`
  rows (name, description, category, price); off returns an empty list. Services
  are bookable at checkout (see "Pricing" under booked services) on every plan with
  a storefront (DEC-009). `services` has no `show_online` column, so every
  active service shows once the switch is on. The admin rebuild answers 422, not 5xx,
  when GitHub is not configured or refuses, because the admin client replaces every 5xx
  message with a generic one.
  **Checkout details (2026-11-15).** `storefronts.payment_instructions` (text, how to
  pay by transfer or mobile money), `delivery_available`, `delivery_note` and
  `pay_on_delivery` are set by a super admin and returned by the public `show`
  payload; `online_orders` gains `customer_email` and `fulfilment_method`
  (`pickup`|`delivery`). The checkout rules live in `StorefrontCheckoutRules`:
  `customer_email` optional, an address required for delivery, delivery refused
  when the store does not deliver, and an `in_store` payment refused for a
  delivery order unless `pay_on_delivery` (old bundles never send delivery, so
  this cannot affect them). A transfer order is **not** refused when the store
  has no instructions (old bundles still offer it); the new UI simply hides it.
  `StorefrontOrderNotifier` emails the owner and the store address (once if they
  match) and the customer if they gave an email, synchronously like the other
  mail here, with a failure only logged: an order is never lost to a mail
  error. The customer email says to expect a possible phone call, not a
  "ready" message: **no SMS or WhatsApp is sent**. `OnlineOrder::code()` (the
  first 8 characters of the id, upper case) is the order number customers see;
  the public order lookup returns it with the fulfilment method, the payment
  instructions (transfer orders only), the store phone and WhatsApp.
  **Order lifecycle (2026-11-15).** An unpaid `transfer` or `in_store` (pay at pickup or on
  delivery) order is held 24 hours by default (a transfer cannot be confirmed
  by the system before handover, so a short hold would cancel orders customers
  have already paid)
  (`dumos.storefront.unpaid_hold_minutes`, env `STOREFRONT_TRANSFER_HOLD_MINUTES`
  and `STOREFRONT_PICKUP_HOLD_MINUTES`, `0` switches that method's expiry off).
  `storefront:expire-unpaid-orders` (every 5 minutes, scheduled) cancels what
  outlived its hold with `cancel_reason = 'expired'`, which frees the stock
  because availability only counts pending orders; it never touches a paid
  order or one with `ready_at` set. Expiry notifies store staff in-app and the
  customer by email. `POST /app/online-orders/{id}/ready` (the POS "Email
  customer: ready" / "Mark ready" button) stamps `ready_at` once and emails the
  customer if they gave an address; it is idempotent (no second email) and a
  ready order stops expiring. A manual cancel from the till stamps
  `cancel_reason = 'store'` and emails the customer too. Fulfilling sends no
  email. There is still no SMS or WhatsApp.
  `storefronts.locale` (default `en`) and `enabled_locales` are returned by the
  public `show` payload and the admin detail.
  `storefronts` also carries `accent` (a `#RRGGBB`), `tagline`, `whatsapp`,
  `pickup_minutes` and `opening_hours` (JSON), all nullable and returned by
  `GET /storefront/{slug}`; nothing writes them yet (the admin settings tab,
  storefront redesign phase 4, will). `storefronts` is not synced to the
  client, so there is no SQLite counterpart.
  Each storefront product also carries `stock_quantity` (units on hand at the
  selected branch, `Product::scopeWithStockAt`, before pending online orders)
  and `in_stock` (`stock_quantity > 0`), added 2026-11-14 for the card's stock
  hint. Both are additive, so older web bundles ignore them; the resource is
  only used by `show` and `products`, which both apply the scope.
  - **Enforced by omission, not by a deny-list.** A never-delegatable action
    (delete a user/store, edit another admin's profile/role, coupons and
    referral payouts, the subscription/platform config endpoints) simply has
    **no `permission:*` slug wired to its route** — it stays
    `role:super_admin`. There is therefore no deny-list that a future change
    could weaken by accident, and no `permission_user` row that could ever
    grant one. Adding a 6th delegatable slug means: seed the `Permission`,
    add it to `DELEGATABLE_PERMISSIONS`, put `permission:<slug>` on the route,
    add it to `web/lib/constants/platform-permissions.ts`, and gate the
    matching button/nav entry in `web/`. Never introduce a slug for an action
    on the never-delegatable list.
  - **`grant_trials` is a pre-existing exception, not part of the catalog.**
    `RolesAndPermissionsSeeder` has granted it to `platform_admin` since long
    before the delegation work, and the grant-trial/activate-plan routes are
    `permission:grant_trials`. It is deliberately not editable from the
    Admin Permissions matrix (which only ever renders the 5 catalog slugs),
    but it *is* included in the serialized `effective_permissions` so the UI
    can gate its buttons on the real capability — see
    `User::SERIALIZED_PERMISSIONS` (= the 5 catalog slugs plus the
    pre-existing `create_accounts`/`grant_trials`).
  - **Two columns back this:** `permission_user.granted` (boolean, default
    `true` — step 2 above) and `roles.is_system` (`true` for the 3 seeded
    platform roles, which can never be renamed or deleted; `false` for every
    custom role created through the UI).
  - **`AdminRoleController` endpoints, all `role:super_admin`:**
    `GET /admin/roles` (the matrix; `super_admin`'s own row is deliberately
    filtered out of `AdminRoleService::listRoles()` because toggling it has no
    runtime effect), `POST /admin/roles`, `PUT /admin/roles/{role}/permissions`,
    `DELETE /admin/roles/{role}` (refused while any user still holds it), and
    `PUT /admin/users/{id}/permission-overrides`.
  - **`effective_permissions` is appended per response, never globally.** It
    costs ~4 queries per slug to resolve, so it is NOT in `User::$appends`:
    the auth responses that the admin panel reads its capability set from
    (login, `/refresh`, both `/admin/session/refresh` branches, the handoff
    exchange) and the permission-override response call
    `->append('effective_permissions')` explicitly. Do not put it back in
    `$appends` — `StaffController`'s collections and `SyncController`'s
    `users` pull would each pay it per row. Coverage:
    `tests/Feature/EffectivePermissionsAppendSitesTest.php`.
  - The custom-role list is dynamic end to end:
    `UpdatesUserProfiles::platformRoleSlugs()` is what `PUT /admin/users/{id}`
    and the create-platform-account endpoint validate `role` against, and
    `web/` merges `GET /admin/roles` with its 3 built-ins
    (`mergePlatformRoleOptions()`) rather than hardcoding a whitelist.
  - **Every custom role carries `manage_platform` too (2026-10-02 fix,
    A-141).** The entire `/admin/*` route group sits behind
    `permission:manage_platform` (`routes/api.php`), but `manage_platform`
    is not one of the 5 catalog slugs `createRole()` accepts — so a role
    created through the UI with, say, only `view_platform_data` used to get
    403'd on every single admin call regardless of which catalog slugs it
    held. `AdminRoleService::createRole()` now always syncs
    `[...$permissionSlugs, 'manage_platform']`; `updateRolePermissions()`'s
    existing "preserve non-catalog permission ids" logic (originally there
    to protect `platform_admin`/`agent`'s `create_accounts`/`grant_trials`)
    already keeps it from being stripped when the matrix is edited, and
    `listRoles()`'s catalog intersect already keeps it out of the matrix
    checkboxes — no new code needed for either. Migration
    `2026_10_02_000004_backfill_manage_platform_onto_custom_roles` grants it
    to any custom role created before this fix. `manage_platform` was also
    added to `User::SERIALIZED_PERMISSIONS` (new `PLATFORM_ACCESS_PERMISSION`
    const) so it reaches `effective_permissions` the same way `grant_trials`
    does. Covered by `AdminRoleServiceTest`,
    `BackfillManagePlatformOntoCustomRolesMigrationTest` and the two new
    custom-role cases in `DelegatedRouteAuthorizationTest`.
  - **Frontend gate is `manage_platform`, not a role-slug allow-list.**
    `web/lib/store/use-admin-auth-store.ts`'s `checkCanAccessAdmin(user)`
    used to hardcode `role === "super_admin" || "platform_admin" || "agent"`,
    which bounced any custom-role user at the login form/layout guard even
    after the backend fix above. It's now
    `checkHasPermission(user, "manage_platform")` — the literal mirror of
    the server-side route gate — so a new custom role never needs a
    frontend change to be let into the dashboard shell. See
    `web/__tests__/admin-auth-permission-helpers.test.ts`.
- **Plans/tiers:** `config/plans.php` defines tier limits (`stores`,
  `staff`, `inventories`) and feature flags per tier (`starter`, `pro`,
  ...); `-1` means unlimited. `SubscriptionService` enforces these
  (`enforceStaffLimits`, `getSubscriptionOwner`).

## Staff credentials: the PIN and the web password are unrelated

`users.pin` (bcrypt, `User::hashPin()`) and `users.password` are two separate
credentials for two separate surfaces, and **neither is ever derived from the
other**. The PIN unlocks the POS and is verified entirely client-side against
the hash the sync pull ships down — `/login` is never involved in staff POS
auth (the client calls `/login` only to link a cloud account, for an
email + password sign-in on the lock screen, and for the owner's throwaway
PIN-reset sign-in below). The password is only for `web/`'s dashboard.

`users.password` is therefore **nullable**, and that is the default state of a
staff account: `StaffController::store()` and the sync-push `users` INSERT both
leave it NULL unless a real password was supplied, and
`AuthenticatesSessions::login()` rejects a null/empty-password account before
it ever reaches `Hash::check()`. Both paths used to fall back to
`Hash::make($pin)` (or `Hash::make('1234')`), which handed every PIN-only staff
account a live `/login` credential with a 10,000-value keyspace on the
predictable `<username>@local.dumosrx.com` address the same method generates.
Do not reintroduce a fallback: if a staff member needs the web dashboard, an
owner sets a real password on create or via `PUT /staff/{id}`. Covered by
`tests/Feature/StaffPinDerivedPasswordTest.php`.

**The PIN has no default either.** `pin` is **required** on `POST /staff` and a
missing one is a 422, because the same rule applies with more force to the
higher-value credential: the PIN is what actually authorises POS actions
(voids, refunds, sales under that identity, and every `sales.cashier_id` and
audit-log attribution that follows). The endpoint used to fall back to the
literal `'1234'`, which the sync pull then shipped to every device as a live,
publicly-guessable till credential (A-89). `required` rather than a generated
PIN because no in-repo caller relies on the old default — `web/` has no
staff-creation form any more and `client/` creates staff locally and syncs
them — so there is nothing to disrupt and no one-time secret to hand back in a
response body.

## `POST /profile/set-pin`: the owner's forgotten-PIN reset (2026-12-29)

The lock screen's "Forgot PIN?" for a `store_owner` (client/AGENTS.md, "Owner
PIN reset from the lock screen") is the first caller of this route. It changes
only `$request->user()`'s own PIN (a `user_id` in the body is ignored), takes
exactly four digits (`digits:4`; `size:4` used to accept `abcd`), hashes with
`User::hashPin()` and then calls `SyncRowStamp::bump()`. The bump matters:
`save()` never moves `_version`, so without it a device holding an un-pushed
edit to the owner's `users` row at the old version could push the old PIN hash
back (the A-245 rule). Verification stays client-side, so only the hash leaves
the server, through the sync pull. Rate limits: the protected group's
`throttle:60,1` per user on this route, and `throttle:auth` (5 a minute per IP)
on the `/login` that has to come first.

The client signs in to get a token for this call and logs that token out at
once. It sends **no `device_id`** on that `/login`: `logout()` runs
`TillTokenRotator::endLineage()`, which deletes every `till-rotated` token of
the token's device, so a throwaway token carrying the till's own device id
would delete the till's grace token. Without one the server mints a random
`DRX-` id and the logout touches only the throwaway token. Covered by
`tests/Feature/ProfileSetPinTest.php`, which also pins that a throwaway login
carrying the till's id ends the till's grace token. That random id means
`login()`'s new-device check can email the owner a "new device login" alert
for the reset; this is kept on purpose (DEC-087): there is no request flag to
skip the alert, because anyone holding the password could send it too. The
alert only fires when none of the owner's other tokens shares the IP or user
agent, so a till linked as the owner does not trigger it. The client retries
a failed `/logout` once and then logs a crash report (no token or password);
a token left behind lives until its normal expiry and shows in the owner's
Sessions list as "PIN reset".

## No tenant-facing endpoint may create a lockout only a super_admin can undo

`users.is_active = false` and `stores.deleted_at` both make `CheckAccountStatus`
403 every request in the protected group, and the only way back out of either
is a super_admin call (`POST /admin/users/{id}/reactivate`,
`POST /admin/stores/{id}/restore`). So a self-service endpoint that can reach
those states from inside the tenant is a support ticket by construction, and
two of them could:

- **`DELETE /staff/{id}` / `is_active: false` on `PUT /staff/{id}`** refuse two
  targets with a 422: the **tenant owner** and the **caller themselves**. The
  owner's own row is deliberately visible and editable through these endpoints
  (the web staff table's "Main Account"), and `manage_staff` is not
  owner-exclusive — so any admin- or manager-role staff member could deactivate
  the owner and take the whole tenant offline, with nobody left inside it able
  to reverse that (A-85). `AdminUserController::deactivateUser()` refuses
  self-deactivation for the same reason. Both pinned by
  `tests/Feature/StaffSelfLockoutGuardTest.php`.
- **`DELETE /stores/{id}`** refuses with a **409** when it is the caller's last
  remaining store, because `Store` soft-deletes and one "Remove store" click
  otherwise bricked a paying single-store account (A-84). When it does archive
  a store it stamps `deleted_by_id`/`deletion_reason` the way
  `AdminStoreDeletionService::archiveStore()` does, so the state is not silently
  different from an admin-archived one.

`CheckAccountStatus`'s `STORE_ARCHIVED` 403 distinguishes the two cases —
`archived_by: 'owner' | 'administrator'`, with matching `reason` text — since
telling an owner who just removed a branch themselves that "an administrator
archived this store" guarantees a support ticket that starts from the wrong
premise. Pinned by `tests/Feature/StoreSelfDeletionGuardTest.php`.

## Admin: owner vs. staff accounts, and the store detail endpoint

Two different columns decide what a user "is", and mixing them up has already
caused one shipped bug (`AdminUsersStoreResolutionTest`):

- **Owner** — `stores.user_id` points at them (`User::stores()`/`store()`).
- **Staff** — their own `users.store_id` points at a store
  (`User::employerStore()`). An owner's `store_id` is *supposed* to be null,
  so the two read as complementary — but **do not rely on that for
  authorization**: accounts created before 2026-09-22 carry a stale
  `store_id` on the owner's own row (`docs/FIXED_BUGS.md` A-127, and the
  repair migration that clears it). Ask `stores.user_id` first.
- **Platform account** — neither (super_admin / platform_admin / agent).

Two *other* user columns look adjacent and are not: `referred_by_id` is the
customer **referral program** pointer (an unrelated store owner who signed up
through the caller's link) and `registered_by_id` is platform attribution.
Neither is a staff relationship, and neither may ever widen a staff query:
`DashboardService::getSummary()`'s `staff` array used to `orWhere(
'referred_by_id', …)`, so a referred owner was returned to the caller as one
of their employees, email and last-login included — cross-tenant PII through
an ordinary authenticated endpoint (A-83). Referral data has its own scoped
endpoint (`GET /subscription/referral-stats`, display name/store/status only).
Pinned by `tests/Feature/DashboardStaffScopingTest.php`.

`GET /admin/users` exposes that distinction through **`account_type`**
(`owners` | `staff` | `platform`; omit it for every account, which is what
every pre-2026-09-29 caller gets) and **`store_id`** (accounts affiliated with
one store, as its owner *or* its staff). The two combine:
`?account_type=staff&store_id={id}` is "this store's team" and is the single
source the admin panel uses for a staff list — both on the Store Details page
and in a store owner's profile dialog. An unrecognized `account_type` is a
422, never a silently-ignored filter. Each row now also carries `store_id`
(the resolved owned-or-employer store) and `is_store_owner`.

**What a store sees of admin activity (DEC-058).** `GET /dashboard/summary`
`recent_activities`, the store Activity log (`GET /logs`), the non-super-admin
branch of `GET /alerts` and the device `audit_logs` pull drop
`ActivityLog::ADMIN_ONLY_ACTIONS` (`withoutAdminOnlyActions()`), which since
Phase 6 also lists the admin-issued sign-in rows (onboarding and demo link
issued/used, `TILL_RELINK_CODE_ISSUED_BY_ADMIN`) and since Phase 7
`ADMIN_SYNC_DEVICE_FORGOTTEN`. The dashboard
also applies `visibleToCurrentOperator()` and returns rows through
`ActivityLog::toStoreActivityRow()`: actor first/last name only, never the
user's email, phone or role.

Each row's `role` is a display label (`ucwords` of the slug, so `admin` reads
"Admin", never "Store Admin"); `role_slug` is the raw slug and the only thing
UI logic may key off. `lastActive` (relative `last_login_at`) and `joinedAt`
(`created_at`, `M d, Y`) are legacy display strings kept for older bundles;
`last_login_at` (null when the user never signed in) and `created_at` are the
ISO instants the web renders as "Last signed in" and "Joined" (A-499).

`filters.account_type` is accepted by `POST /admin/users/bulk-notify` too, and
the web panel always sends it: the dialog quotes the filtered list's own total
as the recipient count, so without it "Notify All Filtered" would mail a wider
set than the number shown.

`PUT /admin/stores/{id}/referrer` (`AdminStoreReferrerService`, super_admin
only) lets a super admin correct who referred a store's owner — e.g. when a
manager referred someone who signed up without using the referral link.
Attribution lives on the owner (`users.referred_by_id`), never on the store,
mirroring the sibling `PUT /admin/stores/{id}/account-manager`. It is
forward-only: it writes `referred_by_id` and an `ActivityLog` row
(`STORE_REFERRER_REASSIGNED`, both the previous and new referrer id in
`properties`) and nothing else — it never touches `referral_credit_transactions`
or any other credit/commission row, so past referral payouts stay exactly as
they were computed. Reassigning to the current referrer is accepted as a
no-op (no second audit entry); a self-referral, an unknown referrer id, or a
store with no owner are all refused with a 422. Because
`AccountManagerController::resolveFor()` falls back to the referral when a
store's owner has no explicit `account_manager_id`, changing the referrer can
also change that store's *resolved* account manager — the two endpoints are
independent writes, but not independent reads.

`GET /admin/stores/{id}` (`AdminStoreDetailService`, `view_platform_data`, 404 for
an unknown id) is the single-store payload behind the admin panel's Store
Details page: store profile, owner, current subscription, account manager,
sync health, storefront publish state, Paystack subaccount/payment config,
entity counts, the last 5 payment transactions and the last 8 activity-log
entries. It deliberately does **not** embed the staff list — that is the
`/admin/users` filter above, so one implementation serves both surfaces. Its
revenue figure comes from `AdminStoreService::revenueSubquery()`, shared with
the fleet list so the two can't drift apart.

Its `business_metrics`/`operational_metrics` blocks come from
`AdminStoreMetricsService`, a separate class for the file-size rule; every
sales figure in it reuses the same store scoping as `revenueSubquery()`
(`salesQuery()`: `sales.store_id` when set, else the owner's or staff's
`cashier_id` for rows synced before that column existed, soft-deleted rows
excluded). `counts.products`/`counts.customers` read off
`operational_metrics.inventory` rather than re-querying, so the two can never
quote different numbers for one store (A-144).

Access is `permission:view_platform_data`, not super_admin only: money
(`revenue`, `business_metrics`, `recent_transactions`, `overview` amounts and
`overview.stock_at_cost`) goes to super_admin only, and `sync_state` only to
callers with `view_platform_health`. `counts.stock_value` and
`operational_metrics.stock_value` still go to every caller; they are kept for
one release for older admin bundles, then gated (O1, Phase 6; ACT-042).

**`overview` (Phase 6, `StoreOverview\StoreSalesOverview`).** The Overview
tab's numbers and chart: `timezone`, `as_of` (= `operating_status.contact_at`),
`today {count, amount?}`, `last_30 {count, amount?, average?}`,
`all_time {count, amount?, first_sale_at}`, `stock_at_cost?`, `daily`
(30 store-local days, zero-filled, today last), `monthly` (6 months, current
last) and `count_change_pct` (sale counts vs the 30 days before; null when
that period had none). Amount keys are present only for super_admin and are
raw numbers in the store currency. Sales come from
`StoreOperatingStatus::salesQuery()`, so legacy null-store sales count only
for the owner's oldest store, the same rule as the list's `sales_30d_count`;
`last_30` is the same rolling `store_status.sales_count_days` window, so the
two agree except for the snapshot's up-to-an-hour lag. The daily bars are
calendar days and `last_30` is a rolling 30×24h, so the bars don't sum
exactly to it; that is intended, not a second definition to reconcile. Days
use `StoreOperatingStatus::timezone()` (the currency's zone while the store
is still UTC, O13). It runs four queries: one with conditional sums for the
windows, one all-time, one `GROUP BY` day and one `GROUP BY` month.
`App\Support\LocalDaySql::date()` is `DATE()` over a zone's **current** UTC
offset for every row (no driver converts per-row portably), so it only
disagrees for rows on the other side of a DST switch; `activeDays()` uses it
too. `registered_at` is the ISO `created_at`, beside the legacy `M d, Y`
string. `operational_metrics.stock_activity.adjustments` /
`adjustments_last_window` count only `movement_type = 'adjustment'`;
`movements` still counts every type. Covered by
`tests/Feature/Admin/AdminStoreOverviewTest.php`.

**Support logins (O2, `StoreList\SupportLogins`).** A user whose `store_id`
is this store but whose `role` is a platform role
(`AdminUserService::platformRoleSlugs()`: the three built-ins plus custom
non-system roles) is a support login, not staff. `counts.staff`,
`operational_metrics.staff_count` and the active-session count leave them
out (a correction: they used to be counted). The detail carries
`support_access {count, includes_viewer}`, where `includes_viewer` is true
when the calling admin is one of them, and every `GET /admin/users` row
carries `is_support_login` so the web filters on a server flag instead of a
role list. No email-domain guessing. `SupportLogins` matches custom roles
through a `roles` subquery, so the detail request runs no separate roles
lookup. Covered by
`tests/Feature/Admin/AdminStoreSupportLoginsTest.php`.

**Plan card data (`StoreList\StoreBillingSummary`).** `billing_summary
{paid_by_currency: {CODE: amount}, payments_count}` sums the owner's
`payment_transactions` with `status = 'success'`, selected like
`getBillingHistoryForStore()` (the owner's subscription ids, or
`metadata->user_id`), per currency through `CurrencyTotals::fromPairs`, never
across currencies. It is present only for callers with
`view_platform_revenue`, the Billing history route's gate; an owner who never
paid gets `{paid_by_currency: {}, payments_count: 0}` (always a JSON object).
`plan_summary.billing_cycle` is `monthly|yearly|null` from the newest
successful payment's `metadata.billing_cycle` (manual activations) or
`metadata.interval` (online checkout); a payment carrying neither gives null,
not the checkout's `monthly` default. Both are owner-wide:
subscriptions belong to the owner, so a multi-store owner's stores all show
the same figures. This is what the store page shows as "Paid DumosRx"; the
old `revenue` key is the store's own sales (A-515). Covered by
`tests/Feature/Admin/AdminStoreBillingSummaryTest.php`.

**Billing history rows (`BillingHistoryRows::from`).** Each row of
`/admin/stores/{id}/billing-history` and of `recent_transactions` also
carries `billing_cycle` (`metadata.billing_cycle`, else `metadata.interval`),
`payment_method` (`metadata.payment_method` from a manual activation, else
Paystack's `verification_data.channel`) and `period_end` (`Y-m-d` of the
paid-for subscription's `end_date`, one `subscriptions` lookup per list),
each null when nothing records it. It starts from
`PaymentTransaction::toBillingHistoryRow()` (so `created_at`, `rebate` and
`rebate_reason` are there too) and only swaps `amount` for the payment's own
currency. Added fields only; the old keys keep their
shape. Covered by `tests/Feature/Admin/AdminStoreBillingHistoryFieldsTest.php`.

`operational_metrics.last_active_at`/`last_active_human` name a timestamp;
`last_active_by` (`AdminStoreOperationalMetricsService::lastActive()`) names
the person behind it. The three candidate signals (`stores.last_sync_at`,
the latest sale's `cashier_id`, the latest `activity_logs.user_id`) already
disagree on who acted, so the method takes the most recent of the three and
resolves *that one's* actor — a sync has no actor, so it reports "Device
sync" instead of a name. `active_sessions` counts live tokens only: an
expired token is not a session, and the admin's own `Impersonation Token`
and rotated till tokens are platform activity, not the store's.

`operationalMetrics()`/`businessMetrics()` are split across two services
(`AdminStoreOperationalMetricsService`/`AdminStoreMetricsService`) purely
for the file-size rule — the former depends on the latter for
`salesQuery()`/`money()` rather than duplicating them. Both route every
timestamp through `clampToNow()`: an offline POS device's wall clock can
drift or be misconfigured, and the sync pipeline trusts whatever
`created_at`/`updated_at` it pushes with no server-side validation, so
"Last Active"/"Sync Health" could otherwise read a future time from a
clock-skewed device. `stockValueRaw()` scopes `stock_batches` via
`product_id -> products.store_id` rather than the batch's own `store_id`,
which is not authoritative on real data — see `docs/KNOWN_BUGS.md` `A-145`
for the deeper, still-open quantity-accuracy issue this doesn't fix.

`Store` uses `SoftDeletes`. Archiving a store (`DELETE /admin/stores/{id}`)
only stamps `deleted_at`, so the global scope drops it from the fleet list,
sync and every other Store query until `POST /admin/stores/{id}/restore`.
The irreversible `DELETE /admin/stores/{id}/purge` lives in
`AdminStoreDeletionController`/`AdminStoreDeletionService`; it requires
`confirmation` to be the store name (trimmed, any case; the legacy literal
`DumosRx` is accepted for one release, ACT-048) **server-side**, and
`GET /admin/stores/{id}/purge-preview` (`StorePurgePreview`, read-only) gives
the Delete dialog its counts. The purge clears every
table carrying a `store_id` by schema introspection because almost none of
those columns has a real foreign key. On a whole-tenant purge, `PurgedUserRowSweeper`
also sweeps storeless rows via `user_id` and user-alias columns
(`purchase_orders.ordered_by`, `stock_movements.performed_by`), cascading
descendants via `CHILDREN` (`customers`, `suppliers`, `products`, `purchase_orders`).
See `docs/ADMIN_STORE_LIFECYCLE.md`.

Two things restore and purge now guarantee, both from A-40/A-41 and both
detailed in that file: every archive/restore/purge `ActivityLog` row is
written **inside** the action's own transaction (archive and restore rows
carry `store_id`; `STORE_PURGED` does not, because the store is gone, and keeps
the name and id in `description`), and a
restore reports `was_suspended`/`suspension_reason`/`warning` because
archiving never cleared `stores.status`. And a standing note for whoever
changes the schema: `stores.store_slug`/`stores.device_id` are unique across
archived rows too, which is the only reason `restoreStore()` needs no
collision check — make either index soft-delete-aware and that check has to
be added in the same change.

Covered by `tests/Feature/Admin/AdminUsersAccountTypeFilterTest.php`,
`tests/Feature/Admin/AdminStoreLifecycleAuditTest.php`,
`tests/Feature/Admin/AdminStoreDetailTest.php`,
`tests/Feature/Admin/AdminStoreSearchAndMetricsTest.php` and
`tests/Feature/Admin/AdminStoreDeletionTest.php`.

**Gotcha this surfaced, worth remembering anywhere a freeform array is
validated:** adding a nested rule (`filters.account_type`) alongside the
array rule (`filters`) makes `$request->validate()`'s return value rebuild
`filters` from the *nested rules only*, so the un-ruled `role`/`search` keys
vanish from `$validated`. `bulkNotify` silently notified every account for one
commit because of it. Read that kind of bag off `$request->input('filters')`
after validating, not out of `$validated`.

## Editing a platform user: the guards that must stay on the service

`PUT /admin/users/{id}` (`AdminUserController::updateUser` →
`AdminUserService::updateUserProfile()`, implemented in the
`Concerns\UpdatesUserProfiles` trait) is the only way to edit an existing
account's profile, and a super_admin may edit *any* account including
another super_admin's. Two things make that safe, and both live on the
**service**, not the controller, so a future second call site cannot skip
them:

- **`assertNotSelfRoleChange()`** — a super_admin cannot change their own
  `role`. Other fields on their own account are still editable; only the
  role is frozen. (The pre-existing self-deactivation guard in
  `deactivateUser` sits on the controller instead; this one deliberately
  does not follow it down to the layer, because the service is the actual
  write.)
- **`assertNotLastActiveSuperAdmin()`** — before any role change away from
  `super_admin` on *any* user, the count of other `super_admin` rows with
  `is_active = true` must be non-zero. Deactivated and soft-deleted
  super_admins do not count, so demoting the last usable one is refused
  even when dormant rows exist. Nothing enforced this before 2026-10-01 —
  the platform could be left with no reachable super_admin.
- **`assertNotStoreTenant()`** — a role change is refused unless the target
  currently holds a platform role slug *and* owns no store, so a store owner
  or store staff member can never be turned into a platform account (or have
  a stale platform role on an owner row changed) from this endpoint. Contact
  fields on those accounts stay editable. `users.store_id` is deliberately
  not the test, since owners created before 2026-09-22 carry a stale value
  (A-127); staff are caught by their non-platform role. Added 2026-12-24.
  Only a super_admin reaches the endpoint at all (`role:super_admin` on the
  route).

Deactivation and reactivation (`POST /admin/users/{id}/deactivate|reactivate`,
`manage_account_status`) have their own service guards in
`Concerns\GuardsDeactivation`. When the target holds `super_admin` (column or
`userRole`), the caller must be a super admin, checked **first** so a
`platform_admin` always gets the same 403 and cannot probe how many super
admins are active (`AuthorizationException`, turned into a 403 by the
controller; a `platform_admin` can still turn owners, staff and other platform
admins off and on). Deactivating a super admin also needs another active super
admin (422 "There must always be at least one super admin."). That count runs
in the same `DB::transaction` as the write, with `lockForUpdate()` on every
super-admin row in id order, so two super admins turning each other off at once
serialise on MySQL and the second sees the first's write and is refused. The
role-edit guard `assertNotLastActiveSuperAdmin()` uses the same locked check.
SQLite ignores `FOR UPDATE`, so the suite pins only the sequential case (the
second request reaching the service after the first committed); the
concurrent case relies on InnoDB row locks and is not tested. With a super-admin
caller the 422 is otherwise unreachable, because the caller is an active super
admin and self-deactivation is refused first (422 on the controller).
`CheckAccountStatus` checks `is_active` before its super-admin early return
(A-572), so a turned-off super admin's existing tokens stop working at once.
`User::$attributes` defaults `is_active` to `true` (the column's own default)
so a freshly created model in memory reads active, as it does once reloaded.
Effects on an owner's tills: `docs/ADMIN_STORE_LIFECYCLE.md` "Turning off a
user's sign-in". Covered by `AdminDeactivationGuardsTest` and
`DeactivatedOwnerTillTest`.

All three throw `ValidationException`, which is why
`AdminBaseController::withErrorResponse()` now re-throws that one exception
type instead of folding it into its generic 500: a guard rejection has to
surface as its own 422 with its message intact.

**Scope is deliberately narrow:** `first_name`, `last_name`, `phone`,
`email`, `role` only. Password, `is_active`/status and plan/trial fields are
`prohibited` in the request rules — they each already have a dedicated
endpoint (`reset-password`, `deactivate`/`reactivate`,
`grant-trial`/`activate-plan`), and silently ignoring them would let a
caller think a password change had taken effect. `role` is restricted to
`AdminUserService::PLATFORM_ROLES` (`super_admin|platform_admin|agent`);
store-tenant roles are tenant-owned and are not assignable here.

The audit row (`USER_PROFILE_UPDATED`) is the first admin-user action to use
`activity_logs.properties` for a real before/after diff, and it records
**only the fields that actually changed** — an update that changes nothing
writes no log at all. Note `A-131` in `docs/KNOWN_BUGS.md`: the
`'status' => 'success'` key every one of these `ActivityLog::create()` calls
passes is not a real column and is silently dropped, so never assert on it.

Covered by `tests/Feature/Admin/AdminUserProfileUpdateTest.php`.

## Admin "New password": a reset link, never a password (A-497)

`POST /admin/users/{id}/reset-password` (`AdminUserService::forcePasswordReset`, from the `ForcesPasswordResets` concern)
does not create a password. It calls `App\Services\Auth\PasswordResetLinkSender`,
the same sender `POST /forgot-password` uses: a 64-char token hashed into
`password_reset_tokens`, a `PasswordResetEmail` with
`config('app.frontend_url')/reset-password?token=…&email=…`, consumed by
`POST /reset-password` (60-minute expiry, single use). The user's current
password keeps working until they use the link.

- A user with no email gets a 422 ("This user has no email address, so a reset
  link cannot be sent."); there is no password fallback.
- The route carries `throttle:admin-password-reset` (5/min per signed-in admin,
  `AppServiceProvider`). It must not use `throttle:auth`: that is one per-IP
  bucket shared with login, register, forgot-password and reset-password, so
  an admin's resets would lock their whole office or carrier-NAT IP out of
  signing in, and the target out of using their link.
- One `DB::transaction` writes the `PASSWORD_RESET_FORCE` row, then the
  notification, then issues the link, last. If any step throws, the token row
  and (on the `database` queue) the queued mails roll back with the audit row,
  so a link never goes out unaudited and an audit row never claims a link that
  failed.
  That rollback holds only for `QUEUE_CONNECTION=database`. On redis, sqs or
  any other queue, `notifyUser()`'s mail is dispatched immediately and survives
  a rollback: before changing the driver, set `after_commit => true` on the
  queue connection (or `afterCommit()` on these mailables). DEC-059.
- Response: `message`, `email`, and `temp_password: null`. The null field stays
  for older admin bundles, which read it and show nothing; it can be removed
  once no cached bundle predates A-497.
- The `PASSWORD_RESET_FORCE` row records the actor (`user_id`), the target's
  email and id, and `store_id`: the optional request field `store_id` when
  given (the admin Stores "Help them sign in" dialog sends the store being
  viewed, so a multi-store owner's reset lands on that branch), else the
  target's oldest owned store, else their employer `store_id`. A `store_id`
  that is neither one of the target's owned stores (archived ones count, since
  an archived store's page still offers the dialog) nor their employer store,
  or is not a string, is a 422 on `store_id` and nothing is sent or logged.
  The method lives in `Services/Admin/Concerns/ForcesPasswordResets.php`
  (used by `AdminUserService`). The token never reaches a log, notification or
  response; the queued `PasswordResetEmail` payload holds the link, exactly as
  forgot-password's does.

Covered by `tests/Feature/Admin/AdminForcePasswordResetAuditTest.php` and
`tests/Feature/ForgotPasswordLinkTest.php`.

**Add to team is an invite (phase 10).** `POST /admin/users` takes `password`
as optional (`nullable|min:8`). Without one the account gets
`Hash::make(Str::random(64))`, and after the create transaction has committed
`Users\PlatformInviteSender` sends the same reset link with `&next=admin`
appended (`PasswordResetLinkSender::send($user, next: 'admin')`; the web's
reset page maps only that fixed value to `/admin/login`) and writes
`PLATFORM_INVITE_SENT`. The link lasts the usual 60 minutes; Reset password
sends a new one (DEC-081). The response adds `invited`: true when the link went
out, false when a password was given (older bundles, unchanged behaviour) or
the mail threw, in which case the account is kept, the error is logged and no
invite row is written. The mail is the queued `PasswordResetEmail`, so its
wording is the reset template's. Covered by `AdminPlatformInviteTest`.

## A new store's time zone comes from its currency (A-502)

`Store`'s `creating` hook fills a blank `timezone` from
`StoreTimezones::forCurrency($store->currency)` (NGN `Africa/Lagos`, XAF
`Africa/Douala`, GHS/KES/ZAR their own zones, anything else `UTC`), so every
creation path is covered without each one remembering to set it. An explicit
value wins. A later currency change does not move the time zone; a super admin
sets it on the store profile. Existing `UTC` stores were not backfilled
(ACT-035).

## Editing a store's profile (`PUT /admin/stores/{id}`, super_admin only)

`AdminStoreProfileController::update` → `AdminStoreProfileService::updateStoreProfile()`
lets a `super_admin` update editable profile columns (`name`, `store_type`,
`address`, `location`, `phone`, `email`, `currency`, `timezone`,
`vat_percentage`, `pcn_license`, `registration_number`) and `prohibited`s
`status`, `user_id`, `store_slug`, `is_demo`, `subscription_tier`, and Paystack
account columns. Only actual changed fields save and write a
`STORE_PROFILE_UPDATED` `ActivityLog` diff; any save calls `SyncRowStamp::bump()`
so tills pull the change and stamps `storefront_dirty_at` when published fields
(`store_type`/`currency` included) change. `AdminStoreDetailService::ownerPayload`
also exposes `first_name` and `last_name` so `StoreOwnerCard` can edit the owner
via `PUT /admin/users/{id}` without sending `role`. Covered by
`tests/Feature/Admin/AdminStoreProfileUpdateTest.php`.

## Deleting a platform user: the guard sits on the service, not the dialog

**Deprecated (phase 10, O5).** The Platform users redesign removes the Delete
action (web W3); the endpoint and every guard below stay unchanged for older
admin bundles and the OpenAPI marks it `deprecated`. Remove it one release
after the redesign reaches production (ACT-050).

`DELETE /admin/users/{id}` (`AdminUserController::deleteUser` →
`AdminUserService::deleteUser()`) is a super_admin-only, destructive
soft-delete endpoint; the dialog copy now says exactly that — records are
kept, not erased, the email becomes reusable, and there is no restore
button in the admin panel, rather than calling the deletion permanent or
promising an undo that doesn't exist. Before 2026-10-08 the only friction
was a client-side type-the-email confirmation dialog — the service deleted
whatever id it was given, including the caller's own account and other
platform accounts.

`AdminUserService::assertDeletionAllowed()` now runs first, inside the same
transaction, before the target's stores are archived or the user row is
touched, so a refused deletion leaves no partial side effect and writes no
`USER_DELETION` activity log entry:

- Refuses outright when there is no authenticated actor (`Auth::id()` is
  `null`) — a command or queued job calling `deleteUser()` with nobody
  signed in is refused rather than silently no-op'ing the self-check.
- Refuses when the target id equals `Auth::id()` — the caller cannot delete
  themselves, last-super_admin-or-not.
- Refuses when the target holds a platform role, checked against **both**
  role signals a user can carry: the legacy `users.role` column and the
  resolved RBAC role (`userRole->slug`, via `role_id`). The platform set is
  `self::platformRoleSlugs()` (from the `UpdatesUserProfiles` trait this
  class already uses for the profile-edit guards) — `super_admin`,
  `platform_admin`, `agent`, **plus every custom role** (`Role::is_system =
  false`), not a separate hardcoded list. `AdminRoleService::createRole()`
  is the only creator of non-system roles, is itself super_admin-only, and
  force-adds `manage_platform` to every one it creates, so every non-system
  role is a platform role by construction — there is no store-scoped custom
  role this would wrongly catch. Checking only the legacy column would miss
  a user whose `role` says `store_owner` while `role_id` points at a
  platform `Role` — the same mismatch a direct `role_id` write (or a stale
  migration) can produce.

All three branches throw the existing `App\Exceptions\StoreActionBlockedException`
(the same one `AdminStoreDeletionService` throws for store archive/purge
refusals, kept to one error shape across both destructive admin flows)
rather than a new exception type.
`AdminUserController::deleteUser()` catches it and returns 422 with the
message intact, mirroring `AdminStoreDeletionController`; without that catch
`AdminBaseController::withErrorResponse()` would fold it into a generic 500.
Ordinary deletions (a store owner, a staff account) are unaffected — staff
own no stores, so the owner-stores archive loop never touches their
employer's store. Covered by
`tests/Feature/Admin/AdminUserDeletionGuardsTest.php`.

`AdminUserService::canDeleteUser()` is the single source of truth behind
both `assertDeletionAllowed()` (the enforcement) and `getGlobalUsers()`'s
advisory `can_delete` row flag, so the two can never disagree. The admin
users table hides its Delete action whenever `can_delete === false`, so a
row that the service would refuse never renders a control that fails on
click; `can_delete` is advisory only — the service re-checks on the actual
`DELETE` call regardless of what the client sends.

## Server-side sort and filter on `GET /admin/stores` and `GET /admin/users`

Both list endpoints accept `sort`, `direction`, and a `page` that is clamped
via `max(1, (int) ...)` — never a raw pass-through of the query value, which
used to let a non-numeric or negative `page` reach the paginator directly.

**`ListSortResolver`** (`app/Services/Admin/Support/ListSortResolver.php`) is
the only thing allowed to turn a request's `sort` value into an `orderBy()`
column. Its `storeColumns()`/`userColumns()` `match` arms *are* the
allow-list — no request value ever reaches `orderBy()` directly, so there is
no SQL-injection surface here regardless of what `sort` contains. An
unrecognized value returns `[]`, and the service falls back to `latest()`.

- Stores: `name`, `created_at`, `status`, `total_revenue`, and `needs_you`.
  `needs_you` is not a `ListSortResolver` column: `StoreStatusListFields::
  orderByNeedsYou()` applies fixed directions (`direction` is ignored), read
  through correlated subqueries on `store_status_snapshots`:
  `COALESCE(needs_rank, 5) ASC` (a store with no snapshot yet sorts after every
  rank-4 store), `COALESCE(sales_30d_count, 0) DESC` (a count, so currencies
  are never compared), then `stores.id`. The raw SQL holds no request value.
- Users: `name` (sorts by `first_name` then `last_name`), `email`,
  `created_at`, `last_login_at`, `role`.
- **Deliberately excluded:** `plan` and `owner` (stores), `last_sync`
  (users/staff), and anything else derived only after the paginated query
  returns — `plan` comes from the owner's latest subscription in PHP, `owner`
  is a concatenation across a relation, and `last_sync` comes from the
  post-query `latestDevicePerUser()` lookup. Sorting by one of these would
  only reorder the 10 rows already on the current page, not the full result
  set — silently wrong instead of refused. Their headers render as plain,
  non-interactive headers.
  `AdminListSortingTest::columns_computed_after_the_query_are_not_sortable`
  pins this for `plan`.
- `ListSortResolver::direction()` accepts only an exact lowercase `asc`;
  anything else, including `ASC` or `Ascending`, defaults to `desc`. The
  frontend must send lowercase.
- Both services append a deterministic id tiebreaker (`stores.id` /
  `users.id`) after the allow-listed columns, and after the `latest()`
  fallback too, since the 50-row export pages walk that default order and
  `created_at` ties are common (bulk registrations, one sync push). `status`
  (stores) and `role` (users) are low-cardinality; without the tiebreaker,
  two independent LIMIT/OFFSET pages over a tie-heavy sort could return the
  same row twice and skip another entirely.
  `AdminListSortingTest::store_pagination_is_stable_under_a_tie_heavy_status_sort`
  and `::user_pagination_is_stable_under_a_tie_heavy_role_sort` describe this,
  but **do not currently protect it**: the suite runs SQLite `:memory:`, which
  returns tied rows in a deterministic rowid order, so both tests still pass
  with the tiebreaker lines removed (verified). Keep the tiebreaker regardless
  — MySQL gives no such guarantee. See the entry in `docs/KNOWN_BUGS.md`.

**Row fields worth knowing.** `account_manager_is_explicit` says whether
`account_manager` came from an explicit reassignment or fell back to
`registered_by_id`/the platform default, so the admin UI can show "(default)".
`currency` (stores, and users via the owned-or-employer store) is the store's
own code. `revenue` and the admin billing-history `amount` strings go through
`CurrencyTotals::format()` (`₦` for NGN, otherwise `"XAF 125,000"`), never a
hard-coded `₦`; billing history formats each row in the currency it was recorded
in. Manual plan activations (`activate-plan` on a store or a user) record the
store's currency, or NGN for an owner with no store (A-500). Rows recorded as
NGN before that are left as they are.

**Row fields for the redesigned list (phase 5, additive).** `getStores()`
composes `app/Services/Admin/StoreList/`: `StoreListQuery` (filters, search,
sort), `StoreListRow` (the payload) and `PhoneSearch` (pure). Beside the old
fields, which stay for export and old admin bundles (`plan` is still the
latest subscription's name string, `stores` is still 1), each row has
`location`, `owner_id`, `owner_phone` (the owner's phone, else the store's,
O9), `owner_whatsapp` (international digits from that phone and the store
currency's calling code, null when there is no phone or no known code),
`owner_has_email`, `owner_store_count` (the owner's unarchived stores;
`GET /admin/stores/{id}` carries the same `owner_whatsapp` top-level, from the
same phone fallback, for the store page's Help them sign in dialog),
`products_count` and `sales_30d_count`, plus `subscription: {name, state,
is_trial, ends_at, overdue_days}` built from the snapshot's `plan_*` columns
(so the cell, the Trial tab and the plan filter always agree, and a page costs
no per-row subscription queries; `AdminStoreListRowFieldsTest` pins the
export page's query count as independent of its row count). Only a store with
no snapshot or no `plan_state` yet is resolved live by
`SubscriptionService::effectiveSubscriptionWithState()`. A lapsed owner shows
their latest subscription's name and end; `overdue_days` is whole days past
`ends_at` for `in_grace`/`lapsed` only, computed at read time. Like the
status, the plan state can be up to about two hours behind a change that only
time makes (a trial ending), and is refreshed at once by any subscription
write. The plan's suggested
`plan: {…}` object was renamed `subscription` because `plan` already carries
a string old bundles read. Super_admin only: `revenue` (all time),
`sales_30d_amount` and `stock_at_cost`, formatted in the store's currency.
`products_count`, `sales_30d_*` and `stock_at_cost` come from the snapshot
(null until its first refresh after the `000011` migration), so they are as
late as the status (see "How late the list can be"); sales use the status's
own sales rule (voided out, legacy null-`store_id` rows by staff, and by the
owner only for their oldest store), stock is `SUM(quantity × cost_price)` over
live batches of live products, the same definition as the fleet stock value.
`operating_status` also carries `contact_at`, `last_sale_at` and
`stuck_changes`.

**Search** matches the store name, id, `stores.device_id`, `location`,
`address`, any `user_devices.device_id` registered to the store (a second
till), and the owner's first name, last name and email. A term made only of
digits and `+ - ( ) .` spaces is also a phone search when at least 7 digits remain after the prefix below is stripped (so `+234 000` or `0000000` never becomes a broad match):
`PhoneSearch::digits()` strips a `+`/`00` calling code (NGN 234, XAF 237, GHS
233, KES 254, ZAR 27), or a leading trunk `0`, or an unprefixed calling code
when the term has 11+ digits, and the rest is matched with `LIKE` against the
digits of the owner's and the store's phone (a portable `REPLACE` chain, so
MySQL and SQLite agree). A term with letters (a store or device id) is never a
phone search.

**Store status on list rows.** Each store row has `operating_status:
{key, label, display_label, needs_rank, computed_at} | null`, read only from
the eager-loaded `statusSnapshot` (null until the store's first refresh); the
list never computes a status live. `display_label` is `Suspended` for a
suspended store and the status label otherwise (owner ruling O3); `key` is
still the computed status. `meta.status_counts` is `{sync_failing, offline,
setting_up, quiet, selling, unknown, need_you, suspended}` over the
**filtered** set (search, status, plan, manager, tab; never the
`operating_status` filter itself, so the dropdown's own counts stay whole) but
always without test (`is_demo`) and archived stores, whatever the
`demo`/`archived`/`tab` filters say, so `demo=only`, `archived=only`,
`tab=test` or `tab=archived` gives all zeros. A suspended store counts only
under `suspended` (added in phase 5, matching the Suspended chip), never under
its computed key; `unknown` counts filtered, unsuspended stores with no
snapshot; `need_you` counts ranks 1–3. Until the migration has run,
`StoreStatusListFields::available()` (one memoised `Schema::hasTable`) skips
the eager load, returns zero counts with `unknown` equal to the filtered
count, and sorts `needs_you` by id, so the list never 500s between an FTP
deploy and the manual migration. `stock_value_by_currency` (super_admin)
leaves out test stores as well as archived ones and stays one entry per
currency. It is fleet-wide: it ignores every list filter (search, status, plan,
demo, archived), so never label it as the total of the rows shown. It is
**deprecated** in favour of `meta.totals`; retire it one release after the
web stops reading it (the `FleetStockValueCard`).

**Tabs, filters, counts and totals (phase 5).** All additive; with no `tab`
the old `archived`/`demo` behaviour is unchanged.
- `tab=all|need_you|trial|test|archived` (an unknown value is ignored). `all`
  = not archived and not a test store; `need_you` = `all`, not suspended,
  with snapshot `needs_rank` ≤ 3 (the suspended guard keeps it equal to
  `status_counts.need_you` even while a snapshot predates the suspension); `trial` = `all` with snapshot `plan_state = trialing`;
  `test` = `is_demo`, not archived; `archived` = trashed, test or not. A
  `tab` overrides `archived`/`demo`.
- `operating_status=<status key>|suspended`, from the snapshot. A key never
  matches a suspended store; `suspended` reads `stores.status`
  case-insensitively. Unknown values are ignored.
- `manager=<user id>|none`, in SQL, the same order as
  `AccountManagerController::resolveFor()`: the explicit manager, else the
  `registered_by_id` referrer, else the `default_account_manager_id` config
  user, skipping soft-deleted users at each step (`StoreListManager`).
- `plan` now reads the snapshot `plan_name` (the resolver's effective plan,
  in grace included; a lapsed owner keeps their last plan's name; no
  subscription is `free`), the same columns the row's `subscription` is
  built from, so filter and cell agree. Before migration `000011` it falls back to the old
  "active, unexpired subscription with that name" query. After it runs and
  before the first refresh every `plan_name`/`plan_state` is null, so the plan
  filter (old bundles included) and the Trial tab return nothing until
  `stores:refresh-status` runs; the owner should run it right after migrating
  (ACT-036) instead of waiting for the hourly run.
- `meta.tab_counts {all, need_you, trial, test, archived}` follow search and
  every dropdown but ignore the tab (and `archived`/`demo`).
  `meta.owner_count` is the distinct owners in the filtered set, tab applied.
- `meta.totals {store_count, sales_30d_by_currency, stock_at_cost_by_currency}`
  (super_admin only, the key is absent otherwise) covers the whole filtered
  set with the tab applied, never only the page, and always leaves out test
  and archived stores, so `tab=test`/`tab=archived` gives `store_count: 0`
  and empty maps (the web hides the row there, O8). The sums are one entry
  per currency via `CurrencyTotals::fromPairs` (a null currency folds into
  NGN) and are never added across currencies. `store_count` includes stores
  with no snapshot yet, which add nothing to the sums.
- Sort stays `needs_you`, `created_at`, `name` for the new web (O7: no money
  sort); the old `status`/`total_revenue` sorts still work for old bundles.
  Every path ends on the `stores.id` tiebreak.
- Every list read of status, plan and figures goes through
  `store_status_snapshots`, except the row `subscription` of a store not yet
  in it (resolved live, as above). Until the table exists the snapshot-backed
  filters (`need_you`, `trial`, `operating_status=<key>`) match nothing,
  `tab_counts` count only the stores-table tabs and `totals` have empty sums,
  but the list still answers 200 (`AdminStoreListTabsTest`).

**Exports (A-505).** `GET /admin/stores/export` and `GET /admin/users/export`
(`AdminListExportController`, `role:super_admin`) take the same query params as
the lists and return one 50-row page (`{rows, meta}`) by calling
`getStores()`/`getGlobalUsers()` with `perPage: 50`, so list and export can never
filter differently. The store export passes `withListMeta: false`, so its
`meta` is pagination only (no tab, status or owner counts and no totals, which
would otherwise be recomputed on every 50-row page). The web walks every page and builds the CSV, neutralising
formula cells with `escapeCsvCell`. Page 1 writes one `ADMIN_LIST_EXPORT`
activity row (actor, list, total, and an allow-list of filter values with the
search text reduced to `search_used: true|false`); later pages are not logged.
Both routes use the per-admin `throttle:admin-list-export` limiter (40 a
minute) inside the authenticated group's `throttle:60,1`, so one export tops
out near 2,000 rows a minute before a 429. The two list endpoints keep
`perPage` 10 by default; `GET /admin/users` also takes `per_page` (capped at 50
above it; `0`, negatives and non-integers are a 422), which the redesigned web sends as 50.

**Users list filters (phase 10).** `app/Services/Admin/Users/UserListQuery` is
the one filter for `GET /admin/users`, its export and `POST
/admin/users/bulk-notify` (whose `filters` array maps through
`UserListFilters::fromArray()`), so the count bulk notify sends always equals
the list's total for the same filters. Search matches first name, last name,
email, id, the name of a store the user owns (archived stores never match), and
the user's phone digits by the same `PhoneSearch::digits()` rule as the stores
list (with or without `+234`/`234`/a leading 0). `signed_in=never` is a null
`last_login_at`; `signed_in=stale_30d` is `last_login_at` more than 30 days ago
(exactly 30 days is not stale; never-signed-in rows are not included).
`account_type=platform` is no store affiliation **and** a platform role slug
(`platformRoleSlugs()`, on `users.role` or `userRole`), so an owner whose only
store is archived is in neither the owners nor the platform tab (A-571); they
stay findable with no `account_type`. `role=all` means no role filter in both
callers. Bulk notify is gated by `send_notifications` only, so an agent can
still message the platform team with `filters.account_type=platform` although
the list hides the team tab's count from non-super admins (behaviour unchanged
from before phase 10). Covered by `AdminUserListQueryTest`.

**Users list row fields (phase 10, additive).** `getGlobalUsers()` maps each
row through `Users\UserListRow`; every old key stays. New: `owner_whatsapp`
(`PhoneSearch::international()` of the user's phone with the oldest owned
store's currency, else the display store's), `stores` (up to 3 owned unarchived
stores, oldest first, each `{id, name, location, status}` where `status` is
`StoreStatusListFields::row()`, null without a snapshot), `store_count` (all
owned unarchived stores), `looks_after` (for platform-role rows: unarchived,
non-demo stores whose **effective** manager is this user, by the same
`StoreListManager` rule as the stores list's `manager` filter, i.e.
`account_manager_id`, else `registered_by_id`, else the default manager; one
grouped query per page; 0 for everyone else) and `is_self`. `meta.counts` is
`{owners, platform, everyone, never, stale_30d}` over the current search,
`store_id` and `role` (never the `signed_in` filter): `owners`/`platform` are
the two tab totals, `everyone`/`never`/`stale_30d` are within the current
`account_type`; `platform` is null unless the caller is a super admin. The
export passes `withCounts: false`. `AdminUserListRowFieldsTest` pins the page's
query count as independent of its row count.

**One user: `GET /admin/users/{id}`** (`view_platform_data`,
`AdminUserDetailController` → `AdminUserDetailService`, registered after
`users/export` so the wildcard never takes the export) returns `{data}`: the
list row above, with `stores` replaced by every owned unarchived store (at most
50) each adding `plan_name`/`plan_ends_at`/`plan_is_trial` from the snapshot and
`staff_count` (**active** non-platform accounts on that store other than its
owner; turned-off staff are not counted); `sign_in: {last_login_at, devices}`
where `devices` counts unexpired sign-in tokens, one per browser session or
till, not distinct hardware (`admin-refresh`, `till-rotated` and
`Impersonation Token` rows are excluded); `looks_after_stores` for platform-role users (at
most 50, by name); `permissions` (effective) only when the caller is a super
admin. A deleted or unknown id is 404 (no `withErrorResponse` wrapper, which
would turn the not-found into a 500). This replaces the web's old trick of
searching the list by id. Covered by `AdminUserDetailTest`.

**`StoreListFilters`/`UserListFilters`** (`app/Services/Admin/Filters/`; `tab`,
`operating_status` and `manager` were added in phase 5) exist
because `getStores()`/`getGlobalUsers()` were already at the limit of a
readable positional-argument list. Each is a `fromRequest()`-constructed
readonly DTO; every `?string`-typed property is built via
`QueryInput::stringOrNull()`, because an array-valued query param (e.g.
`?role[]=a&role[]=b`) fed straight into a promoted `?string` property threw
an uncaught `TypeError` and turned a 200 into a 500. `QueryInputTest` and
`AdminListSortingTest::array_valued_string_filters_do_not_error` cover this.

`StoreListFilters::demo` is `all` (default) | `only` | `exclude`, mirroring
the existing `archived` filter's shape (`active` default here, `only`/`all`
there) rather than inventing a different convention.

## A voided sale is not revenue — including on the admin surfaces

`Sale` uses `SoftDeletes`, and a voided or `POST /dashboard/reset`-cleared
sale is **excluded from every revenue figure the product quotes**, admin panel
included. The store owner's own dashboard gets that for free (`DashboardService`
goes through Eloquent, so the global scope applies), but the two admin revenue
helpers read the table through `DB::table('sales')` for their correlated
legacy-`cashier_id` fallback and so bypass it: for as long as that went
unnoticed, the admin fleet list and Store Details page quoted ₦500,000 and 50
orders for a store whose own dashboard said ₦0, and
`average_order_value`/`active_days`/the 6-month trend were all derived from
the inflated numbers (A-86).

Both helpers — `AdminStoreService::revenueSubquery()` and
`AdminStoreMetricsService::salesQuery()` — now carry
`->whereNull('sales.deleted_at')`, and they are the single source for every
consumer of those figures. **Any new raw-builder query over `sales` (or any
other soft-deleting table) must add that filter explicitly**; prefer Eloquent
unless a correlated subquery forces the builder. The third revenue site,
`AdminPlatformService::summary()`, uses Eloquent `Sale::sum()` and already
agrees. Pinned by `tests/Feature/Admin/AdminStoreSearchAndMetricsTest.php`.

`revenueSubquery()` is a correlated subquery rather than `withSum('sales')`
for two reasons. It applies no `payment_status` filter, like every other
revenue figure (the platform total and the owner's dashboard); filtering to
`completed` silently dropped pending and part-paid credit sales. And it
matches `sales.store_id` when present, falling back to the legacy cashier
match (the store's staff or its owner) only for rows synced before that
column existed, which `Store::sales()` alone would miss for every
owner-rung sale.

## `GET /dashboard/branches-today` (2026-12-29, DEC-070)

The till dashboard's "Branches today" card. `BranchesTodayController` (thin) refuses with 403 unless `OnlineOrderActor::holds($user, 'view_reports')` (owner and admin roles pass; otherwise the permission group decides, the same way the client's `hasPermission` does), then `BranchesTodayService::forUser()` answers:

```json
{ "branches": [{ "store_id": "…", "name": "Lagos", "currency": "NGN", "sales_count": 34, "gross_sales": 86450.0, "last_sync_at": "2026-12-29T13:41:07Z" }], "total_branches": 2 }
```

- **Which branches.** `SyncOwnershipResolver::resolveOwnershipIdentity()`, the sync pull's scope and so the till's store switcher: an owner gets every store they own (soft-deleted ones drop out), anyone else the one `store_id` they work at. Another account's stores can never appear. At most `MAX_BRANCHES` (50) rows, ordered by name; `total_branches` is the real count.
- **Which sales.** Daily close's gross: `Sale` through Eloquent (voided rows excluded by `SoftDeletes`), `transaction_date` inside each store's own local day (`Store::localDayRangeUtc()`, from `stores.timezone`, never MySQL `NOW()`), `COUNT(*)` and `SUM(total_amount)`, with **no** `payment_status` filter, so refunded and pending credit sales count as on Daily close. All branches are read in one grouped query (an `OR` of per-store day ranges, `GROUP BY store_id`); `sales (store_id, transaction_date)` is indexed for it (`2026_12_29_000002`).
- **Currency.** The store's ISO code (`stores.currency`, `NGN` when blank); no symbol is formatted server-side, and no combined total is returned.
- **`last_sync_at`.** `stores.last_sync_at`, stamped by `SyncActivityRecorder::touchStoreLastSyncAt()` when a push for that store commits; ISO-8601 UTC with `Z`, `null` before the first push.

Pinned by `tests/Feature/DashboardBranchesTodayTest.php`. Don't reuse `/dashboard/stats` for this: its per-store `sales` is all-time, a string with `₦` baked in, and has no count.

## Admin auth architecture (redesigned 2026-08-26)

`web/`'s platform admin panel keeps its access token in JS memory only
(never `localStorage`) and uses a separate, `refresh`-ability-scoped
Sanctum token — held **only** in an `HttpOnly`, `SameSite=Strict`
`drx_admin_session` cookie — to silently re-establish a session after a
page reload, via `POST /admin/session/refresh`
(`AuthController::refreshAdminSession()`, registered outside the
`auth:sanctum` group in `routes/api.php` since it has no bearer token to
check). This only applies when `login()`'s `device_name === 'web'`.

**Do not resurrect the old `AuthenticateFromCookie` middleware pattern.**
It used to be globally prepended to the `api` middleware group
(`bootstrap/app.php`) and silently promoted *any* ambient
`drx_admin_session` cookie into an `Authorization: Bearer` header for every
API route — combined with the cookie's old `SameSite=None`, that was a real
CSRF-shaped hole (a cross-origin page could trigger authenticated admin
requests with no token exfiltration needed). It's been deleted. If a future
feature seems to need "read auth off a cookie for a general route," that's
a sign to reach for a dedicated endpoint like `refreshAdminSession()`
instead — validate the cookie's token ability explicitly, don't promote it
into a blanket bearer credential.

`client/`'s desktop app uses a **completely separate**, unrelated,
bearer-token-based `/refresh` (`AuthController::refresh()`, unchanged,
still behind `auth:sanctum`) — don't conflate the two flows or assume a
change to one affects the other. Full detail (including the
impersonation/handoff subsystem, which is separate again) is in
`web/AGENTS.md`.

### Body-token endpoints: `FullAccessToken::find()`, never `findToken()`

`POST /auth/handoff`, `/auth/handoff/consume` and `/admin/restore-session`
authenticate off a token in the **request body**, not the `Authorization`
header, so Sanctum's guard never sees it and its expiry is not enforced.
(The guard checks expiry only; it never checks abilities, for bearers
either: see A-315.) `PersonalAccessToken::findToken()` checks neither. Every
such read goes through `App\Support\FullAccessToken::find()`, which returns
the token only if it exists, records abilities, has the `*` ability and has
not lapsed by `TokenLifetime::hasLapsed()`. That is the one expiry rule, the
same pair of checks as Sanctum's guard (`expires_at`, plus the global
`sanctum.expiration` if it is ever set again), and `refreshAdminSession()`
uses it too. A refresh-only (`['refresh']`) token or an expired one is refused
(A-199, 2026-10-23). Coverage: `AuthHandoffTest`, `RestoreSessionTest`.

- **Why the body token cannot simply be the bearer.** The handoff exists
  because `dumosrx.com` and `app.dumosrx.com` are different origins with no
  shared storage: `create` wraps an already-possessed token in a 60-second
  opaque code safe for a redirect URL, `consume` redeems it once. Impersonation
  mints a code for a token that is *not* the caller's own (the impersonated
  user's), and restore-session restores the admin's token while the bearer is
  the impersonated user, so neither can require header == body.
- **`consume` re-checks the token at redemption**, not just at `create`: the
  token can be revoked or expire inside the 60 seconds. `Cache::pull()` burns
  the code before that check, so a failed redemption cannot be retried.

### Things the auth code used to explain inline

- `AuthController` is split into traits (`AuthenticatesSessions`,
  `RegistersAccounts`, ...) rather than separate controllers because every
  route's middleware is bound to the class name by route group
  (`throttle:auth`, `throttle:session-refresh`, the `auth:sanctum` group).
- `login()` refuses a user with a null/empty `password` before
  `Hash::check()`: PIN-only staff have no web credential, and
  `password_verify()` on null is a deprecation (see "Staff credentials").
- The new-device email fires only when the account already has more than one
  token and no other token shares this IP *or* user agent (either match counts,
  to avoid over-alerting). It is best effort: the token is already saved, so an
  SMTP failure is logged and never fails the login (it used to 500 on an
  undeliverable address).
- `/refresh` never sets `drx_admin_session`. It once did, reachable by any
  bearer caller, which reintroduced the general-ability-token-in-a-cookie shape
  the redesign removed.
- `/admin/session/refresh`: an unknown token, or one whose rotation grace has
  lapsed, gets a bare 401 **without** clearing the cookie; clearing it there
  turned a multi-tab race into a logout. A token without the `refresh` ability
  is cleared. Rotation renames the outgoing token `admin-refresh-rotated` and
  gives it a 30 second `expires_at` (long enough for in-flight sibling requests,
  too short to replay); a request presenting a rotated token inside that window
  gets an access token and no cookie, so it cannot overwrite the winner's.
  "Was rotated" is decided by that **name**, not by `expires_at` being set,
  because every token now carries an `expires_at` (below).
- `restoreSession()` mints a fresh `admin-refresh` token for its cookie rather
  than putting the body token in it: the cookie must only ever hold a
  `refresh`-ability token or `refreshAdminSession()` clears it on next reload.
- `EnsureEmailIsVerified` is a soft block: GETs pass so the dashboard still
  renders, every write and every `api/sync*` call is refused.
- `impersonateStore()` does not set `drx_admin_session`; the panel uses the
  JSON `token` for the handoff exchange, and writing the cookie overwrote the
  admin's own session.

### Token lifetimes (2026-10-23, A-311)

`config/sanctum.php`'s global `expiration` is `null`. Every `createToken()`
call passes its own `expires_at`, taken from `App\Support\TokenLifetime`, the
one place a lifetime is decided:

| Token | Lifetime |
|---|---|
| `login()` with `device_name: "web"`, or any login by a `super_admin` | `TokenLifetime::admin()`, 30 days (`SANCTUM_ADMIN_TOKEN_LIFETIME_DAYS`) |
| `login()` with any other `device_name` (tills send `"Client App"`), `register()`, a consumed till re-link code | `TokenLifetime::till()`, 180 days (`SANCTUM_TILL_TOKEN_LIFETIME_DAYS`) |
| `/refresh` (renames to `web`, serves tills and admin bearer callers alike) | by role: `super_admin` 30, everyone else 180 |
| `admin-refresh`, `/admin/session/refresh`'s `web`, `Impersonation Token` | 30 days |

Why: a till offline for more than 30 days used to come back to a 401 and
unlink, because `/refresh` only runs online. Token names cannot tell a till
from the dashboard (`/refresh` renames everything `web`), hence the role rule.

- **Never call `createToken()` without the third argument.** With the global
  expiration gone, a token minted without one never expires.
- Migration `2026_10_23_000001_backfill_personal_access_token_expiry` set
  `expires_at = created_at + 30 days` on every row that had none, so existing
  tokens keep the lifetime they were issued under rather than becoming immortal.
  It computes the date in PHP (§7: no MySQL `NOW()`), so it is portable to the
  SQLite test DB. A till picks up 180 days on its next `/refresh`.
- `sanctum:prune-expired --hours=24` runs daily at 04:00 (`routes/console.php`).
- Backward compatibility (§11): no response shape changed; old clients get
  longer-lived tokens and nothing else.

### Session token device tracking (2026-11-03)

`personal_access_tokens` carries a nullable `device_id` column (`2026_11_03_000001_add_device_id_to_personal_access_tokens_table`):
- `login()`, `register()`, and `consumeRelinkCode()` store `X-Device-Id` (or `device_id`) on the minted token. If omitted (e.g. web browser), a persistent `DRX-WEB-...` (or `DRX-...`) identifier is generated.
- `GET /sessions` (`SessionController::index`) returns `device_id` alongside `id`, `name`, `ip_address`, `user_agent`, `last_used_at`, `created_at`, `is_current`.
- Legacy rows without a `device_id` were backfilled in migration; `SessionController` also falls back to `UserDevice` where unambiguous.
- Since 2026-12-10 each session also returns `store_id`, `store_name` (the branch the device last synced as, from `user_devices.store_id` for that user and device) and `device_label` (the `device_nicknames` name, else the sniffed `user_devices.device_label`, via `ResolvesDeviceLabels`); all three are null for a device that has never synced. Additive, so older clients ignore them.
- `PUT /sessions/{id}/name` (`SessionController::rename`, body `name`, max 60, blank clears) sets the device's nickname for that branch through `DeviceNicknameService`. Owner of that branch only (403 otherwise); 404 for a token that isn't the caller's; 422 if the device has never synced.

### Audit item sync writes in bulk (2026-11-16)

`AuditSessionService::syncBatchItems` (via `AuditSessionItemWriter::upsertSyncedItems`) upserts items in chunks of 200 on the unique
`(audit_session_id, product_id)` key instead of one `updateOrCreate` per item. The till
used to re-send every counted item on each debounced sync, so a large audit made each
request run thousands of queries inside one transaction; overlapping requests then hit
`Lock wait timeout exceeded` (372 on 2026-11-14) and tied up PHP workers. The till now
sends only items that changed since the last successful sync (`unsyncedItems`), but the
server still accepts the full list so older builds keep working.
`baseline_quantity` is written only when the column exists (`hasBaselineColumn`) and only for items that carry one, so audits still start and sync in the window between the FTP deploy and the migration, and an older till re-sending without it cannot erase a recorded baseline.

### Notification Alerts (/alerts and /alerts/read-all) (2026-11-20)

- `NotificationController@index` returns human-readable titles (`getUserAlertTitle`) and
  descriptions (`getUserAlertDescription`) for regular users' activity logs rather than
  raw internal action constants (`TILL_RELINK_CODE_ISSUED` -> "Till Relink Code Issued",
  `RECEIVE_PO` -> "Purchase Order Received", `Action: ... on ...` -> natural sentences),
  ensuring non-dev users never see developer snake-case strings in the bell dropdown.
- `NotificationController@markAllAsRead` (`POST /api/v1/alerts/read-all`) marks all unread
  system notifications as read in a single call.

### Admin alerts and deleted-user suffixes (2026-11-16)

`AdminAlertService::send()` still makes one SMTP call for all `dumos.admin_emails`, but a
single rejected address (a `550 No Such User Here` mailbox) fails the whole message, so on
failure it retries one recipient at a time and logs the ones that fail. Keep `ADMIN_EMAILS`
pointing at mailboxes that exist anyway. `User::deletedSuffix()` builds the `_del_<ms>`
suffix for soft-deleted users and is strictly increasing within a process, so two users
deleted in the same instant cannot collide on `users_email_unique`; the till strips it
with `/_del_\d+$/`, so keep the suffix digits-only.

### JSON responses are compressed in `public/.htaccess` (2026-11-16)

The production log showed about 66 sync responses that arrived as a 200 with an unreadable
body, 45 of them `POST /app/sync/pull`: a large response cut off on a slow connection.
`public/.htaccess` now compresses `application/json` with `mod_deflate`, which cuts a
sync page several-fold. It is a no-op where the host already compresses. Verify after a
deploy with `curl -s -o /dev/null -D - -H 'Accept-Encoding: gzip' <api url>` and look for
`content-encoding: gzip`. Pull pages are already bounded (`PullPager`, 500 rows per table,
`docs/SYNC_PULL_PAGINATION.md`); shrink them only if compression is not enough.

### Storefront branches get a path segment (2026-11-17)

An account has one storefront (`/s/<brand>`); each online-enabled store is a branch of
it. `storefront_branches` (server-only, deliberately not on the synced `stores` table so no
client schema change) gives every branch a `slug` from its name, unique per account and never
one of `StorefrontBranchSlugs::RESERVED` (`catalog`, `checkout`, ... the page names that share
the URL level). Slugs are created when a store is published and lazily on first read.
`resolveBranch()` accepts a branch id, a branch slug, or the legacy store slug, so
`?branch=<slug>`, `branch_id=<slug>` on checkout and `?branch=` on services all work.
Publishing a second store no longer needs its own `store_slug` while a sibling store has one.
Checkout and checkout/initialize use `resolveBranch(..., requireExplicitMatch: true)`: a named branch (id, branch slug or legacy `store_slug`) that matches nothing answers 422 "That branch is no longer available" so the customer sees why, never a silent fall back to the main branch, because that would charge the wrong store. Paystack returns the payer to the page they started from: `checkoutPath($store, $branch_id)` uses the branch path only when the client's `branch_id` is that store's own branch slug, else the brand checkout (so the return page always exists in the built site).
`GET /storefront-slugs` adds `branches: {<brand slug>: [<branch slug>, ...]}` for storefronts
with two or more live branches; the web build makes branch pages from it. The primary branch
is the brand's front door, so it has a slug but its canonical URL is the brand root.

### Store types (`stores.store_type`, expanded 2026-11-27; added `restaurant` 2026-12-05)

`App\Support\StoreTypes::IDS` is the one list of store types, in display order:
`pharmacy, supermarket, grocery, general, beauty, hardware, fashion, electronics,
auto_parts, stationery, agro, restaurant, other`. `StoreTypes::rule()` validates register
(`RegistersAccounts`) and `POST/PUT /stores` (`Web\StoreController`); anything else is
still a 422, as before. `LEGACY_IDS = ['retail']` stays accepted because older desktop
bundles wrote it from the setup wizard; drop it once no `stores` row holds `retail` and
every active bundle is on the 2026-11-27 release or later. `StoreTypes::normalize()` is
how a reader gets a type: an unknown value (sync pushes `stores` rows unvalidated, and the
client's local schema defaults to `'store'`) reads as `general`. The public storefront
payload (`StorefrontPresenter::branchPayload`, moved out of `StorefrontCatalogService` by the storefront plan split) and the first-sync admin alert use it;
admin and dashboard endpoints return the raw stored value on purpose. Creating a store
without a type still defaults to `pharmacy` (column default and the `?? 'pharmacy'` on
create), because old clients omit it and every existing store was made that way.
`client/lib/constants/store-types.ts` and `web/lib/constants/store-types.ts` copy `IDS`;
a test in each package reads this file and fails if the lists drift.

### Till token rotation grace (2026-11-16)

`POST /refresh` no longer deletes the token it was called with. `TillTokenRotator` issues the
new token (copying `device_id` and recording the request's IP and user agent, which the old
refresh dropped), renames the old one `till-rotated` and expires it after
`sanctum.till_rotation_grace_minutes` (default 30, `SANCTUM_TILL_ROTATION_GRACE_MINUTES`).
Why: the server rotated before responding, so a till whose refresh response was lost kept a
deleted token and unlinked on its next request. A rotated token can itself refresh again,
which is how a till recovers. Refreshing from an already-rotated token does not extend it (a stolen old token cannot be kept alive) and first revokes the successors it already issued, so a device never has more than one live successor. Logout (`endLineage`) deletes the rotated predecessors AND, when called with a rotated token, its successors, matching the device by `device_id` or, when there is none, by user agent. Rotated tokens are pruned on the next refresh and are excluded
from the admin active-session count and the sessions list. Anything that counts or lists
`personal_access_tokens` must exclude `TillTokenRotator::ROTATED_NAME`. The client's refresh
timeout is 20 s (`REFRESH_TIMEOUT_MS`).

### Till re-link codes (2026-10-23, A-311)

An unlinked till can be re-linked without anyone typing the owner's password
at it. `App\Http\Controllers\Api\App\TillRelinkController` (thin) over
`App\Services\TillRelinkService`.

- **`POST /app/relink-code`** (inside the `auth:sanctum` + `account_status`
  group, *not* the `subscription` group): body `store_id`. Only the store's
  owner (`stores.user_id === caller`) may call it; staff, other owners and an
  `Impersonation Token` session get 403. Returns `{code, expires_at}`, the only
  time the code is ever shown. Client UI: Settings > Account > Sessions &
  Devices (`client/components/settings/account/relink-code-dialog.tsx`).
- **`POST /admin/stores/{id}/relink-code` (CRM / Admin Fallback)**:
  `App\Http\Controllers\Api\Admin\AdminStoreRelinkController` gated on
  `permission:impersonate_store`. Allows Super Admins and Support/CRM agents to
  generate a single-use 15-minute till re-link code on behalf of a store owner
  when staff at an unlinked till cannot reach the owner (e.g. Nest Agidi offline
  incident). Writes audit log `TILL_RELINK_CODE_ISSUED_BY_ADMIN` with `admin_id`.
  When consumed, `activity_logs` logs `TILL_RELINKED` recording `issued_by_admin: true`
  and the admin's user ID.
- **No table.** Same pattern as `AuthHandoffController`: `Cache::put` under
  `till_relink:` + sha256 of the code, value `{user_id (the owner), store_id,
  created_by}`, TTL 900s. Code: 8 chars from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`
  (no 0/O/1/I) via `random_int`. Production's `CACHE_STORE=database` means a
  code survives a PHP worker restart; the test suite's `array` store is per
  test.
- **`POST /app/relink-code/consume`** is public, behind `throttle:relink` (5 a
  minute per IP, `AppServiceProvider`). Inputs: `code` and the `X-Store-Id`
  header the client's `syncHeaders()` already sends. `Cache::pull` burns the
  code **before** anything is checked, so a wrong store or a refused account
  still uses it up. `Cache::pull` is a get-then-forget on the `database` cache
  store, so a `Cache::add` marker (`till_relink_used:<hash>`) is claimed after the
  store check and a second reader of the same entry is refused. An unknown, expired, used, or other-store code all get the
  identical `422 {"message": "Invalid or expired code."}`, so the endpoint never
  says whether a code exists or which store it belongs to.
- **It repeats login()'s guards on the owner**: `CheckAccountStatus::refusalFor()`
  (inactive owner and suspended store give `403 ACCOUNT_SUSPENDED`, archived
  store gives `STORE_ARCHIVED`; the same responses the middleware returns, from
  the same code), `EnsureEmailIsVerified::refusalFor()` (`403
  email_not_verified` when verification is required), then
  `SubscriptionService::enforceStaffLimits()`. It then mints `Client App` with
  `TokenLifetime::till()`, stamps `ip_address`/`user_agent` like `login()` so
  the Sessions list shows it, and returns `login()`'s body shape plus the
  code's `store_id` (additive, 2026-12-29, DEC-087), which the till checks
  against its local stores before saving the token. A missing or empty
  `X-Store-Id` is the same 422, so a blank till cannot use a code.
- **Audit:** issuing a code writes `TILL_RELINK_CODE_ISSUED` (store, ip, user
  agent, expiry; never the code or its hash). Consuming one writes an
  `activity_logs` row `TILL_RELINKED` with the store, ip, user
  agent and `properties.{created_by, device_id, device_label}`; the description
  carries the device label (or "Unnamed device"), never a bare device id.
- **The token is the owner's**, as with every till today: the code binds by
  store, not by who is standing at the till. That is why generating is
  owner-only.
- **Backward compatibility (§11):** two new routes and two new public static
  helpers on existing middleware; no existing route, payload or response
  changed. Old clients never call the new routes.

## Multi-Till Cloud Audit Sessions (`audit_sessions`, `audit_session_items`)

Multi-device cycle count coordination backed by the cloud:
- **Tables & Service:** `audit_sessions` and `audit_session_items` (`UNIQUE(audit_session_id, product_id)`). Governed by `AuditSessionService` (`app/Services/Audit/AuditSessionService.php`) and `AuditSessionController` (`app/Http/Controllers/Api/App/AuditSessionController.php`).
- **Store-Level Concurrency Lock:** `Store::whereKey($storeId)->lockForUpdate()` is executed inside `startSession()`'s transaction before querying existing sessions, eliminating race conditions when simultaneous creation requests arrive across multiple tills.
- **Single-Editor Lease & Fencing Version:** Active sessions hold a renewable 5-minute lease (`lease_expires_at`) with 60-second client heartbeats. Every write operation (`heartbeat`, `syncItems`, `complete`) requires `till_id` and `lease_version`. Stale or superseded requests are rejected with HTTP 409 (`AuditSessionConflictException`).
- **Abandon is fenced when the client says who it is (2026-11-13, A-379):** `abandon` accepts optional `till_id` and `lease_version`; when `lease_version` is present and either does not match the session, `abandonSession()` throws the usual 409, so a stale or queued abandon from a till that was taken over cannot kill the new holder's session. The check runs on a `lockForUpdate()` re-read inside a transaction, like `takeoverSession()`, so a takeover committing between the controller's read and the update cannot be overwritten (A-384). A request without `lease_version` (pre-2026-11-13 clients) is accepted unchanged; that compat path can go once no active device reports an older build. Every write takes its store from `X-Store-Id` when the tenant owns it, which is how a queued client op reaches its own store after the owner switched (`AuditSessionTakeoverFencingTest`).
- **Session Takeover:** An authorized device can take over an active audit session via `POST /api/v1/app/audit-sessions/{session}/takeover`. Takeover locks the row, increments `lease_version`, assigns `active_till_id`, and returns the latest acknowledged session items.
- **Completion Lifecycle & Sync Hook:** Submission occurs locally first on the counting till via `submitStockAudit()`. The client then calls `complete` which transitions the cloud session to `completion_pending_sync` with `submitted_stock_audit_id`. When the sync engine receives and saves the corresponding `StockAudit` row, `StockAudit::booted()` calls `AuditSessionService::confirmSyncCompletion($stockAudit->id)`, atomically moving the session to `completed`.
- **Completion is replay-safe and cannot stick (2026-11-13, A-376):** a repeat `complete` naming the same `submitted_stock_audit_id` returns 200 (and settles the session if the audit has since synced) instead of 409; a different id still conflicts. `getActiveSession()` and `startSession()` first settle `completion_pending_sync` sessions whose stock audit exists or whose `last_synced_at` is older than `PENDING_SYNC_GRACE_HOURS` (24), so one that never confirms stops blocking new sessions. `getActiveSession()` returns `items: []` for a session that is not `in_progress`, which also stops pre-2026-11-13 clients merging an already-submitted count. No route, field or response shape changed. Tests: `tests/Feature/AuditSessionCompletionRecoveryTest.php`.
- **Purged User Row Sweeping:** `audit_sessions.active_user_id` has `nullOnDelete()` foreign key semantics and is registered in `PurgedUserRowSweeper::POINTER_COLUMNS` for complete schema safety when users or stores are purged.
- **Every lease-fenced write locks the session first (2026-11-27, A-431, A-432):** `heartbeat()`, `syncBatchItems()` and `completeSession()` lock the session row at the top of their transaction and check status and lease on that locked row (`assertLeaseHeld()`), never the route-bound copy, and retry the transaction 3 times on a deadlock. Item rows are built and upserted, in `product_id` order, by `AuditSessionItemWriter` (`app/Services/Audit/AuditSessionItemWriter.php`), which also owns the `baseline_quantity` column check.

## Lock the parent before writing its children

Any transaction that inserts or updates child rows and then updates their parent must
`lockForUpdate()` the parent row **first**. In InnoDB each child write takes a shared
foreign-key lock on the parent; two overlapping transactions both hold it, both then ask
for the exclusive lock the parent `UPDATE` needs, and one dies with `1213` deadlock. Locking
the parent first makes them queue instead. Write the children in a deterministic key order
(sort by the unique key), and check any state the write depends on (status, lease, version)
on the locked row, not on a model read before the transaction. Precedents: stock batches
before movements (A-217/A-287), audit sessions before items (A-431). SQLite ignores
`FOR UPDATE`, so tests can only pin that the locking read precedes the child write in the
query log; the real proof is the deadlock not recurring in Sentry.

## Sync engine (server side)

`app/Http/Controllers/Api/App/SyncController.php` (the delta push/pull
endpoint `client/`'s sync engine talks to) and
`app/Services/Web/SyncPayloadMapper.php`. See `tests/Feature/SyncEndpointTest.php`
for the expected push/pull contract.

### Where the sync server code lives (split 2026-10-24)

The controller keeps the HTTP actions (`push()`, `pull()`, `counts()`,
`peerFreshness()`, `reconcileQuantities()`) and the public
`getModelForTable()`. Everything else moved verbatim into `app/Services/Sync/`:

| Class | Members |
|---|---|
| `SyncOwnershipResolver` | `resolveOwnershipIdentity()`, `resolvePushStoreId()`, `resolveAllowedOwnershipScope()`, `storeBelongsToTenantOwner()` |
| `SyncGate` | `validateSync()` (plan gate, run throttle, store limit), `isStoresOnlySetupOverridePull()`, `syncRunId()`, `SYNC_RUN_MAX_MINUTES` |
| `SyncActivityRecorder` | stock/table fingerprints, queue state, sync-command exchange, `recordRejectedPush()`, `touchStoreLastSyncAt()`, `sendFirstSyncAlert()` |
| `PullPager` | `applyPullCursor()`, `fetchPullPage()`, `normalizePageCursor()` and the per-pull `_synced_at` probe memo |
| `PullTenantScope` | `resolvePullTenantScope()`, `applyPullTenantScope()`, `PULL_TABLES_INDEPENDENT_OF_STORE_HEADER`, `logRefusedPullStore()` |
| `PullRowMapper` | `mapPullRowForClient()` |
| `PushPayloadNormalizer` | `normalizePushPayload()`, `STORE_ID_BACKFILL_TABLES`, `STORE_SYNC_FORBIDDEN_FIELDS` |
| `SyncPayloadSanitizer` | `sanitizeUserSyncPayload()`, `sanitizePermissionGroupSyncPayload()`, the `USER_SYNC_*` lists |
| `SyncWriteAuthorizer` | `authorizeChangeTarget()`, `authorizeInsertTarget()`, `resolveChangeStoreId()`, `withoutStoreReassignment()`, `claimIsEvidence()`, `isBatchOutsideScope()`, `namesForeignBatch()`, `guardedRowStoreId()` |
| `StockBatchWriteGuard` | `refuses()`: refuses a `stock_batches` UPDATE that really changes `cost_price` (needs `edit_batch_details`, `edit_product_cost` or `manage_products`) or `batch_number` / `expiry_date` / `manufacture_date` (needs `edit_batch_details`); owners and admins unrestricted; answers `permission_denied` (A-421) |
| `PushConflictResolver` | `resolveUpdateConflict()`, `isQuantityOnlyStockBatchUpdate()`, `findDuplicateInsertConflict()`, `findAuditLogByClientId()` |
| `PushRowWriter` | `stampSyncedAt()`, `reviveConflictTarget()`, `reopenPullWindow()`, `applyNotNullColumnDefaults()` |
| `StockBatchDeltaApplier` | `applyStockBatchDeltas()` |
| `QuantityReconciliationService` | `reconcileQuantities()`'s loop, `writeQuantityReconciliation()`, the `RECONCILIATION_*` constants |

- **The `push()` per-change loop stays in the controller on purpose.** It
  shares about fifteen mutable locals (`$idMap`, `$idMapByTable`, `$failed`,
  `$versions`, `$processed`, the resent-insert counters, `$changes` itself,
  `$pendingStockBatchDelta`) and leaves each change through
  `DB::commit(); continue;`. Splitting it would mean replacing those exits with
  return flags, which is a logic change, not a move.
- **Per-request memos stay per request.** `SyncWriteAuthorizer` (the batch
  store memo) and `PullPager` (the `_synced_at` probe) are resolved with
  `app()` at the top of `push()`/`pull()`, so each request gets a fresh
  instance. That replaces the old reset-at-entry of a controller property.
  Never bind either as a singleton.
- **No contract changed in the split**: same routes, request validation,
  response shapes, status codes, messages, queries and side-effect order, so
  no backward-compatibility shim was needed (§11).
- **Why the code has almost no comments:** the rationale that used to sit in
  these files is in `docs/SYNC_SERVER_RATIONALE.md`, one section per class
  and member, with the original A-NN references intact. Read that section
  before changing a method. Any new syncable table/column needs a
migration here **and** the corresponding update on the `client/` side
(`client/lib/db/schema.ts` + sync engine coverage) — see `.agents/AGENTS.md`
§4 and `client/AGENTS.md` for the client-side half of this.

- **Pull paging and tenant scoping:** `pull()` pages by a keyset cursor on
  `(updated_at, id)` (`page_cursor`), falling back to the legacy
  `page_offset` for older clients, and the six parent-scoped child tables
  scope through a **Builder** subquery — never `->pluck('id')`, which
  inlines every id the tenant owns as bound literals on every page. The
  tenant scope is resolved once per request by `resolvePullTenantScope()`.
  An optional `page_limit` (clamped to 1–500 by `PullPager::pageLimit()`)
  lets a client retry a page whose response stream was cut with fewer rows.
  Read `docs/SYNC_PULL_PAGINATION.md` before changing any of it;
  `tests/Feature/SyncPullPaginationTest.php` is what guards it.
- **`audit_logs` cursors carry the mapped id (A-578).** `PullRowMapper`
  sends `properties.client_id` as an audit row's `id`, so the client's
  `page_cursor.id` is a UUID while `activity_logs.id` is an integer.
  `PullPager::auditCursorRowId()` turns a non-numeric cursor id back into the
  row's real id (same scoped query, same `updated_at` second, lowest `id` on
  a duplicate) and falls back to `0` (restart that second) when the row is
  gone. Numeric cursor ids and every other table are compared as before.
  Guarded by `tests/Feature/SyncPullAuditLogCursorTest.php`.
- **`quantity` is derived, never accepted — except through
  `reconcileQuantities()`.** `push()` forces `stock_batches.quantity = 0` on
  INSERT and strips it from every UPDATE; the column only ever moves via
  `applyStockBatchDeltas()`, which since A-217 rebuilds it from the batch's
  `stock_movements` log. That invariant is what makes concurrent multi-device
  writes commute, and it stays. The one
  sanctioned exception is `POST /app/sync/reconcile-quantities`
  (`reconcileQuantities()`, A-148): an explicit, client-triggered repair for
  a batch whose opening stock never produced a movement row (a bulk import
  predating `a36b00e7`), which would otherwise sit at server-side 0 forever
  with no way to self-heal. It takes `{batches: [{id, quantity}]}`, batch-loads
  every requested `StockBatch` and its product's `store_id` in two queries
  total (never one query per batch — a per-row `StockBatch::find()` +
  `authorizeChangeTarget()` lookup was the first draft and would have been
  ~3 queries per batch, found too slow for exactly the large-catalog stores
  this exists to repair), resolves each row's store from that map and falls
  back to the batch's own `store_id` only when the product link itself can't
  resolve one (the `in_array($storeId, $allowedStoreIds)` check right after
  still blocks any cross-tenant write either way), skips any batch already
  matching the snapshot (that's what makes it idempotent), and writes the
  corrected value via a conditional `UPDATE ... WHERE id = ? AND quantity = ?`
  rather than an absolute `save()` — the batch was read outside the write's
  own transaction, so a concurrent `push()` moving its real quantity in
  between must be detected (0 rows affected) rather than silently clobbered;
  a detected race skips that batch for this run rather than guessing. On a
  real difference it also writes an explaining `stock_movements` row in the
  same transaction: `movement_type = 'sync_reconciliation'`, the signed
  delta, `reason = 'Automatic stock quantity reconciliation'`. Each store
  touched gets one summary `ActivityLog` (`STOCK_QUANTITY_AUTO_RECONCILED`,
  `properties => ['batches_reconciled', 'total_quantity_delta']`) — the
  per-batch truth lives in `stock_movements`, matching how
  `AdminStoreDeletionService::purgeStore()` summarizes. The record is
  permanent and honestly labelled; an earlier draft that wrote no record was
  rejected as audit-log tampering, so do not make it silent. The response
  also includes a `movements` array (full row per correction) - the client
  needs this to seed its own local copy before its next pull, which is what
  actually stops the *reporting* device from double-applying its own
  correction (see client/AGENTS.md's `pull.ts` note; it is not a
  movement-type check in `pull.ts`, and should never become one again). The
  client excludes this one type from the owner's own movement lists and
  stock-value summaries (see `client/AGENTS.md`), and the regular-user
  notification bell (`NotificationController`) and the little-used
  `GET /stock-movements` ledger both exclude it too, but the admin panel's
  `stock_activity.movements` count and the super-admin global alert feed's
  own allowlist deliberately still leave it countable/visible there, as the
  true total each claims to be. `tests/Feature/SyncReconcileQuantitiesTest.php`
  guards all of it.
- **Per-device sync visibility (`user_devices` table, 2026-10-02).** `push()`,
  `pull()` and `counts()` each call `UserDeviceTracker::touch()`
  (`App\Services\Web\UserDeviceTracker` — deliberately its own class, not a
  private method on `SyncController`, so this addition doesn't widen that
  file's own file-size-rule violation any further), which upserts one row
  per (`user_id`, `device_id`) pair from the `X-Device-Id`/`X-Device-Label`
  headers the client already sends. **The `$storeId` passed in must already
  be ownership-verified** (`resolvePushStoreId($request, $user)` — `push()`
  and `counts()` always did this; `pull()` originally passed the raw,
  unverified `X-Store-Id` header straight through, letting a forged header
  attribute a device's sync history to a store it never touched — found on
  review, fixed before the first commit, see
  `tests/Feature/UserDeviceTrackingTest.php`'s
  `a_pull_call_never_trusts_an_unverified_x_store_id_header...` case). Never
  pass a request header to it directly. Throttled to roughly once a minute
  per pair (skips the write if the existing row's `last_synced_at` is under
  a minute old) so this is not a write on every single sync tick; wrapped in
  try/catch so a failure here can never fail the sync request it's
  piggybacking on. Purely an admin-support record — never consulted for
  sync correctness, authorization, or anything client-visible.
  `AdminUserService::getGlobalUsers()` batches the most-recently-synced
  device per row of the staff/users list (`lastSyncedAt`/`lastSyncDevice`,
  one query for the whole page via `AdminUserDeviceService::latestDevicePerUser()`
  — again its own class for the same file-size reason, injected into
  `AdminUserService`'s constructor — not one query per row); `GET
  /admin/users/{id}/devices` (`AdminUserDeviceService::getUserDevices()`,
  called directly from `AdminUserController`, not routed through
  `AdminUserService`) backs the Store Staff list's full per-device
  drill-down. `device_label` is best-effort client-side UA sniffing
  (`client/lib/utils/device-label.ts`) purely for admin readability — never
  trust it for anything security- or correctness-relevant, unlike
  `device_id`. `X-App-Version` and `X-Build-Sha` are captured on
  `user_devices.app_version` and `user_devices.build_sha` (bypassing the
  1-minute throttle when either version changes), and resolved across superadmin
  panels via `ResolvesDeviceLabels::deviceAppVersions()` and `deviceBuildShas()`
  so operators can verify both the release version and the exact PWA deployment SHA
  a till is running before enabling version-gated store capabilities.
  `GET /admin/client/version` (`ClientVersionService`) probes the live deployed
  `version.json` (emitted at build time by `client/scripts/generate-precache-manifest.ts`)
  with a 5-minute server-side cache so the admin panel can show live "Up to date" (emerald)
  vs. "Update pending" (amber) tell-tale status across devices without client-side CORS issues.
  `tests/Feature/UserDeviceTrackingTest.php`,
  `tests/Feature/AdminClientVersionTest.php`, and
  `tests/Feature/Admin/AdminUserSyncVisibilityTest.php` guard it.
- **Operator nicknames beat the sniffed label (2026-10-14).** `device_nicknames`
  (`store_id`, `device_id`, unique together) holds the name a super admin typed
  for a till; `ResolvesDeviceLabels` merges it over `user_devices.device_label`,
  so everywhere that already renders a label shows the nickname instead. Its own
  table rather than a column on `user_devices` because a device that has never
  written a `user_devices` row still has to be nameable, and because one name
  must cover every user of that till. `PUT
  /admin/stores/{id}/devices/{deviceId}/nickname` sets it (blank clears it) and
  `DELETE /admin/stores/{id}/stock-divergence/{deviceId}` drops one device's
  stock snapshot so retired tills can be cleared from the divergence panel —
  both `role:super_admin`, like every route that acts on a customer device.
  `StockDivergenceReportTest` guards both. `deviceLabelsForStores()` is keyed
  `storeId|deviceId` and read with `storeRowLabel()` so a nickname is never
  read back for a store it was not set on; `deviceNicknames()` returns the
  operator-set names alone, which is what the rename dialog pre-fills with
  (pre-filling the merged label would let a no-op Save freeze a sniffed string
  as the nickname for ever). **The lookup is wrapped in a try/catch that falls
  back to the sniffed label**, because code deploys
  before migrations run and the panel that runs them is inside the same admin
  app — without it, a missing `device_nicknames` 500s every admin screen that
  names a device (seen locally on 2026-10-14, `Admin Stores Error: Base table
  or view not found`). Retirable once every environment has run the
  2026-10-14 migration.
- **Attributed to the staff member at the till, not the bearer (A-202,
  2026-10-09).** `touch()` resolves `X-Acting-User-Id` first and only falls
  back to `$request->user()`. This is not a nicety: the API token is minted
  once by the client's `linkCloudAccount()` (its only `setToken()` call, which
  refuses a second account), and a staff PIN login authenticates against the
  device's own SQLite `users` table without ever obtaining a token. So the
  bearer is **always** the account that linked the device, and before this fix
  `user_devices` could only ever hold owner rows — every staff member read
  "Never synced" permanently, on every store, and `getUserDevices($staffId)`
  returned `[]` by construction. **The header is self-asserted**, so
  `resolveActingUserId()` accepts it only for a user whose `store_id` already
  equals the ownership-verified `$storeId`, and it must never reach an
  authorization decision — the same contract this whole table already carries.
  A build that sends no header keeps the bearer attribution it always had, so
  no device in the field breaks (§11). An owner has no `store_id` and so
  resolves to the bearer anyway, which is correct.
  **Two conditions must both hold for a staff row to appear, and neither is
  a bug when it doesn't:** the till has to be running a build that sends the
  header (a PWA keeps its cached shell until its service worker is replaced),
  and a *staff* user has to be the locally signed-in user at sync time — if
  the owner is signed in at that till, crediting the owner is the correct
  answer. The whole chain (header → `touch()` → the staff list the founder
  actually reads) is pinned end to end by
  `AdminUserSyncVisibilityTest::a_sync_from_a_staff_login_clears_never_synced_on_the_staff_list`,
  verified to fail when `resolveActingUserId()` is removed. The write side's
  own cases live in `tests/Feature/UserDeviceTrackingTest.php` — **not** in
  the `tests/Feature/App/UserDeviceAttributionTest.php` that A-202's
  `docs/FIXED_BUGS.md` entry originally named; that path never existed.
- **`user_devices` cannot identify a store's on-site terminal.** `store_id`
  here is the device's *last active* store, so a store switch rewrites it and
  every device of a multi-store owner reads as whichever they opened last. For
  "which device holds this store's data", use `device_stock_reports` — a device
  only ever reports for the store it actually counted.
- **The `stores` response is scoped to the authenticated IDENTITY, not to
  the account — and the client prunes against it.** `stores` is exempt from
  the last-synced cursor and the 500-row cap (`fetchPullPage()`), so the
  client treats it as a complete snapshot and soft-deletes any local store
  the response omits. But `resolvePullTenantScope()` (via
  `resolveOwnershipIdentity()`) resolves `$ownedStoreIds` to
  `[$user->store_id]` for a user who owns no store of their own — i.e.
  every genuine staff account — and to `Store::where('user_id', $ownerId)`
  for anyone who does own one, whatever their `store_id` says (that
  precedence was the other way round until A-127). So a staff session's
  pull returns exactly one store while the account may own several. That combination cost a live
  two-store owner a store in the switcher (2026-09-29); the client now
  refuses to prune unless the signed-in identity has no `store_id`
  (`client/AGENTS.md`, "The `stores` prune, and how a store disappears").
  Pinned by
  `SyncEndpointTest::test_pull_sync_stores_snapshot_is_narrowed_to_a_staff_users_own_store`.
  Any change that narrows the `stores` list further — or that adds another
  table the client is allowed to treat as authoritative-by-absence — has to
  be reasoned about on both sides, in the same change.
- **Plan-tier sync interval is per RUN, not per request:** `validateSync()`
  throttles on `stores.last_sync_at` against the tier's `sync_interval`, but
  one client `sync()` call is many requests (50-change push batches, paged
  pulls). The client sends one `X-Sync-Run-Id` per `sync()` call; the run's
  first request is checked and the rest are exempt, recorded on
  `stores.last_sync_run_id`/`last_sync_run_started_at` and honoured for at
  most `SYNC_RUN_MAX_MINUTES`. `?manual=1` (a real "Sync Now" click only —
  the background daemon does **not** send it) still bypasses the interval.
  `tests/Feature/SyncRunThrottleTest.php` guards all of this.
- **Table-name mismatches:** the client's sync table name doesn't always
  match the real MySQL table — check `getModelForTable()` in
  `SyncController.php` first. E.g. client `audit_logs` → server model
  `ActivityLog` → real table `activity_logs`. Add any new column to
  `activity_logs`, not a nonexistent `audit_logs` table.
- **`tests/Feature/SyncSchemaParityTest.php`** parses `client/lib/db/schema.ts`'s
  raw `CREATE TABLE` SQL via regex to assert every column the server's
  `getModelForTable()` claims to sync actually exists server-side. It does
  **not** strip SQL comments — a `--` comment line inside a `CREATE TABLE
  (...)` block in `schema.ts` gets parsed as a bogus column and fails this
  test. Don't add inline `--` comments inside `schema.ts`'s CREATE TABLE
  bodies; put explanatory comments in `schema-migrations.ts`'s ALTER-TABLE
  array instead (real JS, `//` comments are fine there).
- **A synced column added only on one side is a live production incident,
  not just a lint failure — and this has now recurred three separate
  times in the same week (2026-09-23):** `activity_logs.correlation_id`,
  `stock_movements.movement_type`'s incomplete `ENUM`, and (same day,
  later batch) `sales.markup_type` +
  `stores.staff_can_request_transfers`/`markup_sales_enabled` all shipped
  client-side and got caught — the first two live in production sync
  errors, the third by a `/code-review high` pass before it ever shipped.
  **Treat "does this new synced column have a matching Laravel migration
  in the same change?" as a mandatory checklist item for any PR that
  touches `client/lib/db/schema.ts`, not something to catch on review.**
  A device that writes to a client-only column fails every subsequent
  sync push for that row with `Unknown column` (stays queued locally,
  retrying forever, never reaching the server). Always add BOTH the
  client schema/migration AND a matching Laravel migration in the same
  change; the most recent example migrations to copy the idempotent
  `Schema::hasColumn(...)` guard pattern from are
  `2026_09_23_000006_add_markup_type_to_sales.php` and
  `2026_09_23_000007_add_staff_transfer_and_markup_toggles_to_stores.php`
  (or search `database/migrations/` for "Server-side counterpart to the
  client's" more generally).
  **Note on `$fillable`:** `SyncController::push()` writes every incoming
  row via `$model->forceFill($payload)`, which bypasses `$fillable`
  entirely — so a missing `$fillable` entry is *not* what breaks sync (a
  missing DB column is). Add the `$fillable`/`$casts` entry anyway,
  immediately, in the same change: other mass-assignment paths in this
  codebase (e.g. web-dashboard controllers using `fill()`/`create()`) do
  respect it, and a column that's `forceFill`-writable but not
  `$fillable` is a silent trap for the next person who writes a normal
  Eloquent update against the same model.
- **Server-authoritative columns need an explicit push-side strip, not just
  a `$fillable` exclusion** (same reason as the `forceFill` note above).
  `normalizePushPayload()` holds the per-table strip lists:
  `USER_SYNC_FORBIDDEN_FIELDS`/`sanitizeUserSyncPayload()` for `users`,
  `STORE_SYNC_FORBIDDEN_FIELDS` for `stores` (every `paystack_*` column —
  settlement destination and the fee-dirty flag — plus the account-state
  columns `status`/`suspension_reason`/`is_demo`, which only
  `AdminStoreService` may write, `demo_access_key` and `demo_slug` (only
  `DemoLinkService` writes them), and the `*_seeded_at` server-seeding
  watermarks), and `stock_batches.quantity`
  inline in `push()`. `authorizeChangeTarget()` admits **any** caller whose
  allowed stores include the row — staff, not just the owner — so a money-
  routing column riding the generic push is a settlement-redirect hole, not a
  theoretical one. Anything only a dedicated endpoint or a console command may
  set belongs in one of those lists in the same change that adds it.
  Coverage: `tests/Feature/SyncStoresPaystackFieldGuardTest.php`.
- **Write authorization is checked on all three operations, and INSERT is the
  one that needs its own resolver.** `push()` gates UPDATE and DELETE with
  `authorizeChangeTarget()` (which inspects the *stored* row) and INSERT with
  `authorizeInsertTarget()` (which inspects the *incoming payload*, because
  there is no stored row yet). Both funnel through the same
  `resolveChangeStoreId()` table map, so read scoping, UPDATE/DELETE scoping
  and INSERT scoping cannot drift. INSERT needed the separate resolver because
  six child tables — `stock_batches`→`product_id`, `sale_items`→`sale_id`,
  `sale_item_batches`→`sale_item_id`, `return_items`→`return_id`,
  `prescription_items`→`prescription_id`,
  `purchase_order_items`→`purchase_order_id` — carry no `store_id` of their
  own, so `normalizePushPayload()`'s `STORE_ID_BACKFILL_TABLES` check can't see
  them; for as long as the INSERT branch had no check at all, a product id
  harvested off the unauthenticated `GET /storefront/{slug}` was enough to
  plant phantom stock or fabricated sale line items in a stranger's tenant
  (A-77). **A new child table whose tenant scope comes from a parent FK must
  be added to `resolveChangeStoreId()` in the same change**, or it lands
  unchecked on every operation. **A new table carrying its own `store_id`
  must be added to `STORE_ID_BACKFILL_TABLES` as well as
  `resolveChangeStoreId()`**
  — the two lists are not interchangeable: the resolver gives a table
  authorization scoping, while `STORE_ID_BACKFILL_TABLES` is what backfills a
  payload that omitted `store_id` and what refuses one naming a foreign
  store. A table in the resolver but not the list accepts an INSERT with no
  `store_id` and writes it `NULL`, which `pull()`'s store scoping then hides
  from every device permanently — and, less obviously, accepts an **UPDATE**
  naming a foreign `store_id`, because `authorizeChangeTarget()` clears it
  from the *stored* row's ownership and `forceFill()` then hands the row to
  the other tenant. Both halves came from the 2026-09-05 schema-drift sweep,
  which added these `store_id` columns and updated only the read side: A-164
  for the two loyalty-config tables, A-166 for `stock_audits`,
  `held_transactions`, `loyalty_transactions` and `customer_payments`.
  `STORE_ID_BACKFILL_TABLES` and `resolveChangeStoreId()`'s
  `$directStoreTables` now hold the same 21 tables (the six parent-FK child
  tables reach the resolver through its own per-table branches instead);
  keep them that way.
  - **An UPDATE never moves a row that already has a store, and a store-less
    row's claim counts only from a single-store session (A-248, 2026-10-23).**
    `withoutStoreReassignment()` runs just before the UPDATE branch's
    `forceFill()`, on every table except `users`:
    - a payload `store_id` that differs from a stored, non-`NULL` one is
      dropped, and the rest of the edit applies. `normalizePushPayload()`'s
      foreign-store refusal only rejects stores outside the caller's scope,
      and for an owner that is every store they own, so without this an
      owner's device could move a row between its own stores, which is how
      two production products changed tenant;
    - a claim on a stored `NULL` is honoured only when it names **the
      session's one and only store** (`claimIsEvidence()`): a multi-store
      owner's claim is the active store, i.e. a guess; a super admin's is
      the least informative guess of all; and a claim naming a store outside
      the scope is never written (child tables' `store_id` is not validated
      anywhere else). The A-298 DELETE claim follows the same rule. The
      client applies the multi-store half too (`deviceHoldsSeveralStores()`).
    - It runs right after authorization, before the version check and
      `CrossStoreReferenceGuard`, so a dropped claim cannot turn a
      quantity-only batch update into a version conflict.
    - **What the server cannot fix:** an old bundle already wrote the wrong
      store into its *local* row. The server keeps the real one, but nothing in
      the push response rewrites a local `store_id`, and a pull for the wrong
      store does not include the row, so that device holds the wrong copy
      until it next pulls the row's real store.
    - **How a store-less server row gets a store:** a `products` row is also
      attributed from its stock by `StorelessProductAttributor` (below), but
      only for a product of the session's own tenant. Every other table needs
      a staff session or a single-store owner's push. For an owner with two or
      more stores, or a super admin, the remedy is
      `php artisan sync:backfill-store-ids` (A-288); until it runs the row is
      invisible to every other till, because `NULL` never matches `whereIn`
      (§11).
    `users` is exempt because a staff member is reassigned through it, which
    is also why its own store backfill in `normalizePushPayload()` is
    **INSERT-only**: on UPDATE it used to fill in the active store whenever
    the payload carried no `role`, so editing a staff member's phone under
    another store moved them there. A resent `users` INSERT flipped to UPDATE
    always drops `store_id`: a deliberate reassignment is an UPDATE, and the
    sanitizer may already have stripped the client's value before the
    INSERT backfill put the active store back. Nothing in the client moves a
    business row between stores; the only legitimate move is
    `sync:repair-product-store-stamps`, which runs server-side.
  - **A store-less product is attributed by its stock (A-248 part c).** A
    `products` INSERT with no `store_id` from a multi-store or super-admin
    session is not backfilled from the session, because the active store is a
    guess there. Instead `StorelessProductAttributor` records every product a
    push touches and, once the whole push is written (movements are processed
    last), gives each store-less one the single store named by its stored
    batches plus the movement stores the client itself sent in this push. A
    movement's stored store is not evidence: the server backfills it from the
    session. Only committed changes count: a change that rolls back is not
    evidence. Evidence naming two stores, or a store outside the session's
    scope (a super admin's scope is every store), or a product whose
    `user_id` resolves to another tenant than the evidence store's owner,
    leaves the product unattributed and logged; so does no evidence at all, which is the
    deliberate cost of not guessing (A-327). It stays `NULL` across requests,
    so stock arriving in a later push still attributes it, and the repair
    command attributes the rest. Stamping runs in its own savepoint, bumps
    `_version`, and passes the product's `category_id` through
    `CrossStoreReferenceGuard` so a sibling store's category is re-owned.
    Attributed products get their batches' `_synced_at` restamped, because a
    batch is pulled through its product but filtered by its own stamp. A
    single-store session is still backfilled: its one store is not a guess.
    Other tables in the list still take the guess (A-326).
  - **The backfill half of that list is INSERT-only; the foreign-store
    refusal half is not.** `normalizePushPayload()` runs for every operation,
    and a client UPDATE normally carries no `store_id` (the exception is the
    legacy-row claim, below), so an unconditional backfill reassigned a row to whichever
    store happened to be active for that push — a real outcome for a
    multi-store owner flushing writes queued before a store switch, and one
    `authorizeChangeTarget()` cannot catch, because it resolves ownership
    from the loaded model *before* `forceFill()` applies the payload. On
    UPDATE/DELETE an empty `store_id` is now dropped from the payload
    instead. `$change['operation']` alone is not a sufficient gate: the
    "INSERT for an existing id becomes an UPDATE" rewrite in `push()` happens
    *after* this call, so `push()` separately drops a merely-backfilled
    `store_id` at the point it performs that rewrite. Don't collapse either
    half back into an unconditional backfill (A-164).
  - Both resolvers fail **open** on a parent that resolves to *no* store
    (a child pushed before its parent in the same batch, or a legacy row
    predating the `store_id` backfill) and **closed** on a parent that
    resolves to a store outside the caller's scope. Don't "tidy" the
    fail-open away — `backfillStoreIdOnLegacyRows` is still live for
    accounts with local DBs older than its ship date.
  - **Authorize on the row as stored; apply a payload's claim only after.**
    The DELETE branch honours a legacy row's `store_id` claim (the client's
    `softDelete()` sends the active store for a row whose local `store_id` is
    NULL), but it must write that claim onto `$target` *after*
    `authorizeChangeTarget()` passes, never before: `resolveChangeStoreId()`
    reads `$target->store_id`, so a pre-applied claim made the caller's own
    assertion the thing that authorized it (A-298 — any tenant could delete
    another's NULL-store product by naming its own store). UPDATE already had
    the right order (find → authorize → `forceFill()`). A row that falls open
    still takes the claim, which is the §11 trade the bullet above describes —
    but only a claim naming one of the caller's own stores is ever written.
    `normalizePushPayload()` checks `store_id` only for
    `STORE_ID_BACKFILL_TABLES`, so on a child table the branch checks it
    itself; without that, a fall-open child line took whatever store the
    payload named, another tenant's included.
  - **A DELETE against `audit_logs` is refused as `unsupported_operation`,
    never looked up.** The client only ever queues INSERT for it (even
    `logAction()`'s repeat-dedup in `client/lib/db/core.ts` rewrites the
    pending INSERT), and `ActivityLog` has no `SoftDeletes`, so a delete would
    be a hard delete of a tamper-evidence record. Worse, `activity_logs.id` is
    the server's bigint while the client's id lives in
    `properties->client_id`, so `find()` on a client id coerces it to its
    leading numeric run and can hit an unrelated row in the same store, which
    store-ownership authorization then waves through. There is no correct row
    to find, so the branch does not guess.
  - `normalizePushPayload()`'s foreign-`store_id` rejection is deliberately
    **not** gated on `$currentStoreId`. It used to be, which meant a caller
    who owns no store yet (`resolvePushStoreId()` → null) had an explicit
    foreign `store_id` accepted verbatim.
  Coverage: `tests/Feature/TenantIsolationTest.php` (child-table INSERT under
  a foreign parent, plus the store-less caller) and
  `tests/Feature/SyncPushOwnershipTest.php` (UPDATE/DELETE).
- **A MySQL `ENUM` column for a client-controlled string field is a
  recurring footgun, not a one-off bug:** `stock_movements.movement_type`
  was created as an `ENUM` back in 2024 that never actually matched every
  value the client sends (`transfer_out`/`transfer_in` were never in the
  list) — every stock transfer silently failed to sync from day one until
  caught and fixed 2026-09-23 (converted to `VARCHAR`). If a client column
  is free-form (no fixed, server-enforced set of values), don't constrain
  it with a server-side `ENUM` — the two lists *will* drift.

## `PermissionGroupSeeder` is a hand-maintained port of a client constant

`app/Services/PermissionGroupSeeder.php`'s `DEFAULT_GROUP_PERMISSIONS`,
`CATALOG_VERSION`, `DEFAULT_GROUP_PERMISSION_ADDITIONS` and
`ALL_GROUP_PERMISSION_ADDITIONS` must match
`client/lib/constants/permissions.ts` key-for-key. They silently drifted by
20 keys over two days (the client was maintained through every permission
pass; this file was only ever edited for removals), which would have frozen
every server-seeded store on the pre-expansion permission lists.
`tests/Feature/PermissionCatalogParityTest.php` parses the TypeScript and
fails on any drift — it lives here rather than in vitest because the Checks
workflow's `client` job has no PHP, while the `server` job has the whole
repo. `ensureCatalogBackfilled()` and `SyncController`'s terminal
`permission_denied` rejection (`SyncPushPermissionDeniedException`, thrown by
`sanitizePermissionGroupSyncPayload`'s two privilege checks always, and by
`normalizePushPayload()`'s cross-tenant `store_id` guard only when
`storeBelongsToTenantOwner()` is false — otherwise that guard throws the
retryable `SyncPushForbiddenException` instead, see A-167) are documented in
full in `client/AGENTS.md`'s "Catalog versioning and the default-group
backfill" — read that before touching either, especially before adding any
exemption to that sanitizer: one was tried and removed on 2026-09-29 because
`validateSync()` backfills the server before any pushed change is processed,
which made the exemption both unreachable and a hole.

**Why the server seeds at all, and why the ids are deterministic.** The
client seeds on login, but a store whose groups are only ever touched from
the web dashboard, or a second device pulling before the first device's
seed has pushed, would otherwise never see default groups, so
`validateSync()` calls `ensureSeeded()` lazily too.
`deterministicDefaultGroupId()` is a byte-for-byte port of the client's
4-lane FNV-1a-style hash. That is load-bearing: a client and the server
seeding the same store independently must compute the same id per role, so
the sync engine's "INSERT against an existing id becomes an UPDATE" handling
collapses the race instead of leaving two rows.

**`ensureCatalogBackfilled()` touches every group from v3 on**, not only
`is_default` ones: a custom group receives the version's
`ALL_GROUP_PERMISSION_ADDITIONS` carve-out keys (today only
`view_stock_quantities`) and never a role's default delta. The design is in
`client/AGENTS.md`, "Catalog versioning and the default-group backfill".

**`permission_groups.permissions` uses the `JsonList` cast (2026-10-23,
A-320).** The client stores the column as SQLite TEXT and pushes it as a JSON
*string*. Under the old `'array'` cast that string was encoded a second time,
so every client-written row read back as a PHP string. Two things broke:
`ensureCatalogBackfilled()` treated such a row as `[]` and would have
overwritten it with only the owed keys (harmless while it touched only
default groups that the server itself had seeded, fatal once v3 reached
every client-created custom group), and `sanitizePermissionGroupSyncPayload()`'s
escalation check, which only inspects arrays, never ran for a real client
push. `JsonList` heals double-encoded rows on read, with no data migration,
and `LegacyStockQuantitiesGrant::apply()` decodes the payload's
`permissions` to a list before the sanitizer sees it. Pull now returns a
client-written group's column as a JSON array instead of a string; every bundle that has the
`permission_groups` table (2026-09-27, `a5f40463`) stringifies an
array-valued column on pull (`pull.ts`), so no reader changes.

**Every authorization refusal on the push path must carry a machine-checkable
reason.** `push()`'s per-change catch falls back to `$e->getMessage()` for any
other exception type, and the client only treats a reason it recognizes as
terminal (`NON_RETRYABLE_CONFLICT_REASONS` in
`client/lib/db/sync-engine/push.ts`). A bare `\RuntimeException` therefore
turns a permanent refusal into an infinite retry loop and a permanently stuck
`_sync_queue` row — see `docs/FIXED_BUGS.md` A-161, where the cross-tenant
`store_id` guard did exactly that in production. Throw
`SyncPushPermissionDeniedException` (or return a structured `'reason'` the way
the `forbidden` branches do), never a bare throw, for anything the caller is
simply not allowed to do.

**And the reason must say whether the refusal is absolute or session-relative.**
The client drops *and settles* (`_synced = 1`, unrecoverable by any pull or
requeue) on `permission_denied`, but only parks on `forbidden`. So
`permission_denied` is reserved for a refusal no session of that account could
ever accept — another tenant's store, a store that does not exist, a
soft-deleted one — while a refusal that merely reflects the *current* session's
narrower envelope must be `SyncPushForbiddenException`. Both extend
`SyncPushRefusalException`, which is what `push()`'s catch maps to a reason.
The trap is `resolveOwnershipIdentity()`: it gives a staff session one store
where it gives an owner all of them, and `_sync_queue` is device-global with no
identity, so any guard reading `$allowedStoreIds` is session-relative unless
you check otherwise — `storeBelongsToTenantOwner()` is that check. See
`docs/FIXED_BUGS.md` A-167, which found real transactional rows being destroyed
this way, and A-168 for the two sites deliberately left terminal.

## `LegacyStockQuantitiesGrant`: old bundles must not strip `view_stock_quantities`

`app/Services/Sync/LegacyStockQuantitiesGrant.php`, called from
`PushPayloadNormalizer::normalizePushPayload()` for every `permission_groups`
change, before the sanitizer. A bundle older than the key cannot express
"untick it", but two of its actions drop it anyway: "Revert to Default"
writes that bundle's `DEFAULT_GROUP_PERMISSIONS`, and "New group" starts at
`"[]"`. On an updated till the group would then hide stock numbers its owner
never chose to hide. So when `X-App-Version` is missing or below
`INTRODUCED_IN` (`0.0.41`) and the payload carries `permissions` without the
key:

- an UPDATE (or an INSERT that lands on an existing row) gets the key back
  if the stored row holds it;
- an INSERT for a new row gets it;
- only when the caller is `store_owner`/`admin`/`super_admin` or holds the
  key in their own group, so the shim can never escalate. A caller without
  it pushes the payload unchanged and the escalation check applies as usual.

A missing header counts as old: `X-App-Version` was first sent on
2026-10-10, so a bundle older than that sends none. Every bundle shipped
between 2026-09-25 and this change reported `0.0.40`, which is why this change
also bumped `APP_VERSION` (and `package.json`, `tauri.conf.json`,
`Cargo.toml`, `Cargo.lock`, `web/lib/constants.ts`) to `0.0.41`. **Do not
ship this without that bump**, or an updated till also reports `0.0.40` and an
owner's untick is put back on every push.

**Retire it** once no active device reports an `X-App-Version` below
`0.0.41`: delete the class, its call in `normalizePushPayload()` and
`tests/Feature/LegacyStockQuantitiesGrantTest.php`. Keep the payload
decode (`JsonList::decodeList()`) when you do, because the escalation check
depends on it. Pinned by `tests/Feature/LegacyStockQuantitiesGrantTest.php`.

## `LegacySaleWithoutStockGate`: only a current bundle may switch selling at zero stock on

`stores.allow_sale_without_stock` (migration `2026_10_26_000001`, boolean,
default off; spec `docs/superpowers/specs/2026-10-26-sell-at-zero-stock-design.md`)
lets a till sell past recorded stock and record the shortfall as owed. Only a
bundle that also *settles* owed units on receipt may run a store with it on, so
`app/Services/Sync/LegacySaleWithoutStockGate.php`, called from
`PushPayloadNormalizer` on every `stores` change, drops a truthy
`allow_sale_without_stock` from a push whose `X-App-Version` is missing or
below `INTRODUCED_IN` (`0.0.41`). Turning it **off** is always accepted, and
the rest of the row still applies.

`INTRODUCED_IN` is `0.0.41` without a version bump because 0.0.41 is not yet
tagged or on `main`: every production bundle reports `0.0.40` or less, and a
pre-feature 0.0.41 dev bundle has no such column to send. If 0.0.41 is tagged
before this branch merges, bump the version and this constant together.

This gate does not stop an old till already in the field from *selling* on a
store with the setting on (it never reads the column, so it keeps blocking at
zero, which is safe) or from *receiving* without settling (shelf reads R
instead of R − owed). The settings switch tells the owner to update every till
first; that is the mitigation for the second case.

**Retire it** once no active device reports an `X-App-Version` below
`0.0.41`: delete the class, its call in `normalizePushPayload()` and
`tests/Feature/SaleWithoutStockVersionGateTest.php`.

The feature needs no other server code. Owed and settled units are ordinary
`adjustment` rows with `reference_type` `backorder` / `backorder_settlement`,
and re-costing is an ordinary `sale_items` UPDATE.
`tests/Feature/SellAtZeroStockServerParityTest.php` pins that a sale and its
backorder pushed together land the Stage-0 batch on 0 like the client, that a
chunk split gives the bounded A-217 shape (the server reads N), and that the
re-cost UPDATE is accepted. The client keeps an owed row in the same push as its
sale where it can (`chunkPushQueue()`); the residual cases are A-342.

## `LegacyServicesReturnGate`: prevents legacy terminals from marking mixed sales fully refunded

When a store with multiple terminals operates on mixed client versions (e.g., Terminal 1 on v0.0.42 creating mixed product + service tickets, and Terminal 2 on legacy v0.0.41), the legacy terminal only syncs `sales` and `sale_items` without knowing about `sale_services`. If the legacy terminal attempts to process a return for the physical products, its local logic checks only physical items and attempts to mark `sales.payment_status = 'refunded'`.

`app/Services/Sync/LegacyServicesReturnGate.php`, called from `PushPayloadNormalizer` on every `sales` UPDATE attempting to set `payment_status = 'refunded'`, inspects the sale for active `sale_services`. If any active service line's summed `return_services.quantity` (stored rows plus this push's INSERTs, keyed by row id so a resent stored row is not counted twice) is below its `sale_services.quantity`, the server clamps `payment_status` to `'partially_refunded'`. A stored `return_services` row counts only when both `_deleted = 0` and `deleted_at IS NULL`, so a soft-deleted return line never completes a refund. Existence alone is not enough: one of two units returned, then a legacy full product return, must stay partially refunded.

This ensures physical items are safely restocked and refunded without falsely writing off unrefunded service revenue.

Despite the name, the gate does not read `X-App-Version`: it runs on every push from every client, because a current client never sends `refunded` with service units outstanding, so the clamp is a no-op for it. The class has no `INTRODUCED_IN` constant; 0.0.42 below is only the version that marks when it can be retired.

**Retire it** once no active device reports an `X-App-Version` below `0.0.42`: delete `LegacyServicesReturnGate`, its invocation in `normalizePushPayload()`, and `tests/Feature/LegacyServicesReturnGateTest.php`.

## Online-order claims, snapshots and the duplicate guard (2026-12-23)

Design: `docs/superpowers/specs/2026-12-22-online-order-alerts-design.md`
(R1). Code: `app/Services/OnlineOrders/`, `OnlineOrderFulfilmentController`,
`OnlineOrderDuplicateSaleController`, migration
`2026_12_23_000001_add_fulfilment_claims_to_online_orders`.

- **Claim lease.** `claim` / `claim/renew` / `claim/release` /
  `claim/takeover` lock the `online_orders` row. A claim is live iff
  `claim_token IS NOT NULL AND claim_expires_at >= now()`; nothing runs on
  expiry. Lease 300 s from `now()` (PHP clock, never MySQL `NOW()`), renew
  sets `min(now + 300, claimed_at + 1800)` and answers `claim_hold_limit` once
  expiry already equals the hold end. A dead token never revives
  (`claim_expired`), a foreign token is `claim_lost`, and a same user and
  device re-claim mints a new token. `fulfilment_sale_id` is minted once.
  Renewals are not written to `activity_logs` (one row a minute per open
  dialog); claim, takeover, release, complete, cancel, recover, resume and
  duplicate repair are.
- **`complete`** checks, in order: replay (`fulfilled` with
  `fulfilled_claim_token = token` returns the stored snapshot), `not_pending`,
  `claim_lost`, `claim_expired`, then `FulfilmentSnapshotValidator` (422
  `invalid_snapshot`). The validator compares the snapshot with the order
  (sale id and `ONL-` number, store on every row, product lines by
  product/quantity/unit price, services, totals, children belonging to the
  sale, 256 KB, 50 lines) and refuses a batch that exists in another store. It
  accepts a batch id the cloud has not received yet; the push authorizer
  (A-287) still guards the movement when it lands. It never recomputes FEFO,
  cost, tax or discounts. The stored snapshot gets `claim_token_hash`.
- **Recording.** `Sale::created` stamps `sale_recorded_at` on the order whose
  `fulfilment_sale_id` matches, or whose id follows `ONL-` (legacy), in the
  sale's own store only, so another tenant's `ONL-` number never marks it. The
  storefront keeps counting a `fulfilled` order with `sale_recorded_at` null as
  reserved for `dumos.storefront.unrecorded_reservation_hours` (24) after
  `fulfilled_at` (A-471). `sale_state` (`awaiting` under 10 minutes,
  `orphaned`, `recorded`, `none`) is computed on read; orders fulfilled before
  this migration have no `fulfilled_at` and read `none`.
  `storefront:alert-orphaned-sales` (every 5 minutes) notifies the owner and
  `manage_online_store` holders once per orphan (`orphan_notified_at`).
- **Recovery.** `recover` is owner or `manage_online_store` (enforced);
  `resume` is `process_sales` from `fulfilled_device_id` only. Both hand out
  the stored snapshot; the till writes it with the original ids, so a second
  copy is a resent insert and moves stock once.
- **Permissions.** `OnlineOrderActor` honours `X-Acting-User-Id` only when the
  token user is the store's till account (the owner, or a `store_owner` /
  `admin` / `super_admin` login), because that is how a shared till signs
  staff in by PIN, and only for a user of that store or its owner. A staff
  member's own login ignores the header. The header can lower powers, never
  raise them: `can()` needs the acting user and the token user to hold the
  permission, and owner-only checks (`isOwner()`, the IMEI exception) need the
  token to be the owner too. A typed IMEI confirmation is only accepted from a
  till account, where the manager's PIN was checked. Staff permission groups
  decide before roles, as in `StockBatchWriteGuard`.
- **Old-app shims (retire on the device version census, design section 10
  rollout steps 4 and 5).** A list call without `X-App-Version` sees a live
  claim as `packed` (display only) and gets no claim fields. Legacy `/fulfill`
  gets 409 `claimed` under any live claim, and otherwise stamps
  `fulfilled_at`/`fulfilled_by_user_id`/`fulfilled_device_*` but no snapshot.
  `ExpireUnpaidOnlineOrders` skips orders with a live claim.
- **Duplicate guard at push.** `OnlineOrderDuplicateSaleGuard` (one per push)
  refuses a `sales` INSERT whose `transaction_number` is `ONL-{order}`, for an
  order in the sale's own store, when the order's authoritative sale is a different id: `fulfilment_sale_id` for
  a claim-completed order, else the first `ONL-` sale already stored. It
  records the sale in `online_order_duplicate_sales` (server-only; a table
  rather than the spec's `duplicate_sale_ids` JSON column so child checks are
  indexed), notifies the owner and managers once, and refuses that sale's
  `sale_items`, `sale_services`, `sale_item_batches` and `stock_movements`
  (`reference_id`) in that and later pushes, all with reason
  `online_order_duplicate`. Keep this guard after the shims retire.
  `duplicate-sales/{id}/verify` refuses with `sale_is_real` when the cloud
  holds the sale; `repaired` stamps once and logs.
- **Rollout tolerance.** Code reachable from old paths (sale hook, guard,
  presenter, reservation query, notification stamping) checks
  `OnlineOrderColumns::exist()` so it runs before the migration does.
- **Claim refuses `sale_exists`** when a sale for the order already reached
  the cloud while it is still `pending` (an old app recorded it and its
  `/fulfill` never arrived), because a claimed sale would then be refused as a
  duplicate.

## Individual devices: identity settlement and push rules (2026-12-23)

Design: `docs/superpowers/specs/2026-12-22-individual-device-tracking-design.md`
(sections 4, 7, 8). Migration `2026_12_23_000002_create_inventory_units_tables`
adds `inventory_units` (synced), the server-only `inventory_unit_identifiers`
(unique `(owner_user_id, kind, value)`, one claim row per identifier per
business) and `inventory_unit_conflicts` (identity conflicts and sold-twice
incidents, `open_key` unique while open), plus `products.unit_tracking`,
`stock_movements.inventory_unit_id` and `stores.device_alert_emails`.

- **Serials fold accents and case** (`UnitIdentifiers::serial`, `Str::ascii`
  then upper case; the client mirrors it with NFKD), matching how
  `utf8mb4_unicode_ci` compares them, so the claim row's unique key and the
  app agree.
- **Push never refuses a device for its identity.** `InventoryUnitPushRules`
  (one per push) strips `identity_status` / `identity_conflict_id`, normalises
  identifiers (`UnitIdentifiers`), and refuses only: a row with no
  identifier (`invalid`), a change of `store_id` / `product_id` /
  `stock_batch_id` (`forbidden`), a movement naming another business's device
  (`forbidden`), and permissions (`permission_denied`: registering outside a
  sale needs `receive_purchase_orders` / `adjust_stock_counts` /
  `manage_products`, `'pos'` / `'return'` need `process_sales`, identifier
  edits and deletes need `edit_batch_details`, `unit_attribution` needs
  `adjust_stock_counts`; a delete with movements is `unit_has_history`). Like
  `StockBatchWriteGuard`, it checks the token user.
- **Settlement** (`UnitIdentityService::settleUnits`) runs after
  `applyStockBatchDeltas`, inside the outer transaction, for every device the
  push touched and every key it holds or held, sorted, each key in its own
  savepoint (a failure is logged and swept by `inventory-units:settle`, every five minutes
  03:15). Holder: the current holder if live, else a continuation naming it
  (transfer handover), else the earliest-registered live candidate. Other live
  candidates open a conflict; a conflict whose holder left before the
  challenger registered resolves as `superseded`. Status is projected onto
  every candidate and re-versioned so tills pull it.
- **Sold twice** (`SoldTwiceIncidents`): a device below `on_hand` 0 opens one
  incident, notifies the owner and `adjust_stock_counts` holders, and emails
  per `stores.device_alert_emails` (null = owner, `owner_and_managers`, `off`).
  Past 10 incidents in a day for a business the rest are not emailed one by
  one; `inventory-units:sold-twice-summary` (21:30 Lagos) sends one summary per
  store of the overflow. It closes itself at `on_hand` ≥ 0.
- **Pull**: `inventory_units` is served to every caller, scoped by
  `store_id`; there is no version gate (the client is still `0.0.43`, so a
  semver gate would have withheld it from new tills too). A bundle without the
  table skips it without stamping a watermark, so it pulls the table in full
  once it updates. Old clients drop the new columns on pull and never send them.
- **Storefront availability** for a tracked product is
  `min(quantity side, device side)`: live verified devices not named in another
  fulfilled order's unrecorded snapshot, minus pending demand; any unattributed
  count shortfall makes the device side zero (`UnitAvailability`).
- **`complete` device checks** (`FulfilmentDeviceValidator`, after the
  snapshot validator, units locked in id order): one `'sale'` −1 movement per
  device per tracked line (422), each device in the order's store and product,
  verified, live, not in another fulfilled order's unrecorded snapshot, and
  not in an unattributed shortfall unless `picked_by = 'scan'` (409
  `unit_unavailable`, naming the device). A `typed` pick needs a confirmer who
  is the owner or holds `manage_online_store` and is not the packer (422), and
  is logged `ONLINE_ORDER_DEVICE_TYPED_ENTRY`.
- **Conflict endpoints** (`InventoryUnitController`, `UnitConflictService`):
  `GET /app/inventory-units/conflicts` (open conflicts and incidents for the
  business, 50), `GET …/lookup?value=` (live registrations at the other
  branches), `POST …/conflicts/{id}/resolve` (`distinct_devices`, serial only,
  `adjust_stock_counts`, note required, `INVENTORY_UNIT_SERIAL_DISTINCT`) and
  `POST …/conflicts/{id}/override` (owner only, reason of 20+ characters,
  `override_snapshot`, `INVENTORY_UNIT_IMEI_OVERRIDE`, managers notified). Both
  decisions re-settle the key, which then ignores the pair.
- **Settlement retries.** Each identity key, sold-twice check and reservation
  check settles in its own transaction. If one throws, it is logged and
  reported, and the device's `identity_status` goes back to `NULL` (with a
  `_version` bump), so the `inventory-units:settle` sweep (every five minutes), which takes
  `identity_status IS NULL` devices, settles it again.
- **Lock order for devices.** `allocate` and `complete` lock the order row,
  then every device the request names (`FulfilmentDeviceValidator::lockUnits`,
  id order), before any other read, and run with `DB::transaction(…, 3)`
  deadlock retries. MySQL runs at its default REPEATABLE READ (no isolation
  override in `config/database.php`), whose snapshot starts at the first plain
  read: because that read now comes after the device locks, a second order
  wanting the same device waits on the device row and then sees the first
  order's committed hold. Other orders' rows are read without locks; locking
  them would deadlock two orders that each hold their own order row. The
  SQLite suite only checks statement order (`OnlineOrderAllocationTest`); the
  real two-connection race needs a MySQL check.
- **Where it lives.** The per-change push checks for devices and duplicate
  sales are `App\Services\Sync\DevicePushChecks` (one call each for
  normalise, refuse, accepted and settle in `SyncController`), and the
  online-order and device routes are `routes/app-online-orders.php`, required
  inside the `/app` group.
- **Online device holds (Phase 2, 2026-12-23)**: `POST /app/online-orders/{id}/claim/allocate`
  `{claim_token, units: [{online_order_item_id, inventory_unit_id, picked_by}]}`
  (`UnitAllocationService`) replaces the order's set in
  `online_order_unit_allocations`, all or nothing, under the order lock plus
  each device locked in id order. Token checks come first (`claim_expired` /
  `claim_lost`); each device gets the `complete` state check, and "held
  elsewhere" now includes devices allocated under another order's live claim
  (409 `unit_unavailable`, "being packed for another online order"). An
  allocation counts only while the order is pending, its token is the order's
  token and the lease is live; release, lapse, takeover and cancel void it
  with no write. It never extends the lease. Once an order holds devices,
  `complete` must name exactly that set. The poll returns
  `allocated_unit_ids` per live claim (new callers only), and the storefront
  device side subtracts held devices and only the pending demand not yet held.
- **Reserved device sold at the till** (`ReservationConflicts`, run in
  settlement for every touched device): a held device that is no longer live
  opens one `inventory_unit_conflicts` row (`type = 'reservation'`, `value` =
  order id) and notifies the claim holder, the owner and
  `manage_online_store` holders. The POS sale is kept. It closes as
  `reallocated` when the order's next allocate drops the device (by the
  allocating user), as `order_closed` on complete or cancel, or as
  `acknowledged` through `POST /app/inventory-units/conflicts/{id}/acknowledge`
  (note required, `manage_online_store` or `adjust_stock_counts`,
  `ONLINE_ORDER_RESERVATION_CONFLICT_RESOLVED`). After `complete`, a late POS
  sale of the device is a sold-twice incident instead.
- `inventory_units` is in `CountsSyncedTableRows::AGREEMENT_TABLES` (scoped by
  `store_id`) and `BackfillStoreIds` derives it from `products`. The inventory
  reset deletes devices with their batches. The admin store purge removes
  conflicts and claims naming the store's devices and the allocations of its
  orders (`StoreDevicePurger`), then re-settles every identifier those devices
  held so a surviving branch's device stops reading as in conflict, and drops
  the owner's claims and conflicts when the owner goes too. Mark ready needs
  `process_sales` like every other online-order action.

## Known gotcha: MySQL timezone vs. Laravel's UTC clock

See `.agents/AGENTS.md` §6 for the full writeup (Namecheap shared hosting's
MySQL runs `time_zone = SYSTEM`, ~4h behind UTC; raw `NOW()`/
`CURRENT_TIMESTAMP()` in SQL silently breaks the sync engine's
`updated_at`-based pull filter). Short version: never use MySQL's own
`NOW()` in raw SQL against this database — let Eloquent set timestamps.

## Model boot() hooks for cross-cutting, debounced side effects

`app/Models/Store.php`'s `boot()` (added 2026-09-23) is the pattern to
follow for "something must happen whenever a column changes, regardless of
which endpoint/sync path changed it": a `static::saving()` closure can
silently revert just one dirty attribute back to its original value
(without failing the whole save — other legitimately-changed fields in the
same request/sync push still persist) to enforce a business rule like a
cooldown; a `static::saved()` closure can stamp a "dirty" bookkeeping flag
via a **raw `DB::table(...)->update(...)`, not another `$model->save()`**
(a second `save()` would re-fire these same boot events). A scheduled
command (`App\Console\Commands\RebuildStorefrontIfDirty`, `routes/console.php`)
then debounces the actual expensive side effect (a GitHub Actions
`repository_dispatch` triggering a full site rebuild) by batching however
many rows went dirty since its last run into one action, instead of firing
per-change. `store_slug_changed_at`/`storefront_dirty_at` are deliberately
**not** in `$fillable` — they're server-only bookkeeping columns, set only
by these hooks, never accepted from a client sync payload (client mirrors
them in its own schema only so pull sync's dynamic column list doesn't
break on an unknown column — see `client/AGENTS.md`).

**The pipeline as it stands after 2026-09-26's storefront remediation**
(`docs/STOREFRONT_REVIEW.md`, SF-P2-2/SF-P2-3 — read that file before
extending or relying on any of this):

- **What dirties a storefront.** `Store::boot()`'s `saved()` hook fires on
  `Store::STOREFRONT_PUBLISHED_FIELDS` (`online_store_enabled`, `store_slug`,
  `name`, `logo_url`, `phone`, `email`, `address`, `location` — i.e. exactly
  what the public page renders) and on a `status` → suspended transition
  (tested via `Store::isSuspended()` — see "stores.status casing" below).
  `Product::booted()` mirrors it for the other half of what a customer sees:
  `created` when `show_online`, `updated` on
  `name`/`selling_price`/`show_online`/`is_controlled`/`image_key`
  (`is_active` dropped in A-440: it no longer gates the page), and `deleted` when
  `show_online`. Keep those two field lists in step with
  `web/app/s/[store_slug]/page.tsx` and `StorefrontProductResource` — a
  column the page renders but neither list names is a silently-stale page.
  Both write via raw `DB::table()->update()`, never `->save()` (a save would
  re-fire model events), and `Product`'s is narrowed to stores with
  `online_store_enabled` so a bulk product sync writes nothing for the
  accounts that publish no storefront. `Product::markStorefrontsDirty($storeIds, $ownerIds)`
  is the public form of that write, for bulk writers such as
  `products:backfill-show-online` and the admin theme endpoint (a
  `storefronts` row has no dirty hook of its own); a store-less legacy product dirties every
  publishing store of its owner, since it cannot be narrowed further.
- **The stamp is always refreshed, not only set when null.** That is
  load-bearing, not sloppiness: the confirmation callback below clears flags
  stamped at or before the dispatch moment, so a change landing mid-build has
  to move the timestamp past that cutoff or it would be cleared without ever
  shipping.
- **Flags are cleared on deploy *success*, not on dispatch acceptance.**
  `repository_dispatch` returns 204 as soon as GitHub queues the event, so the
  old clear-on-204 lost the pending rebuild permanently whenever a build
  failed. `deploy-web.yml` now calls back
  `POST /internal/storefront/rebuild-complete`
  (`Api/Internal/StorefrontRebuildController`) after a successful FTP sync,
  authenticated by an `X-Storefront-Rebuild-Token` header matched with
  `hash_equals` against `config('dumos.storefront.rebuild_token')` — the
  inbound counterpart to `config/dumos.php`'s outbound GitHub token, and a
  dedicated endpoint with an explicit header check rather than anything
  ambient (see the admin-auth section above on why this app never promotes an
  ambient credential). The dispatch timestamp lives in `SystemConfig` under
  `storefront_rebuild_requested_at` specifically to avoid adding a synced
  column to a table `client/` mirrors.
- **`STOREFRONT_REBUILD_TOKEN` unset ⇒ the old clear-on-dispatch behaviour.**
  Deliberate, so the API `.env` and the GitHub Actions secret can be set in
  either order without a window where every scheduled run fires another full
  rebuild. **Both sides need setting for the confirmation loop to engage at
  all.** While a rebuild is outstanding and unconfirmed the command refuses to
  dispatch another until
  `dumos.storefront.rebuild_confirmation_timeout` (default 45 min) has passed.
- **One event per environment (2026-11-24, A-430).** `StorefrontRebuildDispatcher`
  is the only class that calls GitHub's `repository_dispatch` API; it is used
  by the scheduled `RebuildStorefrontIfDirty` command, the admin's
  "Rebuild storefronts now" button and the owner's publish button. The
  `event_type` it sends is `config('dumos.github.storefront_event')`, fed by
  `STOREFRONT_REBUILD_EVENT`, defaulting (also when blank) to
  `storefront-changed`:
  - `storefront-changed` wakes `deploy-web.yml`, which builds `main` against
    `api.dumosrx.com` and deploys **dumosrx.com**. Production's `.env` needs
    nothing new.
  - `storefront-changed-dev` wakes `deploy-dev.yml`, which runs **only** its
    `deploy-web` job (no `checks`, no backend, no client app) and deploys
    **dev.dumosrx.com** built from `dev` against `api.dev.dumosrx.com`, then
    confirms to `https://api.dev.dumosrx.com/api/v1/internal/storefront/rebuild-complete`.
    **The dev server's `.env` has to have `STOREFRONT_REBUILD_EVENT=storefront-changed-dev`
    set by hand** (deploys exclude `.env`). Without it every dev rebuild
    redeploys the production site from `main` and dev storefront pages (for
    example a store created only on dev) never appear until the next push to `dev`.
  - The dev callback presents the **`DEV_STOREFRONT_REBUILD_TOKEN`** repository
    secret, which must equal the dev API's `STOREFRONT_REBUILD_TOKEN`. It is a
    separate secret from production's `STOREFRONT_REBUILD_TOKEN` so the dev
    server never holds the production callback secret. The step mirrors
    `deploy-web.yml`'s (`if: success()`, `continue-on-error`, `curl --fail`)
    and additionally runs only on `repository_dispatch`, so a push to `dev`
    behaves exactly as before. Unset on either side, the dev API stays on
    clear-on-dispatch, as described above.
  - **GitHub gotcha:** a `repository_dispatch` run always uses the workflow
    file from the **default branch (`main`)**, and its `github.ref` is
    `refs/heads/main`, so `actions/checkout` would build `main`. The dev
    `deploy-web` job therefore checks out `ref: dev` for that event (empty,
    i.e. the pushed commit, otherwise). The new trigger does nothing until this
    `deploy-dev.yml` change has been merged to `main`.
  - **`needs` with skipped jobs:** `deploy-web` keeps `needs: [checks, deploy-backend]`
    and has `if: !cancelled() && (repository_dispatch || both needs succeeded)`.
    Without an explicit `if`, a skipped dependency skips its dependents, so the
    dispatch would run nothing. On push the condition is the same "both
    succeeded" as the implicit default.
  - **Concurrency:** each dev deploy job has its own group, because the three
    targets (dev.dumosrx.com, app.dev.dumosrx.com, api.dev.dumosrx.com) are
    independent, but two runs of the *same* job would race that job's
    FTP-Deploy-Action state file. The web group is the constant
    `deploy-dev-web`, not `deploy-dev-web-${{ github.ref }}`: a dispatch run's
    ref is `main` while a push's is `dev`, so a ref-keyed group would let the
    two upload to dev.dumosrx.com at once. With `cancel-in-progress: false`
    GitHub keeps one running and one pending job and drops an older pending
    one. Any surviving run builds the `dev` head, so the content still ships,
    but a dropped dispatch sends no confirmation and the API re-dispatches
    after `STOREFRONT_REBUILD_TIMEOUT_MINUTES`.
- **Coverage:** `tests/Feature/StorefrontRebuildPipelineTest.php` (15 tests,
  `Http::fake()`) is the file to extend for anything in this area;
  `tests/Feature/StorefrontRebuildDispatcherEventTest.php` pins the event type.

Note also that the storefront's online-payment flow (`initializeCheckout`/
`StorefrontPaymentIntent`) was wired up end-to-end 2026-09-26 (SF-P1-2) via
per-store Paystack subaccounts — see the dedicated section below for the
onboarding flow, fee semantics, propagation cadence, and the refund decision.
Full design: `docs/superpowers/specs/2026-09-26-storefront-paystack-subaccounts-design.md`.

## Products are shown online by default (storefront Phase 1, 2026-11-02)

`products.show_online` used to default to `false`, so a store that switched its
online store on published an empty page. It now defaults to `true` in three
places that must stay in step:

- **MySQL column default** — `2026_11_02_000001_default_products_show_online_to_true`
  (`->default(true)->change()`; works on the SQLite test DB too, same as
  `2026_08_01_000002_default_vat_percentage_to_zero`). Covers raw inserts.
- **`Product::$attributes = ['show_online' => true]`** — needed as well as the
  column default, because `Product::booted()`'s `created` hook reads
  `$product->show_online` off the in-memory model. With only a column default
  a `Product::create()` that omits the field writes a shown row but leaves the
  attribute `null`, so the storefront is never marked dirty and the new
  product does not appear until something unrelated triggers a rebuild.
- **Client** — `client/lib/db/schema.ts` and every client creation path; see
  `client/AGENTS.md`, "Publishing products to the online storefront", which
  also records the old-client limit (an older till sends an explicit
  `show_online: 0` on every create, indistinguishable here from a deliberate
  hide).

**Existing rows: `php artisan products:backfill-show-online [--dry-run]`.** Sets
`show_online = true` on every product with `show_online = false`,
`is_active = true`, `is_controlled = false` and `deleted_at IS NULL` (its
`is_active` condition predates A-440 and is left as is: the command is a
one-off that has already run)
(`is_controlled` is the real column on `products`, from the original
`medicines` table). It walks by `id` in chunks of `--chunk` (default 500),
writes through the query builder, stamps `updated_at` from PHP
`now()->utc()` (§7: never MySQL `NOW()`), and after the last chunk calls
`Product::markStorefrontsDirty()` once for every affected store (store-less
legacy rows dirty their owner's publishing stores — the same rule the model
hook uses). `--dry-run` prints the count and writes nothing. It prints the
database it is connected to first, like the other repair commands; run the
dry run first, and only against a database the user has named (root
`.agents/AGENTS.md` §12).

**It deliberately does not bump `_version`** — the one documented exception to
"A raw `update()` on a synced table must move `_version`" below. A bump turns
every un-pushed local edit to any of those products (a price change made
offline, say) into a `version_conflict`, which the client handles by dropping
the queue row and re-pulling (`client/lib/db/sync-engine/push-response.ts`):
across a whole catalogue that would silently discard real owner edits to fix
a default. Moving `updated_at` is enough for every device to pull the new
value (`PullPager` filters on `updated_at`/`_synced_at`). The cost, accepted:
a device that edits one of these products in the full product form *before*
it has pulled the backfill pushes the form's `show_online: 0` at an equal
`_version`, which is accepted and re-hides that one product. That edit was
made by the owner looking at a form that said "hidden", so it is treated as
theirs. Coverage: `tests/Feature/BackfillShowOnlineCommandTest.php`.

### Which products a storefront lists (PG-21 stopgap and ranking)

- **`show_online` is the single publish flag (A-440, DEC-005).**
  `StorefrontCatalogService::storeProducts()` (listing, search, landing,
  categories, `product_count`, best sellers and checkout's `priceCart()`) is
  `user_id` = the store's owner, `store_id` = the store or NULL,
  `show_online = true`, `is_controlled = false`, not soft-deleted. It no
  longer reads `products.is_active`: that column has no deliberate writer and
  was only ever set to 0 by the A-439 edit-dialog bug. The column stays and
  shipped tills may keep pushing `is_active: 0` on edit; it is stored and
  ignored. Stock and expiry are never stored flags: the page shows "In stock /
  Only N left", ranks in-stock first, and checkout refuses insufficient stock.
- **The flag may not be on for a product that cannot display.** Per-product
  conditions are enforced on the sync write path by
  `StorefrontListingCap::withholdsListing()`: a controlled product (any store,
  including store-less rows) is saved with `show_online = false` on INSERT
  and UPDATE (also when an UPDATE marks a listed product controlled), and the
  listing cap below withholds past-cap listings; both are stamped with
  `stampWithheld()` so the till pulls the corrected value. The `is_controlled`
  filter in `storeProducts()` stays as a backstop for rows written before
  A-440. Store-level conditions (`online_store_enabled`, a plan without
  `storefront_enabled`, a suspended store, an inactive `storefronts` row)
  switch the whole storefront off rather than one product; the per-product
  flag is left alone and the client explains them next to the switch
  ("also requires Online Store enabled in Settings").
- **Controlled products are strictly excluded from the online storefront:**
  `storeProducts()` enforces `where('is_controlled', false)`
  across `show()` and `checkout()`. Even if `show_online` is true, controlled
  substances (narcotics/regulated meds) cannot be listed or ordered.
- **In-stock inventory ranks first:** `Product::scopeInStockFirstAt($store->id)`
  sorts products having `SUM(stock_batches.quantity) > 0` before zero-stock rows,
  so the 50-item storefront response prioritizes available items over sold-out ones.
  Coverage: `tests/Feature/StorefrontListingTest.php`.
- **The landing list is ranked by best sellers (2026-11-14); the paginated
  catalog is not.** `StorefrontCatalogService::getLandingProducts()` (the
  show endpoint's `products`, whose first 8 the web home page renders as
  "Featured Products") orders by in-stock first, then
  `BEST_SELLER_UNITS_WEIGHT * units/maxUnits + BEST_SELLER_REVENUE_WEIGHT *
  revenue/maxRevenue` (both 0.5) descending, then `products.name`.
  `paginateProducts()` (Shop/catalog) stays in-stock-then-name. Details:
  - **One SQL statement, no window functions.** `bestSellerTotals()` is a
    grouped `sale_items ⋈ sales` subquery, left-joined to `storeProducts()`
    and cross-joined to a `MAX()` over itself for the per-store peaks, so it
    needs neither window functions nor MySQL 8 and also runs on the SQLite
    test DB (only SQLite is exercised by the suite). `NULLIF`/`COALESCE`
    guard the divide-by-zero, and `* 1.0` stops SQLite's integer division.
    Candidates and the peaks are restricted to `storeProducts()`, so a hidden
    or controlled best seller neither appears nor squashes everyone else's
    score.
  - **What counts as sold:** the last `BEST_SELLER_WINDOW_DAYS` (90) by
    `sales.transaction_date`, cutoff computed in PHP as `now()->utc()` (root
    §7: no MySQL `NOW()`); `sales.store_id` = the branch, or NULL for legacy
    rows (the same rule as `inStockFirstAt`); `deleted_at` null on both rows;
    `payment_status` not in `NOT_SOLD_PAYMENT_STATUSES` (`failed`,
    `refunded`). `pending`/`partial` credit sales count (goods left the shelf;
    the same convention as every revenue figure in `AdminStoreService`), and
    `partially_refunded` sales count **gross**: returns are not netted out,
    because `return_items` would need a second grouped join for a ranking
    signal that only moves a product a place or two. Revisit if owners see a
    much-returned product featured.
  - **Online orders are already in `sales`.** Fulfilling one at the till
    (`client/lib/online-orders/sale-plan.ts`, applied after the server's
    `complete`) inserts a local `sales` row (`transaction_number`
    `ONL-<order id>`, `payment_status` `completed`) and its `sale_items`,
    which sync up like any till sale; the server never creates a sale. So the
    ranking reads `sales` alone and must never add `online_order_items`
    (that would double-count every fulfilled order).
  - **No sales ⇒ exactly the old order** (every score is 0). Nothing is
    cached: the ranking is computed live on each show request, which in
    practice means at static-build time.
- **`storefront:refresh-featured` (`App\Console\Commands\RefreshStorefrontFeatured`,
  daily 23:00 Africa/Lagos, `withoutOverlapping()`)** keeps the static pages'
  featured row from going stale without paying for a nightly deploy. For each
  published store (`online_store_enabled`, a slug, not suspended,
  `storefrontEnabled()`) it hashes the ordered ids from
  `featuredProductIds()` (top `FEATURED_PRODUCT_COUNT` = 8 dishes since 2026-12-28, a size
  group's id being its cheapest size's), compares them
  with the map stored in `SystemConfig` under `storefront_featured_snapshot`,
  and calls `Product::markStorefrontsDirty()` only for stores whose hash
  changed; then it overwrites the map (unpublished stores drop out of it).
  `storefront:rebuild-if-dirty` does the rest (the 15-minute run for an
  Enterprise store, the 03:00 daily run for Pro), so a night with any number
  of changed stores still costs at most one deploy per run, and a quiet night
  costs none. Design notes:
  - **Why `SystemConfig`, not a column:** `stores` is mirrored by `client/`
    and an extra column means a client schema change (root §5); `storefronts`
    is per owner, not per branch. `storefront_rebuild_requested_at` lives
    there for the same reason.
  - **It never dispatches and never clears flags**, so the "rebuild pending"
    guard is untouched: a store it marks while a rebuild is unconfirmed
    carries a stamp later than the dispatch, survives the confirmation
    callback, and goes out with the next dispatch.
  - **Known slack, accepted:** the snapshot is updated only by this command.
    A daytime rebuild triggered by something else already ships the current
    ranking, and the night run can then mark the same change again: at most
    one redundant run that night. The first run after this shipped had no
    snapshot and marked every published store once, which was correct (pages
    built before were name-ordered).
  - Coverage: `tests/Feature/StorefrontBestSellerRankingTest.php` and
    `tests/Feature/StorefrontRefreshFeaturedCommandTest.php`.

## Storefront plan entitlements (Pro/Enterprise split, 2026-11-24; Starter, 2026-11-27)

What a storefront may do is decided by the owner's **effective plan**
(`SubscriptionService::resolveEffectivePlan()`, so grace and lapse count) looked
up in **`config/storefront_entitlements.php`**, through
`App\Services\Storefront\StorefrontEntitlements` (`forOwner()`, `forStore()`,
`forPlan()`). An unknown plan name resolves like `free`. Everything is enforced
on the server; the till and web only lock, hide and explain.

| Flag | Free | Starter (2026-11-27) | Pro | Enterprise | Enforced by |
|---|---|---|---|---|---|
| `storefront_enabled` | no | yes, **only after the owner opts in** | yes | yes | `StorefrontController::publishedBranch()`, slugs, services, order tracking (also ANDed with the plan editor's `store_url`) |
| `allowed_presets` | none | `store_type_default`: one preset, `clinic` for a pharmacy, `workshop` for any other (or unknown) type | admin list, default workshop/clinic/market | every `StorefrontThemes::PRESET_IDS` entry, always | read-time theme fallback; owner `PUT /app/storefront-settings` validation |
| classic accent themes | n/a | all | all | all | never gated, on any plan, including future ones |
| `custom_accent_colour` | no | no | no | yes | public payload `accent` is `null` without it |
| `max_online_products` | n/a | 50 | 300 | unlimited (`null`) | sync push, admin switch-on, owner opt-in, plan watcher (below) |
| `checkout_pay_on_delivery` | no | yes | yes | yes | `checkoutRefusal()` on `POST /storefront/{slug}/checkout`; refusal messages list only the plan's remaining ways to pay (Pro's wording is unchanged, Starter's says "when you collect your order or on delivery") |
| `checkout_transfer_mobile_money` | no | no | yes | yes | `checkoutRefusal()`; payload `payment_instructions` is `null` without it, so web offers no transfer |
| `checkout_paystack` | no | no | no | yes | 422 at both checkout endpoints, 403 on `POST /stores/{id}/payment-account`, `online_payment_available` false |
| `checkout_whatsapp` | no | yes | yes | yes | payload `whatsapp` is `null` without it (no plan with a storefront lacks it today) |
| `checkout_flutterwave` | no | no | no | yes | **flag only**: not a checkout method today, so nothing reads it |
| `remove_powered_by_badge` | no | no | no | yes | public payload `show_powered_by` |
| `services_on_storefront` | no | yes (2026-12-05) | yes (2026-12-05) | yes | payload `show_services`; `GET /storefront/{slug}/services` returns `[]` (DEC-009) |
| `visitor_language_switch` | no | no | no | yes | payload `enabled_locales` is `[locale]` without it |
| `owner_self_edit_look` | no | no | no | yes | `PUT /app/storefront-settings` 403 `UPGRADE_REQUIRED` (replaces the old `subscription:custom_branding` route middleware); the super-admin `owner_style_enabled` switch is still required as well |
| `rebuild_mode` | scheduled | scheduled | scheduled | on_demand | `storefront:rebuild-if-dirty`; owner `POST /app/storefront/rebuild` (403 unless `on_demand`, super admins always allowed, `throttle:storefront-owner-rebuild` 3/hour) |
| `custom_domain` | no | no | no | yes | flag only, nothing reads it yet |

- **A plan alone never publishes a store.** `stores.online_store_enabled` (the
  admin switch) is still required, unchanged.
- **Read time, never write time.** `StorefrontPresenter::profile()` applies the
  plan to the public `show` payload; nothing a downgrade does touches the saved
  `storefronts` row, so an upgrade restores the saved preset, accent, services
  and languages exactly. `checkoutWarning()` tells the owner (on
  `GET /app/storefront-settings`, field `checkout_warning`) when a store that
  had a Paystack subaccount lost card payments and has neither payment
  instructions nor pay on delivery.
- **The Pro preset list** is SystemConfig `storefront.pro_allowed_presets`,
  edited only through `GET/PUT /admin/storefront/pro-presets`
  (`AdminStorefrontPresetService`, super admin; the generic system-config PUT
  refuses the key with 422 so the log cannot be bypassed). A missing, empty or
  wholly-unknown saved list falls back to the config default; it is never "no
  presets". Order is always `PRESET_IDS` order, so "the first allowed preset"
  (the fallback for a Pro store on a removed preset) is deterministic. A save
  recomputes, server-side, which Pro storefronts' effective theme changes,
  marks them dirty and writes `STOREFRONT_PRO_PRESETS_CHANGED` with
  `properties.old/new/stores_affected`. A newly added preset is Enterprise-only
  until an admin ticks it.
- **The admin store detail carries the plan (2026-12-29).** `GET /admin/stores/{id}`
  `storefront` is built by `AdminStoreStorefrontPayload` and adds `plan` (effective
  plan id, `free` when lapsed or ownerless), `entitlements` (only `allowed_presets`,
  `custom_accent_colour`, `checkout_whatsapp`, `checkout_transfer_mobile_money`,
  `services_on_storefront`, `visitor_language_switch`, `owner_self_edit_look`,
  `max_online_products`, from `forStore()`), `last_published_at` and the four
  `transfer_*` fields. `last_published_at` is SystemConfig
  `storefront.last_published_at` (`RebuildStorefrontIfDirty::LAST_PUBLISHED_AT_KEY`),
  an ISO instant written by every authenticated `rebuild-complete` callback: global,
  not per store, `null` until the first rebuild after deploy. The admin
  `PUT …/storefront/settings` also takes an optional `theme` (any
  `StorefrontThemes::IDS`), applied through `setTheme()` in the same transaction
  (its own `STOREFRONT_THEME_CHANGED` row, then one `STOREFRONT_SETTINGS_CHANGED`
  for the rest), so the web saves look and details in one request;
  `PUT …/storefront/theme` stays for old tabs.
- **The client reads the same table** from a computed, never-stored
  `storefront_entitlements` map that `GET /system-configs/subscription_plans`
  adds (and the PUT strips), keyed by plan, with `storefront_enabled` ANDed
  with each tier's `store_url`. `GET /app/storefront-settings` also carries the
  caller's own `entitlements` (grace-aware). Both are additive (§11).
- **`store_url` is the single plan-editor key.** `ecommerce` stays in stored
  data and in the seed (database/seeders/data/subscription_plans.json, a mirror
  of production with a placeholder bank account number) only because old till
  bundles read it; retire it once every active device runs a build that reads
  `store_url` (A-429).
- **Rebuilds.** `storefront:rebuild-if-dirty` (every 15 minutes) first runs
  `StorefrontPlanWatcher::reconcile()`, then dispatches only if a dirty store's
  owner is `on_demand`. `--include-scheduled` (scheduled daily at
  `storefront_entitlements.scheduled_rebuild`, 03:00 Africa/Lagos) dispatches
  for any dirty store. The command still sends at most one dispatch per run,
  however many stores went dirty, which is the original debounce: a full static
  rebuild plus FTP deploy is too expensive to fire per change. **One build
  publishes every store**, so any Enterprise, owner or admin rebuild ships
  pending Pro changes early. The admin `POST /admin/storefront/rebuild` is
  unchanged. Free/Starter dirtiness (an unpublish, a lapse) also waits for the
  daily run; an admin who needs a page gone sooner clicks the admin rebuild.
- **For sales:** the home page's product grid, theme, accent, services and
  languages are baked at build time (Pro: up to the next 03:00). The Shop page,
  cart repricing and checkout always call the API, so prices and stock are
  live on every plan.
- **`storefronts.applied_plan`** (server only; `storefronts` is not mirrored by
  the client) is the plan last applied. The watcher compares it with the
  effective plan each run; on a change it records the new plan, dirties the
  owner's publishing stores and runs the listing trim. `NULL` (every row at
  release) means "before plans mattered": it is recorded and trimmed if over
  the cap, but not dirtied, because the release's own deploy rebuilds every
  page. That is why the migration has no backfill (and so no `NOW()`, §7).

### Online listing cap

- **What counts:** products with `store_id` = the store, `show_online = true`,
  `is_controlled = false` (A-441), not soft-deleted, one slot per size group
  (`variant_group`, per store) plus one per ungrouped product. POS inventory,
  hidden products and other branches never count. A new member of a group
  that already has a listed member in the same store is never withheld; the
  trim keeps or unlists whole groups (ranked at their best seller) and the
  relist brings back whole groups, including members added after the trim.
  The trim groups by a `size_group_key` the database supplies (a left join to
  the store's `GROUP BY variant_group` rows), so members that compare equal
  under the column collation (`crème` / `creme` on MySQL) are one group, as in
  `DISH_COUNT_SQL` (A-486). SQLite tests cannot show the accent merge; it was
  checked on local MySQL 8 with literal rows only. The cap applies only while the store's `online_store_enabled` is on
  and its plan has a `max_online_products`. Store-less legacy products are not
  capped.
- **Sync push** (`StorefrontListingCap::withholdsListing()`, called in
  `SyncController::push()` just before `save()` on INSERT and UPDATE): a
  create with `show_online` on, or an off-to-on change, at or past the cap is
  saved with `show_online = false`, then `stampWithheld()` bumps `_version`,
  `updated_at` and `_synced_at` past the version the push reports, so the till
  pulls the corrected value back. An already-listed product is never touched
  by the cap. The same method first refuses any controlled product (A-440),
  regardless of cap or `store_id`.
  Turning one off frees a slot. There are no REST product write endpoints, so
  the 422 message (`StorefrontListingCap::OVER_CAP_MESSAGE`) is used only by
  the till.
- **The one-off trim** (`StorefrontListingTrimmer::trimToCap()`) runs when the
  cap starts applying: the admin switches a store on
  (`AdminStoreStorefrontService::setEnabled()`, off to on only) or the watcher
  sees a plan change. If more than the cap are listed it keeps the most
  popular and sets `show_online = false` on the rest with a version bump.
  Popularity is units sold in the last 90 days (`sale_items.quantity` on
  `sales` of that store, both rows not soft-deleted, which excludes voided
  sales, and `payment_status` not failed/refunded), then the most recent sale
  ever, then name, then id. It notifies the owner through `notifications`
  (`/alerts`). It is idempotent: a store already within the cap is left
  alone, and nothing runs again until the next switch. There is no automatic
  relisting on upgrade, **except for trims made on a plan in
  `relist_trimmed_on_upgrade_plans` (Starter)**, below.

### Starter storefront (2026-11-27)

Starter's row in `config/storefront_entitlements.php` is plan data like the
others (cap 50, one preset, WhatsApp/pickup/pay on delivery, the badge, nightly
rebuilds, no custom domain). Three things are specific to it, each named by a
config list rather than by plan name in code:

- **Owner opt-in (`owner_opt_in_plans`).** For a plan in this list
  `StorefrontEntitlements::forOwner()` ANDs `storefront_enabled` with
  `hasOwnerOptedIn()`: `storefronts.owner_opted_in_at` is set, **or** the
  storefront's `applied_plan` was a plan with a storefront and no opt-in (a
  Pro or Enterprise owner moving down to Starter keeps a live store live; the
  watcher then stamps `owner_opted_in_at` on that transition so it sticks).
  This is the §11 guard: a Starter store whose `online_store_enabled` is already
  1 (an old till could set it) stays dark, untrimmed and unchanged until the
  owner opts in **or a super admin switches it on**.
  - **An admin enable is an opt-in (2026-11-27).** `AdminStoreStorefrontService::setEnabled()`
    calls `StorefrontOptInService::optIn($owner, 'admin')` when the request
    switches the store on (`enabled: true` with no `store_slug`, or any enable
    of a store that was off) and the owner's plan is in `owner_opt_in_plans`. It
    stamps `owner_opted_in_at`, sets `storefronts.opted_in_by = 'admin'`, logs
    `STOREFRONT_ADMIN_OPTED_IN` against the admin, trims and dirties, exactly
    like the owner's button (`opted_in_by = 'owner'`, `STOREFRONT_OWNER_OPTED_IN`).
    Only the action counts: a flag already sitting at 1 in the database, or an
    address change on a store that is already on, does not, so no existing
    Starter store goes live on deploy. Re-sending `enabled: true` for a dormant
    store that is already on does count (the admin card's "Put it live for the
    owner" button). Off then on again keeps the first stamp and logs once. Pro
    and Enterprise never record an opt-in. The watcher's carry-over on a
    downgrade writes `opted_in_by = 'plan_change'`. `opted_in_by` is a new
    nullable column in the same unreleased migration as `owner_opted_in_at`.
  - **Admin store detail** (`GET /admin/stores/{id}`, `storefront`) adds
    `opt_in_required`, `opted_in_at` (ISO), `opted_in_by` and `storefront_live`
    (switched on and the plan's storefront applies). Additive. `NULL` everywhere at release is the "not opted in" value, so
  the migration has no backfill and the shim never needs retiring.
  - `POST /app/storefront/opt-in` (`StorefrontOptInController`,
    `StorefrontOptInService`): owner only (staff 403), the plan must offer a
    storefront at all (`planOffersStorefront()`, else 403 `UPGRADE_REQUIRED`),
    and the owner needs a slugged store (422 otherwise; the storefront row is
    created from it as the admin path does). Idempotent: the first time is
    kept. It logs `STOREFRONT_OWNER_OPTED_IN`, runs the trim for every
    switched-on store, and dirties them, so a store the account manager had
    already switched on appears at the next 03:00 run. Publishing still needs
    `online_store_enabled`: opting in never switches a store on.
  - `GET /app/storefront-settings` adds `opt_in_required` and `opted_in`
    (both forms), and the computed plan map adds `owner_opt_in_required` per
    plan (map only, not `forOwner()`). All additive; an old till ignores them
    and sees Starter as having no storefront until opted in, which is what the
    server enforces.
- **One preset (`allowed_presets: 'store_type_default'`).**
  `StorefrontThemes::defaultPresetFor()` mirrors web's
  `resolveStorefrontPreset()` over the payload's `StoreTypes::normalize()`d
  type, and the till's `presetFor()`: `pharmacy` gets `clinic`, `restaurant`
  gets `market`; an empty or unknown type reads as `general`, so `workshop`. `forStore()` passes the
  branch's type; `forOwner()` without one reads the storefront's primary
  store. The plan map has no store, so its Starter entry shows `workshop`;
  the per-owner `entitlements` from
  `GET /app/storefront-settings` is the real one. Classic colour themes stay
  ungated (the web already lays a classic theme out as the store type's
  default preset). A saved preset outside the plan is shown as the one preset
  and kept untouched for an upgrade.
- **Reversible trim (`relist_trimmed_on_upgrade_plans`).** When the trim runs
  while the owner's plan is in this list, the unlisted product ids go into
  the server-only `storefront_trimmed_listings` table (`store_id`,
  `product_id`, `trimmed_at`, unique pair, cascade on hard delete; swept with
  products by `PurgedUserRowSweeper`). On every plan change the watcher runs
  `trimToCap()` then `relistTrimmed()`, which, only for a switched-on store
  whose plan has a storefront, sets `show_online` back on for remembered
  products still unlisted and not soft-deleted, best sellers first, up to the
  new plan's free slots, with the usual sync stamp, and notifies the owner.
  Remembered rows whose product is listed again are deleted; the rest wait
  for the next plan change. Pro trims are not remembered, so a Pro to
  Enterprise upgrade still relists nothing, as before.
- **Not shown by SQLite:** `StorefrontOptInService` takes `lockForUpdate()` on
  the storefront row so two opt-ins cannot both log; SQLite ignores the lock,
  so that race is untested. Between a Pro to Starter downgrade and the next
  15-minute watcher run, up to 300 products can still be listed; the trim
  catches up on that run.

Coverage: `StorefrontStarterTierTest` (Starter: opt-in, cap, trim and relist, checkout, payload, rebuilds, sync push), `StorefrontEntitlementsTest`, `StorefrontPlanEffectiveSettingsTest`,
`StorefrontOwnerSettingsTest`, `Admin/AdminStorefrontProPresetsTest`,
`StorefrontOnlineListingCapTest`, `StorefrontListingTrimTest`,
`StorefrontPlanRebuildScheduleTest`, `StorefrontOwnerRebuildTest`,
`SystemConfigSeederPlansTest`. Storefront tests about isolation or payments
rather than plans use `Tests\Concerns\BuildsStorefrontPlans::grantEveryStorefrontEntitlementToEveryPlan()`
so a planless owner keeps a full storefront.

## Menu-item product flags (restaurant phase 1A, 2026-12-05)

`products.track_stock`, `is_available` and `is_addon` are nullable booleans with
no default; NULL means the old behaviour (tracked, available, a normal item).
Never test them with `empty()`. `ProductBehaviourGuard::corrects()` runs beside
`withholdsListing()` before `save()` on sync push INSERT and UPDATE; when it
changes the row, `stampWithheld()` re-versions it so the till pulls the server
value back:

- `variant_group` is trimmed, lowercased and cut to 100 characters (MySQL
  compares it case-insensitively, SQLite does not); blank becomes NULL.
- `is_addon` is active in Phase 1B (`restaurant` stores only; forced to NULL
  for non-restaurant stores, and cannot become true while the product already
  has active `product_addons` children).
- `product_addons` enforces a DB unique constraint on `(parent_product_id, addon_product_id)`
  and reuses/reactivates soft-deleted rows idempotently (`ProductAddon`; on sync push
  `ProductAddonLinkService::saveOrRecoverConflict()` / `reviveIfDeleted()`), validates
  same-store ownership on sync push, pulls ONLY for `restaurant` stores and
  `super_admin` (`ProductAddonLinkService::includeInPull()`, `CountsSyncedTableRows`), and dirties parent
  storefronts even on soft-delete restore. `StorefrontAddonPricer` validates
  linked `addons[].per_unit_quantity`, rejects standalone `is_addon` orders,
  and persists `online_order_items.parent_line_id` + `sale_items.parent_line_id`.
- `track_stock = false` is allowed across all 12 non-pharmacy verticals (`DEC-012`) and reverts to `true` only when the row's `store_id` names a known `pharmacy` store (a store-less row is left alone), or when a tracked or NULL row switches off while its active, non-deleted batches hold stock. This runs on every write, so switching a store's category among non-pharmacy verticals preserves existing untracked items, whereas switching to `pharmacy` reverts untracked items on their next write. If one push carries the switch before the sale that drains the stock, the switch is reverted (the batch still held stock); the till re-pulls the tracked value and the owner switches again. `default_cost_price` (nullable decimal, negative/blank normalised to `NULL`, `0` preserved distinctly) holds an optional Estimated Unit Cost used only when `track_stock = false`; tracked products always use batch costing.

Push never refuses a sale row because of these flags. No server endpoint
outside sync push writes `is_available`; any future one must stamp
`SyncRowStamp::for('products')`. Coverage: `ProductBehaviourGuardTest`,
`MenuItemColumnsSyncTest`, `ProductPartialUpdateDefaultsTest`.

## Maximum stock level (2027-01-02)

`products.max_stock_level` is a nullable unsigned integer beside
`reorder_level` (migration `2027_01_02_000001`). `PushPayloadNormalizer` keeps
a whole number >= 0 and stores anything else (blank, negative, fractional,
text) as `NULL`. Old clients never send the key, so an INSERT stores `NULL`
and an UPDATE leaves the stored value alone. The server does not use it; the
client reads it for the over-stock alert and the suggested reorder quantity.
Coverage: `MaxStockLevelSyncTest`.

Deploy order: migrations are run by hand from Admin > Maintenance, so a client
that sends the key can reach a server that has not migrated yet. The normaliser
drops `max_stock_level` while `products.max_stock_level` does not exist
(`Schema::hasColumn`, memoised, `PushPayloadNormalizer::forgetSchema()` for
tests), so the product and its batches still sync instead of failing with an
unknown-column error. The one cost: a maximum saved in that window is not kept
by the cloud, which holds `NULL` for it after the migration. The device keeps
its local value until something returns that row: a Force Full Resync (a
routine habit for some owners) or an edit to the same product on another
device overwrites it with `NULL`, and a normal incremental pull does not.
Migrate before or straight after shipping the client.

## Sync push refusals are recorded once, from `$failed`, after the outer commit

`push()` refuses changes from **eight** separate sites, every one of which
appends to the same `$failed` array that is returned in the response. Recording
reads that assembled array **once**, after the outer `DB::commit()`, beside
`sendFirstSyncAlert()`.

- **The contract for a new refusal path is "append to `$failed`"** — which every
  existing path already honours — not "remember to log at your new throw site".
  Recording at each site would mean eight call sites rebuilding store/user
  context, and a ninth added later would silently go unrecorded.
- **After the commit, deliberately.** A push whose outer transaction rolls back
  applied nothing, so recording earlier would leave failure rows describing
  changes that were never committed.
- **Wrapped in `try`/`catch`, deliberately.** A sync that succeeded must never be
  reported as failed because telemetry could not be written. `SyncFailureRecorder`
  throwing is logged and swallowed, and `SyncPushFailureRecordingTest` pins that
  the push still returns 200.
- **The recorder is resolved from the container at the hook, not injected.**
  `SyncController` has no constructor on purpose: `SyncSchemaParityTest` does
  `new SyncController()` directly, and adding one broke it. The services the
  controller uses are resolved with `app()` inside each action for the same
  reason.
- **Store attribution uses `resolvePushStoreId()`**, the same resolver
  `touchStoreLastSyncAt()` uses. Any other lookup mis-attributes a multi-store
  owner's failures to the wrong branch — the exact bug that resolver exists to
  prevent.
- **The operation is recovered by `table_name|record_id`, never by `id`.** A
  change entry's `id` is optional and real client pushes omit it entirely (see
  `SyncPushSessionScopedRefusalTest`), so keying on `id` would record a null
  operation for virtually every production refusal.
- **`sync_failures.store_id` carries no foreign key on purpose**, so
  **archiving** a store (a soft delete) leaves its recorded refusals intact —
  which matters, because an archived store is often exactly the one being
  investigated. **A purge does delete them**, and deliberately:
  `AdminStoreDeletionService::storeScopedTables()` discovers every table with a
  `store_id` column rather than reading a list, so both new tables are hard-
  deleted along with the rest of the store's data. That is the right behaviour
  for a purge — it is the "erase this tenant" operation — but it means the
  absent foreign key buys retention across *archival only*, not across purge.
- **Reasons are canonicalised before they are stored.** `SyncFailureRecorder`
  writes only the controller's own stable slugs; anything else (an exception
  message reaching `$failed` from the `catch` at the bottom of the per-change
  loop, or from the stock-delta pass) becomes `server_error` and the detail goes
  to the log. Three reasons, all load-bearing: a `QueryException` message runs
  to several hundred characters and would blow the `string(255)` column under
  `strict => true`, aborting the whole recording **including the tally** and
  silently inflating the success rate for the one store actually failing; the
  message embeds the failing SQL *and its bindings*, so customer names, phones
  and amounts would land in an observability table and be rendered in the admin
  UI; and a free-text reason makes `failures_by_reason` unbounded.
- **Recording failure rows and updating the tally are independent.** Each is
  wrapped separately, because losing the tally is worse than losing the rows:
  it removes the store from the denominator entirely.
- **Conflicts are not refusals.** `version_conflict` and `stale_timestamp` are,
  in `push()`'s rationale (`docs/SYNC_SERVER_RATIONALE.md`), "a routine, expected occurrence in multi-device
  sync". They are recorded in `sync_failures` for forensics but counted in
  `changes_conflicted`, not `changes_refused`, so a healthy three-terminal store
  can still read 100%. A success rate that no working store can ever reach is
  one operators learn to ignore.
- **The daily bucket comes from the application clock** (`now()->startOfDay()`),
  never a database-side date — see the §7 timezone section below. Note the bucket
  is a Carbon, not a `Y-m-d` string: the model's `date` cast stores
  `Y-m-d H:i:s`, so a string lookup never matches an existing row and every
  second push of the day violates the unique constraint.
- **Phase 2 is observation only.** It must not change what the server accepts,
  refuses or returns. `SyncPushFailureRecordingTest` pins the response shape.
- **Each row names the device and bundle that pushed it** (2026-12-25):
  nullable `device_id` (`X-Device-Id`, ≤255) and `app_version`
  (`X-App-Version`, cut to 32), passed from `SyncController` and
  `SyncActivityRecorder::recordRejectedPush()`. Rows written before then, and
  header-less callers, leave both null; the admin says "Not recorded".
  The deploy does not migrate, so `SyncFailure::hasDeviceColumns()` (a
  memoised `Schema::hasColumn`) lets the recorder leave both keys out and
  `reasons` skip its device query until
  `2026_12_25_000001_add_device_columns_to_sync_failures_table` has run.
  Retire the guard once every environment has run it (ACT-043). The same
  migration adds `(store_id, record_id)` for the stuck-item first-refusal
  lookup.
- **`GET admin/sync/stores/{id}` adds `reasons`** (≤20 groups over the same
  7-day `windowStart(7)`: `reason`, `count`, the top 3 `tables`, `last_at`,
  the device with the most rows of that reason and its label), leaving out
  `cross_store_reference` (accepted) and `sync_throttled` (deferred). It takes
  `?reason=`, applied only when it is one of `SyncFailureRecorder::KNOWN_REASONS`
  (anything else is ignored), and failure rows gain `device_id`,
  `device_label`, `app_version`. Group counts are failure rows and will not
  equal `sync_health_daily`: a rejected push is one row but counts every change
  in the tally, and a throttled push is a row that tallies zero. Do not
  reconcile them.

## A refused push still counts (PG-18)

The sync tally has two paths, and both must fire or the metric lies:

- `recordPushOutcome()` — the per-change hook, after the outer commit.
- `recordRejectedPush()` — the whole-request path, for a `validateSync()`
  refusal or an outright failure, which never reach the loop.

Without the second, a store whose plan lost `cloud_sync` contributed **zero**
rows and the platform success rate read 100% while that store synced nothing.
If you add another early return to `push()`, it needs the same call, or you
have reintroduced exactly this.

The outer catch is `\Throwable`, not `\Exception`, on purpose: an `\Error`
was previously uncaught, so the request died with no rollback and no record.

## A sale does not version a batch (2026-10-15)

`resolveUpdateConflict()` accepts a quantity-only `stock_batches` UPDATE
unconditionally — two tills selling the same batch is everyday operation, not a
conflict — and it used to **also bump the row's `_version`** on the way
through. That bump was the defect: quantity is stripped from the pull
(`client/lib/db/sync-engine/pull.ts`, quantity is rebuilt from
`stock_movements`), so a device's `_version` staleness carries no information
about any field a sale touched, yet it invalidated every other device's base
version for that row.

The field case: the owner enters cost prices on her laptop while the counter
till keeps selling. Each sale bumped the version, so her `cost_price` push
arrived carrying a pre-sale version and was refused as `version_conflict`; the
client dropped the queued edit, logged it, rewound the pull window and pulled
the **old** cost back over her correction. She saw the price revert, with only
a toast to say why. A quantity-only accepted update now returns
`$modelVersion` unchanged, so a cost edit conflicts only with another
cost/metadata edit — which is the case the check was written for and which
`SyncEndpointTest::test_push_sync_does_not_exempt_stock_batches_non_quantity_field_from_conflict_check`
still pins.

Nothing depended on the bump: the row is still saved and `_synced_at` stamped,
so the pull cursor re-offers it as before; the returned `versions` map still
carries the true server version, so a stale client is version-*stamped* by its
own sale push rather than only by a later pull — the number, not the row: it
may still hold a stale `cost_price` until it pulls. Old clients in the field send
`_version` and apply whatever comes back, so they see the same number and
behave identically (§11) — no shim, nothing to retire.

What this does **not** fix, and what the device report was extended to find:
a cost edit can also sit in `_sync_queue` indefinitely, which keeps a device's
own cost alive while its quantities keep reconciling through movements. Since
A-271 (2026-10-25) a queued *sale* no longer shields a batch from the pull, and
`stock_batches.cost_price`, `stock_movements.unit_cost`/`total_cost` and
`sale_items.cost_price` are `decimal(15,2)`, so a cost of 100,000,000 or more no
longer fails on every retry. The orphaned-row path is still open: see
`docs/KNOWN_BUGS.md` A-337.

## The pull watermark lags (A-282, 2026-10-18)

`pull()` computed `$serverTimestamp = now()` **before** running its SELECTs and
returned it as `server_timestamp`, which the client stamps as that table's
`last_synced_at`. A push stamps `_synced_at = now()` **per change inside its
loop** and commits the whole batch at the end. So a pull that starts inside
another device's open push transaction sees none of those rows — they are
uncommitted — and then stamps its watermark **past** them. The cursor is
`_synced_at > W OR updated_at > W`, so they never match again: permanently
lost, on that device, with nothing to notice it by. `checkSyncHealth()` compares
counts for five tables only, so a lost `stock_movements` row or any lost
price/cost **update** changes no count at all.

There is a second, independent hole of the same shape: `_synced_at` and
`updated_at` are `timestamp` columns, second precision, and the comparison is a
strict `>`. A row committed in the very second the pull chose leaves a
one-second hole even with no transaction involved. Both are pinned separately
in `SyncPullWatermarkLagTest`.

**`server_timestamp` is now `now()` minus `PULL_WATERMARK_LAG_SECONDS` (10, down
from 60 once A-286 landed — see "The structural fix" below).**

**The original 60 was a judgement, not a bound, and the distinction matters.** An
earlier version of this paragraph justified it as "a push cannot outlive PHP's
`max_execution_time` (30s), so 60 is that doubled". **That is wrong.** On Linux
`max_execution_time` counts **CPU** time (`ITIMER_PROF`), so time blocked
waiting on MySQL does not count toward it at all, and this host is LiteSpeed
(`public/.htaccess` hands `.php` to `lsphp`) with no execution-time override
anyway. The real caps are LiteSpeed's own request timeout and
`innodb_lock_wait_timeout` (50s by default) — and because the UPDATE branch
takes `lockForUpdate()` **per change**, one contended push can accumulate
several 50s lock waits in sequence and still commit rows whose `_synced_at` was
stamped **minutes** earlier. A 60s lag does not cover that case. It covers the
ordinary one, which is the overwhelming majority of pushes and the whole of the
second-precision hole, and it is cheap; it is not a proof.

The things that do constrain the number: a push carries at most
`SYNC_BATCH_SIZE = 50` changes (`client/lib/db/sync-engine/push.ts`) in one
outer transaction, and overshooting would mean exceeding the sync interval,
whose shortest plan value is minutes. So 60 is safely inside the upper
constraint and usefully but not completely inside the lower one.

**The structural fix (A-286, 2026-10-20) — landed, which is why the lag could
drop to 10.** `push()` records every row it writes in
`App\Services\Sync\PushedRowRestamper` (INSERT, UPDATE, soft DELETE, a revived
duplicate-name conflict target, an accepted re-sent INSERT) and calls
`restamp(now())` immediately before the outer `DB::commit()`. The exposed window
is the commit itself rather than the whole transaction, so the lag only has to
cover the second-precision hole, the restamp's own column probes and updates
(`now()` is taken before they run), and non-push Eloquent writers whose
transactions commit later than their `updated_at` (admin suspend/purge/reset in
`AdminStoreService`, `AdminStoreDeletionService`, `DashboardService::resetData`).
Rules that must survive a refactor:

- **Query builder, never Eloquent** — `updated_at` and `_version` must not move
  (same discipline as `reopenPullWindow()`).
- **Per-change, savepoint-aware:** rows are held as pending and promoted with
  `commitChange()` only when the change's savepoint is released; a rejected or
  rolled-back change calls `discardChange()` and is never restamped.
- **The per-change `stampSyncedAt()` stays** as the initial value, so a write
  path that is not tracked is still stamped at all.
- A new write path inside the push loop must call `$restamper->remember($model)`
  after its write, or its rows keep the processing-time stamp.
- `stock_batches.quantity` deltas are raw SQL and are not tracked (they never
  stamped `_synced_at`); a batch row is covered only if the push also wrote it.

**The re-pull is idempotent, verified rather than assumed.** A row already held
takes `pull.ts`'s UPDATE branch, which rewrites identical values; `_version` and
`_deleted` are rewritten to the same numbers; `pendingLocalEdit` still steps
aside for a row with a live `_sync_queue` entry, so a local edit cannot be
clobbered by the extra round; `stock_batches.quantity` is deleted from the
applied columns; and a re-pulled `stock_movements` row touches its batch with
`{0, 0}`, so no delta is applied twice. **Cost:** a trailing 10s of changes (60s before A-286) is
re-offered each round. For a typical till that is its own recent sales and
nothing else — single-digit rows, a few KB — on a connection that just made a
round trip anyway. It is not a full re-pull and it does not grow with catalogue
size.

**Server-only, so it covers every bundle in the field (§11).** An old client
reads `server_timestamp` and stamps it, exactly as before; it simply stamps a
slightly older instant. No new field, no shim.

### The multi-page variant, which is the client half

A table's window is stamped on the page that drains it, so a round spanning
several pages stamped the **last** page's `server_timestamp` — covering time the
earlier pages never queried. Keyset paging orders by `(updated_at, id)` while
the *filter* also admits `_synced_at`, so a row that enters the window mid-round
with an older `updated_at` than the cursor already passed sorts behind it, is
never seen in that round, and the watermark moves past it anyway. `pull.ts` now
captures `roundTimestamp` from the first page of a round and stamps that.

It does not interfere with the rewind machinery: `PULL_PROGRESS.completeWindow`
resets `rewind_count`/`rewound_from` regardless of the value it writes, and
`pull-window.ts` stores and restores a baseline rather than reasoning about the
stamp's instant. `pull-paginates-past-500-rows.test.ts` pinned the old
behaviour and was corrected in the same change.

## Every pulled table soft-deletes (A-281, 2026-10-18)

The client's `softDelete()` queues a `DELETE`; `push()`'s DELETE branch runs
`$target->delete()`, which is a soft delete **only** where the model uses
`SoftDeletes`. Nine models in `pull()`'s table list did not: `Category`,
`Expense`, `PurchaseOrder`, `PurchaseOrderItem`, `Prescription`,
`PrescriptionItem`, `RequestedProduct`, `SupplierPayment`, `PermissionGroup`.
`mapPullRowForClient()` emits `_deleted` only from `trashed()`, so a
hard-deleted row simply **vanished** from every pull: the delete reached no
other device, an edit to a destroyed row fell through `if ($model)` and was
counted processed, and a whole-row resend recreated the row, which then pulled
back and undid the delete on the device that made it. Two tills could disagree
permanently about expenses, which are money in the P&L.

All nine now use the trait. **`permission_groups` needed a migration** — it was
the one table of the nine with no `deleted_at` column, which the finding that
raised this got wrong, and the client deletes permission groups for real
(`client/lib/hooks/use-permission-groups.ts`). The other eight columns already
existed.

### Adding the trait silently rewrites every existing query, so these readers were changed with it

- **`applyPullTenantScope()`** — `prescription_items` and
  `purchase_order_items` scope through a parent subquery, and the global scope
  applies to a subquery exactly as to the parent query. A soft-deleted parent
  would have stopped its children being pulled **at all**, so no device could
  ever learn they were deleted. Now `withTrashed()`, the same rule and reason
  as A-176a's `stock_batches`. A-284 closed the last three holdouts
  (`sale_items`, `return_items`, `sale_item_batches`), so **every** child
  subquery in that `match` is `withTrashed()` and there is no per-table
  exception left to remember — a new child table scopes through a trashed
  parent too, or its deletes reach nobody and the agreement instrument reads
  device-behind for ever.
- **`resolveChangeStoreId()`** — a trashed `Prescription`/`PurchaseOrder` still
  determines its children's ownership. Left plain, it resolved to `null` and
  fell through to the fail-open branch, weakening the scoping this check exists
  to provide.
- **`findDuplicateInsertConflict()`** — `categories` is `UNIQUE (store_id,
  name)` (`2026_09_12_000000_scope_category_uniqueness_to_store`) and **that
  index counts soft-deleted rows**. A probe that cannot see a trashed row finds
  no conflict, attempts the INSERT and the push fails on the constraint. So the
  probe is `withTrashed()` — **for `categories` only, gated on the table name**.
  `suppliers.name` carries **no unique index at all** (verified against every
  migration: the only `unique('name')` in the schema is the categories one
  above), so a supplier named after a deleted one never collided and must stay
  a genuinely new row. Widening the probe for it would remap the owner's new
  supplier onto the trashed namesake and revive that supplier's old phone,
  address and contact over it — a behaviour change nothing asked for. Pinned by
  `test_a_supplier_named_after_a_deleted_one_is_not_remapped_onto_it`.
- **Reviving is not just `restore()` — the payload has to come with it
  (A-285).** The remap tells the client to tombstone the row it just created
  (`push.ts`'s `id_map` loop), so any column not carried onto the survivor is
  **lost content the owner typed**. `reviveConflictTarget()` restores the row,
  applies the payload's user-authored columns (`name`, `description`,
  `parent_id`, `is_active` for `categories`, by a strict `match` per §8, never
  identity or bookkeeping) and bumps `_version` — the row's content changed, so
  a device still holding the old version must not win against it, per "A raw
  `update()` on a synced table must move `_version`" below. The case that
  bites without this: a category deleted while `is_active = 0` and re-created
  as active comes back inactive, and the client's `getCategoryList()` filters
  on `(is_active IS NULL OR is_active = 1)`, so the category the owner just
  made is simply **missing from the list**. `is_active` is a real client column
  — `SYNC_COLUMN_MIGRATIONS` in `client/lib/db/schema-migrations.ts` adds it —
  so the pull really does carry the stale value down.
- **`sanitizePermissionGroupSyncPayload()`** — every guard in it reads
  `$existing`, including "default groups cannot be deleted" and the cross-tenant
  bail-out, so it must see a trashed row. Its first-time-seed existence probe
  likewise, or a store whose seeded group was deleted re-seeds it.
- **`PermissionGroupSeeder::ensureSeeded()`** — default group ids are
  deterministic (`deterministicDefaultGroupId`), so a trashed group invisible to
  the `$existingRoles` probe means `save()` collides on the primary key and the
  seed throws.
- **`CrossTenantCategoryRepairService::ownedCategoryQuery()`** — it already had
  a `whereNotNull('deleted_at')` branch written for exactly this unique-index
  problem, and the global scope would have made that branch unreachable while
  leaving the collision in place. `Category::withTrashed()` is what keeps the
  existing code doing what it says.

### Reviewed and deliberately left alone

`PurchaseOrderController::index` and `EndOfDaySummaryMail` (a deleted order or
expense should not be listed or counted — the trait makes them *more* correct);
`ensureCatalogBackfilled()` (a trashed default group is owed no backfill, and
defaults cannot be deleted); `sanitizePermissionGroupSyncPayload()`'s
`$ownGroup` (a caller whose own group was deleted loses its permissions, which
is both correct and identical to the pre-trait `null`); `->with('category')` on
the public storefront, already null-guarded in `StorefrontProductResource`;
and every admin service plus `counts()`, which read through `DB::table()` with
an explicit `whereNull('deleted_at')` — the global scope does not touch the
query builder and those filters were already right.

### What this cannot fix

**Rows already hard-deleted are gone, so there is no backfill.** New deletes
propagate from here; **old ones never will**, and a device still holding its
copy keeps it indefinitely. A Force Full Resync does not help either — it
re-pulls what the server has, and the server has no record the row ever
existed, so the stale local copy survives the resync. The only remedy is
deleting those rows again on each device by hand. There is no way to enumerate
them, because the evidence was destroyed.

**`StockMovement` and `StockBatch` are excluded on purpose** — same shape, but
quantity is derived from the movement log. See `docs/KNOWN_BUGS.md` A-283.

**§11:** server-only. Old bundles already handle `_deleted` on every table (the
pull's `_deleted` field and `TABLES_NEVER_PULLED` are unchanged), and the
client drops the extra `deleted_at` key the response now carries for these
tables because `pull.ts` filters every pulled column through its own
`validColumns`. No shim, nothing to retire.

## A batch's quantity is derived from its log (A-217, 2026-10-25)

Stage 2 of `docs/superpowers/specs/2026-10-10-derived-stock-quantity-design.md`.
For every batch a push wrote a movement for, `StockBatchDeltaApplier` sets
`quantity = MAX(0, Σ quantity)` over the batch's movements, the definition the
client has used since Stage 1 (`resolveBatchQuantity()`). The old statement
added the push's net delta and floored it, which is a floor over *one push*:
an oversell in one push and a count in the next read 2 where the log says 0,
and the two replicas disagreed for ever.

- **The A-148 carve-out is the client's rule:** a batch whose stored quantity
  exceeds its logged inbound total *before this push* holds unlogged opening
  stock, so it is patched with the push's delta instead of rebuilt (rebuilding
  would write that stock off). The push's own inbound is tracked beside its
  deltas (`$stockBatchInbound`) for exactly this subtraction.
- **A log holding another store's movements is patched, not rebuilt.** Rows
  accepted between A-280 and A-287 name another store's batch, and their deltas
  were refused; a mis-stamped product (A-248) has real rows under another
  store's id. Rebuilding would add the first back (a cross-tenant write the
  batch's own tills never see) and filtering would drop the second, so a batch
  whose log has any row whose `store_id` differs from its product's keeps the
  old `stored + delta`, floored.
- **Concurrency.** The sum is a locking read (`sharedLock()`), because a plain
  read inside the push's transaction would see only its MySQL snapshot and
  miss movements another push committed meanwhile; the old atomic `quantity +
  Δ` never had that problem. So that read cannot deadlock against another
  push, the first `stock_movements` change of a push locks every batch the
  push's movements reference, payload ids and the stored rows of any movement
  it updates or deletes, in id order (`lockMovementBatches()`), before any
  movement row lock, held to commit. Two pushes therefore take batch locks in
  one order and serialise. The old code could deadlock on a single batch,
  since a movement insert's foreign-key check took a shared lock that the
  increment then upgraded. Writers outside the push are not covered:
  `QuantityReconciliationService` locks the batch row first and is safe;
  `DashboardService`'s wipe and the hand-run repair and backfill commands are
  not, and a deadlock there rolls back the push, which the device retries.
- **Cost:** a touched batch now costs a locked scan of its movements (indexed
  by `stock_batch_id`) instead of a one-row UPDATE. Not measured on the shared
  host; if a long-lived batch makes it slow, a covering index on
  `(stock_batch_id, deleted_at, quantity)` is the first step.
- **What it does not do:** a movement UPDATE or DELETE still moves no batch, as
  before; a drift *above* a batch's inbound total is treated as carve-out and
  kept, as on the client.
- Coverage: `tests/Feature/SyncPushBatchQuantityDerivedTest.php`.

## Stock batch deltas are store-scoped (A-280, 2026-10-18)

`applyStockBatchDeltas()` runs `UPDATE stock_batches SET quantity = … WHERE
id = ?` for every delta a push accumulated. It had **no join to the owning
store and no check against `$allowedStoreIds`**, and the movement that produced
the delta could not supply one: `authorizeInsertTarget('stock_movements')`
resolved ownership from the movement's *own* `store_id`, which
`normalizePushPayload()` backfills from the session, so it always passed (until
A-287, below). Any authenticated till — a
`sales_staff` token is enough — could move another store's stock, and because
the movement filed under the **pusher's** store, the victim's pull never showed
it. Reproduced before fixing: a push from one store took another's batch from
40 to 15.

`isBatchOutsideScope()` now resolves the batch's owning store the way
`resolveChangeStoreId()` does for `stock_batches` — up through
`products.store_id`, with `Product::withTrashed()` per A-176a, since a batch of
a soft-deleted product is still a real batch — and the delta is refused
`permission_denied` when that store is outside the caller's scope. `super_admin`
is exempt, as everywhere else (the scope is passed as `null`).

**Today's fail-open for a batch that does not exist is preserved deliberately**:
it resolves to no store, which is not the same as belonging to someone else, and
a batch may legitimately arrive later in the same backlog. Only an existing
batch in a foreign store is refused.

**Since A-287 (2026-10-23) the whole movement is refused, not just its delta.**
`authorizeInsertTarget('stock_movements')` runs the same `isBatchOutsideScope()`
check on the payload's `stock_batch_id`, so a movement against a batch whose
product is outside the session's scope is refused `forbidden` with the change's
own queue id, and `push.ts` parks it under A-165's retry machinery. Before, the
movement was accepted and only its delta refused with `'id' => null`, which the
client skips (`if (f.id == null) continue;`), so the batch's cloud quantity froze
while the device knew nothing. That is the mis-stamped product case (A-248): a
staff session of store 1 selling from a batch whose product says store 2. A stuck
queue row is the signal an operator can act on (run
`sync:repair-product-store-stamps`, after which the parked row succeeds).
`forbidden`, not `permission_denied`, because a staff session's scope is narrower
than its owner's and the same payload can succeed later.

The same check (`namesForeignBatch()`) refuses an UPDATE that **repoints** an
existing movement at a batch outside the scope; an UPDATE that leaves
`stock_batch_id` unchanged (a resent INSERT, a void) is not refused, even if the
batch has since left the scope. The batch's store is one
`stock_batches JOIN products` lookup (soft-deleted products included), memoized
within a push and reset at the start of each one: Laravel reuses the controller
instance across requests, so a property memo would otherwise outlive the push.

The delta check in `applyStockBatchDeltas()` is defence in depth only, and
looks the batch up fresh. `push()` sorts every `stock_movements` change to the
end, so every batch write of a push lands before any movement is authorized,
and a batch INSERT under a foreign product, live or soft-deleted, is itself
refused (`resolveParentStoreId('stock_batches')` uses `withTrashed()`). It is
pinned by a direct test so it cannot rot unnoticed.

**A child UPDATE's new parent must be in scope (A-325).** A child of a
parent-FK table is owned through its parent (`SyncWriteAuthorizer::PARENT_KEYS`:
`stock_batches.product_id`, `sale_items.sale_id`, `sale_item_batches.sale_item_id`,
`return_items.return_id`, `sale_services.sale_id`, `return_services.return_id`,
`prescription_items.prescription_id`,
`purchase_order_items.purchase_order_id`). `authorizeChangeTarget()` judges the
stored row, i.e. its current parent, so `repointsToForeignParent()` also judges
the parent the payload names: when it differs from the stored one and resolves
to a store outside the session, the change is refused `forbidden`, which
parks. A resent INSERT runs as an UPDATE and gets the same check; a super admin
is exempt; restating the stored parent costs no lookup. Parent lookups include
soft-deleted parents, because the pull serves a voided parent's line items. A
new parent with no store (legacy `NULL`) or that does not exist is let through,
as on INSERT: the row then belongs to no store's pull (A-362). Secondary
references (`sale_items.stock_batch_id`, `purchase_order_items.product_id` and
the like) do not decide a row's store and are not checked.

**A payload key that is not a bare column name is refused before anything
reads it.** Every guard reads the bare lowercase key, but a key can still name
that column other ways: MySQL and SQLite match column names case-insensitively
(`PRODUCT_ID`), and the query grammar resolves a table-qualified key
(`stock_batches.product_id`; SQLite drops the qualifier, MySQL accepts it in a
single-table UPDATE). `push()` refuses a change `forbidden` as soon as its
payload is decoded if any key falls outside `^[a-z0-9_]+$`
(`SyncWriteAuthorizer::hasNonColumnKey()`), which also excludes non-ASCII
look-alikes MySQL's Unicode folding might match. No column on either side
falls outside it, and the client builds every payload from table rows; `web/`
does not use this endpoint (§11). A payload that is not an object is left to
fail its own change as before.

**A product legitimately moved between stores parks too, on staff tills.** A
till of the losing store still holds the product (A-291's phantom) and can sell
from it; each such sale's movement is now refused `forbidden`, where before the
ledger row was accepted under the wrong store and only its delta refused. The
sale, its `sale_items` and `sale_item_batches` still sync; only the
`stock_movements` row is withheld. It stays parked (retried with backoff,
visible under Settings → Device diagnostics "Stuck changes" and in Sentry)
until an owner session pushes from that device or A-291 ships, per A-165's
documented transient `forbidden`. Owner sessions cover every owned store and
are accepted. No repair command clears it.

**§11:** server-only, no shim. The refusal uses an existing reason the client
already parks; the response shape is unchanged.

## A raw `update()` on a synced table must move `_version` (A-245, 2026-10-18)

`resolveUpdateConflict()` accepts a push when `payloadVersion === modelVersion`,
on the reasoning that an equal version means the server has not moved since the
device pulled. The client's `update()` deliberately never bumps `_version`
locally — the version only ever comes from the server — so **equal version does
not mean equal content**, it means "the server has not moved". Anything that
changes server content *without* moving the version breaks that premise.

A query-builder `update()` (`Model::where(...)->update([...])`) bypasses model
events and leaves `_version` untouched. When it writes a column a client can
push, a device still holding the pre-change row is accepted, `forceFill`s its
stale value back, and `save()` bumps `updated_at` — re-offering the reverted row
to every other device in the store. The push succeeds and nothing is reported.

**So: any raw `update()` on a table the sync engine versions carries
`'_version' => DB::raw('COALESCE(_version, 0) + 1')`.** The `COALESCE` is there
so a nullable or legacy-NULL `_version` cannot become `NULL + 1 = NULL`;
`products._version` is `NOT NULL default 1`, but not every versioned table's
history is as clean, and it costs nothing.

**The one exemption**, and state it explicitly where you use it: a column the
apply path never trusts from a client. `stock_batches.quantity` is the only
current example — it is stripped from every payload and always derived from
`stock_movements` deltas — which is why `HealthSyncReconciliationRepairService`
and `QuantityReconciliationService` (the reconcile path) are safe writing it bare. A column merely
*absent* from the usual payload is not exempt: `forceFill` only sets keys the
payload carries, so that is safe for now but turns into this bug the day a
client starts sending it. A column in a `*_SYNC_FORBIDDEN_FIELDS` list is
genuinely exempt, because it is stripped before `forceFill`.

One deliberate, documented exception to the rule (not to the exemption above):
`products:backfill-show-online` writes `show_online` without a bump, and why
is in "Products are shown online by default" above. Do not copy it for a
column whose stale value being pushed back would be a correctness bug.

Expect a version bump to cost a re-pull of every row it touches, and say so
wherever the write is a bulk repair. That traffic is the point: those rows were
wrong on the device.

**A model-instance `$model->update([...])` is not a way out of this.** `_version`
is moved by exactly one thing in this codebase — `SyncController`'s accepted-push
path — and no model event, observer or `save()` touches it. An instance update is
therefore just as exposed as a query-builder one, *and* it cannot be fixed in
place on most models, because `_version` is not in their `$fillable` and `fill()`
drops it without a word. Use `Model::whereKey($id)->update([...])` (or
`increment('_version', 1, $extra)`) when you have the instance in hand.

**Use `App\Support\SyncRowStamp::for($table)`** for the bump: it returns the
`_version` increment plus `updated_at`/`_synced_at` for whichever of those the
table has, which is what moves the row into the next pull. Spread it into the
update array beside the columns being written. `PurgedUserRowSweeper`, the
admin catalogue backfill and `ForeignKeyCascadeEmulator`'s `SET NULL` use it
(the emulator only runs on a schema that declares foreign keys, which
production does not). **After a model `save()` or `$model->update($data)`, call
`SyncRowStamp::bump($model)`**: it stamps that row by key, only if the save
changed something, and puts the new `_version` back on the model. The admin
user deactivate/reactivate, a store suspension's owner toggle, the admin
storefront publish and slug, the web staff and store edits, and both profile
edits use it.

A server-owned watermark no client should write belongs in the table's
`*_SYNC_FORBIDDEN_FIELDS` and is then written bare: `stores.storefront_dirty_at`
and `paystack_fee_dirty_at` are the examples (A-278). `storefront_dirty_at` is in
the client's local schema, and the dev-only `forceSyncAllData()` re-queues
whole store rows, so stripping it matters. Bumping the store's
version on every storefront rebuild would re-push the store row to every
device for nothing.

The 2026-10-18 sweep only matched literal `->update([...])`/`increment` calls;
the A-278 review (2026-10-25) re-swept model `save()`/`$model->update($var)`
writes and fixed the seven it found on client-pushable columns. Migrations
that already ran (`2026_10_15_000001_backfill_receipt_footer_default`,
`2026_10_01_000000_clear_store_id_on_store_owners`,
`2026_09_29_000003_retag_bulk_import_stock_movements`,
`2026_09_28_100000_make_users_password_nullable`) cannot be fixed
retroactively; the rule applies to new ones.

### Why `users.is_active` stays pushable (A-277, 2026-10-18)

The tempting stronger fix for A-277 was to put `is_active` and
`permission_group_id` in `USER_SYNC_FORBIDDEN_FIELDS`, so the replication channel
could not carry an activation decision at all. **Do not.** Both are pushed by
shipped client code today:

- `is_active` — `client/components/settings/staff/staff-delete-dialog.tsx` pushes
  `{is_active: 0}` and `client/components/settings/staff-management.tsx` pushes
  `{is_active: 1}`, both through `useUpdateUser` → `updateUser()` →
  `update("users", …)` → `_sync_queue`. That is the staff deactivate/reactivate
  feature on the till, and it is **the offline path** — there is no cloud call
  behind it. Forbidding the field would not merely stop the change reaching the
  cloud; the server would keep re-offering the still-active row on pull and
  **revert the device's own deactivation**, which is a worse version of the bug
  being fixed.
- `permission_group_id` — `client/lib/db/queries/permission-groups.ts` (the
  client-side mirror of `PermissionGroupSeeder`) and the staff form's
  `StaffCreatePayload`. This was already settled once: see the comment on
  `PermissionGroupPrivilegeEscalationTest::test_a_user_cannot_self_assign_permission_group_id_via_their_own_sync_push`,
  which says in so many words that the field is kept off the forbidden list
  because that list strips unconditionally and would break the staff form's
  Group assignment for a legitimate `manage_staff` caller.

So the version bump is the whole fix, not half of one. What makes it sufficient:
the forbidden-field lists defend against a **malicious or over-privileged**
push, and neither column was ever reachable by the caller's own row (the
self-edit allow-list excludes both). The only hole was a **stale honest** push,
and a version bump is precisely the defence against staleness.

**No backfill command, unlike A-276's `sync:backfill-product-versions`.** Users
deactivated before this fix do still carry un-bumped versions, but the two cases
are not comparable: A-276 could not *identify* its rows (the repair left no
trace, hence a `--since` window over 5,088 products), whereas here the exposed
population is exactly `users WHERE is_active = 0 AND deleted_at IS NULL` — a
`SELECT`, not a search, and a handful of rows across five stores. A command with
a dry-run, a scope flag and a test would be more code than the thing it
automates. If the owner wants it closed, it is one statement, and per §7 it must
set `updated_at` to an explicit UTC literal (never `NOW()`) so devices actually
re-pull:

```sql
SET time_zone = '+00:00';
SELECT id, username, store_id, is_active, _version FROM users
  WHERE is_active = 0 AND deleted_at IS NULL;
UPDATE users SET _version = COALESCE(_version, 0) + 1,
                 updated_at = '<the UTC instant you are running this>'
  WHERE is_active = 0 AND deleted_at IS NULL;
```

**This note can go** once no device in the field predates 2026-10-18, or once
the owner says the statement above has been run or declined.

## Re-sent INSERTs: accepted, never a conflict (A-273, 2026-10-17)

`push()`'s existence probe converts an INSERT whose id the server already holds
into an UPDATE. That is load-bearing and stays — `remapForeignKey()`
(`client/lib/db/reconcile-identity.ts`) relies on it to deliver a corrected
foreign key, and it is how a soft-deleted row is restored instead of crashing
on a duplicate key. But it must not be judged as a concurrent edit.

A re-sent INSERT is **by definition a snapshot the server already holds**, so
it can neither win nor be a genuine conflict. `requeueOrphanedRows()` and
`forceSyncAllData()` both re-queue existing rows as INSERTs by design, so the
probe firing is expected traffic, not a fault. `$isResentInsert` is set where
the probe fires and gives the change two outcomes:

- **a conflict is accepted without writing anything** — the server's row
  stands, nothing joins `$failed`, `$processed` counts it, **the server's
  current `_version` is returned in the `versions` map**, and
  `reopenPullWindow()` advances `_synced_at` alone so the next incremental
  pull re-offers the row (A-279, below);
- **versions equal still applies the payload, but `resolveUpdateConflict()`
  returns `$modelVersion`, not `$modelVersion + 1`.**

**The `versions` entry on the skipped path is load-bearing, not a nicety.**
Accepting without writing removes the refusal that used to drive
`rewindPullWindow()` → a full re-pull → the device receiving the server's
current version, and that was the only thing healing a stale re-sender. Left
out, the re-sender keeps a permanently stale `_version` (the client deletes the
queue row and sets `_synced = 1` regardless), and its next genuine edit to that
row pushes stale and is terminally dropped — the same data loss this section
exists to kill, moved from "another device" to "the re-sending device".
`versions` is an existing contract: the client's loop (`push.ts`,
`UPDATE … SET _version`) is table-agnostic, predates all of this and has always
tolerated an entry for any row, so old bundles apply it unchanged.

### `_synced_at` is what heals the *content* (A-279, 2026-10-18)

The `versions` entry fixes the version and nothing else. **A behind re-send is
by construction a row whose content lost**, so the device is left holding its
losing snapshot — at a correct version, with no queue entry, and therefore with
nothing left that can ever correct it. A till that lost a
`products.selling_price` conflict kept selling at the old price until someone
ran a Force Full Resync.

`reopenPullWindow()` closes that: a **query-builder** `update(['_synced_at' =>
$now])`, never Eloquent, so `updated_at` and `_version` stay exactly where they
were while the row re-enters every device's `_synced_at > W OR updated_at > W`
pull window. The re-sender then pulls the server's fields over its stale ones —
`pendingLocalEdit` (`client/lib/db/sync-engine/pull.ts`) only steps aside for a
row with a live `_sync_queue` entry, and the acceptance already deleted it.
Pinned both ends: `SyncPushResentInsertTest`'s window case and
`client/__tests__/pull-overwrites-a-stale-accepted-resend.test.ts`.

Every table `getModelForTable()` serves has a `_synced_at` column (verified
2026-10-18), but the probe is kept and shares `stampSyncedAt()`'s per-push
cache, so a future table without one is a no-op rather than a SQL error.
**§11:** server-only, no client change, no shim — an old bundle simply receives
the row on its next pull, which is the path it has always had.

That bump was the data loss, and it is the same shape as "a sale does not
version a batch" above. The re-sender is accepted, the server's `_version`
moves, and a *different* device holding a genuine pending edit to that row then
pushes one version behind and is refused `version_conflict` — which the client
treats as terminal and drops outright. A store owner's stock audits reached
some of her devices and not others for exactly this reason.

**No client change was needed**, and that was checked rather than assumed: an
old bundle reads "accepted" as `markSynced()`
(`markSynced()` in `client/lib/db/sync-queue.ts`), which deletes the queue row and sets
`_synced = 1` on the source row — which is what finally drains the orphan pool
producing the re-sends, since `requeueOrphanedRows()` selects on
`_synced = 0`. No new response field, so nothing to retire (§11).

**Logging is per request, not per row.** A requeue storm is tens of thousands
of rows and this box is shared hosting, so the probe counts its hits
(`$insertOverrides`, `$resentInsertsAccepted`) and logs one summary line after
the loop. `resolveUpdateConflict()`'s own per-row `version conflict` line is
suppressed for a re-send for the same reason — the caller already counts it —
and still fires for a genuine conflict, which is rare and worth a line each.

The applied operation is also what gets recorded now (A-242): the change loop
is `foreach ($changes as $changeIndex => $change)` and writes the flip back to
`$changes[$changeIndex]['operation']`, because `SyncFailureRecorder` keys
`operation` off the request's own `$changes` entry and `push()` was flipping a
by-value copy. A refusal reached through the probe used to be recorded as
`INSERT` although the server judged an `UPDATE`, which read as "a brand-new
record could not be saved" — the opposite of what happened.

## Purchase-order draft lock (2026-11-19)

`purchase_orders` carries an advisory editing lock written by the client's
order screen: `editing_device_id`, `editing_device_label`, `editing_user_id`
and `editing_at` (migration `2026_11_19_000001`). Every autosave stamps the
till's own `X-Device-Id`/label; Back clears it; "Take over" overwrites it.

- **Fencing:** `PurchaseOrderLockFence` (called from `SyncController::push()`
  before the INSERT/UPDATE branches) refuses a `purchase_order_items` INSERT,
  or an UPDATE without `quantity_received`, with the reason `draft_locked`
  when the parent's `editing_device_id` is set, differs from the push's
  `X-Device-Id`, and the parent's `editing_at` (falling back to `updated_at`)
  is under 10 minutes old. Receipts (any payload carrying
  `quantity_received`) and DELETEs are never fenced: a receipt from another
  till must not lose its line update while its batch and movement land.
- **Clock:** both `editing_at` and `updated_at` arrive from the till's own
  clock (`forceFill` keeps a client `updated_at`). `prepareOrderPayload()`
  clamps a pushed `editing_at` that is ahead of the server to the server's
  now, so a till whose clock runs hours fast cannot hold a lock for hours.
  A till whose clock is behind only makes its lock go stale sooner (fails
  open). Freshness is therefore judged on a server-bounded `editing_at`.
- **Deploy order: migrate first, then ship the client.** The deploy does not
  run migrations (A-210) and `deploy-client.yml` does not wait for the
  backend. Two safeguards keep a deploy that lands before the migration
  from stalling anyone: the fence checks `Schema::hasColumn('purchase_orders',
  'editing_device_id')` once per process and stands aside when it is missing,
  and `prepareOrderPayload()` drops the four `editing_*` keys from a
  `purchase_orders` payload on such a server instead of letting `forceFill`
  hit an unknown column (`SyncPushPurchaseOrderLockSchemaTest`). The lock is
  simply off until the migration runs; nothing is refused or lost.
- **Old clients:** a till that never sets the columns leaves the lock NULL,
  and a NULL lock is open. An old till that edits a draft a new till has
  locked gets `draft_locked`, which it does not know, so it retries until the
  lock goes stale 10 minutes after the holder's last save; nothing is lost.
  New clients treat it as terminal (`_sync_conflicts`, re-pull) and show
  their order screen's conflict banner. Retirement: none needed; the fence
  is the feature.
- **Label:** `PullRowMapper` replaces `editing_device_label` with the
  `ResolvesDeviceLabels` answer (nickname over sniffed label) when it has
  one, so the client's own sniffed label is only the fallback.
- Tests: `tests/Feature/SyncPushPurchaseOrderLockTest.php`,
  `tests/Feature/SyncPushPurchaseOrderLockSchemaTest.php` (fixture in
  `tests/Feature/Concerns/PurchaseOrderLockFixture.php`).

## Device labels: sniffed is device-wide, nicknames are store-scoped

`ResolvesDeviceLabels` is the one place a device's display name comes from
(root `AGENTS.md` §6). The two halves have different scopes on purpose:

- `sniffedLabels()` queries `user_devices.device_label` by `device_id` **only**.
  The label is best-effort UA sniffing — a property of the device, not of any
  store — so a `store_id` filter here made a device render as "Unnamed device"
  in every store but the one its row happened to sit under (A-273).
- `nicknames()` stays keyed on `(store_id, device_id)`, matching
  `device_nicknames`' `UNIQUE (store_id, device_id)`. An operator names a till
  in the store they are looking at, and the nickname is merged *over* the
  sniffed label by the same resolver.

## Deferred is not refused (A-178)

`sync_health_daily.changes_refused` means "the server judged these rows and
rejected them". A push the plan gate turned away before the per-change loop
judged nothing, so `SyncFailureRecorder::DEFERRED_REASONS` tallies
`refused = 0` for it. Currently that is `sync_throttled` alone: a throttle
means "come back shortly", and a device paging a backlog through one booked
every row of every refused batch as a refusal — one store read
`271 accepted · 1450 refused` with nothing actually rejected.

`sync_disabled` and `store_limit_exceeded` deliberately keep counting. They do
not mean "come back shortly"; they mean this store is not syncing and somebody
should look, which is what PG-18 added them for.

Two things stay true for a deferred push, and both matter: `pushes` still
increments (PG-18 — a store must not look silent), and the `sync_failures` row
is still written with its reason and timestamp, so the operator still sees the
throttle in the refusal list. Only the rate stops being poisoned. Note
`successRate()` returns `null` at `accepted + refused === 0`, so a day of
nothing but throttling renders as unavailable rather than 100% — which is
A-178's own stated requirement, met without a new column.

## Absence of a measurement is not a disagreement

`StockDivergenceService::forStore()` reports three separate things and they must
not be conflated:

- `has_local_copy` — false when the device reported zero batches against a
  cloud that has some. Per `docs/KNOWN_BUGS.md` A-249 a switched-in store's rows
  never arrive, so the device's zero is honest. Shown as `-45,727`, it read as
  the store having lost its stock.
- `stale` — the snapshot is older than `STALE_AFTER_HOURS` (48). Clearing site
  data mints a new device id, so a retired id never reports again and its last
  snapshot would otherwise stay on screen and red for ever (A-252).
- `diverged` — `disagrees && has_local_copy && !stale`. Only this feeds
  `diverged_devices`.

The deltas are still returned in full for all three; it is the *verdict* that
changes, never the measurement. **If you add another "not comparable" reason,
add a field and exclude it from `diverged` — do not fold it into the delta**,
and check the client renders it, because a row that merely stops being
`diverged` falls through to "Agrees", which is a worse claim than the one being
removed.

## Per-table agreement (`TableAgreementService`)

`StockDivergenceService` was for a year the **only** comparator between a
device and the cloud, and it only ever compared stock — so every other synced
table could diverge on every till while the panel read "Agrees".
`TableAgreementService` is its sibling for the other 26 tables, recorded from
`SyncActivityRecorder::recordTableFingerprint()` after the commit (same reason as
the stock one: taken earlier, the server's side excludes the very batch in
flight) and read by `/stores/{id}/table-agreement`.

It reuses this file's three verdict rules verbatim — `has_local_copy`,
`stale` (48h), and `diverged` gated on both — plus two of its own:

- `syncing` — the drift fits inside that table's reported queue depth, in
  **either** direction (`abs(rowDelta) <= pending && abs(versionDelta) <= pending`).
  An exact bound, because `resolveUpdateConflict()` assigns exactly one version
  per accepted non-commutative UPDATE.
- `behind` — the device holds no more than the cloud by more than its queue
  explains, and is **not** counted as a divergence until a second consecutive
  reading says the same. `record()` reads this device's own previous snapshot
  to decide; see `promote()`.

**Do not make `verdict()` treat a negative version delta as divergence on one
reading.** The first version did, and it reported a healthy store as diverged
on every push that carried an UPDATE: the device's fingerprint is built before
its own edits are accepted, while the server snapshots after the commit, so
`version_delta` is structurally negative by the number of UPDATEs in flight.
The full arithmetic is in `docs/DEVICE_TABLE_AGREEMENT.md`.

**The verdict is stored in the snapshot, not recomputed on read**, because it
depends on the previous reading. Recomputing it in `forStore()` silently undoes
the promotion rule.

`audit_logs` is deliberately absent from `AGREEMENT_TABLES`: `getModelForTable()`
maps it onto `ActivityLog` → `activity_logs`, while a separate, unused physical
`audit_logs` table also exists, so the comparison ran against two different
tables and produced a large false delta.

**A client sync table name is not always a physical table name** (this was
A-289). Only `getModelForTable()` knows which physical table a sync name
resolves to, so never hand a sync name — a `table_name` off a request, an
entry of a client-side list — to `Schema::`, `DB::table()` or a raw query.
Read `$model->getTable()`, as `stampSyncedAt()`, `reopenPullWindow()` and
`applyPullCursor()`'s `_synced_at` probe all do. Comparing a sync name against
a sync-name literal, which is what `push()` does throughout, is fine and is a
different thing.

`CountsSyncedTableRows` is the deliberate exception: it counts through
`DB::table($table)` with the sync name, which is safe only because every
`AGREEMENT_TABLES` entry is its own physical table.
`SyncPullCursorPhysicalTableTest` pins that, so adding a divergent name to
the list fails the suite rather than quietly comparing two tables.

The server side lives in `Concerns\CountsSyncedTableRows`, which mirrors
`SyncController::pull()`'s scoping exactly — including the six child tables
derived through a `withTrashed()` parent subquery — because the question is
"does the device hold what a pull would send it", not "does it hold what a
`store_id` filter matches". `DB::table()` is used deliberately so the
soft-delete global scope does **not** apply: the device keeps a soft-deleted
row and so must the comparison.

**The digest is two integers and that is a knowing trade.** Read
`docs/DEVICE_TABLE_AGREEMENT.md` before relying on an "agrees" — it lists what
the digest cannot detect (offsetting edits within one table, identity swaps at
equal count and version, any field value), why a portable hash was not an
option on SQLite + MySQL, and why the bucketed Merkle shape was costed and
deferred rather than rejected.

## Store status and sync state (one function)

`app/Services/Admin/StoreStatus/` is the only place that decides a store's sync
state and its five-word status. The Sync tab badge, the "Sync Health" field, the
Overview and the stores list must all read it; never re-derive either in a
controller, another service or the web. Every threshold lives in
`config/store_status.php`.

**Sync state.** `DeviceSyncRows::merge()` joins the three `forStore()` outputs
(queue, stock, table) by `device_id`; `last_report_at` is the newest of the
three `reported_at` instants. `SyncStateResolver` (pure, no DB) classifies each
device and picks the level, first match wins:

`stuck` (red, badge "{n} stuck") → `stock_differs_red` (red, "{n} differ") →
`differs` (amber, "{n} differ") → `offline` (contact null or older than 24h) →
`catching_up` → `stopped_reporting` → `no_local_copy` → `not_measured` →
`agrees` (green, no badge).

- A device whose newest report is older than `stopped_after_days` (14) is
  *stopped*: it is left out of every count and the badge, except
  `stopped_devices` and `unsent_on_stopped` (the sum of its last
  `queue_depth`). The 48h `stale` flag from the two report services is kept as
  is: it means "not comparable", the 14-day rule means "out of the badge".
- A device with `stuck_count > 0` shows its stock and records as
  `after_it_sends`; it is never also counted as differing.
- Stock is judged only when the existing `diverged` flag is true: red when
  `|value_delta| > stock_value_red_ratio (0.01) × max(|server_value_sum|,
  |device_value_sum|)` with a known delta and that base above 0, otherwise
  amber. The larger side is the base so an emptied or oversold cloud (server
  value 0 or below) still reads red when the device holds the stock. A `diverged` table
  report is amber, never red. `syncing`/`behind` tables are catching up.
- `stale_disagreeing` counts 48h–14d devices whose last reading disagreed. It
  is recomputed from the raw deltas and table verdicts, because the report
  services' `diverged` flag is always false once a report is stale.
- `table_check_blind_spot: true` rides in the payload: the table digest is
  `COUNT(*)` and `SUM(_version)`, so a quantity-only `stock_batches` change
  reads as agreement there. The stock check is the one that sees it.

`StoreSyncState` is the loader: it calls the three report services'
`forStore()` (so stale/diverged keep one definition each) and computes
`contact_at` = the newer of `stores.last_sync_at` and the store's newest
`user_devices.last_synced_at`, clamped with `clampToNow()`. Pull and counts
touch `user_devices` too, so a store whose pushes are refused still counts as
having reached us. `inputs()` is public so the status function can reuse one
load instead of repeating it.

**Per device: `GET admin/stores/{id}/sync-devices`** (`view_platform_health`,
`StoreSyncDevices`). One `inputs()` load, `classify()` per merged row, and
`summary` = the same `StoreSyncState::forStore()` the store detail returns as
`sync_state`, so a row and the badge cannot disagree. `devices` (live, ≤50:
stuck first by count, then red, amber, catching up, then newest report) and
`stopped` (≤50, newest first) are separate lists. Each row carries the label,
nickname, `user_name` (from the `user_id` of the newest of its three reports;
one `users` query), current `app_version`/`build_sha`, `waiting` (the queue
report or null), `records` (verdict plus the `sales`, `sale_items`,
`stock_movements` rows and any table that does not agree) and `stock`
(verdict, units and batches). `device_value_sum`, `server_value_sum` and
`value_delta` go to `super_admin` only; everyone else still gets the server's
red/amber verdict. The queue and table loaders break ties on `reported_at` so
the 50 they keep are the newest. The three report services' `forStore()` rows
now include `user_id` (additive).

**Forget a device: `DELETE admin/stores/{id}/sync-devices/{deviceId}`**
(`role:super_admin`, `SyncDeviceForgetter`). In one transaction it deletes the
device's queue, stock and table reports for this store only, writes
`ADMIN_SYNC_DEVICE_FORGOTTEN` (admin `user_id`, `store_id`, properties
`device_id`, `queue_depth_at_last_report` (null without a queue report),
`last_report_at`) and calls `StoreStatusSnapshotWriter::refreshLater()`. It
returns `{deleted: {queue, stock, table}}`, 404 when the store held no
report from that device, or 422 with a plain message when its newest report is
within `stopped_after_days` (the same `SyncStateResolver::stopped()` the
classifier uses), so only a stopped device can be removed. It never touches the device, its sign-in or its
queue: changes still on the device send when it next syncs, and its next
report puts it back on the list. So no confirm may claim changes "will be
lost". The old per-report DELETE routes stay.

**Store status.** `StoreOperatingStatus::forStore()` returns
`{key, label, contact_at, last_sale_at, stuck_changes, computed_at}`, first
match wins:

- `sync_failing` — contact within 24h AND (a queue report with
  `stuck_count > 0` and `reported_at` within 24h, OR a whole-push rejection in
  `sync_failures` with `record_id IS NULL` and `table_name = 'unknown'` (how
  `recordRejectedPush()` writes it, so a row failure that lost its id does not
  match), reason `server_error` or
  `store_limit_exceeded`, newer than `stores.last_sync_at` and within 24h).
  There is no attempt log, so this is the whole definition. Row refusals do not
  count, nor do `sync_disabled` (it shows as an overdue plan) or
  `sync_throttled` (deferred, not refused). A stuck report older than 24h still
  makes the sync state `stuck` but not the status `sync_failing`. A
  `store_limit_exceeded` store is refused on pull too, so only
  `/app/sync/counts` keeps its contact fresh; if that stops it reads `offline`.
- `offline` — contact null or older than 24h, unless the store was created in
  the last 24h.
- `setting_up` — no sale ever and created at most 14 days ago.
- `quiet` — it has made contact and has missed at least 3 selling days since
  its last sale (or has never sold past setting up).
- `selling` — otherwise.

Sales come from `AdminStoreMetricsService::salesQuery()` (voided rows out) by
`sales.created_at`, with rows dated after now left out so a device clock set
ahead cannot pin a store on Selling. Legacy null-`store_id` sales by this
store's staff count; those by the owner count only for the owner's oldest store
(`salesQuery($store, false)` elsewhere, A-512). A store that has never made
contact reads Setting up for its first 14 days even if such a sale matches.
Days are bucketed in `stores.timezone`, or `StoreTimezones::forCurrency()`
while it is still `UTC`. The Sales/Today cards (`AdminStoreMetricsService`,
`Store::localDayRangeUtc()`) still use the raw `UTC`, so until the ACT-035
backfill runs their day boundary can differ from the status's by an hour.
`SellingDays` (pure): a selling weekday is one with a sale in at least 2 of
the last 4 weeks (the 28 local days before today); if none qualifies, all 7
count. Today is never a missed day. Admin state (`stores.status`, archive) is
deliberately not folded in; the status is still computed for a suspended
store, and the list phase shows Suspended in its place (owner ruling O3).

**Store detail (`GET /admin/stores/{id}`).** `operating_status`
(`{key, label, contact_at, last_sale_at, stuck_changes, computed_at}`) is
computed live for every caller with `view_platform_data`.
`operational_metrics.sync_state` (`level, tone, label, badge, counts,
contact_at, last_sync_at, table_check_blind_spot`) is added only when the
caller has `view_platform_health`, the Sync tab's own gate. Both come from one
`StoreSyncState::inputs()` load, resolved once. `operational_metrics.sync_health`
(the old recency string: Healthy/Stale/Dormant/Never synced) is
**deprecated** but unchanged for admin bundles still open on the old web
build. The web reads `sync_state` from 2026-12-24 and uses `sync_health` only
as a fallback when `sync_state` is absent. An admin with a per-user denial of
`view_platform_health` gets that fallback, so their "Sync Health" can read
"Healthy" for a store whose `operating_status` is `sync_failing`; every seeded
admin role holds the permission, so only such a denial reaches it. Retire the
field one release after the web falls back to `operating_status.label`
instead (A-511, DEC-061).
**The Overview redesign must call `StoreOperatingStatus` and
`StoreSyncState`, never re-derive either (plan risk R7).**

**Cache (`store_status_snapshots`).** A server-only table, one row per store
(`store_id` primary key, cascade on delete), never synced and kept off
`stores` so a refresh never moves `stores.updated_at`/`_version`. It holds what
the list reads: `operating_status`, `sync_level`, `needs_rank`,
`stuck_changes`, `attention_devices` (stuck + red + amber devices),
`sales_30d_count` and `sales_30d_amount` (the status's own sales rule),
`products_count`, `stock_at_cost`, `plan_name`/`plan_state`/`plan_ends_at`
(a `DATETIME`, not `TIMESTAMP`, so a trial typed as ending in 2206 cannot
break the refresh on MySQL)/`plan_is_trial` (from the `effectiveSubscriptionWithState()` call `needs_rank` already makes,
through `StoreList\PlanSummary`, the same rule as the row's `subscription`),
`contact_at`, `last_sale_at`, `computed_at`, all written from PHP `now()` in
UTC. The list figures and plan columns arrive in migration
`2026_12_24_000011`; until it runs
`StoreStatusListFields::hasListColumns()` (a memoised `hasColumn`) keeps the
writer from writing them, so refreshes keep working. The list and its counts must
read only this table, never the live functions per row (about 20 queries a
store). `StoreStatusSnapshotWriter` writes it: `refresh()`, `refreshForOwner()`
(every store of the owner, archived included), `refreshIfDue()` (no row, or
older than `refresh_throttle_minutes` (5)). There is deliberately no "stuck
flipped" bypass: one device's incoming queue state compared with the
store-wide count refreshed on every push from a healthy till beside a stuck
one. **How late the list can be:** a change carried by a push or refusal
shows on the next push after the 5-minute window, and a change nothing writes
(a till going dark, Offline crossing 48h, a stuck report or refusal ageing past
24h, a trial ending, a quiet day rolling over) shows at the next hourly run, so
at most about an hour plus 55 minutes late. The detail page is always live.

`needs_rank`, smallest first (DEC-060): a test (`is_demo`) or Suspended store
is always 4. Otherwise 1 = Sync failing; 2 = Quiet, the owner `in_grace`, the
owner `lapsed` (`SubscriptionService::effectiveSubscriptionWithState`) but only
if they ever held a non-trial subscription or their last subscription ended
under `needs_you_max_age_days` (30) ago, or Offline with the last contact
(registration time when never in contact) over 48h and under 30 days ago
(exactly 48h and exactly 30 days both rank 4); 3 = a
trial ending within 3 days, or Setting up for more than 3 days (O2); 4 = the
rest, including dormant stores silent for over 30 days and never-paid trials
that lapsed over 30 days ago.

`stores:refresh-status {--store=} {--dry-run} {--stale-minutes=}` walks `Store::withTrashed()` in
`refresh_chunk` (100) chunks; a store that throws is logged and skipped, and
the command then exits non-zero. `--stale-minutes` skips stores whose snapshot
is newer than that. Scheduled hourly as `--stale-minutes=55` without
overlapping, with the lock expiring after 50 minutes so a run killed by the
host blocks at most the next hour, not the default 24 (one entry: the hourly
run also covers day rollovers). Production migration and backfill are ACT-036:
deploys do not run migrations, so until the migration is run from Admin >
Maintenance every trigger logs a skipped-refresh warning (writes still
succeed), the hourly run fails on its first query and exits non-zero (one
scheduler error an hour), and the list shows no statuses.

Refresh triggers, each deferred with `DB::afterCommit` through
`StoreStatusSnapshotWriter::afterCommit()`/`refreshLater()` and wrapped so a
failing refresh is logged and never fails the write that caused it (a rolled
back transaction refreshes nothing):

- After a push: `SyncActivityRecorder::refreshStoreStatus()` is called after
  the fingerprints and dispatches `refreshIfDue()` with
  `dispatch(fn () => …)->afterResponse()` (the same pattern as the storefront
  order notifier), so the till gets its response first and no queue worker is
  needed. Its own try/catch keeps the push
  response unchanged if the writer throws (the push's outer catch would
  otherwise turn it into a 500).
- After a refused push: `recordRejectedPush()` (gate refusals and the push's
  500 path) calls the same throttled, after-response refresh, so a store whose
  pushes all fail with `server_error` or `store_limit_exceeded` reaches
  "Sync failing" in the list on a later push or at the next hourly run.
- After `DELETE …/{stock-divergence,table-agreement}/{deviceId}`.
- `Subscription` `saved`/`deleted`: `refreshForOwner()`. Every write path goes
  through a model event: admin grant-trial and activate-plan (their bulk
  `->update(['status' => 'expired'])` never fires events, but each is followed
  by `Subscription::create`), Paystack verify and webhook (`create`),
  registration trials, and `subscriptions:expire` (per-model `update`). A plan
  moving into grace or lapsing purely because time passed writes nothing, so
  only the hourly scheduled run sees it.
- `Store` `created` and `restored`, and `updated` when `status` or `is_demo`
  changed (suspend/unsuspend, mark/unmark as a test store, or a push that
  changes either), because both force rank 4. Archiving changes no snapshot;
  the list filters trashed stores itself.

## Unresolved references (`UnresolvedReferenceService`)

Production declares zero foreign keys (A-292), so a child row naming a parent
that does not exist is accepted and stranded there forever — a product's
`category_id` matching no `categories` row (A-294), or a `purchase_order_items`
row whose `purchase_order_id` matches no `purchase_orders` row at all, not
even a soft-deleted one (A-296). `UnresolvedReferenceService` counts both:
`unresolvableCategoryCount($storeId)` is store-scoped (a trashed category
still resolves — only a genuinely absent one counts), wired into
`TableAgreementService::forStore()`'s `unresolvable_category_products` and
rendered on the Device Table Agreement panel until the Sync tab redesign
(2026-12-25), which doesn't show it yet (ACT-046). `orphanedPurchaseOrderItemsCount()`
is deliberately **not** store-scoped: an orphan this complete carries no
resolvable store of its own, since its only parent is the thing that would
have named one. It is wired into `AdminSyncHealthService::platformSummary()`'s
`orphaned_purchase_order_items`, rendered on the platform-wide Sync Health
card instead.

**Detection only, on purpose.** Soft- or hard-deleting an orphan does not
change what either count's own panel shows elsewhere: `CountsSyncedTableRows::
scopeToStore()`'s join through the (possibly trashed) parent already excludes
a parentless row from every store's cloud-side count, so a device holding its
own local copy of such a row stays exactly as "ahead" as before. A repair
command implementing the correct delete shape was built, tested and then
deleted rather than shipped, once this was traced through fully — see
`docs/KNOWN_BUGS.md` A-296 for the reasoning and the exact query it would need
if one is ever genuinely wanted for table hygiene alone.

**Testing an orphan needs foreign key checks off**, because SQLite enforces
the migrations' own `constrained()` declarations that production does not
have. `PRAGMA foreign_keys` is a documented SQLite no-op inside an open
transaction, and `RefreshDatabase` wraps every test in one, so
`UnresolvedReferenceServiceTest`'s `withForeignKeysOff()` steps outside that
transaction (`$connection->commit()`, toggle, insert, clean up, `$connection->
beginTransaction()`) rather than fighting it — and cleans up this test's own
`setUp()` rows too, since the commit flushes past those as well, not just
what the closure inserts. `Schema::disableForeignKeyConstraints()`, used
elsewhere in this suite, does not solve this: it compiles to the same pragma,
so it is a silent no-op under the same wrap, and every existing test using it
happens not to need it (nothing it inserts actually violates an FK).

## Delivery timing (`changes_queued_peak`)

`sync_health_daily.changes_queued_peak` is a **gauge, not a counter**: the
deepest backlog any device of the store reported that day, raised by
`SyncFailureRecorder::recordQueuePeak()` from the queue-state report. Summing a
device's queue depth across every push of a day would count the same waiting
edit once per push, which is why it is not folded into `tally()`'s increments.
It sits beside `changes_accepted` so accepted-versus-queued reads as a ratio
rather than two unrelated numbers. A historical row reads 0, which means "not
measured", not "no backlog".

`device_queue_reports.oldest_queued_seconds` and `delivered_ages` are both
nullable with no backfill, and `DeviceQueueReportService::deliveredAges()`
returns `null` rather than a zeroed histogram for a bundle that reports none —
"not reported" must never render as "every edit arrived instantly".

## Sync timing log (`sync.timing`)

`LogSyncTiming` (alias `sync_timing`) is the outermost middleware on `app/sync/*`, ahead of `subscription` and `throttle:sync`, so it also sees a 429 or a 5xx. It writes one `sync.timing` line to the Laravel log (`storage/logs/laravel-YYYY-MM-DD.log` with the recommended `LOG_STACK=daily`). Responses with status 400 or above and responses slower than `SYNC_TIMING_SLOW_MS` (default 1500) log at **`warning`**, so they survive the recommended production `LOG_LEVEL=warning`. One in `SYNC_TIMING_SAMPLE_ONE_IN` (default 20, `0` turns sampling off) of the rest logs at `info`, so a healthy store has a baseline to compare against; that baseline only appears with `LOG_LEVEL=info` (or lower), and it adds roughly one line per 20 sync requests.

Fields: `operation` (the controller method: `push`, `pull`, `counts`, `peerFreshness`, `reconcileQuantities`), `status`, `duration_ms`, `store_id`, `device_id`, `app_version`, `user_id`, `response_bytes`, `changes_sent` (push, a count only), `rows` and `tables` (pull: `{table: {ms, rows}}`, measured around each table's query, scope and row mapping), `rate_limit_remaining` and `retry_after`. No request body and no row data is logged.

The `sync` rate limiter is **300 requests a minute per user** (`AppServiceProvider`), not 60. The `60` in the comment in `client/lib/db/sync-engine/push.ts` refers to the unrelated `throttle:60,1` group in `routes/api.php`. A 429 on a sync route therefore needs about five devices on one login each sending every second, which the 1.1-second push pacing does not reach; confirm from `status: 429` lines before blaming the limiter.

What the log does not show: time in the network or on the device. `duration_ms` is server time only; compare it with the client-side gap in Sentry breadcrumbs (`fetch` entries carry timestamps, not durations). A client-side round-trip figure is a follow-up: add it to the existing `queue_state` report body rather than a new request header, because a new header needs the CORS allowed-headers list checked first.

Reading it for a slow store:

1. `grep 'sync.timing' storage/logs/laravel-*.log | grep <store_id>`.
2. Slow `pull` lines: the table with the largest `ms` in `tables` is the query to `EXPLAIN`; a large `rows` with a small `ms` means the cost is page size, not the query.
3. Slow `push` lines with a small `changes_sent` point at write-side work (`PushRowWriter`, the guards); compare `duration_ms` per change between stores.
4. `status` 429 with `retry_after` is the limiter; 5xx with a small `duration_ms` is a failure before the controller, a large one is a timeout.
5. The same `device_id` slow on every line while other devices on the store are fast is a device or network problem, not the server.

For request durations with database spans in Sentry, set `SENTRY_TRACES_SAMPLE_RATE` (currently unset, so tracing is off); it costs quota, so start at `0.05`.

## Remote device report (`send_device_report`)

`SyncCommandService::ACTIONS` gains `send_device_report`, and
`DEVICE_WIDE_ACTIONS` marks it as acting on the device rather than one queued
row — so `table_name`/`record_id` are nulled on issue. Carrying them would
imply a row scope the action does not have.

Issuing stays `role:super_admin` (`/stores/{id}/sync-commands`). The device
delivers over its own outbound channels (the public `/support` endpoint and
Sentry), never through the sync queue — the queue is often the thing that is
stuck, which is why the command exists.

`pendingFor()` also sends `issued_by`, so the device's own audit row names the
admin who asked rather than whoever is signed in at the till.

The limitation: commands ride the **push response**
(`exchangeSyncCommands`), so a device whose rows fail individually still
receives them, but one whose push request fails outright does not. See
`client/AGENTS.md` for the device half.

**What the report carries about batch costs** (added 2026-10-15, to diagnose
two tills that agree on quantity and disagree on stock value): the sync-state
section now prints each table's `rewind_count` and the baseline it was rewound
to; "Batch edits the server refused" lists this device's last 50
`stock_batches` conflicts **including the resolved ones**, because a sale on
the same batch marks a dropped cost edit resolved within seconds without the
cost ever landing (A-268); and "Batch costs on this device" lists up to 100
batches — every one the pull cannot reach (`_synced = 0` or a pending
`_sync_queue` row, flagged `SHIELDED`) plus the highest-value rows — with the
`SELECT` to compare them against the server. A device `_version` *behind* the
server's on a `SHIELDED` row with a different cost is the known shape; equal
versions with different costs would be new. It is read-only, batch ids and
costs only — no product names, no customer data.

**The 60,000-character cap, at both ends (2026-10-18, `docs/FIXED_BUGS.md`
A-276).** `feedback.content` is a MySQL `TEXT` column — 65,535 **bytes**. An
oversized body does not get stored short; MySQL strict mode raises and the
whole report is lost with a **500**, on exactly the till that had the most to
say. So:

- `FeedbackController::MAX_MESSAGE_CHARS = 60_000` is a `max` on the validator,
  making an oversized submission a clean 422. Keep it in step with the client.
- `MAX_REPORT_CHARS` in `client/components/settings/diagnostics/diagnostics-report.ts`
  is the same number, and `fitToTicket()` reserves room for its own
  `[truncated: N characters omitted]` marker so the result never exceeds the
  cap it enforces. Truncation keeps the head (identity, clock, queue summary)
  and sacrifices the tail.
- **The cap counts characters; the column counts bytes.** 60,000 characters
  plus the ~530-character `Name:`/`Subject:` prefix fits only while the content
  is predominantly ASCII, which it is. The complete fix is `MEDIUMTEXT` on that
  column, deliberately not taken — a production schema change on shared hosting
  for a margin nothing has approached.
- **The report is already structurally bounded** — every list behind it is
  `LIMIT`ed in SQL and several are sliced again in `buildReport()`. Real reports
  run 15–25 KB, so the cap is insurance, not a routine event. Do not reorder
  the report's sections for the truncation's sake without first checking that
  it can actually fire.
- `/support` is on the `public-write` throttle (5/min per IP,
  `AppServiceProvider`). The client turns a 429 into "Too many reports sent
  just now. Download it instead, or wait a minute." — the download route is the
  intended fallback and works offline.

## On-till admin inspection: why the credential is not a Sanctum token

An admin standing at a store's own till signs in with their email plus a
12-digit **till access code** (`admin_till_codes`) and gets a read-only
inspection session (`admin_till_sessions`). Full design in
`docs/superpowers/specs/2026-10-09-on-till-admin-inspection-design.md`.

`POST /api/v1/app/admin-till-session` returns an **opaque session id**, never a
token. That is deliberate and must not be "simplified" back to Sanctum:

- `AdminStoreController::restoreSession()` and `AuthHandoffController`
  resolve a token from the request **body** and act on its owner. Until
  A-199 (fixed 2026-10-23) neither checked its abilities, so any
  narrowly-scoped Sanctum token read off a till would have laundered into a
  durable full superadmin session. They now go through `FullAccessToken::find()`
  (see "Body-token endpoints" under the admin auth section), but a narrow
  Sanctum token is still a general bearer on every `auth:sanctum` route
  (A-315), so the till credential staying out of Sanctum is still what keeps
  it narrow.
- An opaque id is not a `PersonalAccessToken`, so `findToken()` never resolves
  it and both laundering paths are dead by construction.
- It is also less code: no `ability` middleware alias (which is **not**
  registered in `bootstrap/app.php`), no global ability-reject middleware, no
  Authorization override on the exit call, and the audit log gets its duration
  free from `ended_at - started_at`.
- **Code expiration (A-208):** a code lives 90 days (`AdminTillCode::LIFETIME_DAYS`,
  aliased as `AdminTillSessionService::CODE_LIFETIME_DAYS`). New rows get an
  explicit `expires_at`. A row with `expires_at = NULL` (issued before
  `2026_11_17_000002_add_expires_at_to_admin_till_codes` ran) is treated as
  expiring `LIFETIME_DAYS` after its `created_at`, computed on read, not
  backfilled: `scopeActive()` applies it and `effectiveExpiresAt()` is what
  `mine`, `issue` and `revealAll` report. It was chosen over "null never
  expires" (which left every pre-migration code a permanent credential) and over
  a backfill command (a write someone has to remember to run). Nobody was locked
  out by it: the first codes date from 2026-10-09, so the oldest legacy code dies
  around 2027-01-07, and an admin reissues one from the panel. **Retirable when**
  every host has run that migration and `LIFETIME_DAYS` have passed since, at
  which point every null row is already expired by this rule and the null branch
  can go.
- **The column may not exist yet.** `scopeActive()` probes
  `AdminTillCode::hasExpiresAtColumn()` and falls back to the same
  `created_at` rule when the migration has not run; `mine()` no longer names
  columns. See "A column a release adds" below for the rule and its retirement
  condition. The scope's probe is uncached (one INFORMATION_SCHEMA round trip per
  till-code query; these are rare admin calls), because a static cache leaks
  across tests that drop the column. `AdminTillCodeExpiryCompatTest` forces the
  missing column and asserts no SQL names it: SQLite reads an unknown
  double-quoted identifier as a string literal, so only that assertion catches a
  regression that would 500 on MySQL.

**Writing a test for an admin-permissioned route: three things are required**,
and each one fails silently on its own.

- `role_id`, not just the `role` string. `User::hasPermission()` resolves only
  through the `userRole` (`role_id`) relation or a direct grant; the `role`
  column satisfies `hasRole()` but confers **no permissions**. A test that
  grants a role via the string column alone 403s on any `permission:` route.
- `role_id` is **not in `User::$fillable`**, so `User::create(['role_id' => ...])`
  drops it without complaint. Use `forceFill([...])->save()`. Existing tests
  that pass `role_id` to `create()` are really being authorised by the string
  column — the pivot there is decorative.
- `'is_active' => true` explicitly. The column defaults to true in the
  migration but does not come out that way through `User::create()`, and the
  `account_status` middleware answers `403 ACCOUNT_SUSPENDED` rather than
  anything that names the cause.
- Routes under `permission:manage_platform` also need
  `$this->seed(RolesAndPermissionsSeeder::class)`, because that grant is
  seeded, not migrated.

**Both routes are public and throttled.** `end` is unauthenticated on purpose:
the opaque id is the proof, ending a session can only ever reduce access, and
it always returns 200 so a replayed or unknown id reveals nothing.

**Uniform rejection.** Every failure returns exactly
`401 {"error": "Wrong password."}` — wrong code, unknown email, non-admin,
revoked code, missing or malformed field. The controller deliberately does
**not** use `$request->validate()`, because a 422 on an over-long code is
itself a signal, and it uses `is_string()` rather than a `(string)` cast so an
array input cannot raise a 500. `verify()` always performs exactly
`EQUALIZED_CHECKS` (3) bcrypt comparisons against a dummy hash built at the
app's own cost, so response time never separates "no such admin" from "wrong
code".

**Three active codes is the maximum**, enforced at both issue paths, precisely
because `EQUALIZED_CHECKS` bounds how many `verify()` will ever test — a fourth
code would silently never work. The refusal is returned as **`message`** (with
`error` kept beside it for any older bundle), because that is the key
`web/lib/api/base-client.ts`'s interceptor promotes onto the thrown error —
returning it only under `error` is how the cap became an unexplained
do-nothing button in the panel (A-207).

### Till codes are recoverable by a super_admin, on purpose

`admin_till_codes.code_encrypted` holds `Crypt::encryptString($code)` beside
the bcrypt `code_hash`, and `GET /api/v1/admin/till-codes/all`
(`role:super_admin`, audited) returns every active code in clear. This
**deliberately weakens** the original design's "hashed at rest, never
recoverable, only reissued" property, at the founder's explicit request, for an
operational reason he has not shared. Do not "fix" it back into a hash-only
store without asking him first.

What it costs and what still holds:

- **A database dump alone still yields no working code.** Decryption needs
  `APP_KEY`, which lives in `.env`, not in MySQL. The exposure added is
  specifically "`APP_KEY` *and* the DB together", which is also already enough
  to forge sessions, so it does not create a new worst case — it widens an
  existing one to cover till codes.
- **Verification is unchanged.** `verify()` still compares against
  `code_hash`, never the encrypted copy, so the equalised-timing property and
  the constant number of bcrypt checks are untouched.
- **Only `super_admin`, only server-side.** The gate is route middleware
  (`role:super_admin`), not a controller guard clause, and the panel hides the
  card rather than disabling it (`web/AGENTS.md`).
- **Every reveal is audited**: one `ActivityLog` row per call, action
  `admin_till_codes_viewed`, with the viewer's `user_id` and the `code_ids` /
  `admin_ids` shown. The panel fetches only when the super_admin clicks
  Reveal (`staleTime: 0`, `gcTime: 0`), so the log reflects intent rather than
  page loads.
- **Active codes only, capped at `REVEAL_LIMIT` (50).** A revoked code cannot
  authenticate anything, so listing it would be noise with a disclosure cost.
- **Backward compatibility (§11).** `code_encrypted` is nullable and additive;
  rows issued before this change keep working (they still verify by hash) and
  simply report `code: null`, rendered as "Unavailable". Nothing is backfilled,
  because the plaintext genuinely no longer exists. **The null branch can go
  once every pre-2026-10-10 code has been rotated or revoked** — i.e. when
  `SELECT COUNT(*) FROM admin_till_codes WHERE revoked_at IS NULL AND
  code_encrypted IS NULL` is 0.
- **A safer alternative, not taken:** reveal-on-demand with a re-entered
  super_admin password and a short-lived one-time view, or simply letting a
  super_admin *rotate* another admin's code (which needs no recoverable
  storage at all, and covers "an admin lost their code"). Recorded here
  because the founder asked for direct visibility explicitly.

**`scopeLive()` matches on `ended_at` only**, not `expires_at > now()`. A
session that hit the 4-hour cap must still be closable or its audit duration
is lost.

The session authorises nothing on the server: after `create`, the only request
carrying the id is `end`. Nothing heavier should be hung off it without first
giving the server a way to verify it on every call.

## Sync commands: acting on a device (stuck-data Phase 4)

`SyncCommandService` is the only thing in the system that lets an operator act
on a customer's device. The guards are the feature, not decoration.

- **A closed vocabulary**: `retry`, `send_payload`, `abandon`. Dispatch is a
  `match`/`switch` on both sides; an unrecognised action is refused, never
  dispatched. Commands touch `_sync_queue` and nothing else — a compromised
  admin panel must not become a way to edit or destroy store data.
- **`abandon` is governed by an ALLOWLIST** (`feedback`, `audit_logs`), not a
  denylist. A business record exists only on the device that made it, so
  discarding a queued sale or stock movement permanently loses revenue data
  or falsifies stock. A table added later therefore defaults to "cannot
  abandon" rather than silently becoming discardable. **Enforced in three
  places** — the server refuses to issue it, the client refuses to apply it,
  and the UI does not render the control — because a client must never rely
  on a server check it cannot see.
- **super_admin only, never delegatable**, and every issue writes a
  `SYNC_COMMAND_ISSUED` activity log.
- **Handed out once.** `pendingFor()` marks commands `sent` as it returns
  them, so a device that syncs twice before acting cannot apply one twice.
  Outcomes are scoped to the reporting device: one device cannot close
  another's command.
- **Eventually consistent by construction.** Commands ride on the push
  response and apply on the device's next sync — which, for a store whose
  plan disables sync, may be never. The UI must distinguish *queued* from
  *applied* or operators will fire the same command repeatedly.
- **Applying a command can never roll back a push.** It runs outside the
  batch transaction and its results are reported on the following request.

## Device queue reports (stuck-data Phase 3)

`DeviceQueueReportService`. `_sync_queue` is client-only — the server has
never seen a stuck row, which is what being stuck means — so devices report
their own queue on each push: depth, and the rows past the retry ceiling.

- **Metadata only, never payloads.** Table, record id, attempt count, reason.
- **The raw `last_error` is never stored.** It embeds the failing SQL and its
  bindings — customer names, amounts — so the server canonicalises it to a
  known slug and keeps only that, exactly as `SyncFailureRecorder` does.
  The client sends it un-canonicalised because it has no reason catalogue;
  the storage boundary is where that is enforced.
- **The list is capped at 50 per device, but `stuck_count` carries the true
  total** (A-517): bundles since 2026-12-25 send `stuck_count` from a
  `COUNT(*)` over the whole queue and the server stores
  `max(count(items), stuck_count)`, so `truncated` means "showing 50 of M".
  Older bundles send no count and stay capped at 50; the admin shows "50 or
  more" at exactly 50. The reported count is clamped to 0..1,000,000 so a
  bad value cannot fail the upsert. A cap must never be able to understate the
  problem.
- **Recording can never fail a sync** — wrapped and logged, like the stock
  fingerprint.
- **Stuck items on `sync-devices` carry `first_refused_at` and `operation`**
  from one query over this store's `sync_failures` grouped by
  `table_name, record_id, operation` (index `(store_id, record_id)`); the
  earliest group wins, ties broken by operation name, so `operation` is the
  operation of the first recorded refusal. Both are null when the
  change never drew a recorded refusal (a network failure, or refusals older
  than the `sync_failures` prune window).
- **Silence is not health.** `forStore()` returns `measured: false` for a
  store no device has reported for, and the panel says nothing can be
  concluded rather than "nothing is stuck".

## Health Sync is off, and peer sync freshness (A-213/A-214/A-211, 2026-10-10)

`POST /app/sync/reconcile-quantities` is the one path that ever accepted a
**device-reported** `stock_batches.quantity` as truth, writing the signed
difference as a `sync_reconciliation` movement. On 2026-10-10 one run from a
half-rebuilt till removed 13,104 real units from a live store.

- **It now refuses every caller with 410** and
  `SyncController::HEALTH_SYNC_DISABLED_MESSAGE`, gated on
  `config/dumos.php`'s `health_sync_enabled`: hard `false`, **no env
  override**, flipped on only by `SyncReconcileQuantitiesTest` so the
  behaviour stays specified and its regressions stay covered. Do not add an
  env knob, and do not re-enable it in production — the retirement path is the
  derived-quantity spec's `opening_quantity` work, which dissolves the A-148
  class this endpoint was the only repair for. `health_sync_is_off_by_default`
  reads the shipped config file to make a quiet flip fail CI.
- **The refusal must stay visible.** The client surfaces the message verbatim
  (`docs/FIXED_BUGS.md` A-207 is what a silent refusal costs).
- **Every sync call now carries `X-App-Version` and `X-Build-Sha`.** They are
  self-asserted, like `X-Device-Id`, and are for attribution only — but they
  are the only way to tell which bundle is talking, which A-214 needed and did
  not have. The reconciliation activity log records `device_id`,
  `device_label` and `app_version` for the same reason.
- **`GET /app/sync/peer-freshness`** answers "which OTHER devices in my store
  are behind?" for a till about to take a stock count (A-211), from
  `user_devices.last_synced_at` via `PeerSyncFreshnessService`. Scoped exactly
  like a push (`resolvePushStoreId()`), the calling `X-Device-Id` excluded,
  newest row per device (`user_devices` is unique per *user*+device, so one
  till has one row per staff member), never-synced reported with a null age.
  `STALE_AFTER_MINUTES` is 60 and must stay equal to the client's
  `COUNT_STALE_AFTER_MINUTES` — see `client/AGENTS.md`, "Counting on a device
  that is behind sync". It is a warning the client renders, never a block.
- **`PRESUMED_RETIRED_AFTER_DAYS` (7) is what makes that warning mean
  anything (A-220).** `user_devices` has no deactivation, retirement or
  `is_active` column — rows are only ever created or touched — so a phone
  replaced three months ago keeps its frozen `last_synced_at` and reported as
  a stale peer for ever. One owner has 12 registered devices, most of them
  phones and laptops that will never sell anything, and
  `shouldWarn = isLocalStale || stalePeers.length > 0` gates the count's
  submit button: the banner and its "Submit anyway" checkbox appeared on
  every count on every till, permanently, and a guard everyone reflex-clicks
  is not a guard. A device whose last sign of life (`last_synced_at`, falling
  back to `created_at` for a row that has never synced) is older than the
  cutoff is now rejected before the staleness filter.
- **Why 7 days, and why a cutoff rather than real retirement.** The warning's
  only actionable response is "go and sync that till", so the cutoff should be
  the longest absence a till still in service could plausibly have: a weekend
  plus a public holiday, or a till switched off for someone's week of leave.
  Below that (a day or two) a store that closed for a long weekend would stop
  being warned about a till genuinely holding Saturday's unsynced sales, which
  is the miss that costs stock; above it the nag comes back. Any device absent
  a full week is either retired or so far behind that re-syncing it is a
  separate problem from today's count. Real retirement (an `is_active` column,
  or an owner-facing "this device is gone" action in the admin panel's device
  list) is the better answer and is **deliberately not** built here: it needs
  UI, and the cutoff removes the false warnings today without one.

## Device stock fingerprints (stuck-data Phase 1)

`StockDivergenceService` answers "which devices disagree with the cloud about
stock, and by how much" without anyone counting shelves — the question A-173
and A-176 raised and nothing could answer.

- **A fingerprint, not an upload.** Each push carries
  `stock_fingerprint: {batch_count, quantity_sum, value_sum}` for the active
  store, where `value_sum` is stock valued at cost. The server computes the
  same numbers from its own rows and stores **both sides** in
  `device_stock_reports`, keyed `(store_id, device_id)`. `device_value_sum` and
  `server_value_sum` are **nullable**: a client older than 2026-10-12 sends no
  `value_sum`, and the panel shows "value not reported" rather than zero.
  **Retire that shim** once no store's panel has shown a "value not reported"
  row for 30 days: make the client field required, drop the `isset` in
  `StockDivergenceService::record()` and the null branch in the web panel. Note
  the fingerprint's value uses `Product::withTrashed()`, so it counts a
  discontinued product's remaining batches, while the store-detail page's Total
  Stock Value tile (`AdminStoreOperationalMetricsService::stockValueRaw()`)
  does not — the panel says so on screen. Value is reported for information and
  never decides `diverged`, because `cost_price` can differ between a device
  and the server without the stock itself disagreeing. **Deploy order matters:**
  run the migration before the server code, or `updateOrCreate` fails on the
  unknown column and no fingerprint is recorded at all until it is applied.
  Sending
  every batch quantity on every sync was the obvious design and is far too
  much data.
- **Both sides are snapshotted at write time**, never recomputed on read, so a
  stored comparison cannot change meaning later.
- **A matching fingerprint is evidence of agreement; a differing one is proof
  of disagreement.** It cannot say *which* batch differs — that needs the
  per-device queue/payload work in later phases.
- **Recording can never fail a sync.** The call is wrapped and logged; a
  reporting problem must not cost a store its push.
- **Unmeasured is not agreement.** `forStore()` returns `measured: false` for a
  store no device has reported for, and the UI says "agreement is unknown"
  rather than implying everything is fine. This is the single place this
  feature would most easily break Phase 1's rule.
- Gated on `view_platform_health` — operational, not commercial.
- **Two devices can show different `cloud` totals, and that is correct, not a
  scoping bug.** Because both sides are snapshotted at the reporting device's
  own report time, a device that last reported three days ago is compared
  against the cloud total *as it stood three days ago*. The panel says so in
  so many words, and each row carries its report date **and time** — without
  the time, two rows from the same day read as one measurement.
- **`device_label` is joined on, never stored in the report.** Both
  `forStore()` payloads resolve `user_devices.device_label` (the
  `X-Device-Label` the client sends, e.g. "Chrome on Windows") through
  `Concerns\ResolvesDeviceLabels`, scoped to the store, so a `DRX-…` id is
  never shown alone. Several `user_devices` rows can exist for one device
  (the table is `unique(user_id, device_id)`, one row per user), so the
  lookup orders by `updated_at` ascending and lets the last write win —
  `tests/Feature/Admin/StockDivergenceReportTest.php`'s
  `the_most_recently_updated_row_supplies_a_shared_devices_label` fails if
  that order is flipped. A multi-store owner's device carries whichever
  `store_id` it last synced under, so the *other* store's panels read
  "Unnamed device"; that is cosmetic and nothing branches on it. Labels are best-effort UA sniffing and nullable; the UI
  falls back to "Unnamed device" and nothing downstream may branch on them.
  The same trait serves every other surface that prints a device id: the
  scalar `Device ID` fields on the store detail page (`sync.device_label`,
  `operational_metrics.device_label`), both fleet lists in `AdminStoreService`
  (one `deviceLabelsForStores()` query per page, not one per row), and the
  activity-log prose written by `AdminTillSessionService` and
  `SyncCommandService`, which print `DRX-X (Chrome on Windows)` and also store
  `device_label` in `properties`, both from a single resolve.
  Those descriptions are resolved at **write** time, so historical rows keep
  whatever they were written with — an audit log is immutable and backfilling
  its prose would be worse than a bare id.

- **Both sides count a batch through its product's store** (A-246,
  2026-10-25). The server always has
  (`stock_batches.product_id IN products of the store`, trashed included); the
  client used to count `stock_batches.store_id`, a column never backfilled
  server-side, so a device whose own batch and product rows disagreed about
  the store showed a gap no sync could clear. Since A-246 the client joins
  `products` the same way. Both sides still differ wherever the device's copy
  of `products.store_id` is stale: a product that left the store's scope stays
  on the device (A-291; store `571582a9`'s 2026-10-12 `+18` is that, real stock
  on those devices, cleared by `sync:repair-product-store-stamps`), and
  `sync:backfill-store-ids` does not move `updated_at`, so its attributions
  never reach devices. A bundle older than A-246 still reports the old
  predicate.

**Client side:** `client/lib/db/sync-engine/stock-fingerprint.ts`. Note that
`stock_batches.store_id` and `products.store_id` exist only because
`runSchemaMigrations()` adds them to every `STORE_SCOPED_TABLES` entry — they
are NOT in `SCHEMA_SQL`, so a test that seeds from `SCHEMA_SQL` alone must add
the columns or the query silently returns nothing.

## What may be delegated, and what must never be

`role:super_admin` on a route means "no role configuration can ever reach
this". That is a strong statement and it was being used for everything,
including read-only screens, which made "let an operator see more without
letting them do more" impossible to express in the roles UI.

Since 2026-10-07 the read-only platform surfaces are permissions instead:

- `view_platform_health` — `/admin/health`, `/admin/errors`, `/admin/sync/*`
- `view_platform_revenue` — `/admin/trends`, `/admin/marketing/revenue`,
  `/admin/stores/{id}/billing-history`
- `view_subscriptions` — `/admin/subscriptions/*`

All three are in `User::DELEGATABLE_PERMISSIONS`, so a custom role can hold
them and `AdminRoleService` can grant them.

**What stays `role:super_admin`, and why it must:**

- **Anything that can grant a permission** — `/admin/roles*`,
  `/admin/users/{id}/permissions`, `/admin/users/{id}/permission-overrides`.
  A delegated admin who can edit roles can grant themselves every other
  permission, so delegating these delegates everything. This is the one rule
  here that is not a judgement call, and
  `AdminDelegatablePlatformViewsTest::test_role_and_permission_editing_cannot_be_delegated`
  fails loudly if it is ever relaxed.
- **Destructive or platform-wide actions** — the migration runner, store
  purge/restore, global product catalog edits, system config, referral
  credit adjustments, outbound mail.

The principle: **restrict what an operator can DO, not what they can SEE** —
except where seeing is itself the risk (money and customer data), which is
why revenue is its own permission rather than folded into
`view_platform_data`.

## Who may see whose activity

`AdminActivityService` and `AdminActivityFeedSources` both hide
**super-admin actions from everyone below super_admin**. Role changes,
subscription overrides and migrations are privileged operational detail, not
peer accountability.

Operators still see their whole peer group — another platform_admin's and
every agent's actions, plus all store-level activity. An own-actions-only
view was considered and rejected: the value of an audit log is noticing what
somebody *else* did, and a log that only reflects you back cannot do that.

The filter **fails closed** for an unauthenticated or direct service call, so
a test that exercises the `role` parameter has to `actingAs()` a super admin
or it will silently assert against a filtered set.

`getActivityLogs(?store_id=X)` (the store page's Raw log) matches the row's
own `activity_logs.store_id`; a row with no `store_id` (written before rows
carried one) falls back to the actor's store or owned stores. Matching only by
the actor hid admin rows on the store and mixed an owner's branches (A-518).

## Store Activity tab: one event per sale

`GET /admin/stores/{id}/activity?kind=all|sales|stock|people&cursor=`
(`permission:view_platform_data`, `AdminStoreActivityController` →
`App\Services\Admin\StoreActivity\StoreActivityFeed`, wording in
`StoreActivityEvents`, name/total/supplier lookups in `StoreActivityLookups`).
Admin-only: it reads `visibleToCurrentOperator()` but **not**
`withoutAdminOnlyActions`, so DEC-058 rows show here with plain titles and stay
off every store-facing read. Covered by `AdminStoreActivityTest`,
`AdminStoreActivityWordingTest` and `AdminStoreActivityBudgetTest`.

- **Rows as the push stores them.** `PushPayloadNormalizer` moves a till
  row's `table_name`/`record_id`/`details` into `properties`, so every filter
  reads `properties->table_name`; `details` is a JSON string from the client
  (an array is accepted too). Never select the whole `properties` for
  candidate rows: a sale row carries the full sale JSON. `details` is loaded
  by id only for delivery and product-edit groups.
- **Candidates (SQL).** Hidden: `CLIENT_API_ERROR`, `LOGOUT`. A named action
  is always kept. A generic `INSERT/UPDATE/DELETE/HARD_DELETE` is dropped when
  its table is in `StoreActivityEvents::CHILD_TABLES` (sale_items,
  sale_item_batches, sale_services, stock_movements, stock_batches,
  loyalty_transactions, purchase_order_items, return_items, return_services),
  or when it has a
  `correlation_id` and is not an `INSERT` on `sales` or `stock_audits`. Add a
  table to the child list deliberately: its uncorrelated rows (a manual batch
  insert) vanish from this view and stay only in the Raw log.
- **Anchors.** One sale = one `INSERT` on `sales` (exact for pre-2026-09-23
  clients without a correlation id too). A stock count = its `stock_audits`
  rows (only changed products are written, so the title says "N products
  changed"), grouped by correlation id or, without one, by actor. A delivery
  = `RECEIVE_PO` with `details.total_items` and the supplier through
  `purchase_orders.supplier_id`. `UPDATE products` runs read "N prices
  changed" when every row's details has `selling_price`. A stock count's
  uncorrelated `UPDATE products` (counted selling price) is not absorbed and
  shows as its own line. A return writes no correlation id: its `SALE_RETURN`
  row is the anchor, and the generic `UPDATE` rows on `sales`, `customers`,
  `prescriptions` and `prescription_items` beside it by the same actor fold
  into the return (`RETURN_FOLLOW_UPS`); a group of those with no
  `SALE_RETURN` is settled to "N other changes" when it closes, and leaves a
  Sales filter. A staff group holding `PIN_CHANGED` plus only the actor's own
  `UPDATE users` row (`updateUserPin`) reads "PIN changed", counting the
  `PIN_CHANGED` rows.
- **Fold.** Newest first by `(created_at, id)`; a row joins the open group
  when it has the same key on the same **store-local** day (`stores.timezone`
  through Carbon, never SQL date functions). Sales merge across cashiers (O1,
  per-cashier counts, top 3 then "+N more"); anything between two sales
  starts a new line. The kind filter runs before folding, so under Sales a
  sign-in no longer splits a run.
- **Pages.** Each step reads a window of 1,000 raw rows of the store in
  `(store_id, created_at)` index order (`id`, `created_at` only), then the
  candidate filters, visibility and the JSON reads run on those ids alone, so
  the rows examined per page are bounded, not just the candidates. The page
  stops once a 51st group starts (`next_cursor` = the oldest row of group
  50, so a group never spans two pages, `truncated: false`), at the end
  (`next_cursor: null`), or when the read budget runs out: 10,000 raw rows,
  or 2,000 while the index migration has not run (each window then
  filesorts). A budget stop returns `truncated: true` and `next_cursor` = the
  last row read; a run longer than the budget continues as a second line,
  and a filtered page can then hold no events at all. Only then is `days`
  empty with a cursor: the web should offer Show older (or fetch on) rather
  than "Nothing recorded yet". An unreadable cursor reads the first page. A
  day can span two pages; the web merges by `date`.
- **Money.** `total`/`total_raw` (sum of the group's non-deleted sales,
  `CurrencyTotals::format($store->currency)`) only for super_admin; the keys
  are absent otherwise. A voided sale is counted and named ("1 voided").
- **Times.** `start_time`/`end_time` are store-local 24-hour `HH:mm`
  (server-formatted times), `first_at`/`last_at` ISO instants. `created_at` is
  device time: a till with a wrong clock files rows on the wrong day, and rows
  synced late appear only on refresh. A store still on `UTC` groups days at
  UTC midnight.
- **Index.** Migration `2026_12_25_000002` adds `(store_id, created_at)` to
  `activity_logs` (InnoDB appends the PK, so the keyset is covered). The feed
  checks for it once per request (`Schema::hasIndex`) only to pick the
  smaller read budget; nothing else depends on it. Deploys don't run
  migrations, so apply it before the web tab ships (ACT-047). Still owed: a
  timing on a copy of a large store (plan §6), for the window reads and the
  `visibleToCurrentOperator` `NOT EXISTS` that non-super callers pay per
  candidate.
- **Retirement.** `recent_activity` stays on `GET /admin/stores/{id}` for one
  release so old admin bundles still render; drop it once the web Activity
  tab reads this endpoint everywhere. It orders by `created_at, id` desc:
  with the new index, rows sharing a second otherwise came back oldest
  first.

## Trends: what the schema can and cannot support (Phase 4)

`AdminTrendsService` + `AdminChurnTrendService` + `App\Support\TimeSeries`.

- **MRR is not derivable and must not be invented.** `subscriptions` has
  `plan_name`, `start_date`, `end_date`, `status`, `is_trial` — **no amount, no
  billing cycle**. Billing cycle exists only inside
  `payment_transactions.metadata` for manually activated plans, and nothing
  records auto-renewal. Cash collected (successful `payment_transactions`, per
  currency) is what the data supports. Adding `billing_cycle`/`amount` to
  `subscriptions` is a deliberate cross-repo project with an incomplete
  backfill, not a side effect of a charts change.
- **Historical buckets are immutable.** Store signups uses `withTrashed()` on
  purpose: counting the *event*, not the current population. A past bucket that
  shrinks when a row is soft-deleted makes the chart rewrite its own history.
  `AdminTrendsTest::test_a_soft_deleted_store_still_counts_in_the_month_it_signed_up`
  is the guard; confirmed RED against the `withoutTrashed()` version.
- **Window boundaries come from PHP, bucket labels from the row.** §7 applies:
  `TimeSeries` generates the range with `now()`, never MySQL's clock. Formatting
  a stored column is fine; letting the DB decide "now" is not.
- **Zero-fill is not cosmetic.** A `GROUP BY` omits empty months, which makes a
  line jump the gap as though it never existed. `TimeSeries::fill()` fills every
  bucket, and a filled zero is a measurement — distinct from a series that could
  not be computed.
- **Churn lives in its own service** because it is the only series that cannot
  be answered in SQL: grace resolves in PHP through
  `SubscriptionService::subscriptionState()`, the single definition this repo
  gates live traffic on. It carries Phase 3's `CANDIDATE_LIMIT` and a per-owner
  memo; without the memo, 40 owners with 3 lapsed subscriptions each cost 368
  queries, and `AdminTrendsTest`'s budget test holds that line.

## Subscription lifecycle: one resolver, and it is not the `status` column

`SubscriptionService::subscriptionState(User $owner)` returns `trialing`,
`active`, `in_grace`, `lapsed` or `none`, and is the **only** definition of an
account's lifecycle state. It is built *on top of*
`resolveEffectiveSubscription()` — the same method `CheckSubscription`,
`hasFeature()`, `checkLimit()` and `enforceStaffLimits()` gate
live traffic on — so the admin panel and the application can never disagree
about who is subscribed. `SyncGate::validateSync()` also uses `resolveEffectiveSubscription()`, exempts initial device sync (`setup=1` / empty `last_synced`) from the interval throttle once `cloud_sync` is allowed, and sync routes use dedicated `throttle:sync` (`300/min`) instead of the general `60/min` API limit.

- **Trials get no grace.** The grace branch of `resolveEffectiveSubscription()`
  filters `is_trial = false`, so an ended trial resolves to `free` (no
  `cloud_sync`) the instant `end_date` passes. `subscriptions:expire` closes
  trial rows at `end_date` rather than after grace, and
  `subscriptions:remind` also reads `expired` trial rows so the trial-ended
  email still goes out after the 02:00 expire run. `trialsEnding()` accepts
  only `trialing`; an ended trial shows under `lapsed`. Default
  `grace_period_days` is 1 (the stored `subscription_plans` row overrides it).
- **`SubscriptionStateMatrixTest` pins every surface to one answer.** For live
  paid, live trial, paid in grace, paid past grace, ended trial, never
  subscribed, and an expired row beside a current one, it checks the resolver,
  `subscriptionState()`, `hasFeature('cloud_sync')`, `SyncGate`, the admin store
  card's `status`, the three worklists and `subscriptions:remind` together. Add
  a row there when a new state or surface appears. The admin card shows
  `expired` for an `active` row past `end_date` that the resolver no longer
  picks, so it does not wait for the 02:00 expire run (A-466).
- **Never re-derive the grace window.** `subscriptionState()` reads `end_date`
  only to *classify* the row `resolveEffectiveSubscription()` already chose. If
  that method's grace logic changes, this follows automatically. A second source
  of truth for grace is how this subsystem has already gone wrong twice.
- **Never decide liveness from `subscriptions.status`.** See the section below:
  nothing wrote `expired` until `subscriptions:expire` existed, and
  `grace_period` has never been written at all.
- **Lifecycle state is a property of an owner, not a subscription row.** An
  owner holding an expired subscription *and* a current one is not lapsed.
  `AdminSubscriptionLifecycleService`'s four worklists all resolve to distinct
  owners; counting rows is what made the Overview report 7 active subscriptions
  for a single account.
- **`lapsed` and `none` are deliberately distinct.** Never-subscribed is a sales
  problem, lapsed is a retention problem, and one combined bucket is a list
  nobody can act on.
- **Grace is deliberately not expressed in SQL.** Each worklist narrows with a
  query (a `whereBetween` on `end_date`, a `whereIn` on payment status) and then
  filters the candidates through `subscriptionState()`. Narrowing first keeps the
  in-PHP pass bounded; expressing grace in SQL would be the second definition
  this section forbids. `CANDIDATE_LIMIT` caps that candidate set so a platform
  with years of expired rows cannot hydrate all of them in one request.
- **Resolve an owner once per request.** Because grace is resolved in PHP, every
  owner in a candidate set costs queries. `effectiveSubscriptionWithState()`
  returns the row and its classification from a single resolution (prefer it to
  calling `resolveEffectiveSubscription()` and `subscriptionState()` in
  sequence, which resolves twice), and `AdminSubscriptionLifecycleService`
  memoises per owner id for the life of the request — `figures()` touches the
  same owner from up to four buckets. Without both, 60 lapsed owners cost 920
  queries; with them, under 250. `AdminSubscriptionQueryBudgetTest` holds that
  budget, so a change that reintroduces per-bucket resolution fails loudly
  instead of quietly scaling with the store count.
- **The lifecycle endpoints are `role:super_admin`**, matching their nav item —
  see `web/AGENTS.md` for the four-layer gate and, in particular, why a surface
  gated more narrowly than `admin/layout.tsx` needs its own page guard.

## Manual plan activation keeps the paid days (A-513, DEC-062)

O2 to O4 below are the plan's defaults, not owner rulings: DEC-062 is pending
the owner's confirmation, in particular whether an upgrade should carry the
remaining days over unchanged (today) or prorate them.

`POST /admin/{stores|users}/{id}/activate-plan` goes through one class,
`App\Services\Admin\ManualPlanActivation`, inside the caller's transaction.
The new subscription starts now and ends at the later of now and the owner's
paid-to date (the latest `end_date` of their active, non-trial, unexpired
rows), plus one month or one year (`addMonthNoOverflow`, so 31 Jan + 1 month
is 28 Feb). Every previous active row is expired. So paid days carry over,
also to a different plan (O2), and an early renewal is never refused. A trial
is not paid time: paying during a trial runs from now and ends the trial.
Plans are per owner, so this applies to all of the owner's stores. With
`start=now` (the default) no row is future-dated (O3). `start=after_current`
(DEC-032, next section) is the one exception: the same class writes a
`scheduled` row from the current row's `end_date` (trial included) and expires
nothing. The old "would shorten their remaining paid time" refusal is gone,
because `now` never shortens paid time any more.
The owner's `users` row is locked (`AdminPlanScheduleService::assertNothingScheduled()`,
`lockForUpdate()`) before the paid-to date is read, so two payments recorded at once chain: the second waits and extends
from the first one's end. SQLite (the test DB) ignores the lock, so the tests
prove only the sequential chaining, not the MySQL wait.

- **`payment_method`** (optional, `transfer|cash|card_pos|mobile_money|other`,
  O4) is stored in `payment_transactions.metadata.payment_method`; `provider`
  stays `bank_transfer`. Older admin bundles omit it and the audit text then
  reads "via bank transfer" as before.
- **Audit:** `ACTIVATE_PAID_PLAN` names the plan, cycle, target, method and
  the new end date (`until DD/MM/YYYY`), then `activationLogSuffix()` (the
  rebate and, for a queued plan, `scheduled to start YYYY-MM-DD`).
- **Amount and currency:** the admin sends the amount, which must be more
  than 0 and fit `decimal(12,2)` (422 otherwise; a zero "payment" would count as
  revenue); it is recorded in the store's currency (A-500). The referral reward still treats it as naira
  (A-501, owner decision pending).
- **Grant trial is unchanged:** it still refuses when an active paid row runs
  past the trial's end, and otherwise starts the trial now.
- Online checkout (`activateSubscriptionFromTransaction`) still starts now:
  A-514.
- **For the Change plan dialog,** `GET /admin/stores/{id}` also returns
  `plan_summary` (`{name, state, is_trial, ends_at}`, the list row's
  `subscription` shape from `PlanSummary`, ISO `ends_at`, plus `paid_to`, the
  exact date `ManualPlanActivation::paidTo()` would extend from) and
  `owner_store_count` (the owner's unarchived stores), additive.

## `subscriptions.status` is not self-maintaining — always pair it with `end_date`

Until 2026-10-06 **nothing transitioned a subscription out of `active` when its
`end_date` passed.** `status` only ever changed when an admin granted a trial or
activated a plan, both of which explicitly expire the account's prior rows
(`AdminUserService`, `AdminStoreService`). Every other row stayed `active`
forever, so an owner accumulated one permanently-`active` row per subscription
they had ever held. The admin Overview's "Active Subscriptions" counted rows and
reported 7 for a single account.

- **Why nothing broke:** every access-control and billing reader already pairs
  the status check with `end_date` — `CheckSubscription`, `SubscriptionService::resolveEffectiveSubscription()`,
  `SyncGate`, `SubscriptionController`, `StorefrontController`,
  `AdminStoreService`'s plan filter. Only code that read `status` alone (a
  count, a group-by) was wrong. **Keep it that way: never gate access on
  `status` by itself.**
- **`subscriptions:expire`** (`ExpireLapsedSubscriptions`, scheduled daily at
  02:00) now closes the gap. Its first run is also the backfill for historical
  rows.
- **It deliberately expires paid rows only past `end_date` + `grace_period_days`, not past
  `end_date` (trials are the exception and expire at `end_date`).** `resolveEffectiveSubscription()` finds the grace-window row with
  a `status = 'active'` filter in *both* of its branches, so expiring a row the
  moment `end_date` passed would silently cut the grace period to zero — which
  is the failure that previously deactivated staff and sent suspension
  notifications to accounts merely mid-renewal. If you ever change the grace
  source, change it in both places.

## Scheduled plans and ending a trial from admin

DEC-032. `POST admin/{stores|users}/{id}/activate-plan` takes `start`: `now`
(default, what every old caller gets) or `after_current`. Both go through
`ManualPlanActivation::activate()` (previous section); `AdminPlanScheduleService`
holds the queue check, current-row lookup, rebate rules, messages and
`endTrial()`. The store and user services only add their notification.

- **`status = 'scheduled'`** marks a queued row (enum widened by
  `2026_12_25_000001`, a plain string on SQLite because SQLite enforces an
  enum as a CHECK constraint). It starts at the
  latest-ending current row's `end_date` and runs one month/year from there.
  `subscriptions` is server-only, so there is no client schema or sync half.
- **Readers.** `resolveEffectiveSubscription()` uses the `inEffect()` scope
  (`active` or `scheduled`, and `start_date <= now`), so the queued plan grants
  nothing early and governs from its first second whether or not
  `subscriptions:activate-scheduled` (every five minutes) has flipped it.
  Readers that pick "the latest row" skip rows that have not started
  (`excludingNotYetStarted()` / `isNotYetStarted()`): the admin store list,
  "My Stores", the summary list and the store detail card. The card adds
  `subscription.scheduled`; `GET admin/{stores|users}/{id}/plan-schedule`
  returns `{current, scheduled}` for the dialogs; `/subscription/status` adds
  `scheduled` (additive, old clients ignore it); `verify-license` refuses a
  key until its row starts (its 403 says `This plan has not started yet. It
  starts on DD/MM/YYYY.`, same status and `valid: false` shape as an expired
  key; no shipped client calls `verify-license` or stores `license_key`);
  `subscriptions:remind` counts a queued row as a renewal; the expiring and trials-ending worklists leave out owners with a
  queued plan; the activity feed does not list a start that is still in the
  future. Anything filtering `status = 'active'` ignores a queued row by
  construction.
- **One queued plan.** `assertNothingScheduled()` refuses `after_current`,
  `now` and `grant-trial` with a 422 on `start` while one is queued. It
  first takes `lockForUpdate` on the owner's `users` row (inside the caller's
  transaction), so two concurrent requests serialise and the second sees the
  first's queued row. `endTrial()` takes the same lock first, so it cannot
  read "nothing queued" while an `after_current` activation is still
  committing a row for the trial's old end date. The lock is on the user, not the subscription rows,
  because an owner with none has nothing to lock. SQLite drops `FOR UPDATE`,
  so the test swaps in a grammar that renders it as a comment and asserts the
  lock runs before the check.
  `after_current` with no current unexpired row is a 422 too.
- **`POST admin/{stores|users}/{id}/end-trial`** (`grant_trials`) sets the
  active trial to `expired` with `end_date = now`, logs `END_FREE_TRIAL` and
  notifies the owner. Paid rows are untouched; no active trial is a 422 on
  `trial`. A row queued behind the trial moves forward to the end of the
  latest row still covering the account (or now, when nothing does, and
  then it starts at once) and keeps its full term (both dates shift), so no
  Free gap opens. With nothing covering and nothing queued the account
  resolves to Free, as trials get no grace. The owner notification names the
  plan that still covers and the queued plan's new start.
- **`on_trial`** on each `GET admin/stores` and `GET admin/users` row and on
  `GET admin/stores/{id}` is true when the owner has a row matching
  `Subscription::activeTrial()` (the same scope `endTrial()` looks up), always
  evaluated in SQL (`withExists` / `exists()`), so the web menus offer End
  Trial only where it can succeed.
- **`plan-schedule`** also returns `trial` (the active trial `end-trial` would
  end) and `covered_after_trial_until` (the latest other active row's
  `end_date`, null when nothing else covers), so the End Trial dialog can say
  when a queued plan would start.
- **Owner notification** says `Your Pro plan has been scheduled. It starts on
  DD/MM/YYYY, when your current plan ends, and runs until DD/MM/YYYY.`
- Tests: `AdminPlanSchedulingTest`, `AdminEndTrialTest`,
  `ScheduledSubscriptionReadersTest`, two rows in `SubscriptionStateMatrixTest`.

## Subscription expiry reminder emails (`subscriptions:remind`)

`SendSubscriptionReminders`, scheduled daily at 10:00 Africa/Lagos
(09:00 UTC), emails the account owner before a trial or paid subscription ends
and once after it lapses. Mail: `SubscriptionExpiryReminderMail`, view
`emails/subscription/expiry_reminder.blade.php` (extends `emails.layouts.master`,
sent synchronously like `funnel:remind`).

- **Cadence lives in one place:** `App\Support\SubscriptionReminderCadence::DAYS_BEFORE_END`.
  There is no billing-cycle column, so the cycle is inferred from the row's term
  (`end_date - start_date`): paid ≥ 180 days is `yearly` (30, 14, 7, 3, 2, 1),
  other paid is `monthly` (7, 3, 2, 1), trials over 14 days use `trial`
  (7, 3, 2, 1), trials of 14 days or less use `short_trial` (3, 2, 1). Milestone
  `0` is the single "expired, in grace" notice, sent once between `end_date`
  and `end_date + grace_period_days`; nothing is sent after grace.
- **Days left are UTC calendar days** (`startOfDay` diff in Carbon), so the
  1-day email truthfully says "tomorrow". Never compute this with MySQL `NOW()`.
- **Dates are date-only (`DD/MM/YYYY`), the UTC calendar day of `end_date`**
  (grace end = that day + `grace_period_days`), never a time or "UTC". This is
  the same calendar the days-left count uses, so the date can never contradict
  the subject ("tomorrow" always names tomorrow's date). An `end_date` late in
  the UTC evening falls on the next day in Lagos, so the shown date is at most
  one day early, never late.
- **What stops on Free is one map:** `SubscriptionExpiryReminderMail::LOST_ON_FREE`,
  keyed by lowercased `plan_name` (trials use their tier's list). Each line is
  backed by enforcement: cloud sync (`SyncGate::validateSync`), staff cap 1
  (`SubscriptionService::enforceStaffLimits`, oldest kept), storefront
  (`StorefrontEntitlements`, Pro/Enterprise only; Starter's seed has
  `store_url` off), Procurement/Expenses/advanced reports/loyalty/AI assistant
  (client `useFeatureGate`), end-of-day email (`SendEndOfDaySummaries`). Update
  it when the seed tiers in `database/seeders/data/subscription_plans.json`
  change. An unmapped plan gets one general sentence instead of the list.
- **The grace notice** (milestone `0`) says the plan's features keep working
  until the grace end date and then the account moves to the Free plan, which
  is what `resolveEffectivePlan()` does: after grace it returns `free`, whether
  or not `subscriptions:expire` has flipped the status yet; the till is not
  locked (`LicenseGuard` lets an expired subscription through as Free).
  `SubscriptionExpiryReminderMailTest` renders every plan, trial/paid,
  milestone and WhatsApp combination and fails on placeholders, raw values,
  times or relative links.
- **Idempotent and re-armable:** each send claims a row in
  `subscription_reminders` (unique `subscription_id + milestone + end_date`)
  via `insertOrIgnore` before mailing; a failed send deletes its claim, logs, and
  the run continues. Changing `end_date` (an extension) re-arms every milestone.
  Server-only table, not synced.
- **Catch-up never bursts:** the due milestone is the *smallest* cadence entry
  ≥ days left, so a missed scheduler run sends only the most recent milestone.
- **Skipped:** non-`active` rows (cancelled/expired), `Free` plan, rows the owner
  has already renewed (another `active` row with a later `end_date`, since
  checkout creates a new row rather than extending), inactive/deleted owners or
  owners with no email, owners with any demo store, and owners whose stores are
  all suspended.
- **Links come from config, never the template:** billing button =
  `config('app.client_app_url')/settings/billing` (`CLIENT_APP_URL`), pricing =
  `config('app.frontend_url')/#pricing` (`FRONTEND_URL`). The WhatsApp line uses
  the owner's resolved account manager (`AccountManagerController::resolveFor()`:
  `account_manager_id` → `registered_by_id` → `default_account_manager_id`) and
  their `phone` (leading `0` becomes `234`, same as the client's
  `contact-specialist-card.tsx`); the line is omitted when no phone resolves.
- `php artisan subscriptions:remind --dry-run` lists recipients without sending
  or recording anything.

## Year-in-review email (`wrapped:send`, 2026-12-24)

`SendWrappedYearInReview` emails each store owner a short look back at their
year (`WrappedStatsService::YEAR`, 2026). Run it by hand from the server shell, or
let the one-off scheduler entry send it (below). Mail: `WrappedYearMail` (not `ShouldQueue`, sent with
`Mail::to()->send()` per owner, never inside a transaction), view
`emails/wrapped/year-in-review.blade.php` (extends `emails.layouts.master`).
The copy is business-neutral ("store", "business", "products"): owners run
pharmacies and other retail stores. The subject is "Happy New Year! Your <store
name> 2026 with DumosRx" for one store and "Happy New Year! Your 2026 with
DumosRx" for several. The body opens with the New Year greeting before the
numbers, and the closing paragraph does not repeat it.

- **Audience:** owners of a row in `stores` (`stores.user_id`), chunked 100 at a
  time. A real send skips empty and `@local.dumosrx.com` addresses, inactive
  users, owners already mailed, and owners with no counted sale in the year.
  Demo stores (`stores.is_demo`) are left out of the stats and the audience: an
  owner with a demo store and a real one gets only the real store's section, an
  owner with only demo stores is skipped as "demo store only" (shown in
  `--dry-run`), and each excluded demo store prints a "Skipping demo store"
  warning, so a `--store` aimed at one (test mode included) says why nothing
  went out. A demo store also does not count towards the "owns one store" rule
  for legacy null-`store_id` sales.
  One email per owner: a section per store with sales, plus a combined total
  per currency (`CurrencyTotals`) for multi-store owners.
- **Flags:** `--store=ID` / `--user=ID` (repeatable) narrow the audience; a
  `--user` owner gets all their stores, a `--store` match only the named ones.
  With no filter, `--all` is required, otherwise it refuses and sends nothing.
  `--to=EMAIL` is test mode: real data for the filtered stores, delivered only
  to that address with a `[TEST] ` subject. It needs `--store` or `--user`, is
  refused with `--all`, ignores the skip rules other than "no sales", and never
  marks an owner sent. `--bcc=EMAIL` blind-copies every real send (never test
  mode); it defaults to `config('dumos.wrapped.bcc')` (env `WRAPPED_BCC`) and
  the option overrides it; an invalid address from either is refused before
  anything is sent. When `--store`/`--user` match no owner, it prints "No owner
  matched --store=... --user=..." and exits non-zero. `--dry-run` sends nothing and prints one row per owner
  (stores, qualifies, sales, revenue, skip reason); it works with every flag.
- **Idempotency:** after each successful real send it stores the cache key
  `wrapped:2026:sent:{owner id}` for 90 days. A re-run after a partial failure
  skips those owners and retries the rest. `php artisan cache:clear`, a deploy
  that empties `storage/framework/cache`, or switching the cache driver wipes
  the markers, so do not do any of those between runs. The marker is written
  after the send is counted: a cache write that fails prints a warning ("do not
  re-run for this owner") and never turns a delivered email into a failure.
  Every real send also logs `Year-in-review email sent` with the owner id, so
  `storage/logs` shows who was mailed if the markers are lost. A durable table
  marker would need a migration, which production deploys do not run. The exit
  code is non-zero when any send failed. A progress line prints every 25 owners.
- **Metrics (`App\Services\Wrapped\WrappedStatsService`):** sales go through
  `AdminStoreMetricsService::salesQuery()` (store scoping, legacy cashier
  fallback, voided rows excluded). The owner's legacy null-`store_id` sales are
  credited only when they own one store, so a chain does not count them once
  per branch. The year is `Africa/Lagos` midnight to midnight, converted to UTC
  for the `created_at` query. A counted sale is any non-voided sale whose
  `payment_status` is not `failed`, `refunded` or `pending` (unpaid); revenue is
  the amount received on those sales (`amount_paid` capped at `total_amount`,
  so a part-paid credit sale counts what was paid and an overpayment never
  exceeds the total) minus live `returns.total_refunded` against them, whenever
  the return was recorded. Top 3
  products are by units from `sale_items` of counted sales (returned units of a
  partially refunded sale are not subtracted). Best day (Lagos date,
  DD/MM/YYYY) is by received revenue before refunds, busiest month by sale count. Growth on the
  prior year is shown only when the store had at least `MIN_PRIOR_YEAR_SALES`
  (50) counted sales then; otherwise the row is omitted. A store with no counted
  sales gets no section, and empty rows are never rendered.
- **Scheduled send (one-off):** `routes/console.php` runs `wrapped:send --all`
  on `cron('0-10 0 1 1 *')` in `Africa/Lagos` with a `year === 2027` guard and
  `withoutOverlapping()`, so it fires 00:00-00:10 Lagos on 2027-01-01 only. The
  host cron runs `schedule:run` every 5 minutes and can start late, hence the
  window; re-runs inside it skip owners already marked sent and retry failed
  ones. The demo exclusion and `WRAPPED_BCC` apply automatically. It fires only
  if the host cron really calls `schedule:run`. Remove the entry (and
  `WrappedScheduleTest`) after the send.
- Coverage: `tests/Feature/Wrapped/WrappedStatsServiceTest.php`,
  `tests/Feature/Wrapped/SendWrappedYearInReviewTest.php` and
  `tests/Feature/Wrapped/WrappedScheduleTest.php`.

## Rebates on manual plan activation

DEC-034. `POST admin/{stores|users}/{id}/activate-plan` takes optional
`rebate_amount` (numeric, `>= 0`, `decimal:0,2`, max 9999999999.99 = the column limit, so `0.001`, `0.005` and `1e3` are 422s) and `rebate_reason` (string, max 120),
validated by `AdminPlanScheduleService::REBATE_RULES` and
`normalizeRebate()`. Same route permission and role check as the activation;
the rebate adds no rule of its own.

- **Cross-field rule.** A rebate above zero needs a reason (422 on
  `rebate_reason`). A reason with no positive rebate is a 422 too, not
  dropped, so a typo in the amount is not lost silently. Omitted fields, an
  empty reason and a rebate of 0 all store `NULL`, so old admin builds change
  nothing. `normalizeRebate()` trims the reason with `\s`, `\p{Z}` and
  `\x{FEFF}` like JS `trim()`, so a reason of only a non-breaking space or BOM
  counts as blank even when it reaches the service without `TrimStrings`. The
  store owner sees the reason, which the dialog states.
- **Storage.** `payment_transactions.rebate_amount` (decimal 12,2) and
  `rebate_reason` (string 120), both nullable, migration
  `2026_12_27_000001_add_rebate_to_payment_transactions`. `payment_transactions`
  is server-only (not in the client schema or sync pull; the
  `PushPayloadNormalizer` user-id list naming it is inert), so there is no
  client half. `NULL` means no rebate; every row from before the migration is
  `NULL`.
- **Scheduled plans.** The payment row is written when the plan is queued
  (`after_current`), so the rebate is on it from then on; `activateDue()` only
  flips the subscription and never touches the payment.
- **Cash only.** `amount` stays the cash received. Revenue
  (`AdminRevenueService`, the fleet revenue subquery, trends, metrics) sums
  `amount`, and `ReferralRewardService::award()` is called with `amount`, so
  the reward is a percentage of the cash only.
- **Readers.** `PaymentTransaction::toBillingHistoryRow()` is the one row
  shape for the owner's `subscription/billing-history`, the admin
  `admin/stores/{id}/billing-history` and the store detail
  `recent_transactions`. It adds `rebate` (`formatRebate()`: whole naira like `amount`, `₦30,000`, or two decimals when it has kobo, `₦12,500.50`)
  and `rebate_reason`, both `null` when `rebate_amount` is `NULL`. The owner
  sees their own rebate. `date` (`M j, Y`, no time) stays for old clients;
  `created_at` (ISO-8601 UTC, `toIso8601ZuluString()`, additive 2026-12-27,
  A-519) is what the client and web render via `formatDateSafe(created_at,
  "dd/MM/yyyy HH:mm", date)`. `AdminRevenueService` transaction rows carry the
  same pair. The `ACTIVATE_PAID_PLAN` activity log appends
  `, rebate ₦30,000 (reason)` (`activationLogSuffix()`).
- Coverage: `tests/Feature/Admin/AdminActivatePlanRebateTest.php`.

## Billing access (manage_billing)

`App\Services\BillingAccess::allows()` is the one rule: the account owner (`store_owner` / `super_admin`, or a user who owns a store) or a user whose own permission group holds `manage_billing`. A user with no group is refused; there is no role fallback. The `billing` middleware alias (`CanManageBilling`) applies it to `/subscription/{validate-coupon,pay,verify,billing-history,referral-stats}` and answers 403 with `message: "Only the owner, or someone the owner allows, can manage billing."`, which older clients surface as-is. `/subscription/status` and `/subscription/verify-license` stay open to every signed-in user because every device reads them.

Those five actions act on the owner's account (`SubscriptionController::billingOwner()` via `getSubscriptionOwner()`), so a delegate's payment creates the owner's transaction and subscription, spends the owner's referral credits and shows the owner's history. `manage_billing` is not in the Admin default (`PermissionGroupSeeder`), and migration `2026_12_10_000001_strip_unused_manage_billing_from_permission_groups` removed it from every existing group with a `_version` bump. Danger zone and `/dashboard/reset` do not consult it. See DEC-015 and `tests/Feature/BillingAccessTest.php`.

`/dashboard/reset` (cloud data reset) is owner-only through `BillingAccess::isOwner()` since DEC-016: the staff `admin` role gets 403 "Only the account owner can reset cloud data." `GET /stores` returns raw `Store` rows, so `status` there is the suspension column; the app derives Online / Offline from `last_sync_at` (`tests/Feature/StoreListSyncTimeTest.php`).

## `POST /subscription/verify-license` is scoped to the caller's own account

The license key is not a secret in the threat model that matters here: `GET
/subscription/status` returns it in plaintext to the store's own users, so it
travels through support chats and screenshots. Verification therefore may
never be "does this key exist" — it looks the subscription up **by key *and*
by `user_id`, resolved through `SubscriptionService::getSubscriptionOwner()`**
so a staff member verifies their employer's key and nobody else's. Before
that, any authenticated user could present a stranger's `enterprise` key, have
a `License` row created for *their* `machine_id` against the victim's
subscription, and be answered `valid: true, plan: enterprise` — an entitlement
bypass plus a write into another tenant's `licenses` rows (A-87). A key that
exists but isn't the caller's returns the same 404 as an unknown one, so the
endpoint never confirms a key as valid-but-not-yours.

`last_check_in` is stamped **after** the `is_active` check, not before: a
deactivated device must not leave a fresh check-in behind on its way to a 403.
Pinned by `tests/Feature/VerifyLicenseOwnershipTest.php`. `.agents/AGENTS.md`
§8 covers the client-side JWT/anti-backdating half of the licensing system.

## Coupon usage is reserved under a lock, not counted at activation

`max_uses`/`max_uses_per_user` are counted from `coupon_usages`, and those rows
used to be written only when a subscription **activated** — so validity was
evaluated against a count that moved after the money was already committed, with
no lock anywhere. Twenty concurrent checkouts on a `max_uses: 1` launch coupon
all passed, all got the discount, and all activated at it; a double-submitted
100%-off coupon minted two overlapping active subscriptions (A-80).

The rule now matches the referral-credit one below: **the discount is reserved
where it is granted.** `SubscriptionService::reserveCoupon()` takes a
`lockForUpdate()` on the coupon row, re-validates inside that transaction and
writes the `CouponUsage` row before returning, so a second caller blocks and
then sees the real count. `initiatePayment()` uses it for both branches, stamps
`metadata.coupon_usage_id` on the `PaymentTransaction`, and the reservation is
then either **linked** (`attachCouponUsageToSubscription()`, at
`$finalAmount <= 0` self-activation and at `activateSubscriptionFromTransaction()`)
or **released** (`releaseCouponUsage()`, on an `initializeTransaction()` failure
and in `failTransaction()`, stamped `coupon_usage_released` so it is idempotent
across the verify and webhook paths). Activation never creates a usage row for a
transaction that carries a `coupon_usage_id` — the legacy create branch is only
for transactions started before reservations existed.

**No `UNIQUE (coupon_id, user_id)` index was added**, deliberately:
`max_uses_per_user` is a column and is legitimately greater than 1, so the index
would enforce a cap the product does not have. The lock is the enforcement
point; anything new that grants a coupon discount must go through
`reserveCoupon()` rather than `validateCoupon()`, which is now only a read-only
check. Pinned by `tests/Feature/CouponUsageReservationTest.php`.

## Referral credits on a subscription checkout are reserved, not deferred

`SubscriptionController::initiatePayment()` **deducts** the credits a paid
checkout applies at initiation and stamps `metadata.credits_reserved`, rather
than only recording `metadata.credits_applied` and deducting at activation.
The rules that follow from that, all of which matter:

- **Never let bookkeeping block an activation.**
  `activateSubscriptionFromTransaction()` runs inside a `DB::transaction()`
  that performs the `status` → `'success'` transition, so anything that
  throws in there rolls back the activation of an *already-paid*
  transaction — and the provider's webhook then retries the same failure
  forever, stranding a paying customer with no subscription and no code path
  that can ever give them one (A-79). `settleAppliedCredits()` therefore
  skips reserved credits entirely and, for a legacy transaction created
  before reservation existed (`credits_applied` with no `credits_reserved`),
  clamps to the balance actually available and logs the shortfall instead of
  throwing. Anything new added to that transaction must follow the same rule.
- **Every path out of a pending transaction releases the reservation.**
  `failTransaction()` is the single writer of `status = 'failed'`, shared by
  `verifyPayment()` and `PaymentController::processSuccessfulPayment()`'s
  amount/currency-mismatch branch. It marks failed and refunds under the same
  row lock, and stamps `credits_released` so the release is idempotent across
  whichever of the two gets there first. A new failure path must call it
  rather than writing `status` itself. `initiatePayment()`'s own catch block
  releases the reservation too, for a provider that fails at initialization.
- **A valid signature proves who sent the payload, never what was paid.**
  Both webhook handlers compare the reported amount *and* currency against
  the row the charge was minted for before activating anything: without it a
  genuine ₦100 charge — or a charge in a weaker currency — activates a
  ₦100,000 plan. Two facts that are easy to get wrong:
  **units** — Paystack reports the minor unit (kobo), matching its initialize
  payload (`$amount * 100`) and its verify response (`/100`), while
  Flutterwave reports the major unit; everything this app stores an expected
  amount in is the major unit, so only Paystack is converted (one place:
  `PaymentController::reportedMajorUnitAmount()`). And **tolerance** — the
  comparison allows 0.01, because `payment_transactions.amount` can carry
  sub-kobo precision from coupon-percentage arithmetic (e.g. 13124.124) while
  a provider only ever settles whole kobo (13124.12); a strict `<` rejects a
  genuine full payment.
- **An amount/currency mismatch on a SUCCESSFUL charge is refunded, and a
  human is always told.** Marking the transaction `failed` is not an outcome
  on its own: the provider says the money moved, so leaving it there kept a
  customer's payment with no subscription, no refund and nothing but a
  `Log::warning` (PG-3). Both observers of a mismatch — the webhook's branch
  in `PaymentController::processSuccessfulPayment()` and
  `verifyPayment()`'s — now delegate to
  **`App\Services\Payment\PaymentMismatchHandler`**, which re-reads the
  transaction and bails if a concurrent observer already activated it (never
  refund a charge that bought a live subscription), attempts a full refund
  via `PaymentService::refundTransaction()`, records the outcome under
  `metadata.mismatch_refund`, and fires an `AdminAlertService` alert **either
  way** so a failed refund is still chased by hand. A verification that simply
  answers "not successful" is *not* a mismatch and is not refunded — it still
  goes straight to `failTransaction()`. Per A-110, the refund (a third-party
  HTTP call) and the alert (synchronous mail) both happen outside
  `failTransaction()`'s transaction, never with its row lock held. Pinned by
  `tests/Feature/PaymentMismatchRefundAlertTest.php`.
- **Every webhook event other than a successful charge is now visible (PG-9).**
  Both handlers used to process `charge.success` / `status: successful` and drop
  everything else on the floor — no log, no alert. A refund, dispute or
  chargeback raised in the provider's own dashboard therefore left the
  subscription active and nobody in DumosRx any the wiser.
  `PaymentController::recordUnhandledEvent()` is the single `else` branch of
  both handlers: it logs at `info` for ordinary noise (`transfer.success`, a
  plain failed charge, `subscription.*`) and, for anything whose event/status
  string reads as a refund/dispute/chargeback, logs at `warning` **and** fires
  an `AdminAlertService` alert. It always returns 200 — a 4xx/5xx only makes
  the provider redeliver forever.
  - **Matched on wording, not an event-name list, deliberately.** The needles
    are `refund`, `dispute`, `chargeback`, `charge_back`, `reversal`,
    `reversed`, tested against Paystack's `event` and against Flutterwave's
    `event` + `data.status` concatenated. Paystack's names are known
    (`refund.processed`, `refund.failed`, `charge.dispute.create|remind|
    resolve`); **Flutterwave's are not verified anywhere in this codebase** —
    the Flutterwave handler never read `event` at all before this, only
    `data.status`. Substring matching covers whichever spelling actually
    arrives without a guess that would silently miss. If you ever confirm
    Flutterwave's real event names against a live payload, write them down here
    before narrowing the match.
  - **This is visibility, not automation.** Nothing is refunded, reversed or
    cancelled automatically; the alert says so explicitly and tells the
    operator to reconcile by hand. `recordUnhandledEvent()` runs before any
    transactional work in either handler, so the A-110 rule (never
    `AdminAlertService::send()` under a DB transaction or row lock) holds.
  - Covered by the PG-9 block in `tests/Feature/PaymentWebhookTest.php`.
- **`User::addCredits()`/`deductCredits()` take a row lock.** Both are
  read-modify-write on `users.referral_credits`; without
  `lockCreditBalance()` two concurrent grants/spends both read the same
  balance and the second `save()` silently discards the first.
- Releases are recorded with type `'earned'`, not a new type:
  `referral_credit_transactions.type` is a MySQL `ENUM('earned', 'spent',
  'admin_adjustment')`, and adding a value means a migration (see the ENUM
  footgun note in the sync section).
- Coverage: `tests/Feature/SubscriptionCreditReservationTest.php`, including
  the two-concurrent-checkouts race that produced the original stranding.

## Referral rewards: one service, idempotent per subscription

`App\Services\Referral\ReferralRewardService` is the only place a referral
reward is computed and paid. Checkout activation
(`SubscriptionController::activateSubscriptionFromTransaction()`) and admin
manual activation (`ManualPlanActivation`, behind both `activatePaidPlan()`s)
both call `award($user, $subscription, $paidAmount, $planName)`; never copy the
rules into a third caller.

- **Rules** (`preview()` returns the first failing one as `reason`): the user
  has a referrer; `referral_program.enabled` is true (a missing config row
  counts as disabled, matching the checkout behaviour from before the
  extraction); the subscription is not a trial; and when `reward_trigger` is
  `first`, the user has no *other* non-trial subscription. That last check
  excludes the subscription just created and every trial, because every
  account gets a trial from `SubscriptionService::createTrial()`; counting it
  made "first paid subscription" never true. On manual activation `paidAmount` is the cash `amount`, never cash plus a recorded rebate (DEC-034). Reward = `paidAmount ×
  reward_percentage / 100`; a zero reward writes nothing.
- **Idempotent per subscription.** The ledger row carries
  `referral_credit_transactions.subscription_id` (nullable, **unique**;
  migration `2026_12_04_000010`). `award()` returns `null` if a row for that
  subscription exists, and the unique index backs it under a race. Rows from
  before the column existed have `NULL` and never collide.
- **Manual activation is opt-in.** `POST /admin/{users|stores}/{id}/activate-plan`
  takes `award_referral_reward` (default false, so older admin builds change
  nothing). Setting it requires **super_admin**: the route itself only needs
  `grant_trials`, and the admin types the amount, so without the role check a
  partner could mint credits for any referrer by typing a large amount (403).
  The admin dialog reads `GET /admin/{users|stores}/{id}/referral-reward-preview`
  (`AdminReferralRewardController`) for the referrer name, the percentage and
  the reason it cannot award; for a non-super_admin caller it reports
  `eligible: false` with that reason.
- **Manual credit adjustments can name the referral they reward.**
  `POST /admin/referrals/adjust-credits` takes optional `referred_user_id`
  (must be a user whose `referred_by_id` is the credited user, else 422; not
  allowed with `type: spent`) and `reference` (max 100, appended to the
  description as `(ref: …)`), and writes an `ADJUST_REFERRAL_CREDITS` activity
  log. `amount` keeps `min:0.01`: with plain `numeric` a negative `spent`
  amount passed the insufficient-funds check and credited the wallet; the
  direction is carried by `type`, never by the sign. The admin dialog's
  "Referred user" picker reads `GET /admin/referrals?referrer_id=…&per_page=50`
  (`per_page` max 50).
- **`GET /subscription/referral-stats` is additive-only** (the `web/` package
  reads it too, see rule 11). Existing fields keep their meaning: per-referral
  `status` is still `active` for any active unexpired subscription, trials
  included. New: `referred_by` (`{name, store_name}` or null; the upline's
  display info only, never email/phone/ids), `referrals_total`, and per
  referral `plan_status` (`paid` | `trial` | `none`) and `reward_earned` (sum
  of this user's `earned`/`admin_adjustment` rows linked to that referral).
  `referrals` is capped at the newest 50; the referral list eager-loads
  stores and active subscriptions, and rewards come from one grouped query, so
  the query count does not grow with the list. Ledger rows gain
  `referred_user_name`. Built in `ReferralStatsService`.
- Coverage: `tests/Feature/ReferralRewardTest.php`,
  `tests/Feature/ReferralStatsTest.php`,
  `tests/Feature/Admin/ReferralAdjustCreditsLinkTest.php`.

## `stores.status` casing: never compare it with `===`

`stores.status` holds `'Active'`/`'Suspended'` — capitalised. That is the
canonical *stored* form and must stay that way, because two other packages
compare it exactly and are deployed separately from this API:
`client/lib/licensing/licensing-manager.ts` gates its suspension lock screen
on `profile.status === "Suspended"` (and `client/lib/api/base-client.ts`
writes that literal locally on an `ACCOUNT_SUSPENDED` 403), and `web/`'s
admin store table/detail/dashboard badges branch on `=== "Suspended"`.
Lower-casing the column would silently un-gate the desktop app's lock screen
on every already-installed client.

Server-side, however, nothing may compare the raw value: `AdminStoreService`
wrote `'Suspended'` while four read sites compared `=== 'suspended'`, so
suspension was a complete no-op on the storefront and on the
`storefront_dirty_at` rebuild trigger for as long as both existed (A-74).
The rule that replaces it:

- **Reads go through `Store::isSuspended()`** (PHP, `strcasecmp`) or
  **`Store::scopeNotSuspended()`** (query builder). Never `$store->status ===
  '…'` and never a bare `where('status', …)` on a suspension check.
- **Writes go through `Store::STATUS_SUSPENDED`/`STATUS_ACTIVE`**, not
  string literals.
- The scope uses `LOWER(...)` deliberately: MySQL's default collation is
  case-insensitive but SQLite's — which the test suite runs on — is not, so a
  bare `where('status', '!=', 'suspended')` gives *different answers in test
  and in production*. That divergence is exactly why the original bug stayed
  invisible (the slug list looked correct while the live endpoints did not).
  Any new status comparison must be written so both engines agree.
- `tests/Feature/StoreSuspensionEnforcementTest.php` pins both halves: the
  stored value itself (`'Suspended'`, so the casing contract with `client/`
  and `web/` can't drift) and casing-agnostic enforcement across the
  storefront, the slug list, `storefront_dirty_at` and `CheckAccountStatus`.

## `CheckAccountStatus` resolves the store per *request*, not per account

Multi-store is a supported, plan-gated state, so "is this account blocked?"
has no single answer for an owner: one store can be suspended while another
trades normally. The middleware therefore resolves **which store this request
is acting on** exactly the way `SyncOwnershipResolver::resolvePushStoreId()` does —
`X-Store-Id` (or a `store_id` input) when the caller's tenant owns it, else
the caller's own `users.store_id` — and blocks only on that store. It used to
take `Store::where('user_id', …)->first()` with no `orderBy`, so which store
got enforced was whatever the storage engine returned first: suspending one
store of a two-store account enforced nothing half the time, and archiving
one 403'd the owner out of the untouched sibling with a message naming a
store the admin never touched (A-76).

- Every lookup is `withTrashed()`: an archived store must still be able to
  answer "blocked", otherwise archiving silently un-suspends.
- A request that names **no** store (an owner calling `/user`,
  `/dashboard/summary`, …) is blocked only when **every** owned store is
  suspended or archived. If anything is still in good standing the request
  proceeds and per-store scoping rejects the rest — an account-wide 403 is
  never inferred from one store's state.
- Enforcement and scoping must keep using the same resolution rule. If
  `resolvePushStoreId()` changes, change this middleware with it, or a store
  can be synced under a scope whose status was never checked.
- Pinned by `tests/Feature/MultiStoreAccountStatusTest.php`.

## Storefront online payment: Paystack subaccounts

Each store that wants to take real money on its storefront gets its own
Paystack **subaccount**, created programmatically from the owner's own bank
details — the owner never sees Paystack directly, and DumosRx never holds
customer money in its own account (the alternative, platform-collects-then-
payouts, was rejected: it needs a ledger, KYC and payout reconciliation, a
much bigger project). A storefront checkout charge is split automatically at
the point of payment by Paystack itself, so the store's share settles
straight to their own bank account.

- **Onboarding flow** (`PaystackSubaccountService`, store-owner endpoints on
  `Api/Web/StorePaymentAccountController`): `GET /store/payment-banks?country=` wraps Paystack's
  bank-list endpoint — **note this isn't universally available across
  Paystack's six supported countries**; it's documented for Nigeria, Ghana,
  Kenya and South Africa, not confirmed for Rwanda or Côte d'Ivoire, and
  returns `[]` rather than throwing when Paystack has nothing, which the
  client is expected to render as a plain bank-name text field rather than a
  dropdown. `POST /store/payment-account/resolve` wraps Paystack's
  resolve-account endpoint, which is Nigeria/Ghana-only (`RESOLVE_COUNTRIES`);
  it returns `null` (not a fabricated guess) everywhere else, and that's a
  normal outcome, not an error — never logged as a failure. It also reports
  `verifiable`, and that distinction is load-bearing: **`confirmed_unverifiable`
  is accepted only for a country outside `RESOLVE_COUNTRIES`.** Inside it, a
  null resolution means the account details are wrong, so the override is
  refused with a 422 rather than letting a typo'd Nigerian account through the
  escape hatch built for Rwanda/Côte d'Ivoire/Kenya/South Africa.
  `POST /store/payment-account` calls
  `createSubaccount()` and persists only the subaccount code, country, bank
  code, and the **masked last 4 digits** of the account number — the full
  number is never stored beyond what the create call needs in flight. This
  endpoint is idempotent (409 once a store already has a subaccount, no
  Paystack call made) and re-resolves the account server-side even though
  the client already called `/resolve` — never trust a client-sent
  confirmation of someone else's bank details alone.
- **The resolve endpoint is a name-lookup oracle, and is limited as one
  (PG-5).** `account_number`/`bank_code` are free-form: ownership is checked on
  the *store*, never on the account being resolved, so the endpoint will turn
  any account number in Nigeria or Ghana into its holder's name using the
  platform's own Paystack credentials. On the authenticated group's shared
  `throttle:60,1` that was 60 free lookups a minute per owner. It now carries
  its own `throttle:bank-account-resolve` (**8/min, keyed on the user id, not
  the IP** — an IP key would let one account rotate through proxies, and a
  household of owners behind one NAT would share a budget they shouldn't).
  Eight is deliberately above real onboarding (resolve, fix a typo, resolve
  again) and far below anything usable for enumeration. Don't fold this route
  back into the group limiter, and don't re-key it to the IP.
  `PaymentRouteThrottleTest` asserts both the named limiter and that it trips
  well under 60.
- **A created subaccount must never be orphaned (PG-7).** `createSubaccount()`
  makes a real, permanent object at Paystack *before* the store row is updated,
  and the "does this store already have one?" 409 check reads only
  `stores.paystack_subaccount_code`. A failed local save therefore used to
  leave a live remote subaccount with nothing pointing at it, and the local
  idempotency check quietly lying — the owner's obvious next move (submit
  again) would create a *second* one. `linkSubaccountToStore()` now retries the
  local write 3 times with a short backoff and, if it still fails, logs
  `Log::critical` with the subaccount code, store id, bank code and last 4,
  fires an `AdminAlertService` alert, and returns a **500 whose message tells
  the owner to contact support and explicitly not to resubmit**. Don't soften
  that wording into "please try again" — the retry is the duplicate.
  - **Not done, and deliberately:** making the idempotency check ask Paystack
    whether a subaccount for this bank/account pair already exists. Paystack
    does expose `GET /subaccount`, but its exact list/filter semantics for
    matching on `settlement_bank` + `account_number` weren't verified against
    the live API, and guessing a matcher here risks *reusing* a subaccount
    belonging to a different store. If this is ever built, verify the response
    shape and paging against Paystack's live API first, and match on the
    account pair rather than `business_name` (store names are not unique).
  - Covered by `test_a_transient_failure_saving_the_subaccount_code_is_retried`,
    `test_an_unsavable_subaccount_code_is_logged_and_alerted_rather_than_silently_orphaned`
    and `test_a_failed_local_save_does_not_invite_a_retry_that_would_create_a_second_subaccount`.
- **`percentage_charge` is the platform's cut, not the store's** — a real,
  easy-to-get-backwards fact worth stating plainly. `createSubaccount()`
  passes the current `storefront_platform_fee_percentage` (a `SystemConfig`
  float, one global rate for every store) as `percentage_charge`; Paystack
  takes that percentage for DumosRx and settles the rest to the store.
- **Fee-rate propagation.** A superadmin edits the rate via
  `SystemConfigController`; that same request stamps `paystack_fee_dirty_at`
  on every store with a connected subaccount. `App\Console\Commands\
  SyncSubaccountFeeRates`, registered in `routes/console.php` at the same
  cadence as `RebuildStorefrontIfDirty`, calls `updateSubaccountFee()` for
  each dirty store, clears the flag on success, and leaves it dirty (retried
  next run) on failure — escalating to `AdminAlertService::send()` after
  repeated consecutive failures for the same store, the same escalation path
  the sync engine already uses, not a second alerting mechanism.
- **Currency is per-store, never the global `payment.currency`.** A
  storefront charge is minted, stamped on the `StorefrontPaymentIntent`, and
  verified against **`stores.currency`** (`StorefrontController::
  storeCurrency()`, the single source for all three). `config('payment.
  currency')` is only a fallback for a store row with no currency at all —
  using it as the expected value at verify time (as the first cut did) makes
  every non-NGN store charge successfully and then fail verification, taking
  the customer's money with no order to refund against. Same per-record shape
  as `PaymentController::processSuccessfulPayment()`'s subscription webhook,
  which compares against `payment_transactions.currency`. Covered by
  `test_a_non_ngn_store_completes_the_initialize_to_verify_round_trip` and
  `StorefrontPaystackLifecycleTest` (a KES store, end to end).
- **The storefront charge is pinned to Paystack; nothing hardcodes the
  provider afterwards.** `PaymentService::initializeTransaction()` falls back
  to Flutterwave when Paystack's initialize returns a non-2xx, which is
  intentional for **subscriptions** and wrong for the storefront:
  `initializeFlutterwave()` takes no `$subaccount` and hardcodes
  `'currency' => 'NGN'`, so a transient Paystack 5xx used to charge the
  customer in naira into the platform's own Flutterwave balance with no
  payout split — and because `checkout()`'s verify and
  `refundUnfulfillableCheckout()` both passed a literal `'paystack'`, that
  charge could then never be verified or refunded (PG-1). The storefront now
  calls **`PaymentService::initializeStorefrontTransaction()`**, which is
  Paystack-only and throws if the admin has disabled Paystack, and every
  later lookup of that charge reads **`$intent->provider`** rather than a
  literal. Do not reintroduce a cross-gateway fallback on the storefront
  path without also giving Flutterwave a subaccount/currency equivalent.
  Pinned by `tests/Feature/StorefrontProviderPinningTest.php`, which also
  asserts the subscription fallback is still in place.
- **A storefront payment is reconciled server-side, not only by the
  customer's browser.** `StorefrontPaymentIntent.status` is a five-value
  lifecycle: `pending` → (`paid` | `consumed` | `refunded` | `abandoned`).
  `pending` and `paid` are the two **claimable** states
  (`StorefrontPaymentIntent::CLAIMABLE_STATUSES` — use it, don't compare to
  `'pending'` by hand); `checkout()` consumes either one.
  - **The webhook.** `PaymentController::processSuccessfulPayment()` looks the
    reference up in `storefront_payment_intents` **before**
    `payment_transactions` and hands a match to
    `App\Services\Storefront\StorefrontPaymentReconciler`. Before this, a
    genuine signed `charge.success` for a storefront charge matched no
    `PaymentTransaction` and was silently dropped, so the only confirmation
    path was the customer's own browser returning with intact
    `sessionStorage` (PG-2). A matching amount/currency marks the intent
    `paid`; a mismatch is refunded and alerted, same rule as the subscription
    side.
  - **The webhook deliberately does NOT create the order.** `online_orders`
    requires `customer_name` and `customer_phone`, which only the return-flow
    POST carries — the webhook has nothing but `customer_email`. Inventing
    those would hand the store an order it can't act on *and* burn the
    reference, so the genuine confirmation (whenever it arrives, even days
    later) would then be rejected as already used. Marking `paid` instead
    makes the money durable, keeps the reference claimable, and gives the
    sweep something concrete to escalate. If contact details ever move onto
    the intent at initialize time, revisit this — the webhook could then
    complete the order outright.
  - **The sweep.** `App\Console\Commands\SweepStorefrontPaymentIntents`
    (`storefront:sweep-payment-intents`, hourly in `routes/console.php`,
    window from `payment.storefront_intent_stale_minutes`, default 60)
    re-verifies every `pending` intent past the window against the provider:
    a confirmed one becomes `paid` and alerts, a provider answer of
    not-successful becomes `abandoned`, and an *unreachable* provider is left
    strictly alone (never `abandoned` — `PaymentService`'s `unknown` result
    means the money may well have moved). It then alerts once per `paid`
    intent nobody ever turned into an order, stamped with
    `reconciliation_alerted_at` so an hourly schedule doesn't re-mail the
    same one forever. A stale intent is never auto-refunded: the customer may
    still be mid-return, and a human deciding between "contact them to
    finish the order" and "refund" is the right call for money that did
    arrive.
  - Pinned by `tests/Feature/StorefrontPaymentReconciliationTest.php`.
- **A paid-but-unfulfillable confirm refunds itself.** `checkout()` prices the
  cart and re-checks availability *after* the customer has already paid at
  Paystack (nothing is reserved at initialize time — availability is only
  netted against pending orders). If stock has gone or a product was
  deactivated during that detour, `refundUnfulfillableCheckout()` verifies the
  payment really succeeded, refunds it, marks the intent `refunded`, and
  returns a 422 carrying `refunded` so the storefront can say so — never a
  bare stock error on a charged customer. It returns null (caller falls
  through to its own error) when there is nothing paid to refund, so an
  unpaid/failed reference is never refunded and its intent stays `pending`
  for a retry.
- **`paystack_reference` is prohibited on a non-Paystack order (PG-6).**
  `online_orders.paystack_reference` is unique across *every* payment method,
  and the replay guard in `checkout()` deliberately checks it regardless of
  `payment_method`. Those two facts together meant a cash/`transfer` order that
  merely *carried* a reference consumed it permanently — a customer (or
  anyone) could post `payment_method: in_store` with a reference minted for a
  real Paystack cart, get a cash order, and leave the genuine paid
  confirmation to be refused as "already used". The field now carries
  `prohibited_unless:payment_method,paystack`, so such a request 422s before
  anything is created or consumed and the reference stays spendable. The
  prohibition is on a *non-empty* value, so a client that always sends the key
  as `null` is unaffected. Covered by
  `test_checkout_rejects_a_paystack_reference_on_a_non_paystack_order` and
  `test_a_reference_refused_on_a_cash_order_is_still_usable_for_the_real_paystack_checkout`.
- **Refunds are real, but not clawed back from the store.**
  `OnlineOrderController`'s cancel-a-paid-order path now calls
  `PaymentService::refundTransaction()` (which delegates to
  `PaystackSubaccountService::refundTransaction()`), falling back to the
  original log-and-notify-the-store behaviour only if that provider call
  itself fails. **Accepted, deliberate cost:** Paystack's own refund
  behaviour on a split transaction draws the refund from DumosRx's main
  balance once the subaccount side has settled (typically within a day or
  two), not automatically clawed back from the store. This was confirmed
  with the user as an accepted v1 cost of running the platform rather than
  something to build a Transfer/Transfer-Recipient claw-back for now —
  revisit only if refund volume ever makes automating it worth the extra
  integration surface. A **successful** refund also moves the order's own
  `payment_status` to `'refunded'` (added to the `online_orders` enum by
  `2026_09_26_000003`); a **failed** one deliberately leaves it `'paid'`,
  because the money is still owed and the flag-and-notify path is what makes
  that reconcilable. Anything summing paid online orders as revenue must
  therefore treat `'refunded'` as not-revenue rather than assuming three
  values.
- **The cancel transition is committed under a row lock before the provider is
  called, and a provider "already refunded" counts as success.** The
  pending-only guard is a check-then-write, so without a lock two concurrent
  cancels (staff double-tapping, or the POS retrying a request whose response
  was lost) both read `pending`, both wrote `cancelled` and both called the
  refund API — a double payout, or, when Paystack rejected the second, a
  *correct* refund falling through to the manual-refund flag with
  `payment_status` still `'paid'` (A-82). `markFulfilled()` now takes the
  transition inside `DB::transaction()` + `lockForUpdate()` and the loser gets
  the 409, so only one caller ever reaches the provider; the refund happens
  after that commit (never with a lock held across a third-party call) and
  `payment_status` is written in its own short transaction on the outcome.
  `PaystackSubaccountService::refund()` maps an "already refunded"/"fully
  reversed" rejection to `success: true, already_refunded: true` — the money is
  back, which is the outcome asked for — and the duplicate store notification is
  suppressed for that case. A genuine failure (unknown reference, provider
  error) still falls through to flag-and-notify. Pinned by
  `tests/Feature/OnlineOrderCancelRefundLockTest.php`.

**Carbon 3 gotcha:** `diffInMonths()` (and the other `diffIn*` methods)
return a **signed** value (`$other - $this`) in Carbon 3, unlike Carbon 2's
absolute-value default. `now()->diffInMonths($pastDate) < N` is always
true (permanently negative) — this exact bug shipped and was caught before
merge in the slug-cooldown check above. Prefer `now()->lt($date->addMonths(N))`
style comparisons over `diffIn*() < N` to sidestep the sign question
entirely.

## The other unauthenticated surface (not the storefront)

Five routes sit at the top of `routes/api.php` outside every auth group, and
each now carries its own named limiter for the same Laravel-11 reason the
storefront ones do (see the next section):

- **`GET /system-configs/{key}`** (`throttle:public-read`, 120/min/IP) returns
  a value **only for the keys in `SystemConfigController::PUBLIC_KEYS`** —
  `subscription_plans`, `global_suggestions`, `require_email_verification`,
  `smartsupp_key`, `social_links`. Anything else is a **404** for everyone
  except a `super_admin` bearer token (resolved explicitly with
  `$request->user('sanctum')`, since the route is outside `auth:sanctum`). This
  matters because the sibling `PUT /admin/system-configs/{key}` stores
  arbitrary JSON under arbitrary keys: before the allow-list, every one of them
  — `referral_program`, `default_account_manager_id`,
  `storefront_rebuild_requested_at` — was world-readable. **Adding a config key
  that a logged-out client needs means adding it to `PUBLIC_KEYS` with a
  comment naming the reader**; the admin panel needs no change, because its
  requests carry a super_admin token.
- **`POST /support`** (`throttle:public-write`, 5/min/IP) — persists a
  `Feedback` row and emails every platform admin.
- **`GET /downloads/manifest`** (`throttle:public-read`) — per-platform
  installer URL, existence and size for the marketing Downloads page, which is
  anonymous by definition. It shares `DownloadsManifestService` with the
  `super_admin`-gated `GET /admin/downloads/manifest` and caches its CDN probe
  for 10 minutes (the admin endpoint deliberately does not, so an admin sees a
  live probe). The public page used to call the admin route and got a 401 plus
  a forced redirect off the site — see `docs/DOWNLOADS_MANIFEST.md` (A-94)
  before merging the two back together.
- **`GET /announcements`** (`throttle:public-read`) — the active-broadcast
  feed. It sat outside every limiter until A-108; because Laravel 11 applies no
  `throttle:api` floor, an unauthenticated poll was an unmetered full-table
  read. Its result set is also bounded by
  `BroadcastController::PUBLIC_FEED_LIMIT`.
- **`POST /logs/client-error`** (`throttle:client-error-log`, 30/min/IP) —
  writes to `laravel.log` on shared hosting, plus an `activity_logs` row when a
  token happens to be present. Every field is length-capped
  (`ActivityLogController::MAX_*`), and `details` is capped in **bytes** by
  `App\Rules\EncodedSizeAtMost` — Laravel's `max:` on an array counts elements,
  which is no defence against one key holding a megabyte.
- **`POST /auth/demo-link/consume`** (`throttle:handoff`, beside the handoff
  routes) — trades a demo store's permanent `stores.demo_access_key` for a
  fresh owner till token (`DemoLinkService::consume`, stamped with
  `X-Device-Id` like `/app/relink-code/consume`). Unknown key, `is_demo` off,
  and ownerless store all return the same 404. The key is minted and rotated
  only by `POST /admin/stores/{id}/demo-link` (`permission:impersonate_store`,
  `AdminStoreDemoLinkController`, 422 for a non-demo store), sits in
  `Store::$hidden` so sync pull never ships it, and is in
  `STORE_SYNC_FORBIDDEN_FIELDS` so a push cannot set it. Covered by
  `tests/Feature/Admin/AdminStoreDemoLinkTest.php`; design in
  `docs/ADMIN_IMPERSONATION.md#demo-login-links`. The same endpoint also
  accepts a one-time onboarding key minted by `POST
  /admin/stores/{id}/onboarding-link` (same permission and controller, 422 for
  a demo or ownerless store, `ADMIN_ONBOARDING_LINK_ISSUED` log without the
  key): held in the cache as `onboarding_link:{key}` for
  `dumos.onboarding_link_ttl_minutes` (default 30) and taken with
  `Cache::pull`, so it works once. Used, expired and unknown keys share the
  same 404. `POST /auth/demo-link/peek` (same throttle group) resolves either
  kind of key to `{ store_id, store_name }` without spending it (`Cache::get`)
  so `/start` can ask before replacing another store; same 404 rules. Covered by `tests/Feature/Admin/AdminStoreOnboardingLinkTest.php`;
  design in `docs/ADMIN_IMPERSONATION.md#one-time-onboarding-links`. A
  successful consume writes `ADMIN_DEMO_LINK_USED` / `ADMIN_ONBOARDING_LINK_USED`
  (owner, store, IP, user agent, `properties {issued_by, device_id}`); the
  onboarding cache value is `{store_id, admin_id}` and a pre-Phase-6 plain
  store-id string is still accepted (ACT-041). Covered by
  `tests/Feature/Admin/AdminSignInLinkRedemptionAuditTest.php`.
  Both endpoints also take `{ slug }` instead of `{ key }`: a demo store's
  memorable `stores.demo_slug` (`DemoLinkService::consumeSlug`/`peekSlug`).
  A slug resolves only when `! app()->isProduction()`, the store is `is_demo`
  and has an owner (its consume logs `ADMIN_DEMO_LINK_USED` like the key);
  anything else, including every slug in production, gets
  the key path's 404. Requests carrying `slug` also pass the `demo-slug`
  limiter (10/min per IP; `Limit::none()` for key requests, so the key path
  keeps only `throttle:handoff`). The slug is set or cleared through the same
  `POST /admin/stores/{id}/demo-link` with `{ slug }` (3-40 chars,
  `^[a-z0-9]+(-[a-z0-9]+)*$`, unique; empty or null clears; 422 in production
  before validation), logs `ADMIN_DEMO_SLUG_CHANGED` (description without the
  slug, DEC-088), survives `regenerate`,
  is cleared with the key by unmark-demo, and is returned in that response as
  `slug`. `GET /admin/stores/{id}/demo-link` (also `impersonate_store`, same
  limiter) returns just `{ slug }` without issuing a key, for the slug dialog,
  and logs `ADMIN_DEMO_SLUG_VIEWED` (`DemoLinkService::viewSlug`, no slug) on
  each successful read. Both slug actions are in `ActivityLog::ADMIN_ONLY_ACTIONS`.
  The slug must never be written into an activity row, because every
  `view_platform_data` admin reads them; migration
  `2026_12_30_000001_scrub_demo_slug_from_activity_logs` strips it from older
  `ADMIN_DEMO_SLUG_CHANGED` rows (run from Admin > Maintenance). It is not in the Store Fleet row any more (2026-12-29, DEC-087):
  off production a slug is a working owner sign-in, and `GET /admin/stores`
  needs only `view_platform_data`. Hidden and push-forbidden like the key.
  Covered by `tests/Feature/Admin/AdminStoreDemoSlugTest.php`,
  `tests/Feature/Admin/AdminDemoSlugAuditTest.php` and
  `tests/Feature/ScrubDemoSlugFromActivityLogsMigrationTest.php`.

`tests/Feature/PublicSurfaceHardeningTest.php` covers all of this (the
downloads manifest in `tests/Feature/PublicDownloadsManifestTest.php`) and, like
`StorefrontThrottleTest`, deliberately does not disable `ThrottleRequests`.

## Manual backup uploads: size, type, quota and retention

`Api/Web/BackupController` stores tenant uploads under
`backups/{owner_id}/` on the local disk of a **shared** host, so every limit
lives in `config/backups.php` rather than in the controller:

- `max_upload_kilobytes` and `allowed_extensions` are the `max:`/`extensions:`
  validation rules on `POST /backups/upload`. It previously validated only
  `required|file` (A-109).
- `tenant_quota_kilobytes` is enforced in `assertWithinQuota()` by summing the
  tenant's existing files before accepting a new one; over quota is a 422 on
  the `backup` field, not a 500.
- `retention_days` drives `backups:prune` (`App\Console\Commands\PruneBackups`,
  scheduled nightly at 03:00 in `routes/console.php`). It **always keeps each
  tenant's newest backup** regardless of age — a store that has not synced in a
  year still has a restore point, which is the entire point of the feature.

## Store subdomains: CORS and reserved slugs (2026-12-03, DEC-008)

- **CORS:** `config/cors.php` keeps its explicit `allowed_origins` and adds one pattern,
  `#^https://[a-z0-9-]+\.dumosrx\.com$#`, for `{label}.dumosrx.com` storefronts. `supports_credentials` is true,
  so never use `*`. The pattern refuses `http://`, a port, two-level hosts and lookalikes such as
  `koscent.dumosrx.com.evil.com` (`StoreSubdomainCorsTest`).
- **Reserved slugs:** `App\Support\ReservedStoreSlugs::ALL` (api, app, care, dev, downloads, report, www, admin,
  mail, ftp, cpanel, webmail) are service subdomains, so no store may take one as `store_slug` (and so as
  `storefronts.slug`, which is copied from it). The admin storefront editor (`AdminStoreStorefrontService::applySlug`)
  refuses one with 422 and `ReservedStoreSlugs::MESSAGE`; `GET stores/check-slug` reports it unavailable; the
  `Store` saving hook reverts it on any other write, including a sync push (which cannot 422 one field), the same
  way it reverts an unusable slug. A store already holding a reserved slug keeps it: the hook only acts on a
  change, and re-sending the same slug is a no-op. `php artisan stores:reserved-slugs` lists such stores and
  storefronts, read-only. The list must equal the web `.htaccess` exclusions and `web/lib/storefront-host.ts`
  (`ReservedStoreSlugsTest` reads `../web/public/.htaccess`).
- **Paystack return on a subdomain (A-451):** `StorefrontBranchSlugs::checkoutUrl($store, $branch, $origin)` builds
  the storefront callback. It returns `https://{brand}.{frontend_url host}` plus the clean path only when the
  request `Origin` equals exactly that server-built string and the brand slug is not reserved; otherwise
  `frontend_url` plus `checkoutPath()`, as before. The `Origin` is compared, never echoed, so it cannot redirect
  anywhere else. Storefront payments are Paystack only, and no server-built email or WhatsApp text links to a
  storefront page.

## Public storefront endpoints

`Api/Public/StorefrontController` is the only unauthenticated tenant-data
surface in the app. It is kept strictly below 350 lines by delegating to
specialized storefront services (every action resolves its branch through one
private `publishedBranch()`, which also resolves the plan's entitlements):
- **`StorefrontPresenter`**: the public payload with the plan applied at read
  time (`profile()`, `branchPayload()`, `branchSummaries()`,
  `onlinePaymentAvailable()`, `checkoutWarning()`); see "Storefront plan
  entitlements".
- **`StorefrontCatalogService`**: encapsulates product querying (`storeProducts`),
  excluding controlled substances, sorting in-stock first (`scopeInStockFirstAt`),
  landing page product slicing, paginated catalog searching with category counts,
  and owner storefront / multi-branch resolution (`resolveStorefront`, `resolveBranch`).
- **`StorefrontPublishedSlugs::all()`**: the published storefront slugs for the static
  export (`GET /storefront-slugs`), moved out of `StorefrontCatalogService` (2026-12-26)
  to keep it under 350 lines; unchanged behaviour.
- **`StorefrontPaymentService`**: encapsulates Paystack transaction initialization,
  payment intent creation, idempotency/reference verification, and unfulfillable
  order refunds.
- **`StorefrontCheckoutService`**: encapsulates live stock availability calculations,
  atomic cart pricing, and transactional order placement.
- **`StorefrontInteractionService`**: encapsulates order status tracking (`trackOrder`,
  with customer name masking) and customer prescription document upload (`uploadPrescription`).

Public endpoints:
- `GET /storefront-slugs`: lists all published slugs for static site generation.
- `GET /storefront/{store_slug}`: returns landing page storefront data (brand profile,
  branches list, selected branch data, featured products capped at
  `MAX_STOREFRONT_PRODUCTS` (50), `product_count` (the uncapped total of the branch's
  online-visible products, same `storeProducts()` filter, added 2026-11-13 so the home
  page's "View all N products" is real), payment availability).
  Supports `?branch=<id>` and `?group=sizes` (dishes, see "Storefront size-group cards").
- `GET /storefront/{store_slug}/products`: paginated catalog endpoint supporting
  search (`?q=`, matching name, generic name, barcode or `variant_group`), category filtering
  (`?category=`), branch scoping (`?branch=`), page numbers (`?page=`), and facet counts
  (`categories`). Throttled under `storefront-read`. Every product carries `variant_group`
  (additive, 2026-12-26). See "Storefront size-group cards" for `?group=sizes`.

### Transfer details as fields (2026-12-29)

- `storefronts` gains nullable `transfer_bank_name` (100), `transfer_account_number`
  (34, IBAN length), `transfer_account_name` (120) and `transfer_note` (text,
  mobile money or other ways to pay), migration
  `2026_12_29_000002_add_transfer_details_to_storefronts`. No backfill: the web form
  suggests a split of the old text and the row changes only when a super admin saves.
- **`payment_instructions` stays the one text every reader uses** (public `show`
  payload, checkout, `checkoutWarning()`, the order lookup, old storefront builds).
  `StorefrontTransferDetails::resolve()`, called from `StorefrontStyleService::apply()`
  so the admin and owner paths agree: any `transfer_*` in the request (merged over
  the saved fields) rewrites it as "Bank: …", "Account number: …", "Account name: …"
  (each only if filled), a blank line, then the note; labels follow the storefront's
  `locale` (`en`/`fr`, French uses "Banque :"), and a `locale`-only change recomposes
  when fields are saved. All empty → `null` (transfer hidden, as before). Sending
  `payment_instructions` without any `transfer_*` (an old admin tab, or the owner's
  `PUT /app/storefront-settings`, which never validates the fields) wins and, when
  the text differs from the saved one, nulls the four fields so the two never
  disagree; the same text resent (today's admin form sends it on every save) keeps
  them. Text and fields in one save: the fields win.
- Only the admin `PUT …/storefront/settings` accepts the fields
  (`StorefrontTransferDetails::rules()`: account number `^[0-9A-Za-z \-]{4,34}$`,
  note ≤600). The composed text cannot pass 1000 characters at those maxima, so
  there is no separate composed-length check.
- **Before the migration runs** (deploys do not migrate), `Storefront::hasTransferColumns()`
  (memoised `Schema::hasColumn`) makes `resolve()` drop the fields but still compose
  `payment_instructions`, so a save succeeds and the admin payload returns `null`
  fields. Not synced: `storefronts` is server only.

### Storefront size-group cards (2026-12-26)

Spec: `docs/superpowers/specs/2026-12-26-storefront-size-group-cards-design.md`.
- `?group=sizes` on the catalog endpoint (`StorefrontSizeGroupCatalog::paginate()`, called
  from `StorefrontCatalogService::paginateProducts(groupSizes: true)`) pages by dish: one row
  per `variant_group`, plus one per product whose `variant_group` IS NULL (grouped on
  `variant_group` and `CASE WHEN variant_group IS NULL THEN id END`, so NULLs never merge).
  `meta.total`, `per_page` and `last_page` count dishes, and a group is never split across
  pages. A dish is in stock first when any size is (`track_stock = 0` or stock on hand at
  the branch), then sorted by `LOWER(variant_group or name)`, then id. The stock totals
  joined for that sort sum only the matching listed products' batches at this branch or
  with NULL `store_id`, not the whole `stock_batches` table (the endpoint is hit on every
  search keystroke).
- Sizes are matched to their dish by the database, not PHP: the size query selects
  `size_group_key`, a `CASE WHEN products.variant_group = ? THEN ?` over the page's group
  values, so each size takes the group value it equals under the column collation, the
  same comparison the `GROUP BY` used. On MySQL (`utf8mb4_unicode_ci`) `crème` and `creme`
  are one group; a PHP `groupBy('variant_group')` would drop the sizes spelt differently.
  Only NULL group values are skipped (strictly), so a group literally named `"0"` keeps
  its sizes. The accent merge was checked on local MySQL with literal rows only; the
  feature tests run on SQLite, whose binary collation keeps the two spellings apart.
- Search and category filters decide which dishes appear (a match on any one size brings
  the dish); the dish then carries every listed size of the group from `storeProducts()`,
  unfiltered, including sizes in other categories than the one filtered on, each with its
  own active add-ons. The grouped item is the cheapest size's normal product payload plus
  `sizes` (every size, by price, then size label, then name); an ungrouped item has no
  `sizes` key. Category counts use `StorefrontSizeGroupCatalog::DISH_COUNT_SQL` (also
  the listing cap's slot count) only with the flag.
- Compatibility: without the flag the response is unchanged apart from the extra
  `variant_group` field, so older cached web bundles keep their flat list. `ids=` (cart
  repricing, live featured) always returns flat rows, even with the flag.
- Landing (2026-12-28): `GET /storefront/{slug}?group=sizes` returns `products` by dish
  (`StorefrontCatalogService::getLandingDishes()` -> `StorefrontSizeGroupCatalog::top()`, the
  same dish query and size hydration as `paginate()`) and `product_count` by dish
  (`listedProductCount()`). The 50-item cap is a `LIMIT` on dishes, so a dish is never shown
  with only some of its sizes. Order: any size in stock first, then `SUM` of the sizes'
  best-seller scores (`BEST_SELLER_SCORE_SQL`), then dish name, then id. The stock totals are
  restricted to the plain listing's ids, not the ranked query, so the sales aggregates run
  twice per request as on the flat path. Sizes tying on price, label and name sort by id. Without the flag the
  landing payload is unchanged (per size, `product_count` by size). `featuredProductIds()`
  hashes the top 8 dishes. Coverage: `tests/Feature/StorefrontLandingSizeGroupsTest.php`.
- `GET /storefront/{store_slug}/logo` (A-456, 2026-12-05): the store logo as image bytes, for the
  storefront's tab icon and `og:image`. Logos are stored as base64 data URIs (`stores.logo_url`,
  `storefronts.logo_url`), which a crawler cannot fetch. `StorefrontLogo` takes the same source as the
  payload's `logo_url` (`storefront ?? branch`) and serves it only when it is a base64
  `data:image/(png|jpeg|webp|gif)` URI of at most `SyncPayloadMapper::MAX_LOGO_BYTES` whose bytes
  `getimagesizefromstring` reads as that same type; SVG, other types, mislabelled bytes, https logos and
  unpublished stores (`publishedBranch()`) are 404. `cache.headers:public;max_age=86400;etag` adds the
  `Cache-Control`, ETag and 304; `SecurityHeaders` adds `nosniff`. No CORS is needed (`<img>`/`<link>`).
  The profile payload carries `logo_image_url`, the absolute URL (from the request host the web build
  fetched) with `?v=` the first 12 hex of the logo's sha1, so a changed logo is a new URL for browsers and
  WhatsApp; null when nothing would be served. Additive, old clients ignore it. Throttled under
  `storefront-read`.
- `GET /storefront/{store_slug}/orders/{identifier}`: public order tracking endpoint returning
  fulfillment status and order summary with masked customer name. Throttled under `storefront-read`.
- `POST /storefront/{store_slug}/prescriptions`: public prescription upload endpoint storing
  document and medication notes, triggering staff notification. Throttled under `storefront-order`.
- `POST /storefront/{store_slug}/checkout/initialize`: initiates Paystack online payment.
- `POST /storefront/{store_slug}/checkout`: completes order placement.

Three things about it are easy to undo by accident:

- **Every route carries its own named limiter.** Laravel 11 dropped
  `throttle:api` from the default `api` group and `bootstrap/app.php`
  deliberately does not call `throttleApi()` (a platform-wide floor would
  change every other route as a side effect), so a new public storefront route
  with no `throttle:` group is completely unmetered. Current groups:
  `storefront-read` (120/min/IP, GETs including products and order tracking),
  `storefront-order` (5/min/IP, order placement and prescription uploads),
  `storefront-checkout` (15/min/IP, the Paystack initialize step).
  `tests/Feature/StorefrontThrottleTest.php` asserts all public routes and
  deliberately does **not** disable `ThrottleRequests` — `StorefrontControllerTest`
  does, which is exactly why this gap was invisible for so long, so add
  limiter coverage there, not here.
- **The provider webhook routes carry `throttle:webhooks` (PG-8).**
  `POST /webhooks/paystack` and `POST /webhooks/flutterwave` sat outside every
  limiter, which under Laravel 11 means completely unmetered — each call runs an
  HMAC-SHA512 over the raw body and a `provider_reference` lookup, so an
  unauthenticated flood was free CPU and free queries. The limiter is
  **300/min/IP, deliberately loose**: a provider legitimately bursts (a
  settlement batch, a replay of a backlog after an outage) and a 429 just makes
  it redeliver forever. Don't tighten it toward the 5-15/min the storefront
  limiters use. Asserted by `tests/Feature/PaymentRouteThrottleTest.php`, which
  checks both routes carry the group *and* that the limit stays generous.
- **`storefront-read` is generous on purpose.** The static-export build pulls
  the slug list plus every storefront from one GitHub runner IP in a single
  pass, about two requests per store. 120/min leaves headroom for roughly 50
  live storefronts; past that, raise it or give the build pipeline a token
  before deploys start 429ing.
- **Catalog and stock are scoped by `store_id`, not just the owner's
  `user_id`.** Multi-store is a supported, plan-gated state and one owner's two
  storefronts are separate shops. `storeProducts(Store)` is the single helper
  both `show()` and `priceCart()` use; it tolerates legacy `store_id IS NULL`
  rows from before the 2026-08-14 backfill. `availableQuantity()` scopes the
  `StockBatch` sum the same way **and** subtracts everything already committed
  to `pending` online orders — online orders don't deduct stock at placement
  (POS staff do, on fulfilment), so without that subtraction the last unit
  sells to everyone who asks. `checkout()` re-runs the check inside its
  transaction after a per-store `lockForUpdate()`, which is what makes it hold
  under REPEATABLE READ. It counts active batches with no expiry or
  `expiry_date >=` the store's local date (`now($store->timezone ?: 'UTC')`),
  the till's rule (sellable through the expiry date, A-574, DEC-090). The
  catalog's `stock_quantity` / `in_stock` sums still ignore expiry and
  `is_active` (A-575). The server never rejects a till's sale for expiry.

`OnlineOrderController::markFulfilled` is the other half of that lifecycle:
only a `pending` order can transition (409 otherwise, so the client's retry is
safe), and `payment_status` is only promoted to `paid` when the caller passes
`payment_confirmed: true`. The POS client writes its local sale and stock
deductions **inside one transaction, before** calling this endpoint — don't
re-invert that ordering; see `docs/FIXED_BUGS.md` (SF-P2-5) for what the old
order cost.

## Outbound third-party API calls

Convention: `Illuminate\Support\Facades\Http::withToken(...)`, never a raw
`curl`/`GuzzleHttp` client — see `AdminPlatformService::getRecentErrors()`
(Sentry) or `RebuildStorefrontIfDirty` (GitHub) for the pattern (short
`->timeout()`, try/catch, log-and-continue on failure rather than throwing).
Credentials go in `config/dumos.php` (a project-specific config file, this
app doesn't use `config/services.php`) reading from `.env` via `env()` —
never call `env()` directly outside a config file. There is **no confirmed
queue-worker process running in production** (no `queue:work` in any
schedule/cron, no Horizon, no supervisor config — `QUEUE_CONNECTION=database`
is set but nothing has been confirmed to drain the `jobs` table on the
shared host): don't dispatch a `ShouldQueue` job for something that must
actually run — do it synchronously (fast, timeout-guarded) or via
`routes/console.php`'s `Schedule::command(...)`, which the OS cron does
reliably run.

**The payment services are no exception, and they are the ones that matter
most.** Guzzle's default request timeout is 0 — wait forever — and every
Paystack/Flutterwave call went out that way while every other outbound call in
the app carried a short one (A-81). `POST /storefront/{slug}/checkout/initialize`
is unauthenticated, so a blackholed provider socket pinned a PHP-FPM worker per
hung checkout until the pool (small, on shared hosting) was gone and the whole
API — sync included — stopped answering. Both `PaymentService` and
`PaystackSubaccountService` now funnel every call through a single private
client factory carrying `->timeout(10)->connectTimeout(5)`; add new calls
through that factory, never a bare `Http::withToken(...)`.
`tests/Feature/PaymentProviderTimeoutTest.php` asserts that at the source level
(the options are invisible on a faked request, so behaviour alone can't pin it).

**A verification that never reached the provider is `unknown`, not failed.**
`verifyPaystack()`/`verifyFlutterwave()` catch `ConnectionException` and return
`['success' => false, 'unknown' => true]`, and consumers must branch on that
*before* their failure handling: the money may well have moved, so the correct
answer is "we don't know yet" — a **503**, no order booked, no
`PaymentTransaction` marked failed (`failTransaction()` on a timeout would
declare a possibly-successful payment dead) and a message telling the customer
not to pay again. `StorefrontController::checkout()` and
`SubscriptionController::verifyPayment()` both do this.

**Mail is always `Mail::to(...)->send(...)`, never `->queue(...)`** — a
direct consequence of the constraint above, stated as its own rule because a
`->queue()` call fails *silently*: nothing checks a return value, nothing
inspects the `jobs` table, and the caller still reports success. The last two
`->queue()` call sites were converted on 2026-09-26:
`AdminAlertService::send()` (the sync engine's own superadmin
failure-escalation path — the mechanism meant to surface *other* silent
failures) and `Api/Admin/MailController::send()` (the admin broadcast-email
feature, which additionally returned "Emails have been queued for sending"
unconditionally).

**Five mailables still `implement ShouldQueue`** (`WelcomeEmail`,
`AdminCustomMail`, `AdminNotification`, `PasswordResetEmail`,
`PasswordChangedEmail`) despite every call site using `->send()` — and
Laravel's `Mailer::sendMailable()` queues any `ShouldQueue` mailable
regardless of which method the caller used, so this is **not** actually
inert code the way it looks. It only sends immediately today because
**production's `.env` sets `QUEUE_CONNECTION=sync`** (confirmed 2026-10-01;
the sync driver executes a "queued" job in the same request, so a mailable
never actually reaches the `jobs` table) — not because the interface is
dead weight. The repo's own `.env.example`/local `.env` both default to
`QUEUE_CONNECTION=database`, which *would* reproduce the exact silent-loss
failure mode this rule exists to prevent, for any of these five mailables,
the moment someone "fixes" that drift between local and production without
also removing `ShouldQueue` or adding a real worker. Confirmed via a
2026-10-01 investigation that attempted to add `ShouldQueue` to
`SuperAdminAlertMail` for the same (reverted) reason — see `docs/KNOWN_BUGS.md`'s `A-125`. Copy the `->send()` pattern from
`RegistersAccounts`/`RecoversPasswords`/`SendEndOfDaySummaries` for any new
mail path, and don't add `ShouldQueue` to a mailable here on the assumption
that it's a no-op — it is only a no-op because of this specific, fragile
production config.

**Corollary — never `->send()` inside an open transaction.** Because the send
is synchronous, a slow or unreachable SMTP server holds the transaction (and
every `lockForUpdate()` row lock it took) open for the full mail timeout. This
is what A-110 was: `SyncActivityRecorder::touchStoreLastSyncAt()` fired the
first-sync admin alert before push()'s outer `DB::commit()`, so the client's
batch timed out and retried against still-locked rows. The method now returns
the first-synced `Store` and `push()` calls `sendFirstSyncAlert()` *after* the
commit; `tests/Feature/SyncFirstSyncAlertTest.php` pins that by asserting
`DB::transactionLevel()` at `MessageSending` time. Any new mail call on a
write path has to sit after the commit, not inside it.

## Broadcast emails (`broadcasts.send_email`)

### Staff email uniqueness (A-397)

A users UPDATE in `SyncController::push` whose `email` another live account holds
(case-insensitive) is refused with `email_in_use` before any write, instead of failing
on `users_email_unique` at every retry. Archiving a user suffixes its email with
`_del_<ms>`, so an archived account does not hold its address. `GET /app/staff/email-available`
(`StaffEmailController`) answers the same question for the till's online pre-check.

A blank staff email in a `users` push (what a till that has not updated sends for a staff account with no email) is stored as `NULL` by `PushPayloadNormalizer`, because `users.email` is unique and two empty strings collide while two `NULL`s do not (`SyncPushStaffBlankEmailTest`). Retire this once every active device runs the client that already sends `NULL` (A-422).

### Admin email campaigns (`POST /admin/mail/send`)

`MailController::send()` delegates to `App\Services\Admin\AdminMailService`.
`target_type` is one of `all`, `store_owners` (roles `store_owner`/`admin`),
`staff` (everyone who is neither an owner nor platform), `platform_admins`
(`super_admin`/`platform_admin`/`agent`) or `specific` (`user_ids`) or `custom` (up to 100 typed `emails`, any address, deduplicated
case-insensitively, not tied to a user). Every
audience skips null emails and the `@local.dumosrx.com` placeholder addresses
auto-generated for staff, which the old "all" send used to mail and bounce.
Roles are matched on the `users.role` string column only. `is_html: true` sends the body as HTML,
cleaned by `App\Support\EmailHtmlSanitizer`, a hand-written DOM filter, not an
allow-list: it removes script, style, svg, math, template, iframe, frames, forms and
embeds, `on*` handlers and `javascript:`/`data:` URLs (also in srcset/background),
and keeps inline styles unless they carry script URLs, `@import`, comments or
CSS escapes. Only a super_admin can send, so this is defence in depth; move to
`symfony/html-sanitizer` before any lower role may send HTML. Audiences skip
inactive users. `GET /admin/mail/recipient-count?target_type=` returns how many
a roster audience would reach (not `specific` or `custom`), for the confirmation dialog.
`POST /admin/mail/preview` renders the real template (and sanitiser) and sends nothing;
`POST /admin/mail/test` sends one email to one address. All three are super_admin only. Old admin
bundles that send only `all`/`specific` and no `is_html` still work unchanged.

**Placeholders.** `App\Support\EmailPlaceholders` fills `{{name}}`, `{{first_name}}` and
`{{store_name}}` per recipient in both subject and body, for every audience. Inner whitespace
and case are ignored (`{{ Name }}`); `{{user}}` and the percent forms `%name%`, `%first_name%`,
`%store_name%`, `%user%` are aliases. Percent forms match only those exact names, so "50% off"
is never touched; an unknown `%foo%` is plain text and is not reported. Store: the owner's
oldest owned store (`created_at`, then `id`; store ids are UUIDs), else `users.store_id`
(`employerStore`) for staff. Fallbacks: blank name or first name -> "there", no store ->
"your store"; `custom` addresses always get the fallbacks. Substitution is one pass, so a
value that looks like a token is not expanded again. HTML bodies get `e()`-escaped values and
the sanitiser still runs afterwards at render; plain bodies get raw values because the view
escapes the whole body with `nl2br(e())`; subject values have CR/LF collapsed to spaces.
Unknown `{{...}}` tokens are left as typed. Preview and test use `EmailPlaceholders::SAMPLE`
(Ada Obi / Ada / Sample Store) and return `unknown_placeholders` and `sample_values` (preview in
`data`, test in `data` alongside the message). A body with no tokens is sent byte-identical.

A broadcast (`Broadcast`, `BroadcastController`) is delivered in-app by
default: `client/` polls `GET /announcements` and renders a banner or a bell
notification. `broadcasts.send_email` (nullable boolean, default `false`)
additionally emails it. `BroadcastController::store()` delegates to
`App\Services\Admin\BroadcastEmailService::sendForBroadcast()`; the controller
itself holds no sending logic.

- **Store owners only, never staff.** Recipients are resolved as
  `User::whereHas('stores')` — i.e. the user actually owns a row in `stores`
  (`stores.user_id`), the same ownership relation the multi-tenancy model is
  built on. `hasRole('admin')` is deliberately **not** the test: `admin` is
  also a real assignable *staff* role, so it would pull in non-owners. Any
  address ending in `@local.dumosrx.com` is then excluded, because
  `StaffController::store()` auto-generates exactly that placeholder for staff
  accounts created without an email — mail to it would only bounce. Skipped
  recipients are silently dropped, never an error.
- **Target types.** `specific` narrows to the named `user_ids` (a staff id
  named there resolves to nothing and is skipped); `all`, `pharmacies` and
  `stores` all resolve to the same set once the store-owner filter is applied,
  which mirrors `index()`'s in-app targeting where `pharmacies`/`stores` are
  the store-owner-facing types.
- **Fires once, at creation, never on update.** `update()` persists the flag
  but never sends — flipping `send_email` on an existing broadcast, or editing
  its text, must not re-mail everyone who already received it. The admin
  panel's edit dialog therefore renders the toggle disabled with that
  explanation. If a resend is ever genuinely wanted, the answer is a new
  broadcast, not a new code path here.
- **Expired/inactive broadcasts send nothing.** The service re-checks the
  record through `Broadcast::scopeActive()` (`is_active` **and**
  `expires_at` null or in the future) before sending, so a broadcast created
  already-dead is silently skipped.
- **No new mailable.** It reuses `AdminCustomMail` (`title` as subject,
  `message` as body) via `Mail::to(...)->send(...)` per the rule above,
  chunking recipients 100 at a time and catching per-recipient failures with a
  `Log::error` — the same shape as `Api/Admin/MailController::send()` and
  `AdminUserService::bulkNotify()`. Those paths have no extra throttling and
  neither does this one.
- **Two compose-time companions, neither of which creates a `Broadcast`.** Both
  live in the same `announcements` route group, so they inherit its
  `auth:sanctum` + `permission:send_notifications` gate unchanged (nested
  inside the outer `permission:manage_platform` group) — there is no extra
  throttling, matching `mail/send` and `users/bulk-notify`, and none was
  added: the gate is the control. The platform admin delegation work
  replaced the group's prior `role:super_admin` with `permission:send_notifications`,
  so a `platform_admin`/`agent` holding that permission reaches them too.
  The group briefly also carried `subscription:broadcast_create`, a tenant
  subscription-feature-flag gate that was dead code under `role:super_admin`
  (only `super_admin`, who bypasses `CheckSubscription` entirely, ever
  reached it) and was never actually seeded on any plan tier
  (`SystemConfigSeeder` has no `broadcast_create` key anywhere) — so once
  `role:super_admin` was dropped it became a permanent, unconditional 403 for
  every `platform_admin`/`agent`. Removed entirely rather than patched: this
  is an authorization concern and `permission:send_notifications` is already
  the real, functional control, with no `subscription:*` gate paired with a
  role/permission check anywhere else in this file.
  - `POST /admin/announcements/preview-email` (`previewEmail()` →
    `BroadcastEmailService::renderPreview()`) takes `title`/`message` and
    returns `{subject, html}`, where `html` is
    `(new AdminCustomMail(...))->render()` — the **real** mailable, not a
    re-implementation, so the preview can't drift from what ships. Sends
    nothing. The admin panel renders it into a fully sandboxed
    (`sandbox=""`) `srcDoc` iframe in the create dialog.
  - `POST /admin/announcements/test-email` (`sendTestEmail()` →
    `BroadcastEmailService::sendTest()`) takes `title`/`message`/`email` and
    sends exactly **one** `AdminCustomMail` via `Mail::to($email)->send()` to
    that one validated address. It never touches the store-owner recipient
    query, so no real recipient can be reached, and because it writes no
    record it leaves the fires-once-at-creation rule untouched. A send failure
    is a `Log::error` + 500, not a silent success.
- Coverage: `tests/Feature/Admin/BroadcastEmailTest.php` (the broadcast send
  itself) and `tests/Feature/Admin/BroadcastTestEmailTest.php` (preview +
  test-send: one mail to the named address, no `Broadcast` row, no store owner
  reached, 401/403 without admin auth, and recipient-email validation).

## Migrations: the test suite cannot tell you whether one will apply (2026-10-07)

The whole suite runs on **SQLite**. SQLite has no index key-length limit, no
storage engines, and a far looser view of column types than MySQL — so a
green suite says nothing about whether a migration can be applied to the
production database. This is not hypothetical: `create_sync_commands_table`
passed 1165 tests and then died on the live box, four bytes over the server's
key limit, *after* two sibling migrations had already applied. MySQL DDL is
not transactional, so a mid-migration failure leaves a half-built schema and
an unrecorded `migrations` row, which blocks every later migration until
someone cleans it up by hand.

**Budget every index at 3072 bytes under utf8mb4**, i.e. four bytes per
character — InnoDB's limit in DYNAMIC row format, which is what both
databases now use:

| declaration | indexed bytes |
|---|---|
| `uuid('x')` → `char(36)` | 144 |
| `string('x', 64)` | 256 |
| `string('x', 191)` | 764 |
| `string('x')` (default is 191, set in `AppServiceProvider`) | 764 |
| anything non-character | small, treat as 8 |

`tests/Feature/SchemaIndexKeyLengthTest.php` enforces this by parsing the
migration source, and names the limits of that approach in its own docblock.
3072 bytes is 768 characters across one index, so in practice anything close
to it is worth questioning on design grounds long before the server's
opinion matters. **Do not relax the budget to make an index fit** — shorten
the column, which is almost always the right-sized change anyway.

**The budget was 1000 until 2026-10-07, and the history matters.** 1000 is
MyISAM/Aria's limit, and it is the number production reported when
`['store_id', 'device_id', 'status']` with `device_id` at 191 came to
144 + 764 + 96 = **1004** and the migration died four bytes over. Chasing
that limit is what uncovered the real problem: `config/database.php` had
`'engine' => null`, the host's `default_storage_engine` is MyISAM, and so
**all 63 production tables were MyISAM** — meaning every transaction,
savepoint and row lock in this codebase was a silent no-op in production
while every SQLite-backed test passed. Both databases are now InnoDB and
`'engine' => 'InnoDB'` is pinned (and guarded by
`tests/Feature/DatabaseEngineIsPinnedTest.php`, since a null engine fails
invisibly). Full account: `docs/FIXED_BUGS.md` A-179 and A-178b.

**The MyISAM era left a second, still-live legacy: production declares NO
foreign keys, so every `constrained()` / `cascadeOnDelete()` / `nullOnDelete()`
in the migrations is fiction there.** MyISAM parses and discards FK
definitions, and the InnoDB conversion was `ALTER TABLE … ENGINE=InnoDB`,
which does not create a constraint that was never created. Measured directly
on production 2026-10-19: `SELECT COUNT(*) FROM
information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA =
DATABASE()` returns **0**.

So **never write code whose correctness depends on a declared foreign key.**
Concretely: anything reading `Schema::getForeignKeys()` returns an empty graph
on production; DB-level `ON DELETE CASCADE` and `SET NULL` never fire; and a
dangling FK value is simply never rejected, which is why a dead `user_id` sits
in production rows today without anything complaining. If a cleanup, cascade
or integrity guarantee matters, express it in PHP against an explicit,
introspected table list — the way `AdminStoreDeletionService::storeScopedTables()`
already does — not by trusting the schema to enforce it.

**And this is the same trap as the engine one, which is why it is filed here
rather than in one bug entry: the test suite is STRONGER than production.**
SQLite honours the migrations' `constrained()`, so an FK-dependent code path
passes every test and does nothing in the field. A-179 was the transaction
version of this; A-292 (`docs/FIXED_BUGS.md`) is the foreign-key version (the
store purge's user-level cascade). Assume any third instance is also invisible
to CI, and when a guarantee is load-bearing, write a test that removes the
capability SQLite provides for free rather than one that relies on it.
**`Schema::withoutForeignKeyConstraints()` is a no-op under `RefreshDatabase`:**
SQLite ignores `PRAGMA foreign_keys` inside the already-open test transaction,
so the engine keeps cascading. To test FK-free behaviour, set the PRAGMA off
before the test transaction opens, as `tests/Feature/Admin/AdminStorePurgeUserRowsTest.php`
does by overriding `beginDatabaseTransaction()`. Restore it on the stored PDO,
`RefreshDatabaseState::$inMemoryConnections['sqlite']->exec('PRAGMA foreign_keys = ON')`,
not with `DB::statement()`: RefreshDatabase's rollback callback runs first and
disconnects, so `DB::statement()` lands on a throwaway reconnected `:memory:`
database and every later test class inherits enforcement OFF. For a single
case, `UnresolvedReferenceServiceTest::withForeignKeysOff()` (commit, flip,
clean up, flip back on the same connection, re-begin) is the other correct shape.

**Two engine rules that follow from it.** Never leave `'engine'` unset — a
new table silently inherits whatever the host prefers. And if you ever
convert a table, pass `ROW_FORMAT=DYNAMIC` explicitly rather than trusting
`innodb_default_row_format`: InnoDB's COMPACT format caps an index at 767
bytes, and `device_stock_reports`/`device_queue_reports` carry a 908-byte
unique key that would have failed.

**Before shipping a migration**, read it back against the table above. A
migration is the one change in this repo that the test suite cannot verify
for you.

## The deploy does not run migrations — it refuses to call the release done (A-210)

`.github/workflows/deploy-backend.yml` is FTP-only: there is no SSH on this
host, so code arrives by file sync and schema does not. That gap shipped
`admin_till_codes` to production on 2026-10-09 with its table absent, and
broke till-code generation again on dev the next day against
`code_encrypted`.

**What now happens.** `GET /api/v1/health?schema=1` returns `schema_current`
— one boolean from `AdminMaintenanceService::migrationStatus()`. The deploy
curls it right after the FTP sync and **fails the job** with a `::error::`
pointing at Admin → Maintenance when it is anything but `true`. The red X on
the commit is the alert; nobody should meet a pending migration as a 500.

- **Dev gets the same gate (2026-11-17).** `deploy-dev.yml` runs the same `schema_current` check against `api.dev.dumosrx.com` after its FTP sync, and its frontend job `needs` the backend job. Before that, a merge that added a migration let dev's frontend build start while the API was mid-release and 500ing, so a static build failed with `API returned HTTP 500` for the demo storefront. Now a pending migration stops the dev release at the backend job with a pointer to Admin > Maintenance; run the migration there and re-run the workflow. Code that depends on a brand-new table should also degrade while it is missing (`StorefrontBranchSlugs` does), so the window between the file sync and the migration is not a public 500.
- **The deploy deliberately does not apply migrations.** An unattended
  `migrate --force` from CI against shared hosting, with no snapshot step and
  only a syntactic destructive-pattern scan, is a blast radius the founder
  should accept knowingly rather than inherit from a workflow edit. Detect,
  refuse, and let a human press the existing Maintenance button.
  `HealthSchemaGateTest::test_the_deploy_workflow_does_not_run_migrations_itself`
  pins that; changing it is a decision, not a refactor.
- **`?schema=1` is opt-in because `/health` is hot.** Every till hits it to
  anchor its clock (`client/lib/licensing/server-clock.ts`), and the
  comparison costs two queries plus a scan of ~162 migration files.
- **It reports no names and no count.** The endpoint is public; a migration
  filename is a release note nobody outside needs. An unreadable `migrations`
  table reports `false`, never `true` — "don't know" must gate a deploy
  exactly like "behind".
- **Override the URL** with the `API_HEALTH_URL` repository variable if the
  API moves; the workflow falls back to the production health URL.

The human-facing surfaces are unchanged and still the place to act:
`GET /admin/maintenance/migrations`, `POST /admin/maintenance/migrations/run`
(both `role:super_admin`), the Operations "Database schema" card and the
Maintenance "Pending migrations" panel.

## A column a release adds must not be written unconditionally (A-225)

The deploy above detects a schema that is behind, but it detects it *after*
the FTP sync. On FTP-only hosting code and schema can never land at the same
instant, so between the upload and someone pressing Maintenance → Run there
is always a window in which the new code is live against the old schema. A
write to a column that window has not created yet is a hard 500, not a
degraded feature — that is exactly how `admin_till_codes.code_encrypted` took
down till-code generation on dev on 2026-10-10.

**So: any change that adds a column and writes to it must tolerate the column
being absent**, degrading to whatever the pre-migration rows already do.

The worked example is the sync engine. `PullPager::applyPullCursor()`
and `PushRowWriter::stampSyncedAt()` probe `Schema::hasColumn()` before
touching `_synced_at`, each behind its own array cache, because the probe is a
real INFORMATION_SCHEMA round trip Laravel does not memoize. Follow that
idiom, not a new one. `AdminTillSessionService::newCodeAttributes()` is the
small version: one nullable `$hasEncryptedColumn` on the service, resolved
once per instance, omitting `code_encrypted` from the insert when it is not
there. The code still issues with its hash; it is simply not recoverable
later, which `revealAll()` already reports as `null` for rows predating the
column. Both writers (the controller and `admin:till-code`) call that one
method, so there is a single place to delete when the shim retires.

- **The read side usually needs nothing.** `$row->code_encrypted` on a model
  whose table lacks the column is just a missing attribute — `null` — so a
  falsy check covers it. Explicit `->get(['code_encrypted'])` or a raw
  `select` does *not*; don't name the new column in a column list. **A `where`
  on the new column is not a read that "needs nothing"** either: it is SQL that
  names the column and 500s on MySQL, which is how A-208's `scopeActive()` broke
  till login, `mine`, the issue cap, `revealAll`, revoke and `admin:till-code`
  for the window before its migration ran.
- **Retirable when** every host the release reaches has run
  `2026_10_10_000001_add_code_encrypted_to_admin_till_codes` (and, for the
  `expires_at` probe in `AdminTillCode::scopeActive()` and
  `newCodeAttributes()`, `2026_11_17_000002_add_expires_at_to_admin_till_codes`). The health gate
  makes that checkable: `GET /health?schema=1` reporting `true` on production
  and dev is the signal to drop the probe.
- **The alternative, and when to prefer it:** split the change across two
  deploys — migration-only release first, run it, then the release whose code
  writes the column. That needs no shim at all and is the better choice when
  the write cannot degrade gracefully (a `NOT NULL` column, a column the
  feature is meaningless without, a unique index the code depends on). The
  probe is for when the feature can lose one property and still work; two
  deploys are for when it cannot. Choose deliberately.
- **A new *table* has no middle ground.** Four of the five unreleased
  migrations (`device_stock_reports`, `device_queue_reports`, `sync_commands`,
  `admin_till_*`) are `Schema::create`; against a behind host the whole
  feature 500s and no probe helps. The deploy gate is the only mitigation —
  which is why it fails the job rather than warning.
- **A new table added to the pull list is the exception.** One missing table
  in `SyncController::pull()` 500s every till's pull, not one feature, so the
  pull drops `inventory_units` while `Schema::hasTable` says it is absent
  (`SyncPullBeforeDeviceMigrationTest`, A-482). Retire the probe once
  `2026_12_23_000002_create_inventory_units_tables` has run on every host.

## Testing

```
php artisan test                            # 1167 passing as of 2026-10-07 — treat any drop as a regression
php -l path/to/File.php                     # quick syntax check for a single file
```

**MySQL concurrency harness (`tests/Concurrency`, opt-in).** SQLite cannot
show row locks, gap locks or deadlocks, so races between two tills are tested
against real MySQL with two worker processes:
`DUMOS_MYSQL_CONCURRENCY=1 php artisan test tests/Concurrency` (about 2.5
minutes, 100 iterations per scenario). It creates and drops its own scratch
database, `dumosrx_concurrency_test`, and refuses any other name; it never
touches `dumosrx`. Without the env var every test skips. Each scenario prints
one `[concurrency]` line (outcomes, retried transactions, InnoDB deadlocks,
lock-wait timeouts) and fails on any deadlock, even one a retry hid. Run it
after changing lock order or transaction scope in sync push, allocate,
complete or claim. A-478 to A-481 were found this way.

**A test that commits past its own transaction cleans up with
`deleteCommittedStore($storeId)`** (`tests/TestCase.php`). A few tests commit
on purpose to insert orphans with SQLite foreign keys off, so
`RefreshDatabase` cannot roll back their setUp data. The helper deletes the
store's rows from every table with a `store_id` (the purge sweep's rule, so a
new server-only per-store table such as `store_status_snapshots` is covered
without editing each test), then the store; users stay the caller's job.

**Setting an env var inside a test means writing all three channels.**
`env()` resolves through phpdotenv's default adapter chain, and the order is
`ServerConstAdapter` (`$_SERVER`) **first**, then `EnvConstAdapter` (`$_ENV`),
then `PutenvAdapter` — the first adapter that holds the name wins. Loading a
`.env` that declares a key writes it into all three, so a test that sets only
`putenv()` and `$_ENV` is silently overridden by the `$_SERVER` copy and
`env()` keeps returning the `.env` value. Always set (and clear)
`putenv()`, `$_ENV[...]` and `$_SERVER[...]` together. Better still, read
the value through a `config()` key outside `config/` (Larastan refuses `env()`
there anyway) and set that key in the test: `DatabaseSeederTest` moved to
`config(['app.seed_super_admin_password' => ...])` on 2026-10-24 for this
reason.

**This is also the shape of the local-vs-CI split to check first when a test
passes locally and fails in CI.** The Checks workflow runs
`cp .env.example .env`, so tests execute against **`.env.example`, not the
`.env` on your machine** — a key the example file declares (even empty, e.g.
`SEED_SUPER_ADMIN_PASSWORD=`) exists in CI's `$_SERVER` and does not exist in
yours. That was the entire cause of `DatabaseSeederTest`'s CI-only failure;
it looked order-dependent and was not, and `--order-by=random` never
reproduced it. To reproduce a CI-only failure locally, back up `.env`,
`cp .env.example .env && php artisan key:generate`, run the suite, and restore.

**Every unspecified-length indexed `string()` column is actually
`VARCHAR(191)`, not Laravel's native 255 — and SQLite will never catch it
if you get this wrong (A-149).** `AppServiceProvider::boot()` sets
`Schema::defaultStringLength(191)` globally (an old-MySQL/MariaDB
`utf8mb4` index-prefix compatibility shim). A migration that writes
`$table->string('col')->index()` with no explicit length silently gets
191 chars, not 255 — `feedback.fingerprint` did exactly this, and the
client's `MAX_FINGERPRINT_LENGTH` (`client/lib/utils/error-truncation.ts`)
assumed 255, so a sync push failed outright on anything 192-255 chars
long. Always pass an explicit length (`$table->string('col', 255)`) on any
indexed string column meant to hold more than a short label, and when the
client enforces a max length on a string that round-trips to a
server column, verify the two actually agree — don't assume Laravel's
"default." Worse: `phpunit.xml` runs everything against SQLite in-memory,
which has no real `VARCHAR` length enforcement regardless of the declared
length (`Schema::getColumns()` reports a bare `"varchar"` there, never
`"varchar(N)"`), so an ordinary insert-based test for this class of bug
passes identically whether the column is 191 or 255. A real regression
guard has to inspect the live MySQL schema directly and skip itself
when that connection isn't reachable — see
`FeedbackFingerprintColumnWidthTest`, same pattern `SyncPushRowLockTest`
already uses for `lockForUpdate()` (another behavior SQLite can't exercise).

**The skipped count is a property of the machine, not the code.** Those two
files hold the suite's only environment-dependent skips: four cases (the row
lock, the fingerprint width, and the two data-provider widths), all skipped
when the MySQL named in `.env` refuses the connection and all run when it
answers. So a run reports `4 skipped` with no local MySQL (a fresh worktree,
CI, a laptop with MySQL stopped) and `0 skipped` with one. Before 2026-11-27
it was 5 and 1: `BackfillProductVersionsCommandTest` also had a null-version
case that skipped on every schema the migrations build, because
`products._version` is `NOT NULL default 1`, so it never ran anywhere and was
deleted. A skip count outside 0 or 4 means something else is skipping.
`CouponUsagesForeignKeyRepairTest` skips off SQLite only, so it always runs here.

`tests/Feature/` covers: tenant isolation (`TenantIsolationTest`), admin
account-security regressions (`AccountSecurityTest`), the handoff/
impersonation flow (`AuthHandoffTest`), sync push/pull (`SyncEndpointTest`),
storefront (`StorefrontControllerTest`, plus `StorefrontThrottleTest` and
`StorefrontRebuildPipelineTest`), backups (`BackupControllerTest`),
dashboard stats, and core-tables-exist smoke checks (`ArchitectureTest`).
There is no `tests/Unit` suite currently — everything meaningful here
touches the DB, so it's covered as a Feature test instead.

## Running things

```
php artisan serve       # local dev server
php artisan migrate     # apply migrations — LOCAL DEV DB ONLY, see below
php artisan tinker      # also used by client/'s test:schema script
```

**Production migrations are a deliberate manual step, and nothing runs them
for you.** The hosting plan does support SSH (confirmed 2026-10-07 — an
earlier version of this section wrongly stated it did not, and A-170 in
`docs/KNOWN_BUGS.md` records what that cost), but the deploy pipeline is
code-only **by choice**: the owner runs migrations themselves rather than
having a merge to `main` migrate production. Don't add a deploy-time
migrate step without asking.

Since Phase 5 the path is the admin panel's **Maintenance** page
(`/admin/maintenance`, super_admin only), backed by
`POST /api/v1/admin/maintenance/migrations/run` →
`AdminMaintenanceService::runPendingMigrations()`. It runs `migrate --force`
and **nothing else**, returns a non-2xx on failure, and writes a
`MIGRATIONS_RUN` activity-log entry on both success and failure.
`GET /migrate-db?key=…` was deleted in the same change (A-174: it reseeded
on every call, reported failures as HTTP 200, and carried its secret in a
query string) — do not reintroduce it or a variant.

- **`--seed` is deliberately not part of migrating.** The old route ran
  `migrate --seed --force`, so `DatabaseSeeder` — which *creates a
  super-admin account* — fired on every production migration. Migrating no
  longer seeds. Because `RolesAndPermissionsSeeder` was the way a newly
  declared permission actually reached production, it gets its own
  separately-confirmed action (`POST /maintenance/roles/sync` →
  `db:seed --class=RolesAndPermissionsSeeder --force`, audited as
  `ROLES_PERMISSIONS_SYNCED`). **If you add a permission to that seeder, say
  so in your handoff** — someone has to press that button for it to exist in
  production.
- **The seeded super admin's password.** `DatabaseSeeder` creates
  `admin@dumosrx.com` whenever that row is missing (a fresh DB, a restore
  predating it, the account renamed), so its password is a real credential,
  not a dev convenience. It is `config('app.seed_super_admin_password')`
  (`SEED_SUPER_ADMIN_PASSWORD`) when set; otherwise `local`/`testing` get the
  README's `Admin123#` and every other environment a random one-time password,
  printed to the command output and `Log::warning`. The discriminator is
  `! environment(['local', 'testing'])`, not `environment('production')`:
  `deploy-dev.yml` ships this seeder to an internet-facing host whose
  `APP_ENV` is not literally `production`.
- **Still true, and still the thing that bites:** a written migration is not
  a live one. Verify with `php artisan migrate --pretend` against local
  first, and tell the user production needs the deploy **and** the
  Maintenance-page run. Don't assume "I wrote the migration" means "it's
  live" — that assumption is what A-170 cost.
- **Resolve the migrator by alias, never by type-hint.** `MigrationServiceProvider`
  is deferred, so constructor-injecting `Illuminate\Database\Migrations\Migrator`
  makes the container auto-wire it and 500 with *"Target
  [MigrationRepositoryInterface] is not instantiable"* — **on a real HTTP request
  only**. The whole PHPUnit suite passes either way, because the test harness
  boots Artisan and that registers the provider. `AdminMaintenanceService` calls
  `app('migrator')` for this reason, and
  `AdminMaintenanceStatusTest::test_the_migrator_is_resolved_by_alias_not_constructor_injected`
  guards it at the source level, the same workaround `PaymentProviderTimeoutTest`
  uses for an assertion behaviour cannot make. This bug shipped green and was
  caught only by the §9 browser smoke test.
- **A timeout does not mean nothing happened.** PHP's execution limit can
  cut the request while the migration is still applying, so the response is
  not the source of truth; the run's reply and the page both re-read the
  pending list afterwards. Check that, not the request outcome.
- **MySQL DDL here is not transactional** and this host has no backup step,
  so a migration that fails midway cannot roll back and is repaired through
  phpMyAdmin. The runner flags pending migrations whose `up()` contains
  `dropColumn`/`drop`/`rename`/`truncate`/`delete` so the operator sees
  which ones alter existing data before confirming — a conservative
  source-text scan, so treat it as "look closer", never as a safety
  certificate.

## An `X-Store-Id` outside the caller's scope withholds every store-scoped table (A-254, 2026-10-23)

`resolvePullTenantScope()` narrows a pull to the one store `X-Store-Id` names,
checked against `resolveOwnershipIdentity()`'s scope: one store for staff,
every owned store for an owner. It must not be widened to "any store of the
same owner" (A-129: that let staff read a sibling store by naming it).

`stores` is the exception that is never narrowed by the header: it is the
store switcher's "which stores do I own" list, so narrowing it to the active
store meant a new store, or a change to an inactive one, never arrived. Staff
still see only their own store.

A header outside the caller's scope used to scope every table to nothing,
which the client read as an empty, complete window and stamped, so a later
regain of access never pulled that store's older rows. Now:

- `pull()` serves only `PULL_TABLES_INDEPENDENT_OF_STORE_HEADER` (`stores` and
  the owner-scoped `payment_accounts`) and omits every other table, so no
  window for it can move. A test derives that list from
  `applyPullTenantScope()` itself (any table whose query does not bind the
  requested store), so the two cannot drift.
- `users` is withheld although its scope always includes the owner: serving
  the owner's row alone would stamp `users` complete for that store key and
  hide its staff if access is regained, which is this bug again. An owner's
  own row is therefore not refreshed while their device holds a refused header.
- If the refused id is **the owner's own** soft-deleted store, its tombstone is
  added to `stores`, so the device learns the store is gone. Never a deleted
  *sibling* store for staff. A staff member's own store is never refused:
  `resolveOwnershipIdentity()` puts their `users.store_id` in the owned list.
- The response carries `refused_store_id`. The client clears every window it
  holds under that store key except the served tables, which also heals a
  window a pre-fix empty pull poisoned.
- A non-string `store_id` input is refused as `(invalid)`; it is never cast and
  never treated as absent (which would widen the pull to every owned store).
- The refusal is logged at most once per user per day, with the ids as
  context; a cache failure never fails the pull.
- **Why not a 403, as the entry first proposed:** a stale header is what a
  deleted store or a staff member moved between stores leaves behind, and the
  `stores` rows are how that device can notice. A 403 would fail every round
  for ever on every shipped bundle.
- **§11:** additive. Every bundle since at least 2026-09-26 stamps only tables
  present in `changes` (checked against that version of `pull.ts`), so an old
  bundle that ignores `refused_store_id` still stamps nothing it did not get.
- Since A-323 the client reports a refused round as a failed sync and offers
  a way back to a store the account can reach (`client/AGENTS.md`, "A refused
  round is a failed sync").
- **Not done:** a device poisoned before this fix that has since regained
  access cannot be detected (A-322).
- Coverage: `tests/Feature/SyncPullStaffCrossStoreIsolationTest.php`; client side
  `client/__tests__/pull-refused-store-stamps-only-served-tables.test.ts`.

## Cross-tenant category references and `sync:repair-cross-tenant-categories` (2026-10-08)

`pull()` scopes categories with `whereIn('store_id', $storeIds)`. That is
correct and must stay, but it means a product whose `category_id` points at
another store's category — or at a `NULL`-store row, since `whereIn` never
matches `NULL` — resolves to nothing on every device and renders
"Uncategorized" forever. The server looks healthy the whole time: every
product has a `category_id`, so `COUNT(*) WHERE category_id IS NULL` is 0.

Production reached this state because the push-time natural-key collision
handler once matched a pushed category by name across all stores, remapping a
client's new `drugs` onto an unrelated tenant's `drugs`. Scoping was added in
`2026_09_12_000000_scope_category_uniqueness_to_store.php`; the already
mis-pointed rows were not repaired. See `docs/KNOWN_BUGS.md` A-189.

- **Detect** (read-only, whole platform):
  ```sql
  SELECT p.store_id AS product_store, c.store_id AS category_store, COUNT(*)
  FROM products p JOIN categories c ON c.id = p.category_id
  WHERE p.deleted_at IS NULL AND (c.store_id IS NULL OR c.store_id <> p.store_id)
  GROUP BY p.store_id, c.store_id;
  ```
- **Repair:** `php artisan sync:repair-cross-tenant-categories` reports by
  default and writes only with `--apply`; `--store=<id>` narrows it. It finds
  or creates a same-named category (case-insensitive) owned by the product's
  own store and repoints the product. It never modifies, reparents or deletes
  the other store's rows. The two stores hit in production happened to share
  an owner (two branches), but the unscoped match that caused this would
  equally have merged two unrelated customers' categories, so the repair
  treats the other side as off-limits either way.
- **Why Eloquent and not raw SQL:** repointing has to bump `products.updated_at`
  so clients re-pull, and a raw `UPDATE ... NOW()` against this box writes
  ~4 hours behind UTC, so the corrected rows could never pass the pull's
  `updated_at` filter (root `AGENTS.md` §7).
- **It bumps `_version` too, and must (A-245, fixed 2026-10-18).** `updated_at`
  alone gets the row re-pulled but does not stop a device *pushing* its stale
  copy back: an equal version is accepted, so the repair silently reverted.
  See "A raw `update()` on a synced table must move `_version`" above.
- **Rows repaired before that fix still carry un-bumped versions**, so they stay
  exposed until `php artisan sync:backfill-product-versions --since=<when the
  repair ran>` is run (dry-run by default, `--apply` to write, `--store` to
  scope, prints the database it will touch first). It keys off
  `products.updated_at` because the repair leaves no other durable trace, so it
  is a superset of the repaired rows — narrow the window. **Delete that command
  once the owner has run it or decided not to;** it has no standing purpose.
- **Run it per store.** Every repointed product re-downloads to every device on
  that store's next sync, which is the blast radius `docs/KNOWN_BUGS.md` A-185
  describes.
- Products with a `NULL` `store_id` are counted and skipped: there is no owning
  store to repoint them to, and inventing one would be a guess.

## Cross-store supplier references (A-321, 2026-10-23)

`CrossStoreReferenceGuard` guards `supplier_id` on `purchase_orders`,
`supplier_payments` and `stock_batches` as it guards `products.category_id`:
a pushed row naming **a sibling store's** supplier (another store of the same
owner) is re-owned onto its own store's same-named supplier, and the change is
recorded in `sync_failures` as `cross_store_reference`.

- **Suppliers: same owner only. Categories: any other store, as A-302 always
  did.** A supplier in another tenant's store is left exactly as pushed: copying
  it would plant that tenant's supplier name (who they buy from) in the
  pusher's store. Category names are generic, and re-owning a foreign-tenant
  category is how A-302 heals the A-189 shape, so that stays.
- **A `stock_batches` row's store is its product's**, the same rule as
  `resolveParentStoreId()` and pull scoping (applied by `guardedRowStoreId()`), never the
  batch's own `store_id`, which is `NULL` on legacy batches and can disagree
  with the product. `guardedRowStoreId()` only looks the product up when the
  batch payload carries `supplier_id`, so the quantity-only batch update every
  sale pushes costs no extra query. A referent that does not exist or has no `store_id` is also left
  alone (A-294, A-288). A **soft-deleted** referent in a sibling store is still
  re-owned; its store's devices never pull it either.
- **The row's store is the one being written.** On UPDATE the guard checks
  against `$payload['store_id'] ?? $model->store_id`, because `forceFill()`
  applies the payload's store.
- **Suppliers: live match, else create; never revive.** `OwnedSupplierResolver`
  locks the store row first (suppliers have no unique index, so two concurrent
  pushes could otherwise both create one), matches the name exactly as
  `findDuplicateInsertConflict()` does, oldest first when a store has
  duplicates, and creates a new supplier with the **name, `is_active` and the
  store owner as `user_id` only**: the referent
  can belong to another tenant, so contact details never cross. It does not
  restore a supplier the store soft-deleted (categories revive only because
  their `(store_id, name)` unique index counts trashed rows; suppliers have no
  such index). Categories still go through
  `CrossTenantCategoryRepairService::resolveOwnedCategoryId()`.
- **Per-change lifecycle, like `PushedRowRestamper`.** `push()` calls
  `discardChange()` at the start of each change and on rollback, and
  `commitChange($restamper)` beside the restamper's own commit. A remap from a
  change that rolled back is never reported, its memo entries are forgotten (so
  a later change in the batch cannot be pointed at a supplier the rollback
  removed), and a referent this request created or revived is handed to the
  restamper so it is stamped at commit (A-286); one that was only matched is
  left alone, so it is not re-pulled for nothing. The UPDATE-path call sits after the
  version-conflict check, so a rejected change creates nothing.
- **Why it exists:** the client's push-side `id_map` remap of a legacy
  `NULL`-store supplier is deliberately unscoped (`client/AGENTS.md`,
  "Duplicate-name reconciliation"), so on a two-store device it repoints the
  other store's rows at the winning store's supplier.
- **It only heals what is pushed.** Rows already stored with a cross-store
  `supplier_id` stay until something re-pushes them; there is no repair command
  for suppliers. Measure before building one:
  `SELECT COUNT(*) FROM purchase_orders x JOIN suppliers s ON s.id = x.supplier_id WHERE s.store_id IS NOT NULL AND s.store_id <> x.store_id`
  and the same for `supplier_payments` and `stock_batches`.
- Coverage: `tests/Feature/SyncPushCrossStoreSupplierTest.php`.

## Oversell compensation backfill: `stock:compensate-oversells` (A-265, 2026-10-25)

Since A-265 a client writes an inbound `adjustment` (`reference_type =
'oversell'`) beside every oversold sale, so a batch's log never sums below
zero. This command does the same for the deficits already in the log, and for
any an older bundle still writes.

```bash
php artisan stock:compensate-oversells                       # report, writes nothing
php artisan stock:compensate-oversells --write --run=<label> # one +N row per deficit
php artisan stock:compensate-oversells --revert=<label>      # a matching -N row per row that run wrote
```

- **A deficit** is an active batch whose non-deleted log sums below zero and
  whose stored quantity is no more than its logged inbound total, the client's
  `getBatchDeficits()` rule. The second condition leaves out an A-148 legacy
  batch while it still holds unlogged stock; once one has sold down to zero it
  is indistinguishable from an oversell (A-264), and its row is labelled an
  oversell compensation although the units were unlogged opening stock. The
  figure it produces is right either way.
- **The row's `store_id` is the product's**, because a batch is pulled through
  its product's store. A batch whose product has no store is skipped and
  reported: no device would ever pull its row.
- **A batch with a movement that reached the server within `--settle-days`
  (default 7) is skipped**, judged by `_synced_at`, never `created_at`, which a
  push keeps from the till:
  a till may have pushed an oversold sale and not yet its own compensation,
  and compensating it here as well would book the units twice.
- **It asserts no stored number.** It reads the server's own log and writes a
  row every replica rebuilds from, so it can only raise a sum from below zero
  to zero, never zero anything (the A-213/A-214 failure). It writes through
  Eloquent and never `applyStockBatchDeltas()`, so `stock_batches.quantity` is
  untouched and the row reaches devices as an ordinary pulled movement.
- `performed_by` is the batch's latest outbound actor, as the client credits
  its own compensation to the cashier; a batch with none is skipped and
  reported (the column is NOT NULL).
- **Revert writes counter-rows, not deletes:** `StockMovement` has no
  `SoftDeletes`, so a deleted row would never reach a device (KNOWN_BUGS,
  "Location: `app/Models/StockMovement.php`"). A run label is single-use, and
  a revert runs once.
- Refuses while `dumos.health_sync_enabled` is on, so the two repairs are never
  both live. Run it once the client write has been live for a sync round on
  every device; the settle window is the backstop, not the plan.
- Coverage: `tests/Feature/CompensateOversellsTest.php`.

## Health Sync zeroing repair: `sync:repair-health-sync-reconciliation` (2026-10-10)

One Health Sync run at `2026-10-10 08:53:29` accepted a half-rebuilt device's
local quantities as truth and wrote 146 `sync_reconciliation` movements
(−13,104 units on one store, −18 on another), zeroing batches whose own
movement log still held the real figure. The cause is `docs/KNOWN_BUGS.md`
A-214/A-213; this section is the repair only.

```bash
php artisan sync:repair-health-sync-reconciliation                 # report
php artisan sync:repair-health-sync-reconciliation --store=<id> --apply
```

- **Arithmetic: delta reversal, and the movement log is never summed (A-226).**
  For each affected batch the target is
  `stock_batches.quantity (as stored now) − SUM(the bad sync_reconciliation deltas)`.
  It follows from one identity: the incident and everything after it were both
  applied to the stored column, so
  `stored = pre_incident + incidentDelta + post_incident_deltas`, hence
  `stored − incidentDelta = pre_incident + post_incident_deltas` — exactly the
  number the batch should hold. Movements recorded *after* the incident (sales
  rung against the zero, deliveries, counts) are already inside `stored` and
  are therefore preserved without being re-added; the command undoes the
  incident, it does not reset the batch to its pre-incident number.
  - **Why not the log sum.** The first version computed
    `SUM(all movements) − SUM(the bad deltas)`, which equals the pre-incident
    quantity *only if the log is complete and was never floored*. Neither holds
    here. For the **A-148 class** (batches whose opening stock never produced a
    movement row, `docs/KNOWN_BUGS.md` A-213) a batch holding 100 real units
    with no movement rows at all has `logSum = −100` after the incident, so the
    old target was `0` — the repair wrote the zero back, reported `+100 units
    restored`, and did not trip the clamp warning because `0` is not negative.
    Separately, for any batch whose history was floored by an oversell, raw
    `SUM(quantity)` sits *below* the running balance the server actually kept,
    so the target landed at or under the true figure and the repair wrote the
    batch **down**, silently, whenever that figure was still ≥ 0. Delta
    reversal cannot be wrong in either case because it never consults the log.
    This is the server-side twin of the client fix in
    `client/lib/db/sync-engine/stock-integrity.ts` (A-215), which refuses such
    batches as `unreconstructable`.
  - Where the log *is* complete and unfloored the two formulas agree, which is
    what `it_keeps_movements_made_after_the_incident_and_still_lands_on_the_right_number`
    pins (`drifted` is asserted to be 0 there, i.e. `stored === logSum`). The
    log sum is still read, but only to count `drifted` batches for the report.
  - A target below zero — only reachable when the bad delta was *positive* and
    larger than the quantity now — is stored clamped at 0 and reported, because
    the deficit belongs in the log, not in the column.
  - **`units_restored` is what was written, not the size of the reversal**:
    `max(0, target) − stored`, per batch and summed. The old
    `−incidentDelta` described the reversal, so a batch left exactly where it
    was still reported units restored (that is how the A-148 failure above
    stayed invisible, printing `from: 0, to: 0, units: 100`). A clamped batch
    therefore reports a negative figure, which is the truth.
- **Reversal, never deletion.** Each bad row gets a `sync_reconciliation_reversal`
  movement of the opposite sign, with `reference_id` = the reversed movement's
  id, `reference_type = 'stock_movement'`, and the reversed row's own
  `performed_by`. The log stays append-only, which the derived-quantity design
  (`docs/superpowers/specs/2026-10-10-derived-stock-quantity-design.md`)
  requires, and the incident stays visible instead of being erased.
- **Idempotent, and bounded to the incident at both ends.** A bad row that
  already has a reversal pointing at it is skipped, so a second `--apply`
  reports nothing and writes nothing. The scan is bounded by an explicit
  **window**, `INCIDENT_FROM`/`INCIDENT_THROUGH` =
  `2026-10-10 08:53:00`–`08:54:00`, matched against
  `COALESCE(created_at, movement_date)` — the run's own write time. The run
  wrote all 146 rows inside the single second `08:53:29`; the window is a
  minute wide only so a run that straddled a second boundary cannot fall out
  of scope.
  - **The lower bound is the point** (A-216). The first version had only the
    upper bound `movement_date <= '2026-10-10 10:00:00'`, so *every*
    `sync_reconciliation` movement ever written was in scope — including the
    legitimate A-148 repair run of 2026-10-02 that restored a customer's
    bulk-imported opening stock (`docs/FIXED_BUGS.md` A-148) and any
    owner-pressed Health Sync before the incident. `--apply` would have
    reversed those and set those batches back to a figure excluding the
    restored stock.
  - **Nothing falls out of scope silently.** Every run, report or apply,
    prints the window and warns how many un-reversed `sync_reconciliation`
    movements exist *outside* it, with their earliest and latest write times,
    so "nothing to repair" can never hide rows the key missed. Those outside
    rows are deliberately untouched; widen the window deliberately or not at
    all.
  - The per-store `STOCK_QUANTITY_AUTO_RECONCILED` activity-log rows are the
    other fingerprint of the run and were considered as the key. They narrow
    no further than a one-minute write window and cost a join, so the window
    is the key and they stay the cross-check a human runs by hand.
- **Concurrency: it is meant to be run during trading hours.** Each batch's
  quantity is written inside the repair transaction as a *locked read then
  conditional update* — `lockForUpdate()` on the `stock_batches` row and on that
  batch's movements (so the figures are the latest committed ones and a
  concurrent push waits), then `where('quantity', $justRead)->update(...)`,
  mirroring `QuantityReconciliationService::writeQuantityReconciliation()`. Wrapping the run in
  `DB::transaction` alone would **not** have been enough: the bulk report reads
  are non-locking snapshot reads, so a till's push could commit underneath them
  and an absolute `save()` would overwrite its quantity while its movement row
  survived. If the conditional update still matches no row, that batch is
  abandoned whole — **no quantity write and no reversal movements**, so the
  invariant "a reversal exists ⟺ its quantity was corrected" holds and the batch
  is simply picked up by the next run. Skipped batches are listed in the output
  by product and id; re-run to finish them. Report mode takes no locks at all.
- **Eloquent timestamps only** (root `AGENTS.md` §7). The conditional update is a
  query-builder `update()` with `now()` from PHP, which is UTC — the §7 ban is on
  MySQL's own `NOW()`, not on Carbon's. Both the reversal rows and
  the batch quantity are written through models, so `updated_at` is PHP-UTC. A
  raw `UPDATE … NOW()` here would stamp ~4 hours behind UTC and the corrected
  rows would never pass the pull's `updated_at` filter — the corrections would
  reach no device at all.
- **How devices converge.** The reversals pull down as ordinary
  `stock_movements` rows and `pull.ts`'s INSERT branch applies each delta to
  `stock_batches.quantity` (`MAX(0, quantity + delta)`); there is no
  movement-type allowlist there, so every build in the field already handles the
  new type (`client/AGENTS.md`, "`pull.ts` has no `sync_reconciliation` special
  case — on purpose"). The device that caused the incident already holds the bad
  row, so it too applies only the reversal. A device missing the batch row
  defers the delta until the batch arrives, which can take ~10 rounds
  (`docs/FIXED_BUGS.md` A-176b). The server's own `quantity` is stripped on
  pull, so the movement is the only channel — which is why deleting the bad rows
  would have fixed nothing on any device.
- **Owner-facing lists show the reversal, by design.** The client excludes
  `sync_reconciliation` from owner movement lists and stock-value sums; the
  reversal is not excluded, because it restores real stock value and the store
  should be able to see where the correction came from.
- **Tests:** `tests/Feature/HealthSyncReconciliationRepairTest.php` — exact
  restore, post-incident movements interleaved and preserved, double `--apply`,
  report mode writing nothing, `--store=` scoping, untouched batches, a
  post-window reconciliation left alone, the clamp, and a quantity moved
  underneath the repair being skipped rather than clobbered (simulated with
  `DB::listen`, since SQLite compiles `lockForUpdate()` away).

## `store_id` backfill: `sync:backfill-store-ids` (A-288, 2026-10-18)

**Production outcome, 2026-10-19 — read this before planning more work on it.**
The command ran. It attributed 594 `activity_logs` rows and nothing else; 50
business rows stayed NULL and **all 50 belong to a user who owns no stores and
has no row in `users`** — demo data seeded 2026-08-01, seven weeks before the
first real store. The right owner for those rows is *no store*, which no
derivation could ever produce, so the refusal-rather-than-guess rule was right
for a better reason than it was written for: attributing them would have put a
fake ten-product catalogue into a live pharmacy's inventory. They are left as
they are, deliberately. The retirement condition below therefore cannot be met
by running the command again — only `requested_products` (no owner column, zero
rows today) keeps A-288 technically open.


`client/lib/db/schema-migrations.ts`'s `backfillStoreIdOnLegacyRows()` fills
`store_id` on every legacy row a single-store device holds; the four server
migrations that added the column
(`add_store_id_to_domain_tables`, `add_store_id_to_child_domain_tables`,
`fix_sync_schema_drift`, `add_store_id_to_activity_logs`) left it NULL for the
11 tables of the first migration and every table of the second. `NULL` matches
neither `where('store_id', …)` nor `whereIn('store_id', …)`, so such a row is
invisible to `applyPullTenantScope()` **and** to `CountsSyncedTableRows`: the
device holds it, the cloud will never send it, and the agreement panel reads a
permanent positive row delta. §11 "scoping filters are a contract too".

```bash
php artisan sync:backfill-store-ids                     # report, writes nothing
php artisan sync:backfill-store-ids --apply
php artisan sync:backfill-store-ids --store=<id> --apply # only rows resolving to that store
```

- **The server cannot use the client's answer.** The device's
  `(SELECT id FROM stores)` works only because its local `stores` table holds
  the one store it is scoped to; the server holds every store, so the owner has
  to be *derived* per table. `BackfillStoreIds::DERIVATIONS` is that derivation,
  as an ordered chain of `[source table, foreign key]` per table, and its key
  order is the processing order so a parent is always filled before anything
  deriving from it.
- **`users` is resolved by ownership, not by reading a column.** A user means
  exactly one store when the union of {stores they own, `users.store_id`} has
  one member. Owners have `users.store_id` cleared
  (`clear_store_id_on_store_owners`, A-127), so for an owner that is their one
  owned store; for staff it is their employer. A **multi-store owner is
  ambiguous and is never guessed** — the row keeps its NULL and is counted as
  unattributable. A row handed to the wrong pharmacy is far worse than a row
  left stranded.
- **Confidence, highest first:** a parent row's own `store_id`
  (`stock_movements`→`products`, `returns`→`sales`, `supplier_payments`→
  `purchase_orders`/`suppliers`, `purchase_orders`→`suppliers`,
  `held_transactions`/`loyalty_transactions`/`customer_payments`→`customers`)
  is as authoritative as the pull's own scoping, because it is the same column
  the pull reads. A user chain (`products`, `customers`, `categories`,
  `suppliers`, `expenses`, `prescriptions`, `sales` via `cashier_id`,
  `loyalty_tiers`, `loyalty_redemption_options`, `stock_audits`,
  `activity_logs`, `audit_logs`) is high confidence for a single-store owner
  and refused outright otherwise. `requested_products` has **no** owner column
  of any kind and is report-only: its rows can never be attributed.
- **It does not touch `updated_at` or `_version`**, on purpose, and uses
  `DB::table()` rather than Eloquent so neither moves. The A-288 case is a row
  the device *already holds* (it backfilled its own copy), so no pull is needed
  to deliver it; a device that lacks the row pulls from `last_synced = []` and
  gets it on `store_id` alone. Bumping `updated_at` would re-deliver every
  backfilled row to every device for no gain, and bumping `_version` would
  break the very agreement digest this fixes.
- **Idempotent and chunked** (`whereNull('store_id')` + keyset paging on `id`,
  500 at a time). A second `--apply` reports "Nothing to attribute".
- **Forward protection:** a new nullable `store_id` on a store-scoped table
  needs a backfill in the same change as the column, or it ships A-288 again
  (A-245 was the `_version` version of the same omission).
  `BackfillStoreIdTest::test_every_directly_scoped_agreement_table_has_a_derivation`
  fails if a table is added to `CountsSyncedTableRows::AGREEMENT_TABLES`
  without one.
- **Retirement:** the command can be deleted once every live store reports a
  zero `row_delta` on the agreement panel for every directly-scoped table and
  no `… IS NULL` rows remain. It is a one-shot repair, not a shim in a request
  path, so leaving it costs nothing but a file.
- **Tests:** `tests/Feature/BackfillStoreIdTest.php` — attribution from a
  single-store owner, the attributed row becoming pullable, a multi-store
  owner's and an owner-less row left NULL and counted, dry run writing nothing,
  a chained row filled through a parent filled in the same run, the dry run
  forecasting that chain identically, idempotence, `--store=` scoping, and the
  database being named before anything else.

## Mis-stamped product repair: `sync:repair-product-store-stamps` (A-248, 2026-10-19)

The A-288 backfill above fills a **NULL** `store_id`. This command fixes the
other half of the same family: a `products.store_id` holding the **wrong**
store, which A-248 traced to the client claim path stamping the active store
onto a legacy row.

The reason it is a sync fault and not just untidy data is the asymmetry between
two scoping rules in `applyPullTenantScope()`: `stock_movements` is filtered by
**its own** `store_id`, while `stock_batches` is filtered **through its
product** (`whereIn('product_id', Product::withTrashed()->select('id')
->whereIn('store_id', $storeIds))`). A product stamped with store B whose
batches and movements carry store A therefore means store A's devices receive
every movement and can never receive the batch those movements point at.
`pull.ts` parks the movement's quantity delta in `_pending_stock_deltas`,
`applyDeferredStockDeltas()` finds no `stock_batches` row, and the device
rewinds its `stock_batches` window and logs
`Pull deferred stock delta unresolved: movement … still has no stock_batches
row …` on every round for ever — 198 Sentry events for one unresolvable row
(`DUMOSRX-CLIENT-1Z`). Store B meanwhile holds the product and its batches with
no movement log to rebuild their quantity from.

```bash
php artisan sync:repair-product-store-stamps                      # report, writes nothing
php artisan sync:repair-product-store-stamps --apply              # asks to confirm first
php artisan sync:repair-product-store-stamps --store=<id> --apply # only products resolving to that store
```

On production use the 8.2 binary (next section):
`/opt/alt/php82/usr/bin/php artisan sync:repair-product-store-stamps`.

- **What "the store it actually belongs to" means, and when it refuses.** The
  evidence is the union of the distinct non-NULL `store_id` values on the
  product's `stock_batches` rows and on its `stock_movements` rows. A single
  member is the answer; **anything else is refused and reported, never
  guessed** — the same rule as `BackfillStoreIds` leaving a row NULL rather
  than handing it to the wrong pharmacy. A proposed store whose `user_id`
  differs from the current store's is refused as `ANOTHER TENANT`: moving a
  product between two *different* owners is not a mis-stamp, it is an incident.
- **Batches are the authoritative side, by construction.** `stock_batches` is
  absent from `PushPayloadNormalizer::STORE_ID_BACKFILL_TABLES`, so the server has
  never stamped a store onto one — the client set it. `products` and
  `stock_movements` are both on that list. A-248's production check settled the
  direction independently: both known products were created in the same second
  as their first batch, on store 1's registration day, ten days before store 2
  existed.
- **A NULL on either side is A-288's job, not this one.** `NULL <> 'x'` is
  NULL, so neither a product with no `store_id` nor a batch with none ever
  becomes a candidate here. Run `sync:backfill-store-ids` first.
- **It bumps `_version` and `updated_at`**, with an explicit PHP-generated UTC
  literal and never MySQL `NOW()` (§7). `products` is versioned and `store_id`
  is client-pushable, so a row rewritten at an unchanged version is reverted by
  any device still holding the old copy — see "A raw `update()` on a synced
  table must move `_version`" above. Expect the moved rows to re-pull to every
  device of both stores; that is the point.
- **§11: the losing store's devices keep the product for ever.** Moving a
  product out of a store is a *scoping* change, so no tombstone is sent and
  `CountsSyncedTableRows` simply stops counting it. Every device of the losing
  store keeps that product, its batches and whatever movements it holds, with
  no way to learn they are gone, and the product stays sellable on that till.
  Nothing on the server can clear it: `sync_commands`' vocabulary is
  `retry/send_payload/abandon/send_device_report` with an allowlist that
  excludes business tables, and `forceFullResync()` clears `_sync_state` only —
  it re-pulls, it never deletes a local row. The only remedy is wiping that
  device's local database. **The command prints this warning and the losing
  stores by name before it writes, and asks to confirm.** A move is still the
  right repair: those rows are already on those devices today and already
  unreconcilable, so the repair freezes an existing phantom rather than
  creating a new one, while the alternative (re-stamping the batches and
  movements onto the product's store) would falsify two stores' sales history.
  Filed as `docs/KNOWN_BUGS.md` A-291.
- **What it does not fix.** While the product was mis-stamped, A-280 refused
  the quantity delta of every movement pushed against it, so the cloud's
  `stock_batches.quantity` for that batch stopped moving
  (`docs/KNOWN_BUGS.md` A-280). Correcting the stamp makes *future* deltas
  apply again, but the refused ones are gone and this command does not
  reconstruct them — there is no server-side rebuild of a batch's quantity from
  its movement log today, so that residue needs a one-off correction or the
  derived-quantity work. Nor does it fold any device's local `stored vs log`
  drift: that is
  `healStockIntegrity()`, which only ever looks at batches the device already
  holds, so a batch the device has never received cannot be one of them.
- **Idempotent and chunked** (keyset paging on `products.id`, 200 at a time).
  A second `--apply` reports "No product disagrees …".
- **Store-less products too (A-248 part c, 2026-10-23).** A product whose
  `store_id` is `NULL` but whose batches or movements name a store is a
  candidate, attributed by the same single-store evidence rule. Its tenant
  check uses the product's author (`user_id`: the author if they own stores,
  else their store's owner), and an author that resolves to nobody is reported
  as `NO KNOWN AUTHOR`, not as another tenant. Push-time attribution handles
  new arrivals; this is for products stored before it, or whose evidence came
  later.
- **A moved product's batches are restamped** (`_synced_at`), so an
  incremental pull delivers them: they are pulled through the product but
  filtered by their own stamp, and a full pull was the only thing that found
  them before.
- **Retirement:** every path that produced a mis-stamp is closed (A-248 parts a,
  b and c). Keep the command while store-less products are still arriving from
  legacy devices; delete it once one dry run across production reports zero
  repairable and zero refused.
- **Tests:** `tests/Feature/RepairProductStoreStampTest.php` — detection and
  attribution, **the batch becoming pullable for the correct store** (the
  actual goal), contradictory evidence reported and left alone, cross-tenant
  evidence refused, `_version` and `updated_at` moving, the dry run and a
  declined confirmation both writing nothing, the losing-store warning,
  idempotence, `--store=` scoping, and the database named before anything else.

## What reaches Sentry (2026-10-19)

**Wiring (2026-08-14).** `sentry/sentry-laravel` hooks in through
`Integration::handles($exceptions)` in `bootstrap/app.php`'s `withExceptions`.
Events go to their own Sentry project, `dumosrx-server`, in the same org as the
client's, so the two share one event quota. `SENTRY_TRACES_SAMPLE_RATE=0`:
errors only, no performance tracing. The backend deploy workflows exclude
`.env` from their FTP sync, so `SENTRY_LARAVEL_DSN` on `api.dumosrx.com` and
`api.dev.dumosrx.com` is set by hand in the persistent `.env`, not by CI.
`SENTRY_API_TOKEN` is a different, read-only token for the admin panel's error
feed (see "`AdminHealthService::getRecentErrors()`" above).

**`config/sentry.php` resolves the DSN to `null` when `APP_ENV` is `local` or
`testing`.** Nothing else gates it. The gate has to live in config rather than
in `.env`, because the developer's own gitignored `.env` carries a real
`SENTRY_LARAVEL_DSN` — before this, a local `php artisan serve` and every test
run that reported an exception spent the owner's shared event quota.
`SentryEnvironmentGatingTest` pins it.

`'environment'` is `SENTRY_ENVIRONMENT` falling back to `APP_ENV`, so an event
is never filed under a guessed environment. The quota is shared with the client
app's project, so a dev/staging box sets `SENTRY_SAMPLE_RATE=0.1`; production
leaves it at 1.0. Rationale for sampling dev rather than disabling it, and the
rules for what belongs in Sentry at all, are in `client/AGENTS.md`, "What
reaches Sentry" — they apply to both halves.

## Static analysis and formatting (2026-10-24)

`composer analyse` runs PHPStan with Larastan at level 5 over `app`, `config`,
`database` and `routes`. `composer format` runs `pint --test`; drop `--test`
to fix. Both pass on a clean tree with no baseline, so any error is new and
must be fixed, not ignored.

Larastan can only see what is typed. A relation method needs a native return
type plus a `@return BelongsTo<Model, $this>` docblock, a column added inside a
migration loop needs a model `@property` (as `store_id`/`user_id` have), and a
helper that takes or returns a query builder needs a `Builder<Model>` generic.
Prefer `getAttribute()` over a magic property on a bare `Model`, and
`->toBase()->get()` for `selectRaw` aggregates. Do not add `@phpstan-ignore`.
`composer analyse` runs in `.github/workflows/checks.yml`, which gates the deploys.

## Trusted proxies: Cloudflare's ranges only (2026-12-22, DEC-025)

`bootstrap/app.php` calls `$middleware->trustProxies()` with the CIDR list in `config/cloudflare.php` (`proxies`) and trusts only `X-Forwarded-For` and `X-Forwarded-Proto`. The list is read with a plain `require` because the `withMiddleware` callback runs before configuration is loaded, so `config()` is not available there. Edit the file, never `.env`, to change it.

**What it does.** When the direct peer (`REMOTE_ADDR`) is inside a Cloudflare range, `$request->ip()` becomes the client address Cloudflare appended to `X-Forwarded-For`, and `isSecure()` follows `X-Forwarded-Proto`. Symfony walks `X-Forwarded-For` from the right and stops at the first untrusted hop, so a value the client forged before Cloudflare appended its own is ignored. Any other peer keeps `ip() = REMOTE_ADDR` and its forwarding headers are ignored. `throttle:sync` (`user id ?: ip`), the other IP-keyed limiters and logs therefore key on the real client once the API is proxied.

**Why not `*` (DEC-025).** Trusting every peer would let anyone send `X-Forwarded-For: <random>` straight to the origin, get a new rate-limit bucket on every request and write fake IPs into logs. Only Cloudflare can set those headers.

**Why not `CF-Connecting-IP`.** Symfony's trusted-proxy support has no flag for it, so using it would need custom middleware. It carries the same client IP that Cloudflare appends to `X-Forwarded-For`, so the stock `X-Forwarded-For` handling gives the same result without new code. `X-Forwarded-Host`/`-Port`/`-Prefix` stay untrusted because Cloudflare passes client-supplied values through and the app does not need them.

**Current state.** `api.dumosrx.com` is still DNS-only (ACT-013 step 1 pending), so every request comes from a non-Cloudflare peer and nothing has changed for any shipped client. The change takes effect as soon as the record is proxied.

**Refreshing the ranges.** Cloudflare changes them rarely (years apart) and announces it in advance. Check every six months, and before switching the proxy on, against `https://www.cloudflare.com/ips-v4` and `https://www.cloudflare.com/ips-v6`, and replace the array to match. A missing range makes clients behind it share Cloudflare's IP for rate limiting (fails closed, not open). Tests: `tests/Feature/CloudflareTrustedProxyTest.php`.

## When every request fails: the host firewall blocked the caller's IP (2026-11-20)

**Symptom.** One person (or one shop) reports that *everything* stopped at once, sync included, usually right after a release. Chrome shows `net::ERR_CERT_COMMON_NAME_INVALID` with a certificate "from `*.web-hosting.com`" for `dumosrx.com`, `app.dumosrx.com` and `api.dumosrx.com`. It is not an expired certificate and not the deploy.

**Cause.** The shared host's firewall (`server301.web-hosting.com`) was blocking that caller's public IP. A blocked caller is answered with the host's own certificate and an HTML "Unauthorized Access" page (with an Unblock ReCAPTCHA) that names the blocked IP, never with our API. On 2026-11-20 the blocked address was `197.210.227.112`, the public IP of a new MTN 5G router. MTN shares public IPs between customers, so it can hit anyone behind the same address. Switching the same laptop to a phone hotspot (a different IP) fixed it at once.

**Why it was not the release.** Every deploy on `main` was green, and the backend deploy's own schema check read `/api/v1/health` from GitHub's network at the same moment. Namecheap support said the IP was blocked for many failed login attempts in a short period against services connected to the hosting account (not the Namecheap account itself); which service (cPanel, FTP, SSH, a mail client, or the app) was not identified. The block lifts by itself after a while or with the ReCAPTCHA, and the shared-hosting firewall cannot be disabled. The client does not loop on failed logins: `refreshTokenSilently()` is single-flight, tries twice, and clears the token on a definitive 401, so look first at a person's FTP/cPanel/mail clients on that network.

**Diagnose in this order, read-only.**
1. Ask the caller to try another network (phone data). If that works, it is an IP block and the app is fine.
2. `curl -sk https://api.dumosrx.com/api/v1/health` from the affected network. A block returns the firewall HTML and prints `Your blocked IP address is: <ip>`; a healthy API returns JSON. `-k` is for diagnosis only, send nothing.
3. If the certificate is genuinely expired, the browser says so; check cPanel SSL/TLS Status and run AutoSSL.

**Fix.** The person unblocks the IP themselves with the ReCAPTCHA on that page (it cannot be automated). To stop it recurring, find which service logged the failed logins (Namecheap can see it), fix the stale password or client, and ask Namecheap to whitelist a fixed office or shop IP (they have to do it; it is not a setting on the account).

**Do not** change DNS or move the domain to Cloudflare in the middle of an incident: the host would then see Cloudflare's addresses and can block those instead. See the Cloudflare entry in `docs/FEATURE_ROADMAP_SPEC.md` and A-424 in `docs/KNOWN_BUGS.md` (the client shows nothing useful when this happens).

## Running artisan on the production box (Namecheap shared hosting)

The default `php` on that server is **7.4.33**; this app requires >= 8.2, so a
bare `php artisan …` fails with a Composer platform error before it runs
anything. Use the 8.2 binary explicitly:

```bash
cd ~/api.dumosrx.com
/opt/alt/php82/usr/bin/php artisan <command>
# or: alias p82=/opt/alt/php82/usr/bin/php
```

This affects the CLI only — the web app itself is served under 8.2, which is
why nothing else breaks. There is also no generic command-runner endpoint by
design: `/admin/maintenance` exposes `migrations`, `roles/sync`, and manual `backup` status/run (`AdminMaintenanceController`, `role:super_admin`), so anything else needs
terminal access. Worth remembering before writing a command that an operator
has no way to invoke.

## Tenant Ownership Scope Includes Trashed Users (2026-11-04)

`SyncOwnershipResolver::resolveAllowedOwnershipScope()` queries `$allowedUserIds` via:
```php
$allowedUserIds = User::withTrashed()->whereIn('store_id', $allowedStoreIds)->pluck('id')->push($ownerId)->toArray();
```
Because Eloquent's `SoftDeletes` trait automatically adds `WHERE deleted_at IS NULL`, omitting
`withTrashed()` previously excluded soft-deleted staff members from the tenant owner's allowed ownership scope.
When a store owner pushed a soft-delete (`DELETE` operation) or pushed an update to restore a soft-deleted staff account (`UPDATE` with `_deleted: 0`), `SyncWriteAuthorizer::authorizeChangeTarget()` failed with `"forbidden"`.
Any query assembling the tenant's allowed user IDs for sync authorization must use `User::withTrashed()`.

## Service POS & Sync Engine Scoping (2026-11-12)

- **Dedicated Services Tables:**
  - Services are partitioned from inventory via `services`, `sale_services`, and `return_services` tables.
  - `services` is store-scoped directly by `store_id`, and is in both `PushPayloadNormalizer::STORE_ID_BACKFILL_TABLES` and `SyncWriteAuthorizer`'s direct-store list, so an INSERT that omits `store_id` is stamped with the caller's store. Without the backfill the row landed with `NULL` `store_id`, no other till ever pulled it, and `authorizeChangeTarget()` failed open for it (services has no `user_id`). A `services` row that still resolves no store is refused on UPDATE/DELETE rather than failing open: the table is new, so there are no legacy storeless rows to protect (`SyncPushServiceStoreScopeTest`). The client's `createService()` also refuses a missing `store_id`.
  - `sale_services` and `return_services` are parent-scoped by `sale_id` and `return_id` (mirrored in `PullTenantScope`, `SyncWriteAuthorizer`, and `CountsSyncedTableRows`). They carry `store_id` to satisfy the client's `STORE_SCOPED_TABLES` helper and multi-tenancy constraints.
- **Sync Authorizer Parent Keys:**
  - `SyncWriteAuthorizer::PARENT_KEYS` (`sale_services => sale_id`, `return_services => return_id`) only drives the A-325 *repoint* check on UPDATE. What stops a cross-tenant INSERT is `resolveParentStoreId()`, which resolves `sale_services` through `Sale` and `return_services` through `SaleReturn` beside `sale_items`/`return_items`. Without that branch the row fell back to its own claimed `store_id`, so a tenant could insert a service line under another store's sale (pinned by `SyncPushServiceLineParentScopeTest`). A new parent-FK table needs **both** entries.
- **Legacy bundles and held carts (`LegacyServicesPullGate`, §11):**
  - A bundle older than 0.0.42 recalling a held cart drops its `item_type: "service"` lines and then deletes the held row, so the service is lost for every till. The pull therefore withholds `held_transactions` rows whose `items_json` holds a service line from any bundle reporting `X-App-Version` < `LegacyServicesPullGate::INTRODUCED_IN` (or none). Both the compact (`"item_type":"service"`) and MySQL-normalised (`"item_type": "service"`) JSON spellings are matched, because `items_json` is a MySQL `JSON` column that re-serialises with spaces.
  - Such a cart stays recallable on 0.0.42+ tills only. An old till never sees it; nothing is deleted on the server.
  - **Withheld held carts do not catch up when the till updates.** The old till's `held_transactions` watermark still advances past the withheld rows on every pull, so after it updates to 0.0.42 its incremental pull starts beyond them and they never arrive on that till unless the row is re-stamped (any later write to it, which bumps `updated_at`) or the till runs Force Full Resync. Other 0.0.42+ tills already have them.
  - **Old tills mis-recall split spot-sourced carts.** A 0.0.42 split allocation holds two lines for one product, `X` (shelf) and `X:spot_sourced`. A pre-0.0.42 recall rebuilds each line as `{...product}` from the catalog by `product_id`, so both lines come back with the same cart id `X`, catalog price, and no spot-sourcing fields, and the held row is then deleted. The gate does not withhold these carts (it matches only `item_type: "service"`), so the cashier sees two indistinguishable lines that both deduct shelf stock at checkout.
  - **Both are accepted, not fixed.** Held carts are same-day artifacts: the owner's call is that a held sale older than about 24 hours does not matter, and both cases need a till still on a pre-0.0.42 bundle in the same store as one already on 0.0.42. They go away with the gate.
  - The same gate drops `services`, `sale_services` and `return_services` from the pull's table list for those bundles. An old client has no local table for them and logged three Sentry events per pull; it never reads them, so omitting them loses nothing. Once the device updates, its first 0.0.42 pull has no watermark for these three services tables and receives them in full. That applies to the services tables only, not to the withheld `held_transactions` rows above.
  - **Retire** once no active `user_devices` row reports an `app_version` below 0.0.42. That same condition ends both accepted held-cart gaps above: no pre-0.0.42 till is left to withhold from or to mis-recall a split cart.
- **Web dashboard recent transactions:** `DashboardService::getSummary()` builds each recent sale's `items` with `RecentTransactionLines::forSale()`: product lines as before, then live `sale_services` lines in the same shape (`service_name` as `medicine_name`, no `product_id` key), each tagged `item_type` `product`/`service`. This only adds rows and a field, so an older reader keeps working (§11); no current web screen renders `items` (`DashboardRecentTransactionServicesTest`).
- **Admin Purge Sweeper:**
  - `PurgedUserRowSweeper::sweepOrphanedChildren()` cascades sweeps to `sale_services` and `return_services` when parent transactions are purged.

## Storefront service bookings (2026-11-17)

Design: `docs/superpowers/specs/2026-11-17-storefront-service-booking-design.md`.
A booking is an ordinary storefront order whose lines name a service.

- **Schema (add, don't repurpose).** `online_order_items.service_id` (nullable,
  indexed) sits beside `product_id`, which became nullable. A line carries exactly
  one: `StorefrontCheckoutRules::itemRules()` (shared by checkout and
  `checkout/initialize`) requires one and prohibits both. `online_order_items` is
  not a sync table, so there is no client schema to mirror.
- **Pricing.** `StorefrontCheckoutService::priceCart()` prices product lines as
  before and service lines from `services.price`. A service is bookable only when
  it is active, belongs to the branch being ordered from, and the owner's
  storefront has `show_services` on; anything else is a 404, the same answer a
  product outside the catalogue gets. Service lines skip `checkAvailability()`
  and never count toward `availableQuantity()`, which only reads `product_id`.
- **Paystack.** The intent stores the priced lines, service lines included.
  `StorefrontPaymentIntent::cartFingerprint()` maps a cart to
  `product_id => quantity` (or `service:<id> => quantity` for a service line),
  key-sorted so two orderings of one cart compare equal; checkout uses it to
  assert the confirmed order is the cart that was paid for, and the refund of an
  unfulfillable paid checkout uses it the same way. Product keys are unchanged,
  so intents minted before this change still match. The `service:` prefix keeps a
  service and a product that share an id apart and is the permanent key scheme, not
  a shim; the only compatibility point is that a product key stays the bare
  `product_id`, which can change once no intent minted before 2026-11-17 is still
  claimable (`storefront:sweep-payment-intents` settles stale ones after `payment.storefront_intent_stale_minutes`, 60 by default).
- **A service with no price is not bookable.** `bookableServices()` also requires
  `price > 0`, so a crafted request cannot book a "price on request" service at 0
  and have the till fulfil it as a free sale; the storefront shows Enquire on
  WhatsApp for those.
- **A price-on-request product is not orderable (A-485).** `checkAvailability()`
  refuses a top-level product line whose `selling_price` is not positive
  (`Product::isPriceOnRequest()`, the web `isPriceOnRequest()` rule) with 422
  `Ask the store for the price of {name}.`, so it applies in `priceCart()` for
  checkout and `checkout/initialize` (no intent, no Paystack call) and again in
  the locked recheck, where a price dropped to 0 during verification refunds the
  payment. Add-on lines (`parent_line_key`) are exempt: a zero `price_override`
  or zero-priced add-on on a priced parent is a legitimate free extra.
- **Old tills (§11).** `GET /app/online-orders` keeps `items` as product lines
  only (`OnlineOrder::items()` is `whereNull('service_id')`) and returns booked
  services in a new `service_items` array (`OnlineOrder::serviceItems()`, with
  `service`, trashed included). A till older than this change reads only `items`,
  so it never meets a line without a product, which its fulfil path would have
  sent to `getBatchesForProduct(null)`. Such a till still records the order's full
  `total_amount` on the local sale without the service lines; that is the accepted
  cost. The split is the permanent shape, not a shim: new tills read both arrays.
  **`$order->items` is product lines only.** Anything that needs every line of an
  order (a total, a report, a refund, an export) must load `serviceItems` too.
- **Rolling back** the `service_id` migration deletes the service-only lines
  (`product_id` NULL) before restoring `product_id` to NOT NULL, so their orders keep
  a total with no lines behind it (`OnlineOrderItemServiceIdMigrationTest`).
- **Order lookup and emails.** `trackOrder` appends service lines to `items` with
  the service name in `product_name` and `is_service: true`, so an older web
  bundle still renders them. `_order_summary.blade.php` lists both kinds.

## Product images (2026-11-14)

Design and failure modes: `docs/PRODUCT_IMAGES_DESIGN.md`. The server-side rules:

- **Two buckets.** Browsers `PUT` into the private incoming bucket
  (`r2_incoming` disk, `R2_INCOMING_BUCKET`); confirm re-validates the bytes
  (size cap and magic bytes for the declared type) and writes them to the
  public bucket (`r2` disk, `R2_BUCKET`, served through `R2_PUBLIC_BASE_URL`)
  with a server-chosen `Content-Type` and an immutable `Cache-Control`. This is
  not optional: the AWS SDK refuses to sign `Content-Type` or
  `Content-Length` into a presigned URL (`SignatureV4::getHeaderBlacklist()` /
  `getPresignHeaderDenyList()`), and R2 has no POST policy, so a presigned PUT
  cannot stop a caller uploading any bytes with any type. Anything uploaded
  but never confirmed sits only in the private bucket until the sweep.
- **`products.image_key` is server-owned.** It is in
  `PushPayloadNormalizer::PRODUCT_SYNC_FORBIDDEN_FIELDS`, stripped from every
  push, and written only by `ProductImageService` with `_synced_at` stamped
  and no `_version` bump (the A-245 exemption for a stripped column). Do not
  start accepting it from sync.
- **The feature is off until configured and migrated.**
  `ProductImageService::isEnabled()` needs `PRODUCT_IMAGES_ENABLED`, a
  non-empty `R2_PUBLIC_BASE_URL` and the `products.image_key` column (A-225
  probe, cached per request; the service is bound `scoped`). Off means the
  write endpoints 404 and `GET /app/product-images/config` says
  `enabled: false`. The same migration adds `stores.pos_show_product_images`,
  and the client only shows that toggle while the feature is enabled, so no
  current client pushes the store column to a server that lacks it.
- **Authorization** (`ProductImageAccess`): a product outside the caller's
  stores, or with no `store_id`, is a 404 before any permission check; then
  `manage_products` via the caller's permission group (owners/admins pass).
  No plan gate: images are available on every plan.
- **Keys** are `stores/{store_id}/products/{product_id}/{uuid}.{ext}`, issued
  only by presign and remembered in the cache for the 5 minute URL lifetime;
  confirm accepts only a key issued for that product, and only once.
- **Storefront:** `StorefrontProductResource::image_url` is derived, never
  stored; `image_key` is in `Product::STOREFRONT_PUBLISHED_FIELDS`, so a change
  schedules a storefront rebuild like a price change.
- **`product-images:prune-orphans [--dry-run]`** runs daily at 04:30: incoming
  objects older than an hour, and public objects older than 24 hours that no
  product (trashed included) references. It lists the bucket under `stores/`;
  at fleet scale that listing will want paging by store.
- **Dependency:** `league/flysystem-aws-s3-v3` (pulls `aws/aws-sdk-php`, a
  large vendor tree for the FTP deploy).

## Nightly database backup (2026-11-17)

Whole-database disaster recovery, separate from the per-store manual backups
(`BackupController`, `backups:prune`).

- `backups:database` runs at 23:00 Africa/Lagos (`routes/console.php`). `DatabaseDumper`
  writes a gzipped SQL dump of every table in the connection's own database from one
  transaction snapshot (PHP, no `mysqldump` needed on the shared host). `BackupEncryptor`
  encrypts it; `DatabaseBackupService` uploads and verifies it.
- **MySQL `Schema::getTables()` lists every schema on the server**, not just the current
  one, so the dumper filters to `getDatabaseName()`. Without that the dump died on another
  database's `cache` table.
- **Encryption key custody.** The server holds only a public key (`BACKUP_ENCRYPTION_PUBLIC_KEY`).
  Each backup gets a random data key, sealed to that public key (libsodium sealed box), and the
  data is encrypted in chunks with secretstream. The matching key pair lives offline in the
  owner's password manager: a stolen server and stolen bucket still cannot read a backup.
  Create the pair with `php artisan backups:keygen` on your own machine.
- **Bucket and token.** `dumosrx-db-backups` is private. `R2_BACKUP_ACCESS_KEY_ID`/`R2_BACKUP_SECRET_ACCESS_KEY`
  must be an R2 token scoped to that bucket with **Object Read & Write** only; do not give it
  Admin. Retention is an R2 lifecycle rule, not code: `daily/` objects expire after 30 days,
  `monthly/` after 365 (the first of each month also writes `monthly/YYYY-MM.sql.gz.enc`).
  Keys are `daily/YYYY/MM/YYYYMMDD-HHMMSS.sql.gz.enc`.
- The command is a no-op until `R2_BACKUP_BUCKET` and the public key are set. A failure
  (dump, encrypt, upload, size mismatch, or an encrypted file under `BACKUP_MIN_BYTES`)
  is logged critical, emailed to the admins via `AdminAlertService`, and exits non-zero.
  There is no alert for a night that never ran (for example the scheduler stopped);
  `/admin/maintenance` exposes live config status, the last recorded scheduled or manual run
  (`SystemConfig` key `database_backup_last_run` with `status`, `trigger`, `ran_at`, `key`, `bytes`,
  `monthly_key`, `error`), up to 5 recent `daily/` objects, and a confirmed `"Run backup now"` trigger
  (`POST /api/v1/admin/maintenance/backup/run`, audited as `maintenance_backup_run`, returning 422
  when unconfigured instead of silently succeeding).
- **Restore drill** (rehearse against a scratch database, never production):
  1. Download the newest object from `dumosrx-db-backups` in the Cloudflare dashboard.
  2. On your machine: `php artisan backups:decrypt backup.sql.gz.enc backup.sql.gz --secret-key-file=keypair.txt`.
  3. `gunzip backup.sql.gz` and import it into an empty MySQL database
     (`mysql scratch_db < backup.sql`). It drops and recreates each table, so it must not
     be pointed at a live database.
  4. Spot-check row counts of `stores`, `users` and `sales` against production.
- The restore import itself has not been rehearsed yet; the dump and the decrypt round trip
  are covered by `tests/Feature/Backup`, and the dumper has been run read-only against a
  local MySQL database (75 tables dumped).

## Super-admin alerts & daily platform brief (2026-11-22)

- **Structured `SuperAdminAlertMail` (`app/Mail/SuperAdminAlertMail.php`, `resources/views/emails/super-admin-alert.blade.php`) & `AdminAlertService::send()`:** Accepts optional `$details` (`severity`, `badge`, `subject`, `meta`, `metrics`, `sections`, `action`) while staying backward-compatible with `($title, $messageLines)`. Every alert renders environment badge (`APP_ENV`), `Africa/Lagos` (`WAT`) and `UTC` timestamps, server host, grouped Key/Value tables parsed from `"Label: Value"` lines, XSS-safe line escaping (callers pass plain strings; `FeedbackController` no longer pre-applies `nl2br(e())`), and an admin CTA link. Do not add `ShouldQueue`.
- **PWA-era daily brief (`SendAdminDailySummary`, `AdminDailySummaryService`, `AdminDailyMetricsCollector`):** Replaced the `DownloadLog`-only `"Total Downloads: 0"` alert with an `Africa/Lagos` yesterday platform digest (`startOfDay()->utc()`..`endOfDay()->utc()`, excluding `is_demo` stores and soft-deleted `sales`/`online_orders`). Summarizes synced stores, distinct PWA/Web vs Desktop (`Desktop App ...` label) devices, active `app_version`/`build_sha` counts, multi-currency POS & storefront totals (`CurrencyTotals::fromPairs()`), subscription cash & 7-day expirations, `SyncHealthDaily` acceptance, `SyncFailure` counts, pending `Feedback` tickets, and security events; `DownloadLog` counts appear only when `> 0`.

## NAFDAC Greenbook catalog (`catalog:import-nafdac`, `NafdacCatalogService`)

- **Tables:** `nafdac_products` (reference data, `catalog_version` per row) and
  `nafdac_barcode_links` (`{barcode, store_id, greenbook_product_id}`).
  `AppServiceProvider` sets `defaultStringLength(191)`, so text columns that
  must hold up to 255 characters are widened explicitly
  (`2026_12_14_000002_widen_nafdac_products_text_columns`). SQLite tests ignore
  length, so this only fails on real MySQL.
- **Endpoints** (`/api/v1/app/catalog/nafdac`, `throttle:sync`): paged catalog
  (`since`, `after_id`, `snapshot_version`, `reset` when the client is ahead of
  the server), `POST barcode-link`, `GET barcode-lookup`. `linkBarcode()`
  verifies the store belongs to the caller (never trust `X-Store-Id` alone),
  needs `manage_products`, and refuses impersonation and demo stores.
- **Import:** `catalog:import-nafdac [path]` is partial by default. `--full`
  marks products missing from the file `Withdrawn`; it refuses a file holding
  under 80% of the active catalog unless `--force` is added. Rows with an
  invalid NRN are marked `Withdrawn` and version-bumped (so tills drop them)
  instead of deleted. Every change bumps `nafdac_catalog_version`.
- **Deploy:** run the migrations, then the import, on production. An empty
  catalog gives every till nothing to search.

## Global products catalog (`catalog_*` tables, 2026-12-24)

Spec: `docs/superpowers/specs/2026-12-23-global-products-catalog-design.md`. Internal, Super Admin only; no publishing, API or paid access (DEC-044 to DEC-052); the only egress is the audited Super Admin export (DEC-057). Code: `app/Services/Catalog/`, `app/Models/Catalog/`, `AdminCatalog{,Base,Decision,Run,Export}Controller`, `config/catalog.php`, migrations `2026_12_24_00000{1,2,3,4,5}`. No guide or "Did you know?" tip: the page is Super Admin only, so there is no store-facing feature to teach (deliberate).

- **Prices and store names (owner decision 2026-12-24, Super Admin page only; retires the earlier "no prices, no store names" rule, design `docs/superpowers/specs/2026-12-24-catalog-prices-names-parsing-design.md`):** `catalog_observations.selling_price` (decimal 14,2, nullable, migration 000005) is copied from `products.selling_price`; it is NOT in `CatalogFingerprint`. Incremental refresh updates it for rows the watermark picks up; `--reconcile` also compares the stored price to the live one and updates it when they differ even if the identity fingerprint is unchanged (a price-only change counts as `upserted` but never calls matching). Store names, currency and `is_demo` are read at query time from `stores` (`id, name, currency, is_demo, deleted_at` only, SELECT, never copied, so renames show without a refresh). `CatalogPriceStats` computes `price` = list of `{currency, min, avg, max, stores}` (strings, 2 decimals) with one grouped SQL query per page/detail over non-removed, non-demo observations with a price above 0 matched to a variant of the family; currencies are never mixed and an unpriced family gives `[]`. List rows, the detail family and each detail variant carry `price`; detail `store_differences` rows and possible-match rows add `store_name`, `currency`, `selling_price` (store_differences also `is_demo`; demo stores stay counted in `store_count` but are excluded from price stats). Prices of 0.00 mean the store never priced the product (`products.selling_price` is NOT NULL default 0), so stats ignore them (per-store rows still show the stored value); soft-deleted stores are ignored too; an empty store currency is reported as NGN; the average is rounded half-up in integer cents (SQL sums of integer cents, `intdiv` in PHP, no bcmath; `CatalogPriceStats`). Deploy: existing observations have NULL `selling_price` until a reconcile runs, so after migrating run `catalog:refresh --reconcile` (or the Reconcile stores button) once. Still excluded everywhere: cost, stock quantities, supplier and customer data. Anything published, exported or shared must mask names and prices itself.
- **Tables (server-only, outside the sync manifest, no link columns on `products`):** permanent = `catalog_products` (families), `catalog_variants`, `catalog_decisions`, `catalog_field_values`, `catalog_imports`, `catalog_import_rows`. Refreshable/rebuildable = `catalog_observations` (identity-field copy of store products), `catalog_matches`, `catalog_refresh_state` (per-store watermark). `catalog_products`/`catalog_variants` carry cached resolved columns plus `name_key`/`strength_key` (candidate lookup, migration 000002); variants carry `split_from_id` (migration 000003).
- **Read-only rule:** store `products` are read with SELECT only: identity columns plus `selling_price`, never cost (`default_cost_price`), stock, supplier or customer data. Tests use `tests/Concerns/AssertsStoreTablesUntouched`, which snapshots every table in `SyncController::PULL_TABLES` (plus `product_addons`, `stores`) before and after and asserts no change, `activity_logs` included with no exception.
- **Identity:** a family = same medicine (brand/generic, strength, form); a variant = a sellable pack (pack size, barcode, NAFDAC number). Different packs are variants, never collapsed. `CatalogIdentityKey::family()/variant()` (sha256 of `CatalogNormalizer` output) is the only place keys are computed; `variant()` takes an optional `split` (the `split_from_id`) so a `different` decision yields a distinct deterministic variant.
- **Matcher (`CatalogMatcher`, `CatalogMatchService`):** `matchFamily` then `matchVariant`. Barcodes count only if a valid GTIN (lengths 8/12/13/14, check digit, not restricted/in-house prefixes; under 8 digits ignored). A shared barcode alone is not `high`: it needs name overlap >= 0.5 and no differing DS/TS/Forte/Extra/Plus/Night-type suffix. Name number tokens matter ("Mixtard 30" vs "Mixtard 50" is not high; `x N` pack tokens and numbers equal to the observation's own strength/pack size are dropped; a bare-number-only difference is `possible` with `name_number`). A conflict outranks `high`. Family level: conflict only when NAFDAC disagrees while the barcode matches. Variant level: matching NAFDAC number with a different pack size gives `new_variant` (so a NAFDAC number admits new pack barcodes); same pack + matching NAFDAC + differing barcode is a conflict. Entries ending `_missing` in `differences` are informational only: the stored `catalog_matches.differences` keeps them (matching reads it), but API rows (possible matches, `store_differences`) expose only real differences in `differing_fields` and list the missing ones without the suffix in `missing_fields` (e.g. `strength`), so a row that only misses fields is not listed in `store_differences`. Unmatched observations create a family + variant with Store provenance; uncertain ones become possible matches, never grouped.
- **Name hints (`CatalogNameHints`, design `docs/superpowers/specs/2026-12-24-catalog-prices-names-parsing-design.md`):** `from(name)` returns `strength`, `dosage_form`, `pack_size` (normalised) and `remainder` (the name without them), parsing only number+unit strengths (`500mg`, `500 mg`, `250mcg`, `100iu`, `10%`, ratios `5mg/5ml`, `100iu/ml`, combos `80/480mg` kept as written) and one form word as a whole token (`CatalogNormalizer::FORMS` plus `EXTRA_FORMS`: syr, oint, gel, lotion, spray, suppository). It refuses (null) when the name holds two different strengths, two different form words or two different pack sizes. Bare numbers are never strengths ("Vitamin B 12", "Mixtard 30", "Augmentin 625", "24 Hours Perfume"). Grams are a strength only next to a tablet/capsule/caplet/injection/suppository word ("Ceftriaxone 0.5g injection"); otherwise grams, ml, cl, l, kg and `NxM` are a pack size ("golden mourn 950g", "lucozade boast 250ml s/s", "Funbact A cream 30g"). `derived(observation)` gives `derived_strength`/`derived_form` for blank stored fields only; stored observation fields are never changed and a stored value always wins over the name. Use: (a) `CatalogCandidateFinder` filters `strength_key` by the derived strength when the stored one is blank; (b) `matchFamily` returns `high` with hints only when the hint-filled strength AND form both equal the family's non-blank strength and form, the name tokens of both `remainder`s (observation explained by its strength only, never its pack) are identical (so suffix and number rules hold), and generic is not partly different; `matchFamilies` downgrades every hint-`high` family to `possible` when more than one qualifies (duplicate NAFDAC/suggestion families stay in review until merged); (c) a derived value that conflicts with the family's value makes the family `none` with `derived_strength`/`derived_form` in its differences (`possible` when a barcode/NAFDAC number is shared), never `conflict`; (d) derived pack size is informational and never used, variant matching is untouched. Matches store the values as top-level `derived_strength`/`derived_form` in `catalog_matches.differences`; possible-match and store-difference rows expose them (null when absent). Decisions still win. "atenolol 50mg" (no form word) stays `possible`; "atenolol 50mg tabs" groups. When the name parses a strength or form that differs from a STORED value ("Panadol 1000mg tabs" with stored 500mg, "Panadol 500mg caps" with stored form Tablet), `derived()` returns nothing and the stored-only result stands. Measurement caveat: the 21/39 possible-to-grouped figure in `tests/fixtures/catalog/name-hint-store-names.json` starts from an empty catalog; on real data, existing exact-key auto families win ties over a hint-`high` NAFDAC/suggestion family, so real gains may be lower.
- **Retail matching pathway (`CatalogRetailMatcher`, dry run only, owner direction 2026-12-24):** a separate pathway for ordinary retail goods whose names carry neither strength nor form ("coke plastic", "nasco cornflakes 45g"); it never changes `CatalogMatcher`'s pharmaceutical rules and is NOT wired into `CatalogMatchService`. `match()` returns `disabled` unless `config('catalog.retail_matching_enabled')` (`CATALOG_RETAIL_MATCHING_ENABLED`, default false); `evaluate()` is ungated and used by the dry run. An observation is eligible only when its stored strength and dosage form are blank, `CatalogNameHints::from(name)` yields neither, and the name has no unit strength (`500mg`, `5%`) or `CatalogNormalizer::FORMS` word (catches names where hints refuse two strengths or forms). It would group with a candidate family only when exactly one candidate has a `CatalogNormalizer::name`-equal name (brand, else generic) AND blank strength and form; that family must have no barcode/NAFDAC conflict (`CatalogMatcher::identifiers()`: valid GTINs and NAFDAC numbers only; both present and different rejects, absent is fine), no conflicting normalised manufacturer when both are present, and no ignore or `different` decision against one of its variants (`CatalogDecisionApplier::outcome`). Pack size is not compared: once grouped, `matchVariant` places the observation (same barcode or NAFDAC number, or same pack, joins that variant; otherwise a new variant in the family). Outcomes: `would_group` or one of `observation_has_strength_or_form`, `name_differs`, `candidate_has_strength_or_form`, `ambiguous_candidates`, `identifier_conflict`, `manufacturer_conflict`, `decision`; generic name is not compared. Exact equal names with the same generic already share a family identity key and group as `high`, so would-group cases are mostly items whose generic differs or whose family came from an import or override. `catalog:retail-dry-run {--limit=25} {--json}` (service `CatalogRetailDryRun::run(limit, chunk)` for a later web screen) reads `possible` matches of non-removed observations with `chunkById` (500), finds candidates with `CatalogCandidateFinder` and prints total possible, eligible, would-group, would-stay-possible, the reason counts and up to `--limit` samples per outcome (observation id, store name, observation name, candidate family name). It issues SELECT statements only (no writes, cache or ActivityLog; `CatalogRetailDryRunTest` pins this with `DB::listen`, `AssertsStoreTablesUntouched` and catalog table snapshots) and is not gated by `CATALOG_REFRESH_ENABLED`.
- **Refresh (`CatalogObservationRefresher`, `catalog:refresh [--reconcile]`):** incremental per store from the `catalog_refresh_state` watermark (`updated_at >=`, capped at now); nightly `--reconcile` compares id, `updated_at` and `CatalogFingerprint` of the identity fields; deleted products/stores become tombstones (row kept so decisions resolve). Each chunk upserts and matches changed observations in one transaction; a failed store keeps its partial work and the watermark does not advance. `config('catalog.refresh_enabled')` (`CATALOG_REFRESH_ENABLED`, default OFF) gates `catalog:refresh`, `catalog:rebuild` and both `routes/console.php` schedule entries (every 15 min, daily 02:30); `catalog:import` refuses in production while it is off. Keep it OFF in production until client agreements are confirmed (ACT-015). Imports: `catalog:import suggestions|nafdac|undo --import=<id>` (idempotent, undoable, import rows hold before/after field-value ids; NAFDAC provenance is recorded as field values, never overwriting You).
- **Runs (Catalog data panel, `CatalogRunService`, `catalog_runs`, migration 000004, DEC-049):** the five actions `import_suggestions|import_nafdac|refresh|reconcile|rebuild` run as client-driven bounded batches (no queue worker on shared hosting). `POST /runs {action}` creates a run and executes its first batch; `POST /runs/{id}/step` executes the next; each batch works until `config('catalog.run_budget_seconds')` (default 15, measured from the batch start including the strength-warning replay) elapses, checked after each chunk (always at least one chunk), then stores the cursor. `step` takes `Cache::lock('catalog-run:{id}')` (non-blocking, budget + 60 s; needs a lock-capable cache store, and the `database` store needs a `cache_locks` table, ACT-020); a step that cannot get it, or finds the run no longer running after re-reading it, returns the run without running a batch. Batch entry points (`BatchResult`: cumulative `processed`, `total`, `nextCursor`, `done`, per-batch `summary` counts that the run sums): `CatalogImportService::importSuggestionsBatch` (cursor `{import_id, offset}`) / `importNafdacBatch` (`{import_id, after: greenbook_product_id}`), all batches of one import share one `catalog_imports` row (completed on the final batch, failed on a throwing batch, so `catalog:import undo` still covers it; `CatalogStrengthSanity` is replayed over the rows before the cursor so warnings match a full run); `CatalogObservationRefresher::refreshBatch` (`{after_store, store, after, since, max_seen}`: a store's watermark is written only when that store finishes and is capped at `since`, the store's start time; the batch continues past a failing store, which counts in `failed_stores`; the run then ends `failed` with `stores_failed`, see below); `CatalogMatchService::rebuildBatch` (`{phase: observations|decisions, after, after_decision}`: the decision phase pages active decisions by id so a decision reverted between batches cannot skip a key; the first batch clears `catalog_matches`, orphan archiving and `CatalogMissingCounts::refresh()` happen on the final batch only, so matches are partial while a rebuild is running. Overwriting matches in place was tried and rejected: for a `different` decision the side that gets split depends on the previous match rows, so the end state would differ from a clear-then-match rebuild). The commands call the same batches in a loop with an infinite budget, so their behaviour is unchanged. One active run per action through the unique nullable `catalog_runs.active_action` (cleared when a run finishes); a second start returns the active run; a run whose `heartbeat_at` is older than 15 minutes is marked `abandoned` (its still-running `catalog_imports` row becomes `failed`, still undoable) and a new one starts. An import run whose cursor names an import that is missing, reverted or no longer `running` (undone mid-run) fails with `import_failed`. A finished refresh/reconcile refreshes `CatalogMissingCounts`; if any store failed the run ends `failed` with `stores_failed` (summary kept). `catalog:refresh` and `catalog:rebuild` (CLI and schedule) print a message and exit successfully without work while a non-stale panel run of the same family (`refresh`/`reconcile`, or `rebuild`) is active. The gate matches the commands: `refresh`/`reconcile`/`rebuild` need `catalog.refresh_enabled` (422 `refresh_disabled`), imports are refused in production while it is off (422 `imports_disabled`); `step` re-checks the gate and fails the run with that code. A throwing batch is reported through `CatalogSafeReport` (see below) and the run fails with a fixed `error_code` (`import_failed`, `refresh_failed`, `rebuild_failed`, plus `stores_failed`), never the exception text. `catalog_runs` (with `requested_by`) is the audit trail; no ActivityLog rows.
- **Safe exception reporting (`CatalogSafeReport`):** every catalog catch/report site (refresher per-store failures, run batches, the `rescue()`d `CatalogMissingCounts::refresh()` calls, and `AdminCatalogBaseController::catalogResponse`'s 500 log line) reports `CatalogSafeReport::sanitize($e)` instead of the original, because a failing statement's `QueryException` message embeds the SQL with its bound values (store product names, selling prices) and Sentry also reads frame arguments. The copy keeps the class, code, file, line and the trace frames without `args`; a `PDOException`/`QueryException` gets `Catalog operation failed (SQLSTATE x, driver code y).` with empty SQL and bindings and `errorInfo` without the driver message; any other exception gets `Catalog operation failed.` (only `CatalogRunRefused`'s fixed messages are kept); the `previous` chain is sanitised the same way. Exceptions that escape uncaught (outside these sites) still reach Laravel's own log files with the raw message locally, but `config/sentry.php` sets `before_send` to `App\Support\SentryRedactor::beforeSend` (a static callable, so the config stays cacheable), which rewrites any Sentry exception value of a `QueryException`/`PDOException` type, containing ` (Connection:` or starting with `SQLSTATE` to `SQLSTATE[x]: SQL statement omitted` (SQL and bindings gone) and leaves every other event untouched (`SentryRedactorTest`).
- **Decisions (`CatalogDecisionService`, `catalog_decisions.target` JSON):** `same` `{observation:{store_id,store_product_id}, variant_id}`; `different` `{a:{observation}, b:{observation}|{variant_id}}`; `ignore` `{observation}`; `override` `{owner_type:product|variant, owner_id, field, value, previous_value, previous_column}`; **archive is an `override` of the pseudo-field `status`** (value `archived`; consumers must treat `field = status` as archive, not a data field); `merge` `{kind:families|variants, absorbed_id, survivor_id, previous_status, moved[], collapsed[], merged_into_moved[]}` (`merged_into_moved` records already-merged variants pointing at moved variants so undo can detect a later merge). Undo (`DELETE /decisions/{id}`, `revert`): newest first; a merge whose survivor/targets were later merged away, or an override superseded later, is refused ("revert the later merge first"); You overrides are upserted (never duplicated); every change goes through model saves so `name_key`/`strength_key` refresh. Ids are string UUIDs; unknown ids give 422 (family detail 404).
- **Field resolution (`CatalogFieldResolver`):** You > NAFDAC > Suggestions > Store. Category is the exception: You > NAFDAC only, else "Uncategorised" (store `category_id` is per-store). Conflicting store-only values stay `unresolved` with every competing value and provenance; a field with no value is `missing`. NAFDAC is resolved through `greenbook_product_id` and never copied (identity fields cached on the family are refreshed on import).
- **Bulk review actions (`CatalogBulkDecisionService`, `CatalogBatchRevertService`, `CatalogCreatedEntries`, `AdminCatalogBulkDecisionController`):** `POST /decisions/bulk {action: confirm|keep_separate|ignore|new_product, items: [{store_id, store_product_id}] (1..50, unique), variant_id? (confirm only, overrides the auto choice for every item)}` returns `{batch_id, applied, skipped: [{store_id, store_product_id, reason}]}` (`batch_id` null when nothing applied). No blanket "ignore all": every observation is named. Store and product ids are lower-cased before the duplicate check, so the same observation in a different UUID casing is `duplicate_items`. Items must be existing non-removed observations (422 codes `duplicate_items`, `unknown_observation`, `unknown_variant`, `invalid_item_count`; shape errors are standard Laravel 422). Skip reasons: `already_grouped` (match `high`), `already_ignored`, `already_separate` (keep_separate/new_product on a row whose match is `none` with `decision: different`), `not_possible` (confirm needs `possible`), `no_candidate` (also: the chosen or only candidate variant is archived or sits in an archived family, or keep_separate/new_product would land in a family or variant archived by decision), `ambiguous_candidates` (confirm needs exactly one surviving candidate variant in `catalog_matches.differences.candidate_variant_ids`). Applicable items are written in ONE transaction, each as an ordinary decision (`confirm` = `same`, `ignore` = `ignore`) with `target.batch_id`, then re-matched via `CatalogMatchService::rematch`; missing counts refresh once, `rescue()`d through `CatalogSafeReport` (also on undo) so a cache failure after commit still returns the batch id. `keep_separate` and `new_product` are the same operation (two labels): `CatalogEntryBuilder` creates (or reuses) the observation's own auto family and variant from its identity fields and a `same` decision pins the observation there (target also carries `created: {family_id?, variant_id?}`, only entries this call created), so rebuilds keep it separate and identical observations from other stores join the same family through the exact identity key; no schema change, the matcher is untouched. `DELETE /decisions/batches/{batchId}` reverts every still-active decision of the batch in ONE transaction (`{batch_id, reverted, already_reverted}`; unknown batch 404, fully reverted batch 422 `batch_already_reverted`), then `CatalogCreatedEntries::release` HARD-DELETES the auto family/variant (and their field values) that the batch created when no match or active decision still uses them, the entry is still `origin = 'auto'` and a variant has no `greenbook_product_id` (later NAFDAC enrichment or an import keeps it), so the prior state is restored exactly (batch undo takes the union of `created` and the observations over ALL decisions of the batch, including ones already reverted individually, so no order of partial reverts orphans entries; single `DELETE /decisions/{id}` of such a decision releases them too; entries that already existed are never deleted and a re-activated archived family is left active until the next rebuild archives orphans). Decisions of a batch are independent, so undo order within a batch does not matter.
- **Audit seam and table (DEC-048 option B, DEC-056):** every catalog decision audit write goes through `CatalogAudit::record($action, $decision, $actorId, ?$batchId)` (exports use `CatalogAudit::export()`/`updateExport()`, action `CATALOG_EXPORT`, `subject_type` null, see Export; the legacy migration command copies rows through `CatalogAudit::copyLegacy()`), which writes only to the server-only `catalog_audit_logs` table (migration `2026_12_24_000006`, model `App\Models\Catalog\CatalogAuditLog`; columns `id` uuid, `actor_id`, `action`, `subject_type` (`catalog_decision`), `subject_id` (decision id), `batch_id`, `properties` (`{type}`), `created_at`; no `store_id`; not in the sync manifest). Actions: `CATALOG_SAME/DIFFERENT/IGNORE/NEW_PRODUCT/OVERRIDE/ARCHIVE/MERGE_FAMILIES/MERGE_VARIANTS/REVERT/EXPORT`; bulk actions and batch reverts log one row per decision with `batch_id` set. Catalog code writes nothing to any synced table, `activity_logs` included, so the Activity Log screens show no catalog actions. `CatalogAuditSeamTest` fails if `ActivityLog`/`activity_logs` appears under `app/Services/Catalog` or the `AdminCatalog*` controllers. `catalog:audit-migrate-legacy {--apply}` (dry run by default) moves the legacy `activity_logs` rows with a `CATALOG_` prefix and NULL `store_id`, written before DEC-048 was resolved, into `catalog_audit_logs` and deletes them in one transaction; it never runs automatically.
- **Recent decisions (`GET /decisions/recent`, `CatalogRecentDecisions`, `CatalogDecisionLabels`, `AdminCatalogDecisionController::recent`):** a durable, paginated history so an undo is no longer limited to the 10 second toast. Query `page` (int >= 1) and `per_page` (10, 25, 50, default 25, else 422). Entries are grouped in SQL by `COALESCE(target->batch_id, id)` (the group key is built with the query grammar's `wrap('target->batch_id')`, which is `json_unquote(json_extract(target, '$."batch_id"'))` on MySQL and `json_extract` on SQLite) so a bulk batch is ONE entry; order is `max(created_at)` desc then key desc; no retention cutoff. A constant number of queries per page regardless of size (group page, count, decisions of the page keys, observations+stores, variants, families, users). Entry: `{key, kind: batch|single, batch_id, decision_ids (max 50), action, count, created_at (latest, ISO), actor_name (users first/last name of the latest decision, null if missing), status: active|reverted|partly_reverted, reverted_at (latest or null), can_undo (false only when every decision is reverted; stacked-merge acceptance is NOT predicted, the revert endpoint stays the judge), summary: {items: [{label}] (max 3), more}}`, plus `meta {page, per_page, total, last_page}`. Actions: bulk `confirm|keep_separate|ignore` (`new_product` and `keep_separate` are indistinguishable in storage and both read `keep_separate`), single `same|different|ignore|override|merge|archive` (an override of `status` is `archive`). Labels never carry prices, cost, stock, supplier or raw JSON: observations are `name (store name)` (stores read through the existing left join, name only), overrides `<field> set to "<value limited to 40>" on <family or variant>`, archive the family or variant name, merges `<absorbed> into <survivor>`. Pinned by `CatalogRecentDecisionsTest` (key sets, grouping, statuses, ties, validation, constant query count, read-only guard) and the route matrix in `AdminCatalogControllerTest`. Known limit: a single revert 422 does not carry a machine code (already reverted and stacked rejections share a status), unlike the batch revert's `batch_already_reverted`.
- **Export (`POST /export`, `AdminCatalogExportController`, `CatalogExportService`, `CatalogExportQuery`, `CatalogCell`, DEC-057, owner decision 2026-12-24):** body `{format: csv|json, include_price_stats?: bool, include_store_names?: bool, filters?: {search (max 100), missing, status (default active), source}, after?: uuid, export_id?: uuid, limit?: 100..1000 (json, default 500)}`; any invalid body is `422 {code: catalog_export_invalid}` (no field messages). One row per non-merged variant, ordered by variant id, columns `family_id, variant_id, brand, generic_name, strength, dosage_form, manufacturer, category, pack_size, barcode, nafdac_number, status, store_count`. Family fields are the cached resolved columns and `category` uses the list's You > NAFDAC > column > NAFDAC row > "Uncategorised" rule (`CatalogListQuery::categories`), not a per-row `CatalogFieldResolver` call (N+1). `status` is `archived` when the family or the variant is; the status filter works at row level (active = both active, archived = either archived). `store_count` uses the list's semantics (distinct non-removed observations, demo and soft-deleted stores included), while `priced_stores` and `stores` exclude demo and soft-deleted stores, so `store_count` can be higher than both. **Masking is per export, identity only by default:** `include_price_stats` adds `currency, price_min, price_avg, price_max, priced_stores` from `CatalogPriceStats::forVariants` (price > 0, non-demo, non-deleted stores, integer-cent half-up average, one row per variant x currency, never mixed; an unpriced variant keeps one row with those columns empty); `include_store_names` adds `stores` (non-demo, non-deleted store names via `stores.id/name` only, sorted, joined with `; `, first 20 then `+N more`). `format=csv` streams with `streamDownload` (UTF-8 BOM, `text/csv; charset=UTF-8`, `Content-Disposition: attachment; filename=dumosrx-catalog-YYYY-MM-DD-HHmm.csv` in UTC, `Cache-Control: no-store`, `X-Accel-Buffering: no`), reading keyset chunks of 500 (`$chunk` constructor default, overridable in tests via `$this->app->when(...)->needs('$chunk')`), about 7 queries per chunk, `fflush`+`flush` per chunk. `format=json` returns `{export_id, columns, rows, next_after, total_estimate}` on the first page (total = matching variants) and `{export_id, rows, next_after}` after; a continuation must send `after` with the `export_id`, which must be a `CATALOG_EXPORT` audit row of the same admin, `format json`, under 60 minutes old (else `422 {code: catalog_export_expired}`), and it reuses the switches and filters stored on that audit row, so a later page cannot widen what was audited. **Audit:** exactly one `catalog_audit_logs` row per export via `CatalogAudit::export()` (action `CATALOG_EXPORT`, `subject_type` null, properties `{format, include_price_stats, include_store_names, filters: {search, missing, status, source}, row_count}`; plus `completed`; CSV writes it before streaming with `row_count` null and updates `row_count` + `completed` when the stream ends or fails; JSON creates it on the first page with that page's row count and `completed: next_after === null`, and every continuation page adds its rows to `row_count` and sets `completed` when `next_after` is null, so `row_count` is rows served (a replayed page counts again); updates go through `CatalogAudit::updateExport()`). It holds the admin's own validated filter values (the search text included) and never exported data. A live `export_id` can be replayed by the same admin for its 60 minute window without a new audit row (same data, same actor, options cannot be widened); accepted. **Injection:** every string cell whose first character after any leading whitespace, line feed or BOM is `=`, `+`, `-`, `@`, tab or CR gets a leading `'` (`CatalogCell::safe`, regex `/^[\s\x{FEFF}]*[=+\-@\t\r]/u`, invalid UTF-8 is quoted too, idempotent); numeric columns (`store_count`, prices, `priced_stores`) are written as numbers and not touched; JSON rows are raw and the browser applies the same rule (`web/lib/utils.ts` `neutralizeCell`). **Throttle:** named limiter `catalog-export` (`AppServiceProvider`): 6 starts per minute per admin (CSV or a JSON first page), continuation pages (with `export_id`) 120 per minute in their own bucket. The web UI never uses `format=csv`: it builds CSV and XLSX in the browser from the audited JSON feed, so completeness is proven by reaching `next_after: null`. `format=csv` is the scripted/API path and signals failure in-band: if anything throws after streaming started, `stream()` reports it via `CatalogSafeReport`, writes a final row `EXPORT FAILED: this file is incomplete. Do not use it.` (`CatalogExportService::FAILURE_MARKER`), flushes, and records `completed: false` with the rows written on the audit row; the HTTP response itself still ends normally (headers are already sent). Scripts must treat a file whose last row is the marker as failed (or check the audit row). The connection is deliberately not aborted: rethrowing would make Laravel's global handler append an error page to the CSV body, and killing the worker from application code (an earlier `posix_kill` design, removed) skips shutdown handlers and the Sentry/log flush, differs per SAPI and would kill `artisan serve` and test runners. Failures before streaming use `catalogResponse` (fixed 500). XLSX is built in the browser because the server has no spreadsheet library and no declared `ext-zip` (no composer dependency, no `ZipArchive`). Tests: `tests/Feature/Catalog/CatalogExport{Csv,Json,StreamFailure}Test.php`, `tests/Unit/Catalog/CatalogCellTest.php`, helper `tests/Concerns/BuildsCatalogExports.php`. The export queries are verified on SQLite only (real-MySQL check ACT-032); who may receive an export is open (ACT-031).
- **Store purge:** `AdminStoreDeletionService` hard purge erases that store's `catalog_observations`, their `catalog_matches` and its `catalog_refresh_state` (privacy erasure). DumosRx-owned tables (families, variants, decisions, field values) remain; decisions may reference purged observations and the resolver tolerates dangling observation keys.
- **API (`/api/v1/admin/catalog`, all `role:super_admin` + `can:manage,CatalogProduct` via `CatalogPolicy`):** `GET /` (filters; optional `per_page` of 10, 25 or 50, default 50, anything else 422; PAGE_SIZE 50 is the hard maximum), `GET /missing-counts` (cached `catalog:missing-counts`, refreshed by `CatalogMissingCounts::refresh()` after an import, a rebuild, a decision and a finished refresh/reconcile panel run; the `catalog:refresh` command does not refresh it), `GET /possible-matches` (same `per_page` rule; rows carry `candidates`), `GET /families/{id}` (stores carrying it with name, currency, price and demo flag, per-store differences capped at 50, `merged_variants`, `archive_decision_id`, `merge_decision_id`; possible-match rows carry store name, currency and price; no cost, stock, supplier), `PATCH /families/{id}` (brand, generic_name, strength, dosage_form, category, manufacturer), `PATCH /variants/{id}` (pack_size, barcode, nafdac_number), `POST /families|variants/{id}/archive`, `POST /families|variants/merge`, `POST /decisions` (same|different|ignore), `DELETE /decisions/{id}`, `GET /decisions/recent`, `POST /decisions/bulk`, `DELETE /decisions/batches/{batchId}`, `GET /data` (`counts` {families, variants, observations, possible, conflict, unmatched}, `last_runs` per action {status, processed, total, error_code, started_at, finished_at, summary} or null, `active_run` (only the newest active run, even if runs of other actions are active), `refresh_enabled`, `imports_enabled`), `POST /runs` and `POST /runs/{id}/step` (run: id, action, status `running|succeeded|failed|abandoned`, processed, total, error_code, started_at, finished_at, summary).
- **Column widths and ids:** `generic_name` on families is TEXT (NAFDAC `active_ingredients` is TEXT, kept to 2000 chars; the override cap stays 255), `strength`, `dosage_form`, `pack_size`, `barcode`, `nafdac_number` are varchar(255) on families, variants and observations (store `products` columns are 255, NAFDAC `pack_size` 160, `strength` 255); SQLite tests cannot catch over-length values, so override values are capped per field (category 100, others 255) with a 422 and `CatalogSchemaTest` pins the widths. Route `{id}`s use `whereUuid` and body ids use the `uuid` rule.
- **Known limits:** candidate lookup is by first word of the name (`name_key`), so recall is limited and capped at 50; overriding a matching field (barcode/NAFDAC/pack) rematches and can move grouped observations to conflict; undoing a family merge then a variant merge in reverse order can leave an orphan auto variant until `catalog:rebuild` (KNOWN_BUGS A-570); `catalog_decisions` is queried with JSON-path scans (no indexed `owner_id`); the `none`-confidence possible-match query scans with JSON extract; `whereJsonContains`/JSON-path queries are verified on SQLite only (run on MySQL, ACT-018); store products with NULL `store_id` are never observed; "500mg" vs "0.5g" and "12"/"12s"/"1x12" are not reconciled (admins merge); forms such as "Film coated tablets" are unmapped, so form equality is never relied on alone; alphanumeric barcodes normalise to null; name hints never reconcile units (`ug` vs `mcg`, `0.5g` vs `500mg`), and because the derived strength narrows candidates and a differing one makes a family `none`, spelling-only differences (`250mg` vs `250mg/5ml`, `625mg` vs `500mg/125mg`, `100iu` vs `100iu/ml`, `0.5g` vs `500mg`, `80/480mg` vs `80mg/480mg`) drop the real family and create a near-duplicate auto family that admins should look for and merge and a name with a form word but no unit strength ("Augmentin 625 tabs") stays `possible`; the first full match pass can list fewer possible candidates than the next one (A-490); pack-size/`x N` numbers dropped from names can hide a distinguishing number when the family brand has no number (e.g. 'Mixtard 30' with pack 30 vs family 'Mixtard' matches high).

## Stock batches: non-unique (`product_id`, `batch_number`)

- `2026_12_21_000001_relax_stock_batches_unique_batch_number.php` replaces
  `UNIQUE(product_id, batch_number)` on `stock_batches` with a plain index
  (`stock_batches_product_id_batch_number_index`). The plain index is added
  first so MySQL keeps the `product_id` foreign key backed while dropping the
  unique constraint (looked up dynamically via `Schema::getIndexes('stock_batches')`).
- **Why:** PO partial receipts without a lot number and legacy queued blank-number
  inserts backfilled to `"Opening Stock"` can legitimately produce two batches
  for the same product with the same `batch_number`. Relaxing the constraint
  heals stuck items on shipped clients on their next sync retry, while the
  client's `push-request.ts` `"Opening Stock"` default stays because the server
  column remains `NOT NULL`.
