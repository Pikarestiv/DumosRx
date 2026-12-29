# Admin Store Fleet: search, navigation and deletion

Covers the super-admin console's Store Fleet page (`web/app/admin/stores`),
its detail page (`web/app/admin/stores/details`) and the endpoints behind
them.

## Search

`GET /admin/stores?search=` matches store name, store id, **device id**
(`stores.device_id`) and the owner's first name, last name or email.
Device id was added so the founder can paste the identifier printed on a
terminal and land on the store it belongs to; the fleet row renders the
device id under the store id for the same reason.

The input is debounced client-side at **300 ms** (`SEARCH_DEBOUNCE_MS` in
the page), the query keeps the previous page's rows via TanStack's
`placeholderData: keepPreviousData` and holds them for a 30 s `staleTime`,
and a search edit resets pagination to page 1. Those four together are what
stop a keystroke from both re-querying and blanking the table.

## Navigation

`adminStoreDetailPath()` in `web/lib/admin-routes.ts` is the only place a
link to one store's detail page is built. It is used by:

- the store-name cell's `<a href>` (the primary "view" action, and the
  keyboard-operable one),
- the kebab's "View Store Details" item,
- the dashboard's Recent Stores dialog "View Full Profile" button.

That last one used to push `/admin/stores?search=<uuid>`, landing on the
fleet list pre-filtered by id instead of the store itself.

The `<tr>` keeps its native `role="row"`: a row carrying `role="link"`
destroys the table's semantics for assistive technology and makes the kebab
an interactive control nested inside a link. The link affordance lives on
the store-name cell instead, as a real anchor, so keyboard and screen-reader
users get a normal link with a real target. The row's own `onClick` stays as
a mouse-only convenience.

Because the row still navigates on click, the kebab's whole table cell stops
`click` and `keydown` propagation. Any new interactive control added to a
row must sit inside a cell that does the same, or it will navigate as well
as doing its own job.

## Archive (soft delete)

`DELETE /admin/stores/{id}` sets `stores.deleted_at` (plus `deleted_by_id`
and an internal `deletion_reason`). `Store` uses `SoftDeletes`, so an
archived store disappears from the fleet list and every other Store query.
Nothing is removed and `POST /admin/stores/{id}/restore` puts it back. The
fleet's Filters menu has an Archived section (`active` / `only` / `all`)
which maps to the endpoint's `archived` query parameter.

Hiding the row is not enough to stop the store working, because the sync
endpoints resolve their tenant scope from `users.store_id` and never load
the `Store` model. Archiving therefore **revokes every `personal_access_token`
belonging to the owner and the store's staff**, the same revocation the purge
performs. Restoring does not re-issue them; everyone simply logs in again.

`CheckAccountStatus` resolves the store with `withTrashed()`. Without it a
soft-deleted store returned `null` and the suspension check was skipped
entirely, so archiving a *suspended* store un-suspended it at the API level.
The middleware now also returns `403 STORE_ARCHIVED` for any session that
still holds a valid token when its store is archived, instead of leaving the
owner with silent empty pulls and rejected pushes.

`AdminUserService::deleteUser()` archives the owner's stores as a side effect
of soft-deleting the owner. It stamps `deleted_by_id` and a
`deletion_reason` naming the deleted owner, and `restoreStore()` refuses
(422) to restore a store whose owner is still soft-deleted — otherwise a
restore would put a live store back in the fleet with no owner.

## What the status actions really do (store page wording)

The store page's Status card describes each action in one line. The design
handoff's lines were wrong in three places; the card uses these, and any copy
describing these actions must match the code:

- **Test store** (`is_demo`): "Keeps it out of every total." Nothing in
  billing reads `is_demo`, so it does not keep a store out of billing.
- **Suspend:** "Locks the app for everyone at this store the next time each
  device connects. You can undo this." Devices lock on their next server
  contact (offline tills keep selling until then), and suspension also sets
  the owner `is_active = false`, which `CheckAccountStatus` checks first, so
  the owner is locked out of **every** store they own.
- **Archive:** "Hides the store and signs everyone out. Their plan isn't
  changed. You can bring it back." Archive leaves the plan untouched and
  deletes the tokens of every store user including the owner, so a
  multi-store owner is signed out of all their stores (they can sign back in
  to the others).

## Turning off a user's sign-in (`POST /admin/users/{id}/deactivate`)

It sets `users.is_active = false` and nothing else: no token is revoked and no
store status changes. `CheckAccountStatus` checks `is_active` first, for every
role, so from the next request every token that user holds gets 403
`ACCOUNT_SUSPENDED` (reason "Your user account has been deactivated…"). What
that means for an owner, pinned by `DeactivatedOwnerTillTest`:

- A till is linked by the owner (`TillRelinkController` refuses anyone else)
  and syncs on the owner's token, so every till set up with the owner's
  account is refused on its next server call. The client
  (`client/lib/api/base-client.ts`) then writes `status = 'Suspended'` to every
  local `stores` row and reloads into the suspended screen, so staff using PINs
  on that till are locked out too. Sales rung up offline before that call stay
  queued.
- A staff member who signs in with their own account keeps working (200 on
  the same store).
- Turning the owner back on restores the same token, no relink: the store row
  still says `Active` on the server, and the client's privileged stores pull
  (`syncSubscriptionStatus`, on app load, on reconnect and every 30 minutes)
  overwrites the local `Suspended`. "Refresh Account Status" on the locked
  screen runs a full sync, which may not re-send the unchanged store row, so a
  reload is the reliable way back.

Guards on the service (`Concerns\GuardsDeactivation`): turning a super admin
off or back on needs a super admin caller (403, checked first); turning one off
also needs another active super admin (422 "There must always be at least one
super admin."), counted under row locks in the write's transaction;
self-deactivation is still 422 on the controller. Before A-572 a super admin skipped the `is_active`
check, so a turned-off super admin's unexpired token kept working.

## Unsuspend undoes only what the suspension did (A-503)

`StoreSuspensionService` sets `stores.status` and also deactivates the owner,
but only if the owner was active; the `ACCOUNT_SUSPENSION` row (now carrying
`store_id` and the admin in `user_id`) records `properties.owner_deactivated`.
Unsuspend reactivates the owner only when the latest suspension row for the
store says it deactivated them **and** no `USER_DEACTIVATION` row for that
owner (`properties.target_user_id`, written since this fix) is newer than that
suspension. Suspending an already-suspended store carries the earlier flag
forward. A suspension row from before this fix has no flag, so unsuspending
one keeps the old behaviour and reactivates the owner; that shim can retire
once no store suspended before 2026-12-24 is still suspended.

## Restore puts the store back exactly as it was — suspension included

Archiving does not clear `stores.status`, so a store suspended before it was
archived comes back suspended, and `CheckAccountStatus` keeps 403-ing its
owner and staff after a restore that looked successful. That used to be
silent (A-41). `POST /admin/stores/{id}/restore` now answers with
`was_suspended`, `suspension_reason` and an admin-facing `warning` string
(`AdminStoreDeletionService::restoreWarnings()`), the `STORE_RESTORED`
activity row repeats the suspension in its description, and the fleet page's
restore action shows a warning toast instead of "is active again" whenever
`was_suspended` is true. Unsuspending is still a separate, deliberate act.

**If `stores.store_slug` or `stores.device_id` uniqueness is ever made
soft-delete-aware** (unique only among non-archived rows, which is what
reclaiming an archived store's slug would require — see A-93 in
`docs/FIXED_BUGS.md`), `restoreStore()` needs an explicit collision check
added at the same time: another store could legitimately have taken the
archived store's slug or device id in the meantime, and the restore would
then fail on the unique index, or succeed into a duplicate. With today's
unconditional unique indexes that collision cannot happen, so no check
exists.

## Permanent delete (purge)

`DELETE /admin/stores/{id}/purge` is irreversible and exists for the
founder's own mistakes, e.g. a duplicate store created during a demo.

Most `store_id` columns in this schema carry no database-level foreign key
(see `add_store_id_to_domain_tables`), so nothing cascades on its own and a
bare `forceDelete()` would strand every product, sale and staff row.
`AdminStoreDeletionService::purgeStore()` therefore introspects the live
schema for every table with a `store_id` column and clears each one, which
also covers tables added later without editing the service. It then removes
the store's staff accounts, their subscriptions, payment transactions and
API tokens, and the owner account too — but only when that owner owns no
other store.

Three guards:

- The purge is refused (422) when the store's owner holds a platform role
  (`super_admin`, `platform_admin`, `agent`) or is the acting admin's own
  account. Both used to proceed and then fail partway through on the
  activity-log foreign key.

- `confirmation` must be the store's name, compared trimmed and
  case-insensitively (owner ruling O5, 2026-12-25). It is validated
  server-side, so a direct API call cannot skip the friction the dialog
  imposes; the dialog's "Delete for good" button stays off until the typed
  text matches the same way. The old literal `DumosRx` is still accepted,
  exactly as typed, for one release so shipped admin bundles keep working;
  retire it per ACT-048. `TrimStrings` is skipped for this route
  (`AppServiceProvider`) so the legacy phrase stays an exact match; the
  name check trims for itself. An unknown store id is a 404 before the
  confirmation is checked. The `STORE_PURGED` row records the actor,
  `rows_removed` and `confirmation` (`store_name` or `legacy_phrase`), which
  is how to tell when nobody uses the legacy phrase any more.
- Every archive/restore/purge route carries `role:super_admin` in
  `routes/api.php`, on top of the group's `permission:manage_platform`. The
  UI hides the menu entries for other roles purely to avoid dead items.

### Purge preview (`GET /admin/stores/{id}/purge-preview`, super_admin)

Read-only counts for the Delete dialog (`StorePurgePreview`), worked out
the way the purge itself scopes rows. Archived stores can be previewed.

- `sales_count` / `sales_amount`: `AdminStoreMetricsService::salesQuery()`
  (voided sales left out, legacy null-`store_id` cashier sales included),
  the amount formatted in the store's own currency.
  `voided_sales_count` is the voided rows the purge also removes, so the two
  add up to its `rows_removed.sales`.
- `products_count`, `customers_count`: every row with this `store_id`,
  soft-deleted ones included, because the purge removes those too.
- `owner_deleted_too`: the owner has no other store, archived ones
  included, which is the purge's own rule. `owner_other_stores_count` is
  that count of other stores (archived included).
- `sign_ins_count`: staff accounts with this `store_id` (soft-deleted ones
  included), plus the owner when `owner_deleted_too`; equals
  `rows_removed.users`.
- `online_store_removed`: true only when the owner goes too and has a
  storefront (soft-deleted included). Storefronts belong to the owner
  (`storefronts.user_id`), so a branch purge leaves the owner's online store
  in place.
- `blocked_reason`: the message the purge would refuse with (the owner is
  the acting admin, or holds a platform role), from the same
  `AdminStoreDeletionService::purgeBlockReason()` the purge's guard throws;
  null otherwise. The Delete dialog shows it and keeps "Delete for good" off.
  The purge still answers 422 on its own.
- `AdminStorePurgePreviewParityTest` previews and then purges one fixture
  with soft-deleted rows and compares the counts with `rows_removed`.
- `unsent_changes`: each device's last queue report (`device_queue_reports`)
  with `queue_depth > 0`, with `device_label` from `ResolvesDeviceLabels` and
  `reported_at`. It is only as fresh as that report.

No customer details, costs or names other than the store's are returned.

SQLite ignores `PRAGMA foreign_keys` inside an open transaction, so the
purge suspends constraints *around* its transaction rather than inside it.
Suspending them also suspends every `ON DELETE CASCADE` / `SET NULL` the
schema declares, and production declares **none** (A-179: every table was
created as MyISAM, which discards FK definitions, and the InnoDB conversion
recreated none). So nothing the database does can be relied on here.

### Rows keyed to a purged user

`PurgedUserRowSweeper` (A-292, 2026-10-23) removes what the force-deleted
owner and staff leave behind, introspecting the live schema rather than its
foreign keys:

- **Every table with a `user_id` and no `store_id`** (`notifications`,
  `permission_user`, `coupon_usages`, `feedback`, `sessions`,
  `referral_credit_transactions`, …): rows of those users are deleted.
- **Every table with both** (`products`, `sales`, `prescriptions`, …): only
  rows whose `store_id` is `NULL`, and only when the purge takes the **whole
  tenant** (the owner had no other store). When the owner keeps another store,
  a staff member's `NULL`-store rows may have been written at that store
  before `store_id` existed, so they are left rather than guessed at. They
  are **permanent inert residue**, not deferred work: `sync:backfill-store-ids`
  attributes them through `users.user_id`, and the purge has just
  force-deleted that `users` row, so no later backfill can place them. The
  same class as A-324's leftovers. A row carrying **another**
  store's id is never touched. `vendors`, the one store-less business table,
  follows the same whole-tenant rule.
- **A swept parent's descendants go with it**, per
  `PurgedUserRowSweeper::CHILDREN`: a sale's `sale_items` (and their
  `sale_item_batches`) and `returns` (and their `return_items`), a
  prescription's `prescription_items`, a purchase order's
  `purchase_order_items`, a customer's `customer_payments`,
  `loyalty_transactions`, and `held_transactions`, a supplier's
  `supplier_payments` and `purchase_orders`, and a product's
  `stock_batches`, `stock_movements`, `audit_session_items`,
  `return_items`, and `prescription_items`. A test checks that map against every
  `CASCADE` the schema declares for those parents, so a new child cannot be
  covered by the emulator alone.
- **Tables naming users via alternate columns** (`PurgedUserRowSweeper::USER_COLUMN_ALIASES`),
  such as `purchase_orders.ordered_by` and `stock_movements.performed_by`, are
  swept alongside `user_id`-bearing tables on a whole-tenant purge (A-324).
- **Kept on purpose:** a purged staff member's `activity_logs`,
  `user_devices` and `audit_logs` rows that carry a surviving store's id.
  They are that store's history; their `user_id` simply resolves to nobody.
- **Pointers the schema declares `SET NULL`** (`PurgedUserRowSweeper::POINTER_COLUMNS`)
  are nulled explicitly, on surviving rows only, and each touched row moves
  `_version` once and gets a fresh `updated_at`/`_synced_at`, so it reaches
  the next pull instead of later failing a device's version check. A test
  checks the list against every `SET NULL` reference the schema declares, so
  a new one cannot be added to the migrations alone.
- **A legacy cashier sale goes with its children** even when the owner keeps
  another store: its `cashier_id` attributes it to this store in the fleet
  revenue query, so leaving it would move the purged store's revenue onto the
  survivor. That is why a legacy *sale* is deleted where a staff member's other
  `NULL`-store rows are kept.

`ForeignKeyCascadeEmulator` still runs afterwards as a backstop for whatever a
schema *does* declare (a `SET NULL` it replays stamps the surviving row with
`SyncRowStamp`, so devices pull the cleared pointer, A-278), but is told to
skip every store-scoped table, for the
users cascade and the legacy-sale cascade alike, so both schema shapes delete
the same rows. Without
that, on a schema with FKs (the test suite's, a local MySQL built from the
migrations, or production if constraints are ever added) its replay of
`products.user_id → users ON DELETE CASCADE` deleted a sibling store's
products authored by a purged staff member.

**Testing it:** under `RefreshDatabase` the purge's FK suspension is ignored
(the test transaction is already open), so SQLite itself cascades and the
suite models a schema production does not have. `AdminStorePurgeUserRowsTest`
turns enforcement off before the test transaction opens, and fakes an
emulator with no foreign keys for the production shape.

### Guards and audit details (moved out of `AdminStoreDeletionService`)

Restore-needs-the-owner is under "Archive (soft delete)", the platform-account
and own-store refusal under "Three guards", and the lock on the owner's stores
in the paragraph below.

- **The `STORE_PURGED` description stays within 255 characters** (A-146): the
  per-table breakdown goes in `properties.rows_removed`, and the description is
  truncated defensively because a store name alone may be 255 long.

The purge also deletes **legacy sales with a null `store_id`** whose
`cashier_id` is the owner or one of the store's staff, plus their cascade
children. Those are the rows the fleet's own revenue query attributes to
this store; left behind, they silently reattribute the purged store's
revenue to whichever other store the surviving owner still has.

The owner's "does this account own any other store?" check and the staff-id
read both happen **inside** the transaction, with `lockForUpdate()` on the
owner's `stores` rows, so a store created concurrently for the same owner
cannot slip past the guard. SQLite compiles the lock clause away and
serializes writes anyway, so tests are unaffected.

## The audit trail is part of each action, not a follow-up to it

All three actions write their `ActivityLog` row **inside** the same
`DB::transaction()` that performs the change. `STORE_ARCHIVED` and
`STORE_RESTORED` carry `store_id` as well as `user_id`. `STORE_PURGED`
carries **no** `store_id`: the store is gone, and a `store_id` pointing at
nothing would surface in `/admin/activity?store_id=` filters with no store
behind it. It keeps the name and id in `description`, plus the actor in
`user_id` and `rows_removed` and `confirmation` in `properties`.

- `STORE_PURGED` used to be written after the purge transaction had already
  committed, so an audit-log insert that failed for any reason (a full disk,
  a constraint, a transient connection error) left the whole store
  irreversibly deleted with no record of who did it or why (A-40). The
  purge's deletions now live in `purgeRows()` and the log write is the last
  statement of the transaction that calls it — the early `return` in the
  deletion body is exactly why the split is needed.
- `STORE_ARCHIVED` / `STORE_RESTORED` used to omit `store_id`, so the store's
  own activity view (`/admin/activity?store_id=`) never showed that it had
  been archived or restored; only the global admin feed did.
- Until A-518 the `/admin/activity?store_id=` filter matched the acting
  user's store rather than `activity_logs.store_id`, so these rows (written by
  an admin, whose user has no store) still never showed there. It now matches
  the row's `store_id`, falling back to the actor's store only for legacy rows
  with no `store_id`.
- The store page's Activity tab (`GET /admin/stores/{id}/activity`) shows
  them as "Store archived" / "Store restored" with the admin's name; see
  `laravel-server/AGENTS.md`, "Store Activity tab: one event per sale".

Covered by `tests/Feature/Admin/AdminStoreLifecycleAuditTest.php`, which
fails the `STORE_PURGED` insert from a model event and asserts the store and
its owner are still there.

## Store detail metrics

`AdminStoreDetailService` returns profile, owner, subscription, account
manager, sync, storefront, payments, counts, recent transactions and recent
activity. `AdminStoreMetricsService` (a separate class, for the file-size
rule) adds two blocks:

- `business_metrics` — lifetime revenue, order count, average order value,
  trading days, first/last sale, revenue and order growth against the prior
  30-day window, and a six-month revenue trend.
- `operational_metrics` — staff count, registered device and device id,
  active API sessions (unexpired, impersonation tokens excluded),
  inventory (products, categories, suppliers, customers), stock movement,
  adjustment (`movement_type = 'adjustment'` only) and stock audit activity
  (total and last 30 days), last-active timestamp and a sync-health label.

Since Phase 6 the payload also carries `overview` (`StoreSalesOverview`: sales
today, last 30 days, all time, 30 store-local daily and 6 monthly sale counts,
money for super_admin only), `registered_at`, `support_access` (platform-role
logins tied to the store, left out of the staff counts), `plan_summary.billing_cycle`
and, for `view_platform_revenue`, `billing_summary` (what the owner paid
DumosRx, per currency). Details in `laravel-server/AGENTS.md` ("Admin: owner vs.
staff accounts, and the store detail endpoint").

Every sales figure goes through the same store scoping as
`AdminStoreService::revenueSubquery()` (`sales.store_id` when present,
legacy cashier match when null) so the detail page can never quote a
different revenue than the fleet list.

"Trading days" counts distinct days on the **store's own clock**, matching
`Store::localDayRangeUtc()`'s definition of a day, rather than the UTC date
of a UTC-stored `created_at`. The SQL applies the store's current UTC offset
per driver; the only rows it can place on the wrong day are ones recorded
across a DST switch, in the zones that have one.
