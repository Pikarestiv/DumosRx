# AGENTS.md: DumosRx Client

This file exists so that any AI (or human) picking up this repo cold can get
oriented quickly and work consistently with existing conventions. Keep it
updated when architecture, conventions, or the current focus of work change:
it decays fast otherwise, and a stale doc is worse than no doc.

The standing rule for this — docs ship in the same change as the code that
makes them true, including moving a fixed finding from `docs/KNOWN_BUGS.md`
into `docs/FIXED_BUGS.md` — lives in `.agents/AGENTS.md` §2 and is not
repeated here (duplicating a shared rule per package is how the two copies
drift).

## What this is

**DumosRx** ("NextGen Retail & Store OS") is an offline-first point-of-sale
and inventory management system, built pharmacy-first but adaptable to
grocery/supermarket/general retail via a terminology layer. It ships as:

- A web app (Next.js, deployed normally)
- A **Tauri v2 desktop app** (Windows/Mac/Linux)
- An Android app (also via Tauri, see `dumosrx-release-key.jks` /
  `TAURI_ANDROID_*` env vars)

The defining architectural trait: **every screen works fully offline.** All
reads/writes hit a local SQLite database first; a background sync engine
pushes/pulls deltas to a remote server when connectivity is available. This
is not a caching layer bolted onto a normal CRUD app: it's the actual
architecture, and almost everything else in the codebase exists to serve it.

## Repo relationship: this is the client half of two repos

This repo (`DumosRx/client`) is the frontend only. The backend is a
**separate Laravel/MySQL repo**, expected to live as a sibling directory at
`../laravel-server` (see `scripts/verify-schema-sync.ts`, which diffs this
repo's SQLite schema against the Laravel server's MySQL schema to catch
drift, run `npm run test:schema` when either schema changes, and note it
needs the sibling repo checked out to actually run).

The client talks to that backend over REST (`NEXT_PUBLIC_API_URL`, see
`lib/api/`) purely for sync (push/pull deltas) and auth. The UI itself
never depends on the network being up.

## Tech stack

- **Next.js 15** (App Router), **React 19**, TypeScript
- **Tailwind CSS v4** (see `app/globals.css` for the `@theme`/`:root`
  design-token setup; colors are OKLCH, not hex)
- **TanStack Query v5** for all data fetching (see query-key conventions below)
- **Tauri v2** for desktop/Android packaging (`src-tauri/`)
- **sql.js** (WASM SQLite) in the browser; **`@tauri-apps/plugin-sql`**
  (native SQLite) inside Tauri: two different backends behind one API,
  see "Database" below
- **Zustand** for a small amount of non-query client state
- **Vitest** for unit tests (`__tests__/`), **Playwright** for e2e (`e2e/`)
- shadcn/Radix-based UI primitives in `components/ui/`

## Database & sync architecture

### Dual backend, one API

`lib/db/core.ts` exposes `query()`/`execute()`/`transaction()` that work
identically whether the app is running in a browser tab (sql.js) or inside
Tauri (`@tauri-apps/plugin-sql`); callers never branch on this themselves.
`isTauri()` detects which environment is active. The two underlying
Database objects have genuinely incompatible APIs (`.exec()/.run()` vs
`.execute()/.select()`), which is why `core.ts` deliberately leaves the `db`
handle untyped rather than describing a misleading union.

Schema lives in **`lib/db/schema.ts`** (`SCHEMA_SQL`, a big `CREATE TABLE IF
NOT EXISTS` string): this is the source of truth for the local DB shape.
`initDatabase()` in `core.ts` also runs an ad-hoc column-migration pass on
every boot (checking `PRAGMA table_info` and `ALTER TABLE ... ADD COLUMN`
for anything missing), so schema changes should go in *both* places: add
the column to the `CREATE TABLE` in `schema.ts` **and** to
`SYNC_COLUMN_MIGRATIONS` in `lib/db/schema-migrations.ts` if existing local
databases need to pick it up without a full reinstall.

**Indexes are the one exception to "both places".** They live only in
`READ_PATH_INDEXES` in `lib/db/schema-migrations.ts`, not in `SCHEMA_SQL`:
sql.js executes `SCHEMA_SQL` as a single blob, so a `CREATE INDEX` naming a
column that an old local table has not been migrated to yet aborts the
statements after it. The migration pass runs on fresh installs too, and runs
*after* the column migrations, so both populations converge on the same set.
Adding an index there also means updating the stats gate in the same
function — see `docs/LOCAL_DB_INDEXES.md` for which query each index serves
and why the `ANALYZE` step is not optional.

### One connection, one writer: the `core.ts` concurrency model

Everything below is why `lib/db/core.ts` looks the way it does. The source
now carries only pointers; the reasoning lives here.

**One FIFO queue for every database operation.** `reserveDbSlot()` hands
each caller a `previous`/`release` pair, and `query()`, `execute()` and
`transaction()` all reserve a slot, so reads and writes serialize onto a
single connection-wide queue. The slot is reserved *synchronously*, before
the caller awaits anything, so two calls issued back-to-back with no `await`
between them still queue in call order. A `query()` or `execute()` running
*inside* an open `transaction()` does not reserve its own slot — the
enclosing transaction already holds it and reserving again deadlocks on
itself.

**Why the lock exists.** sql.js has one shared connection and no reader
isolation. A `SELECT` that yields mid-iteration is stepping a live
statement, and a write landing in one of those yields modifies the table it
is walking. SQLite's behaviour is then undefined: rows can be skipped, and
the statement can be reset or invalidated outright, ending the step loop
early and returning a **short or entirely empty result with no error**. That
was the Product Catalog's "No products found" after a large sync —
`getProductsWithDetails()` returns ~1900 rows so it is one of the few
queries that yields at all, and a draining sync backlog is exactly when
writes land continuously. Single-row aggregates (`getStockBatchStats()`)
never reach a yield point, which is why they stayed correct in the same
window.

**`query()` yields every `QUERY_YIELD_INTERVAL` (200) rows** because sql.js
runs on the main thread with no worker, so a large result set blocks
painting — nothing else, not even React committing an already-rendered
skeleton, runs until it returns (the read-side twin of `product-import.ts`'s
`YIELD_INTERVAL`). It never yields inside a transaction: `execute()` does
not queue behind an open transaction the way nested `transaction()` calls
do, so yielding there would let an unrelated write interleave into
uncommitted state.

**`writeEpoch` and the torn-read retry.** Every write bumps `writeEpoch`; a
read that actually yielded and finds the epoch changed re-runs, up to
`QUERY_TORN_READ_ATTEMPTS` (6). With the lock in place this can no longer
trigger for callers going through `query()`/`execute()`/`transaction()`, and
is kept as defence-in-depth for any future caller that bypasses them. A
retry must not simply re-prepare against the connection as it looks *right
now* — the write that forced the retry is often a sync apply's still-open
`transaction()`, and the single connection would hand back its uncommitted,
half-applied state — so retries wait for in-flight transactions to settle
first. Reads issued inside a transaction never yield, so nothing can tear
them.

**The misuse-class retry** (`MAX_MISUSE_RETRIES` = 2) re-runs on
`closed|finalized|bad parameter|api misuse|allocation failed`. Those are all
observed spellings of the same live-statement-vs-write race: sql.js's
`SQLITE_MISUSE` text when a `step()` hits a statement invalidated by an
interleaved `BEGIN`, and a `RangeError` ("Array buffer allocation failed")
from the WASM heap when the interleaving corrupts the statement's buffer
bookkeeping. A `SELECT` has no side effects, so discarding a partial result
and re-`prepare()`ing against the same (still valid — only the statement
handle died) connection is always safe. Its budget is deliberately kept well
below `QUERY_TORN_READ_ATTEMPTS`, because both `continue` the same loop: a
torn read detected on the last available attempt is returned to the caller
silently un-retried, and that truncated-but-authoritative-looking result is
the more dangerous of the two failure modes.

**`transaction()` does not nest — calling it from inside another
`transaction()`'s `fn` deadlocks, on purpose.** This used to be guarded only
by the `inTransaction` boolean, which cannot tell a genuinely nested call
apart from two merely concurrent ones overlapping in wall-clock time — e.g.
a background `pushChanges()` loop (which awaits between batches) still
running when a cashier's `createSale()` also calls `transaction()`. The
second ran inline against the first's open transaction, so when the sync's
block later threw and rolled back, the sale's writes were rolled back with
it, after `createSale()` had already returned and the UI showed the sale as
recorded. Plain browser/Tauri JS has no async-call-chain identity (no
`AsyncLocalStorage`) to distinguish the two, so nesting is unsupported
outright: every call queues and gets its own real `BEGIN`/`COMMIT`. A
composed operation that is already inside a transaction must call
`query()`/`execute()` directly — see `requeueOrphanedRows()` in
`reconcile-identity.ts`, the one real example. A hang in testing is far
easier to catch than silent cross-transaction data loss.

If `BEGIN` itself fails, `transaction()` falls back to running `fn` without
atomicity rather than blocking the operation. On Tauri that risk is closed,
not merely tolerated: the vendored `@tauri-apps/plugin-sql` fork
(`src-tauri/vendor/tauri-plugin-sql/src/wrapper.rs`) caps its sqlx pool at
`.max_connections(1)` so every call serializes onto the same connection.
Replacing that fork with a stock build silently removes real transactional
semantics unless the cap is re-applied.

**`awaitSettledTransactions()`** exists for `getPendingSyncItems()`, which
reads `_sync_queue` with a bare `query()` from a background timer that has
no idea a multi-minute bulk import's transaction is open. Same-connection
reads-your-own-writes means it would otherwise read and push rows from that
transaction before it commits — and if it later rolls back, those rows are
orphaned on the server with no local record. Awaiting first narrows the
window to a microtask gap; it is not a guarantee, and does not need to be.

**Persistence is whole-database.** `saveDatabase()` exports the entire sql.js
database, so `transaction()` saves once per block instead of once per
statement, and any bulk write loop belongs inside a `transaction()` — a
manual sync retrying thousands of backed-off items without that batching can
exhaust the tab's memory on one full re-serialization per item. A failed
save (most plausibly `QuotaExceededError`, competing with the PWA precache
for the same origin budget) emits `APP_EVENTS.dbSaveFailed` rate-limited to
once per `SAVE_FAILURE_NOTICE_INTERVAL_MS` (5 min) rather than importing a
toast library into this low-level module; before that, it was
`console.error` only and the app looked perfectly healthy while writes
silently stopped persisting. `saveDatabase()` is a no-op that resolves `false` in a
read-only web tab: a reader's in-memory copy is stale by definition, and exporting it
would overwrite the writer's newer IndexedDB snapshot (A-384). Otherwise it resolves
whether the export it took, or a later one that coalesced over it, was persisted, so a
caller can judge its own writes without being tripped by writes that landed meanwhile
(`hasUnpersistedWrites()` answers the different question "is anything pending at all").

**Invalidation is batched per transaction.** `queueTableInvalidation()`
collects touched table names while `inTransaction` and fires once after
commit. Invalidating per row during a 1000+ row import means as many
refetches of whatever list is on screen — that refetch storm, not the SQL,
is what froze the tab. `syncQueueChangeListeners` is a `Set`, not a single
slot, because `SyncIndicator` mounts several instances (sidebar, mobile
header, mobile drawer) with independent lifecycles; listeners receive the
*set of tables* that changed so they can ignore pure `audit_logs` churn.

**Writer election runs before the schema migrations.** `initWriterLock()` is
awaited in `initDatabase()` *before* `runSchemaMigrations()`, because one
migration (`clearLegacyTransactionsOnce`) can persist a destructive one-time
cleanup to the shared IndexedDB snapshot. Deciding writer/read-only first,
and gating that callback on it, lets a soon-to-be-read-only tab mutate its
own in-memory `db` (so its later reads see the current schema) while never
writing that back to shared storage. It is awaited rather than
fire-and-forget so a caller that awaits `initDatabase()` can read
`isWriterTab()` immediately; that only waits for the initial decision, never
for an eventual promotion. `saveBeforeWriterHandoff()` is passed as the
graceful-handoff callback so an outgoing writer force-saves before dropping to
read-only. It first awaits every `onBeforeWriterHandoff()` hook, so a module that
debounces its writes (the cycle count draft, 400ms) can flush them while the tab may
still write; otherwise that write fires after demotion and `assertWritable()` drops it
(A-384).

`initDatabasePromise` dedupes concurrent `initDatabase()` calls. `db` stays
null for the whole async init (WASM load, IndexedDB read, schema run) and
every `query()`/`execute()` independently does `if (!db) await
initDatabase()`, so without the shared promise each would register its own
writer-lock request — 14+ pending Web Lock requests for a single tab,
observed live, which breaks the handoff in `tab-lock.ts` (a tab dropping the
lock could instantly re-grant itself from one of its own leftovers).

`rehydrateFromIndexedDb()` runs once per tab, at promotion: the promoted
tab's in-memory copy predates whatever the outgoing writer committed just
before closing, so it must catch up or it would resurrect stale rows (the
same class of loss C1 exists to close). It reserves a db slot before
swapping `db` out, or an operation suspended mid-yield could resume against
a `close()`d handle and throw sql.js's generic "bad parameter or other API
misuse" (reproduced: a fast login racing boot-time `requeueOrphanedRows()`
during promotion). It returns `true` after a successful rehydrate *or* when
no snapshot exists at all; `false` only on a real read failure, which
`tab-lock.ts` treats as "refuse to promote". It deliberately does not re-run
schema migrations.

**Tauri PRAGMAs.** The Tauri SQL plugin hands out a pooled sqlx connection,
and SQLite's default rollback-journal mode allows one writer at a time, so
two pooled connections writing close together can lock each other out for
seconds or fail with "database is locked", with no PRAGMA tuning by default.
`initDatabase()` sets `journal_mode = WAL` (readers and a writer proceed
concurrently), `busy_timeout = 5000` (retry internally instead of erroring)
and `synchronous = NORMAL`.

### Backup, restore, wipes and diagnostics (`core.ts`)

- **On-till admin inspection** (`lib/utils/till-inspection.ts`,
  `lib/api/admin-till-session.ts`, `app/inspect/page.tsx`). An admin standing
  at a store's own till signs in with their email plus a 12-digit till access
  code and gets a read-only session. Full design in
  `docs/superpowers/specs/2026-10-09-on-till-admin-inspection-design.md`.
  - **It needs a 12-digit numeric code AND a complete email.** The branch is gated on
    `pin.length === TILL_CODE_LENGTH && /^\d{12}$/.test(pin)`, because a 4-digit PIN can never be a
    till code, nor can an alphanumeric 12-character cloud password — without that gate a staff
    member mistyping an owner's email was sent down the admin path: a network round-trip, a spinner
    up to 15s, and an "admin access needs an internet connection" message for what used to be an instant
    local "Invalid credentials". The email must also be *complete* (`looksLikeCompleteEmail`), or the
    login field flipped between the 4-slot PIN and the flexible code field while an owner typed their own
    address, remounting the input under their fingers.
  - **The discriminator is "an email that matches no user on this device"**,
    not "an email was typed". `lib/db/queries/auth.ts:26` accepts an email as an ordinary login
    identifier, and onboarding seeds `email` into local SQLite `users` so a store owner signing in
    with theirs stays local and offline with their 4-digit PIN. When an email has no local user or
    a cloud password is typed, online cloud login (`apiClient.login`) acts as a fallback, while
    offline attempts with passwords instruct the user to use their 4-digit PIN. The check runs inside
    `login()` right after the lookup it already performs, so it costs nothing extra. There is no secret
    in the bundle and no gesture.
  - **Known constraint:** an admin whose email is also on a local user record
    on that device cannot reach the admin path — they get the local PIN login.
    Use an admin email that is not on any staff record.
  - **It renders at `/inspect`, outside `(dashboard)`.** `DashboardLayout`
    hard-requires a staff `user` and redirects to `/login` without one, so on
    a till logged out for the night (the normal state) an admin would be stuck
    in a redirect loop. Never synthesise a fake `user` to satisfy the layout —
    that is how a read-only session acquires an identity it later writes under.
  - **The session is an overlay**: it never calls `setDbUser()`, never touches
    `dumos_user`, the active store or the auth token, and never stops sync.
    It lives in `sessionStorage`, so it dies on restart.
  - **Read-only is enforced in `insert`/`update`/`softDelete`/`remove`**
    (`base-helpers.ts`), not by hiding buttons. `remove()` matters: it hard
    deletes. The fold, the clock override and sync's pull all write via raw
    `execute`, which is why they are unaffected and need no exception. The
    one pull-side step that goes through `update()` is the sell-at-zero
    re-cost (`recostSalesTouchedByPull()`), so it returns early during a
    session and never throws into the pull.
  - **Two deadlines, both local.** A 20-minute idle timer extended by real
    interaction, and a 4-hour cap derived from the server's `expires_in`
    **duration** — never its absolute `expires_at`, which on a till whose
    clock runs hours fast would read as already expired the moment the session
    opened. Nothing on the server re-verifies a session after login, so these
    are UX and a stale-tab net rather than enforcement; the real control is
    how little a session can do.
  - **The settings gate both grants and denies.** `canAccessSettingsTab()` takes
    `{ inspecting, impersonating }` and grants the diagnostics tab to **either**
    support session, while denying every other tab to an inspection session
    only. Granting alone was not enough: the
    fall-through grants admin-only tabs on `isAdmin`, which is the *locked
    staff user's* role, so on an owner's device an inspecting admin still
    reached Data's restore and Danger Zone's factory reset — both raw
    `execute`, both able to destroy the evidence the session came to collect.
  - **The admin branch must not call `unlock()` or set
    `dumos_session_authenticated`.** `/inspect` needs neither, and setting them
    turned a till code into a way to unlock whatever staff session was locked
    on the device: on exit, `/login` → `/dashboard` found the marker and
    skipped the lock. `DashboardLayout` also redirects to `/inspect` whenever a
    session is live, so the dashboard can never render without the banner, the
    End Session button and the idle timer.
  - **Both repairs audit against the admin**
    (`lib/utils/till-inspection-audit.ts`). `logAction` attributes `user_id` to
    whoever the local DB still points at — the cashier, or nobody — so the
    admin id, email, session and device go in the details explicitly **and the
    admin's id is passed as `logAction`'s `actorId`**. Both halves matter:
    `logAction` otherwise defaults `user_id` to whoever the local DB points at,
    and `SyncController` then backfills an empty or unknown id from the sync
    token's owner — so the server's `activity_logs` named the **store owner**
    as having run the clock override, backwards for the one repair whose
    premise is that the owner is the suspected tamperer. The admin's id is
    known to the server, so it survives the push intact. The audit row does
    queue for sync; that is intended, and is why the fold's queue assertions
    are scoped to the stock tables rather than a raw count.
  - **The entry also lives on the blocked licence card**
    (`components/auth/license-blocked-card.tsx`), because `LicenseGuard`
    returns that card *instead of* its children: while a device is
    clock-tampered there is no app, no lock screen and no "someone else", so
    that is the only way in. The shared form
    (`components/auth/admin-till-login.tsx`) takes an `onSuccess` callback and
    never navigates itself — a router push from the card would just re-render
    the card.
  - **The override is authorised by the server, not the client flag.** The
    `dumos_till_inspection` entry is forgeable in devtools, so
    `overrideClockLockout()` reads its time from
    `POST /app/admin-till-session/server-time`, which 401s unless a live
    `admin_till_sessions` row exists and is still inside its hard cap. It
    deliberately does **not** use the public `/health` endpoint. The call
    doubles as the authorisation it would otherwise lack.
  - **Exit is reported on four paths**: the End Session button, the idle/hard
    deadline, `logout()`, and `pagehide` via `navigator.sendBeacon` — the last
    because an awaited fetch is cancelled with the page, and closing the app is
    the commonest exit on a desktop till. Clock-based expiry remains the
    backstop.
  - `overrideClockLockout()` is the admin-present form of
    `reconcileClockWithServer()`: it still requires an authoritative server
    reading, but takes it from `readInspectionServerClock()` (which the server
    refuses without a live session row) rather than the public `/health`, and
    applies no device-agreement check — disagreement is exactly the case a
    present admin resolves. Do not relax `reconcileClockWithServer()` itself.

- **The device diagnostics console** (`components/settings/device-diagnostics.tsx`,
  `lib/db/queries/diagnostics.ts`) is a read-only snapshot of one device's own
  sync state: the queue by table, how far each table has synced, unapplied
  deltas, unresolved conflicts, stock-integrity verdicts and the catalogue
  counts behind A-189. It exists because none of that was reachable from
  inside the app during the 2026-10-08 incident and had to be relayed by hand.
  Every query in it is a `SELECT`, pinned by a full-snapshot test.
  - It renders for either support session — `isTillInspectionSession()` or
    `isImpersonatedSession()` — and `diagnostics` is in `ALL_SETTINGS_TABS`
    with its own rule in `canAccessSettingsTab()` (A-198, fixed). That rule
    must grant **both** sessions: gating it on inspection alone silently sent
    an impersonating superadmin to Appearance, breaking the only path that had
    ever reached the console.
  - **Privacy governs the clipboard, not completeness.** A sync `last_error`'s
    first 300 chars can be a driver error quoting the whole attempted
    statement, so it can carry a real row — a password hash, a customer's
    details — into a pasted support ticket. The report therefore emits reason
    **classes** via `canonicaliseReason()`, never raw errors; withholds a crash
    message matching `/SQLSTATE|INSERT|UPDATE|SELECT|constraint/i`; never reads
    `stores.license_token`; and never includes an `audit_logs.details` blob
    (A-130 once put a plaintext temporary password there). The screen may show
    more than the clipboard. Pinned by `__tests__/diagnostics-detail.test.ts`.
  - **Batch costs and rewind counts** (2026-10-15, for A-271: two tills that
    agree on quantity and disagree on stock value). `syncState` now carries
    `rewind_count`/`rewound_from`, so a pinned rewind budget is visible rather
    than inferred. `stockBatchConflicts()` returns the last 50
    `stock_batches` conflicts **including resolved ones** — unlike
    `unresolvedConflicts()`, because a sale on the same batch marks a dropped
    cost edit resolved seconds later without the cost ever reaching the server
    (A-268), so the resolved rows are the evidence rather than noise. And
    `batchCostSnapshot()` lists up to 100 batches: every one the pull cannot
    reach or may soon stop reaching (flagged `shielded`: a pending queue row
    the pull honours, by the same rule as `pull-apply.ts`; or an orphan,
    `_synced = 0` with no queue row, which the pull does overwrite until a
    crash-flagged boot re-queues it, A-337)
    plus the highest-value rows, since a valuation gap big enough to notice is
    dominated by a few of those. Batch ids, costs, quantities and versions
    only — no product names. `buildReport` truncates the whole report at
    `MAX_REPORT_CHARS` (60,000), keeping the head and marking the cut
    `[truncated: N characters omitted]`: `feedback.content` is a MySQL `TEXT`
    column, and before 2026-10-18 an oversized body was a **500** that lost the
    report whole — on the device with the most to say. `/support` now caps
    `message` at the same number, so the failure is a 422 instead. Keep the two
    in step; the reasoning, and why the section order was left alone, is in
    laravel-server/AGENTS.md, "Remote device report". The three fields are in
    the collector and the ticket; the on-screen console does not render them
    yet, because the remote ticket is what support reads.
  - **What it captures, and why each field exists.** A 2026-10-09 audit scored
    the first version against real incidents: 7 caught, 6 half, 7 missed. The
    fields added to close those gaps, each tied to the bug that needed it:
    stuck queue rows with the **`store_id` read out of the frozen payload**
    (A-162/A-165/A-167 — "the one datum nobody has"); rows at `_synced = 0`
    with no queue entry, i.e. what the device re-queues every boot (the
    repeated "changes could not be saved" loops); the on-device crash log from
    `feedback` coalesced by fingerprint (the only thing that *changes* when a
    bug is triggered, so it is what makes reproduce-then-inspect work);
    the clock watermark vs the device clock (A-191's lockout); missing tables
    from `sqlite_master` (A-188 asked for exactly this query); platform and
    user agent (A-158); and delta age plus the count whose product is gone
    locally (A-176a — tells you whether a resync can help).
  - **Three numbers were wrong and are fixed:** `queueTotal` counted crash
    telemetry while the dashboard indicator excludes it, so the two disagreed
    and support chased the difference; `conflicts` counted resolved rows; and
    the unapplied-delta figure was `pendingDeltas.length` under a `LIMIT 50`,
    which understated.
  - **A super_admin can ask one device, once, to send its own report**
    (`sync-engine/device-report-command.ts`, action `send_device_report`).
    This exists because the ordinary telemetry channel fails exactly when it is
    needed: crash rows live in `feedback`, which rides the sync queue, so a
    till whose push is jammed stops reporting at the moment it has most to say.
    The report goes out over the plain `/support` POST and to Sentry — both
    fire-and-forget HTTP, neither touching the queue — and succeeds if
    **either** lands, because a missing Sentry DSN must not stop the email and
    an unreachable support endpoint must not stop Sentry. With neither it
    refuses and writes no audit row: claiming a report was sent when none was
    is worse than no record.
    - **The command rides the PUSH response**
      (`SyncActivityRecorder::exchangeSyncCommands`, applied in `push.ts`), not the
      pull. So a device whose rows fail *individually* — the "50 changes could
      not be saved" shape, where the request succeeds and `failed[]` is
      populated — does receive it, which is the field case. A device whose push
      **request** fails outright (413, 500, timeout), or that has no connection
      at all, never does; those need the on-till session.
    - **Only the `/support` POST decides `applied`.** `Sentry.captureMessage`
      never throws — with no DSN it is a silent no-op and transport failures
      are async — so it can never prove delivery and is recorded as
      `sentry (unconfirmed)`. Marking the command applied on Sentry alone would
      write an audit row for a report nobody received.
    - **It is logged on the device** (`DEVICE_REPORT_SENT_ON_REQUEST`) so the
      store can see a report left their till — an outbound collection the owner
      cannot discover is not one worth having. `issued_by` travels with the
      command and is passed as `logAction`'s `actorId`, or the row would name
      whoever happened to be signed in at the till as having sent it.
    - `send_device_report` is in `SyncCommandService::DEVICE_WIDE_ACTIONS`, so
      any `table_name`/`record_id` is discarded — carrying one would imply a
      row scope the action does not have and would read as one in the activity
      log. Issuing it stays `role:super_admin`.
  - **Three ways off the device, and the choice matters.** *Download* writes a
    `.txt` via `buildExportFilename()` and works with no network — the only
    route that survives a dead sync engine, which is when a broken till most
    needs it. *Send to support* POSTs straight to the public `/support`
    endpoint: filing a local `feedback` row instead would queue the report
    behind the very sync queue it is reporting on, and `insert()` refuses
    during a read-only inspection session anyway. It carries no bearer token,
    because routing it through `apiClient` would put it on the 401
    refresh-and-clear path that can unlink the till's own sync token. *Copy*
    remains for pasting into a chat. The correspondent is the inspecting
    admin's own address from the server-issued session, falling back to
    `SUPPORT_EMAIL` — **never the store's own address**, because the report
    goes *to* support and the owner has no use for it, so putting theirs on it
    only mislabels the sender.
  - **The last sync ATTEMPT, not just the last success**
    (`sync-engine/sync-outcome.ts`). `last_sync_time` is stamped only when a
    round succeeds, so a device failing every round for two days read exactly
    like one that had simply never synced, and the reason lived in the sync
    indicator's React state and died on navigation. `sync()` is now a thin
    wrapper that records the outcome of every attempt — a wrapper rather than a
    line at each `return`, so an exit path added later cannot forget.
    - **`NOT_AN_ATTEMPT` excludes the three pre-flight refusals**, and two of
      them matter more than they look: an inspection session's own mount tick
      is refused as impersonated, and a second PWA tab is refused as read-only
      while sharing this `localStorage` key with the writer tab — so both fire
      during the very session that reads the outcome, and recording them would
      erase the datum this exists to preserve.
    - **`classifyReason()` runs before `canonicaliseReason()`**, which knows
      only the server's refusal vocabulary: without it every sync-level failure
      collapsed to `other`, including the stuck-push case, which made the card
      useless. A driver error still never reaches the report.
  - **The terminal-conflict ledger now covers every table, bounded by a row
    cap** (`sync-engine/conflict-log.ts`). It was allowlisted to
    `purchase_order_items` to stay small, which meant a terminal drop
    (`version_conflict`, `stale_timestamp`) on any other table left **no local
    trace**: once the push finished, the queue was empty and the conflict count
    was zero. That is why the repeated "50 changes could not be saved" loops
    were never diagnosable. `MAX_LEDGER_ROWS` (500) replaces the allowlist, and
    `pruneConflictLedger()` deletes **resolved rows first, oldest first**, so an
    unresolved drop survives until something settles it. The purchase-order
    panel still filters to its own table and record ids and is unaffected.

  - **Refresh shows a "Read at" time.** Every query is local SQLite finishing
    in milliseconds, so the spinner never visibly spins and unchanged numbers
    made the button look dead. The timestamp is the proof it read.
  - `window.__verifyStockIntegrity` is always exposed (read-only);
    `window.__foldStockQuantities` is gated, because it writes.
  - `foldStockQuantities()` writes quantities directly rather than through
    `update()`, so a local repair never queues a push and never claims the
    server's number. It refuses any batch the log cannot account for, and
    refuses to run at all without an active store.

- **Any guard that skips work because a stored timestamp looks recent must go
  through `isIntervalElapsed()`** (`lib/utils/elapsed.ts`). A device whose clock
  is ahead writes that future time into `localStorage`, and the obvious
  `Date.now() - stored < interval` then reads it as "just ran" — which is how a
  fast till silently switched off its own daily health check, and with it the
  stock-drift repair below (A-234, A-247, A-266). Absent, unreadable,
  non-finite and future stamps are all due: not knowing when something last ran
  is a reason to run it. It reads epoch-millis strings and ISO alike, because
  both are stored. In-memory throttles reset every run and do not need it.
  **Only for work that is safe to repeat.** A guard that deletes on an interval
  must keep its own, because its cutoff usually comes from the same suspect
  clock: `retention.ts`'s prune treats a future stamp as "wait", since running
  it when the clock reads two years ahead would drop the whole local audit
  trail rather than a 730-day tail.
- **Stock drift now heals itself** (`sync-engine/stock-auto-heal.ts`,
  `healStockIntegrity()`, called from `checkSyncHealth()`). Since Stage 1 of
  the derived-quantity design this is mostly an assertion rather than a repair
  — every pull rebuilds the batches it touched — but it stays until Stage 3,
  because it is the only thing that repairs a device already drifted by the old
  incremental writes. The device verifies
  its batches against their own movement logs once per 24h, folds what the log
  can rebuild, re-verifies, and reports the outcome once to Sentry under
  `area: "stock-autoheal"`. Design decisions worth not relitigating:
  - **A fold can only move a device towards the server.** Local `quantity` is
    derived purely from local movements (`pull.ts` strips the pulled value), so
    `replayMovements()` over the local log *is* the best value this device can
    possibly hold. That is the whole safety argument for writing automatically.
  - **Silent to the owner, loud to us.** A till announcing "we changed your
    stock numbers" to a staff member mid-shift invites exactly the distrust
    this work exists to remove, and there is no action for them to take. The
    Sentry report and the `AUTO_HEAL_STOCK_QUANTITIES` audit row are the
    record. That audit action is **separate from**
    `ADMIN_TILL_FOLD_STOCK_QUANTITIES` on purpose: attributing an unattended
    repair to an admin session that never ran it would misname who changed the
    numbers, which is the question a staff dispute turns on.
  - **Three refusals.** `unreconstructable` batches are never folded (the fold
    itself enforces this — folding one would write off real stock the log
    cannot see, A-148); nor are `pending` ones (their delta has yet to apply).
  - **`unreconstructable` means "holds more than its inbound movements
    account for", not "has no movements"** (A-215). Outbound only subtracts,
    so a stored quantity above the log's total inbound contains stock that was
    never logged. The old no-movements-at-all test let one `+2` adjustment
    against a legacy A-148 batch holding 100 unlogged units flip it to
    `diverged`, and the daily heal then wrote it down to 2 — unattended, with
    no undo. The consequence is deliberate: an over-count the log cannot
    explain (including the 2026-10-08 "exactly twice the opening stock" shape)
    is now refused rather than folded, because it cannot be told apart from an
    A-148 surplus. What still folds is an over-count the log *does* account
    for — an outbound delta that never reached `quantity`, or a value left
    behind by the pre-Stage-1 incremental writes. Retirement condition: once the spec's Stage 4 `opening_quantity`
    work puts every batch's opening stock in the log (`docs/KNOWN_BUGS.md`
    A-213), `stored > inbound` can only mean drift and this refusal can be
    relaxed back to folding it.
    `healStockIntegrity()` adds two of its own and names them in the report as
    `healSkipped`: it will not write while the `stock_movements` pull window is
    still mid-stream (`last_synced_at` unset or a `server_cursor` left over),
    because the log is then known-incomplete; and it will not write during an
    on-till inspection session.
  - **No blast-radius cap.** One was considered and rejected: the two real
    incidents were 255 of 1,952 and 958 of 2,495 batches, so any cap worth
    having would have blocked both repairs.
  - **A heal that does not converge reports as a failure**, not a success —
    `divergedAfter > 0` gets its own message so it is searchable.
  - **The 24h health check is the only trigger.** It already runs in the writer
    tab/Tauri only, skips impersonated sessions, and requires a completed sync
    round and an active store, so no new scheduler or set of guards is needed.
    Drift is created by pulls, which the fold converges on regardless of how
    long it waited.
  - **Reconciling this with the read-only inspection session.** The on-till
    inspection session refuses every ordinary local write at
    `base-helpers.ts`'s `assertWritable()`, and the fold bypasses that by using
    raw `execute()`. That bypass is for the *deliberate, confirm-gated* repair
    an admin clicks in the diagnostics console, audited to that admin. An
    unattended automatic write during the same session would be a different
    thing wearing the same bypass, and would land in the audit trail without
    an actor, so `healStockIntegrity()` refuses outright while a session is
    live. Do not "simplify" that by removing the check, and do not weaken
    `assertWritable()` to let the automatic path through.

- **`restoreDatabase()` (web).** Builds the candidate as a throwaway sql.js
  instance first, so a malformed file throws with the live database fully
  intact, then sanity-checks it against `RESTORE_SANITY_CHECK_TABLES`
  (`users`, `stores`, `products`, `sales`) — not exhaustive, just enough to
  reject some other app's valid `.db`/`.sqlite`. It snapshots the outgoing
  database to `<app>_db_pre_restore_backup` first (recoverable via
  `restorePreRestoreSnapshot()`, one generation deep) and returns
  `snapshotSucceeded` so the caller can warn the user that the usual undo
  will not be available this time instead of that failing console-only.
  Runs the cold-start schema pass (`SCHEMA_SQL` then `runSchemaMigrations`)
  against the restored database, inside the same `reserveDbSlot()`
  reservation as the swap, before persisting it — a backup taken on an
  older app version otherwise keeps running on its stale schema until the
  next full reload, which is how a device ended up missing a table
  (`permission_groups`) a later sync pull expected. Both `SCHEMA_SQL` and
  the migrations are additive/idempotent against existing data (there is no
  schema-version table to conflict with — every migration step is written
  to be safely re-runnable), so this is the same pass an ordinary app
  upgrade already runs, just applied at restore time instead of at boot.
- **`restoreDatabaseFromFile()` (desktop/mobile).** Validates the SQLite
  magic header (`SQLITE_FILE_HEADER`) *before* touching the live connection
  or file. Runs `PRAGMA wal_checkpoint(TRUNCATE)` before snapshotting,
  because WAL is enabled and a raw copy of `dumosrx.db` alone misses the most
  recent writes — exactly the data most likely to matter. A failed
  `db.close()` aborts the restore outright rather than overwriting: a still-
  open connection's `-wal`/`-shm` sidecars can replay stale pre-restore pages
  over the freshly copied file on the next open, mixing pre- and post-restore
  state. The caller must reload the app afterwards.
- **`backupDatabaseToFile()`** uses `VACUUM INTO` rather than a raw file
  copy, so the snapshot is coherent even if writes land during it. The
  destination path is escaped and inlined because `VACUUM INTO` does not
  reliably accept a bound parameter across drivers; the path comes from a
  native save dialog, but a quote in a folder name would still break it.
- **`discardLocalDatabaseBlob()`** is the last resort for a database that
  cannot be opened at all (web/PWA): snapshots to `<key>_pre_reset_backup`,
  deletes the live key, and deliberately does not touch `db`, since it runs
  on the init-failure screen where there may be no usable connection.
- **`LOCAL_WIPE_TABLES`** is shared by `resetDatabase()` and
  `clearDatabaseForNewStore()` so the two cannot drift apart again — they
  previously both omitted `sale_item_batches`, orphaning rows pointing at
  cleared `sale_items`/`stock_batches`. It excludes store configuration
  (`loyalty_tiers`, `loyalty_redemption_options`, `system_configs`), which a
  `resetDatabase()` must keep because its `stores` row survives and the
  seeders are gated on that row's `*_seeded_at` stamps.
- **`clearDatabaseForNewStore()` clears every `STORE_SCOPED_TABLES` entry,
  not just `LOCAL_WIPE_TABLES` (A-163).** It derives its list as
  `LOCAL_WIPE_TABLES` + any store-scoped table missing from it +
  `stores`/`users`, so the store-configuration tables `resetDatabase()`
  deliberately keeps (above) are still wiped here — the store they belong to
  is the thing being replaced. The reason it must be the *whole*
  `STORE_SCOPED_TABLES` set and not a hand-maintained list: a store-scoped
  row that survives this wipe is left at `_synced = 0` with no `_sync_queue`
  entry (the wipe clears the queue), which is exactly the shape
  `requeueOrphanedRows()` re-queues — it is handed `STORE_SCOPED_TABLES` by
  `DatabaseProvider` — so it gets pushed under the *new* account's identity
  and refused cross-tenant forever. Any new store-scoped table is covered
  automatically; `__tests__/clear-database-for-new-store-clears-store-scoped-tables.test.ts`
  asserts it generically rather than per table.
- **`clearDatabaseForNewStore()` also clears `dumos_recent_users`
  (2026-10-02).** Wiping the `users`/`stores` tables isn't the whole story:
  the login screen's "Welcome Back" profile picker
  (`hooks/use-device-auth-status.ts`, `components/auth/user-selection.tsx`)
  reads its tiles from a separate `localStorage` cache
  (`storage-keys.ts`'s `recentUsers`), never from the DB. Found live —
  after confirming an account-switch wipe and linking a brand-new account,
  the picker kept showing the old, disassociated account's tile (and would
  still have let you click into it). Any future table this function starts
  clearing needs the same check: is there a `localStorage`-cached copy of
  that data anywhere, and does it need clearing too?
- **`diagnoseLegacySchema()`** is read-only and exposed on `window`
  unconditionally (not dev-gated), like `window.__forceFullResync`: a rare
  production recovery/inspection tool for a support session to run from
  DevTools, deliberately not an in-app button. Its `retirable` map answers
  the inverse of `findings` — per still-active legacy migration, is *this*
  device a blocker to deleting it. A migration is only safe to delete once
  every active device reports `ok: true`, and `backfillStoreIdOnLegacyRows`
  re-runs on every launch, so it doubles as an ongoing safety net: a clean
  device is necessary but not sufficient to retire it.
- **A leftover local store on a brand-new signup routes through the same confirm-before-wipe dialog as the existing-account switch, not a silent wipe (A-150, 2026-10-02).** `app/setup/use-onboarding.ts`'s `handleRegister()` checks `getLocalStores()` after the new account/store is created server-side; if the device already has a local store, it stashes everything needed to finish setup (`pendingNewRegistration`) and shows the same `showConfirmSwitch` dialog `confirmCloudRestoreSwitch()`/`cancelCloudRestoreSwitch()` already serve for "log into a different existing account" — **do not make this wipe unconditional.** `?tab=setup&step=register` is a documented safe entry point for an already-set-up device (`userCount > 0`, see `app/login/use-login-page.tsx`), reachable from the traditional login screen's "Create account" link — a logged-out owner with real unsynced local work can land here, so skipping the confirm would silently destroy it. Without the wipe at all (the actual bug this fixes), a device that previously linked a different (now possibly deleted) account left that account's `_sync_queue`/`feedback`/`audit_logs` rows behind, and the new account's first sync pushed them under its own token, rejected server-side as belonging to a store it doesn't own. `_sync_queue` has no `user_id`/`store_id` column — it is scoped to the device, never to whichever account happens to be authenticated, so this kind of leak is the default outcome of switching accounts without clearing local data first, not an edge case.
- **`window.__e2eSetSubscriptionTier`** (development builds only) elevates
  the e2e browser context's own copy of the local DB, never the checked-in
  free-tier fixture (`e2e/.auth/test-db.bin`) that other specs rely on for
  `LockedModuleOverlay`. See `e2e/fixtures.ts`'s `loginAsPaidTier`.

### `logAction()` and audit-log dedup (`core.ts`)

A repeating action (`isDedupableAuditAction`, e.g. `LOGIN_FAILED`) folds
into the most recent still-unsynced `audit_logs` row for the same
`(action, table, record_id, store)` by bumping `occurrence_count` and
rewriting that row's pending `_sync_queue` INSERT payload **in place**. The
server side of `audit_logs` is genuinely append-only — matched by
`properties->client_id`, never looked up by id for an UPDATE (see
`SyncController`) — so folding repeats into one eventual row is preferable
to teaching the sync engine an UPDATE path that table was never designed
for. Once the row has synced (`_synced = 1`) a further repeat starts a fresh
row, same as a first occurrence; the count already reached the server. If a
push in flight has already cleared the queue row, the payload rewrite simply
no-ops — the local row is still correct, and the next repeat starts fresh.

`logAction()`'s `overrideStoreId` mirrors `assertStoreOwnership`'s: the one
real caller is `stock-transfers.ts`'s `transferStock()`, which writes rows in
two stores inside one transaction, and without it every audit row was
attributed to whatever store the UI had active rather than the one the write
belongs to.

### Every table follows the same sync-tracking convention

Every syncable table has: `id` (UUID, client-generated via `generateId()`),
`created_at`, `updated_at`, `_version` (int, starts at 1, incremented on
every local write), `_synced` (0/1), `_synced_at`, `_deleted` (soft-delete
flag; most deletes are soft; see `remove()` vs `softDelete()` below).

### The generic CRUD helpers: use these, don't hand-roll SQL for mutations

`lib/db/base-helpers.ts` exports `insert()`, `update()`, `softDelete()`,
`remove()` (hard delete). Every one of them, on every call, automatically:

1. Writes the row to local SQLite
2. Queues the change in `_sync_queue` (via `addToSyncQueue`) so the sync
   engine picks it up on the next push. **An `UPDATE` collapses onto the
   record's single pending `UPDATE` rather than appending a second row** —
   see "Queue collapsing" below
3. Writes an activity-log entry (`logAction`)
4. Invalidates the right React Query caches (`invalidateQueriesForTable`,
   matched against each query's `meta.tables`, see query-keys below)

**This means any new feature that writes data gets sync, audit logging, and
cache invalidation for free just by calling `insert`/`update` instead of
raw `execute()`.** Only reach for raw SQL for reads, or for genuinely
bespoke multi-row writes (and even then, wrap them in
`transaction()` from `core.ts`, see `submitStockAudit` in
`lib/db/queries/inventory.ts` for the reference pattern: multiple
inserts/updates across `stock_audits`, `stock_batches`, `stock_movements`,
and `products` in one atomic transaction).

**`insert()`'s store auto-scope treats `null` like `undefined`.** It fills in
`store_id` from `getActiveStoreId()` when the caller passed `data.store_id ==
null` — a loose `==` on purpose, not a typo. A store **owner**'s own
`users.store_id` is deliberately always NULL (they "have" a store via
`stores.user_id`), so any caller forwarding `user.store_id` hands this an
explicit `null`; the old strict `=== undefined` let that through and wrote a
NULL-scoped row, which every store-scoped read (`... ${storeId ? " AND
store_id = ?" : ""}`, dozens of sites) then filtered out. The online-order
fulfilment path did exactly this and lost the money from every report — see
`docs/FIXED_BUGS.md` (SF-P2-6). Passing an explicit *other* store id still
wins, as before. Prefer `user?.store_id ?? storeProfile?.id` at call sites
anyway; don't rely on the helper alone.

**`options.correlationId`** (added 2026-09-23, all four helpers +
`logAction()` in `core.ts`) ties every `audit_logs` row one multi-step
operation writes together — e.g. a single sale's ~10-15 rows across
`sales`/`sale_items`/`stock_batches`/`stock_movements`/`customers`/
`loyalty_transactions` all share the sale's own id as `correlationId`, so
the Activity Log (`components/activity-log/`) can collapse them into one
"Sale processed (+N more)" entry instead of showing each write separately.
Generate the id up front (e.g. `generateId()`, then pass it as `data.id`
into the first `insert()` so the correlation id and the primary record's
own id are the same value) and thread it through every subsequent
insert/update/softDelete call in that operation — see
`lib/hooks/use-pos-payment.ts`'s `handlePayment` for the reference
pattern. Grouping is purely presentational (`groupByCorrelation` in
`activity-log-rows.tsx`, adjacency-only within the current page — no
SQL/pagination change), so it's safe to add to a new multi-step write
without touching the Activity Log's query/sort/search paths at all.

**Local `audit_logs` retention** (`lib/db/retention.ts`, added 2026-09-28
for A-20). `pruneSyncedAuditLogs()` runs from `sync()` on the writer tab,
at most once a day, and deletes `audit_logs` rows that are already
`_synced = 1`, have no pending `_sync_queue` entry, and are older than
`AUDIT_LOG_LOCAL_RETENTION_DAYS` (730). It uses raw `execute()`, never
`softDelete()` — these rows must not enter `_sync_queue`, because the
server keeps the full trail and a synced delete would destroy it for every
device. If you add another append-only local table with the same growth
shape, prune it here rather than inventing a second mechanism.

### Money is a rounded float, and every computed write says so (2026-10-13)

SQLite has no `DECIMAL` storage class, so every price/cost/amount column in
`lib/db/schema.ts` is `REAL` (an IEEE double) while its MySQL counterpart is
`decimal(n,2)`. There are no scaled integer minor units and no
arbitrary-precision library on either side, and adding either now would break
the sync payload for every bundle still in the field.

What keeps the two stores in agreement is that **nothing unrounded is ever
persisted**. `roundMoney()` in `lib/utils/pos-calculations.ts` is the only
rounding helper; wrap any money value you compute before it is stored. Use it
rather than an inline `Math.round(x * 100) / 100`.

**Be accurate about why.** MySQL *rounds* an over-precise incoming value to the
column's scale (half away from zero); it does not truncate, and the Laravel
sync controller does not cast or validate money fields on the way in. So for a
`price * quantity` write, where the price is already 2dp and the quantity an
integer, the cloud value was always exactly right and the local one was off by
a few ulps (~1e-13) — latent and invisible, worth fixing for hygiene and for
equality-safety, but it was never capable of moving a displayed cent. Do not
repeat the claim that float dust "accumulates in reports"; it does not at that
scale. The precision gap that was real is a *division* stored unrounded — A-261,
now fixed inside `resolveBaseUnitCost()` and recorded in
`docs/FIXED_BUGS.md`.

`__tests__/money-write-rounding-convention.test.ts` enforces the convention
over `lib/db` and `lib/hooks`, both walked recursively. It flags a write to a
known money column whose value expression still contains arithmetic once every
`roundMoney(...)` call has been removed from it, and names the file and line.
Three details are load-bearing and were each a bug in the first version:
comments are blanked in place rather than deleted, or reported line numbers
drift; the value expression is read with bracket balancing and stops at an
unmatched closer, or `Math.max(0, a - b)` is cut at its first comma and a
function's `amount: number)` parameter swallows the rest of the file; and
stripping `roundMoney(...)` whole is what makes `roundMoney(a) * b` still
fail. Add new money columns to `MONEY_COLUMNS`.

The test can only see arithmetic it can read as text. A money value computed
into a local variable, or returned by a helper, and then assigned is invisible
to it — which is exactly how A-261 passed a green run, and why a helper that
returns a stored money value (`resolveBaseUnitCost()`) has to round inside
itself rather than relying on this test to catch its callers.

**Grepping `Math\.` is what actually finds the rest**, and it found four more
on 2026-10-13 that the green test had been hiding, all of them helper returns
or variables: `computeResellerCommission()`'s markup and commission
(`lib/hooks/use-pos-payment-helpers.ts`), `calculateMixedAmountPaid()` and
`calculateMixedChangeDue()` (`lib/utils/pos-calculations.ts`), the typed cash
`amount_paid` in `use-pos-payment.ts`, and one surviving inline
`Math.round(x * 100) / 100` in `queries/customers.ts`. The commission is the
one that mattered: it is a **rate multiplication**, the A-261 class rather
than the ulps class, and it is the figure a reseller is actually paid.

Two things deliberately left unrounded, so nobody "fixes" them: `sales.discount_amount`
holds the raw input, which **is a percentage** when `discount_type` is
`percentage`, and `discount_percentage` likewise — quantising those changes
what the store configured (12.345% is not 12.35%), exactly as the rule above
says about `markup_percentage` and friends.

Quantities are exempt and must stay so: they are `INTEGER` on both sides and
exact in JS below 2^53. A fractional unit of measure (metres, litres) would
break that assumption on both sides of the sync and needs its own design
rather than being squeezed into the money helper.

Percentages are also **not** money. `markup_percentage`, `tax_percentage`,
`discount_percentage`, `points_multiplier`, `rating` and
`loyalty_points_per_currency` are `REAL` too, and rounding them to two
decimals would silently change stored values, which is why rounding lives at
each call site rather than inside the shared `insert()`/`update()` helpers. A
per-column allowlist in those helpers would also work and is a fair thing to
reach for if the call sites keep drifting.

### Sync engine (`lib/db/sync-engine/`)

`sync(isManual, isSetup)` in `index.ts` does one push-then-pull cycle:

- **Push** (`push.ts`): drains `_sync_queue`, sends to the server, marks
  queue entries synced on success. Preserves `_version` (a past bug here,
  see commit `3352b5a`, stripped `_version` on push, which broke conflict
  detection).
- **Pull** (`pull.ts`): fetches server-side changes since each table's
  `_sync_state.last_synced_at`. **Conflict handling is deliberately
  conservative**: if a row being pulled has a pending entry in
  `_sync_queue` (i.e. a local edit not yet pushed), the pull *skips that
  row* rather than overwriting it; the next push resolves it properly via
  version comparison on the server. This means a pulled update can be
  briefly "invisible" locally if you have an unsynced edit in flight; that
  is intentional, not a bug.
- **Pull paging is resumable, and carries two cursors per table.**
  `_sync_state.last_synced_at` is the *delta window* and only advances when
  the server reports `has_more: false` for that table with no skipped
  record; `_sync_state.server_cursor` is the `(updated_at, id)` keyset
  *position* inside a still-undrained window and is written after every
  committed page, then cleared when the window is stamped. So an
  interrupted round (network failure, `MAX_PULL_PAGES`, app close) resumes
  instead of restarting, and nothing is ever declared synced that isn't.
  The request sends `page_cursor` and the legacy `page_offset` together so
  client and server can deploy independently. Do not collapse the two
  cursors into one — the server's window filter is `_synced_at OR
  updated_at`, and a row-ordered position cannot express it. Full design,
  including the `id` tie-break and the cursor's date format, is in
  `docs/SYNC_PULL_PAGINATION.md`.
- Sync failures use exponential backoff per queue item
  (`recordSyncFailure` in `lib/db/sync-queue.ts`, re-exported by
  `base-helpers.ts`), with a one-time report to
  superadmins after `SYNC_FAILURE_REPORT_THRESHOLD` (5) consecutive
  failures on the same item.
- **Never log a crash about the `feedback` table back into the `feedback`
  table, and never embed a raw push error in a new log message.** Both
  rules exist because breaking either one caused a live production incident
  on 2026-09-29 (Sentry `DUMOSRX-CLIENT-1B`, `17`, `19`, `1A`, `1G`, `1M`;
  full account in `docs/FIXED_BUGS.md`, A-27). `logCrash()` stores its
  report as a `feedback` row, and `insert()` queues that row for push like
  any other — so a crash report is itself a syncable row that can fail to
  sync. When `recordSyncFailure()` reported a stuck `feedback` row by
  embedding the push error, and that error was a database rejection (whose
  text includes the **entire attempted SQL statement**, i.e. a verbatim
  copy of the row), each report contained every previous one: unbounded,
  self-nesting growth until the column limit was hit, whereupon *that*
  insert failed and produced another report, forever. Fingerprint dedup did
  not catch it because every generation carried a different stuck-record id.
  The two guards now in place: `truncateForLog()`
  (`lib/utils/error-truncation.ts`) caps anything embedded in a log message
  at `MAX_EMBEDDED_ERROR_LENGTH`, and `logCrash()` caps its own final
  message at `MAX_CRASH_MESSAGE_LENGTH` (2000, matching the server's
  `/logs/client-error` validation so an oversized report is truncated
  rather than silently 422-rejected); and `recordSyncFailure()` routes a
  stuck `feedback` item to `reportStuckCrashLog()`, which reports via
  `console.error` + a direct `Sentry.captureException` and writes no
  `feedback` row. A stuck *crash* row (`type = 'bug'` with a fingerprint)
  is also dropped from the queue and settled via `markConflictSettled` —
  Sentry and `/logs/client-error` already have it, and leaving it
  `_synced = 0` without that settle would let `requeueOrphanedRows()`
  resurrect it every boot. Genuine user-submitted feedback keeps its normal
  retry behaviour. **If you add another table that a logging/telemetry path
  writes to, apply the same "don't log X into X" check before reporting a
  failure on it.**
  Two follow-on rules, both learned the hard way (`A-126` in
  `docs/FIXED_BUGS.md`): the `[REPORTED]` marker on `_sync_queue.last_error`
  gates **notification only** — a `feedback` item past the retry threshold is
  always dropped and settled, marker or not, otherwise rows stuck under an
  older build can never be cleaned up; and every bound on a value the server
  stores must name the server limit it mirrors, which is why
  `MAX_FINGERPRINT_LENGTH` (255) matches `feedback.fingerprint`'s
  `VARCHAR(255)` exactly. A client-side cap looser than its column is not a
  cap — it is a row that can never push.
- **`isManual` means "a human clicked Sync Now", and nothing else.** It
  bypasses per-item backoff (`getPendingSyncItems`) *and* the server's
  plan-tier sync-interval throttle (`?manual=1`), so passing it from an
  automatic caller turns both off for everyone — which is exactly what the
  `SyncIndicator` daemon used to do (see `docs/FIXED_BUGS.md`, A-5). Every
  background caller passes `false`.
- **Every request of one `sync()` call carries the same `X-Sync-Run-Id`**
  (minted once in `index.ts`, threaded through `pushChanges`/`pullChanges`),
  because the server measures its interval throttle per run rather than per
  request. A new sync path must thread it through too, or a multi-batch
  backlog will be throttled by its own first batch.
- `syncSubscriptionStatus()` is a separate, lighter-weight pull of just the
  `stores` table (tier/status/suspension), run even for free-tier stores
  that don't get full sync, so plan changes/suspensions still land.

Call `sync(true)` before any workflow where stale local data would be
actively misleading (e.g. Cycle Count pulls in the background as it opens and
holds "Review & submit" until the pull settles: `usePreAuditSync()` in
`lib/hooks/use-pre-audit-sync.ts`, gated by `isBlockedBySync()`; see
"Counting on a device that is behind sync").
A staff email is checked online first (`assertStaffEmailFree()` in
`lib/utils/staff-email-check.ts`, called from `useMutateUser`), so a taken address
fails the form before anything is saved (only when the email actually changed); offline,
with the server unreachable or slower than 4 seconds, the save proceeds and the server's `email_in_use` push refusal is the backstop, handled
as a terminal reason in `push-response.ts` (queue row dropped, `users` window
re-pulled, one toast in `announceTerminalConflicts`).
A staff email is optional and a blank one is stored as `NULL`, never `''`
(`normalizeStaffEmail()` in `lib/utils/staff-save-errors.ts`, applied by
`createUser()` and `updateUser()`): `users.email` is `UNIQUE`, and SQLite lets any
number of `NULL`s coexist but only one `''`. A unique-constraint failure on the
staff form is reported by the column that clashed (`staffSaveErrorMessage()`),
not always as "Username already exists". An older row saved with `''` is left
alone and clears itself the next time that account is edited.
Daily Close syncs on open too, but never blocks: `useSyncOnOpen()`
(`lib/hooks/use-sync-on-open.ts`) reuses `pullBeforeCount`, and
`DailyCloseSyncNote` shows "Syncing…" then, if offline or it failed, that the
report is as of the last sync; that note polls the last sync outcome every 2s and clears itself
when a later sync (auto or manual) succeeds. The plan's minimum sync interval only floors the auto-sync schedule, so
this manual `sync(true)` (like Cloud Sync Now) pulls on every open, whatever the tier.

#### Queue collapsing (`addToSyncQueue`, A-203)

An `UPDATE` whose record has **exactly one** pending `_sync_queue` row, and
that row is an `UPDATE`, is collapsed: the two payloads are merged and the old
row is deleted and reinserted carrying its original `created_at`,
`retry_count` and `next_retry_at`. Every part of that is deliberate:

- **Merged, never replaced.** An `update()` payload carries only the fields
  that edit changed, so overwriting the pending payload would silently drop
  the earlier edit's fields.
- **Delete-and-reinsert, not an in-place `UPDATE`.** `markSynced()` deletes
  the pushed row by id and flags the record `_synced = 1`. Rewriting the
  payload of a row that is already in flight would therefore have the new edit
  deleted and the record marked synced without it — the exact silent
  divergence this whole area exists to prevent. A new row survives that race;
  `remove()` already deletes pending rows mid-flight the same way.
- **Only one pending row, and only `UPDATE`.** An `INSERT` must stay an
  `INSERT` (and must not be re-sent as one after it has landed), a pending
  `DELETE` must not be overwritten, and a pre-existing multi-row backlog is
  left for push-time `coalescePendingUpdates()` and the backed-off-sibling
  hold-back to order — that logic is **not** dead, old devices still carry
  such backlogs, and the two tests that cover it now seed the second row
  directly for that reason.
- **The original `created_at` is kept**, so a repeatedly-edited record cannot
  be pushed to the back of the FIFO queue forever.

Why it matters beyond queue size: the queue is strictly FIFO and drains 50 at
a time, so a catalogue-wide pass used to leave every sale rung afterwards
waiting dozens of rounds — and `pull.ts` skips any row with a queued local
edit, so the same backlog **blocked incoming server changes** to those rows.
A successful server-side category repair was invisible on a till for four days
that way. `audit_logs` solves the same problem its own way in `core.ts`
(in-place payload rewrite), which carries the in-flight race described above.

#### Push details (`sync-engine/push.ts`)

`push.ts` owns the batch loop; per-batch request building (payload
mapping, local validation rejects) lives in `push-request.ts`, and the
response bookkeeping (terminal/retryable `failed` handling, the duplicate-name
`id_map` remap, server-assigned `versions`) in `push-response.ts`.

- **`_deleted` is stripped from every pushed payload except a `product_addons`
  row carrying `_deleted: 0`:** that is how re-linking a soft-deleted add-on
  pair tells `SyncController` to restore its `deleted_at`.
- **Terminal vs retryable rejections.** `NON_RETRYABLE_CONFLICT_REASONS`
  (`version_conflict`, `stale_timestamp`,
  `quantity_received_exceeds_ordered`, `permission_denied`) all share one
  property: the queued payload is *frozen*, so resending it cannot change
  the outcome — the base version this edit was computed from never moves,
  the receipt the server judged impossible against the ordered quantity
  stays impossible, and the caller's own grants do not change by resending.
  Routing any of them through `recordSyncFailure()`'s backoff would loop
  until the cap and then report a permanently stuck item. They are deleted
  from `_sync_queue` outright instead. **Dropping the row is not by itself
  enough to bring the server's value down, and this file used to say it was
  (A-205).** Nothing server-side changes when a push is refused, so nothing
  bumps that row's `updated_at`; once the device's pull watermark passes it —
  which ordinary syncing does within minutes — the incremental pull never
  offers the row again and the device keeps the value that *lost*, for good.
  Confirmed live against `products.category_id`, four days on a till. So for
  the reasons where the server kept a row this device disagrees with
  (`REASONS_NEEDING_REPULL`: `version_conflict`, `stale_timestamp`) the drop
  also rewinds that table's pull window (`rewindPullWindow()`,
  `sync-engine/pull-window.ts`) so the server re-offers it. `permission_denied` is deliberately **excluded**:
  no pull can settle it (`REASONS_SETTLING_SOURCE_ROW` flags the source row
  instead), and a plan-gated queue would otherwise rewind the window on every
  single round. The rewind is coarse — it re-pulls the whole table, because
  the sync API still has no by-id re-send endpoint — and is marked as a
  `shortcut:` in `pull-window.ts` for whenever one exists. **It is also
  budgeted; see "Pull window rewinds" below.** A `forbidden` rejection is deliberately *not* in
  this set, and that exclusion has been re-confirmed against the server rather
  than inherited: `resolveOwnershipIdentity()` gives a staff session only its
  own `store_id` where an owner gets every store they own, so a staff login
  onto the owner's current store (no wipe — `use-onboarding.ts` only wipes when
  the store *differs*) drains the owner's other-store queue rows and is refused
  `forbidden` on a payload the owner would push successfully. Dropping or
  settling on it destroys a legitimate row. See "the `stores` prune" below,
  `docs/KNOWN_BUGS.md` A-165, and
  `__tests__/push-settles-permission-denied-rows.test.ts`, which pins the two
  classifications side by side and fails if `forbidden` is added to either set.
- **A sale is never dropped on `permission_denied` (A-520, DEC-069).** For
  `sales`, `sale_items`, `sale_item_batches`, `sale_services` and
  `stock_movements` (`SALE_TABLES_KEPT_ON_PERMISSION_DENIED`), the refusal goes
  through `recordSyncFailure()` instead of the terminal branch: the queue row
  stays, the record keeps `_synced = 0`, and `isPermanentRefusal()` parks it
  (`PARKED_RETRY_AT`), so automatic syncs skip it and only a manual sync
  (`getPendingSyncItems(true)`, also the store-switch guard's "Sync them
  first") sends it again. That refusal means the device's token belongs to an
  account that does not own the sale's store, and the same frozen payload is
  accepted once the right account is linked again. It counts as unsent in
  `getUnsyncedSummary()` (it is still a queued `INSERT`) and shows in Settings
  > Sync activity as a stuck card, cause `other_account` ("This device is
  linked to an account that doesn't own its store"). Every other table keeps
  the drop-and-settle below, which `push-settles-permission-denied-rows.test.ts`
  pins. Covered by `__tests__/push-keeps-refused-sales.test.ts`.
- `SILENT_TERMINAL_REASONS` (`permission_denied`) is dropped without a
  toast: those edits are queued by automatic machinery (the permission
  catalog backfill), not a user action anyone is waiting on, so "could not
  be saved" would be alarming noise about something they never did.
- **The terminal-conflict ledger (`sync-engine/conflict-log.ts`, A-26).** A
  terminal rejection used to leave nothing behind but a `toast.warning` — fine
  for an ordinary lost edit the person is standing in front of, useless when
  the dropped change is the only record that real-world stock arrived. That is
  `A-26`: the `A-9` fix keys a receipt's `stock_batches`/`stock_movements` rows
  on the PO line plus its already-received balance, so a device that has not
  pulled since another device received against the same line derives the *same*
  ids for a genuine second partial receipt; the server collapses its INSERTs
  onto the first receipt's rows and drops its `quantity_received` UPDATE as a
  `version_conflict`. Stock and the PO stay consistent with each other (the
  point of `A-9` — a phantom doubling is worse), but the delivered goods exist
  on the shelf and not in the system, and the PO just reads as having an
  ordinary outstanding balance. **The keying is not what changed, the silence
  is.** Every terminal conflict on an allow-listed table now writes a row to
  the local-only `_sync_conflicts` table (`table_name`, `record_id`, `reason`,
  the dropped payload's non-`_` field names, `detected_at`, `resolved_at`).
  Rows are resolved in three ways: the store dismisses the warning, a *later*
  change to the same record is accepted by the server (so whatever the dropped
  one carried has been superseded — done from `markSynced()`'s own path in the
  same transaction), or a `resetDatabase()` wipe. `CONFLICT_LOGGED_TABLES` is
  deliberately an allow-list of one (`purchase_order_items`): every logged row
  must have a reader, otherwise this becomes an unbounded ledger of rows nobody
  looks at. Extend it together with the surface that reads the new table.
  `_sync_conflicts` is local-only — it is not in `SYNC_CONFIG`, so
  `npm run test:schema` correctly ignores it and no Laravel migration
  corresponds to it. On the reading side,
  `getDroppedReceiptSignal(purchaseOrderId)` (`queries/procurement.ts`) reports
  any unresolved `quantity_received` drop against that order's lines, and
  `ReceivePOPanel` renders a destructive `Alert` above the receiving form
  telling the store to count the shelf and receive the remainder, with an
  "I've checked this" dismissal. A conflict with **no** recorded field list is
  treated as possibly a receipt rather than hidden — failing toward the warning
  is the right direction for lost stock. What is unit-tested:
  `__tests__/po-dropped-receipt-signal.test.ts` covers the ledger and the query
  (per-order scoping, distinct-line counting, field filtering, both resolution
  paths, the allow-list), and
  `__tests__/receive-po-dropped-receipt-banner.test.tsx` covers the banner's
  presence, wording, pluralisation and dismissal against a mocked signal. What
  is **not** covered is the end-to-end path — that a real two-device stale
  receipt produces the `version_conflict` the ledger then records — which needs
  a live smoke test against the server, so treat that link as verified by
  reading `push.ts` rather than by a test. Note also that `ReceivePOPanel` now
  reads the local database through this hook: a component test rendering it
  must mock `@/lib/hooks/use-dropped-receipt-signal` (see
  `receive-item-card-price-fields.test.tsx`) or sql.js will try to fetch
  `/sql-wasm.wasm` and log an unhandled rejection.
- `TERMINAL_CONFLICT_SETTLES_SOURCE_ROW` (`audit_logs`): the server row does
  not carry the id the client pushed, so no future pull can ever match and
  settle the terminally-conflicted local row — `markConflictSettled()` is
  called explicitly. See `docs/FIXED_BUGS.md`, "audit_logs conflict
  resurrection loop".
- `REASONS_SETTLING_SOURCE_ROW` (`permission_denied`) settles the source row
  for the same reason, but keyed on the *reason* rather than the table: the
  caller has no access to that row's store, so pull cannot see it either and
  no pull on any table can ever match and settle it. Without this the dropped
  queue row comes straight back, because the local row keeps `_synced = 0`
  with no queue entry and `requeueOrphanedRows()` re-queues exactly that
  shape — once per install normally, but on *every* crash-flagged launch
  (`DatabaseProvider`'s `force: hadPendingCrashes`). Keep the two sets
  separate: a `version_conflict` must stay unsettled, because there the
  server *does* have the row and the next pull is what reconciles it.
  See `docs/FIXED_BUGS.md` A-161.
- **`coalescePendingUpdates()`.** `update()` no longer bumps `_version`
  locally (it sends the unchanged base version so the server can tell a
  stale edit from a current one), which fixed the two-device case but left a
  single-device regression: `addToSyncQueue` appends one row per `update()`
  with no coalescing, so two ordinary sequential edits to the same record
  before the next sync (e.g. `outstanding_balance` then `loyalty_points` in
  `use-pos-payment.ts`) freeze the *identical* base `_version` in two rows.
  The first is accepted and bumps the server version; the second collides
  with that bump and is rejected as a false `version_conflict`, silently
  losing an ordinary edit and showing a misleading "another device" toast.
  The fix folds every pending UPDATE for one record into one change — later
  field values win per column (same full-overwrite semantics a single
  `update()` has), the merged payload carries the **earliest** entry's
  `_version` (the true base the chain started from; none of these has
  synced, so the server knows nothing past it), and `mergedIdsByRepId`
  tracks every folded queue row id so mark-synced/drop acts on all of them
  and never orphans the rest. It runs once up front, before batch slicing,
  so batching can never re-split two edits to one record. INSERT and DELETE
  are untouched: an INSERT never faces a version check, and a record is only
  ever deleted once while pending.
- **`withheldRecordsWithBackedOffSiblingsRemoved()`.** Retry backoff can
  still split a same-record pair that coalescing would have merged:
  `getPendingSyncItems()` only returns rows currently due. If edit A failed
  retryably and is still backed off while edit B for the same record is due,
  a background sync pushes B alone, it is accepted, the server version
  bumps, and A later collides as a false conflict. So for background syncs
  every due UPDATE is held back if any sibling UPDATE for that record is
  still in `_sync_queue` (one `COUNT(*)` per distinct record — a
  correctness-critical path, not a hot loop). It lives in `pushChanges()`
  rather than in `coalescePendingUpdates()` because it must see the *full*
  queue, including not-yet-due rows. A manual sync bypasses backoff and
  already sees every row together, so this is a no-op there.
- **`_version` is re-read at push time**, not taken from the frozen payload.
  Coalescing only folds edits queued *before* a push run starts; an edit
  made while an earlier push for the same record is in flight is queued into
  a later run, by which point the earlier response's `versions` handling has
  already bumped the local `_version`. The frozen pre-bump value would
  collide with this device's own accepted change. The re-read falls back to
  the frozen value on error (e.g. a queue row naming a table that no longer
  exists locally) so one bad row cannot reject the whole batch's
  `Promise.all`.
- **`compareCategoriesFirst()`** moves every category change to the front of
  the *whole* queue, not just within a batch: the server's duplicate-name id
  remap lives only in that one request's in-memory `$idMap`, so a product in
  a later batch referencing a category resolved in an earlier one would fail
  its foreign key forever. The comparator must also be *consistent* — the
  previous `table_name === "categories" ? -1 : … ? 1 : 0` version returned
  `-1` in both directions when both rows were categories, reversing their
  `created_at` order and sending an UPDATE ahead of the INSERT it edited, so
  the server applied the stale INSERT last and the edit vanished.
- **`comparePushOrder()` ranks rows parent-first** (`PUSH_ORDER_RANK` in
  `push-queue-prep.ts`): categories, products, then unranked tables (rank 2),
  sales, parent `sale_items` and `sale_services`, child `sale_items`,
  `sale_item_batches`, returns, then `return_items` and `return_services`.
  Any new synced table with a real MySQL foreign key to `sales`, `returns`, or
  `sale_items` needs an explicit rank behind its parent; the default of 2
  sends it before them and the server rejects the row.
- **`response.id_map` handling.** `remapForeignKey()` only rewrites payload
  *content* (a foreign key baked into another row's queued JSON); the queue
  row's own `record_id` column — what the server actually looks the target
  up by — is rewritten separately, or a pending edit to the merged-away
  record keeps targeting an id the server no longer has, failing until the
  backoff cap. The local duplicate is then hard-deleted (A-293) rather than
  tombstoned, preventing a permanent local-only row on the agreement panel. This must happen at
  push time: a future delta pull only reconciles categories/suppliers that
  appear in that pull's own response, and a long-unchanged row never will.
- **`response.versions` is applied per row inside a `try`/`catch`.** Applying
  the server's authoritative version immediately (rather than waiting for a
  pull) stops this device's very next edit being rejected against its own
  accepted change. But `table` comes straight from the server, and an
  unrecognized or locally-absent name would throw `no such table` inside the
  transaction callback, rolling back the entire batch *including*
  `markSynced()` and setting up an infinite re-push loop. Caught per row
  instead; the affected record keeps its pre-push version until the next
  pull corrects it, which is harmless since pull always trusts the server's
  version.
- **Payload scrubbing before send.** `_deleted`/`_synced`/`_synced_at` are
  stripped, `_version` is deliberately kept (stripping it once forced every
  conflict check onto the weaker `updated_at` fallback, which trusts each
  device's local clock instead of a monotonic per-record counter). Every
  string field matching `ISO_DATETIME_REGEX` is rewritten to
  `YYYY-MM-DD HH:MM:SS`, because MySQL `DATETIME` rejects the `T`/`Z` and
  fractional seconds — applied by shape, not by hardcoded column name.
- **Per-table payload fixes.** `products`: `brand_name`/`supplier_id` are
  stripped, since a row queued before the server dropped those columns still
  carries them in its frozen snapshot (a write-time snapshot never picks up
  later schema changes); a non-UUID `category_id`/`supplier_id` is rejected
  rather than allowed to block the queue. `stock_movements`: a null
  `stock_batch_id` is rejected (the server requires it). `stock_batches`:
  `selling_price` is dropped, and an **INSERT** with no `batch_number` gets
  `"Opening Stock"` to satisfy the server's NOT NULL column for rows queued
  before `product-import.ts` stopped writing `batch_number: null` (and
  `product-import.ts` now assigns `Opening Stock`, `Opening Stock 2`, ... per
  product so multi-batch imports do not collide on `UNIQUE(product_id, batch_number)`).
  That is gated to INSERT deliberately — applied to an UPDATE it (1) injected a
  bogus value into the quantity-only payloads
  `updateStockBatchQuantity()` produces, defeating
  `SyncController::push`'s narrowed `stock_batches` conflict exemption
  (which only fires when the payload is provably quantity-only) and
  reintroducing the false-conflict regression, and (2) reached the server's
  `forceFill($payload)` and overwrote the batch's real `batch_number` on
  every ordinary sale, cost correction or return restock. Neither is
  possible for an INSERT.
- **Rejected items are never silently dropped**: each gets a
  backoff-tracked `recordSyncFailure()` with `reportImmediately = true`,
  because these are deterministic client-side validation failures that will
  fail identically forever, so waiting for the 5-retry report threshold just
  delays remote visibility. `alreadyRejectedIds` is populated only *after*
  that transaction commits, so a rollback cannot make a never-recorded
  failure look recorded; both the whole-batch-failure branch and the catch
  block iterate the full `batch` and skip those ids rather than overwriting
  a specific reason with a generic one and double-bumping `retry_count`.
- **Batching and throttling.** `SYNC_BATCH_SIZE` is 50 with a 1.1s pause
  between batches (never before the first): the API route's shared limit is
  60 requests/minute and other app traffic competes for it, so a manual sync
  draining a large backlog would otherwise trip "Too Many Attempts" instead
  of syncing. All per-item bookkeeping is wrapped in one `transaction()` per
  batch, because each `markSynced`/`recordSyncFailure`/`remapForeignKey`
  outside a transaction triggers a full sql.js database export.
- **Conflict toasts.** One per conflicted record (coalescing guarantees at
  most one `failed` entry per record per run), collapsing into a single
  summary above `CONFLICT_TOAST_THRESHOLD` (5) — Sonner's Toaster does a
  `flushSync` state update per `toast()` call, and a batch's worth fired in
  one tick trips React's "Maximum update depth exceeded" and crashes the
  page. The wording deliberately does not claim "another device": a
  `stale_timestamp` rejection is the legacy fallback for a row with no
  version tracking, and this client cannot verify what changed the record
  server-side — state what happened, not an unverifiable cause. A conflict
  on an item with `retry_count > 0` is logged, not toasted: a response lost
  after the server committed (timeout, dropped connection) is
  indistinguishable from a network failure here, so the resend collides with
  its *own* already-applied first attempt. That can occasionally mute a real
  conflict, but the cost is a missed notification, not lost data — the
  server's version is kept either way. `feedback` and `audit_logs` conflicts
  are logged rather than toasted: both are push-only telemetry the user
  never edits, and `audit_logs` has no `_version` at all, so the server's
  duplicate-INSERT handling always falls to the `stale_timestamp` path.
- **Whole-batch and thrown failures.** A `success: false` response (the
  request completed, the server rejected the batch — auth, validation, rate
  limit) previously had no handling at all: no backoff, no retry counter, no
  report, every item retried forever invisibly. It now routes through the
  same `recordSyncFailure()` path as a thrown error, keyed off the `batch`
  actually sent. A plan restriction (`SYNC_THROTTLED`, `SYNC_DISABLED`,
  `STORE_LIMIT_EXCEEDED`) is rethrown and stops the run with the queue
  untouched — it is not any item's fault, and burning every item's
  5-attempt budget would report a perfectly healthy queue as stuck. Any
  other thrown error fails just its batch and the run continues.
  `failedBatches` counts only these two cases (not ordinary per-item
  rejections), so `sync()` can tell "nothing to push" from "everything
  failed" — see `index.ts`.

#### What a sync request reports about this device (2026-10-07)

A push carries three operator-visibility payloads alongside the queued rows.
All three are **bounded by construction** — none grows with the store's size —
because they ride on every sync, and all three are computed **once per sync
run**, not per batch, so a 12-batch drain does not run the same aggregates 12
times.

- **`stock_fingerprint`** (`sync-engine/stock-fingerprint.ts`): `batch_count`
  `quantity_sum` and `value_sum` (stock at cost) for the active store. The
  server computes the same from its own rows and stores both sides, snapshotted
  at report time. `value_sum` is optional on the wire so a server older than
  2026-10-12 ignores it and an older client may omit it. A differing fingerprint is *proof* that this device and the server
  disagree about stock; it cannot say which batch, which is deliberate — that
  would be an unbounded payload.
- **`table_fingerprint`** (`sync-engine/table-fingerprint.ts`): per synced
  table (25 of the 26 — `audit_logs` is in `TABLES_NOT_COMPARED` because the
  server compares a different physical table and discards the digest), the row
  count, the sum of `_version`, and that table's unpushed queue depth. **The
  queue depth is load-bearing, not decorative:** this report is built before
  the push it rides on is accepted, so the server sees a structurally negative
  version delta and uses `p` as the exact budget that explains it. Dropping or
  zeroing `p` would make every push report a divergence. Soft-deleted rows are counted on purpose; `_deleted` is deliberately
  NOT in the digest. Unlike the other three this one is **throttled to once
  per 15 minutes** and returns `null` outside that window, so the field is
  simply absent and the server keeps the previous snapshot — a report is only
  ever sent in the push that computed it, never a stale reading against a live
  cloud. Short keys (`t`/`r`/`v`/`p`) keep 26 tables at 1,226 bytes. **Read
  `docs/DEVICE_TABLE_AGREEMENT.md` before trusting an "agrees": the digest
  cannot see offsetting edits inside one table, an identity swap at equal
  count and version, or any field value at all.**
- **`queue_state`** (`sync-engine/queue-state.ts`): queue depth plus, for each
  stuck row, the table, record id, attempt count and a canonicalised reason.
  The cap is `LIMIT ?` **in the SQL**, not a `.slice()` after the fact, and
  `stuck_count` is a separate `COUNT(*)` over every row past the retry ceiling
  so the server can show the true total past 50 (A-517). It also
  carries `oldest_queued_seconds` (from the `MIN(created_at)` the depth query
  was already free to compute) and `delivered_ages`, the histogram
  `markSynced()` fills from each accepted row's age. `drainDeliveredAges()`
  **clears on read**, so this report owns the drain; the pasteable support
  ticket calls `peekDeliveredAges()` instead. Add a second drain anywhere and
  the admin panel silently sees half the deliveries.
- **The reason is canonicalised on the device, not on the server.** A raw
  driver error embeds the failing SQL and its bindings — customer names, phone
  numbers, amounts. The server canonicalises again on storage, but a raw string
  would still be in transit and in any future request log, so `last_error` is
  mapped to a known slug (or `server_error`/`other`) before it leaves. Never
  "send the raw text and let the server clean it up".

Absent is not zero: a store that has never reported renders as "no reports
yet", never as "0 divergence".

#### Sync commands: the server asking this device to do something (2026-10-07)

`sync-engine/sync-commands.ts` applies commands an operator issued from the
admin panel. The constraints are not negotiable:

- **A closed `switch` over a fixed vocabulary** (`retry`, `send_payload`,
  `abandon`) that can only touch `_sync_queue` — never a business table. No
  dynamic dispatch, no `handlers[command.action]` (§8). A compromised admin
  panel must not become a way to destroy store data.
- **`abandon` is allowlisted to `ABANDONABLE_TABLES`** (`feedback`,
  `audit_logs`) on both sides. A `sales` or `stock_movements` row exists only
  on this device, so discarding one permanently loses revenue data or
  falsifies stock. The terminal state for a business table is escalation to a
  human, not discard.
- **Abandoning calls `markConflictSettled()`.** Without it `requeueOrphanedRows()`
  sees an unsynced row with no queue entry and resurrects it on the next run,
  so the command appears to work and then silently undoes itself.
- **Commands are applied *after* the batch transaction commits**, never inside
  it. Applying mid-transaction lets a rollback of an unrelated batch failure
  revive a queue entry the operator already discarded.
- **Results survive a failed delivery.** Outcomes are written to
  `_pending_command_results` (a local table), read *before* the next send, and
  cleared **only after the server acknowledges**. Clearing on send loses the
  outcome whenever the ack is the thing that fails, and the operator is left
  looking at a command that is forever "queued".
- **Eventually consistent, and the UI must say so.** A command applies on the
  device's next sync — which for a store whose plan has sync disabled may be
  never. The admin panel renders a row with a pending command as "queued" with
  no action button, rather than an ordinary Retry the operator fires twice.
- **A push with no changes is a legitimate request** (`exchangeReportsOnly()`
  in `push.ts`; the server validates `changes` as `present|array`, not
  `required`). Two cases need it, and both are the ones this feature exists
  for:
  1. The commonest *successful* outcome **empties the queue** — abandoning or
     retrying the last stuck row — so the outcome has nothing to ride along
     with, and the operator is left looking at a command that is forever
     "queued".
  2. A stuck row is **by definition** one whose retries have backed off, and
     `getPendingSyncItems()` excludes a backed-off row from an auto-sync. So
     the device would send nothing at all, and the `retry` command issued for
     that very row could never reach it.

  The gate is "are there outcomes to deliver, or any rows in `_sync_queue`" —
  read with its own `COUNT(*)`, not from `queueState`, which is `null` until a
  store is active. A device with a genuinely empty queue and nothing to report
  sends no request, so this does not add idle traffic. Three older tests
  asserted "no API call at all" for the backed-off case; they now assert the
  precise property instead — the backed-off row is never *sent*.

#### Pull window rewinds (`sync-engine/pull-window.ts`)

Both reasons a device re-opens a table's pull window — a terminal push
conflict (A-205) and a chronically unresolved stock delta (A-176b) — go
through `rewindPullWindow(table, cause)`. It never deletes the `_sync_state`
row any more, because `pullChanges()` reads a missing or null
`last_synced_at` as "pull this table from timestamp zero" and that state is
unrecoverable once lost: the re-stamp is gated on the table having drained
skip-free, and *any* row with a pending `_sync_queue` entry (bar a
quantity-only `stock_batches` UPDATE since A-271) puts the table in
`skippedTables`. A queue row parked indefinitely — a `forbidden` rejection,
deliberately retried for ever per A-165 — therefore kept the table skipped for
ever, so the window was never re-stamped and every later round re-requested
the whole catalogue. ~38 pages of `products` per round on shared hosting, on a
till with one serialized DB connection, for ever, invisible to the row-count
health check because the counts match (A-218).

So the rewind now:

- stashes the pre-rewind stamp in `_sync_state.rewound_from` and nulls
  `last_synced_at`, rather than dropping the row;
- counts rewinds per table in `_sync_state.rewind_count`, which
  `PULL_PROGRESS.completeWindow` resets to zero — so the budget only ever
  counts *consecutive* rewinds that failed to re-stamp. The ordinary A-205
  case drops the conflicting queue row before rewinding, so the table drains,
  the counter resets, and nothing changes for it;
- after `MAX_PULL_WINDOW_REWINDS` (3) such rewinds, restores `rewound_from`,
  stops rewinding, and `await`s a `logCrash` under `area: "sync-pull-window"`.
  The table goes back to incremental pulls instead of grinding. 3 rather than
  `MAX_NON_IMPROVING_RESYNCS`' 2 only because these are spent per sync round,
  not per day.

**The budget is spent once per table per batch, not once per refused row
(A-273).** `settleFailedChanges()` (`push-response.ts`) keeps a `Set<string>` inside its `response.failed` loop.
This replaces the original per-row intent, which was wrong for a reason worth
writing down: a rewind re-opens the **whole table's** window, so the 2nd
through 50th refusal in a batch asked for nothing the 1st had not already
asked for, while each spent another unit of a budget of three. A 50-row batch
where every row refused therefore exhausted the budget inside that one batch
and `restoreBaseline()` put `last_synced_at` back — **cancelling the full
re-pull the first three had correctly requested**, so the row that genuinely
lost its conflict was never re-offered and the whole A-205 mechanism failed
silently. The budget exists to bound a table that cannot re-stamp its window
across rounds; spending it inside a single round measures batch size instead.
`push-rewinds-once-per-table-per-batch.test.ts` pins it.

**The report is awaited, and says what is true.** It used to be fired
unawaited, so one round's concurrent calls raced past `logCrash`'s own
SELECT-then-INSERT dedup and each wrote its own byte-identical `feedback` row
(~30 observed from one iPhone). It also claimed "this device cannot converge
on its own", which is false — the budget is per round, `completeWindow`
refreshes it on a skip-free drain, and the incremental pull keeps running
throughout. Per-round reporting itself is unchanged and still deliberate
(A-229).

**The restore does not depend on the fault firing again (A-229).**
`restoreExhaustedPullWindows()` runs unconditionally at the top of
`pullChanges()` and puts back the baseline of every table whose
`rewind_count` has reached the budget — **except a table in
`TABLES_NEVER_PULLED`** (`pull-window.ts`, currently `{feedback}`), whose row
is **deleted** instead. A table the server never sends can never drain clean,
so `completeWindow` can never refresh its budget and `RESTORE_SQL` does not
reset `rewind_count`: restoring it would re-report every round for ever. Worse
for `feedback` specifically, each report is itself a crash log — the row that
caused the exhaustion (A-256). Deleting the row is also what heals a device
already stuck in that loop, on its next pull round. Inside `rewindPullWindow()` alone it was
unreachable in exactly the case it exists for: both callers fire only on a live
fault, so a device that rewound two or three times and then stopped hitting the
fault kept `last_synced_at = NULL` for ever — a full re-pull of that table every
round, the A-218 grind the budget was supposed to bound. `stock_batches` is the
realistic victim, because it was routinely in `skippedTables` (any pending
`_sync_queue` row, every sale's included, until A-271 exempted quantity-only
edits) and so never re-stamped.

`rewind_count` is deliberately **not** reset by the restore: it stays at the
budget so further rewinds keep being refused, and only
`PULL_PROGRESS.completeWindow` — a genuine skip-free drain — clears it. The
restore is idempotent (`COALESCE(rewound_from, last_synced_at)` with
`rewound_from` nulled), so a stuck table re-reports once per round rather than
once ever: the old `logCrash` was guarded on `rewound_from`, which the restore
had just nulled, so every later occurrence returned silently. Per-round
reporting is the `health-check.ts` precedent ("still logs every time either
way, tagged givingUp").

Because `_sync_state` now carries state two different writers care about,
**every writer must name the columns it owns**, and the only way to advance a
window from outside `pull.ts` is `stampPullWindowUnlessRewinding()`.
`syncSubscriptionStatus()` stamped its stores window with `INSERT OR REPLACE`,
which deletes the row and re-inserts it, so `rewind_count` and `rewound_from`
reverted to their schema defaults and cancelled a live `stores` rewind
(A-228). That helper also refuses to stamp mid-rewind
(`WHERE rewind_count = 0`): a newer `last_synced_at` means the full re-pull
never happens.

The caller gets `false` when the rewind was refused, and neither call site has
anything better to do with it than carry on — the point is the report. A by-id
re-send endpoint would remove this mechanism entirely; that is the `shortcut:`
on the function, and the condition for deleting it.

#### The boot-time orphan scan (`reconcile-identity.ts`, `DatabaseProvider.tsx`)

`requeueOrphanedRowsOnce(STORE_SCOPED_TABLES)` repairs rows left at
`_synced = 0` with no `_sync_queue` entry, which `pushChanges()` can never see
because it only ever reads the queue. It runs **once per install**, gated on
`STORAGE_KEYS.orphanRequeueMarker`, and it takes no options.

**It is deliberately not re-armed by a crash (A-274).** It used to be:
`DatabaseProvider` passed `force: hadPendingCrashes`, meaning "`localStorage`
holds crashes queued by a previous session", and that is the mechanism behind
the 20,000-row requeue storms — one crash, and the next boot re-pushed the
device's entire already-synced history through the 50-row batcher. Three
reasons it went:

1. It was never a fix for an observed orphan. `git log -S` puts it in
   `931f7acb`, a *performance* commit that was tightening this scan from
   every-boot to once-per-install and hedged.
2. Its premise is backwards. A crash reaching `localStorage` means the SQLite
   write **threw**, so no row was committed and no orphan exists. An orphan
   needs a *partial* write, which `insert()` has made impossible since A-8 by
   wrapping the row, its queue entry and its audit entry in one `transaction()`.
3. `docs/FIXED_BUGS.md` A-160 and A-161 both cite it only as the amplifier that
   turned a few bad rows into permanent re-pushing on a crashy device.

**The producer it was accidentally covering is closed at the source instead.**
`resetDatabase()` clears `_sync_queue` but only `LOCAL_WIPE_TABLES`, whereas
`clearDatabaseForNewStore()` unions in `STORE_SCOPED_TABLES`. Three tables sat
in that gap — `loyalty_tiers`, `loyalty_redemption_options`,
`permission_groups` — so a reset orphaned their rows. They are now in
`LOCAL_WIPE_TABLES`. **The invariant to keep: any wipe that clears
`_sync_queue` must clear every store-scoped table**, or it mints orphans by
construction. `__tests__/local-wipe-leaves-no-orphans.test.ts` enforces it, so
adding a table to `STORE_SCOPED_TABLES` without adding it to the wipe list
fails the suite.

#### Expected sync noise (`lib/utils/error-logger.ts`)

One source of truth, **two exported checks**, because two kinds of consumer
read it and they must not agree (A-273):

- `isExpectedPlanRestriction` — the plan restrictions only
  (`SYNC_THROTTLED`, `SYNC_DISABLED`, `STORE_LIMIT_EXCEEDED`, plus message
  substrings for call sites that only have the string by the time they see
  it). These are the server telling this device to slow down or upgrade.
- `isExpectedSyncNoise` — that set **plus** the transient conditions: the
  read-only-tab message thrown by `core.ts`'s `assertWritable()`, genuine
  network failures (`Failed to fetch`, `Load failed`) and `Unauthenticated`
  (an unlinked or expired cloud account — an expected outcome, not a fault;
  `sync-indicator.tsx` still shows the cashier "re-link in settings" because
  it reads the *plan* list, not this one). It is defined as
  `isExpectedPlanRestriction(error) || transient`, so the plan list cannot
  drift between the two.

It was a single `isExpectedSyncRestriction` while it held only the first
group. The name went when the content did; the **split** exists because the
first cut of the widening had every consumer on one list, and that made an
unreachable server read as "online".

Which consumer reads which, and why:

| Consumer | Check | Why |
|---|---|---|
| `logCrash()` | noise | Early-returns before Sentry, the server report and the `feedback` row. A device that is merely offline, or a tab that lost the writer election, is not a bug. |
| `recordSyncFailure()` (`base-helpers.ts`) | noise | Skips both report paths, including `reportStuckCrashLog()`, which calls `Sentry.captureException` directly and so bypasses `logCrash`'s own filter. |
| `push.ts` batch catch | noise | **Aborts the run and rethrows** instead of recording per-item backoff. This is a whole-run condition, not a per-item fault: nothing in the batch could have succeeded, so inflating every item's `retry_count`/`next_retry_at` would report a healthy queue as stuck and delay it once connectivity returns. The rethrow still reaches `sync()`, so the user-visible signal is preserved — this suppresses *retry bookkeeping*, not the report. |
| `sync-indicator.tsx` | **plan restriction** | The only consumer that suppresses a user-visible error state, so it stays narrow. A cashier shown "online" while nothing reaches the server is the silent divergence this batch exists to prevent, and a POS till is the one place that costs real money. A network failure surfaces as "Sync Error" again, pinned by `sync-indicator-surfaces-unreachable-server.test.ts`. |

The rule for anything added later: a pattern goes on the transient list if it
means "do not report this", and on the plan list only if it also means "do not
tell the user anything is wrong".

`error-logger.ts`'s `_synced = 0` feedback dedup is deliberately **not** gated
on either predicate: widening it there would introduce an UPDATE path for a
table the client never pulls.

#### Pull details (`sync-engine/pull.ts`)

`pull.ts` owns the page loop and cursor/window stamping; applying one pulled
record (UPDATE/INSERT, batch touches, deferred deltas) lives in
`pull-apply.ts`, and the end-of-round deferred-delta drain and skip reporting
in `pull-round-end.ts`.

- **`MAX_PULL_PAGES` (1000) is a safety bound, not a correctness ceiling.**
  It only stops one `sync()` running forever if the server ever reports
  `has_more` indefinitely; every committed page persists its own keyset
  position, so a round that stops there resumes.
- **Paging within a round.** The server caps each response at 500
  rows/table and reports `has_more` per table; `last_synced` stays fixed for
  the whole round (it is the delta-window boundary) while the round walks
  that filtered, deterministically-ordered `(updated_at, id)` set. Before
  this, only page 1 was ever fetched and the cursor was stamped to `now()`
  regardless, permanently losing every row past the 500th changed row in a
  table (`docs/KNOWN_BUGS.md`). The legacy `page_offset` is still sent
  alongside `page_cursor` so client and server can deploy independently;
  offset paging alone was never immune to concurrent writes shifting
  offsets mid-round, which was an accepted trade-off because a row missed
  that way still has `updated_at >= ` this round's start and is caught by
  the next delta pull.
- **A drained table is stamped with the round's FIRST page timestamp, never
  the page that happened to drain it (A-282).** `roundTimestamp` is captured
  from page 1 and used for every `completeWindow` in that round, including the
  deferred-movement one. A later page's `server_timestamp` covers time the
  earlier pages never queried: the keyset orders by `(updated_at, id)` while
  the server's filter also admits `_synced_at`, so a row that enters the window
  mid-round with an older `updated_at` than the cursor already passed sorts
  behind it and is never seen that round. Stamping the last page's instant
  moved the watermark past it anyway. The server also lags `server_timestamp`
  by 10s for the same class of gap — see `laravel-server/AGENTS.md`, "The pull
  watermark lags", before changing either half.
- **`categories`/`suppliers` (`DUPLICATE_NAME_TABLES`) are never given a
  cursor.** The server treats a table missing from `last_synced` as "return
  everything", and duplicate-name reconciliation can only fix a collision if
  the pre-existing row it collided with is present in the response — a delta
  pull would never re-surface a long-unchanged row like "DRUGS", hiding the
  collision from every future sync. These are small collections, so a full
  fetch costs nothing. A row whose `last_synced_at` is still NULL (mid-window
  progress recorded before any window was drained) is also left out, or an
  interrupted first-ever sync would stop looking like one and lose the setup
  escape hatch.
- **Skips hold the window cursor back, never the page cursor.** A record
  with a pending `_sync_queue` entry is left alone (the next push resolves
  it by version), **except a `stock_batches` row whose every pending entry is
  a quantity-only UPDATE** (keys within `QUANTITY_ONLY_BATCH_KEYS`: `id`,
  `quantity`, `updated_at`, `_version`, `_synced`). Every sale queues one of
  those, and the pull drops `quantity` anyway, so the shield protected
  nothing and kept another device's cost off a busy till (A-271); a
  `store_id` claim, a cost edit or an INSERT still shields. A record that
  hit a UNIQUE collision was not applied. In
  both cases the per-table window cursor must not advance past it, or the
  server never re-offers it and the local row is stuck on stale data
  forever. Re-fetching and re-applying an already-applied page is a harmless
  no-op. The *page* cursor always advances, or the round would re-ask for
  the same page and never terminate.
- **A table this device's local schema doesn't have yet is skipped for the
  round, not allowed to throw.** Every table in a pull page shares one
  transaction, so one missing table (it predates the migration that added
  it — e.g. a restored backup, before `restoreDatabase()` re-ran migrations)
  would otherwise roll back `stores`/`users` along with it — the exact
  mechanism that turned a schema-drifted device's first sync into "no staff
  accounts were found". Nothing is persisted for the skipped table; a later
  round re-offers the same window once the table exists, and the in-memory
  page position still advances so the round terminates.
- **UNIQUE collisions give up after `MAX_UNIQUE_SKIP_RETRIES` (5).** Unlike
  a pending-local-edit skip, a UNIQUE collision (e.g. two accounts each
  created a user with the same email) is not self-resolving, and blocking
  the table's cursor on it forever would stall every other record in that
  table. Counts are kept per record in `localStorage`
  (`STORAGE_KEYS.syncUniqueSkipCounts`); a failed write there just resets the
  count, which only makes the behaviour more conservative. The record stays
  in `skippedRecords`/`logCrash` either way, so the loss is visible, not
  silent. Those reports are collected and emitted *after* the transaction
  commits, because `logCrash()` writes to SQLite and would otherwise nest a
  write transaction inside the pull's own.
- **`stock_batches.quantity` is never trusted from a pulled snapshot**,
  mirroring the server's rule for pushed payloads. The pulled value is only
  as current as the movements the server had processed at pull time, so
  writing it clobbers real local state — reproduced as a pull racing a push
  leaving ~500 batches permanently forked into duplicates, because a zeroed
  batch becomes invisible to the "does one already exist" check. Quantity is
  rebuilt from the movements this device holds instead — see the definition
  below.
- **`stock_batches.quantity` is a cache of `MAX(0, Σ its non-deleted
  movements)`, rebuilt whenever that log changes.** One definition, one place:
  `resolveBatchQuantity()` in `lib/db/batch-quantity.ts`. Stage 1 of
  `docs/superpowers/specs/2026-10-10-derived-stock-quantity-design.md`; it
  replaced per-replica incremental deltas, which were order-dependent and so
  drifted permanently whenever two devices applied the same movements in a
  different order (A-197, A-176, A-148's whole class of incidents). The three
  properties worth knowing: the sum is **order-independent**, applying it twice
  is applying it once (**idempotent**), and a movement that arrives late
  contributes the moment the batch is next rebuilt (**loss-tolerant** — nothing
  has to be remembered in the meantime, so nothing can be forgotten).
  - **The one floor is over the sum, not per movement.** `+80, −100, +20` is
    `0`, not the `20` a per-movement floor used to leave: an oversell's deficit
    would be carried forward, so since A-265 a sale never lets it form.
  - **An oversell writes two rows (A-265).** When `writeSaleItemStock()`
    deducts more from a batch than it holds, it writes the sale row as before
    (still tagged "oversold" in its `reason`, so old bundles' alerts keep
    working) and then an inbound `adjustment` of `+N` against the same batch
    for the units the ledger did not hold: `reference_type =
    OVERSELL_REFERENCE_TYPE` (`"oversell"`), `reference_id` the sale,
    `OVERSELL_COMPENSATION_REASON`, the sale's cost and `correlationId`. The
    log therefore never sums below zero, a later count is an ordinary
    `counted − system`, and a Stage-0 server lands on the same figure when
    both rows arrive in one push. It is inbound, never `shrinkage`: an
    oversell means receipts went unrecorded, and a negative row would double
    the deficit and read as a loss.
  - **Only on a device whose movement log is complete**
    (`movementLogIsComplete()`). N is judged against this device's copy of
    the log, but the row joins the shared one: a till that has not pulled
    another till's count on the same batch would book units that count
    already holds, as phantom stock on every replica. Such a sale leaves the
    deficit, as before, for the server backfill. The gate cannot see an
    inbound another till wrote since this device's last completed pull, a
    window that grows for as long as the device is offline; the next count
    corrects it. A device that has never completed a pull, or is mid-page,
    never compensates; its deficits stay on screen with the count warning and
    go to the backfill once pushed.
  - **Readers:** the Stock Adjustments ledger lists it as "Oversell"
    (`adjustmentSourceLabel()`); product history and the movement list still
    label it a plain adjustment, its reason naming the oversell;
    `getStockLossTotal()` never matches it (its reason is no loss label);
    `getStockMoM()` counts it as value added, because the stock was there; the
    dashboard's recent-activity feed leaves it out, as it does the sale it
    belongs to. A return now restores the full quantity the sale took, since
    the compensation says those units existed.
  - **A legacy carve-out batch can be oversold too**: the partial-shortfall
    fallback deducts past its stored figure, and the compensation covers only
    the part past zero. Deficits already in the log, those written by older
    bundles or a device behind on its log, and a decayed carve-out's unlogged
    opening stock are what the server's `stock:compensate-oversells`
    backfills. Design:
    `docs/superpowers/specs/2026-10-14-oversell-compensating-movement-design.md`.
  - **`getBatchDeficits()` (`lib/db/batch-quantity.ts`) is the one place a
    shortfall is measured**, and it reports exactly the set
    `resolveBatchQuantity()` would rebuild to 0: a non-deleted, active batch in
    the active store whose log sums below zero, **excluding a carve-out batch** —
    its sales also sum below zero, but those units were on the shelf and merely
    unlogged, so nothing is owed there. `getOversoldAlerts()` is a per-product
    projection of it and keeps the shape the dashboard and the stock-batch
    alerts read; it no longer matches `reason LIKE '%oversold%'` inside a 30-day
    window (A-212). **Both readers — the dashboard alert and the count screen —
    are gated on `movementLogIsComplete()`; the query itself is not.** A device
    that is behind can read a deficit that a movement it has not pulled yet
    would explain, so asserting one is the same mistake the count-freshness
    warning exists to prevent (A-211). Measuring is not asserting: keep the gate
    at the reader, so a support session can still see the real figure.
    **Condition to revisit if an offline-only tier ever ships:** the gate is
    `last_synced_at` set and no `server_cursor`, so a store that never pulls
    never satisfies it and both the alert and the count-screen notice stay dark
    for ever. Every plan in `config/plans.php` has `cloud_sync => true` today,
    which is the only reason this is a note rather than a defect.
  - **Who rebuilds.** All ten local writers of a `stock_movements` row go
    through `base-helpers.ts`'s `insert()`/`softDelete()`, which rebuild the
    named batch inside the caller's transaction, after the row — so a future
    caller cannot forget. The pull collects every batch its page touched and
    rebuilds each one once at the end of that page's transaction. Callers must
    **not** pre-write `quantity` themselves; a pre-write is double-counted for
    a carve-out batch (below), which is why `deductFromBatch()` tracks what it
    has taken in a local `liveQuantity` map instead. That includes a batch
    created together with its first inbound movement: it is inserted at `0`,
    for the provenance reason above.
  - **Two writes would still slip past both hooks:** an
    `update("stock_movements", …)` that changes `quantity` or `_deleted`, and
    `remove("stock_movements")`. Nothing does either today —
    `stock-transfers.ts` only updates a movement's `status` — and a movement is
    an append-only log entry, which is why. If you add one, rebuild the batch.
  - **The A-148 carve-out.** A batch holding more than its inbound movements
    account for carries stock that was never logged, so rebuilding it would
    write that stock off. Those batches are patched by the delta exactly as
    before, and the test is `stored > total inbound` (A-215's form), never "has
    no inbound movements" — one adjustment logged against a legacy batch must
    not take it out of the carve-out. Closed and shrinking: imports have
    written a movement per batch since `a36b00e7`.
  - **The test is taken against the log as it stood *before* the change**
    (`BatchLogChange` carries the change's own `delta` and `inbound`, and the
    inbound is subtracted back off). Judging it afterwards lets `inbound` grow
    by the very movement in hand and overtake a `stored` that sales have worn
    down, so a legacy batch sold from 100 to 5 and then found to hold 10 more
    rebuilt to **0** instead of 15 — a silent write-off of real stock, caught
    in review before it shipped.
  - **The pull's UPDATE branch is a fourth change shape, and it is honest only
    because nothing uses it.** It touches with `{0, 0}`, which is right for the
    columns a pulled UPDATE actually changes today — none of them is a
    movement's `quantity` or `_deleted`. `StockMovement` has no `SoftDeletes`
    server-side, so the server never emits `_deleted: 1` for a movement — but
    it does **not** ignore a pushed movement delete, as this line used to
    claim: `push()`'s DELETE branch would **hard-delete** the row, destroying
    the log entry a batch's quantity is derived from. Nothing queues one today,
    and `StockMovement` was deliberately left out of A-281 for the reason in
    the next bullet; the hard delete is filed as `docs/KNOWN_BUGS.md` A-283.
    No client code updates or removes a movement row beyond its `status`.
    **If movements ever become soft-deletable, that touch
    must carry `{-q, -max(0,q)}`**, or a voided *receipt* leaves its units on
    the shelf for ever: `inboundBefore` reads 0, the batch classifies as a
    carve-out and keeps its stored figure. A voided sale happens to come out
    right either way, which is what makes this easy to miss.
  - **Every caller must describe its change honestly, and one of them cannot.**
    The deferred-delta drain settles rows whose movements were written to the
    log pages earlier, so it passes `{delta: 0, inbound: 0}`: claiming their
    inbound would subtract it off a log that already holds it, read the batch
    as a carve-out and add the delta a second time (7 became 14, caught by
    `pull-deferred-stock-delta-survives-failed-round.test.ts`). The rule is
    that `BatchLogChange` describes what *this* write did to the log, never
    what a row happens to say.
  - **Provenance cannot be inferred from the numbers, so a batch is created
    empty.** A legacy batch holding 100 unlogged units that is then found to
    hold 100 more is byte-identical to a receipt batch created at 100 with its
    own `+100` movement: same `stored`, same log, different right answer. A
    value-based "already correct, nothing to write" short-circuit was tried and
    silently dropped the adjustment — 100 stayed 100 where the shelf held 200.
    So procurement receiving, product import and a transfer's destination all
    `insert` the batch with `quantity: 0` and let its first movement fill it;
    the server forces `quantity = 0` on accept anyway, and the pull strips it,
    so nothing downstream notices. The cost is one extra `_sync_queue` and
    `audit_logs` row per created batch — a bulk import pays ~2,500 of each.
    Folding that `update()` into the batch's still-pending `INSERT` queue row
    would recover it, but `collapsibleUpdate()` deliberately refuses to merge
    into a pending `INSERT` and widening it is push-engine surgery, not part of
    this.
  - **The hole that is left, and it is Stage 4's to close.** The carve-out test
    reduces to **`unlogged residue > cumulative outbound`** (the inbound
    cancels: `stored = U + Σlog`, and `stored > inbound` is `U > outbound`), so
    a legacy batch leaves it the moment its outbound total overtakes the
    residue — **with stock still on the shelf**, if the batch has had a logged
    delivery since. Do not restate this as "once `stored` reaches 0"; that is
    true only for a batch with no logged inbound at all, and it has been written
    down wrongly twice. Past that crossing nothing on the device distinguishes
    "sold the unlogged opening stock" from "an ordinary empty batch": both read
    `stored 0`, and the log's negative sum is the same shape as an oversell. A
    return or a restock against such a batch therefore rebuilds from the log
    and the unlogged units do not come back. Recorded as `docs/KNOWN_BUGS.md`
    A-264; `opening_quantity` is the only fix, because the residue has to be
    written down somewhere. **Measured against production on 2026-10-14 and the
    exposure is zero** — no batch on any live store holds stock its inbound
    movements cannot account for — so this is a boundary to know about, not a
    live defect.
  - **`replayMovements()` in `sync-engine/stock-integrity.ts` is now an alias
    of `onHandFromLog()`**, so the fold, the auto-heal and the write path cannot
    drift apart. The ordering rules this section used to impose (`ORDER BY
    rowid`, never `created_at`) are gone with the path dependence they
    protected.
- **Deferred movement deltas** (`sync-engine/deferred-stock-deltas.ts`) —
  **demoted, and due for deletion in the spec's Stage 3.** Batches and
  movements paginate independently, so a movement can arrive before the batch
  it references. The delta it carries no longer matters (the rebuild reads the
  whole log whenever the batch turns up), but the *absence* still does: a batch
  that never arrives means an incomplete catalogue, and `_pending_stock_deltas`
  is what keeps that visible — it counts attempts, reports to Sentry past
  `REPORT_AFTER_ATTEMPTS`, and reopens the `stock_batches` pull window (A-176).
  The drain now rebuilds the batch from its log rather than adding the stored
  delta, so it is idempotent and the mid-round ordering hack it needed (A-197)
  is no longer load-bearing. Both are kept until Stage 3 retires the table.
  A-54 is why the row is written inside the page's own transaction, and that
  still holds.
  A deferral whose
  movement has since been soft-deleted is discarded rather than applied
  (matching the insert path's `!_deleted` gate); a deferral whose batch
  still does not exist is **kept and retried**, never dropped, and reported
  via `logCrash` once it has waited `REPORT_AFTER_ATTEMPTS` rounds — only a
  batch arriving can settle it, and dropping it would be the silent loss all
  over again. **At that same threshold the pull also rewinds
  `stock_batches`' window**, so the
  server re-offers a batch whose `updated_at` has fallen behind the cursor
  (A-176). That is the only thing that makes a cursor-stranded batch arrive
  without an operator running Force Full Resync, it is rate-limited by the
  same reporting threshold (so roughly one re-pull per ten rounds, not per
  round), and it is scoped to the one table that can settle the delta — and, since A-218, it spends from
  the same per-table rewind budget as the push side (see below).
  **Only the round's own store counts (A-434).** The table is device-wide but
  pull windows are per store (A-249), and a round sends one `X-Store-Id`, so
  a deferral whose movement belongs to another store (a sibling branch the
  device pulled once, then switched away from) cannot be settled by this
  round. Such a row is still settled if its batch is already on the device,
  but its attempts are not counted, it is not reported, and it does not
  rewind the active store's `stock_batches` window; it counts again when that
  store is next the active one. A movement with no `store_id`, and a round
  with no store (`''`, header-less, all owned stores), count as in scope.
  `stock_movements`' cursor stamps (both the window stamp and
  the mid-window position) are still held back and committed in the same
  transaction as the drain. Within a page, `stock_batches` is sorted first
  explicitly — the server's table order happens to match today, but that is
  incidental, not a contract.
  `_pending_stock_deltas` is local bookkeeping: it is never pushed (nothing
  writes it through the `insert()`/`update()` helpers, so it never reaches
  `_sync_queue`), has no MySQL counterpart, and is not in
  `STORE_SCOPED_TABLES`, so `npm run test:schema` ignores it. It **is** in
  `LOCAL_WIPE_TABLES`, so a `resetDatabase()` cannot leave a delta behind to
  be applied against a freshly re-pulled batch.
- **Don't add a pending-delta guard to reconciliation (A-173).** One was
  added and removed. A delta is pending only while its batch row is *absent
  locally*, an absent batch is not in the payload `reconcileStockQuantities()`
  sends, and the server only applies what it receives — so a pending delta
  cannot cause an understated write, and a guard on it refuses repairs while
  protecting nothing. The forced push+pull remains the real safeguard.
  **This has now been reinstated once by accident** (during the stock-integrity
  phase 1 work, whose own spec called for it) and was caught only by
  `__tests__/reconcile-proceeds-with-pending-deltas.test.ts`. Do not re-add it.
  A *divergence* interlock was proposed as the correct alternative (a diverged
  batch is present locally, so it is in the payload) — it was also withdrawn
  before merge; see the stock-integrity entry below.
- **An unresolvable delta is re-reported, not reported once.** The report
  fires at 10 attempts and then every 25. A condition that never resolves
  must not go quiet: silence after one report is indistinguishable from the
  problem having fixed itself, and that is precisely how per-device stock
  divergence stayed invisible.
- **`DEVICE_LOCAL_PULL_COLUMNS`.** Columns each device owns privately:
  written locally, never pushed, so the server's copy is meaningless and
  must never be written back. Today that is `stores.last_monotonic_time`,
  the anchor for the offline clock-tamper guard
  (`lib/licensing/licensing-manager.ts` refuses a local time earlier than
  the last recorded action). Only `updateStoreMonotonicTime()` writes it, as
  a raw `execute` that never reaches `_sync_queue`, so the server's column is
  permanently NULL and writing that NULL back disarmed the guard after every
  sync round. Were the column ever pushed (`window.forceSyncAllData` queues
  whole `stores` rows), a device with a fast clock would propagate a future
  timestamp and lock every other device of the store out.
- **JSON-cast server attributes** (e.g. `permission_groups.permissions`)
  arrive as real JS arrays/objects and are `JSON.stringify`d before binding:
  sql.js turns an array into an object of numeric keys, producing a value no
  later `JSON.parse()` can read back. This matches how every local write of
  a JSON-shaped column already stores it.
- Updates set only the columns the server returned, preserving local-only
  columns (`is_initialized`, `theme`, `license_token`).
- **A table missing from `changes` is never stamped, and the server relies
  on it (A-254).** A window is completed only inside the loop over the
  response's own tables. When `X-Store-Id` names a store outside the caller's
  scope, the server serves only `stores` and `payment_accounts` and sets
  `refused_store_id`; if that is this run's store, `pull.ts` clears every
  other window under it (`forgetWithheldPullWindows()`), so access regained
  later starts from a full pull. Stamping every requested table at the end of
  a round would silently undo this. Pinned by
  `pull-refused-store-stamps-only-served-tables.test.ts`.
- **A refused round is a failed sync, never "synced" (A-323).** `pull.ts`
  returns the refusal (`readStoreRefusal()` in `store-refusal.ts`) with the
  live stores the same response served, i.e. the ones this account can still
  reach, and whether the refused store came back as a tombstone. `sync()`
  then returns `success: false` with `STORE_REFUSED_MESSAGE` and the refusal,
  does not set the last-sync time, and the recorded outcome's reason is
  `store_refused`. Settings > Data's Sync and Force full resync wrap their
  `toast.promise` in `failUnlessSucceeded()`, because `sync()` resolves on
  failure and sonner would otherwise show "Sync complete".
- **A fixed-store staff till is moved by sign-in, so the move has to reach the
  local `users` row first.** Sign-in (`performLogin()`) builds the user from
  the local row, and a refused round never serves `users` (serving the
  caller's own row would stamp a partial `users` window under the refused
  store's key, the A-254 trap). So on a refusal `adoptReassignedStore()` asks
  `/user`; if it is the signed-in user, their local row still names the
  refused store, and the server now has them at a store this round offered,
  it rewrites the local `store_id` with a raw `execute`, never queued (the
  server, not the device, decides a user's store). The result carries it
  as `refusal.reassignedStore`. `/user` answers for the token's account,
  which on a device linked by the owner is not the staff member, so then
  nothing changes.
- **The remedy** (`storeRefusalRemedy()`), toasted once per refused store
  across every mounted indicator (module scope in
  `useStoreRefusalAnnouncer()`), or on every manual sync:
  - no store left: ask for access back;
  - fixed-store staff: sign out and in again to move to the store
    `adoptReassignedStore()` found, else ask the owner which store to use;
  - the refused store was deleted: point at the store menu, because
    `store-context.tsx` has already fallen back to the first local store;
  - several stores: point at the store menu;
  - one store: a "Switch to …" action calling `switchStore()`.
  Apart from that deleted-store fallback, nothing switches on its own: the
  device may hold unpushed changes for the refused store, and moving the till
  is the user's call.
- **Legacy products are attributed by evidence (A-248 part c).** At the start
  of every push on a device holding more than one store,
  `attributeStorelessProductsFromEvidence()` gives a store-less product the
  one store its own `stock_batches` and `stock_movements` all name, both
  locally and in its pending INSERT payload, in one transaction. Only products
  with a pending INSERT are touched, so the local row never diverges from
  what the device pushes. Evidence naming two stores, or none, leaves it
  alone. It runs before the push's fingerprints, exits at once when no such
  product exists, and never fails a push. The server makes
  the same call from the stock it receives, so this is the head start, not the
  only line. Pinned by `legacy-product-attribution.test.ts`.
- **Duplicate-name reconciliation:** a local row absent from the response
  but name-matching a server row has its references remapped to the server's
  id and is then hard-deleted (A-293) rather than left as a local tombstone.
  - **A `NULL`-store local row is never folded on a device holding more than
    one store (A-303).** It cannot be attributed to either store, so a fold
    would repoint both stores' products. An ordinary pull never offers one a
    match anyway (the lookup is keyed `store_id|name` and a tenant-scoped page
    has no `NULL`-store rows), but a **super_admin's pull is unscoped** and
    does. Single-store devices still fold: that is the legacy case the fold
    exists for. Pinned by `duplicate-name-reconciliation.test.ts`. The same
    rule decides whether `update()`/`softDelete()` claim a `NULL`-store row
    for the active store (A-248); both read it from
    `lib/db/device-stores.ts`'s `deviceHoldsSeveralStores()`, so they cannot
    drift. `backfillStoreIdOnLegacyRows()` applies it through the migration
    adapter, which cannot use that helper.
  - **The push-side `id_map` remap of a `NULL`-store row is deliberately
    unscoped.** The server has already merged the row, so the mapping must be
    honoured; `remapForeignKey(…, null)` repoints every store's references and
    requeues them. That heals on ingest: the server's
    `CrossStoreReferenceGuard` re-owns store B's references onto store B's
    same-named row, for categories (A-302) and, since A-321, for suppliers on
    `purchase_orders`, `supplier_payments` and `stock_batches`. Scoping the
    remap to the push's store would leave them on an id that exists nowhere.
    Pinned by `push-id-map-reconciliation.test.ts`.
- **`onCriticalTablesReady` / `SETUP_CRITICAL_TABLES` (`stores`, `users`).**
  Fires once, the first time those tables have fully drained this round, so
  a caller mid-first-sync (`startSyncProcess` in `app/setup/use-onboarding-sync.ts`) can let
  the user log in and reach the dashboard while the same call keeps pulling
  everything else — it decides only *when* the callback fires, never what is
  fetched. It is checked after each page's transaction commits, and fired
  from `finally` so a thrown pull cannot leave a future caller awaiting it
  forever.

#### `sync()` and friends (`sync-engine/index.ts`)

- **Guards, in order, all centralized here so no call site can bypass
  them:** the in-progress mutex (returns `SYNC_IN_PROGRESS_ERROR`, which
  callers must treat as a no-op, not a failure); impersonation (a superadmin
  handed into a store's app is read-only support visibility — syncing would
  push writes and pull-overwrite state under ambiguous attribution, bypassing
  the owner's own auto-sync settings and audit trail); a read-only tab
  (caught before `assertWritable()` throws mid-sync); a missing auth token;
  and `navigator.onLine`. The offline check is centralized because a couple
  of call sites (e.g. the store-switch handler) did not check: an offline
  attempt gives every queued item a "Failed to fetch", burning the 5-attempt
  backoff (~15 minutes) and firing a "stuck sync" crash report when nothing
  is broken.
- **Identity and cache notes (moved from inline comments).** `forceFullResync()`
  clears pull cursors only for the store being resynced; the other store's
  windows must survive an escape hatch pulled for this one (A-305). The
  `onCriticalTablesReady` callback is setup-only: it fires once the store/user
  identity is pulled, with whether the pull succeeded (see `pullChanges`). The
  React Query invalidation after a sync matches on `meta.tables` like
  `base-helpers.ts`; untagged queries always invalidate, so it is safe
  pre-migration. `forceFullResync()` also calls `resetNafdacCatalogWatermark()`.
- **`runId`** is minted once per `sync()` (`newSyncRunId()`, which falls back
  off `crypto.randomUUID` since it is unavailable on insecure origins and
  some older webviews — only per-device uniqueness within a short window
  matters) and threaded through every push batch and pull page.
- **`failedBatches > 0` makes `sync()` report failure**, even though the
  individual batches were swallowed so one bad batch cannot block the rest —
  otherwise the indicator toasted "Sync completed successfully" when nothing
  pushed. Ordinary per-item rejections do not fail the sync.
- On failure, the first 20 entries of `getSyncQueueBreakdown()` are attached
  to the crash report under `area: sync-run`. Not user-facing: it lets a
  support session tell a one-off bulk-import backlog from "stuck on the same
  handful of records every time" without device access.
- **`forceFullResync()` / `window.__forceFullResync`.** Escape hatch for a
  device whose pull cursor drifted ahead of rows it never received (a
  mid-round crash stamping `_sync_state` past content a later page never
  applied): every future delta pull silently skips that content forever, with
  no error. Clearing `_sync_state` touches neither local data nor the
  outbound queue; pull treats a table missing from `last_synced` as "return
  everything", so the next pull re-fetches in full. Exposed on `window`
  unconditionally as a support tool and deliberately not wired to any UI — a
  full re-pull of a large catalog is not free on a slow connection.
- **`syncSubscriptionStatus()`** passes `last_synced: { stores: "" }` so the
  server returns the full current store record regardless of delta
  timestamps, and `isSetup = true` to bypass the backend's free-tier sync
  block. It writes only `SUBSCRIPTION_FIELDS` so local-only columns are not
  clobbered, and invalidates `["storeProfile"]`/`["allStores"]` as
  prefix-only keys so every store/user-scoped variant matches.

#### Sync status and Sync activity (2026-12-23, design `refs/UI-UX-focused-redesigns/DumosRx-sync-activity/`)

One shared summary drives every sync surface: `lib/hooks/use-sync-summary.ts`
(aggregate queries only, `readSyncSummary()` in `lib/db/queries/sync-activity.ts`,
refetched on `addSyncQueueChangeListener` at most once per 250ms and on the
`_sync_queue` tag `refreshPendingCount()` invalidates; no polling of the
database) plus `lib/utils/sync-headline.ts` (`deriveSyncHeadline`, first
match wins: sign in / link, N things need you, waiting for internet, sending
x of y, can't reach DumosRx, next sync at / N waiting, up to date). Ages and
countdowns tick from one shared clock, `use-shared-now.ts`, paused while the
page is hidden.

- **Plan refusals** (SyncGate `SYNC_DISABLED` / `STORE_LIMIT_EXCEEDED` /
  `SYNC_THROTTLED`): the whole request is refused, the queue rows are never
  marked, and `sync()` keeps the server's `code` on `SyncResult.code`.
  `recordSyncOutcome` maps the code (falling back to the SyncGate message) to
  `sync_disabled` / `store_limit_exceeded` / `throttled`, never `other`, so a
  plan without cloud sync is not "can't reach DumosRx". `deriveSyncHeadline`
  shows `sync_disabled` / `store_limit_exceeded` right after sign in as a grey
  `disabled` headline ("Cloud sync isn't included in your plan" / "This store
  is over your plan's store limit", badge "Sync off", no stuck cards). With
  `manage_billing` it carries `fix: "billing"` (Open Billing in the Data &
  sync header); without it the sentence asks the owner to upgrade. Throttle
  stays the calm scheduled/waiting state. The indicator's manual-sync error
  status ignores plan restrictions (`isExpectedPlanRestriction`) so it never
  forces "unreachable"; background refusals stay quiet as before. Data &
  sync hides its amber "plan doesn't include cloud backups" note once the
  headline says it (`summary.planRefusal`), keeping only the "available on
  the X plan" line. A row whose `last_error` is `sync_disabled` (no server
  path sends it per row; plan meaning only) is a "Cloud sync isn't included
  in your plan" card with the Billing fix; billing cards show "Ask the owner
  to upgrade the plan." to anyone without `manage_billing`.
- **Counting:** `VISIBLE_CHANGE_SQL` (`sync-activity-sql.ts`) counts one row
  per thing a person did: `audit_logs`, crash reports, and the `sale_items` /
  `sale_services` / `sale_item_batches` / sale `stock_movements` / sale
  stock-batch updates of a queued sale are counted with the sale. The
  batch rule resolves the sale-touched batches once, from the queued
  `stock_movements` rows by primary key (an uncorrelated `IN`), never by
  scanning a batch's movement history: that history walk cost 46 ms to
  800 ms per refresh on a 100k-sale store; now under 2 ms (EXPLAIN QUERY
  PLAN pinned in `sync-activity-queries.test.ts`). Activity-log-only writes
  do not trigger a refresh (`isCountedQueueChange`). The pill's
  old `getSyncQueueCount()` is unchanged for the logout warning.
- **States** (`lib/utils/sync-activity.ts`, `sync-failure.ts`): sending,
  waiting, retrying, stuck. Only the failure reason makes a change stuck
  (`classifyFailure`): integrity-constraint refusals, `forbidden`,
  `unsupported_operation`, `schema_mismatch`, `store_limit_exceeded`,
  `sync_disabled`, an ended session, or an unknown reason once the automatic
  attempts run out. Network, timeouts, 429 and other 5xx are retrying. Stuck
  changes are grouped into one card per cause + table + operation
  (`buildStuckCards`); an ended session is one card whatever it holds.
  "Held back" is not shown: a refused row does not block the others in a push.
- **Reason codes** live in `lib/db/sync-engine/sync-reasons.ts` (pure, so
  the indicator does not import the database layer): `KNOWN_REASONS` mirrors
  the server's canonical list and `canonicaliseReason()` never passes a raw
  driver error on (it embeds the failing SQL and its bindings, i.e. customer
  names and amounts), collapsing it to `server_error` or `other`.
  `STUCK_AFTER_ATTEMPTS` matches `SYNC_FAILURE_REPORT_THRESHOLD` in
  `sync-queue.ts`. Labels are present tense in the list ("Deleted stock
  batch", "New customer", "Edited product") and show today's clock time or an
  age for older changes, with the exact time only in Details.
- **Parking:** `recordSyncFailure()` sets `next_retry_at` to
  `PARKED_RETRY_AT` for a permanent refusal (`isPermanentRefusal`), so
  automatic sync stops resending it; a new UPDATE/DELETE of the record
  unparks it in `addToSyncQueue()`, and a manual Sync now still sends
  everything (`ignoreBackoff`). Only integrity-constraint and
  `unsupported_operation` refusals park. `forbidden` keeps its backoff because
  an owner session can accept it (A-165), and a 1452 child row (its parent not
  in the cloud yet) is retrying until the automatic attempts run out.
- **Data & sync** (`components/settings/data-settings.tsx`): the status card
  is `sync-activity/sync-status-header.tsx` (headline, Sync now, last sent /
  last received, progress bar, offline browser-data warning), then Needs you
  (`needs-you-section.tsx`, `stuck-card.tsx`: one fix button or Send to
  support, which sends the existing diagnostics report and only says "Report
  sent" once the server took it; Details with names, reason code and Copy for
  support; a successful send is remembered per card in `dumos_sync_reports_sent` with a
  fingerprint of the stuck set (`stuckCardFingerprint`), so the card shows
  "Report sent <time>" with a secondary Send again, held for 60s after each
  send; a changed stuck set asks again, and a failed or offline send stores
  nothing), then On the way (`on-the-way-section.tsx`): rows load only while
  the page is open (`use-sync-activity.ts`), over 10 changes collapse into
  one row per type from `COUNT`/`SUM` queries, opening 50 at a time, and
  Just synced lists the last 20 delivered this session
  (`readRecentDeliveries()` in `delivery-age.ts`, memory only).
- **Badge** (`components/dashboard/sync-badge.tsx`, `SyncIndicator
  variant="badge"`, which never runs the auto-sync daemon): one per page, in
  every header (2026-12-29, DEC-041). The checkout header, the dashboard
  header on desktop (before the assistant, and the page actions) and on phones
  (beside the greeting or page title), and the settings header
  (`settings-header.tsx`), since settings pages have no dashboard header or
  sidebar. Desktop and phone placements are switched with `useMediaQuery`,
  never both mounted. Popover on desktop, bottom sheet on phones; "See what's
  stuck" for `backup_restore_data`, otherwise "Ask the owner or a manager…".
  The panel never takes focus, so a barcode scan is not captured. 44 px on
  touch (`pointer-coarse:`). **Stale:** `withStaleSync()` in
  `lib/utils/sync-headline.ts` (badge only; the sidebar pill is unchanged)
  shows "Synced 3 days ago" (phone: "3 days ago", date-fns `formatDistance`)
  in grey once the last sync is more than 24 hours old, only for Up to date,
  Offline and Can't reach cloud with nothing waiting; any count, stuck, sign-in
  or syncing state keeps its own text. The panel keeps the exact time
  (`formatDateSafe`, DD/MM/YYYY HH:mm).
- **No discard.** The only discard remains the super-admin `abandon` sync
  command, limited to `feedback`/`audit_logs`.

#### Dashboard header (`components/dashboard/dashboard-header.tsx`, 2026-12-29)

- Greeting (`getGreeting()` in `header-page-heading.tsx`): "Good morning"
  before 12:00, "Good afternoon" from 12:00 to 16:59, "Good evening" from
  17:00. There is no "Good noon". Headings are Inter (no `font-serif`).
- Desktop: store switcher, date, `LiveClock`, heading; then the sync badge,
  page actions (New Sale on the home page), assistant and notifications.
- Phone: store switcher, assistant, notifications and account on the first
  row; the heading with the sync badge (and any page action other than New
  Sale) on the second. New Sale is dropped on phones, since the round cart
  button in the bottom bar does it. Desktop-only controls are not rendered on
  phones (not CSS-hidden), so each control mounts once.
- `LiveClock` keeps its own timer state, so a tick re-renders only the clock
  (`__tests__/dashboard-header-layout.test.tsx`).
- Settings pages have no dashboard header; their `SettingsHeader` carries the
  same sync badge.

#### The sync indicator (`components/dashboard/sync-indicator.tsx`)

The state, `runSync` and the auto-sync daemon live in
`lib/hooks/use-sync-indicator-state.ts`; the per-state label/icon/colour
table is `components/dashboard/sync-indicator-status-config.tsx`. The
component itself only renders.

- **One daemon, owned by the layout (2026-12-29, DEC-038).** Only
  `<AutoSyncDaemon />` (`components/dashboard/auto-sync-daemon.tsx`) calls
  `useSyncIndicatorState({ runDaemon: true })`, and `DashboardLayout` mounts it
  once, outside the lock-screen unmount of the page, so auto-sync runs on every
  dashboard route (settings and POS included), with the sidebar open, collapsed
  or hidden, on phones, and behind the lock screen. `runDaemon` defaults to
  `false`, so every `SyncIndicator` (sidebar pill, phone header badge, More
  drawer pill, POS badge) only displays and runs Sync now. Before this the
  daemon ran in every non-badge indicator: the sidebar pill (also mounted,
  CSS-hidden, on phones), the phone header badge and the open More drawer, so a
  phone ran up to three, and settings pages ran none. The login page is outside
  the layout and runs none, as before. The daemon renders the `AuthModal` a
  background sync opens on a 401. Separate from it, `use-store-background-sync.ts`
  still syncs once on store-context mount and on `online`; the engine's mutex
  (`SYNC_IN_PROGRESS_ERROR`) keeps any overlap single-flight.
- **Run state is shared.** `status`, `lastSync`, `isSyncInProgress` and
  `errorMessage` live in the `useSyncRunStore` zustand store in the same file,
  so a background sync's failure, which now runs in the daemon rather than in
  the pill, still turns every indicator to "Can't reach cloud", and a manual
  sync from one surface shows on the others. `showAuthModal` stays per
  instance so one 401 opens one dialog. Tests that mount indicators reset it
  with `useSyncRunStore.setState(INITIAL_SYNC_RUN_STATE)`.
- `isImpersonating` is read only to make `sync()`'s own refusal visible (a
  toast on a click, "Sync off" on the indicators).
- A change batch that is **only crash reports** (`CRASH_REPORT_TABLE`) rides
  the next real sync; user-submitted feedback in the same table still triggers
  one (`hasPendingNonCrashFeedback`, rationale in
  `docs/CLIENT_COMMENTS.md#line-components-dashboard-sync-indicator-tsx-L212`).


- `isUserInitiated` is the one thing that makes a sync "manual", and it
  travels all the way to `getPendingSyncItems()` and the server. The
  background daemon therefore calls `runSync(false)`; it used to invoke the
  button's own handler, making every automatic sync claim to be a click and
  turning both protections off for everyone (`docs/FIXED_BUGS.md`, A-5). A
  background sync also stays quiet: no success toast for a sync nobody asked
  for, and an expected plan-tier restriction is the steady state on a
  throttled tier, not a "Sync Error".
- **Two daemon modes, chosen purely by `auto_sync_interval`:** `0` means
  instant (subscribe to `addSyncQueueChangeListener`, debounced by
  `INSTANT_SYNC_DEBOUNCE_MS` = 2000 so a multi-item checkout or bulk receive
  collapses into one sync, same reasoning as `core.ts`'s transaction-scoped
  invalidation batching); any positive number polls every N minutes. Both
  are torn down and rebuilt when the setting changes, so retuning a plan
  tier at runtime cleanly stops whichever mode was active. Neither is
  installed at all while impersonating or on a read-only tab.
- A change batch containing **only `audit_logs`** does not trigger an instant
  sync: PIN logins, failed logins and PIN changes are low-priority telemetry
  no other device needs immediately, and they still reach the server with
  the next real sync. A mixed batch (a sale, which also `logAction()`s)
  triggers normally.
- **Manual sync is always clickable**, regardless of `status`. It used to be
  gated on `status !== "offline"`, but that comes from `navigator.onLine`,
  which iOS/Android can misreport as false right after wake before the radio
  settles — disabling the user's own escape hatch on a device that is
  actually online. `sync()` already checks and fails gracefully.
- **The sidebar pill** (`sync-pill.tsx`) is one `<button id="tour-sync-indicator">`
  that runs Sync now, labelled with the headline badge text and coloured by its
  tone (amber for stuck and sign in, grey offline, blue syncing, emerald up to
  date; red is kept for Danger zone). Beside it, never inside it, an Info
  button opens the same details as hovering the pill for 1000ms: a Radix
  Popover anchored to the pill (a Tooltip cannot hold a link), with the
  headline, last sync and an "Open Data & sync" link (`DATA_SYNC_ROUTE`)
  that stops propagation so it never starts a sync. While syncing the left
  icon is a `motion-safe:animate-spin` RefreshCw and the button carries
  `aria-busy`/`aria-disabled` rather than native `disabled`.
- **Touch (iPad/PWA):** hover only opens or closes the details for a mouse or
  pen (`pointerType !== "touch"`); a touch tap fires pointerenter and
  pointerleave around the click, which used to flash the popover shut. Tapping
  the Info button, or pressing and holding the pill (`useLongPress` in
  `client/hooks/use-long-press.ts`: 500 ms, cancelled by more than 10 px of
  movement, pointer-up, cancel or leave, primary button only), pins it open
  until the user taps outside, presses Escape or taps Info again. The click
  that follows a fired long press is swallowed in the capture phase so it
  never syncs; a short tap still syncs. `LONG_PRESSABLE_CLASS` blocks the iOS
  callout and text selection, and the context menu is prevented only while a
  press is held. Both paths render the same `SyncPillDetails`.
- **Visibility is driven by the queue, not by the last sync time**: gating
  it on staleness once let a real backlog sit behind a green "Cloud Active".
  `isSyncOverdue` no longer changes the colour.
- The queue count is event-driven via `addSyncQueueChangeListener`, with a
  30s `refetchInterval` as a slow safety net — it is no longer the 5s poll
  against main-thread sql.js it once was. The sync engine's own drain
  (`DELETE FROM _sync_queue` after a push, pull reconcile, sync commands)
  goes through raw `execute()` and emits no change event, so `sync()`'s
  `finally` awaits `refreshPendingCount()` (`sync-engine/pending-count-refresh.ts`),
  which refetches every query tagged `_sync_queue` **before** the mutex is
  released. Without it the indicator went from "Syncing..." back to an
  orange "Pending Sync" with the pre-sync count for up to 30s (A-385). It
  deliberately does not call `queueTableInvalidation("_sync_queue")`: that
  also fires the queue-change listeners, and the instant-sync daemon would
  answer every completed sync with another one.
- `runSync`'s `finally` sets `isSyncInProgress` from the engine's
  `isSyncing()`, not `false`: a click that hits the mutex while another
  caller's sync runs (the other indicator instance, the store's background
  sync) keeps showing "Syncing..." until the 2s poll sees it end, instead of
  dropping to orange and inviting another click (A-385).
- Collapsed rendering: the collapsed rail shows the bare icon with no status
  border or background, and the expanded state is one persistent shape
  revealed via max-width/max-height + opacity on the sidebar's own 300ms
  timeline, not two structurally different trees swapped by a conditional.

### Counting on a device that is behind sync (A-211, 2026-10-10)

`submitStockAudit()` records `countedQty - currentSystemQty` — a **delta
against this device's own figure**, not the number a human counted. On a
device that is behind, the delta is wrong by exactly what has not arrived: a
device showing 10 while missing a sale of 2 writes −2 for a count of 8, the
sale lands for another −2, and the shelf holding 8 settles at 6.

- **The guard is a warning with an acknowledgement, not a block.**
  `useCountFreshness()` (`lib/hooks/use-count-freshness.ts`) combines this
  device's last **successful** sync (`getLastSyncTime()`) with
  `GET /app/sync/peer-freshness`, and the cycle-count review step holds the
  submit button until the counter acknowledges the warning. Offline-first is
  non-negotiable: a till with no connectivity for two days must still be able
  to count. Do not turn this into a refusal.
- **Cycle Count opens cached stock immediately and syncs in the background**
  (updated 2026-12-01; originally 2026-11-14). `usePreAuditSync()`
  (`lib/hooks/use-pre-audit-sync.ts`) runs `sync(true)` when the screen opens,
  and `useAuditSheetSource()` loads the local SQLite catalog immediately so
  there is no blank waiting wall: rows can be browsed and counted while
  `AuditPresyncPanel` shows a "Syncing the latest stock in the background"
  banner. `isBlockedBySync()` returns `true` while `state` is `"syncing"` or
  `"failed"`, and it only gates the "Review & submit" button, never counting.
  Once the pull completes, `computeAuditSyncSummary()` (`audit-sync-diff.ts`)
  reports whether and which products' quantities changed (while preserving any
  already-counted rows via `reconcileAuditDraftWithCatalog()`).
  A row counted **while** that pull was running whose system quantity then
  changed is not rebased by guesswork: `rebaseCountsEnteredDuringSync()` keeps
  the entered figure (a ticked "matches" row is not moved either), takes the
  new system quantity and sets `syncConflictPreviousQty`. The row shows
  "Stock changed during sync, confirm your count" with the entered value and,
  outside Blind Count, the new system quantity (`AuditSyncConflictNotice`).
  "Review & submit" and "Submit audit" stay disabled while
  `selectAuditSyncConflicts()` (`audit-sync-conflicts.ts`) is non-empty; a
  row whose product was deleted never counts, since it is not submitted.
  Confirm (`useConfirmAuditSyncConflict()`, which leaves `countedAt` alone) or
  re-entering the count clears the flag. The flag is local only (no synced or
  cloud-session column): while it is set, `toCloudItem()` shares the row with
  the cloud Cycle Count session as uncounted (`counted: false`, null
  quantity and time), so a till that takes the session over has to count the
  row itself rather than inherit an unconfirmed figure. Rows the pull did not change are untouched. Decision:
  `docs/project-knowledge/decision-log.md` DEC-004. Outcomes:
  - success, an unlinked till (no cloud to pull) or a plan without cloud sync
    proceeds seamlessly (with a post-sync diff banner when background sync ran);
  - a push batch rejected after the pull completed (`isPushBatchesFailedError`,
    from `sync-outcome.ts`) proceeds with a notice that this till's changes
    have not uploaded yet: the pull is what the count needs;
  - offline, a read-only tab or impersonation proceeds with a notice that
    counts are measured against the till's last sync;
  - any other failure while online, or no answer within
    `PRE_COUNT_PULL_DEADLINE_MS` (60s), blocks with Retry and a "Count
    anyway" that goes through `ConfirmDialog`, and auto-recovers once a
    subsequent sync completes (`APP_EVENTS.syncCompleted` / `readSyncOutcome`).
    A read-only viewer of another till's cloud session gets Retry only.
  - **Counting UX controls (`2026-12-01`):** Optional **Blind Count** hides
    `System Qty`, `Diff`, `Totals`, variance tints, and `systemQty`
    placeholders (disabling uncounted tick-to-match; `+` starts from `1`). Outside Blind Count, `+` on an uncounted row steps up from the `System Qty` shown as its placeholder.
    **Scan-to-Jump** (`useAuditScanJump`) locates & focuses `#audit-qty-{id}`
    from USB/Bluetooth barcode wedges, `CameraScannerDialog`, or Enter in search
    (matching EAN/UPC, SKU, batch numbers, and GS1 DataMatrix codes — never
    auto-incrementing `+1`). `Avg. Cost Price` and `Selling Price` are
    read-only cells with pencil buttons (`AuditPriceModals`) opening
    `CostBreakdownDialog` (auto-focusing `#batch-cost-{id}`) and
    `AddProductDialog` (auto-focusing `#sellingPrice`) in place, and only from
    the loaded catalog record: a row without one opens no editor, so a blank
    model can never be saved over the product. The product handed to `AddProductDialog` is snapshotted per open product id, because the dialog resets its form whenever `editingProduct` changes identity and `transformProduct()` builds a new object on every render; without the snapshot any re-render of the count (sync tick, refetch, draft autosave) wiped what the user had typed. `CostBreakdownDialog` keeps its own state and only remounts when its `key` (product id plus default batch id) changes. These price edits stay immediate (not staged with the count; owner decision 2026-12-01): both modals show a `role="note"` notice that the change is saved immediately and permanently and is not undone by Discard or Start over, and the success toast repeats it (`notice` / `savedToastSuffix` props on `CostBreakdownDialog`, `notice` on `AddProductDialog`, `savedToastSuffix` on `useAddProduct`). Multi-location
    strings (`products.location` + `stock_batches.location`, parsed via
    `parseProductLocations`) populate the Location filter pill.
  A sync already in flight answers `SYNC_IN_PROGRESS_ERROR`; the hook polls
  `isSyncing()` (capped at `PRE_COUNT_PULL_DEADLINE_MS`, 60s) and pulls once
  more, at most three attempts, never alongside it. The pull starts a
  microtask after the effect, every run carries its own cancel flag
  (including on timeout and unmount), so StrictMode's double effect pulls
  once and closing the screen or timing out stops the outcome or extra sync
  being applied.
  A resumed draft with counted rows is never rebuilt
  (`shouldRebuildAuditSheet`), so its baselines stay. Offline counting still
  works: never turn the offline case into a block.
- **`COUNT_STALE_AFTER_MINUTES` is 60** (`lib/utils/count-freshness.ts`). The
  auto-sync setting offers instant/5/15/30/60/360 minutes; below 60 the
  warning would be permanent on a store set to 30, and 360 would call a
  day-long gap fresh. A never-synced or unparseable timestamp counts as stale.
- **The peer half can only come from the server** — a till cannot know that
  another till is behind. The query failing (offline) yields no peer warnings,
  which is correct: silence is not a claim of freshness, and the local half
  still fires.
- **Only the cycle-count screen warns.** The catalog quick edit and the CSV
  import reconcile stock through the same delta with no check; logged in
  `docs/KNOWN_BUGS.md` A-211 along with the real fix (an absolute count).

### Counted Qty opens EMPTY, and that is the whole design (2026-10-13)

The cycle count used to open every row pre-filled with the system's own
figures, so `countedQty !== undefined` said nothing about whether anyone had
been to the shelf — it was true for every row the moment the screen loaded,
which made "Total Counted" equal to the catalog size and gave a counter no
way to see what was left to do. A pre-filled figure also invites counting by
confirmation: accepting what the system already claims is indistinguishable
on screen from having walked to the shelf.

- **Counted Qty is blank until someone types in it**, with the system
  quantity as the input's `placeholder` so the row still says what it is
  being compared against. The field *is* the record of the count. This is the
  convention the printed count sheet has always used
  (`buildStockAuditRows()` leaves "Counted Qty" blank on any row not yet
  counted, and since A-318 fills in a count already entered) and the one
  Odoo/NetSuite/Fishbowl count sheets use.
- **Never prefill `countedQty` with 0.** Submit posts every row whose counted
  figure differs from the system's, so a zero prefill turns every untouched
  row into an adjustment to zero stock. It was asked for twice on 2026-10-13
  and is the one option that is actually dangerous.
- **`AuditItem.baselineQty` is what a count is measured against, and only a
  real re-read may set it (A-263).** Every entry and every tick goes through
  `countRow()`, which re-reads live stock for that one product and writes it
  to both `systemQty` (display) and `baselineQty` (the contract), so the
  discrepancy is measured at the moment of the count and anything that moved
  afterwards is preserved rather than reversed. `toStockAuditSubmissions()`
  sends `baselineQty`, **never `systemQty`**: a draft resumed from a build
  before this still carries a sheet-build `systemQty`, and passing that off
  as a baseline reverses the day's sales (built at 10, 5 sold, counter finds
  5 → `5 − 10 = −5`, product zeroed). A row without a baseline sends none and
  `submitStockAudit` re-reads, which is exactly the old arithmetic — so no
  path is ever worse than what it replaced. That fallback is also what the
  catalog quick edit and the CSV import rely on.
- **Counting is last-TYPED-wins, via `createCountSequencer()`.**
  `EditableNumberCell` commits per keystroke, so "12" is two counts, and
  their reads can resolve out of order — a read issued while a sync
  transaction is *reserved* queues behind it, while one issued after that
  transaction *starts* bypasses the queue (`lib/db/core.ts`). Without the
  token the row would settle on "1". The same guard is what stops a read
  landing on a row that has since been cleared, or on a sheet that has been
  started over — both call `cancelPendingCounts`.
- `AuditItem.counted` is the hand-tick, and ticking is a **shortcut, not a
  separate signal**: it means "counted, and it matched", so it writes the
  **live** figure to both sides via `countRow()`, never the figure on screen.
  Un-ticking clears the quantity again. It also covers a row where only a
  price was corrected. Nothing disables the tick — it is always the
  counter's to set, in both directions.
- `isAuditItemCounted()` (`audit-derivations.ts`) is the only thing that
  should be asked whether a row was counted.
- `differsFromSystem()` requires `countedQty !== undefined` before treating a
  quantity as a difference; without that guard an un-entered row submits
  `undefined` as a quantity.
- **A price-only correction has no counted quantity, and that reaches the
  database.** `StockAuditSubmission.countedQty` is optional, and
  `submitStockAudit` resolves a missing or non-finite value to the live
  system quantity (`inventory.ts`). Without it, `countedQty - currentSystemQty`
  is `NaN`, which passes every `=== 0` guard in that function and arrives at
  `applyStockAdjustmentDelta` as the delta — a corrupt `stock_audits` row and
  a `NaN` batch quantity, pushed to the server. Pinned by
  `__tests__/stock-audit.test.ts`.
- **Never coalesce that quantity on the way in.** The obvious-looking
  `countedQty: item.countedQty ?? item.systemQty` at the call site defeats the
  whole arrangement: `AuditItem.systemQty` was frozen when the sheet was
  built, so a row whose stock sold through the day would post those sales back
  as *found stock*. The submit must receive `undefined` and let
  `submitStockAudit` resolve it against the figure it re-reads inside its own
  transaction. The mapping lives in `toStockAuditSubmissions()`
  (`audit-derivations.ts`) rather than inline in the screen precisely because
  this went wrong twice in one day; `__tests__/audit-derivations.test.ts` pins
  it.
- **The rebuild effect asks `shouldRebuildAuditSheet(items)`, never
  `items.length === 0`.** It is keyed on `[rawProducts, items.length]`:
  "Start over" empties the draft without touching the cached products query,
  so keying it on `rawProducts` alone left the sheet permanently empty until
  the screen was reopened. But `items.length === 0` as the *guard* loses
  every refetch. A submit invalidates `products.withDetails()` and clears the
  draft in the same tick, so the effect rebuilds from the stale cache first,
  and when the fresh data lands the guard is already false and it is
  discarded — the sheet shows pre-adjustment figures, and only the row you
  then touch corrects itself (via `countRow()`'s live re-read), which reads
  exactly like the save having failed. Reported by the owner on 2026-10-13.
  The guard is "has anyone touched this sheet", i.e. `!items.some(
  isAuditItemCounted)`, which is safe on an empty sheet and keeps a
  half-finished count. Same race on open, where the pre-count `sync(true)`
  invalidates. Pinned by `__tests__/audit-derivations.test.ts`.
- **`EditableNumberCell` hides the native spinners and renders an entered
  value in `font-semibold text-foreground`, leaving the placeholder at the
  browser's own ~50%-of-`currentColor` default.** Up/down arrows on a cell
  whose displayed figure is a *placeholder* invite clicking them to increment
  a number that isn't there, so they are suppressed with
  `[appearance:textfield]` plus the two `-webkit-*-spin-button` variants;
  arrow-key stepping still works, so nothing is lost. Weight plus
  full-strength colour is what separates a real count from the system figure
  behind it — **do not reach for `placeholder:text-muted-foreground`** the way
  the house `Input` does: that token was deliberately darkened to clear WCAG
  AA (`globals.css`), so it renders the placeholder *more* prominent than the
  default it replaces, which is backwards. The placeholder is not decoration
  either (it is the system quantity being compared against), so it must not be
  pushed below AA to win the contrast. Asked for by the owner on 2026-10-13.
- **In the ledger, a real value is `text-foreground`; `text-muted-foreground`
  is for labels, not data.** Every data cell in `audit-ledger-step.tsx`
  (System Qty, cost, price, Last Counted) used to be muted, which is the
  other half of why a placeholder read as a prefilled number — the genuine
  figures beside it were no darker than the placeholder. Muted is now
  reserved for the column headers, the category header rows, the SKU
  subtitle, the help text, the empty state, and the `—`/`-` a diff column
  shows when there is nothing to diff yet. `diffClassName(amount, hasValue)`
  encodes exactly that: no value → muted dash, zero → `text-foreground`, and
  a real difference keeps its emerald/destructive colour. A **zero diff is a
  figure, not a placeholder** — it used to be muted, which is why Diff Cost
  and Diff Selling stayed pale on almost every row. Read-only value cells
  also carry `font-medium`, and an entered count `font-semibold`, so weight
  ranks typed > read > placeholder. Keep that split when adding a column.
- `EditableNumberCell` takes `value?: number` plus `placeholder` and
  `onClear`. Only a caller whose value is genuinely optional passes
  `onClear`; without it, blurring an emptied field reverts to the last
  committed number, which is what every other quick-edit in the app wants.
- **Compatibility shim:** `isAuditItemCounted()` also returns true for
  `counted === true` and for any row that differs, so a draft persisted in
  the `stock-audit-draft` zustand store while Counted Qty was still
  pre-filled stays correct. Retirable one release after 2026-10-13, once no
  device can be carrying one.
- **The shim alone was not enough, and this is the lesson.** A v0 draft
  pre-filled *every* row's `countedQty`, so under the new reading the whole
  sheet rehydrated as counted — reported by the owner within minutes of
  opening the build ("why did all the rows become ticked all of a sudden?").
  Changing what a stored field *means* needs a `persist` migration, not just
  a tolerant reader: `migrateStockAuditDraft()` (version 1) clears a row that
  carried only the old prefill and keeps one that was ticked or differs.
  Pinned by `__tests__/stock-audit-draft-migration.test.ts`.
- The ledger's `Count` filter pill (All / Counted / Not Counted / Qty
  Differences) is `selectAuditStatusItems()`, applied between the category
  lens and the fuzzy search in `lib/hooks/use-audit-ledger-lens.ts`, which
  owns all three filters, the sticky-row set and the ledger's sort.
- **Print, Download PDF, Export CSV and Export Excel output exactly the
  filtered, sorted list (A-318, 2026-10-23).** They read
  `useAuditLedgerLens().exportItems` = the on-screen, already-sorted list
  filtered by `matchesAuditStatus()`, so an export can never hold a row the
  ledger was not showing (re-filtering from the full sheet let the fuzzy
  search fallback add near-miss names). The sort lives
  in the parent for this reason: `AuditLedgerStep` receives rows already
  sorted plus a `sort` prop, and must not sort on its own again, or the
  screen and the printout drift apart. Both sorts use
  `AUDIT_SORT_ACCESSORS` and `sortByAccessor()` (`use-sortable-data.ts`).
  - **Strict, not sticky.** The screen keeps rows that matched when a Count
    lens was chosen (so a row never vanishes mid-tap); the export does not.
    A "Not Counted" printout therefore omits rows counted since, and can be
    a few rows shorter than the screen. Its header says how many it holds,
    so the document is self-consistent. Don't "fix" this by exporting the
    on-screen list: the sheet goes to someone walking those shelves.
  - **Counted Qty is filled on export when entered**, blank otherwise
    (`buildStockAuditRows()`'s optional `countedQty`). A fresh sheet has no
    counts, so the blank count sheet is unchanged; a "Counted" or "Qty
    Differences" export now carries both figures.
  - The print/PDF subtitle is `describeAuditLens()` ("2 of 310 product(s) ·
    Category: X · Not Counted · Search: "y"", or today's "N product(s)" with
    no filter). CSV/XLSX get no preamble row (row 1 must stay the header);
    the category goes into the filename instead via `auditExportFileName()`,
    sanitised to `[A-Za-z0-9-]` because a category name is user input.
  - Print and the three export items are disabled when the export set is
    empty; the dropdown trigger stays enabled so "Start over" is reachable
    under a filter that matches nothing. Exports ignore the 50-row page
    rule (§8): the ledger is virtualised, and an export is a document.
  - Pinned by `__tests__/audit-export-derivations.test.ts`,
    `__tests__/stock-audit-rows.test.ts` and the component test
    `__tests__/stock-audits-export-filters.test.tsx`.
- **A count is a session.** Ticks never survive a submit: `clearDraft()` runs
  in `onSuccess` and the next open rebuilds from `getProductsWithDetails()`,
  so last week's ticks can't make this week's count look done. What persists
  instead is `products.last_audited_at` (`lib/db/queries/products.ts:16`,
  already on the query the audit screen runs) rendered as the ledger's
  sortable **Last Counted** column. It means "last *adjusted*": a submit
  writes no `stock_audits` row when nothing differed
  (`lib/db/queries/inventory-adjustments.ts`), so a count that matched leaves no
  trace. Changing that means writing zero-diff rows into a synced table —
  a contract change, not a free one.
- **"Start over" and "leave" are two different controls.** The back-button
  dialog keeps the draft (that is the point: the count survives a reload);
  "Start over" in the export dropdown is the only thing that discards it.
  Don't merge them — a routine back-button click must not be able to destroy
  a shift's work.
- Submitting with nothing counted was a successful no-op showing "0 items
  counted"; the review step's submit button is now disabled while
  `countedItems.length === 0`.

### Device-local drafts: where they live and what clears them (2026-10-13, updated 2026-11-02 and 2026-11-13)

Three drafts are persisted per device: POS cart (`pos-cart-storage`, localStorage),
cycle count, and stock adjustment.

1. **Stock audit & adjustment drafts are store-scoped** (A-373, 2026-11-02): state in
   `useStockAuditDraftStore` and `useStockAdjustmentDraftStore` is keyed by store id
   (`drafts[storeId]`), backed by the device-local SQLite tables `stock_audit_drafts` and
   `stock_adjustment_drafts` (`(store_id TEXT PRIMARY KEY, user_id TEXT, draft_json/items_json TEXT NOT NULL, updated_at TEXT)`).
   No server migration, not synced.
2. **The cycle count draft has one durable copy, SQLite** (A-375, 2026-11-13).
   `useStockAuditDraftStore` no longer uses zustand `persist`; nothing of the sheet is
   in localStorage. Writes are debounced 400ms; `flushStockAuditDraftSaves()` starts them
   early on `pagehide`, `visibilitychange` (hidden), store switch, logout and user switch.
   That is best effort: it only queues an async sql.js write and IndexedDB persist, so a
   count made in the last moments before the browser is killed may not reach IndexedDB. `loadStoreDraft()` waits for `initDatabase()` (on a cold start
   the store id resolves before the DB opens; without the wait the sheet rebuilt empty and
   overwrote the draft), and `useAuditSheetSource` builds no sheet until
   `loadedStoreId === activeStoreId`. A count made while no store id resolves stays in
   memory and is filed under the store once one is set, but only if it holds a counted row
   and the store's in-memory draft does not; `loadStoreDraft()` likewise keeps the
   in-memory sheet over SQLite only when it has a counted row (`hasCountedAuditRow()`), so
   an uncounted sheet built early never overwrites a counted draft (A-379). Nothing is
   written under `"default"` any more.
   **Read-only second tab:** `assertWritable()` refuses its writes, so `StockAudits`
   treats `useDatabase().isReadOnlyTab` like the cloud lease's `isReadOnly` (no counting,
   no submit, no cloud push) and hides Start over. When the tab is promoted to writer the
   draft store drops its pending saves and in-memory drafts and reloads from SQLite, which
   the promotion has just rehydrated from IndexedDB.
   **Compat shim:** `importLegacyStockAuditDrafts()` (`lib/hooks/stock-audit-draft-legacy.ts`)
   moves a pre-2026-11 `stock-audit-draft` localStorage blob into SQLite once, never over an
   SQLite draft that has a counted row (it does replace an uncounted or empty one when the
   blob has counts), removing the key only after every write succeeded and, on the web
   build, `saveDatabase()` reports that the import's own export reached IndexedDB (a write
   landing meanwhile no longer keeps the key; A-384). It does nothing in a read-only web
   tab and runs when the tab is promoted. With the drafts it writes a marker row
   (`LEGACY_IMPORT_MARKER_KEY`, `items_json = "[]"`) into `stock_audit_drafts`; a boot that
   finds both the key and the marker only persists and removes the key, so a sheet
   submitted after an import whose key survived is never resurrected. Wiping all drafts
   also drops the key;
   `adoptUnscopedStockAuditDraft()` adopts an old `"default"` SQLite row. Retire both once
   no active device reports a build older than 2026-11-13.
   The stock adjustment draft still has its localStorage `persist` copy; not changed here.
3. **Store switch, logout and user switch keep the cycle count.** All three call
   `clearLocalDrafts({ preserveStoreAudit: true, ... })`. Logout and a different user's
   `login()` still clear the POS cart and the stock adjustment draft. Before logout or
   Switch Account, `useAccountActions` shows `AccountExitDialog`
   (`components/dashboard/unsynced-logout-dialog.tsx`) when `hasActiveStockAuditCount()` is
   true; `HeaderStoreSwitcher` shows its own reminder. A draft is per store, not per user:
   whoever signs in to that store on this device sees it, and the submit stamps the
   submitting user.
4. **Tenant boundary.** A store id belongs to one tenant, and a different tenant can only
   reach this device by linking its store (`use-onboarding.ts`, `clearDatabaseForNewStore()`)
   or after a factory reset (`hooks/use-settings-sync.ts`, `resetDatabase()`). Both call
   `clearLocalDrafts()` without options and both wipe `stock_audit_drafts` (it is in
   `LOCAL_WIPE_TABLES`), and both confirm dialogs add `UNFINISHED_COUNT_WIPE_NOTE` when a
   count exists. So drafts need no tenant key of their own.
5. **Successful submission or Start over** calls `clearStockAuditDraft(storeId)` /
   `clearStockAdjustmentDraft(storeId)` for that store only.

A draft itself is **not** the problem it looks like: `submitStockAudit`
re-reads the live quantity inside its transaction
(`lib/db/queries/inventory-adjustments.ts`) and deltas against that, so a resumed
draft's frozen `systemQty` never mis-posts. What a stale draft does miss is
catalog churn — logged as A-259.

### Cloud-backed multi-till stock audit sessions (2026-11-03, Phase 2; lifecycle fixed 2026-11-13)

The local SQLite draft covers offline counting; while online the count is also held in the store's cloud audit session, so another till can take it over:
1. **Single-Editor Lease:** `useCloudAuditSession` hooks into `StockAudits` to acquire or resume the store's active session with a 5-minute renewable lease and a 60-second background heartbeat. Counted and un-ticked rows are pushed (`sync-items`) 1.5s after each change while this till holds the lease, and again on the `online` event; a till that opened Cycle Count offline starts or resumes its session on `online`.
2. **Read-Only Inspection Mode:** If another till holds the editing lease, the screen enters Inspection Mode (`isReadOnly = true`). Inputs and checkboxes are disabled, showing the active counter's till name and live counted count (`x of y items counted`).
3. **Explicit Takeover:** Staff can take over an active count from any device (e.g. if the counter's till runs out of battery). Takeover issues `POST /app/audit-sessions/{id}/takeover`, invalidating previous leases via an incremented fencing version (`lease_version`). Logout and user switch never abandon the session, so a till can take over a count whose counter signed out.
4. **Fencing & Offline Recovery:** Stale writes from a superseded device fail with HTTP 409 (`AuditSessionConflictError`). The older device immediately drops into read-only mode, but its local SQLite counts are preserved intact for review and never silently discarded.
5. **Merge is newest-wins:** rows carry `countedAt` (stamped by `useAuditCounting`, sent as `counted_at`). `mergeCloudItemsIntoLocal()` takes a cloud row only when the local row is uncounted, or the cloud row carries a timestamp and the local one is older or has none; a missing time counts as oldest, and when neither side has one the local row stays. Un-ticking a row is a timestamped edit too: `updateLedgerItem(id, { counted: false })` stamps `countedAt` and resets the row's counted prices to the catalog's, `queueSync` pushes every row with `counted` or a `countedAt` (so the clear reaches the session as `counted: false`), and a local row that is uncounted but stamped keeps its clear against an older cloud count (A-436). The merge takes a cloud `counted_cost_price` / `counted_selling_price` only when it differs from that cloud row's own `cost_price` / `selling_price`, because the server stores prices at 2 decimals and an unchanged price must not come back as a price edit. `toCloudItem()` sends `counted_at: null` for a row with no `countedAt` (a pre-2026-11-13 draft), never the push time, so every till converges on the stamped figure (A-379). `toCloudItem()` also transmits `baseline_quantity: item.baselineQty ?? null`, and `mergeCloudItemsIntoLocal()` preserves `baselineQty` from `remote.baseline_quantity` (with fallback to `local.baselineQty`), so when Till B takes over a session, submit measures against the snapshot baseline rather than live stock at submit time (A-378).
6. **Completion and abandon go through an outbox** (A-376): `complete()` (after submit) and `abandon()` (Start over, only when this till holds the session) write to `lib/hooks/cloud-audit-pending-ops.ts` (localStorage `dumos_audit_session_pending_ops`) before sending, and every Cycle Count open and `online` event flushes it. Each entry stores its session's `storeId` and is sent with that `X-Store-Id`, so a multi-store owner's switch cannot misroute it; abandon also sends `till_id` and `lease_version`, and the server's 409 for a till that has been taken over drops the entry without a toast. 409 and 404/410/422 settle an entry; network errors and 401 keep it, and so does 403 until the entry is older than `FORBIDDEN_AUDIT_OP_TTL_MS` (7 days, from `queuedAt`; an entry from an older build without it is stamped at its first flush), after which a 403 drops it (A-384). An entry from an older build has no `storeId` and is sent under the active store, so a 403 keeps it until a flush from its own store or the TTL (A-379). `clearLocalDrafts()` without `preserveStoreAudit` (factory reset, linking another store) clears the whole outbox; logout and same-tenant user switch keep it, because a queued complete must still reach the server. `initSession()` never adopts or merges a session that is not `in_progress`, names `submitted_stock_audit_id`, or is still in the outbox.
7. **Completion Lifecycle:** `POST /complete` records `submitted_stock_audit_id` and moves the session to `completion_pending_sync`; when the sync engine pushes that `stock_audits` row the session becomes `completed`. Only `auditIds[0]` is sent; any one of a submit's rows arriving is enough because they are pushed together.
8. **Cross-Till Draft Resolution (`cloud_session_id`):** `stock_audit_drafts` stores `cloud_session_id` alongside `items_json`. `initSession()` sends `?known_session_id=` to `GET /app/audit-sessions/active`, which returns `known_session_status`. When `known_session_status === "completed"`, the stale local draft is cleared instead of re-starting a duplicate session; when `completion_pending_sync` affects the draft, editing is locked (`draftResolution = "pending_sync"`) while preserving recovery data; when `abandoned` with counted items, editing enters explicit recovery mode (`draftResolution = "abandoned"` with Discard / Start New Session choices); and if `known_session_id` is set with a `null` session and `null` status, `initSession()` never silently creates a new cloud session.

### An expense is dated by the store's own day (2026-10-13)

`expenses.date` is a date-only column and must hold the **local** calendar
date (`getLocalTodayDate()`), not `new Date().toISOString().split("T")[0]`.
The form wrote the UTC date until 2026-10-13: for a UTC+1 store — which is
every current customer — a cash expense logged at 23:30 was stored under
tomorrow, so Daily Close's Net Cash Expected never deducted it and the
drawer read short against the one figure that feature exists to make
reconcilable. Rows written before the fix keep their UTC date; there is no
backfill, because nothing can tell a genuinely next-day expense from a
late-evening one after the fact.

### Daily Close nets cash expenses off the drawer (2026-10-13)

`getCashExpensesForDate()` (`lib/db/queries/finance.ts`) is deliberately
**not** `getSmoothedExpensesTotal()`: a prepaid expense paid in cash leaves
the till in full on the day it was paid, whatever period it covers, so the
till figure must not amortise it the way the P&L does. It also counts a
blank/legacy `payment_method` as cash, since the expense form's own default
is "Cash" and missing one would leave the drawer short against the figure on
screen. Pinned by `__tests__/daily-close-cash-expenses.test.ts`.

### A Daily Close headline is the sum of its breakdown (2026-10-23)

"Cash expected in tills" (formerly "Net Cash Expected") and "Profit before
expenses (Est.)" each open a
`FigureBreakdownModal` listing the signed components of the figure. The
headline is **read from** the breakdown, never computed beside it:
`lib/utils/daily-close-breakdown.ts` builds `{ lines, total }` with `total`
reduced from `lines`, and `useDailyCloseData()` exposes `totalProfit =
profitBreakdown.total` and `netCashExpected = netCashBreakdown.total`. The
card, the modal, the CSV export and the PDF all use those values, and the
exports print the breakdown lines themselves, so they cannot drift apart.
Cash refunds are a split sale refund's prorated cash share (see "Dashboard
Today data and Daily close's Sales after refunds" for the drawer rule). "Profit before expenses" deliberately does **not** deduct
operating expenses; its label (`DAILY_CLOSE_PROFIT_LABEL`) and the modal footnote say so, and "Net Profit" is reserved for the P&L's profit after expenses (A-255). If you add a component
to any figure, add it as a line, not as an adjustment to the total.
Pinned by `__tests__/daily-close-breakdown.test.ts`.

"Profit after expenses (Est.)" (`DAILY_CLOSE_PROFIT_AFTER_EXPENSES_LABEL`,
2026-10-23) is a third breakdown, `buildProfitAfterExpensesBreakdown()`: the
before-expenses lines followed by one negative "Expenses for this day" line,
read by the hook as `profitAfterExpenses = profitAfterExpensesBreakdown.total`.
The day's expenses come from `getExpensesAttributableToDate()` in
`lib/db/queries/finance.ts`, which sums `getExpenseAmountForDay()` over every
non-deleted, store-scoped expense that is either dated that day or has
`covers_months` > 1:

- `covers_months` null, 0 or 1: the full amount on its own date, any payment
  method. A one-month "spread" is counted on its date rather than smeared
  across the month, which is what an owner who typed it expects to see.
- `covers_months` > 1: one day's share, `getSmoothedAmountInWindow()` over the
  report day's calendar month divided by `getDaysInMonth()`, so the
  installment rule (months start from the expense's own month) is the P&L's
  rule and not a second copy. It applies on every day of an installment month,
  and the entry day gets only the share, never the full amount. The owner chose
  a day share so rent day does not look like a loss and every other day like a
  windfall (the A-255 objection).

Each share is `roundMoney()`ed and the sum is rounded again, so the line is a
2-decimal amount and the headline has no long fraction. The query lives in
`useDailyCloseProfitAfterExpenses()` (its own hook, to keep
`use-daily-close-data.ts` under the size limit) with `enabled: showProfit`, so
it never runs where profit is hidden. The cash-drawer figure is unaffected: it
still uses `getCashExpensesForDate()`, which deducts a prepaid cash expense in
full. The modal's "View in Expenses" link lists expenses *dated* that day, so a
spread expense entered on another date contributes a share without appearing in
that list; the footnote says so. Pinned by
`__tests__/daily-close-profit-after-expenses.test.ts`.

### Expenses list: date range filter and page size (2026-10-23)

The Expenses page reuses `DateRangePicker` with an empty default range
(all expenses), the same default as Sales history, Activity Log and Stock
Movements. `getExpensesPage()` takes inclusive `YYYY-MM-DD` `from`/`to`
compared with `date(e.date)` (an expense date is a calendar date, so no
`toQueryRange()` conversion), and returns `amount`, the SQL sum over the
whole filtered scope. A start date with no end yet (mid-selection) is
treated as a single day by `useExpensesPage()`. While a range is set the
insights strip shows that filtered sum and the smoothed figures for the
range in place of the lifetime and this-month ones. Both dates are in
`queryKeys.expenses.page`. `EXPENSES_PAGE_SIZE` is 50 (it was 100, over the
§8 limit); "Load older" grows the window by 50. The initial range is read
from `?from=YYYY-MM-DD&to=YYYY-MM-DD` (malformed values are ignored); Daily
Close's "View in Expenses" link sets both to the report day.

### Selling past recorded stock: owed units and their settlement (2026-10-26)

Spec: `docs/superpowers/specs/2026-10-26-sell-at-zero-stock-design.md` (read its
"Owner decisions" section; it overrides the earlier proposals in that file).
`stores.allow_sale_without_stock` (off by default, no plan gate, no role
permission) is read through `useFeatureGate().canSellWithoutStock`.

- **The sale write.** `recordSaleItemStock({ recordShortfallAsOwed })` still
  writes the `sale −Q` row exactly as before. When the flag is on and a batch
  went short, it then writes, on that same batch, an `adjustment +N` with
  `reference_type = BACKORDER_REFERENCE_TYPE` (`"backorder"`),
  `reference_id = saleId`, `unit_cost` = the line's cost, reason
  `BACKORDER_REASON`. N is the deduction minus what the batch held. The log
  therefore never sums below zero, the batch reads its true shelf figure (0),
  and the server's per-push floor (Stage 0) lands on the same number when the
  pair shares a push. `pushChanges()` chunks with `chunkPushQueue()`, which
  pushes a boundary up to 10 rows later so an owed row shares its sale row's
  push. (A-342 parity is resolved under A-217 derived stock quantity on the server). Constants live in `lib/constants/stock-adjustments.ts`.
  With the flag off the write is byte-for-byte today's.
- **Who passes the flag.** `writeSaleTransaction()` (from `usePOSPayment`,
  fed by `usePOSSystem`) and `useFulfillOnlineOrderMutation` (fed by
  `online-orders-modal.tsx`; owner decision 3: an online-order oversell the
  owner confirms counts as owed when the setting is on). Nothing else sells.
- **No new `movement_type`.** Same reasoning as the A-265 spec: `adjustment`
  plus a distinguishing `reference_type` is readable by every bundle.
- **Outstanding is derived, never stored.** `lib/db/queries/backorders.ts`:
  `getOutstandingBackorders(productIds?)` sums, per product and store-scoped,
  each sale's owed units less the settlement rows naming that sale, each sale
  floored at 0. A settlement whose `reference_id` names no local sale pays
  nothing. Owed-minus-settled is rounded to 1e-6 (`roundUnits()`) before
  any comparison with zero, so fractional receipts (0.9 owed, then 0.2 and 1
  received) clear instead of leaving `1.1e-16` owed forever. `getUnsettledSales(productId)` says which sales still owe units, oldest
  first. Balances are per sale and matched by id, never replayed in
  timestamp order: a sale's owed units minus the settlement rows whose
  `reference_id` names that sale. Tills' clocks disagree, so an order-based
  replay let a settlement stamped before its sale pay nothing and be paid
  again. Timestamp order only picks which unsettled sale the next delivery
  pays first.
- **Settlement at receipt.** Both `receivePurchaseOrder()` and
  `createAndReceivePurchaseOrder()` call `settleBackordersOnReceipt()` right
  after each line's `purchase` movement: `settle = min(owed, received base
  units)`, written as **one `adjustment` row per sale paid off** on the
  receipt batch: `reference_type = "backorder_settlement"`, `reference_id` =
  that **sale's** id, the PO id in `reason` after
  `ADJUSTMENT_REASON_NOTE_SEPARATOR` (the table has no spare column),
  `unit_cost` = the actual receipt cost. Its id is
  `receiptSettlementMovementId(poItemId, alreadyReceived, saleId)` so a
  retry or a second device receiving the same line collapses onto it. Settlement does **not**
  depend on the setting: a store that switched it off still settles.
- **Past sales are re-costed (owner decision 2).** After each settlement row
  is written, `recostSale()` sets that sale's `sale_items.cost_price` lines
  for the product to an **absolute** figure derived from the ledger:
  `estimate + Σ settled_i × (actual_i − estimate) / line units`, rounded to
  the cent, where the estimate is the `backorder` rows' `unit_cost` and the
  settled units are capped at what the sale owed. It never adds to the
  current cost, so a pulled re-cost that arrives without its settlement (a
  chunk split, `push.ts` sends 50 rows a request) cannot compound when the
  sale is settled again, and receipts give the same answer in any order. A
  receipt costed at 0 or blank settles the units but contributes nothing to
  the cost: re-costing to 0 would book the whole price as profit again
  (A-335).
- **Re-cost converges across devices.** The settling device re-costs at
  settle time, but that alone does not converge: the server accepts a
  `sale_items` UPDATE only at its exact `_version`, so when two tills re-cost
  the same sale the second is refused and the pull reverts it, and a line not
  yet local at settle time is skipped. So `pullChanges()` collects, page by
  page (`keepPulledRecostRows()`), the sales named by pulled
  `backorder_settlement` rows and the pulled `sale_items` lines, and calls
  `recostSalesTouchedByPull(rows, activeRun.storeId)` **once, after the
  round's last page**, in its own transaction. Each of those sales that has
  settlements is re-costed from the local ledger. Running per page let a line
  be re-derived (and queued) from a ledger whose settlement rows were still
  paging; an interrupted or thrown round now re-costs nothing, and its pulled
  rows are re-offered by the next round. A round that stops at
  `MAX_PULL_PAGES` (1000) with more to fetch also re-costs nothing, and those
  sales wait for a later pull that names them. The figure is absolute, so
  devices converge.
  - **It can never abort a pull.** It returns at once during an on-till
    inspection session (`update()` would refuse the write); it writes against
    the run's pinned store, not the ambient one; and any error is sent to
    `logCrash()` and swallowed, so the round's settlement and sale rows stay
    committed. The re-cost runs in its own `transaction()` with the catch
    **outside** it (there are no savepoints), so a failure part-way, such as
    the queue write throwing after a line's UPDATE, rolls back every re-cost
    write of that round together and never leaves a line changed at
    `_synced = 0` with no queue row. A skipped re-cost needs no catch-up on that till: an inspected
    till settles nothing, and every *other* till re-derives from the full
    ledger when it pulls the settlement, then pushes that figure, which the
    inspected till later pulls.
  - **A stale base is dropped silently.** A till can pull a settlement before
    the server's re-costed line and so queue its re-cost on an old
    `_version`. The server refuses it (`version_conflict`), the queue row is
    dropped and the window rewound as for any conflict, the server row is
    pulled, and the hook re-derives on the current version. That conflict is
    not toasted (`push-conflict-toasts.ts`, `isRefusedAutomaticRecost()`):
    only a `sale_items` **UPDATE** refused as **`version_conflict`** is
    silent, because the re-cost is the only client code that UPDATEs
    `sale_items`. A refused `sale_items` INSERT or any other reason still
    toasts. `PushConflict.operation` carries the queued change's operation for
    this. If a
    user-facing `sale_items` edit is ever added, that silence must become
    narrower.
  - **When it does not loop.** A re-cost writes a `sale_items` UPDATE, never
    a settlement. A line already at the derived cost is not written, so no
    `_version` bump and no queue entry. A line that differs is written and
    queued once per completed pull round that names it, and stops once the
    server holds the derived figure. Until then the server keeps the last
    pushed figure, which is the window another till's report can see. Pinned by `__tests__/sell-at-zero-stock-pull-recost.test.ts`. That is an `update()` on a historical
  `sale_items` row, so it syncs, and **COGS for a closed period changes when
  the goods arrive**. The receive screens say so (step 6).
- **The cart.** With `canSellWithoutStock` on, `usePOSCart`'s `addToCart()`
  and `updateQuantity()` stop refusing past `product.stock` and instead raise
  one `toast.warning(formatBackorderWarning(onHand, requested,
  canSeeQuantities))` when a line first crosses stock (not on every later
  `+`). The hidden-quantity wording carries no number. `CartItem` gets no
  field: the shortfall is worked out at write time from live batches.
  `pos-product-card.tsx` reads the setting through `useStore()` and drops
  `aria-disabled`/greyscale for an out-of-stock tile, still saying "Out of
  stock". With the setting off both paths refuse exactly as before.
- **Readers.** `resolveMovementDisplayType()` returns `"backorder"` /
  `"backorder_settlement"` ("Stock owed" / "Stock settled")
  in the Stock Movements list and dashboard feed. `groupAdjustmentMovements()`
  skips both reference types the way it skips imports, so they never appear
  in the Stock Adjustments (count) ledger and a count derivation never reads
  them. `BACKORDER_*_REASON` never equals or prefixes a
  `STOCK_LOSS_REASON_LABELS` entry, so `getStockLossTotal()` never counts them
  (pinned). COGS reads `sale_items` and sees the re-cost, nothing else.
- **Persistent warning (owner decision 6, no cap).** `useOutstandingBackorders()`
  (`lib/hooks/`, key `stockBatches.outstandingBackorders`) feeds: the
  dashboard's Needs attention `owed` row (`manage_staff`, store scope only,
  product count only, routes to
  `/inventory/catalog?status=stock_owed`); the
  Analytics stock alert list ("Owed to customers", high); the count screen
  (`useCountFreshness().owed`, warn-and-acknowledge, never block, owner
  decision 4); and the assistant's `product_stock` reply ("N owed to
  customers", only when `view_stock_quantities` holds).
- **Receive screens.** `OwedSettlementNotice` (`components/procurement/`)
  sits above the lines in `ReceivePOPanel` (both the card and ledger layouts)
  and inside `POImmediateConfirmDialog`: per product, "5 already sold before
  this delivery. 15 will go on the shelf." (`describeOwedSettlement()`), the
  quantity-free wording for a stock-hidden role, and the line saying those
  sales are re-costed so reported profit for those days will change.
- **Returns do not touch owed units.** Owner decision 5: the customer took
  the goods, so owed units are stock that was on the yard. A return restores
  `+Q` to the shelf as usual, and the later receipt still settles the full
  owed amount. Reducing owed on the return would double-count the returned
  units.
- **Over-settlement.** Two tills settling the same sale on different receipts
  write two rows naming that sale; its balance floors at 0 and the excess
  cannot pay any other sale. The shelf reads low by the overlap until the next
  count. No over-settled alert: nothing could ever clear it. This is a
  documented limit, not prevented.
- **No compatibility shim (§11).** Only earlier commits on this feature
  branch ever wrote a settlement naming a PO; no such row exists on `dev` or
  `main`, so none is read specially.

### Help & Support Hub (`/help`, 2026-11-11)

- **Route:** `app/(dashboard)/help/page.tsx` (`/help`) rendering `components/help/help-page.tsx`.
- **Purpose:** Replaces the legacy modal popup with a dedicated support screen accessible from the user account menu (`UserNav` / `useAccountActions`).
- **External Knowledgebase Launch:** The primary card links to `GUIDES_URL` (`https://dumosrx.com/guides`) using `window.open(GUIDES_URL, "_blank", "noopener,noreferrer")`, opening in the user's system browser so their active offline register session remains open and undisturbed.
- **Support Channels:** Combines offline AI Assistant launcher, CRM / WhatsApp / email contacts (`support@dumosrx.com`), and an embedded offline-first feedback and issue submission form (`useSubmitFeedbackMutation`).

### External Stock Sourcing & POS Spot Sourcing (2026-11-11)

There are two distinct workflows for selling goods sourced outside the store:

1. **POS Spot Sourcing (In-Cart On-The-Spot External Sourcing):**
   Designed for active shop-floor reality where the business owner or manager
   is off-site and cannot raise purchase orders or reconcile backorders at EOD.
   When a walk-in customer requests an out-of-stock item, a cashier can run to a
   neighboring pharmacy or partner shop, buy the units, and ring them up immediately:
   - **Trigger & UI:** A product cart line shows the amber `"Source outside"` pill only when
     `quantity > stock` (which includes `stock <= 0`), with the status as separate text beside
     it: `"Out of stock"` or `"N short"`. Service lines never show it. At or below the shelf
     level there is no control at all (owner decisions: 2026-11-13, the always-visible link
     under every line cost a row of height each; 2026-11-14, a line holding exactly the shelf
     stock no longer offers it, and the muted "All shelf stock used" status is gone), so sourcing outside because the shelf units are damaged or
     reserved is no longer offered from the cart line: write the damaged units off as a stock
     adjustment first, or (only when the store allows sales beyond recorded stock; otherwise
     the cart stops at the shelf level) raise the quantity above it and the pill appears.
     An out-of-stock product tile still opens the dialog directly either way.
     Clicking it opens `SpotSourceDialog`, whose "Source all externally" toggle still covers
     unusable shelf units at that point. The pill text is `text-amber-800 dark:text-amber-400`
     (amber-700 measured 4.15:1 on its own tint). A spot-sourced line shows a "Spot Sourced"
     pill with the per-unit "Cost ₦…" as separate text beside it. The controls live in
     `components/pos/pos-cart-item-sourcing.tsx` and sit on their own full-width row under
     the cart line (`basis-full`), not in the name column:
     at ~380px that column is about 95px wide, which truncated the pill to "Spot Sour…" and
     pushed it within 2px of the quantity stepper (A-368). Each label is `whitespace-nowrap`
     and the row is `flex-wrap`, so wrapping happens between whole chips, never mid-label
     (`pos-cart-item-spot-sourcing-layout.test.tsx`, `e2e/services-pos-sourcing-layout.spec.ts`).
     The line's name wraps to two lines (`line-clamp-2 break-words`) rather than truncating
     (A-368). It is a `type="button"` with `aria-expanded` that drops the clamp on tap, click,
     Enter or Space and restores it on the next, because the `HintTooltip` around it (kept for
     hover) never opens on touch, and phone width is where the clamp cuts. Its accessible name
     is the full product name. A tap does not swipe the row: framer-motion only starts a drag
     after 3px of movement and removes the line past -70px or -500px/s.
     **Cart panel space (2026-11-13).** The cart list is the only scrolling region and Charge
     is always on screen; everything around the list is kept to one slim row each so a
     six-line cart fits whole at 390×844 and in the 420px desktop column
     (`e2e/pos-cart-space.spec.ts`: all 6 rows fully visible, list capacity >= 7 rows; it was
     3 on dev before this pass). The four secondary actions share one row
     (`pos-cart-actions.tsx`) with short labels "Request", "Hold", "Clear", "Preview"; each
     keeps its full name ("Request Item", "Hold Sale", "Clear cart", "Preview Quote") as its
     `aria-label` and in a `HintTooltip`, so role-name selectors use the full phrase. The VAT
     row shows only when `vat_percentage > 0` (or a non-zero tax amount): Settings has no
     separate VAT on/off switch and its help text defines 0 as "don't charge VAT", so a rate
     of 0 is "not configured" and there is no explicit-zero case to show. "+ Add discount"
     carries no "₦0" beside it; the applied discount amount still shows. The Subtotal row
     shows whenever VAT or a discount (a reward is applied as a fixed discount) adjusts the
     sale, and is hidden only when nothing does, since it would then repeat Total. It is not
     keyed on `subtotal !== total`: VAT is charged on the discounted amount, so VAT and a
     discount can cancel exactly and leave both rows showing with no Subtotal. Cart lines
     carry no category icon (it cost ~52px of name width). The customer picker is one slim
     line (name · hint) whose trailing Plus icon sits inside the clickable trigger; with a
     customer chosen, name and phone truncate and the "• N pts" figure is a separate
     `shrink-0` span, so a long name cannot push the points off. The reseller toggle row is
     `py-1`.
     Don't colour cart text with `text-destructive`: dark `--destructive` is a fill shade
     (1.92:1 as text on the dark footer); "Clear" uses `text-red-700 dark:text-red-400`.
     The swipe-to-delete `bg-destructive` backdrop in `pos-cart-item.tsx` takes its opacity
     from the row's drag offset, so it is fully transparent at rest and cannot bleed a red
     hairline through the rounded clip.
   - **Partial Spot Sourcing (Split Allocation):** When a customer requests more units
     than exist on shelf (e.g. 5 requested, 2 on shelf), `SpotSourceDialog` defaults to
     **Split Allocation**:
     1. Shelf allocation (2 units): Deducted from store inventory batches via FEFO at
        standard inventory cost.
     2. Spot-sourced line (3 units): Sourced externally (`id: `${product.id}:spot_sourced``,
        `product_id: product.id`), with external sourcing cost and partner metadata.
     Cash drawer payouts apply strictly to the 3 spot-sourced units ($3 \times \text{cost}$),
     leaving the 2 shelf units properly depleted and eliminating phantom inventory and
     inflated drawer expense payouts. A toggle allows cashiers to "Source all externally"
     if the shelf units are unusable/damaged.
   - **Sourcing Cost, Selling Price & Margin:** Staff enters the agreed buying cost
     (e.g. ₦1,700), quantity, and selling price (e.g. ₦2,000). `buildNewCartItem`
     and `applySpotSourcingConfig` keep `original_unit_price` pinned to the catalog
     price so `repriceCartFromCatalog` does not overwrite a custom spot-sourced
     selling price. Reverting a spot-sourced cart line to shelf (`stripSpotSourcingConfig`)
     clamps quantity to available shelf stock (or removes the item if `stock <= 0`
     and `!canSellWithoutStock`) and resets `unit_price` to `original_unit_price`.
     Held transactions (`use-pos-held-transactions.ts`) preserve all spot-sourcing
     fields and custom unit prices when recalled.
   - **Net Shelf Inventory is Zero:** In `lib/db/queries/inventory-sale-stock.ts`,
     `isSpotSourced: true` writes `sale_items` with `cost_price = sourcingCost`
     and immediately returns without deducting `stock_batches` or recording
     `stock_movements`. No phantom negative stock or owed backorder is created.
   - **Cash Drawer Reconciliation Without P&L Double-Counting:** No `expenses` row is
     written for a spot-sourced line (pinned by `pos-spot-sourcing-split.test.ts`). Daily
     Close derives the drawer payout from `payment_details.spot_sourcing`
     (`spotSourcingCashPayouts` in `lib/hooks/use-daily-close-data.ts`: `unit_cost × quantity`
     for `payment_source` `cash_drawer`/`till_drawer`), and the sourcing cost reaches P&L only
     as COGS through `sale_items.cost_price`. `"external"` (owner credit) adds no payout.
   - **Audit Trail:** The sale's `payment_details.spot_sourcing` persists the
     structured metadata array, and a summary is appended to `sales.notes`.
   - **Return badge:** `payment_details.spot_sourcing` names products, not sale lines, so the
     return dialog flags a line with `isSpotSourcedSaleLine()` (`lib/utils/spot-sourcing.ts`):
     product listed **and** `stock_batch_id` null. A spot line is always written without a
     batch, and the shelf half of a split always has one, so only the spot half is badged.

2. **Delayed Paperwork & PO Sourcing (Back-office / Bulk):**
   When physical delivery has arrived or units were taken in bulk from another branch
   with the intent to enter supplier purchase orders later:
   - **Revenue & Profit Recognition:** The customer pays the selling store's price
     (e.g. ₦2,000).
   - **Sourcing via Immediate Purchase:** Entered via **Immediate Purchase**
     (`createAndReceivePurchaseOrder`), which atomically logs the receipt, creates
     the batch, and triggers `settleBackordersOnReceipt()`.
   - **Integration with Sell-at-Zero:** If sold before paperwork,
     `allow_sale_without_stock = 1` logs an owed backorder. Entering the PO later
     settles backorders and re-costs the historical sale lines.

### Menu-item sales, availability toggle & snapshots (restaurant phase 1A, 2026-12-05)

- **Untracked items (`products.track_stock = 0`) & Estimated Unit Cost (`products.default_cost_price`, `DEC-012`):** Allowed for all 12 non-pharmacy verticals (`restaurant` defaults `emptyProductForm` to untracked; the other 11 default to tracked; `pharmacy` hides the switch and coerces `0` -> `null` in `useSaveProductMutation`, mirrored by server `ProductBehaviourGuard`). Switching off is allowed only when active batches hold `0` stock. Untracked items bypass batch deduction, `stock_movements`, oversell/owed tracking, cycle-count sheets (`useAuditSheetSource`), and low/out-of-stock alerts. When untracked, `default_cost_price` (nullable, preserving `NULL` vs `0`) snapshots into `sale_items.cost_price` at POS checkout (`pos-sale-writer` + `inventory-sale-stock`) and storefront fulfilment (`useFulfillOnlineOrderMutation`) with historical snapshots preserved on later edits; tracked products ignore `default_cost_price` and use batch costing authoritatively. Note `stock_batch_id IS NULL` is shared with spot-sourced lines, so reports check `cost_price IS NULL` and returns check `products.track_stock`.
- **Sold-out toggle (`products.is_available = 0`):** `AvailabilityToggle` on `PosProductCard` toggles availability at the till for users with `process_sales`, on untracked items only (2026-12-10): a tracked item shows it only while already unavailable, so it can be restored. A tracked item whose count is wrong is corrected in stock, not hidden (`PO-012` tracks a "Stock looks wrong" flag). `usePosAddToCart` and `pos-sale-writer` refuse unavailable items (`ProductUnavailableError` with `terminology(storeType).unavailable_toast`); `is_available === 0` keeps the item listed online as `"Temporarily unavailable"` while still counting its storefront cap slot.
- **Receipt & history snapshots (`sale_items.product_name`):** `pos-sale-writer` stamps `formatSaleLineLabel(name, strength)` into `sale_items.product_name` at checkout. Readers (`transaction-details-dialog`, returns, receipts, reprints) resolve line labels via `resolveSaleLineName()`, falling back to joined product metadata only for pre-snapshot rows or when the snapshot is empty.
- **Unknown profit (`lib/utils/sale-line-profit.ts`):** When a sale line has `cost_price === null` (e.g. an untracked menu item with no cost set), reports show profit/margin as unknown (`null` / `—`) rather than treating cost as `0` and showing `100%` margin.
- **Linked add-ons & paired partial returns (restaurant phase 1B, 2026-12-05):** `product_addons` syncs with SQLite (idempotent upsert + cross-item/category copy via `MenuItemAddonsEditor`). Standalone `is_addon` sales are refused across `usePosCart`, `usePosAddToCart`, scan, held recall, and `writeSaleTransaction` (`StandaloneAddonError`). POS cart tracks distinct `lineId` instances with proportional child scaling, `sale_items.parent_line_id` nests children under parents (`SALE_LINE_COUNT_SQL` counts top-level lines; receipts/details nest via `groupParentAndChildLines`), and `return_items.sale_item_id` enables two-pass exact + legacy FIFO return attribution (`returns-attribution.ts`) with cumulative refund caps in `calculateProportionalRefund()`. With "Include linked extras" on in `ReturnDialog`, `useReturnSelection` sizes each child to `round(parentReturnQty × child.quantity / parent.quantity)` capped at the child's remaining quantity, on parent toggle and on every parent quantity change (only children already selected are resized). Add-on lines with a `price_override` treat the override as their list price: `buildChildAddonCartItem` and `repriceCartFromCatalog` both set `original_unit_price = unit_price = max(0, price_override)`, so a catalog repricing pass never shows a phantom discount on them.

### Stock quantity reconciliation and the `sync_reconciliation` movement type (2026-10-02)

**Health Sync is OFF as of 2026-10-10 and the section below is history, not
current behaviour.** `POST /app/sync/reconcile-quantities` answers 410 for
every caller (`config/dumos.php`'s hard-off `health_sync_enabled`), because one
run from a half-rebuilt till removed 13,104 real units from a live store — see
`docs/KNOWN_BUGS.md` A-214/A-213 and `docs/FIXED_BUGS.md`.

**The UI control is gone as of 2026-10-10.** The Health Sync card and its
confirm dialog are out of `components/settings/data-settings-sync-maintenance.tsx`
(which now only carries Force Full Resync), and
`handleReconcileStockQuantities` is out of `hooks/use-settings-sync.ts` and the
whole prop chain through `data-settings.tsx` and the data panel. Two confident
descriptions and a confirmation step in front of a feature that answers 410 is
worse than no control: the user reads that it works, clicks through, and is
then told it is retired. **What deliberately remains:** `reconcileStockQuantities()`
itself, the `window.__reconcileStockQuantities` DevTools hook for a support
session, and every regression test over them — the endpoint still exists behind
`health_sync_enabled`, so the code path and its guards must stay honest for the
day the `opening_quantity` work restores it. Re-adding a user-facing button is
part of *that* work, not a separate decision.

Two client-side rules survive
and must stay even if the endpoint is ever restored: the pre-flight requires
`movementLogIsComplete()` (exported from `sync-engine/stock-auto-heal.ts` —
a succeeded sync round is **not** a complete one, and a device mid-rebuild
reads 0 for every batch whose movements have not replayed yet), and the
refusal must be visible to the owner, never swallowed. Restoring the endpoint
is the spec's `opening_quantity` work, not a config flip.

The server never accepts a pushed `stock_batches.quantity`: it zeroes it on
INSERT, strips it on UPDATE, and only moves it by replaying
`stock_movements` deltas. A batch whose opening stock never produced a
movement row (a bulk import predating `a36b00e7`) therefore sits at
server-side `quantity = 0` forever and cannot self-heal. `A-148` adds the
one repair path:

- **`reconcileStockQuantities()` (`lib/db/sync-engine/reconcile-quantities.ts`)**
  first runs a real `sync(true)` (push then pull) and throws if that fails,
  then posts every local non-deleted batch for the active store as
  `{id, quantity}` to `POST /app/sync/reconcile-quantities`, and the server
  decides what to correct. Its only remaining caller is
  `window.__reconcileStockQuantities` in a support session. Never call it
  automatically or on a timer: it asserts *this* device's quantities as
  authoritative, so the forced sync exists specifically to catch this device
  up on every other device's movements first — it narrows, but does not
  eliminate, the risk of a stale device overwriting correct server data with
  its own outdated numbers. A device that's been offline long enough to miss
  real stock changes can still get this wrong; this is a deliberate,
  accepted tradeoff for a rare, human-triggered repair action, not an
  automatic one.
- **No interlock on `reconcileStockQuantities()` (2026-10-08).** One was built
  — refusing when any batch's `quantity` disagreed with the sum of its own
  `stock_movements` — and withdrawn in pre-merge review. The motivation was
  real (such a device would push wrong numbers and have the server adopt them
  as permanent `sync_reconciliation` movements; on the A-191 store that was
  83,990 units over a true 47,072), but a `diverged` verdict is not a reliable
  proxy for "this device is wrong": a batch floored at 0 by an oversell, and a
  legacy A-148 batch with any sales against it, both read as diverged. The
  guard therefore threw for the whole store, permanently, and Health Sync is
  the *only* repair A-148 batches have. `foldStockQuantities()` now exists,
  which was the original precondition — but it is not sufficient, because the
  false-divergence shapes above are what made the guard unsafe, not the
  absence of a repair. Do not reinstate it.
  The classifier was corrected for both cases anyway — see
  `sync-engine/stock-integrity.ts` — because they also produced false
  divergence reports. Detection ships; enforcement does not.
- **Each correction is a real, permanent record**, never a silent rewrite: a
  `stock_movements` row with `movement_type = 'sync_reconciliation'` and the
  signed delta, plus one summary `ActivityLog`
  (`STOCK_QUANTITY_AUTO_RECONCILED`) per store on the server. An earlier
  draft suppressed the record entirely and was correctly rejected as
  audit-log tampering. Do not reintroduce that.
- **Which views exclude it, and why.** It's a sync correction, not a stock
  event, so it is scoped out of the owner's casual lists the same way a
  Sales report doesn't list Returns — not hidden from the audit trail.
  `getStockMovements()` (`lib/db/local-database.ts`), `getProductHistory()`
  (`lib/db/queries/products.ts`) and the dashboard recent-activity feed's
  movements query (`getDashboardOverviewData()` in
  `lib/db/queries/reports.ts`) each carry an explicit
  `movement_type NOT IN (…)` built from `HIDDEN_MOVEMENT_TYPES` /
  `HIDDEN_MOVEMENT_TYPES_SQL` (`lib/db/movement-types.ts`) — the first three
  surfaces found to have no type filter at all, and the last two were only
  caught on review after the initial implementation missed them. **The list
  is the point: a single constant was not enough** — the A-214 repair's
  `sync_reconciliation_reversal` rows were in none of the three until A-221,
  so 146 movements reading "A-214 repair: reverses Health Sync …" would have
  appeared in the owner's movement list, dashboard feed and product
  histories, which is exactly what A-148 went to trouble to prevent ("staff
  think they're being accused"). A new sync-bookkeeping movement type goes in
  `HIDDEN_MOVEMENT_TYPES` and nowhere else. Old bundles in the field can
  never be fixed and will show those rows. `getStockAdjustments()`
  and `getStockMoM()`'s added/removed-value sums already exclude it through
  their own `= 'adjustment'` / `IN (...)` allowlists. If you add a new
  `stock_movements` query with no type filter, assume it needs this
  exclusion too — check, don't assume it's covered. The platform admin's own
  `stock_activity.movements` count deliberately still counts it — the
  "don't alarm the owner" requirement is about the owner's screens, not the
  admin's internal tooling.
- **`pull.ts` has no `sync_reconciliation` special case — on purpose.** The
  first version did (`data.movement_type !== RECONCILIATION_MOVEMENT_TYPE`,
  skipping the delta for every device), and it was wrong: it also stopped
  every *other* device of the same store from ever receiving the correction,
  since the skip applied regardless of which device was pulling. A second
  till would pull the movement row but never replay it, drift further from
  the truth, and could even push its own stale number back up on its next
  reconcile — flipping the server's real quantity depending on who last
  pressed the button. The actual fix: `reconcileStockQuantities()` inserts
  its own copy of each returned movement locally as already-synced
  (`_synced = 1`) *before* this device's next pull ever sees the server's
  echo of that same row. That device's pull then hits the ordinary
  `exists.length > 0` UPDATE branch — which, like every movement type,
  never replays a delta — while every other device (which never had the
  row) hits the INSERT branch and applies it normally, exactly like a sale
  or adjustment would. If you ever find yourself adding a movement-type
  check back into pull.ts's delta-application `if`, stop: the fix belongs in
  whichever code creates the row, by seeding it locally first, not in the
  generic pull path. The constant lives in `lib/db/movement-types.ts`.
- **Known residual gap (accepted, not fixed).** Between the server's
  response arriving and the local insert in `storeReconciliationMovementLocally()`
  completing, the movement exists server-side only. A device crash or killed
  tab in that exact window means this device's next pull takes the INSERT
  branch and replays the delta onto itself once — a narrow, human-triggered
  case, and self-correcting: a second "Health Sync" run detects
  the new mismatch and writes a correcting movement. Not worth a two-phase
  commit for a rare support action.

### Per-device sync visibility: `X-Device-Label` (2026-10-02)

Every sync request already carried an opaque `X-Device-Id`
(`lib/utils/device-id.ts`, a random `DRX-XXXXXXXXX` persisted in
`localStorage`), used server-side only to correlate requests to one physical
device — meaningless to a human reader. `X-Device-Label`
(`lib/utils/device-label.ts`), sent alongside it on every `push`/`pull`/
`counts`/`reconcile-quantities` call, adds a best-effort human-readable name
(e.g. "Chrome on Windows", "Desktop App (macOS)") derived from
`navigator.userAgent` and `isTauri()`. Backs the admin panel's Store Staff
list showing which device a staff member last synced from — see
`laravel-server/AGENTS.md`, "Per-device sync visibility", for the server
side. Best-effort UA sniffing only: never use it for anything
security-relevant or correctness-relevant, unlike `X-Device-Id` itself.

`X-App-Version`/`X-Build-Sha` (from `lib/constants.ts`) ride along on the same
calls since 2026-10-10. Also self-asserted and for attribution only — but keep
them: A-214's asserting bundle could not be identified after the fact because
nothing on a sync call named it (the Sentry `build_sha` comes from the error
logger, not from sync).

### `ServerSelector` is also reachable from Settings > Data, not just the landing page (2026-10-02)

`components/ui/server-selector.tsx` (the dev-only dropdown that repoints the
API host, persisted to `localStorage` via `BaseApiClient.setBaseURL()`) was
only ever mounted on `app/page.tsx`, the pre-login landing page. A device
that's logged in before skips straight to `/dashboard` (see that page's own
comment) and never sees it again — so once signed in, there was no way to
fix a misconfigured server URL without logging out first, which is itself
confusing if you don't know this component lives there. It's now also
rendered in `components/settings/data-settings.tsx`'s "Developer" section
(same component, no new logic — it already self-hides outside
`NODE_ENV !== "production"`). Don't add a second URL-picker; reuse this one
if a third place ever needs it.

### The `stores` prune, and how a store disappears (2026-09-29)

**Reported live**: a two-store owner's device showed both stores in the
header switcher, then showed only one, alongside a stuck/pending sync
indicator. The switcher reads `getAllStores()` (`WHERE _deleted = 0`), so
"a store vanished" means something wrote `_deleted = 1` locally. The only
thing that does that is `pull.ts`'s `stores` prune.

**The prune's premise was wrong in one specific, ordinary situation.** It
soft-deletes a live local store the pull response's `stores` list omits,
on the stated premise that `stores` is "always a full, unfiltered snapshot
of every store this account owns". It is not: `SyncController::pull()`
scopes it through `resolvePullTenantScope()`, whose `$ownedStoreIds` is
`[$user->store_id]` for **any user carrying a store_id** — i.e. every staff
account — and only `Store::where('user_id', $ownerId)` for a store_id-less
owner identity. So a pull on a cashier/manager session legitimately returns
one store, and the prune read that as "the server confirmed the owner's
other store is gone". Pinned server-side by
`SyncEndpointTest::test_pull_sync_stores_snapshot_is_narrowed_to_a_staff_users_own_store`.
`pull.ts` now skips the prune entirely unless the stored user snapshot has
no `store_id` (`storesSnapshotIsAccountWide()`); an unknown identity (no
stored user at all, e.g. the onboarding setup pull) still prunes, which is
the original pre-cloud-link reconcile case.

**And a wrongly-pruned store could never come back.** The prune ignored
the pending-local-edit rule the row-apply branch three lines above it
obeys: a store with an unpushed `_sync_queue` row is exactly the row every
later pull *skips*, so the `_deleted = 1` written by the prune was never
cleared again by a correctly-scoped snapshot. A pending queue row on
`stores` is not exotic — `backfillDefaultGroupPermissions()` and
`ensurePermissionGroupsSeeded()` both `update("stores", …)` on login, as
do the store-profile, loyalty and fleet writes. Prune candidates now
exclude any store with a pending `stores` queue row.

Both guards fail closed, matching the direction this code already prefers:
a stale entry lingering in the switcher beats losing sight of a real store.
Tests: `__tests__/store-prune-fails-closed.test.ts`.

**A third, older guard: only a locally *empty* store is ever pruned.** A
store the server does not currently recognize is still not safe to hide if
it is the one this device's whole local history is attributed to (e.g. the
original pre-cloud-link store). Emptiness is checked against every
`STORE_SCOPED_TABLES` entry, not just products/sales — a store whose only
local data is expenses or customers deserves the same protection. Each
table is filtered through `columnExists(t, "store_id")` first, because most
of those columns arrive via `initDatabase()`'s runtime `ALTER TABLE` pass
rather than the base schema: on a device that has not run it (or a test
harness that bypasses it) the query would throw `no such column: store_id`
and roll back the *entire* pull transaction instead of merely skipping that
one table's check.

**Still open, same incident, not fixed here.** A push rejected `forbidden`
(`SyncController::push`'s `authorizeChangeTarget` — e.g. a staff session
draining a queue row the owner left behind for a store outside that staff
member's scope) is **retryable**, and correctly so: the same frozen payload
succeeds once the owner signs back in, unlike the `permission_denied`
class, which is why the H1 fix's terminal handling should *not* be widened
to cover it. But the row then sits in `_sync_queue` indefinitely (backoff is
capped, never abandoned), which is both the stuck sync indicator and — via
the pending-local-edit skip — a record that stops being pulled at all for as
long as it sits there. The general "a permanently-parked queue row silently
freezes its record's pulls" problem is unaddressed.

This paragraph has since been tested rather than merely asserted. A-165 was
logged proposing exactly the widening it warns against, and was reverted when
the transient shape above turned out to be real and reachable in current code
(`resolveOwnershipIdentity()` narrows a staff session to one store;
`clearDatabaseForNewStore()` only runs when none of the device's stores belongs to the account being linked). The
unbounded parking — not the retry classification — is the live defect, now
tracked as A-165 in `docs/KNOWN_BUGS.md`.

A-167 then asked whether `permission_denied`'s own settle has the same hole,
and the answer was yes — but the fix is server-side, so nothing in this file
changes. `PushPayloadNormalizer::normalizePushPayload()`'s explicit-`store_id` guard
now reports `forbidden` when the named store is another *live* store of the
same tenant owner (a refusal only this narrower session makes, which the
owner's session would accept) and keeps `permission_denied` only when no
session of the account could ever accept it — another tenant's store, a store
that does not exist, or a soft-deleted one. So `permission_denied` from
*that one guard* is now genuinely absolute, and the terminal-and-settle
treatment is sound for it; do not add `forbidden` to either set. The
`permission_groups` privilege-check throws elsewhere in `normalizePushPayload()`
are a separate, still session-relative case, deliberately left unfixed — see
`docs/KNOWN_BUGS.md` A-168. See `docs/FIXED_BUGS.md` A-167.

## Whole-row requeues must never send a `null` (`lib/db/requeue-payload.ts`)

Two paths rebuild a sync payload from a `SELECT *` rather than from the write
that produced the row: `requeueOrphanedRows()` (`lib/db/reconcile-identity.ts`)
and the `window.forceSyncAllData` debug path (`lib/db/local-database.ts`).
Both must serialize through `serializeRequeuePayload()`, which strips every
null-valued key, and a third such path must use it too rather than calling
`JSON.stringify(row)` itself.

The reason is a schema asymmetry that exists across many columns, not just
the one that surfaced it: several columns are nullable here and NOT NULL with
a server-side `DEFAULT` in MySQL. An original INSERT that simply omitted the
key let the server apply its default, which is why those rows synced fine for
years; a requeue that resends the same row as `{"col":null}` becomes an UPDATE
server-side, `forceFill`s a literal null and is rejected outright, so the row
retries forever. `stock_batches.cost_price` is the case that hit production
(507 legacy rows on one device — see `docs/FIXED_BUGS.md` A-128, which also
added the `zeroNullStockBatchCostPrices()` local repair in
`schema-migrations.ts`). Dropping the key restores the original, working
behaviour: absent means "server, use your default."

## What counts as a reportable API error (`lib/api/base-client.ts`)

`UNREPORTED_STATUSES` (401, 410) is the list of statuses that are a *deliberate
server decision*, not a fault. They never POST to `/logs/client-error` and they
log at `console.warn`, not `console.error`, so they do not file a Sentry issue.
410 is on the list because A-213's retired Health Sync endpoint refuses with it
by design: every press would have filed an issue for the endpoint working
exactly as intended. Add a status here only when the server returning it means
"no, on purpose" for every caller.

Found while doing that: the `catch` block used to decide whether a thrown error
was already reported by string-matching `"HTTP error!"` on the message. Any HTTP
error whose body carried a `message` therefore failed that match and was
reported a *second* time as a status-0 network error — so every 4xx/5xx with a
server message produced two reports, one of them misattributed. It now reads the
`status` the response path stamps on the thrown error, which is the fact it was
trying to infer.

## What reaches Sentry (2026-10-19)

**Wiring (2026-08-14).** Sentry initialises only in `instrumentation-client.ts`.
`client/` is a static export with no server runtime in either deploy target, so
there are deliberately no `sentry.server.config.ts`, `sentry.edge.config.ts` or
`instrumentation.ts`: the `@sentry/wizard` generates them and they break the
build or ship dead code. The `GlobalHandlers` integration is filtered out
because `error-logger.ts` + `GlobalErrorListener` is the single capture choke
point; a second `window.onerror` hook would double-report. `withSentryConfig`
uploads source maps only when `SENTRY_AUTH_TOKEN` is set (CI secret), and both
`deploy-client.yml` and `release.yml` set the DSN and environment.

The owner pays for Sentry per event and was pushed to the edge of his quota by
events that were **not faults**: ~3,450 of one week's ~3,700 came from two
already-fixed bugs firing per row, and the rest included a success report, a
measurement and a deliberate telemetry ping, each opening its own issue.

**A `captureMessage` at `level: "info"` still creates an issue and still
bills.** Lowering the level is not a fix. There are exactly three destinations,
and every new report has to pick one:

| Destination | What goes there | How |
|---|---|---|
| A Sentry **issue** | A genuine fault: something is wrong and nobody asked for it to happen. | `logCrash(error, isFatal, context)` with no `informational` flag. |
| A Sentry **breadcrumb** | Context that is only worth having *if a real error follows in the same session*. Costs nothing on its own. | `logCrash(..., { informational: true })`, or `Sentry.addBreadcrumb` directly. |
| The **local crash table only** (`feedback`) plus the `/logs/client-error` POST | Successes, measurements and anything the owner reads deliberately rather than being alerted by. | Same `informational: true` — it still writes the row and still POSTs; only the issue is suppressed. |

`CrashContext.informational` is the one switch. It does **not** mean "less
important": it means "this is not a fault". Current users:

- `stock-auto-heal.ts` — always. "Stock auto-heal corrected N batch(es)" is a
  **success** report; the audit row the fold writes is the record.
- `health-check.ts` — `informational: !givingUp`. "This device is behind the
  server" is a measurement and a resync is already being triggered. Giving up
  after `MAX_NON_IMPROVING_RESYNCS` is a genuine fault and still files an issue.
- `device-report-command.ts` — a breadcrumb, no issue. A super admin *asked*
  for the report; the `sendDiagnosticsReport` POST is the channel that delivers
  it (it lands as a support ticket) and is the only one that can confirm
  delivery, so it is also the only one named in `delivered_to`. Dropping the
  Sentry send loses nothing: the full report string already goes to support.

### One event per fingerprint per throttle window

`logCrash` throttles both report paths per crash fingerprint, with **two
different windows**:

- `REPORT_THROTTLE_MS` (5 min) — the `/logs/client-error` POST, unchanged.
- `SENTRY_THROTTLE_MS` (60 min) — the Sentry event. New.

The Sentry send used to be unthrottled, on the reasoning that Sentry groups
repeats itself. True, but grouping is not billing: 2,896 events on one issue is
2,896 events charged. The window is an hour rather than five minutes because
the loudest sender is **deliberate**: an exhausted rewind budget reports once
per *sync round* for ever and A-229/A-256 chose that on purpose, so a 5-minute
gate would barely have dented it. An hour still lets a device that cannot
converge keep saying so.

Consequence worth knowing: **Sentry event counts are now throttled samples,
not occurrence counts.** The real count is `feedback.occurrence_count` on the
device and in the admin panel's crash table. Both maps are in-memory and reset
on reload, so a crash loop that survives a reload gets one fresh event per
reload.

The fingerprint is `area|message|first stack line`, so **a record id in the
message defeats the throttle** — N records means N fingerprints means N
issues. That is why `pull.ts` reports its skipped records through
`summarizeSkippedRecords()` (`pull-skip-report.ts`): one report per run naming
the count and the tables, with a bounded sample of ids in the context. A pull
page can skip up to the server's 500-row cap per table, so the loop it replaced
could file 500 issues from one round. Anything else that reports per row, per
batch or per page belongs behind the same shape.

The `unresolvedDeltas` loop in `pull.ts` is deliberately still per movement: a
stranded batch is a real, individually-actionable bug and the count is small.
It relies on the shared throttle to collapse the same movement recurring across
rounds.

### Environment gating (`lib/utils/sentry-config.ts`)

`resolveSentryGating(dsn, environment, nodeEnv)` is the only place that decides,
and `instrumentation-client.ts` is its only caller:

| Build | `NEXT_PUBLIC_SENTRY_ENVIRONMENT` | Result |
|---|---|---|
| `next dev` | anything | off (`NODE_ENV === "development"`) |
| local `next build` | unset | off, tagged `local` — **never** `production` |
| `deploy-dev.yml` | `development` | on, `sampleRate` 0.1 |
| `release.yml` / `deploy-client.yml` | `production` | on, `sampleRate` 1 |

Dev stays **on but sampled** rather than off: a regression caught on dev is one
that never reaches a till, and both environments share one DSN/project so dev
noise spends production's quota. Sampling keeps the signal and takes the volume
out; the `environment` tag makes it filterable either way. A missing DSN is
still a safe no-op — `device-report-command.ts` relies on that.

Default used to be `environment || "production"`, which meant a local or
unlabelled build filed its events against production. It is now
`|| "local"`, which also disables it.

**An already-shipped bundle keeps its baked-in behaviour.** This is all
build-time config compiled into the static export, so a device running an old
bundle keeps sending unthrottled, unsampled events at whatever environment it
was built with until it is updated. The quota relief arrives as devices update,
not at deploy. Nothing here is a server-side kill switch.

## Cloud setup/registration network calls: `withNetworkRetry()` (`lib/api/retry-on-network-error.ts`)

The first-run cloud account creation/link flow (`app/setup/use-onboarding.ts`'s `handleRegister()`/`handleCloudRestore()`, and `linkCloudAccount()` in `lib/context/auth-context.tsx`, which Settings' cloud link dialog still uses) wraps its `apiClient.register()`/`getStores()`/`login()` calls in `withNetworkRetry()`: up to 3 attempts with exponential backoff, against the Namecheap shared-hosting server flagged for occasional slowness (root `.agents/AGENTS.md` §7). This is the one place in `client/` this pattern is used — day-to-day PIN login never leaves local SQLite, and the sync engine's push/pull already has its own background retry/backoff that doesn't block a spinner the user is watching.

- **Retries only on a true network failure** (a thrown error with no `.status` — `base-client.ts`'s `request()` never attaches one unless an HTTP response actually came back). Never retries on any HTTP status, including a 5xx: a real response means the server already decided the outcome, and blindly retrying a 500 from a genuine unique-constraint race (see below) would just burn the shared `throttle:auth` rate limit (5/min, shared across `/login`/`/register`/password-reset) for a request that can never succeed.
- **`handleRegister()`'s brand-new-account branch self-heals a 422 "email already taken."** That error almost always means an earlier attempt from this same flow already succeeded server-side and only the response was lost (dropped connection, a retry that gave up) — not someone else's account. Instead of dead-ending (every further attempt would re-422, and the cloud-restore fallback also dead-ends with "no stores found" until a store exists locally), it transparently calls `apiClient.login(email, password)` with the same credentials and continues the normal flow against whatever store the cloud account actually has. A genuine wrong-password/different-account case still surfaces its real error normally (login 401s instead of 422ing).
- **Why no idempotency key is needed for `/register` itself:** `users.email` has a real DB unique index (`laravel-server/database/migrations/0001_01_01_000000_create_users_table.php`), not just an app-level check, so a retry can't double-create an account. Registration is also now wrapped in one `DB::transaction` (`RegistersAccounts::register()`), so a mid-flight failure can't leave an orphaned user row with no store either — see `laravel-server/tests/Feature/RegistrationTransactionTest.php`. Both of these were missing before this was investigated; without them, "safe to retry" would have been wrong.
- **Not safe to generalize blindly:** a call with side effects beyond "create this exact resource once" (payment capture, anything without a unique-constraint backstop) still needs its own idempotency key before wrapping it in retries — `withNetworkRetry()` only changes *when* a request is retried, not whether retrying it twice is safe.
- **Known stacking edge case, not fixed:** the register→login self-heal means a worst case of 3 register attempts + 3 login attempts = 6 requests against the shared `throttle:auth` bucket (5/min), on a device that's already failing every attempt with a genuine network error. The 6th request 429s (a real status, so it isn't itself retried) rather than looping, but the user sees a rate-limit error instead of the underlying network message. Accepted: narrowing retry counts to dodge this rare compounding case would weaken the common case it exists for.

## Sign-in links: `/start#key=…` and `/start/<slug>` (`app/start/use-sign-in-link.ts`)

`/start` signs a browser into a store from a demo key, a one-time onboarding key (both in the `#key=` fragment) or, on non-production servers only, a demo store's memorable slug in the path (`/start/demo-pharmacy`). `readLinkCredential()` turns the URL into a `SignInLinkCredential` (`{ key }` or `{ slug }`, exported from `lib/api/client.ts`) that `peekDemoLink`/`consumeDemoLink` post as-is, so both forms share the peek, "another store already on the browser" confirmation and cloud-restore path. The slug is not secret, so it stays in the address bar; the key is stripped before the network call.

- **No `app/start/[slug]` folder.** `output: "export"` cannot prerender arbitrary slugs (a dynamic segment needs every value in `generateStaticParams()`), so `public/.htaccess` rewrites `^start/[a-z0-9-]+$` to `/start.html` and the hook reads the slug from `window.location.pathname`. The app router hydrates the `/start` tree and keeps the browser URL. `next dev` has no such rewrite, so `/start/<slug>` 404s locally; test it against an Apache-served build (dev server).
- Covered by `__tests__/start-link-sign-in.test.tsx`. Server rules and why slugs are dev-only: `docs/ADMIN_IMPERSONATION.md#demo-login-links`.

## Store switch guard: linking a device never deletes unsynced sales by accident (2026-12-29)

Setup's cloud sign-in (`app/setup/use-onboarding.ts`), a brand-new registration on a used device (`use-onboarding-register.ts`), `/start` links and Settings' cloud link (`components/settings/cloud-link-dialog.tsx`) all end in `StoreSwitchConfirmDialog` before `clearPreviousStoreFromDevice()` wipes the device. Decisions: DEC-036, DEC-069.

- **Settings' cloud link and the "Someone else" email sign-in (A-520, DEC-069).** Both used to save the new account's token straight away. `linkCloudAccount()` (`lib/hooks/use-cloud-link.ts`) and `performLogin()`'s cloud-password path (`lib/context/auth-login.ts`) now first call `checkDeviceDataAgainstAccount(token, user.store_id)` (`lib/device-data-owner.ts`, originally `localStoresOutsideAccount()`), which treats a local store as the account's when `GET /stores` lists it (owned) or when it is the login user's `store_id` (staff, whom `/stores` does not list); a never-pushed store follows the DEC-089 rule below. If any local store qualifies, nothing changes from before. Otherwise no token is saved: Settings returns `storesToReplace` and shows `StoreSwitchConfirmDialog` (same guard, Sync first with the old token, PIN-gated delete); confirming wipes the device, clears the token, logs out and full-reloads to `/login?tab=setup&step=cloud`, where the user signs in again and picks the store, because Settings has no store picker or first-pull progress. The email sign-in just refuses with a message pointing at Setup.
- **Re-link codes take the same check (DEC-087).** `consume` already refuses unless the device's `X-Store-Id` is the code's store (and refuses a till with none), but `X-Store-Id` is the stored active store in `localStorage`, not proof of what the local database holds. `linkWithRelinkCode()` therefore runs the same check with `response.store_id` before saving the token and returns `storesToReplace` on a mismatch, so Settings opens the same `StoreSwitchConfirmDialog` (target "another store"). The code is spent by then; after a confirmed wipe the device needs the owner's sign-in in Setup, because a blank till has no `X-Store-Id` for a new code. An older server without `store_id` falls back to `GET /stores`, which lists the code store for its owner.
- **The unadopted token is held, retried and then signed out (DEC-089).** Both Settings paths return through `holdCloudToken()` (`lib/cloud-link-pending.ts`), which keeps the token in a closure, never in storage, and hands `CloudLinkDialog` a `pending` with `check()`, `adopt()` and `discard()`. A "cannot verify" result sets `canRetry`; the dialog shows the message and its submit becomes **Try again**, which calls `check()` again with the same token, so a spent re-link code is not needed twice. `discard()` runs on Cancel, closing or unmounting the dialog, cancelling either confirm dialog and a confirmed wipe, and calls `revokeThrowawayToken()` (`lib/api/throwaway-token.ts`): `POST /logout` with that token in the background, two tries, 401 counts as done, then a secret-free `logCrash` (area `cloud-link`). The device's own token is never sent. After a confirmed wipe the link is not continued with the held token: Setup is reached by a full reload, which would need the token persisted, and Settings has no store picker (DEC-069), so the dialog says the code is used up and the owner's sign-in is needed. The "Someone else" email sign-in (`refuseUnlessDeviceDataFits()`, `lib/context/auth-login-device-check.ts`) signs a refused token out the same way (area `email-sign-in`). `/logout` runs the server's `endLineage()`, which only touches `till-rotated` grace tokens of the same user on this device id.
- **A never-pushed store only goes silently to an account with no stores (DEC-089).** `checkDeviceDataAgainstAccount()` (`lib/device-data-owner.ts`, which replaced `localStoresOutsideAccount()`) returns `fits`, `replace` or `upload`. It settles `fits` locally when the login user's `store_id` is a local store, else calls `GET /stores`. A queued `stores` `INSERT` used to count as the account's without asking, so another account's re-link code or sign-in adopted the device and sync pushed that store and its sales into it. Now, when every local store is never-pushed, an account with no stores (`[]` and no `store_id`; staff get `[]` from `/stores`, so a staff `store_id` counts as having a store) still links silently, and any other account gets `upload`: Settings shows `DeviceUploadConfirmDialog` (`components/settings/device-upload-confirm-dialog.tsx`; account email, store names, `getUnsyncedSummary()`'s "N sales haven't synced", **Upload to this account** adopts, **Cancel** discards), and the email sign-in refuses and points at Settings. A device mixing a pushed store of another account with a never-pushed one gets `replace`. This check now needs `GET /stores` for a never-pushed store, so a failure there is "cannot verify" instead of a silent adopt.
- **A failed `GET /stores` means "cannot verify" (DEC-087).** `checkDeviceDataAgainstAccount()` checks the local answer first (the account's own `store_id`) and calls `GET /stores` only when they don't settle it, so staff of the device's store still sign in when it fails. When only that call could tell and it fails (network, or any refusal), it throws `CANNOT_VERIFY_ACCOUNT_MESSAGE` ("Couldn't check this account against the data on this device. Connect to the internet and try again."), and no token is saved, nothing is wiped. Staff tokens may call `/stores` (it returns the caller's owned stores, `[]` for staff).
- **Which links wipe.** Setup keeps the device's data when any local store is one of the signing-in account's stores (`deviceDataBelongsToAccount()`, `lib/device-data-owner.ts`): picking another branch already on the device, or a branch of the same account that is not on it yet, just switches the active store and syncs. Before this, only `localStores[0]` was compared, so on a two-branch device picking the second branch wiped both. `/start` only learns the link's own store, so it skips the dialog when that store is any store on the device and asks otherwise.
- **The new token stays in memory until the wipe is confirmed.** `handleCloudRestore()` calls `apiClient.login()` and `getStores(token)` with the new token in the `Authorization` header and keeps it in React state (`pendingToken`); `linkWithToken()` saves it only when the data is kept or the wipe is confirmed. Registration keeps `response.token` on `PendingNewRegistration` and `finishNewAccountSetup()` saves it. Cancel, or closing the app while the dialog is open, leaves the old token in storage. This matters beyond the dialog: a push of the old store's rows under another account's token is refused `permission_denied`. Before A-520 `push-response.ts` dropped those from the queue and settled them silently; sale rows are now parked instead (see "A sale is never dropped on `permission_denied`" under the sync engine), but every other table is still dropped.
- **The dialog counts locally, offline.** `getUnsyncedSummary()` (`lib/db/queries/unsynced-summary.ts`) reports sales (queued `INSERT`s plus sales the cloud refused, i.e. unresolved `_sync_conflicts` rows other than `version_conflict`/`stale_timestamp`/`online_order_duplicate`), their `total_amount` sum in the store's currency, and other changes (the sync activity view's `VISIBLE_CHANGE_SQL`, so a sale's own lines, stock movements, audit logs and crash reports are not counted again). Parked refusals stay in `_sync_queue`, so they count too.
- **Flow (`lib/hooks/use-store-switch-guard.ts`).** Nothing unsent: today's short confirm. Anything unsent: "N sales haven't synced", with **Sync them first** (runs `sync(true)` with the old token, so the sales go to the old store, then continues if the queue is empty) and **Cancel**. **Delete and continue** appears only after a sync was tried and left something unsent, and needs the PIN of an active local `admin`/`store_owner`/`super_admin` (`isOwnerOrAdminPin()`), throttled by `login-lockout.ts` under its own key. Every path re-reads the summary right before calling `onConfirm`; the short confirm refuses if anything is now unsent, and the PIN path refuses if any number grew since it was shown.
- **Cancel is reported only by Cancel/Escape** (A-449): the dialog no longer uses `ConfirmDialog`, whose confirm also fired `onOpenChange(false)`. `cancelCloudRestoreSwitch()` no longer calls `logout()`; nothing was saved, so nothing needs undoing.
- Covered by `__tests__/store-switch-keeps-device-data.test.ts`, `__tests__/store-switch-unsynced-sales-dialog.test.tsx`, `__tests__/start-link-sign-in.test.tsx`, `__tests__/settings-cloud-link-store-switch.test.tsx`, `__tests__/email-login-keeps-device-token.test.ts` and, server side, `laravel-server/tests/Feature/SyncPushForeignStoreSaleRefusedTest.php`.

## Cross-module events and `localStorage`: `lib/events.ts` and `lib/storage-keys.ts`

Required, not optional — this is the fix for A-23 (`docs/FIXED_BUGS.md`), and
the pattern that keeps it from coming back.

**`lib/events.ts` owns every cross-module `CustomEvent` this app dispatches.**
`APP_EVENTS` holds the names, `AppEventDetails` holds each one's payload type,
and `emitAppEvent(name, detail)` / `onAppEvent(name, handler)` are the only
supported way to fire and subscribe. `onAppEvent` returns an unsubscribe
function, so a React effect can `return onAppEvent(...)` directly.

```ts
emitAppEvent(APP_EVENTS.syncCompleted, { updatedTables });
useEffect(() => onAppEvent(APP_EVENTS.syncCompleted, handleSync), [handleSync]);
```

Do **not** write `window.dispatchEvent(new CustomEvent("dumos_…"))` or
`window.addEventListener("dumos_…")` by hand. A new cross-module signal means a
new entry in `APP_EVENTS` plus its detail type in `AppEventDetails` — that is
what makes the payload shape visible in one place and the name impossible to
typo apart. (Genuine DOM events — `online`, `offline`, `pagehide`,
`visibilitychange` — stay on `window.addEventListener`; this module is only for
the app's own events.)

**`lib/storage-keys.ts` owns every `localStorage` key.** `STORAGE_KEYS` is the
registry; the shared, multi-module values also have typed accessors
(`getAuthToken`/`setAuthToken`/`clearAuthToken`, `getStoredUser`/`setStoredUser`,
`getRecentUsers`/`setRecentUsers`, `getStoredActiveStoreId`/
`setStoredActiveStoreId`, `getLastSyncTime`/…) plus `readJsonItem`/
`writeJsonItem` for the rest. The accessors never throw: a missing or corrupt
value comes back as the fallback.

**A stored timestamp is validated by its accessor, not by its readers (A-223).**
`getLastSyncTime()` returns `null` for anything failing
`Number.isNaN(new Date(v).getTime())`. It used to return the raw string, and a
single bad write (`"undefined"`) reached `formatDistanceToNow()` in
`sync-indicator.tsx` — which renders in the dashboard shell — so the whole app
showed the error boundary on every page. Guarding at the accessor means all
four consumers inherit it through null handling they already had. Any new
timestamp accessor added here does the same; a reader that parses dates itself
is the shape that caused this.

**The crash boundary's reset is deliberately hard to reach.**
`components/tauri/error-boundary.tsx` offers Reload as the only button;
"Reset App Data" is a small link that reveals an in-page panel naming what is
destroyed (local data *including anything not yet synced*) before the delete
is clickable. It uses plain component state rather than the house
`AlertDialog`, and talks to `indexedDB.deleteDatabase("keyval-store")` —
idb-keyval's default DB, where `core.ts` persists the sql.js binary — instead
of importing `resetDatabase()`, because this component runs after the app has
already crashed and must not pull the possibly-broken db module graph back in.
Do not make it a sibling button of Reload again: that layout, plus a
`window.confirm` that said "all local data" without saying it included unpushed
sales, is what A-223 turned a one-character storage corruption into.

No new bare string key, anywhere. A module-private key still goes in
`STORAGE_KEYS` and the module aliases it (`const PEEK_KEY =
STORAGE_KEYS.sidebarPeekEnabled`), so the registry stays the one place that
lists what this app puts in a user's browser storage.

Note the deliberate naming split: `storage-keys.ts`'s
`getStoredActiveStoreId()` reads the id the API client stamps on `X-Store-Id`,
while `core.ts`'s `getActiveStoreId()` resolves the id local queries scope to.
They are two different things and must not be conflated — them silently
disagreeing is the bug `auth-context.tsx` already carries a comment about, and
the reason A-23 was filed.

## PIN login yields a task before verifying (2026-10-13)

`pinMatches()` uses `bcrypt.compareSync` (pure-JS bcryptjs, cost 10), which
blocks the main thread for a few hundred ms. Called straight out of the
keypress handler, that block lands before the browser paints, so the 4th PIN
digit and the "Verifying..." spinner only appear once login has already
finished — the lock screen looks stuck on three digits. `attemptLogin()` in
`components/auth/lock-screen.tsx` therefore awaits `VERIFY_FEEDBACK_MS`
(75ms) before calling `login()`. The yield is what makes them paint at all;
the 75ms is additive padding on top of the verify, not a floor — the spinner
stays up until `login()` resolves, so the visible window is ~150ms on a
desktop CPU, above the threshold where a human registers it appeared. Tuned
by eye on a real desktop build; don't shrink it further without re-checking,
because a legacy *plaintext* PIN skips bcrypt entirely (`pinMatches()` still
accepts one) and leaves only the bare padding. Don't remove either part, and
note `useIsTouchDevice()` keys off
`(pointer: coarse)`, so DevTools device mode (touch emulation + CPU throttle)
is not a faithful reproduction of this screen's timing. Moving bcrypt to a
worker would remove the need for the yield, not for the hold.

## Lock screen and PIN entry behaviour (2026-12-29)

`LockScreen` (`components/auth/lock-screen.tsx`) is rendered by `/login` and
by `DashboardLockOverlay`; check both when changing it.

- **Wrong PIN feedback** is two states: `shake` (cleared after `SHAKE_MS`,
  drives the motion only) and `hasError` (the "Incorrect PIN" `role="alert"`),
  which stays until the next digit is typed (`handlePinChange` clears it when
  the PIN grows) or the user changes (`selectUser`). There is no toast for a
  wrong PIN. After a failure, `applyLockoutIfActive()` re-checks
  `login-lockout.ts`, since that failure may be the one that starts a lockout.
- **Thrown errors** from `login()` are either `login-lockout.ts`'s own lockout
  rejection (shown as the persistent countdown) or a real failure (sync
  timeout, DB not ready), surfaced by its own message in a toast. Both clear
  the PIN so the next 4th digit auto-submits again.
- **One submit path:** `InputOTP`'s `onComplete` fires whenever the controlled
  value reaches 4 digits, including from `PinPad`, so `PinEntry` does not pass
  `PinPad` an `onSubmit`. `PinPad.onSubmit` still exists for other callers.
- **Status line:** lockout notice, "Verifying..." and the error share one
  `min-h-5` row so the boxes and keypad don't move. Keep a single
  `role="alert"` on the screen.
- **Focus:** `PinEntry` refocuses the OTP input when a lockout ends
  (`autoFocus` only runs on mount). `PinPad` keys `preventDefault()` on
  `mousedown` so a tap never steals focus from the OTP input; `InputOTPSlot`
  only draws the active-box ring while that input is focused. The `id="pin"`
  on `InputOTP` is forwarded to the real `<input>`, which is what the
  `<Label htmlFor="pin">` resolves to.
- **Sizing:** `PinPad` keys pass `size={null}` to `Button` so its
  `pointer-coarse:h-11` / `size-11` and `[&_svg]:size-4` defaults don't apply;
  keys are 56 px circles, 48 px under `[@media(max-height:700px)]`. OTP slots
  add `first:rounded-xl last:rounded-xl` locally; the shared `InputOTPSlot`
  keeps its joined corners for `ConfirmDialog`. Slot borders use
  `border-muted-foreground/80` (≥3:1 on `--background` in light and dark).
- **Overlay fit:** `DashboardLockOverlay` centres its card with `sm:my-auto`
  on the child, never `justify-center` on the scrolling parent (that pushed
  the top of a tall card out of reach). `AuthCardShell`'s overlay variant has
  no height cap on phones (it fills the screen) and on `sm+` is capped to the
  viewport minus the overlay's padding; its phone-only logo hides under
  `[@media(max-height:700px)]` so the PIN screen and keypad fit at 360×640.
  The page variant keeps `max-h-[85dvh]`.
- **Profile picker (`user-selection.tsx`):** avatar accents come from
  `avatarAccentFor(user.id)` in `lib/utils/recent-user-display.ts`, used by
  the picker and `PinEntry`, so a colour follows the person, not the list
  position (recent users are newest-first and reorder on every sign-in).
  Duplicate first names get the last initial (`pickerDisplayNames`). The
  remove ✕ reveals on hover with a fine pointer; on a coarse pointer it is
  `display:none` until "Manage" is on, then 44 px. While managing, tiles are
  disabled so a tap can't sign in. 0 users lay out like 1 so "Someone else"
  stays centred. The muted store line reads `useOptionalStore()` (the picker
  also renders outside `StoreProvider` in tests); the app has no separate
  branch entity, so it shows the store's `name` and `location`.
- **Lock action:** `useAccountActions` has a `lock` action above "Switch
  Account" that calls `useAutoLockStore.lock()`, the same as `useLockShortcut`
  (Ctrl/⌘+L). The desktop dropdown shows the shortcut; the touch drawer and
  mobile More drawer do not.

## Owner PIN reset from the lock screen (2026-12-29)

"Forgot PIN?" in `components/auth/pin-entry.tsx` opens `PinResetDialog`
(`components/auth/pin-reset-dialog.tsx`) when the selected profile's role is
`store_owner` (`canResetOwnPin()`); every other role keeps the "ask an admin"
help dialog. The button stays enabled during a PIN lockout. The logic lives in
`lib/hooks/use-pin-reset.ts` and `lib/api/pin-reset.ts`, not in
`auth-context.tsx` / `auth-login.ts`, which are near the 350-line limit.

- **Only the PIN changes.** `resetPinWithPassword()` uses plain `fetch`
  (`postWithToken()` in `lib/api/throwaway-token.ts`), not `apiClient`:
  `/login` for a throwaway token, `/profile/set-pin` with it, then
  `revokeThrowawayToken()` in a `finally`, started in the background so the
  result returns as soon as the PIN is saved instead of waiting up to 2 x 15 s
  for `/logout` (DEC-089). The device's stored token, cloud link,
  active store and local data are never touched, and the password never
  reaches `apiClient`'s request log or any storage. No `device_id` is sent; see
  laravel-server/AGENTS.md, "`POST /profile/set-pin`" (sending the till's id
  would let `/logout` end the till's grace token; the possible new-device
  email is kept, DEC-087). A failed `/logout` (network or non-2xx other than
  401) is retried once, then logged with `logCrash` (area `pin-reset`, no
  token or password); the reset itself still counts as done.
- **The account must be the profile.** If the signed-in id differs from the
  profile's id, nothing is saved, the token is logged out and the dialog says
  "That login isn't for [first name]".
- **Server first, then this device.** After the server saves,
  `mirrorServerResetPin()` writes the new hash for that one user with a raw
  `UPDATE`, not `update()`: the server has bumped `_version`, so a queued push
  at the old version would come back as a `version_conflict`. If the local
  write fails, the next pull brings the server's hash down, and `login()`'s
  PIN-mismatch recovery sync does that straight away on a cloud-linked device.
- **Counters.** Wrong passwords use the login-lockout store under the key
  `pin-reset:<user id>`, separate from the PIN counter (keyed by username). A
  successful reset clears both, logs `PIN_RESET` (no PIN, no password) and
  signs the owner in with the new PIN through the normal `login()`.
- **Offline** (or the request cannot reach the server) the dialog says
  "Connect to the internet to reset your PIN." Normal PIN unlock stays offline.

Pinned by `__tests__/owner-pin-reset.test.tsx` (hook, real SQLite, fetch
mocked) and `__tests__/owner-pin-reset-entry.test.tsx` (lock-screen entry).

## A clickable `MetricCard` is a button (2026-10-13)

`MetricCard` renders a `Card` (a div), so an `onClick` alone left every
figure-as-shortcut in the app — Daily Close's payment totals, Net Cash
Expected, the dashboard tiles — unreachable by keyboard. It now takes
`role="button"`, `tabIndex={0}`, Enter/Space and a focus ring **only when
`onClick` is passed**; a card that is just a figure stays a plain,
unfocusable div. Pinned by `__tests__/metric-card-keyboard.test.tsx`. Do the
same for any other card-shaped shortcut rather than re-adding a bare
`onClick` div.

## Dashboard Recent activity, Finish setting up and the daily tip (2026-12-29)

Three self-contained cards, each taking only `className` (and `onActivityClick` for activity), so the page decides placement (DEC-043):

- **`DashboardActivityCard`** (`components/dashboard/dashboard-activity-card.tsx`, data from `useDashboardActivityFeed()`): reads the same `queryKeys.dashboard.overview(viewerId)` query as `useDashboardOverview`, so there is no second load, with the same rule (`viewerId` is the user unless they have `view_activity_log`; the query waits for a user so it never runs store-wide by accident). Rows are grouped by the device's local day: `TODAY`, `YESTERDAY`, then `SUN 27 DEC` (year added outside the current one). `describeDashboardActivity()` (`lib/utils/dashboard-activity-display.ts`) says what happened: "Sale: Viva Omo 180g ×2 and 2 more", "Return: …", "Purchase order to <supplier>", "New product: …", then method or status and who. It never falls back to an id, transaction or PO number. Tone: `out` (minus sign, red) only for refunds and expenses; `pending` (grey) for an order not fully received; a new product has no amount, its price is the second line. The first line's name and quantity come from `SALE_FIRST_LINE_NAME_SQL` / `SALE_FIRST_LINE_QTY_SQL` (`sale-line-summary-sql.ts`, root product lines before services); returns name their first `return_items` line and say the original sale's method ("Cash refund"), because how a refund was paid is not stored yet (DEC-040). At most 10 rows.
- **`DashboardSetupCard`** (`dashboard-setup-card.tsx`, `useDashboardSetup()`, rules in `buildSetupRows()` in `lib/utils/dashboard-setup.ts`): rows Business info (`getBusinessProfileCompleteness`, opens `StoreProfileChecklistDialog`), Expiry dates (`missingExpiryCount` from `useStockBatchStats`, opens `?status=missing_expiry`; left out when the store's `expiry_warning` is 0, and a "Goods don't expire? Turn off expiry warnings" link under it opens `/settings/stock-alerts`, DEC-071) and Install DumosRx (hidden under Tauri or a standalone PWA; the action is `buildGetTheAppAlert`'s). Setup rows need `manage_store_settings`. Admin rows (`manage_staff`, moved from the deleted Action Center, DEC-065): Store profile when there is none (to `/settings/business-info`; Business info stays out then), Cloud account when not signed in (`/settings/cloud`), Staff accounts when `getStaffCount()` has loaded as 0 (`/settings/staff`), and Home screen widget (`useWidgetPinPrompt`: Android app only, signed in, the tap pins the widget and dismisses it for good under `dumos_widget_prompt_dismissed`). The ✕ hides these too. The trial row comes first, only in the trial's last 7 days and only with `manage_billing`. The ✕ stores `hiddenAt` per user in `drx_dashboard_setup_hidden` (`lib/utils/per-user-storage.ts`, an array of `{ userId, … }` entries, never an object keyed by id) and the card returns after `SETUP_HIDE_DAYS` (7) days if anything is unfinished. A trial whose last week starts after the card was hidden shows again; hiding during that week hides it.
- **`DidYouKnowCard`** (`did-you-know-card.tsx`, `useDailyTip()`): one tip a day, `dailyTipIndex()` = (local day number + a hash of the user id + Next tip offset) mod the visible tips, so the tip changes every day and stays put all day. Offset and the hidden day live per user in `drx_dashboard_tip`; the ✕ hides tips until the next local day. Tips go through `selectVisibleDidYouKnowTips` (permission and `pharmacyOnly`), and plan-locked tips are skipped unless the user has `manage_billing`, who sees the badge and "View upgrade plans". No auto-rotate. Every tip description is at most 120 characters (`__tests__/did-you-know-card.test.tsx` checks the catalog).

Covered by `__tests__/dashboard-activity-card.test.tsx`, `__tests__/dashboard-setup-card.test.tsx` and `__tests__/did-you-know-card.test.tsx`; the placement (right column under the tip on desktop, last on phones) by `__tests__/dashboard-redesign.test.tsx`.

## Dashboard Recent Activity "View All" opens the Activity Log (2026-11-19)

`DashboardActivityCard` (`components/dashboard/dashboard-activity-card.tsx`; the old `dashboard-recent-activity.tsx` was deleted 2026-12-29) links "View all" to `/activity-log`, not `/reports`. The two read the same scope: `use-dashboard-activity-feed.ts` and `ActivityLogPage` both show everyone's entries with `view_activity_log` and only the viewer's own without it, and the page has no route guard, so the link is shown to everyone. Cashiers do not have Activity Log in their sidebar but land on their own entries, which is what their feed shows. The page takes no query parameters, so the link cannot preselect a filter. Covered by `__tests__/dashboard-activity-card.test.tsx` ("sends View all to the Activity Log"). `use-dashboard-overview.ts` now only holds the opened activity row.

## A toast with its own duration uses `toastTiming()` (2026-11-13, A-360)

Every toast carries a countdown bar (`app/globals.css`) that runs over
`--toast-timer-duration`, 4000ms by default to match `components/ui/sonner.tsx`.
A toast that is not on the default passes `toastTiming(ms)`
(`lib/utils/toast-timing.ts`) instead of `{ duration: ms }`: it sets that
variable on the toast's own `style` so the bar empties when the toast closes,
and hides the bar for `Infinity`. Spread it (`...toastTiming(8000)`) when the
options carry anything else. A bare `duration` brings back A-360's bar that
empties early.

## Render a product name with `<ProductName>`, never bare (2026-10-13)

Two defects with one cause. Product names are stored **lowercase**
(`withNormalizedName` in `base-helpers.ts`), so any render that forgets the
store's casing class shows raw storage casing — reported from a store that
had the setting on and still saw lowercase names across procurement,
prescriptions, returns and the dashboard modals. And in a dense ledger the
name is the only thing identifying a row, so a clamped one leaves a counter
unable to tell two products apart (worst in the cycle count, where the
column also carries the SKU).

- `components/ui/product-name.tsx` is the only correct way to render one in
  JSX: it applies `useUppercaseDisplayClass()`, clamps with `truncate`, and
  reveals the full name — plus an optional `tooltipSuffix` such as the SKU —
  on hover, or on tap on a touch device (the house `Tooltip` handles that).
- The reveal is **measured at open time into a ref**, not into state: whether
  a name is clamped depends on the rendered column width, and a state
  round-trip decides one render too late, i.e. never on the first hover.
- Clamping is CSS-only, so the full name stays in the DOM and a screen reader
  is never given the truncated form. That is why the trigger adds no tab
  stop: 200 rows would mean 200 of them for text assistive tech already
  reads in full.
- **Text that CSS cannot reach** — a toast, a PDF, an aria-label, a sentence
  with the name inside it — uses `useDisplayName()` (or `capitalizeWords()`
  outside React) instead. `purchase-order-details.tsx` is the worked example
  for a PDF.
- A column holding a name is `minmax(<floor>px, 1fr)` so it absorbs spare
  width on a wide screen rather than clamping at a fixed width (see the
  per-row-grid rule below).
- **Prioritize product names across the app**: product names can be quite
  long, so in cards, dialogs, and detail headers give `<ProductName>` a full
  row / full available width rather than sharing a horizontal row with badges
  or status pills (e.g. `StockMovementDetailsDialog` places the movement badge
  and quantity on the top row and `<ProductName>` on its own full-width row
  below it so the badge never cuts off the name).
- Mounting it brings `useStore()` with it, so a spec that mounts such a
  component in isolation has to mock `@/lib/context/store-context`; five
  procurement specs needed that when this landed.

## Div/ARIA tables: never give a per-row grid a bare `fr` track (2026-10-13)

Every ledger in this app is a header `div` plus one `div` **per row**, each
its own CSS grid sharing the same `grid-cols-[...]` literal. A bare `1fr`
track's minimum is `auto`, i.e. the min-content of *that grid's* cells — so a
row holding a long product name computes a wider first column than its
neighbours and the header, and every column after it slides out from under
its heading. It only shows once the fixed tracks have eaten the available
width, which is why it reads as an intermittent rendering glitch; reported
from a store's own screen on 2026-10-13 against the procurement ledger.

- A flexible column is written `minmax(0, 1fr)`, or `minmax(220px, 1fr)` when
  it must stay readable **and** the table already sits in `overflow-x-auto`.
  Both make the track width independent of row content, so every row and the
  header agree.
- A px floor on a table with no horizontal scroll container pushes the page
  sideways instead, so those use a `0` floor and let `truncate` ellipsize.
- The header literal and the row literal must change together. They are the
  same string for a reason — if you are editing one, edit both, and prefer
  hoisting it to a `GRID_COLS` constant (see `receive-ledger-table.tsx`).

## React Query conventions: read this before adding a new `useQuery`

**`lib/query-keys.ts` is a query-key *and* cache-dependency factory.**
The `expenses`, `bi`, and `dailyClose` groups live in `lib/query-keys-finance.ts`
and are spread into `queryKeys`; both files build entries with `resource()`
from `lib/query-key-resource.ts`.
Every entry looks like:

```ts
products: {
  withDetails: () =>
    resource(["productsWithDetails"] as const, ["products", "categories", "stock_batches"]),
}
```

Spread it straight into `useQuery`: `useQuery({ ...queryKeys.products.withDetails(), queryFn })`.
The second array (`meta.tables`) is what `invalidateQueriesForTable` (in
`base-helpers.ts` and `sync-engine/index.ts`) uses to invalidate *exactly*
the queries that could be affected by a mutation on a given table, via a
`predicate`, not prefix-matching, because several queries (dashboard,
reports, daily-close) legitimately read from more than one table. A query
with no `meta.tables` falls back to being invalidated on *every* mutation
(safe but wasteful), so always add new queries through this factory rather
than calling `useQuery` with a bare key.

## Directory map (feature areas)

```
app/(dashboard)/        Next.js routes: one folder per top-level nav item
  inventory/[tab]/       overview | catalog | ledger(movements) | audits, tabbed via one dynamic route
  procurement/           vendors, requests, PO create/edit
  settings/[tab]/        general | store | alerts | data | security | staff | system

components/
  ui/                    shadcn/Radix primitives + a few shared house patterns:
                          - filter-pill.tsx   "Label: value" dropdown filter (see below)
                          - responsive-tab-label.tsx   short label <md, full label >=md
                          - responsive-detail-panel.tsx   sheet-on-mobile / inline-panel-on-desktop
  products/               Product Catalog page + product detail panel (product-details/ subfolder)
  procurement/            Purchase orders (one flow; vendor picks send or receive), receiving
                           (ledger-style dense table). Create/edit flow is a
                           two-phase "details step → item entry" screen; see
                           Domain model essentials below.
  stock-batch/             "Inventory" tab group: overview, catalog table, movements (ledger), audits (cycle count)
  pos/                    Point of sale
  settings/                One file/folder per settings card, composed by store-settings.tsx etc.
  dashboard/               Home dashboard + DashboardHeader (route-based page titles, PAGE_ROUTES)
  assistant/               In-app assistant chat panel + launcher (presentational; see below)

lib/
  db/                     Everything described above
    queries/               One file per domain (products.ts, inventory.ts, sales.ts, procurement.ts, ...)
  assistant/               Offline intent-router assistant: router, intent matcher, tools/, intents/
  context/                 AuthProvider, StoreProvider (business vertical + multi-store), pull-to-refresh
  store/                   Zustand stores (e.g. use-assistant-panel.ts)
  hooks/                   useFeatureGate, dashboard/report hooks
  licensing/               Offline-first license/tier checks (see below)
  api/                     Axios client talking to the Laravel backend (sync + auth only)
  query-keys.ts            See above, read before adding queries
  utils/                    date-utils, search (fuzzy), report-pdf, etc.

src-tauri/                 Tauri Rust shell (desktop/Android packaging), rarely touched from the client side
scripts/                   release.ts (version bump/release), verify-schema-sync.ts (client/server schema diff)
__tests__/                 Vitest unit tests (transactions, sync engine, calculations, parsers)
e2e/                       Playwright end-to-end specs
```

## Domain model essentials

- **Multi-vertical**: `lib/constants/store-types.ts` is the one list of store
  types (`STORE_TYPES`: value, label, icon) and feeds every picker: the setup
  wizard, Settings' Business Vertical card, the register step and the fleet
  dialog. It is a copy of `web/lib/constants/store-types.ts` (separate package,
  no shared code) and `__tests__/store-types.test.tsx` pins it to
  `laravel-server/app/Support/StoreTypes.php::IDS`. `storeType` from
  `useStore()` is always `normalizeStoreType(storeProfile.store_type)`. An
  empty value (null, `''`, or no profile loaded yet) reads as `pharmacy`, the
  legacy default the context has always used, so a pharmacy whose local row
  lost its type keeps its prescriptions nav and NAFDAC fields and nothing
  flashes the general UI while the profile loads. A non-empty unknown value,
  the schema default `'store'` and the legacy `'retail'` (written by the old
  wizard; the server still accepts it) read as `general`. This client rule
  deliberately differs from the server and storefront, where null reads as
  `general` (`App\Support\StoreTypes`); the empty-means-pharmacy shim can go
  once every local `stores` row carries a non-empty `store_type`. Check
  `storeType`, not the raw column, and only `=== "pharmacy"` unlocks pharmacy
  features. The fleet dialog shows a stored `'retail'` as General Store but
  saves `'retail'` back unless the owner picks another type.
- **Store type pickers lay out for 12 long labels**: card pickers are
  `grid-cols-2` on phones and three or four columns from `sm`/`md`, labels are
  `text-sm leading-tight` and wrap (never `truncate`), and a picker inside a
  `ResponsiveModal` sets `max-h-[90vh] overflow-hidden flex flex-col` on the
  modal and scrolls its body in a `ResponsiveModalBody` so the footer buttons stay
  pinned. On desktop the setup wizard's dialog ran off the bottom of an 800px
  screen before this. `e2e/store-type-pickers-layout.spec.ts` checks all four
  pickers at 375, 768 and 1280px (run with `STORE_TYPE_SHOTS_DIR=<dir>` to
  save screenshots). `lib/context/store-terminology.ts` relabels generic concepts per
  vertical (e.g. "Product" → "Item", "NAFDAC Number" → "Registration No.") for
  pharmacy, grocery and supermarket; every other type uses the general words.
  Pharmacy is still the default for a brand-new store; most domain-specific fields (NAFDAC number, controlled
  substance flag, prescription requirement) are pharmacy terms reused
  generically elsewhere.
- **Multi-store**: one account can have several stores; `StoreProvider`
  exposes `availableStores`/`switchStore`. Creating/managing additional
  stores happens on the *web dashboard*, not in this client, see
  `MultiStoreCard`.
- **Licensing/tiers**: `free | local | pro | enterprise`
  (`lib/licensing/licensing-manager.ts`). Includes offline clock-tampering
  detection (rejects local time earlier than the last recorded action) and
  account suspension handling. `useFeatureGate()` (`lib/hooks/`) is how UI
  components check `canUseX` and get an upgrade message, see
  `MultiStoreCard` for the pattern.
  **Tier-AND-store-toggle combined gates**: a feature that's both
  plan-gated *and* individually switchable per store (loyalty program,
  and — added 2026-09-23 — reseller/store-markup sales) follows
  `isLoyaltyProgramEnabled(tierAllows, storeToggle)`'s pattern: a small
  pure function (unit-testable without a StoreContext render harness) that
  ANDs the plan-tier `getFeature(...)` result with a `stores.*_enabled`
  column, exposed as a `canUseX` combined value from `useFeatureGate()`
  alongside the tier-only value (e.g. `canUseResellerCommission` next to
  `canUseMarkupSales`). **Always use the tier-only value, not the
  combined one, to decide whether the settings switch itself is even
  shown/enabled** — gating a toggle's visibility on the combined value
  hides the only way to turn it back on once it's off. Watch the
  toggle's *default*: loyalty defaults **on** (`storeToggle !== 0`, so
  existing users see no change), markup sales defaults **off**
  (`storeToggle === 1`, explicit opt-in) — pick per-feature, don't copy
  the sign blindly. A store that already had the underlying feature live
  (e.g. every Pro/Enterprise store already using reseller-commission
  sales before markup_sales_enabled existed) will lose access silently
  the moment a new default-off toggle ships, until the owner finds and
  flips it — a real rollout cost worth flagging when introducing one, not
  something to "fix" by quietly changing the requested default.
- **Held sales carry their reseller state** (`lib/hooks/use-pos-held-transactions.ts`).
  `held_transactions` has `is_reseller_sale`/`markup_type` (client schema,
  `SYNC_COLUMN_MIGRATIONS`, and the Laravel
  `add_reseller_columns_to_held_transactions_table` migration), and
  `restoreCart()` takes a fourth `restoredMarkup` argument that re-applies
  them through the **raw** store setters — never `setIsResellerSale`, whose
  off-branch reverts every line to `original_unit_price` and would undo the
  markup being restored. Recall rebuilds each line from the current catalog
  (that price is the markup's floor and becomes `original_unit_price`) but
  keeps the held marked-up `unit_price` for a reseller sale. The
  "prices have changed" notice compares the catalog against the held line's
  `original_unit_price`, not its `unit_price`, or every restored markup reads
  as a catalog price change. **Recall deletes the held row before it touches
  cart state**: `remove()` can fail on a read-only second tab or a moved
  active store, and the old order left a recalled cart behind a "Failed to
  recall" toast with the sale still listed as recallable (A-59/A-60 in
  `docs/FIXED_BUGS.md`).
- **Every sale line leaves exactly one `stock_movements` row.**
  `recordSaleItemStock()` (`lib/db/queries/inventory-sale-stock.ts`) escalates through
  four lookups — FEFO over positive-stock batches, the most recently touched
  active batch, the same lookup with `includeExpired: true`, and finally
  `getOrCreateTargetBatchForProduct()` to open a `SALE-` batch — so a
  product with only expired batches (or none at all) can no longer record
  revenue with no ledger trace and no COGS. Don't reintroduce an early
  return that skips the movement write when no batch is found. The POS
  catalog query hides such products, so the path that actually reaches this
  is online-order fulfilment: `findOnlineOrderStockGaps()` in
  `lib/hooks/use-fulfill-online-order-mutation.ts` precomputes the
  unsellable lines and `online-orders-modal.tsx` makes the owner confirm the
  oversell before fulfilling (A-57 in `docs/FIXED_BUGS.md`).
- **Stock audits / cycle counts** (`components/stock-batch/stock-audits.tsx`,
  `lib/db/queries/inventory-adjustments.ts:submitStockAudit`): tracks three kinds of
  deviation per product (**qty**, **cost price**, **selling price**)
  against system records. Qty diffs post FEFO-ordered adjustments to
  `stock_batches` + a `stock_movements` row; cost diffs correct all active
  batches (master-data fix, not a new purchase); selling diffs overwrite
  `products.selling_price`. The audit ledger UI shows all three as live
  colored diff columns. `products` also now surfaces `last_audited_at`
  (derived via `MAX(stock_audits.reconciled_at)`, joined in
  `getProductsWithDetails()`), shown on the product detail panel with a
  90-day-stale warning banner.
- **Quick stock adjustments** (`components/stock-batch/adjust-stock-flow.tsx`,
  `lib/db/queries/inventory-adjustments.ts:submitStockAdjustment`): a two-step flow —
  step 1 picks one of four fixed reasons (`ADJUSTMENT_REASONS` in
  `adjustment-derivations.ts`: Receive items, Damage, Inventory count, Loss)
  plus an optional note; step 2 adds items by name/SKU/barcode and shows
  Current Stock, an entered quantity and a live Stock After preview. It is
  the "correct a few items right now" counterpart to the cycle count's
  "count everything".

  **"Inventory count" is a target, not a delta.** Every other reason has a
  fixed direction and the entered number is the amount to move. Inventory
  count's direction is `"either"`, and there its number is the **counted
  on-shelf quantity**: `resolveAdjustmentDelta()` returns
  `entered - currentStock`, which goes negative when the shelf holds less,
  and Stock After previews the count itself. That is why the function takes
  `currentStock` as a required third argument. Quantity inputs stay
  `min={0}` — a physical count cannot be negative; only the derived delta
  can. See `docs/FIXED_BUGS.md` → A-43.

  **The `Damage` and `Loss` reasons feed the Stock Loss figure.** Their
  persisted *labels* are listed as `STOCK_LOSS_REASON_LABELS` in
  `lib/constants/stock-adjustments.ts` (labels, not the form's `value` keys,
  because `buildAdjustmentReason` writes the label — optionally plus
  `ADJUSTMENT_REASON_NOTE_SEPARATOR` and a note — into
  `stock_movements.reason`), and `getStockLossTotal()` in
  `lib/db/queries/finance.ts` values them for the Analytics → Profit & Loss
  tab. Adding or renaming a `direction: "decrease"` reason means updating that
  list in the same change; `adjustment-derivations.test.ts` fails if they
  drift. Full rationale, including why the figure sits beside the P&L rather
  than inside Net Profit: `docs/STOCK_LOSS_METRIC.md`.

  **A bulk-import stock correction is written as `movement_type: "adjustment"`
  but must display as "Bulk Import", not "Adjustment".** The general Stock
  Movements table (`stock-movement-utils.tsx`'s `resolveMovementDisplayType()`,
  called from `stock-movements.tsx`'s `mapMovement()`), the Adjustments
  Ledger (`adjustment-derivations.ts`'s `groupAdjustmentMovements()`), the
  movement details dialog (`stock-movement-details-dialog.tsx`) and the
  dashboard's recent-activity text (`use-dashboard-overview.ts`) all go
  through `resolveMovementDisplayType()` or `groupAdjustmentMovements()`
  rather than reading `movement_type` directly — any **new** surface
  rendering a raw `movement_type` must do the same, or it reintroduces the
  gap `A-122`/`A-124` fixed across these four (`product-history.tsx` was
  checked and never renders the raw type as visible text, so it needed no
  change).

  **The draft is cleared on a store switch and on logout**, via
  `clearStockAdjustmentDraft()` (`lib/hooks/use-stock-adjustment-draft.ts`),
  called from `store-context.tsx` and `auth-context.tsx` beside
  `clearPOSCartStorage()`/`clearStockAuditDraft()`. It is persisted under one
  global key and staged against one store's product ids, so it must never
  survive into a newly-active store or a different cashier.

  **It is a full page, not a dialog.** `AdjustStockFlow` renders the same
  shell `stock-audits.tsx` uses — `fixed inset-0 z-50 flex flex-col`, a
  header carrying a back button and a "Step N of 2" subtitle, a centered
  `max-w-[560px]` scrolling body and a pinned full-width footer action. The
  back button walks step 2 → step 1 before it closes the flow. The
  Adjustments ledger does not overlay it: on `?action=create`
  `stock-adjustments-ledger.tsx` returns `AdjustStockFlow` *instead of* the
  ledger, after all of its own hooks have run, so the ledger's query stays
  warm for the return trip. Dismissing the flow just flips that state back.
  (An earlier version of this was a `Dialog`; it was reworked because the
  two-step entry needs the whole viewport on a phone.)

  **The item picker is the shared `ProductCombobox`**, wired exactly as
  `procurement/po-item-builder.tsx` wires it: search-to-add-a-row with no
  separate "Add" click, `showGlobalSuggestions={false}` so non-catalog name
  suggestions never mix with real catalog matches, and
  `showCreateNewOption={false}` (unlike the PO builder) because an
  adjustment can only ever move stock that already exists. Rows already in
  the draft are withheld from the `products` array handed to the combobox
  rather than filtered out of its results, so re-picking one cannot wipe a
  quantity that has already been typed. `ProductCombobox` now also fuzzy-
  matches on `barcode`, which this flow depends on for scanned codes — that
  key was added to the shared component, so PO item search gained it too.

  **Both of the feature's lists are responsive, each following the pattern of
  its nearest neighbour.** The items-to-adjust list takes the *procurement*
  pattern, not the cycle count's: `adjustment-items-step.tsx` switches on
  `useMediaQuery("(min-width: 640px)")` between `AdjustmentItemsTable`
  (`adjustment-items-table.tsx`, a div/ARIA-table on the same conventions as
  `po-item-ledger-table.tsx`) and `AdjustmentItemsCardList`
  (`adjustment-items-card-list.tsx`), exactly as `po-item-builder.tsx` does.
  An adjustment is a handful of explicitly searched-and-added rows, so it
  wants the item-builder's table/card split rather than `audit-ledger-step`'s
  single virtualized grid, which exists for counting the whole catalog at
  once. The two components are adjustment-specific rather than reuses of the
  PO ones: `POItemLedgerTable`'s props are purchase-order shaped
  (`POLineItemDraft`, `poType`, expiry and sell-price columns) and none of
  them fit an adjustment's four fields (Item / Current / Quantity / Stock
  After + remove). Quantity entry uses the shared `EditableNumberCell` on
  both branches, and both rows are `React.memo`'d against callbacks the step
  keeps stable through refs, so a keystroke in one row does not re-render
  every other row's input.

  **The Adjustments ledger mirrors `stock-movements.tsx`'s split**, being
  the same kind of history data in the same tab family:
  `useMediaQuery("(min-width: 1024px)")` picks either the virtualized desktop
  grid or `AdjustmentMobileGroup` (`adjustment-mobile-group.tsx`), the
  analogue of `StockMovementMobileGroup`. The two branches are
  *conditionally rendered, never `md:hidden`* — the desktop branch is
  virtualized and the mobile one is not, so CSS-hiding would make desktop pay
  for a full unvirtualized render of the whole ledger and then throw it away.
  Mobile cards are bucketed by the same date-label scheme the movements
  ledger uses (TODAY / YESTERDAY / N DAYS AGO / MMM d, yyyy), keyed off each
  group's own `date`, because the Date column is the first thing the desktop
  grid loses on a phone; it becomes the heading above its cards. Search,
  reason and date-range chrome stays shared above both branches. Both test
  files parameterise their row assertions over the two branches with a
  mutable flag behind `vi.mock("@/hooks/use-media-query", ...)`.

  **A group carries a date *interval*, not just one date.**
  `groupAdjustmentMovements` sets `startDate` (earliest movement) and
  `endDate` (latest) alongside the display/sort `date`, which remains the
  latest. `filterAdjustmentGroups`' `from`/`to` treats a group as matching
  when `[startDate, endDate]` overlaps the requested range, because one
  `reference_id` can hold movements written either side of midnight (a long
  cycle count, a slow write batch) and filtering on the latest date alone hid
  such a group from a range ending on the day it started — finding `A-48`'s
  sibling `A-49`. Day comparison is a raw `slice(0, 10)` of the ISO string on
  both ends, i.e. UTC days, matching what it always compared.

  **Two `reference_type` values mean "adjustment", and both matter.** Every
  stock correction outside a sale/purchase/transfer is a
  `stock_movements` row with `movement_type = 'adjustment'`. The
  `reference_type` says which flow wrote it:
  `"stock_audit"` (a full cycle count, `submitStockAudit`) or
  `"stock_adjustment"` (this quick flow, `submitStockAdjustment`). Both
  constants live in `lib/constants/stock-adjustments.ts` — a neutral module
  so `lib/db` never has to import from `components/`. **Anything querying
  `stock_movements` for corrections must accept both**: filtering on
  `reference_type = 'stock_adjustment'` alone silently drops every cycle
  count. The Adjustments ledger
  (`components/stock-batch/stock-adjustments-ledger.tsx`, `/inventory/adjustments`)
  deliberately shows both, one row per distinct `reference_id`, labelling
  the source as "Quick adjustment" or "Cycle count".

  **A third `reference_type`, `"import"` (`PRODUCT_IMPORT_REFERENCE_TYPE`),
  is deliberately excluded.** Bulk CSV/XLSX import
  (`lib/db/queries/product-import.ts`) also corrects a product's quantity
  via `submitStockAudit`, passed this reference_type instead of the default
  `AUDIT_REFERENCE_TYPE` (its third, optional param). An import side effect
  isn't something a person deliberately recorded, the way a cycle count or
  a quick adjustment is — the same reasoning that already keeps a purchase
  order receipt (`movement_type = 'purchase'`) out of this ledger.
  `groupAdjustmentMovements` skips it; the underlying `stock_movements` row
  and its `stock_audits` reconciliation record are unchanged, so FEFO,
  reporting and the audit trail still see it. One residual side effect,
  left as-is: a bulk import still bumps the product's `last_audited_at`
  (read from `stock_audits`, `lib/db/queries/products.ts`), clearing its
  stale-audit banner even though nobody manually counted it.

  All items in one submission share a single `crypto.randomUUID()`
  `reference_id` (same id convention `submitStockAudit` already uses for
  `auditId`) — that grouping is what makes one submission one ledger row.

  **`stock_movements` has no note column**, so the optional note rides in
  `reason` behind a ` — ` separator (`buildAdjustmentReason` /
  `parseAdjustmentReason`). `reason` therefore starts with the fixed reason
  label, and a legacy free-text reason with no separator parses back
  unchanged.

  **The batch-level write is shared, not duplicated.**
  `applyStockAdjustmentDelta()` in `inventory.ts` is the single
  implementation of "move a product's stock by N, spread across its
  batches, leaving a movement trail": FEFO deduction for a decrease, the
  soonest-expiring-active-batch (or a new batch) target for an increase, and
  the "shortfall exceeded every tracked batch" fallback. `submitStockAudit`
  was refactored onto it; `submitStockAdjustment` calls the same helper with
  a different `reference_type`/`batchNumberPrefix`. Do not add a third copy.

  **Gating**: reading the ledger is `view_stock_adjustment_history` (the same
  key the Movements tab uses — it was already wired there, not unused);
  creating an adjustment is `adjust_stock_counts` (the key the catalog's
  quick stock edit already uses), enforced both on the header action
  (`actionPermission` in `dashboard-page-routes.ts`) and again inside the
  page, since `?action=create` is a typeable URL. That route carries **no**
  `actionAdminOnly`: the coarse `manage_products` gate on top of the precise
  key left a holder of `adjust_stock_counts` alone with no reachable entry
  point above `md`, where the in-page button is hidden. `DashboardHeader`
  checks whatever key a route names via `hasPermission()` — do not
  reintroduce a hardcoded list of keys there. See `docs/FIXED_BUGS.md` →
  A-45.

  **No branch column**, unlike the competitor UI this was modelled on: every
  inventory read is already scoped to the active store by
  `getActiveStoreId()`, so a branch filter here would be a constant.

- **Purchase orders: one flow, vendor decides the next step** (`lib/db/procurement.ts`,
  `components/procurement/`). Statuses are `PURCHASE_ORDER_STATUSES`
  (`'pending' | 'sent' | 'partially_received' | 'received' | 'closed'`),
  shown as Draft, Ordered, Partially received, Received and Closed short.
  There is no up-front order type since 2026-11-18: `purchase_orders.type`
  is still written, as `'immediate'` on every save, only so older tills
  keep an order's cost, lot and expiry (see "Procurement price handling"
  below). Every order the screen builds is written by `saveDraftOrder()`
  (`lib/db/procurement-draft.ts`) as a `pending` draft; Send to vendor then
  sets `sent` (`updatePurchaseOrderStatus()`), and Receive stock runs
  `receivePurchaseOrder()` on the saved draft. `createPurchaseOrder()` is
  now used only by the demo loader (`lib/demo/loader.ts`) and tests, and
  `createAndReceivePurchaseOrder()` only by four test files (logged in
  `docs/KNOWN_BUGS.md`). A draft is received from the order panel's
  confirmation sheet (or `ReceivePOPanel` for a receive-only role); a sent
  order through `ReceivePOPanel`. All of them share one item-entry UI
  (`POItemBuilder`/`POItemLedgerTable`/`POItemCardList`), which has only
  the receiving column set; the Standard branch is gone. The table's eight
  columns are Item, Received, New Cost, Expiry, Lot/Batch, Sell Price, Total
  and delete (~970px min, so it fits a 1024px window without scrolling).
  Stock and last cost are not columns: they are fixed-height captions
  ("Stock N", "Last cost ₦X", `po-field-caption.tsx`) under Received and New
  Cost, tied with `aria-describedby`. The Expiry caption is a countdown
  ("in 45 days", "today", "expired 3 days ago", months past 100 days,
  `lib/utils/expiry-countdown.ts`), red when within the store's
  `expiry_warning_days` (default 90); Lot renders an empty caption so every
  input lines up. "Last cost" is the cost of the most recent
  non-adjustment batch (`getActiveProductsForPO`, falling back to the
  weighted average only when no batch has a cost), **not** the average the
  catalog's Avg Cost column shows (`LAST_COST_HINT` vs `AVG_COST_HINT`); it
  never says "average" or "now". The "Last bought at X from Y (vs Z from W)"
  cue under the item name appears only when two sources can be compared; walk-in
  (supplier-less) purchases count as "Walk-in purchase" and an `Opening Stock`
  import batch is not a purchase (A-445). The last cost (caption, New Cost
  placeholder, phone card) is shown only with `view_cost_fields`
  (`canViewCost`); the line Total still implies it (A-438). The row lives
  in `po-item-ledger-row.tsx`.
  `purchase_orders.supplier_id` is **nullable** — a self/walk-in purchase
  (no real vendor) is represented as `NULL`, the same convention
  `sales.customer_id` uses for "Walk-in Customer"; the UI sentinel
  `SELF_PURCHASE_VENDOR_ID` (`components/procurement/po-details-fields.tsx`)
  is mapped to `null` at submit time, never stored as a real id. Never
  reintroduce a seeded "Walk-in Purchase" supplier row — it was
  deliberately rejected in favor of nullable FK, see the schema-migration
  comment in `lib/db/core.ts` (search `purchase_orders_nullable_supplier`)
  for why (per-store local DBs, sync, and the Vendors list all would have
  to special-case a fake row).
  The create and edit screens open straight on the item ledger. Vendor,
  payment, due date and notes sit behind `PODetailsSummaryBar`'s edit
  button in `PODetailsDialog`; don't put the details form and the item
  table on screen at the same time (the Moniebook-inspired complaint the
  old details step replaced). A new order's payment status follows the
  vendor until touched: walk-in opens Fully Paid, a named vendor Unpaid.
  The due date is hidden and saved as NULL once the order is Fully Paid
  (`dueDateToSave()`). A draft (`pending`) can be saved, created or
  edited, with rows still at quantity 0; sending or receiving a new order
  needs every quantity. The edit screen stays at `/procurement/edit?id=`:
  the client is a static export, so a `/procurement/[id]` route would need
  every order id at build time.
  `purchase_order_items` also persists `selling_price`,
  `cost_price_override`, `lot_number`, `expiry_date` (added 2026-09-23) so
  a draft resumed later keeps what was typed — coerce these via
  `coerceOptionalNumber()` (`lib/db/procurement-selling-price.ts`),
  which explicitly treats `null` (what a reloaded row's unset override
  reads back as) the same as `undefined`/`""`: `Number(null) === 0` will
  silently turn "no override" into a real, permanent zero if you bypass
  it. Draft orders are left out of vendor debt, order count and value, and
  the supplier-deletion balance check (`lib/db/suppliers.ts`); they still
  block deleting a product they list (`queries/products.ts`), because
  receiving the draft later would add stock to a deleted product.

- **Order screen autosave (2026-11-19)** (`components/procurement/order-screen/`).
  `/procurement/new` and `/procurement/edit?id=` render the same
  `PoOrderScreen`. The order id is generated in memory when the screen
  opens; nothing is written until the first item is added, then
  `saveDraftOrder()` (`lib/db/procurement-draft.ts`) creates the row under
  that id and the address is swapped to `/procurement/edit?id=` with
  `window.history.replaceState` so the mounted screen keeps its state.
  Next 16 syncs `usePathname()` with that swap, so `DashboardLayout` treats
  both addresses as the full-screen order route (`isOrderScreenRoute()`,
  `lib/utils/order-screen-route.ts`): below `lg` the bottom nav is hidden on
  both, and never appears over the screen after the first item is saved.
  - **When it writes:** a row added or removed, a vendor, payment status or
    due date picked, a revert or an undo save at once; typing (quantity,
    cost, lot, notes, amount paid) saves 3 s after it pauses (`AUTOSAVE_DEBOUNCE_MS`; raised from 700 ms so a purchase order is not written on every pause in typing)
    (`lib/utils/autosave-scheduler.ts`, serialised, never two saves at
    once). `pagehide`, `visibilitychange` to hidden, Back and every action
    button flush first. Lines carry their own id from the moment they are
    added (`addOrMergeLineItem`), and `reconcilePurchaseOrderLines()` inserts
    a new line under that id, so a save touches only the rows that changed;
    a line whose id another till already used gets a new id, reported back
    through `lineIdMap`. `bulk_quantity` and `units_per_bulk` still travel
    together.
  - **Audit volume:** autosave writes pass `skipAudit` to `insert()`/
    `update()`/`softDelete()`. The draft's first insert logs the normal
    `INSERT`, and every later save logs `PO_DRAFT_EDITED`, which is in
    `DEDUPABLE_AUDIT_ACTIONS`: it coalesces into one row (with
    `occurrence_count`) until that row syncs. Never put a stock, receipt or
    batch write behind `skipAudit`.
  - **Status and failures:** the header reads "Saved on this device" while
    the order or a line is still queued and "Saved · synced" once none is
    (`getOrderSyncState()`, polled every 4 s), with "Save now". A failed
    local save keeps the draft on screen with a banner (Retry / Save now).
    An unresolved `_sync_conflicts` row on the order or a line shows "your
    edit wasn't saved because another device changed it first" with Reload
    their version or Keep mine as a new draft (a copy under new ids), and
    makes the screen read-only until one is picked. An order received,
    closed or deleted on another till stops saving (`not_editable` /
    `deleted`).
  - **Never a stale snapshot over newer rows (2026-11-19):** the screen
    keeps a fingerprint of the order as it last saw it in the local DB
    (`draftFingerprintOf()`/`storedDraftFingerprint()` in
    `lib/db/procurement-draft-fingerprint.ts`: vendor, notes, amount paid,
    due date and every live line's id, product, quantity, units, cost,
    override, lot and expiry, normalised so a server read-back of this
    till's own save, `6.0` for `6` or `"100.00"` for `100`, matches).
    `saveDraftOrder()` takes it as `base` and returns `stale` without
    writing when the stored order no longer matches, or when the order or a
    line has an unresolved `_sync_conflicts` row (so typing between a
    terminal conflict and its re-pull cannot requeue the losing values).
    `stale` shows the conflict banner and makes the screen read-only. It
    deliberately ignores `_version`/`updated_at`: push acks and pulls move
    those for this till's own writes. Take over reloads from the DB before
    it writes, and the screen reloads whenever the lock passes to or from
    another till while nothing is pending (`useReloadOnLockHandover`).
    Tests: `__tests__/po-order-rebase.test.tsx`.
  - **Undo and revert:** Ctrl+Z (outside an input, textarea or editable
    element, so native undo in a field is untouched) and the header's undo
    button step back through this session's edits (typing bursts grouped
    within a second, 50 steps). Each quantity, cost, lot or expiry that
    differs from the order as it was opened gets a tinted border and an
    undo icon inside its left edge (`PORevertableField` in
    `po-was-marker.tsx`, tooltip "Was X. Revert"); the icon is
    `tabIndex={-1}` so Tab still runs Received → New Cost → Expiry → Lot.
    Nothing is kept across sessions.
  - **Back and delete:** Back saves and leaves, with no discard prompt,
    unless the last save failed: then an AlertDialog offers Stay or Leave
    anyway (`po-leave-unsaved-dialog.tsx`). Leaving any other way (browser
    or Android back, a nav link) runs the same `leave()` from the unmount
    cleanup: flush the pending save from refs, release this till's lock, and
    schedule the delete of a draft left with no items. Delete draft is in
    the header menu and only happens when its 6 s undo toast closes
    (`schedule-draft-delete.ts`), so no undelete has to sync; while that
    toast is up the draft will not open (`isDraftDeletePending()`).
  - **No empty drafts:** a draft row is created only with its first item,
    and a draft whose last item was removed is deleted on leaving, behind
    the same undo toast. At start-up `removeEmptyDraftsOf()`
    (`lib/db/procurement-empty-drafts.ts`) deletes this user's `pending`
    drafts with no live line, no notes and nothing paid that have not been
    touched for 10 minutes; anything with an item, notes or a payment, and
    other users' drafts, are never touched (`purchase_orders` has no device
    column, so "this user's" stands in for "this device's").
    Create Order offers "Continue order from X (N items, 2h ago)?" for this
    user's latest draft with items from the last 24 hours. The order list
    shows each draft's age and nudges after 30 days; nothing deletes a
    draft automatically.
  - **Draft lock (2026-11-19):** every save stamps `editing_device_id`,
    `editing_device_label`, `editing_user_id` and `editing_at` on the order
    (`saveDraftOrder()`'s `lock`). A lock another till stamped less than 10
    minutes ago (`lockHeldByAnother()`, `LOCK_FRESH_MS`) makes the save
    return `locked` and the screen read-only with "Being edited on {label}"
    and Take over, which saves with `takeOver` and writes the lock *before*
    the lines so it is queued first (the queue is ordered by `created_at`,
    which a merged UPDATE keeps). Leaving clears the lock (`releaseDraftLock()`,
    only if it is still this till's). While the screen is open and someone
    touched it in the last 3 minutes, `useLockHeartbeat` restamps
    `editing_at` every 3 minutes (`refreshDraftLock()`: header-only, no
    audit row, only while the lock is still this till's), so an idle holder
    loses the lock 10 minutes after the last activity rather than the last
    save. The server clamps a pushed `editing_at` that runs ahead of its
    clock. The server fences other tills' line
    edits too (laravel-server/AGENTS.md, "Purchase-order draft lock"); its
    refusal `draft_locked` is terminal here (`push-response.ts`). The
    columns are in `schema.ts`, `SYNC_COLUMN_MIGRATIONS` and the
    `purchase_orders_nullable_supplier` rebuild, which runs after the column
    migrations and would otherwise drop them.
  - **Recovered copies (2026-11-19):** when a push refuses this till's
    purchase-order edits as `version_conflict`, `stale_timestamp` or
    `draft_locked`, `pushChanges()` calls `recoverRejectedOrderEdits()`
    (`lib/db/sync-engine/recover-order-edits.ts`) in the same batch
    transaction, before `settleFailedChanges()` drops the queue rows and
    long before the re-pull overwrites the local rows. For each `pending`/
    `sent` order with a live line it copies the local header and lines, as
    they stand, into a new `pending` draft ("Recovered copy of PO-XXXX: …"
    in its notes, unpaid, nothing received) under
    `deterministicId("po_recovered_copy", orderId, fingerprint)`, so the
    same rejected content never makes a second copy, and an already
    deleted copy is not resurrected. A refused header change that carried
    only lock or bookkeeping keys (a heartbeat, a release) recovers
    nothing. A toast names the copy, and `RecoveredCopiesNotice` on the
    order list points at pending recovered drafts until each is received,
    deleted or has its notes changed. Limits: it copies what the local
    rows hold when the refusal arrives, so an edit already overwritten by
    an earlier pull is not recoverable; lines this till deleted are simply
    absent from the copy; the money paid is never copied. The work runs
    under a SAVEPOINT and any failure is logged and skipped, never failing
    the sync batch. Tests: `__tests__/push-order-recovered-copy.test.ts`,
    `recovered-copies-notice.test.tsx`.
  - **App updates:** `pwa-registrar.tsx` awaits every flush registered
    through `lib/utils/reload-guard.ts` (at most 2 s) before reloading (A-402).
  - **Actions:** Download PDF lives in the "..." menu only, for every
    status (`PoOrderMenu` on the order panel, the header's "More order
    actions" on the order screen, which also shows it read-only); the order
    panel's footer has no PDF button. Send to vendor
    marks the order sent and hands its PDF to `navigator.share` where the
    device can share files, otherwise downloads it (`lib/utils/share-file.ts`).
    Receive stock flushes the draft and runs `receivePurchaseOrder()` from
    the confirmation sheet, on new orders as well as resumed ones.

- **Payment is the amount paid (2026-11-19)** (`components/procurement/po-payment.ts`).
  `purchase_orders.amount_paid` is the stored truth; the order screen has an
  Amount Paid field and a Paid in full toggle (which tracks the total while
  on), and the status is derived: nothing paid is `unpaid`, less than the
  total `partial`, the total or more `paid` (`derivePaymentStatus()`).
  `payment_status` is still written, from that derivation, on every save,
  because `suppliers.ts`, the payables queries and every older till filter
  on it. A stored `paid` with a lower `amount_paid` (older builds could
  leave it at 0) reads as paid up to the total (`effectiveAmountPaid()`).
  A reopened order whose amount paid covers its total (and whose total is
  above 0) opens with Paid in full on, so editing it keeps it paid; one
  part-paid opens with its stored amount. Counting an uncounted line at
  receipt re-derives in `refreshOrderTotal()`, so a paid order whose total
  grows there becomes `partial`.
  The due date shows and saves only while a balance remains. Retire
  writing `payment_status` once every active device reports this build.
- **Closed short (2026-11-19)** (`lib/db/procurement-close.ts`). A
  `partially_received` order the vendor will not complete can be closed
  (`manage_purchase_orders`, AlertDialog): status `closed`, `total_amount`
  re-priced to what actually arrived, payment re-derived, one
  `PO_CLOSED_SHORT` audit row. Line quantities are kept as ordered. When
  what was paid is above what arrived the order stays `paid` and the
  confirmation says "Overpaid by X" (`getCloseShortPreview()`); there is no
  vendor credit ledger, so the difference is settled outside the app.
  `receivePurchaseOrder()` now refuses any non-receivable status
  (`not_receivable`). Older tills show the raw status in the badge
  fallback, treat it as not receivable, and leave it out of the
  open-order product check; the server stores the status as given
  (`SyncPushPurchaseOrderClosedTest`).

- **Void receipt (2026-11-19)** (`lib/db/procurement-void-receipt.ts`,
  `components/procurement/po-receipts-section.tsx`). Each receipt is one
  `purchase` movement on one batch (`reference_type = 'purchase_order'`).
  Voiding it writes one `adjustment` movement of minus those units on that
  same batch, `reference_type = 'purchase_order_reversal'`, under the
  deterministic id `receiptReversalId(batchId)`, so two tills voiding the
  same receipt collapse onto one row (`SyncPushPurchaseOrderReceiptVoidTest`).
  The line's `quantity_received` drops by the receipt (sent with
  `bulk_quantity` and `units_per_bulk`), the line is found by recomputing
  `receiptBatchId(lineId, n)` (falling back to the product for older
  random-id receipts), and the order goes back to `partially_received`, or
  to `sent` (named vendor) / `pending` (walk-in) when nothing is left.
  Refused when the batch now holds less than the receipt (sold or
  adjusted), when it settled backorders (a void would have to unwind
  re-costed sales), or when already voided. Needs `receive_purchase_orders`
  and `adjust_stock_counts`; an AlertDialog says what changes; one
  `RECEIVE_PO_REVERSED` audit row. Money paid is not touched.
  The "sold" check reads this till's batch quantity, which cannot see
  another till's unpulled sale (A-406, open).

- **Partial PO receipts** (added 2026-09-26, `lib/db/procurement-receiving.ts`).
  Receiving used to be all-or-nothing: any submitted quantity flipped the
  whole PO to `received` and a guard (`status === "received"`) then blocked
  it forever, so a short delivery — routine in real procurement — silently
  forfeited the undelivered balance with no path back into the system.
  `purchase_order_items.quantity_received` now tracks the cumulative
  received quantity per line, **in the same unit as `bulk_quantity`**, and
  `receivePurchaseOrder()` only flips to `received` once every line reaches
  its ordered quantity; otherwise the PO becomes `partially_received` and
  stays receivable against its outstanding balance. Rules worth knowing
  before touching this:
  - `outstandingBulkQuantity()`/`receivableLimit()`/`clampReceivedQuantity()`
    (`components/procurement/po-line-item-math.ts`) are the single source of
    truth for "what's still expected" and for clamping the qty input; an
    uncounted line (ordered at 0) is the one uncapped case. Both
    receiving surfaces (`ReceiveLedgerTable` on tablet+, `ReceiveItemCard` on
    phones) prefill and clamp to the **outstanding** balance, not the ordered
    quantity — a row written by an older build reads back null and is treated
    as fully outstanding.
  - A submit with every line at 0 against a PO with nothing received yet is a
    deliberate no-op (status untouched), not a partial receipt.
  - "Edit Order" is gated to `pending`/`sent` only. `saveDraftOrder()`
    (which replaced `updatePurchaseOrder()` on 2026-11-19) diffs lines in place (`reconcilePurchaseOrderLines()` in
    `lib/db/procurement-line-diff.ts`, A-390) and never writes
    `quantity_received`, so it no longer discards receipts. Before widening
    the gate to `partially_received`, decide what editing a received line's
    quantity or cost should mean; that is a product question, not a code one.
  - **Sync**: the client sends `quantity_received` in bulk units, but the
    server stores it in base units, because `SyncController::push()` scales
    `quantity_received` by `units_per_bulk` exactly as it already does for
    `quantity_ordered` — and it only does so when `bulk_quantity` and
    `units_per_bulk` are both in the payload. A sync-queue `UPDATE` payload
    carries changed fields only, so `receivePurchaseOrder()` deliberately
    re-sends those two columns unchanged alongside `quantity_received`. Drop
    that and the column syncs at the wrong scale. Server counterpart:
    `2026_09_26_000001_add_quantity_received_to_purchase_order_items.php`
    plus the mirrored branch in `Services/Web/SyncPayloadMapper.php`.

## Receiving cost scale, and what "cost" means where

`unit_cost` on a `purchase_order_items` row is **per bulk unit** (per
carton/pallet); every cost *override* a user types — the Immediate Purchase
flow's "New Cost" and the Receive panel's "Cost Price" — is **per base
unit** (per tablet/bag). `resolveBaseUnitCost()`
(`components/procurement/po-line-item-math.ts`) is the single place that
conversion happens, and it **rounds**, because its result is stored
(A-261): `getImmediateUnitCost()`, `immediateBaseUnitCost()` and
`receivePurchaseOrder()` (`lib/db/procurement-receiving.ts`) all delegate to
it rather than re-deriving the division. `immediateBaseUnitCost()` was for a
while a second copy of that formula — this doc claimed otherwise — and it
missed both the helper's null handling and its rounding, which is exactly
the drift the single-source rule exists to prevent. Both receiving surfaces label the input "per
{base_unit}" and placeholder it with the per-base-unit figure, because the
quantity field right above them is in *bulk* units and the old
`item.unit_cost` placeholder read as per-carton.

**Each `stock_batches` row keeps the singular cost it was received at, and
since 2026-11-18 that is the figure a sale's COGS uses** (see "Sale COGS is
the cost of the batches the sale consumed" below). The POS cart still
carries the **averaged** `cost_price` from `getProductsWithStock()`, but
`recordSaleItemStock()` only uses it when the product has no real batch
cost at all (units no costed batch covered take the Last Bought Price
first). Sales rung up before that release, and sales from tills still on
an older bundle, carry the average. The averaged figure is otherwise a
**display/reporting** one. A small new
batch barely moves a large displayed average, which reads as "the cost I
typed didn't save"; `notifyCostRecorded()` in `lib/hooks/use-purchase-orders.ts`
is the confirmation that says otherwise, and the receive inputs show the
product's Last Bought Price (the last real, non-`ADJ-%` batch cost)
alongside. Keep that distinction in any copy you write here.

**The order's money and the batch's valuation are allowed to differ, and
after A-261 they do.** A ₦1,000 carton of 3 bills at ₦1,000 — the PO line,
the order total, the confirm dialog, the PO PDF and `amount_paid` are all
priced from the per-bulk cost **as typed** (`immediateLineAmount()` in
`po-line-item-math.ts`, used by both `getLineTotal(item, "immediate")` and
`computeImmediateLineTotal()` so screen and storage agree) — while the batch
and its movement value the stock at the rounded ₦333.33/unit, i.e. ₦999.99.
Do not "fix" that kobo by deriving the invoice from the unit cost: that is
what made a ₦1,000 purchase read ₦999.99 on every document, and it is also
how the Immediate flow stopped agreeing with the Standard one, which has
always billed `bulk_quantity * unit_cost`. An override is typed per base
unit, so that branch does multiply up from the unit cost.

`purchase_order_items.unit_cost` is deliberately **not** rewritten on
receipt: it is what was ordered, the PO's own total and `amount_paid`
reconcile against it, and a partial receipt would revalue the outstanding
balance. New POs already prefill from a real `AVG(cost_price)` via
`getActiveProductsForPO()`, so nothing needed it.

## Enforced permissions

**Permission keys are stable identifiers and are never renamed once
shipped.** `permission_groups.permissions` stores a JSON array of the raw
key strings, so renaming a key makes every already-synced group silently
lose that grant — there is no migration path that can tell "the owner
unticked this" from "the key moved". Retire a key by deleting it (an
unrecognised key in a stored array grants nothing and is harmless) and add
the replacement as a new key. `PermissionCatalogEntry.category` exists only
to group rows for the Roles & Permissions matrix UI.

**The store owner has no permission group.** The staff form's Group is required
for every other role, but for an account whose role is `store_owner`
(`STORE_OWNER_ROLE`) it is replaced by a "full access" note,
`validateStaffForm()` skips the check, and `buildStaffUpdatePayload()` never
sends a `role` or `permission_group_id`, because choosing a group sets the
account's role to that group's `based_on_role` and would demote the owner.
The staff cards count seats without the owner: "Total Staff" and "Active
accounts" both exclude `store_owner`.

**A permission group carries the id of the user it was loaded for.**
`getUserPermissionGroup()` returns `{ userId, id, permissions }` and
`hasPermission()`/`useHasPermission()`/`useOwnPermissionGroupId()`/
`useOwnGrantScope()` ignore a group whose `userId` is not the acting user's,
falling through to `fallbackPermissions(role)` instead. This exists because
the lock screen's "switch account" tile calls `login()` without ever going
through `logout()`, so `user` commits synchronously while the group read is
an awaited sql.js query: for that window AuthContext holds the *outgoing*
user's group. Do not drop the `userId` field or compare only ids in
AuthContext — the identity check at the call site is the fail-safe half
(A-55 in `docs/FIXED_BUGS.md`). A group with no `userId` (the assistant's
tool context builds one) is still honoured as-is.

**The staff list's Role column shows the permission group, not the base
role.** `getUsers()`/`getDeletedUsers()` select `permission_group_name` with a
correlated subquery on `permission_groups` (live rows only), so the list is
still one query; `staffRoleLabel()` (`components/settings/staff/staff-list-parts.tsx`)
falls back to the formatted `role` when a member has no group or the group
was deleted or has not synced yet. The Admin shield and badge variant stay
keyed on `role`. `queryKeys.staff.users`/`deleted` are tagged with
`permission_groups` as well as `users`, so a group rename, either locally or
from a sync pull, refreshes the list.

`ENFORCED_PERMISSION_KEYS` (`lib/constants/permissions.ts`) lists the keys
with a real `useHasPermission()` / `hasPermission()` call site; the Roles &
Permissions matrix reads it to mark the rest as not-yet-wired. **It is a
hand-maintained set, not derived from the codebase** — add the key to it in
the same commit as its first call site, or the matrix will keep telling
owners a live gate is "coming soon". Each entry carries a one-line
comment naming its call sites; that inline index is the one place in the
file comments are allowed to stay, because it is a lookup table rather than
an explanation. That mark is **customer-facing copy on a screen real
store owners use**, so it reads as a product roadmap note, not a dev TODO:
an outline `Badge` saying "Coming soon" (matching `data-settings-auto-sync.tsx`'s
"Pro Feature" badge), with the tooltip "This permission is coming in a future
update. Your choice is saved now, and will start granting or restricting
access as soon as it's available." Keep the honest meaning — an owner who
thinks they have restricted an employee and has not is worse off than one
told "not yet" — and keep the checkbox toggleable so they can pre-set it;
only the wording is product-voiced. `apply_discounts` joined it on 2026-09-28:
`components/pos/pos-cart.tsx` hoists `useHasPermission("apply_discounts")`
to an unconditional top-level const (never inside a `&&`, see the
hook-count crash documented in `pos-layout-header.tsx`) and gates the
"+ Add discount" button and the discount editor on it. A discount **already
on the cart** — a resumed held sale, or one that came from a loyalty
redemption — still renders read-only for a cashier without the permission:
only creating or editing one is gated. Loyalty redemption
(`pos-redeem-reward.tsx`) is intentionally independent of this key; it is a
customer-earned entitlement, not a staff price concession. The desktop cart
and the mobile drawer both render the same `POSCart`, so there is one gate,
not two.

The matrix's own markup changed shape on 2026-09-28: it is now div/grid/ARIA
(`role="table"` / `"rowgroup"` / `"row"` / `"columnheader"` / `"cell"`) like
every other table in the app, not a raw `<table>`. A future
permission-category pass adds rows by rendering another `role="row"` grid
with the shared `gridStyle`, and queries them in tests by `[role="row"]`
rather than `tr`. The header rowgroup carries `sticky top-0` and each row's
first cell `sticky left-0`; the scroll box is a `ScrollFade` that takes its
height from the Settings panel (`h-full` on the roles `TabsContent` plus
`flex-1 min-h-0` here), so don't reintroduce a fixed pixel height.

A category title row ("Sales & POS") is `bg-slate-200 dark:bg-slate-800` with bold
`text-slate-900` text, not the column header's `bg-muted`, because its checkbox
ticks every permission in the category and must not be mistaken for one
permission's row. The sticky first cell repeats the row's background so the
label stays opaque while scrolling.

On phones it stays **one matrix, horizontally scrolled**, the dense-ledger
treatment (`overflow-x-auto` + pinned name column), not the card-list swap
`supplier-table.tsx`/`activity-log-page.tsx` do: a permission is only
meaningful next to the groups it is compared against, and a card per
permission with one line per group is longer and harder to scan than the
grid. The name column is `minmax(min(45vw,220px),1.5fr)` so it gives back
width on a narrow screen instead of eating it; group columns floor at
110px. If the group count ever makes this genuinely unusable, the next step
is a group filter above the matrix, not a per-permission card list.

Four more Sales & POS keys joined it on 2026-09-28, all following the same
pattern (unconditional top-level `useHasPermission()` const, existing state
still rendered read-only, only the trigger gated):

- `override_price` — `components/pos/pos-cart-item.tsx`. The reseller /
  store-markup unit-price input is the app's **only** "type a different
  price for this line" surface; without the permission the line falls back
  to the read-only `{price} each` label, so a markup already on a resumed
  cart still shows. It is floored at the product's own price (it can raise a
  line, never discount it), which is why `sales_staff` was **granted** this
  key in `DEFAULT_GROUP_PERMISSIONS` when enforcement landed — the cashier
  is who rings reseller sales, and withholding it would have made the
  Reseller toggle inert at the till. `specialist` deliberately still lacks
  it (stock role, matching its existing `apply_discounts` exclusion).
- `hold_sales` — `components/pos/pos-cart.tsx` (the "Hold" button, named
  "Hold Sale" for assistive tech, rendered by `pos-cart-actions.tsx`, whose
  flex row needs no column lookup when a button is hidden) and
  `components/pos/held-transactions-dialog.tsx` (the "Recall" button).
  Creating a hold and resuming one are both gated; the amber "N on hold"
  banner and the held list itself are not, so a cashier without the right
  can still see a colleague's sale is parked on this till. The dialog's
  "Discard" button is deliberately **left ungated** — discarding is neither
  holding nor resuming, and `void_refund_sales` is the nearest destructive
  key; revisit if that reads wrong in practice.
- `view_sales_history` — `components/pos/pos-main-tab-nav.tsx` (the "Recent
  Sales" trigger) and `components/pos/pos-system.tsx` (the panel itself and
  the `resolvedTab` fallback, because `?tab=history` is reachable by URL, so
  hiding the trigger alone is not a gate). This is **"does the tab exist at
  all"** and is cleanly separable from `view_activity_log`, which answers
  **"whose sales appear in it"** (`pos-transaction-history.tsx` scopes
  `getRecentSales` to the acting user without it). The two compose: no
  history key, no tab; tab but no activity-log key, own sales only.
- `reprint_receipt` — `components/pos/transaction-details-dialog.tsx`
  ("Print Receipt" and the "Print Tax Invoice" dropdown beside it). The
  receipt shown straight after checkout (`pos-receipt-dialog.tsx`) is part
  of `process_sales` and stays ungated; this is only the after-the-fact copy
  pulled out of transaction history. `proforma-preview-dialog.tsx` prints a
  quote, not a receipt, and is likewise untouched.

`run_daily_close` joined them on 2026-09-29, and the finding that got it
there **overturns the previous pass's conclusion**, which had looked only at
`daily-close-actions.tsx` (Print / Export CSV / Export PDF) and called Daily
Close a read-only report with nothing to run. The action row is not the only
thing on that screen. `daily-close/daily-close-header.tsx` — the
"Daily Close Ready … use this for end of day reconciliation" banner — carries
**two buttons that were missed**, and they are the only controls on the whole
Daily Close surface that write anything:

- **Download Local Backup** → `useSettings()`'s `handleDownloadBackup`, which
  serialises **the entire SQLite database** to a `.drx` file (via
  `backupDatabaseToFile()` under Tauri, a `Blob` download on web).
- **Cloud Sync Now** → `handleSync(true)`, a forced full push/pull round.

Those are the same two operations `data-settings.tsx` offers on the Data &
Sync tab, which sits behind `backup_restore_data` — so the Daily Close banner
was a **real leak**: every role, `sales_staff` included, could take a
complete copy of the store's database off the device from the Reports page,
by a route the Settings gate never covered. That is the strongest argument
for the key: there is no ledger-locking "close the day" write in this app
because the close **is** securing the day's data, and this banner is where it
happens.

So `run_daily_close` gates the banner's action group (one hoisted
`useHasPermission()` const, hide-the-trigger-preserve-the-state as usual);
the alert text, and the whole report below it, stay readable by every role.
The previous pass's other conclusion still stands and is **deliberately kept**:
the report *view* is **not** gated — a cashier plausibly needs to see their
own day's numbers, Daily Close is the `/reports` fallback panel for a role
without `view_reports`, and gating the view would leave such a role on a page
with no panel at all. Reading the day is open; running the close is not.

This is a **deliberate narrowing with no compensating grant** —
`specialist`, `sales_staff` and `auditor` lose both buttons — and the usual
"reproduce today's behaviour" rule is *not* applied here, because the
behaviour being reproduced is the leak. `run_daily_close`'s default holders
(admin, manager) are exactly `backup_restore_data`'s, so the two gates agree
on day one; if a store ever diverges them, AND the backup button with
`backup_restore_data` too rather than re-opening it.

The other four Sales & POS keys were **removed from the catalog** on
2026-09-29 — see "Removed from the catalog" below.

Twelve **Inventory & Stock** keys followed on 2026-09-28, in the same
category-by-category pass. This category is where the migration **from
coarse role gates to per-permission gates** actually starts paying off, so
several of these are conversions rather than brand-new gates — each one is
noted below with what it widens or narrows:

- `view_cost_fields` — `components/products/catalog-list.tsx` +
  `catalog-row.tsx` (the Avg Cost column, header and cell, removed
  together via `CATALOG_GRID_COLS` so the grid doesn't leave a blank
  column) and `components/products/product-details/product-pricing-info.tsx`
  (Avg Cost Price, Last Bought Price and the whole profit block). This
  **closes a real leak**: only the profit block was gated before (by a
  direct `user?.role !== "sales_staff"` check); the cost figures above it
  were shown to every role, cashiers included, on two screens a cashier can
  reach. The key's defaults (admin/manager/specialist/auditor, never
  `sales_staff`) reproduce that old role check exactly, so the profit block
  is behaviour-neutral and only the cost figures change.
- `edit_product_price` — `catalog-row.tsx` (the selling-price quick edit)
  and `components/stock-batch/audit-ledger-step.tsx` (the Counted Selling
  cell). `edit_product_cost` — `audit-ledger-step.tsx`'s Counted Cost cell
  (a product-wide cost correction applied to every active batch) and, since
  2026-11-13, the per-batch correction in the catalog Batches tab, which also
  needs `view_cost_fields` (see "Batch cost correction"). A withheld key leaves the
  figure on screen read-only in both places, but the **two surfaces are
  protected differently**. In `catalog-row.tsx` the new key *composes* with
  the existing coarse check rather than replacing it —
  `canEdit && canEditSellingPrice`, where `canEdit` is
  `canManageStockBatch`. In `audit-ledger-step.tsx` there is **no direct
  `canManageStockBatch` check at all**: the file holds only the two
  `useHasPermission` consts, and the coarse protection sits **upstream**.
  The audit screen renders only while `isAuditing` is true
  (`components/stock-batch/inventory-audit-overlay.tsx` returns `null`
  otherwise), and `lib/hooks/use-stock-batch-management.ts` now sets
  `isAuditing` only when `perform_stock_audit` is held — so the whole audit
  flow is gated before the Counted Cost/Counted Selling cells are ever
  reached. Don't "restore" a per-cell `canManageStockBatch` composition
  there expecting parity with the catalog row; the gate is the audit
  entry point. The Add Product
  form's Selling Price input is deliberately **not** gated: it is part of
  creating the product at all, which is `manage_products`.
- `adjust_stock_counts` — `catalog-row.tsx`'s stock-quantity quick edit.
  This is a real, discrete feature and not a duplicate of
  `perform_stock_audit`: the quick edit is a single-product correction
  that goes through `submitStockAudit()` as a one-item reconciliation,
  whereas the audit is the whole cycle-count flow.
- `perform_stock_audit` — `components/dashboard/dashboard-header.tsx`
  (Start Audit, desktop), `components/stock-batch/stock-batch-management.tsx`
  (the mobile button) and `lib/hooks/use-stock-batch-management.ts` (the
  `/inventory/audits` route effect, which is the real gate — the route is
  typeable). **Converted from `isAdmin`**, which widens it to `specialist`,
  the stock-owning role that already held the key by default.
- `view_stock_adjustment_history` — `stock-batch-tab-nav.tsx` (the
  Movements tab), `stock-batch-management.tsx` (its panel) and
  `use-stock-batch-management.ts` (the `/inventory/ledger` redirect and
  prefetch). **Converted from `canManageStockBatch`**, which widens it to
  `auditor` — a read-only role gaining a read right, and nothing else.
- `manage_purchase_orders` — `components/procurement/purchase-order-details.tsx`
  (Edit Order, Delete, Mark as Sent), the `/procurement/new` and
  `/procurement/edit` routes via `RequireRole`'s new `permission` prop, and
  the Procurement header's "Create Order" via `PAGE_ROUTES.actionPermission`.
  `receive_purchase_orders` — the same panel's Receive Goods / Receive
  Balance. Splitting these two is the point: booking a delivery in is a
  different job from raising or amending the order it arrived against, and
  a stockroom account can now be allowed one without the other. Both keys'
  defaults match `canManageStockBatch`'s population exactly
  (admin/manager/specialist), so the conversion is behaviour-neutral on day
  one. Download PDF and the order itself stay ungated.
- `manage_suppliers` / `view_suppliers` — the add/edit and read thirds of
  the supplier split. `manage_suppliers` gates
  `components/stock-batch/supplier-detail-pane.tsx`'s "Edit Details" (the
  action row falls back to "New Order" across the full width),
  `supplier-table.tsx`'s inline rating quick-edit and empty-state "Add
  Supplier", `supplier-management.tsx`'s `?action=add` handler, and the
  Vendors header action. `view_suppliers` gates
  `components/procurement/procurement-tab-nav.tsx`'s Vendors tab and the
  `/procurement/vendors` route via `RequireRole`.
- `request_stock_transfers` — `components/pos/pos-layout-header.tsx`. Note
  the **two mechanisms that already existed** and how they reconcile: the
  store-wide `store_profile.staff_can_request_transfers` toggle is *not*
  an older version of this key, it is a different axis, and both still
  apply. The composition is now
  `process_sales && request_stock_transfers && (manage_staff || staff_can_request_transfers)`
  — the key is the acting group's own right, the toggle is the store's
  opt-in for non-admin-tier accounts. `sales_staff` was **granted** the key
  in `DEFAULT_GROUP_PERMISSIONS` at the same time: the toggle exists
  precisely so cashiers can pull stock in, and ANDing it with a key they
  lacked would have silently killed that feature in every store using it.
  Unticking the key now actually withholds the button, which it previously
  did not.
- `export_product_list` — `components/stock-batch/import-export-toolbar.tsx`'s
  Export dropdown (CSV / XLSX / PDF). Import is a different right and stays
  under `manage_products`, so the toolbar keeps a working control. `auditor`
  was **granted** this key in `DEFAULT_GROUP_PERMISSIONS` — the dropdown is
  reachable by every role today and an auditor already holds
  `export_reports`, so withholding it would have been a narrowing. It *is*
  a deliberate narrowing for `sales_staff`, who could previously export the
  whole catalog including its cost columns.

Two pieces of shared plumbing came out of this and are reusable for the
remaining categories:

- `RequireRole`'s `permission` prop (`components/auth/require-role.tsx`) —
  a specific key required **on top of** the coarse
  `isAdmin || canManageStockBatch` baseline, never instead of it, so
  converting a route never widens it by accident. `RequireRole` is the only
  enforcement point for these routes in a local-first app with no server
  guard, so a typeable URL must redirect, not just hide a link.
- `PAGE_ROUTES.actionPermission` + `resolveHeaderAction`'s trailing
  `hasActionPermission` callback (`lib/constants/dashboard-page-routes.ts`).
  The callback defaults to granting everything, so unannotated routes and
  existing callers are untouched.

`print_product_labels` joined the enforced list on 2026-09-29, and this too
**overturns the previous pass** — not its evidence, which was right, but what
it concluded from it. `barcode-print-dialog.tsx` and `barcode-label-sheet.ts`
are real, complete and tested; the dialog's only mount was in
`stock-overview.tsx`, keyed off a `selectedProduct` state whose setter was
never called from anywhere. That is not "no feature exists" — it is a
finished feature with no door. The previous pass left both the feature and
the key dormant; the right answer was to hang the door, which is a
four-line change:

- `components/products/catalog-detail-panel.tsx` — the overflow menu on the
  catalog detail panel already existed and held exactly one item ("Edit
  Product"). A "Print Labels" item joins it, gated on a hoisted
  `useHasPermission("print_product_labels")` const, and the panel owns the
  dialog's open state locally. The **menu button itself** is now
  `canManageStockBatch || canPrintLabels` rather than `canManageStockBatch`
  alone, with "Edit Product" gated individually underneath, so a group with
  the print right and no edit right still gets a menu instead of nothing.
  It gained an `aria-label="Product actions"`; it was an unlabelled icon
  button before.
- `components/stock-batch/barcode-print-dialog.tsx` — its prop type narrows
  from `POSProduct` to a new exported `BarcodeLabelProduct`
  (`id`/`name`/`barcode?`/`unit_price`), which is exactly the four fields a
  label carries. `POSProduct` satisfies it structurally, and the catalog's
  camelCase `ProductViewModel` maps onto it at the call site
  (`sellingPrice` → `unit_price`), so no product shape had to change.
- `components/stock-batch/stock-overview.tsx` — the dead mount, its dead
  `selectedProduct` state and the now-unused imports are gone.

Defaults are **unchanged and behaviour-neutral**: the key's holders (admin,
manager, specialist) are exactly `canManageStockBatch`'s population, which is
who could open that menu before, and the item it sits beside is new — nobody
loses anything they had.

**Barcode label dialog layout and paper (2026-11-13).** The dialog is a
flex column: `DialogContent` is `overflow-hidden`, the body between header
and footer is the only scroller (`flex-1 min-h-0 overflow-y-auto
overflow-x-hidden`, marked `data-label-dialog-body`), and the Cancel/Print
footer sits outside it, so it is always on screen. The old grid layout let a
wide barcode SVG (a product with no barcode prints its 36-char UUID, about
114 mm of bars at 1px per module) widen the grid track and scroll the dialog
sideways, and at 1280×600 the footer scrolled out of view. Barcodes on
screen and on paper carry `max-width: 100%; height: auto` (the jsbarcode SVG
has a `viewBox`, so it scales instead of clipping). `barcodeFit()` in
`barcode-label-sheet.ts` encodes the value with jsbarcode, counts modules at
1 CSS px (0.2646 mm) each and compares against the label's inner width; when
it does not fit, the dialog says the code will be squeezed and may not scan,
rather than silently printing an unscannable label. A value jsbarcode refuses
outright (CODE128 takes ASCII only, so `café123` or `€12` throw) comes back
as `reason: "unencodable"`, and react-barcode would swallow the same error
and draw an empty SVG. So both dialogs pick the code through
`labelBarcodeValue()` (`barcode-label-markup.ts`, built on
`canEncodeBarcode()`): the barcode when it encodes, otherwise the product id,
for the preview, the print template and the bulk markup alike. The single
dialog then says the barcode has characters a label can't encode and that
the id prints instead. Paper layouts live in
`LABEL_LAYOUTS` (roll 50×25 mm, one per page; A4 3×8 of 63.5×33.9 mm with
Avery L7159-style margins), the chosen layout is a per-device
`localStorage` convenience (`STORAGE_KEYS.labelPrintLayout`, read and
written in try/catch by `use-label-layout.ts`, untouched by store switches),
and the product name obeys display caps through `useUppercaseDisplay()` for
both the on-screen name and the printed `text-transform`.

**Labels for many products at once (2026-11-13).** The desktop catalog
toolbar (`product-database-filters.tsx`, gated on `print_product_labels`)
has a Print labels button that opens `barcode-bulk-print-dialog.tsx` for
whatever the search and the Category/Inventory filters currently show; there
is no row selection (narrow the list instead) and the toolbar is `lg`+ only.
The dialog reuses `BarcodeLabelOptions` ("Labels per product", paper, start
position; `totalLabels` feeds the "N labels on M sheets" line). Unlike the
single-product dialog it renders no off-screen React labels: `buildLabelHtml`
in `barcode-label-markup.ts` draws each label's SVG with jsbarcode at print
time, and `buildMultiProductSheetHtml` repeats each product's label per copy
and packs them through the same `packLabels` the single dialog uses. A job is
capped at `MAX_BULK_LABELS` (2000) and the dialog blocks Print above it; a
product with no barcode, or one `canEncodeBarcode()` rejects, prints its
product id and the dialog counts both together.

`delete_products` and `delete_suppliers` joined the enforced list on
2026-09-29 as well, and they are the **third** reversal of that morning's
removal pass — but a different kind. `run_daily_close` and
`print_product_labels` were re-investigation errors: the feature was there
and the pass missed it. These two were not. The removal finding was
factually correct (no `deleteProduct`/`deleteSupplier` query, no
`softDelete()` call site, no menu action, `useDelete()` with zero callers)
and the conclusion drawn from it — "a key with no action does not sit in the
catalog" — still stands. What changed is the **product** decision: not being
able to delete a product or a vendor is a real gap, so the action was built
and the key came back with it, in the same commit, exactly as the standing
rule requires.

**The deactivate-vs-delete design, and why it differs per entity.** Both are
soft deletes (`softDelete()`, `_deleted = 1`, a `DELETE` on the sync queue),
never `remove()`. Neither cascades: nothing rewrites `sale_items`,
`purchase_order_items` or `stock_batches`. That is safe **only because every
historical join is a plain `JOIN`/`LEFT JOIN` with no `_deleted = 0` filter
on the joined side** — `reports.ts`'s top-products/category queries join
`products` bare, and `procurement.ts` / `local-database.ts` LEFT JOIN
`suppliers` bare — so a deleted product's or vendor's **name still resolves
on the records it already appears in**. Deleting removes it from the
catalog, the till and the directory; it does not rewrite history. If a future
change ever adds `_deleted = 0` to one of those joins, these deletes silently
start erasing report rows — that filter is load-bearing in its absence.

**That absence is pinned by tests, not just by this note** (added 2026-09-29).
Each one seeds a product/vendor, records history against it, soft-deletes it
through the real `deleteProduct()`/`deleteSupplier()`, then runs the actual
query function and asserts the historical row still resolves the name. All
sixteen go red the moment a `_deleted = 0` filter is added to the join they
protect (verified by temporarily adding one to every join below):

- `__tests__/deleted-product-report-history.test.ts` — `reports.ts`:
  `getBIMetrics()`'s `topSellingByRevenue` / `topSellingByQuantity` /
  `categoryDistribution` / `productPerformance`, `fetchTopSellersReportData()`,
  and `getPurchasePatterns()`'s `slotCategoryData`.
- `__tests__/deleted-product-sales-history.test.ts` — `sales.ts`:
  `getSaleItems()`, `getTransactionDetails()`, `getRecentSales()`'s
  `item_names`, `getDailyCloseData()`'s `itemsToday`; plus `customers.ts`'s
  `getCustomerTransactions()` `item_names`. (`getResellerCommissionSales()`
  uses the same `item_names` subquery: all of them now come from
  `SALE_LINE_NAMES_SQL` in `lib/db/queries/sale-line-summary-sql.ts`.)
- `__tests__/deleted-entity-procurement-history.test.ts` — `procurement.ts`:
  `getPurchaseOrders()` and `getPurchaseOrderById()` (`vendor_name`, which
  falls back to "Self / Walk-in Purchase" if the vendor join is filtered) plus
  their product joins, `getPurchaseOrderItemsForDetail()`;
  `local-database.ts`'s `getStockMovements()` / `getStockAdjustments()`
  (product **and** supplier name); and `stock-transfers.ts`'s
  `getStockTransferHistory()` source/destination product names.

Every one of those joins now also carries a two-line comment at the join
itself pointing back here, so the warning is visible where the edit would be
made. `reports.ts`'s `fetchStockBatchReportData()` and `inventory.ts`'s
expiry/oversold/fast-mover reads are **not** in that set: they already filter
`m._deleted = 0` on purpose, because they report on *current* stock rather
than on history.

- `delete_products` — `components/products/catalog-detail-panel.tsx`'s
  overflow menu (a third item beside Edit Product and Print Labels, opening
  `components/products/product-delete-dialog.tsx`), backed by
  `deleteProduct()` in `lib/db/queries/products.ts`. **Two blockers, both
  hard**: stock on hand across the product's active batches, and membership
  of a still-receivable purchase order
  (`pending`/`sent`/`partially_received`). `getProductDeletionBlockers()`
  reads both in one pass; the dialog reads it for **wording** and
  `deleteProduct()` re-checks it for **enforcement**, so a stale dialog
  cannot slip a delete through. The reasoning is the same shape as the
  customer dialog's "settle the balance first": stock batches are not
  cascaded, so deleting a product with stock leaves those units still
  counted in total stock value (`local-database.ts`'s
  `WHERE _deleted = 0 AND is_active = 1` sums batches, never joining
  `products`) with no product to show for them — an inventory figure that
  cannot be reconciled to anything. An open PO is the same harm arriving
  later: receiving books new batches against `product_id`, so the delivery
  would create stock for a product that no longer exists. **Sale history is
  deliberately not a blocker** (per the join note above).
  The stock-on-hand check sums `ABS(quantity)`, not `quantity` (corrected
  2026-09-29 after a review found the netting bug). This app really does
  produce negative-quantity batches — `inventory.ts`'s FEFO deduction books
  an oversell rather than refusing the sale, and `getOversoldAlerts()`
  reports the result — so a plain `SUM(quantity)` let a product with a `+5`
  and a `-5` batch net to `0` and be judged deletable, even though both rows
  are real and both still count in the stock-value total, which sums
  `cost_price * quantity` over **every** non-deleted batch regardless of
  sign (`inventory.ts`'s `getStockBatchStats()`, `reports.ts`'s
  `getBIMetrics()`). A lone negative batch is the same harm with the sign
  flipped: orphaning it leaves negative value in the total with no product
  to trace it to. So the guard blocks on **any non-zero batch quantity**,
  positive or negative — the figure it reports (and the dialog's "still has
  N in stock") is therefore a count of units still sitting on non-empty
  batch rows, not a net inventory position. A genuinely emptied batch
  (`quantity = 0`) still does not block, which is what keeps a sold-through
  product deletable. There is
  **no "deactivate" alternative offered for products, on purpose**:
  `products.is_active` is read by the inventory-dashboard widget
  (`getStockBatchStats()` in `lib/db/queries/inventory-stats.ts`, for
  `active_products`, `low_stock_count` and `critical_stock_count`, and —
  since the `A-53` fix — `getLowStockAlerts()` in `inventory-alerts.ts`, which
  keeps the card's drill-down list over the same population), by the PO line
  suggestions (`po-line-intelligence.ts`) and stock-velocity insights
  (`stock-velocity-insights.ts`), and on the server by
  `StorefrontCatalogService::storeProducts()`, so an `is_active = 0` product
  is also hidden from the public storefront and its checkout. The POS search,
  the catalog list and reports do not filter on it, so the till shows nothing.

  **Low-stock card and its list.** `getStockBatchStats()`'s
  `low_stock_count + critical_stock_count` and `getLowStockAlerts()`' rows
  must always describe one population: not soft-deleted, `is_active` 1 or
  NULL, `reorder_level > 0`, and on-hand counted only over batches the sale
  path could dispense (active, non-expired). `A-53` was these two drifting —
  the list had no product-level `is_active` filter, so a card reading "2 low
  on stock" could sit above five names, three of them retired products. If
  you change either query's predicates, change both, and keep
  `__tests__/inventory-stock-alerts.test.ts`'s agreement case (which asserts
  the list's length equals the two counts summed) passing. One difference is
  deliberate: the list is `LIMIT 5`, so it is a sample of the count rather
  than all of it. The other one — the list scoping batches only through
  `products.store_id` while the stats query scoped `stock_batches.store_id`
  directly, so a batch attributed to another store but hanging off this
  store's product inflated the list's on-hand figure and not the card's —
  was `A-120`, fixed on 2026-10-01: the list's `LEFT JOIN stock_batches`
  now carries `AND inv.store_id = ?` when a store is active. That is strict
  equality with **no `IS NULL` fallback**, deliberately, because the stats
  subquery is strict too — admitting `store_id IS NULL` batches on one side
  only would recreate exactly the divergence the fix closes, so a legacy
  `store_id`-less batch is excluded from both the card and the list while a
  store is active. `products.is_active` is deprecated (A-440, DEC-005):
  no reader filters on it any more (`getStockBatchStats`, `getLowStockAlerts`,
  `getSiblingBranchExcessForProducts`, `getDeadStockExposure`, the server
  storefront) and `AddProductDialog` no longer writes it at all: a create
  relies on the column default of 1 (client schema and MySQL both), which
  keeps old tills that still filter on it seeing new products, and an edit
  leaves it out so the stored value stands. It used to derive it from
  `transformProduct()`'s stock-based `status`, which deactivated every edited
  out-of-stock, low-stock or expired product (`A-439`); `status` is a display
  value only and must never be written back. `show_online` is the only
  publish flag; `stock_batches.is_active` is a different, live column. Building a real deactivate feature
  on it would still mean adding a new `is_active` filter to **every**
  catalog/POS/report read before it could safely gate visibility anywhere,
  which is a much larger and riskier change than this feature warrants, and
  would silently hide products in any store whose imported rows already
  carry `is_active = 0`. That — not an unused column — is why the
  delete-feature work chose a guarded soft-delete instead.
  A product with no stock and no open order is already functionally
  "deactivated" by having nothing to sell; the delete is what removes the
  row from the picker.

  **Shared expiry and stock attention definition (A-521, DEC-039, A-574, DEC-090).**
  One rule decides expired, sellable and on hand everywhere: a batch is
  sellable through its stored expiry date and expired from the next local
  calendar day. It lives in `lib/utils/batch-expiry.ts`:
  `sellableThroughSql(column)` (no date, or `date(column) >= today`),
  `expiredSql(column)` (`date(column) < today`), and for TS
  `isBatchSellable(expiry, today?)`, `isBatchExpired(expiry, today?)` and
  `daysUntilExpiry(expiry, today?)` (calendar days; `0` is "Expires today").
  `localDay(offset)` / `localDayLiteral(offset)` are the one "today", the
  device-local date (same as `getLocalTodayDate()`), never SQLite's UTC
  `date('now')`. `lib/db/queries/stock-attention-sql.ts` builds on it:
  `expiredBatchSql(alias)` (active, `quantity > 0`, expired),
  `expiringBatchSql(alias, days)` (same, today through today plus `days`),
  `missingExpiryBatchSql(alias)` (active, `quantity > 0`, no date) and
  `dispensableQuantitySql(alias)` (the on-hand rule). The sale path's FEFO
  picks (`getBatchesForProduct`, `getAllActiveBatchesForProduct`,
  `getAnyActiveBatchForProduct`, `mostRecentBatch` in
  `inventory-sale-stock.ts`), POS stock (`getProductsWithStock`), transfers
  (source batches and the product picker), add-on stock, the low-stock alert
  and report, the near-expiry report, the expiry-velocity and dead-stock
  insights, the sibling-branch excess cue, the import preview's "already
  expired", the product status and the batch lists (batch history, Needs
  attention, Analytics expiring soon, product stock info) all use it. So on
  its expiry day a batch is on hand, sold first by FEFO, counted "expiring"
  and shown "Expires today"; at local midnight it flips to expired and the
  sale is blocked, with no override (a store-level policy is only an Idea in
  `docs/FEATURE_ROADMAP_SPEC.md`). Month-only imports stay stored as the 1st
  of the month on purpose (DEC-090). Tests run the boundary in Africa/Lagos,
  America/New_York and Pacific/Auckland (`__tests__/batch-expiry.test.ts`,
  `__tests__/expiry-day-sellable.test.ts`). The literal
  is generated, never user input. `getStockBatchStats()` (batch counts for
  Stock overview, Finish setting up and the assistant),
  `getExpiringBatches()` (the inventory page's Needs attention list: expired
  plus expiring batches, so its length equals `expired_count +
  expiring_soon_count`), the catalog's `missing_expiry_batches` and
  `getStockAttention()` all build on them. Both stats queries default the
  window to `DEFAULT_EXPIRY_WARNING_DAYS` (90, the schema default), so an
  omitted argument never narrows the window below what a caption promises.
  The attention key carries the local day from `useLocalDay()`
  (`lib/hooks/use-local-day.ts`), so the counts move at local midnight with
  no sale or sync.
  `getStockAttention(expiryDays)` (`lib/db/queries/stock-attention.ts`,
  hook `useStockAttention()`, key `queryKeys.stockBatches.attention`) is
  what the dashboard's Needs attention and the sidebar read. It returns
  **products** per row (`expired`, `expiring`, `outOfStock`, `lowStock`,
  each `{ id, name }[]` sorted by name), plus `expired.batchCount` /
  `expired.value` and `expiring.batchCount` / `expiring.nearestExpiry` for
  the row text. Out and low only cover products in `recentlySoldSql()`
  (distinct `sale_items.product_id` of non-deleted sales in the last 30
  days, through `idx_sales_store_id_created_at` and `idx_sale_items_sale_id`,
  pinned by an `EXPLAIN QUERY PLAN` test), tracked, with `reorder_level >
  0`; out is on hand `<= 0`, low is `0 < on hand <= reorder_level`.
  `lowStock.unsoldCount` is the number of tracked, `reorder_level > 0`
  products that are low by that same rule but not in `recentlySoldSql()`
  (the row's columns are `tracked` and `sold`; DEC-084).
  `stockAttentionIds()` turns the result into sets that `matchesCatalogStatus`
  reads for `expired`, `expiring_soon`, `sold_out_of_stock` and
  `sold_low_stock` (deep-link with `/inventory/catalog?status=<status>`), so
  each count equals its list. The catalog's own `low_stock` and
  `out_of_stock` filters are unchanged and still show every product.
  `attentionBadgeCount()` (expired + out of stock) is the sidebar Inventory
  badge, shown uncapped and only to users holding one of
  `STOCK_ATTENTION_PERMISSIONS`, the same rule as the dashboard's stock rows,
  so it never shows a number the user can't open (2026-12-29).
  `useStockAttention(enabled = true)`: the sidebar and
  `useDashboardAttention` pass `useHasPermission(STOCK_ATTENTION_PERMISSIONS)`,
  so for anyone without one of them the store-wide read never runs (it would
  otherwise rerun on every sale and sync and be thrown away). The catalog
  (`product-database.tsx`) keeps the default. Coverage:
  `__tests__/stock-attention.test.ts`, `__tests__/dashboard-sidebar-inventory-badge.test.tsx`.

  **Three places compute "inventory/stock value", and they must agree.**
  `getStockBatchStats()` (dashboard "Inventory Value"), `fetchStockBatchReportData()`
  (Stock Batch Report's per-product "Stock Value" column) and `getBIMetrics()`'s
  `stock_batchValueData` (BI/Analytics) all sum `quantity * cost_price` over
  `stock_batches`, but `getBIMetrics`'s version used to scope only on
  `stock_batches.store_id` directly, with no product join at all — so it kept
  counting a deactivated/deleted product's leftover batch value that the other
  two correctly exclude. Fixed to join `products` and require both `m._deleted
  = 0`/`inv._deleted = 0` and (when a store is active) both `m.store_id`/
  `inv.store_id`, matching the other two exactly. If you touch any of these
  three queries, change the other two the same way and keep
  `__tests__/bi-stock-value-matches-dashboard-formula.test.ts` passing.
- `delete_suppliers` — `components/stock-batch/supplier-detail-pane.tsx`'s
  action row (a "Delete Supplier" outline button beside Edit Details and New
  Order, opening `components/suppliers/supplier-delete-dialog.tsx`), backed
  by `deleteSupplier()` in `lib/db/suppliers.ts`. The row's column count is
  now a literal-class lookup (`ACTION_GRID_COLS`, same mechanism as
  `CATALOG_GRID_COLS`) because it varies from
  one to three buttons with the two keys. It sits in the **detail pane, not
  `supplier-table.tsx`'s rows**: the table has no row menu at all (its only
  row affordance is the inline rating pencil), and a destructive action on a
  row you may have clicked by accident is the wrong place for one.
  **One blocker**: money still owed, summed by
  `getSupplierOutstandingBalance()` over unpaid purchase orders — the exact
  mirror of `customer-delete-dialog.tsx`'s guard, from the payable side
  instead of the receivable one. Deleting a vendor you still owe erases the
  payable from the directory's "₦X owed to N suppliers" summary while the
  orders stay on the books. "Unpaid" is
  `COALESCE(payment_status, 'unpaid') != 'paid'`, not a bare
  `payment_status != 'paid'` (corrected 2026-09-29): SQLite evaluates any
  comparison against NULL to NULL, so a row whose `payment_status` is
  explicitly NULL — which the schema default never produces, but an older
  client version or a data import can — would be excluded from "unpaid"
  despite plainly not being paid, letting a vendor with real debt be
  deleted. **The same predicate has to appear in both places**:
  `getSupplierOutstandingBalance()` and `getSuppliers()`'s `total_debt`
  join, because the delete dialog's copy points the user at the directory's
  owed figure, so the two undercounting differently would be worse than
  either undercounting alone. **Order history is not a blocker.** Unlike
  products, suppliers **do** have a real, user-editable deactivate state —
  `suppliers.is_active`, set by the Add/Edit Supplier dialog's Active toggle
  and shown as the Active/Inactive badge on this very pane — so the
  non-blocking delete dialog **names it**: "If you only want to stop ordering
  from them, set them to Inactive under Edit Details instead." That is the
  asymmetry in one line: products get a guard because they have no softer
  option, suppliers get a signpost because they do.

Defaults follow the catalog's standing rule that `delete_*` keys are
admin/manager only: `manager` holds both, `specialist` (the stock-owning
role) holds neither despite holding every other Inventory & Stock write key,
and `sales_staff`/`auditor` hold neither. The safety-check design does not
change that calculus — the guards stop a *destructive mistake*, not an
*unauthorised* one, and a store that wants its stock specialist deleting
dead catalog rows ticks one box. Nothing narrows on day one, because neither
action existed before.

`approve_stock_transfers` joined the enforced list on 2026-09-29 too, and it
is the **fourth** reversal of that morning's removal pass — and, like the two
deletes, a product decision rather than a missed file. The removal finding
was re-traced from scratch and every line of it holds: `transferStock()`
(`lib/db/queries/stock-transfers.ts`) deducts the source batches FEFO,
opens the destination batch and writes **both** `transfer_out`/`transfer_in`
movement rows inside one `transaction()`, so the stock lands the instant the
dialog is submitted; `needs_review` is set on both legs only when
`checkIsAdmin(initiatedByRole)` is false, i.e. a non-admin initiator; and
nothing anywhere read that status except two amber badges
(`stock-movement-desktop-row.tsx`, `stock-movement-mobile-group.tsx`) that
the detail modal did not even repeat. No pending queue, no accept/reject.
The label was the lie, not the mechanism.

**Option A (a real approval queue) was considered and deliberately not
built.** The decisive argument is not risk, it is that the flow does not
have two parties in the places an approval queue assumes:

- **The requester IS the destination.** `transfer-stock-dialog.tsx` pins
  `destStoreId` to the acting store for a non-admin (`isAdmin ?
  manualDestStoreId : activeStoreId`) precisely so a cashier can only PULL
  stock in, never push it out. An "confirm it arrived at the destination"
  gate would therefore be the cashier approving their own request. The party
  with an exposure here is the **source** store, which is losing stock, and
  the person who should check is the **owner**, after the fact — which is
  exactly the shape `needs_review` already has.
- `receive_purchase_orders` is not the precedent it looks like. A supplier
  delivery has a genuine gap in time and custody between ordering and
  arrival; a store-to-store transfer in this app is one atomic local write
  across two stores on the same synced database.
- The data model actively resists it. The header note at the top of
  `stock-transfers.ts` records why there is no `stock_transfers` table: a
  new table needs a matching Laravel migration before it can round-trip
  through cloud sync, and a pending transfer held in an unsynced local table
  would be invisible on every other terminal. A pending state is exactly the
  thing that must sync. With a live multi-store customer on this flow since
  2026-09-25, that is a change that needs product sign-off and a server-side
  commit, not a permission pass.

**Option A stays on the table as a follow-up** if a store ever reports
receiving-end disputes ("it says it arrived, it never did"); it would need a
synced pending state (server migration included) and would change the
multi-store UX for anyone already using transfers. Do not ship it off the
back of this entry.

So **Option B**: the existing flag was made actionable, and the key's label
changed with it — `approve_stock_transfers` is now **"Review Stock
Transfers"**, not "Approve Incoming Stock Transfers", because the label must
describe what the key gates. It gates the **"Mark Reviewed"** action in
`components/stock-batch/stock-movement-detail-modal.tsx` (one hoisted
`useHasPermission("approve_stock_transfers")` const, as usual), backed by
`markStockTransferReviewed()` in `lib/db/queries/stock-transfers.ts`.

- The action lives in the **detail modal, not the ledger row**. The rows are
  virtualized and the whole ledger is click-to-open; the same reasoning that
  put Delete Supplier in the detail pane rather than the table applies.
- It clears **both legs by `reference_id`**, not the one row that was opened
  — reviewing the out leg and leaving the in leg flagged is meaningless. Each
  leg is updated under its **own `store_id`**, never the acting store's,
  because the two legs live in two different stores by definition and
  `update()`'s `assertStoreOwnership` would otherwise reject one of them.
- Status goes to **`"reviewed"`, not `null`**. Blanking it would make a
  reviewed transfer indistinguishable from one that was never flagged, so
  the ledger now carries a muted "Reviewed" badge beside the amber "Needs
  Review" one. `stock_movements.status` is a nullable string on **both**
  sides already (client `schema-migrations.ts`, server
  `2026_09_23_000003_add_status_to_stock_movements.php`), so this needed **no
  schema change on either side** — which is the other half of why Option B
  was safe to ship today and Option A was not.
- It is **idempotent**: it only ever selects rows still sitting at
  `needs_review`, so a second click, or two devices reviewing the same
  transfer, writes nothing and reports 0. The modal says "already reviewed"
  rather than failing.
- The amber flag itself stays visible to **every** role that can open the
  ledger; only the button to clear it is gated. A group without the key sees
  that a transfer needs checking and cannot sign it off.

Defaults: `manager` holds it (restored), admin holds everything.
`specialist` deliberately does **not**, despite holding every other
Inventory & Stock write key including `request_stock_transfers` — it is the
one key in this category that tracks `manage_staff`'s population rather than
the stock role's, because a stock specialist signing off their own transfer
request is the exact thing the flag exists to prevent. `sales_staff` and
`auditor` hold neither. Nothing narrows on day one: the action did not exist
before.

The one remaining Inventory & Stock key, `manage_stock_batches`, was
**removed from the catalog** on 2026-09-29 — see "Removed from the catalog"
below.

Both **Prescriptions** keys followed on 2026-09-28, in the same pass. The
category is small and was **completely ungated before this** — the
`storeType === "pharmacy"` nav check (`dashboard-sidebar.tsx`,
`mobile-more-drawer.tsx`) and the plan's `LockedModuleOverlay` decide
whether the *module* exists for the store, and nothing decided what a given
role could do inside it. That store-type gate is a different axis and still
applies; these keys sit on top of it, they do not replace it.

The split between the two keys is **the record's data vs. the fulfilment
pipeline**, which is the distinction their labels already draw:

- `manage_prescriptions` ("Manage Prescription Records") — what the doctor
  wrote. `lib/hooks/use-prescription-management.ts` gates
  `showNewPrescription`, which is the **real** gate: `?action=add` and
  `?edit_rx=<id>` are typeable, so the full-screen create/edit overlay has
  to require the key itself. `components/prescriptions/prescription-detail-panel.tsx`
  gates the "Edit" button, and `PAGE_ROUTES`' `/prescriptions` entry gained
  `actionPermission: "manage_prescriptions"` for the header's "New
  Prescription" (wired through `dashboard-header.tsx`'s
  `hasActionPermission` callback, same as Vendors and Procurement). Note it
  takes `actionPermission` **without** `actionAdminOnly` — the action was
  never role-gated, and adding the coarse `canManageStockBatch` baseline
  underneath would have narrowed it for reasons unrelated to this key.
- `dispense_prescriptions` ("Dispense Prescriptions") — medicine leaving
  the shelf, and the **whole pipeline** that ends in it, not just the last
  click: `prescription-detail-panel.tsx`'s "Process" (pending →
  in_progress), "Mark Ready" (in_progress → ready), "Dispense" and
  "Dispense Refill". Those status transitions are dispensing work, not
  record data — a pharmacy assistant can be allowed to walk the queue and
  hand medicine over without being allowed to alter what the prescriber
  wrote, and vice versa. `lib/hooks/use-pos-prescription.ts` gates the
  `/pos?dispense_rx=<id>` loader, which is the real gate for the same
  reason as the overlay: that URL *is* the dispense action (it pulls the
  prescription's items onto the till, and `use-pos-payment.ts` marks the rx
  completed from there), and it is typeable.

The record itself is never hidden — a role with neither key still opens a
prescription and reads the patient, prescriber, medication and cost detail;
only the action row goes away, and it collapses to nothing rather than
leaving an empty bar. "Process Return" is deliberately **left ungated**: it
is neither dispensing nor a record edit but a reversal of the linked sale,
and it hands straight off to the existing Return flow
(`/pos?tab=history&return_sale=…`), which carries its own
`void_refund_sales` / `view_sales_history` gates. Revisit only if that
reads wrong in practice.

`DEFAULT_GROUP_PERMISSIONS` is **unchanged** for this category
(admin/manager/specialist hold both; `sales_staff` and `auditor` hold
neither), which makes this the pass's first deliberate **narrowing without
a compensating grant**: a cashier on a pharmacy store could previously see
the Prescriptions nav item and create, edit and dispense freely, and now
cannot. That is the point of the key — dispensing is the regulated act the
`specialist` role exists for, and it was in `sales_staff`'s exclusion list
from the day the catalog was written. A single-till pharmacy that really
does have its cashier hand medicine over ticks either key onto the cashier
group in one click, which previously did nothing.

Four of the five **Customers & Loyalty** keys followed on 2026-09-28, in
the same pass. Like Prescriptions, the category was **almost entirely
ungated** — the only role checks anywhere in `components/customers/` were
two direct ones in `directory-tab.tsx` (`user?.role === "auditor"` on the
empty state's "Add Customer", and
`!isAuditor && user?.role !== "sales_staff"` on the delete control), plus
the coarse `canManageStockBatch` on the Loyalty tab's "Edit Settings".
Everything else — add, edit, and every customer's outstanding balance —
was open to every role, including cashiers, on a page a cashier reaches.

- `manage_customers` ("Manage Customers") — creating and editing a
  customer record. `lib/hooks/use-customer-management.ts` gates the
  `?action=add` opener, which is the **real** gate: that URL is typeable
  and is also exactly what the dashboard header's "Add Customer"
  navigates to, so hiding the header action alone would not be one.
  `PAGE_ROUTES`' `/customers` entry gained
  `actionPermission: "manage_customers"` for that header action (no
  `actionAdminOnly` underneath it, same reasoning as `/prescriptions`),
  `directory-tab.tsx` gates the empty state's "Add Customer" and the
  detail panel's "Edit Profile", and `components/pos/pos-customer-selector.tsx`
  gates the till's inline "Add new customer" form. That last one matters:
  it writes a `customers` row through `insert()` just like the Customers
  page does, so it is the same right, not an at-the-till concession. The
  record stays fully readable without the key — only the triggers go, and
  the detail footer collapses to "View History" alone.
- `manage_loyalty` ("Manage Loyalty Program") — configuring the
  **program**: tiers, earn rate and redemption options.
  `components/customers/loyalty-tab.tsx` gates the "Edit Settings" button
  and `loyalty-settings-dialog.tsx` adds the key to its existing
  defense-in-depth close-on-open effect. Both **compose** with the coarse
  `canManageStockBatch` rather than replacing it, so nothing widens. This
  is deliberately **not** the same thing as a cashier spending a
  customer's earned points at checkout (`pos-redeem-reward.tsx`), which
  stays independent of every staff-side key for the same reason it is
  independent of `apply_discounts`: a redemption is a customer-earned
  entitlement, not a staff concession, and the cashier who rings the sale
  is who applies it.
- `delete_customers` ("Delete Customers") — the trash control in
  `customer-detail-panel.tsx`, fed from `directory-tab.tsx`, which is the
  only way to reach `customer-delete-dialog.tsx` at all. The direct role
  check it replaces allowed `specialist` through; the key does not, which
  is the intended split (the defaults comment has excluded `delete_*` from
  `specialist` since the catalog was written). The dialog's own
  "outstanding balance, settle it first" guard is untouched — that is a
  data rule, not a permission.
- `view_customer_balances` ("View Customer Account Balances") — a pure
  **read** right over customer debt, and the one place this category
  closes a leak rather than adding a restriction. Before it, the
  directory's Balance column, the "Has debt" filter chip, the
  "₦X outstanding across N customers" summary and the detail panel's
  outstanding-balance block were all shown to every role. All four are now
  gated in `directory-tab.tsx`; the desktop row drops its balance **cell
  with its header**, via `CUSTOMER_GRID_COLS` in `customer-list-rows.tsx`
  (a literal-class lookup, same mechanism as `CATALOG_GRID_COLS`), rather
  than being left blank. Note that hiding the block takes the
  **"Record Payment" button with it**, which is deliberate — you cannot
  record a payment against a balance you are not allowed to see — and is
  why the defaults changed, below. The per-sale outstanding balance in
  `components/pos/transaction-details-dialog.tsx` is a **different
  figure** (one sale's remainder, not the customer's account) and stays
  ungated, so the till's own debt-payment flow is untouched either way.

`manage_customer_credit_terms` was **removed from the catalog** on
2026-09-29 — see "Removed from the catalog" below.

`DEFAULT_GROUP_PERMISSIONS` changed in exactly one way for this category:
`view_customer_balances` was **granted to `specialist` and `sales_staff`**,
which are the two roles that lacked it. That is behaviour-preserving, not a
widening — every role could already see these figures, so reproducing that
is the rule this pass has followed throughout (`view_cost_fields`,
`request_stock_transfers`, `override_price`). It matters most for
`sales_staff`: "Record Payment" lives inside the block, so withholding the
key would have silently removed over-the-counter debt collection from the
cashier, who is exactly who does it. The owner who wants balances kept from
cashiers unticks one box, which previously did nothing.

The other three keys keep their existing defaults, which means two
**deliberate narrowings** landed with enforcement: `specialist` loses
customer deletion (it was reachable through the old role check) and the
Loyalty Settings dialog (it was reachable through `canManageStockBatch`).
Both are what those keys are for — `delete_customers` and `manage_loyalty`
were scoped to admin/manager from the day the catalog was written — and
both are one tick away for a store that disagrees. `manage_customers` is
already in `sales_staff`, `specialist` and `manager`, so wiring it is a
**no-op for every role except `auditor`**, which correctly loses the
"Edit Profile" button it should never have had.

Four of the five **Reports & Activity** keys are wired, across two changes
on 2026-09-28. The whole category is described here so it reads as one
picture rather than two halves:

- `view_reports` ("View Reports & Analytics") — **does the Report Center /
  Analytics half of the Reports page exist for this role at all**.
  `app/(dashboard)/reports/reports-tab-nav.tsx` gates the "All
  reports" and "Analytics" triggers and
  `app/(dashboard)/reports/page.tsx` gates both `<TabsContent>` panels
  **and** the `?tab=` resolution, which is the real gate — `/reports?tab=reports`
  is typeable, so hiding the trigger alone is not one. Without the key the
  page falls back to Daily Close, exactly as it did for a non-admin before.
  **Converted from `isAdmin`** (i.e. from `manage_staff`), which widens it
  to `auditor`: the reports-focused read-only role has held `view_reports`
  and `export_reports` by default since the catalog was written and could
  not reach a single report, which was the bug. admin and manager both hold
  the key, so nothing narrows.
  **Daily Close is deliberately not under this key** — every role,
  `sales_staff` included, reaches it by design (see the cashier-visibility
  section below; `run_daily_close` gates the *running* of the close, not
  the reading of it — see its entry above).
  The sidebar's own Reports-vs-Daily-Close split
  (`dashboard-sidebar.tsx`) is still `isAdmin || canManageStockBatch` and
  was **left alone**: it is a link, not a gate, and an auditor reaches the
  page through its Daily Close link. Convert it in whatever change next
  touches that nav.
- `export_reports` ("Export / Print Reports") — `components/reports/report-center.tsx`
  hoists `useHasPermission("export_reports")` and hides the per-report Export
  dropdown and Print button, and passes the same boolean into
  `report-view-dialog.tsx` as `canExport` so the in-dialog copies of those
  actions can't be the way round it. The "View" action is deliberately *not*
  gated on it — reading a report on screen is `view_reports`, taking a copy
  off the device is `export_reports`. The Analytics dashboard's own
Print / Export menu (`business-intelligence-dashboard.tsx`) is under
`export_reports` too (it was an ungated profit-loss CSV button until
2026-12-16).
- `view_financial_reports` ("View Financial Reports (P&L, Margins)") — the
  **margin-revealing slice** of everything `view_reports` opens, and the
  reports-side extension of `view_cost_fields`: a role that may not see a
  product's cost may not pull the store's P&L either. Four surfaces, one
  hoisted const each: `report-center.tsx` drops the "Profit & Loss Summary"
  card from the report list (the other five reports, including the two also
  tagged "Financial", are operational and stay);
  `components/analytics/analytics-tab-nav.tsx` drops the "Profit & Loss"
  sub-tab; `business-intelligence-dashboard.tsx` drops its `<TabsContent>`
  and the export on that tab; and `components/analytics/bi-key-metrics.tsx`
  drops the "Net Profit" card, which is the same figure condensed, taking
  its column with it via `METRIC_GRID_COLS` (a literal-class lookup, same
  mechanism as `CATALOG_GRID_COLS`) rather than leaving a gap. No `?tab=`
  fallback is needed here: the Analytics dashboard's `activeTab` is local
  state defaulting to `sales` and is not URL-driven, so hiding the trigger
  really is the gate. Defaults are **unchanged** and the key is
  behaviour-neutral on day one — admin, manager and auditor hold it and are
  exactly who could see these surfaces before; `specialist` and
  `sales_staff` lack it, and both already lack `view_reports`, so they never
  reach them either way.
- `view_activity_log` ("View Activity Log") — the oldest wired key in the
  category and a **different axis** from the three above: it answers "whose
  records does a list show", not "which screen exists". See
  `pos-transaction-history.tsx`, `use-dashboard-overview.ts` and
  `auth-context.tsx`'s `canViewAllActivity`.

`view_dashboard` ("View Dashboard Overview") stays **catalog-only, and
deliberately so — this one is not a "no surface exists" finding but a "the
gate would be wrong" one**. `/dashboard` is the post-login landing route for
every role (`app/login/use-login-page.tsx`, `hooks/use-login.ts`,
`app/page.tsx`, `app/auth/callback/page.tsx`, `app/setup/use-onboarding.ts`)
**and** the redirect target `RequireRole` sends every denied user to
(`components/auth/require-role.tsx`). Gating the page on this key would
give a denied user nowhere to land and would make `RequireRole` bounce them
into a page that bounces them back. It is also the only key in the whole
catalog that **every one of the five default groups holds**, which is the
same finding from the data side: no role is meant to be denied it. Gating
one widget under it instead was considered and rejected as inventing a
meaning the label ("View Dashboard Overview") does not carry — and the
widgets that would be candidates are already covered: the store-wide
figures on `dashboard-overview.tsx` swap to the cashier's own
"My Sales Today"/"My Transactions Today" via `useMyTodaySales`'s
`isCashier`, and the activity feed is already under `view_activity_log`.
Wire this key only if a genuinely optional dashboard ever exists — a second
landing route, or an overview that some roles are meant to start without.

Both **Expenses** keys were wired on 2026-09-28. This is the one small
category where every key had a real surface waiting, and the two split
cleanly along the write/read line:

- `record_expenses` ("Record Expenses") — **write access to the expense
  ledger**, i.e. every control on `/expenses` that changes a row, gated in
  four places because the create path has three entrances and the amend path
  two: `lib/constants/dashboard-page-routes.ts` gives the route
  `actionPermission: "record_expenses"` (the header's "Add Expense");
  `app/(dashboard)/expenses/page.tsx` hoists the const and gates the
  `?action=add` effect, which is the **real** gate since
  `/expenses?action=add` is typeable and is exactly where that header action
  navigates; `components/expenses/expense-list.tsx` ANDs the key into its
  existing `canAddExpense` (the empty state's "Add Expense" CTA) and passes
  it down as `ExpenseDesktopRow`'s new `canEdit` prop, which drops the
  row-hover quick-edit pencil; and
  `components/expenses/expense-detail-dialog.tsx` hoists its own const and
  drops the whole Edit/Delete footer. Everything else on the page — the
  list, the search and category filters, the insights strip, the detail
  dialog's body — is read and stays open, which is the usual
  hide-the-trigger-preserve-the-state shape. Edit and Delete are under this
  key rather than left ungated on purpose: there is no `edit_expenses` or
  `delete_expenses` in the catalog, and "can log a spend but can also wipe
  one they can't log" is not a coherent state to ship. It is a **no-op for
  every role that can reach the page today** — `admin`, `manager`,
  `specialist` and `sales_staff` all hold the key by default, and `auditor`
  never clears `RequireRole`'s `isAdmin || canManageStockBatch ||
  allowSalesStaff` baseline for `/expenses` at all. `RequireRole` itself was
  **not** given `permission="record_expenses"`: reading the ledger is not
  recording, and the route must stay reachable for a group that has had the
  write right taken away.
- `view_all_expenses` ("View All Expenses") — **whose expenses the ledger
  shows**, the same own-vs-all axis `view_activity_log` runs on the sales
  side, and a **conversion, not a new restriction**. `lib/hooks/use-finance-data.ts`
  has had the scope since the ledger was paginated — `useExpenseList` and
  `useExpenseTotals` both compute
  `const viewerId = <key> ? undefined : user?.id` and pass it into
  `getExpensesPage`, `getExpensesLifetimeTotal`, `getSmoothedExpensesTotal`
  and `getCurrentMonthExpensesByCategory` (all four already take an optional
  `viewerId`, in `lib/db/queries/finance.ts`) — but it hung off
  **`view_activity_log`**, the sales-side key, which is the bug: only
  `admin` holds that key, so a manager saw a ledger scoped to their own
  receipts while the catalog had said since day one that managers
  "View All Expenses". Switching the two hooks to `view_all_expenses` is a
  one-word change in two places and puts the scope on the key that names it.
  Note the figures beside the list are scoped too, not just the rows — the
  lifetime total and the month's per-category breakdown all take the same
  `viewerId`, so a scoped viewer gets a self-consistent page rather than
  their own rows under everyone's total.

  ⚠️ **The one consequential call in this pass**: this **widens `manager`**
  from own-only to the whole store's expense ledger. That is the key's
  stated meaning and `manager` has held it by default since the catalog was
  written, so the fix is restoring intent rather than granting something
  new — but it *is* a visible change for an existing store on upgrade, and
  it is the reconciliation figure at the bottom of the page that moves, not
  just a list. `specialist` and `sales_staff` are **deliberately left
  without** the key: both keep seeing only what they logged, which is
  exactly what they see today, so a cashier's own running expense total for
  their own till is unaffected. `auditor` holds the key and is unaffected
  either way — it cannot reach `/expenses`; if that route is ever opened to
  the read-only role, the key is already right for it.

  The P&L / BI expense figures (`lib/db/queries/reports.ts`,
  `usePnLReport`) pass **no** `viewerId` and are left alone: they are a
  store-wide financial report already gated by `view_financial_reports`, and
  scoping them per-viewer would silently produce a wrong P&L rather than a
  restricted one.


All seven remaining **Store & Settings** keys were wired on 2026-09-28,
closing the pass. This category is almost entirely a **conversion**: one
coarse `isAdmin` check (which is `manage_staff`, and so includes `manager`)
covered nearly every Settings tab, and the catalog had already named the
specific keys those tabs should carry.

The tab-level half lives in one map, `SETTINGS_TAB_PERMISSIONS`
(`lib/constants/settings-tabs.ts`), read by all three places that decide tab
visibility — `settings-tab-nav.tsx` (desktop rail), `settings-mobile-menu.tsx`
(the only settings nav below `md`) and `hooks/use-settings.ts`' URL-resolution
effect, which is **the real gate**: `/settings/<tab>` is typeable and is in
`generateStaticParams`, so hiding the two triggers is not one. `settings-client.tsx`
gates the matching `<TabsContent>` from the same resolver. Both nav components
take an optional `canAccessTab` prop and fall back to their old `adminOnly`
behaviour without it, so no caller had to change at once.

- `manage_store_settings` — **Business Info, Branches, Receipt Settings and
  Register Configs**, i.e. store-wide configuration that is not payments,
  data or billing. Business Info and Branches are not split further: the
  business identity form and the fleet list are one "who this store is"
  surface. It also gates **Regional Settings** (currency, VAT, reseller
  commission) in `appearance-settings.tsx` — store-wide config that happens
  to sit on the everyone-can-open General tab and was `isAdmin`-gated inline;
  the theme and sidebar-preference cards above it stay open to every role.
  Exact no-op: `manager` holds the key and cleared `isAdmin`.
- `manage_payment_accounts` — the **Payment Methods** tab (accepted methods,
  the payment-accounts list, and the require-an-account rule). Receipt
  Settings and Register Configs deliberately sit under
  `manage_store_settings` instead: they are till and print configuration, not
  where money lands, which is what "Payment Accounts" names. No-op.
- `backup_restore_data` — the **Data & Sync** tab, whole. Backup, restore,
  undo-restore, force-full-resync and the auto-sync schedule are one surface
  (`data-settings.tsx`, `data-settings-auto-sync.tsx`) and splitting sync
  configuration away from the restore buttons it feeds would gate the halves
  of a single decision separately. No-op.
- `manage_device_settings` — the **System** tab: install cards, app version,
  environment, platform and About. That is "this workstation", which is what
  the key's label says, and it is the one tab in the group that holds nothing
  store-wide. This **widens to `specialist`**, which holds the key by default
  and could not clear `isAdmin`. Low blast radius by construction — the tab's
  one actionable control was the "Manage Billing" shortcut card, which now
  carries `manage_billing` itself rather than linking a specialist into a tab
  that would bounce them straight back out.
- `manage_billing` — the **Billing** tab (subscription plans, payment
  history, coupons, referrals). Since 2026-12-10 (DEC-015) it is off for every
  built-in role, Admin included, the server enforces it on `/subscription/*`,
  and the history below is background only.
  ⚠️ **The consequential call in this category**: this **narrows `manager`**,
  which could open every billing screen because it cleared `isAdmin`. The
  defaults comment has excluded `manage_billing` from `manager` since the
  catalog was written — subscription and payment-method changes are the
  owner's, not a shift manager's — so this is the key doing what it has
  always said, but it *is* a visible change for an existing store on upgrade,
  and it is the only tab a manager outright loses. One tick restores it, and
  that tick previously did nothing.
- **Storefront look and details (owner controls, 2026-11-14).** The Online
  Storefront card also embeds `StorefrontAppearance`
  (`components/settings/store/storefront-appearance.tsx`), shown once the store
  has a slug and a super admin has allowed it for the store (the GET answers
  `{allowed: false}` otherwise, and a failed load behaves the same: a note to
  contact the account manager, never an error): a style (the six presets, those
  outside the plan's `available_themes` disabled with an Enterprise badge,
  defaulting to Clinic for a
  pharmacy and Workshop otherwise while the store is still on a classic theme),
  an accent colour with a contrast warning, tagline, WhatsApp number, pickup
  minutes, opening hours by day, and the default language plus a "let customers
  switch language" box. It is **online-only**, not synced: `GET/PUT
  /app/storefront-settings` through `StorefrontApiClient`
  (`lib/api/client-storefront.ts`) and `useStorefrontSettings`, with an
  offline message and retry when the load fails. Since 2026-11-24 the gate is
  the server's: `allowed` is true only with the plan's `owner_self_edit_look`
  (Enterprise) and the super admin's switch; a Pro owner gets `{allowed: false,
  entitlements}` and sees `StorefrontPlanFeatures` (what Pro includes, each
  Enterprise-only feature with an Enterprise badge, an upgrade prompt) instead of
  the form. Inside the form the accent field and the language switch lock with a
  badge when the entitlements withhold them, and the save then omits `accent` and
  sends `enabled_locales: [locale]`. A `checkout_warning` from the server shows
  as an alert above either view. The form is split into
  `storefront-style-picker.tsx`, `storefront-accent-field.tsx`,
  `storefront-language-fields.tsx`, `storefront-plan-features.tsx` and
  `storefront-preset-options.ts`. `handleSaveProfile` no longer pushes `store_slug` or `online_store_enabled`
  (a stale local copy would have overwritten a super admin's change through the
  sync path; older till bundles still can, a known gap). `theme` is sent only if the owner actually clicked a style, so saving a detail
  never silently replaces an existing classic theme. The server accepts only the store owner
  (a staff login gets 403 with an explanation) and only the plan's presets.
  `lib/utils/storefront-accent.ts` mirrors `web/lib/storefront-accent.ts` (the
  two apps share no code). It has its own Save; a change reaches customers after the next automatic
  storefront rebuild, about 15 minutes.
- `manage_online_store` — the storefront slice, and the one key here that
  **cuts across tabs rather than owning one**: the Online Storefront card on
  the Business Info tab, directly under Business Information
  (`online-storefront-card.tsx`, **read-only since 2026-11-14**: it says where the
  online store is available, with copy and open actions, says "isn't switched on
  yet" or "isn't set up yet" and to contact the account manager otherwise, and
  embeds the look controls below; the slug and the Enable switch are set by a
  super admin in the admin, not in the till, and there is no embedded preview
  because the Tauri CSP is `frame-src 'none'`) and the Paystack payout onboarding inside
  Payment Methods (`online-payments-section.tsx`, gated from
  `panels/payment-methods-panel.tsx`). Both exist only to make the public
  storefront work, so the key sits **on top of** each tab's own rather than
  replacing it. The Online Storefront card returns `null` without the key, and the
  Store Profile block (`store-profile-section.tsx`, now only PCN, retail
  suggestions and the loyalty switch) returns `null` when nothing is left
  to show (a retail store whose plan has no loyalty program) instead of an empty bordered box with a heading in it.
  `products.show_online` is deliberately **left under `manage_products`**: it
  is a per-product catalog attribute set in three places — the Add Product
  form, the CSV/XLSX importer and the catalog toolbar's "Online" dropdown
  (`bulk-show-online-action.tsx`) — and gating one of the three would be
  theatre while the other two stay open. Wire it here only if all three move
  together. No-op otherwise: admin and manager hold all three keys.
- `install_app_updates` — `components/tauri/auto-updater.tsx`, and the only
  key in the category with no Settings tab at all. It gates the **user-facing
  half**: the floating "Check for updates" pill and the consent /
  restart-to-apply prompts it opens. The startup check and the silent patch
  download behind it are deliberately **left running for every session** —
  they are not a user action, and stopping them would strand a till on an old
  build rather than restrict anyone. A session with **no signed-in user**
  (login screen, first run) is ungated: there is no group to check and the
  updater is the device's own. `AutoUpdater` moved inside `AuthProvider` in
  `app/layout.tsx` so it can read the acting session at all; it is
  `position: fixed`, so where it sits in the tree is not a layout decision.
  This is a **real narrowing** — the pill was reachable by anyone signed in —
  and `sales_staff` and `auditor` are the two default groups without the key,
  so on a cashier-only till a major update now waits for someone who holds
  it. That is what the key is for.

`DEFAULT_GROUP_PERMISSIONS` is **unchanged** for this whole category. Every
conversion above either reproduces the old `isAdmin` population exactly or
moves in the direction the defaults already stated, which is the point of
converting rather than inventing a gate.

Tabs deliberately **left on the `isAdmin` fallback**, so nobody re-derives it:
**Personal Info** (no key in the catalog names it), **Product Units** and
**Categories** (Inventory & Stock's `manage_products`, out of this
category's scope — convert them in whatever change next touches that
category), **Staff** and **Roles & Permissions** (Staff & Groups; the
permission matrix already enforces `manage_roles_permissions` *inside* the
panel, and moving the tab itself would take the read-only view away from a
manager), and **Danger Zone** (already enforces `factory_reset` inside
`device-danger-zone.tsx`). The **Alerts** tab is likewise untouched: low-stock
and expiry thresholds are store-wide but the tab has been open to every role
since it shipped, and putting it under `manage_store_settings` would be a
narrowing this pass has no evidence anyone wants.

### The category-by-category pass is complete

All eight categories have now been walked: Sales & POS, Inventory & Stock,
Prescriptions, Customers & Loyalty, Reports & Activity, Expenses, Staff &
Groups and Store & Settings. After the 2026-09-29 re-investigation below,
the two delete features and the transfer-review action built the same day,
**47 of the catalog's 48 keys are enforced** and exactly **one is
catalog-only**:

| Category | Enforced | Catalog-only |
| --- | --- | --- |
| Sales & POS | 8 / 8 | — |
| Inventory & Stock | 17 / 17 | — |
| Prescriptions | 2 / 2 | — |
| Customers & Loyalty | 4 / 4 | — |
| Reports & Activity | 4 / 5 | `view_dashboard` |
| Expenses | 2 / 2 | — |
| Staff & Groups | 2 / 2 | — |
| Store & Settings | 8 / 8 | — |

`view_dashboard` is the only one left, and it is **not** a "the feature does
not exist" finding: it has a real surface and the gate would simply be wrong
(see its entry above). Every key that *was* a "does not exist yet" finding
has now been resolved one way or the other — two were wired, three had their
missing feature **built** (`delete_products`, `delete_suppliers`,
`approve_stock_transfers`), and six were removed.

### `view_stock_quantities` — hiding on-hand numbers from staff (2026-10-23)

A positive "may see stock numbers" key, catalog v3, granted by default to all
five groups and backfilled into custom groups (`ALL_GROUP_PERMISSION_ADDITIONS`,
see "Catalog versioning" below), so nothing changes for any store until an
owner unticks it. It follows the `view_cost_fields` pattern: the figure is
hidden, the screen stays reachable. A negative `hide_stock_quantities` key was
rejected because grant scope (`lib/permissions/grant-scope.ts`) would let only
an owner apply it, and `admin`'s `PERMISSION_CATALOG.map(...)` default would
hide stock from admins.

**One helper decides what a user without the key sees**, so no two surfaces
disagree: `lib/utils/stock-status.ts` (`stockLevel`, `describeStock`,
`formatInsufficientStock`, `lowStockThreshold`, and
`DEFAULT_LOW_STOCK_THRESHOLD = 10`, the `reorder_level || 10` threshold the
POS tile already used) and the hook `lib/hooks/use-stock-visibility.ts`
(`useStockVisibility()` → `{ canSeeQuantities, describeStock(qty, reorder) }`,
built on `useHasPermission`, so a test that mocks `use-permissions` controls
it too). Without the key, 0 or below is "Out of stock", 1 up to the threshold
is "Low stock" (the product owner chose to show the band), above it is "In
stock". Out-of-stock reads and behaves the same with or without the key:
`addToCart` still refuses with "This item is out of stock", and the greyed
tile shows regardless of the key and of `display_stock_levels`. A tile now
also counts negative (oversold) stock as out, matching `addToCart`'s
`stock > 0` check; before, it read "-3 left" in green.

Call sites (all read the key once, unconditionally, at the top level):

- `components/pos/pos-product-card.tsx` (`POSProductCard`, re-exported from
  `pos-product-list.tsx`) — the number only
  when `display_stock_levels` is on **and** the key is held; the status word
  when the store toggle is on and the key is not; no chip when the store
  toggle is off. `display_stock_levels` is unchanged: a store-wide "no
  numbers at the till for anyone, owners included" switch on top of the key.
  The tile subtitle also acts as a disambiguator (A-186): when `generic_name`
  and `strength` are absent or placeholders, it falls back to
  `barcode · category_name` (or barcode/category alone, or short 8-char id)
  so imported catalog variants with long names never render identically.
- `lib/hooks/use-pos-cart.ts` — the two "only N units available" toasts
  become "Not enough stock for that quantity". This reaches barcode scan,
  prescription dispense and held-sale recall too, since they go through
  `addToCart`/`updateQuantity`.
- `components/stock-batch/transfer-stock-dialog.tsx` +
  `transfer-product-picker.tsx` — "Available"/"Not available" in the picker,
  "Available"/"Not enough for that quantity" under the quantity field, and
  `transferStock()`'s "Insufficient stock: only N…" error reworded at the
  toast site (the query is shared with owner screens, so it stays as is).
- `components/pos/online-orders-modal.tsx` via
  `describeStockGap()` in `use-fulfill-online-order-mutation.ts` — "ordered
  X, not enough in stock" instead of "sellable Y".
- `components/stock-batch/needs-attention.tsx` — "Low stock · Reorder at R"
  and expiring rows without the batch quantity.
- `components/products/catalog-list.tsx` + `catalog-row.tsx` — the status
  word in the stock cell, and the Stock header becomes a plain label so the
  list cannot be sorted by quantity. The low/out-of-stock filters stay: they
  reveal a band, not a number. **`adjust_stock_counts` also shows the number
  here**, because that cell is the stock-quantity quick editor.
- `components/products/catalog-detail-panel.tsx` →
  `product-details/product-stock-info.tsx` (Current Stock word, bulk-unit
  total hidden) and `product-batch-history.tsx` (units hidden, batch number,
  expiry and the FEFO hint kept). Both take a required `canSeeQuantities`
  prop rather than calling the hook, so a missing prop is a type error, not
  a silent default.
- Assistant `product_stock` — see "Assistant tool authorization".

**Screens about the quantity itself are deliberately not gated**: cycle
count (`perform_stock_audit`), adjust stock (`adjust_stock_counts`),
receiving and procurement (`receive_purchase_orders`, `RequireRole`), the
Movements/Adjustments ledgers (`view_stock_adjustment_history`) and reports
and exports (`view_reports`, `export_product_list`). A group that holds any
of those still sees numbers there. The Roles & Permissions matrix says so:
the row carries an info tooltip (`PermissionCatalogEntry.description`,
rendered by `components/settings/roles-permissions/permission-row-hints.tsx`)
and an amber warning icon appears in a group's cell when the key is unticked
but the group holds one of `perform_stock_audit`, `adjust_stock_counts`,
`receive_purchase_orders`, `view_stock_adjustment_history` or
`view_reports`. Movement quantities on `product-history.tsx`, the dashboard
feed and the movement details dialog are not gated either: without
`view_activity_log` they show only the user's own actions.

**This is a display policy, not access control.** Every till holds the whole
store's `stock_batches` in local SQLite (DevTools-readable on the PWA, a file
on Tauri), offline selling needs them, and the cart cap is itself an oracle:
pressing "+" until the till refuses gives the number. The key stops casual
viewing and shoulder-surfing, which is what owners ask for, and the matrix
tooltip says it "does not encrypt the till's data". Do not describe it as
more than that.

**Old bundles.** A bundle that predates the key keeps showing every number
until it updates (the tooltip says "takes effect on each till once that till
is updated"). The dangerous case is an old bundle *writing* a group: "Revert
to Default" writes its own `DEFAULT_GROUP_PERMISSIONS` (no key), and "New
group" starts at `"[]"`. Both would strip the key on every updated till. The
server re-adds it for any `X-App-Version` below 0.0.41 (the release that
introduced it); see `laravel-server/AGENTS.md`, "`LegacyStockQuantitiesGrant`".
That is why this change also bumped `APP_VERSION` to 0.0.41: until then
every bundle since 2026-09-25 reported 0.0.40, and the shim could not tell
an updated till from an old one.

### Removed from the catalog (2026-09-29)

The twelve catalog-only keys were re-investigated from scratch on
2026-09-29, on the explicit premise that the first pass may have dismissed
some too quickly. It had: **two were wrong**, and both are now enforced —
`run_daily_close` (the Daily Close banner's backup/sync buttons, a real
leak the first pass never opened the file to see) and `print_product_labels`
(a finished dialog whose trigger was simply never wired). Their entries are
in the Sales & POS and Inventory & Stock blocks above.

Three more — `delete_products`, `delete_suppliers` and
`approve_stock_transfers` — were removed that day and **restored the same
day**, and these are the cases where the finding was right and the
*decision* was overturned rather than the evidence. There genuinely was no
delete anywhere, and there genuinely was no way to clear a `needs_review`
transfer; the owner's call was that each is a product gap, not a
catalog-cleanup item. So the features were built
(`deleteProduct()`/`deleteSupplier()` and their confirmation dialogs;
`markStockTransferReviewed()` and the ledger detail modal's "Mark
Reviewed") and all three keys came back **with** their enforcement, in the
same commit — which is the standing rule working as intended, in the
direction it is usually read. Their entries — the deactivate-vs-delete
safety-check design, and the Option A (approval queue) vs. Option B
(actionable review flag) reasoning that also renamed
`approve_stock_transfers` to "Review Stock Transfers" — are in the
Inventory & Stock block above.

The remaining six were re-traced file by file and confirmed dead — **no
feature, and no small safe fix available** — so they were **deleted** from
`PERMISSION_CATALOG`, `DEFAULT_GROUP_PERMISSIONS` and
`PermissionGroupSeeder.php`'s server-side copy, rather than left wearing a
"Coming soon" badge for something that is not coming. A checkbox that can
never do anything is worse than no checkbox: it tells an owner they have
restricted an employee when they have not.

| Removed key | What the re-check actually looked at |
| --- | --- |
| `open_cash_drawer` | No drawer integration in any layer: no ESC/POS kick sequence, no serial/USB/HID crate in `src-tauri` (`lib.rs`, `main.rs`, `Cargo.toml`, `capabilities/`), no "no sale" control, no till concept. |
| `view_drawer_counts` | Searched far wider than "drawer" — cash count, till count, reconcile, variance, expected cash, opening/closing balance, float. Nothing records a counted float against expected cash anywhere. |
| `edit_completed_sale` | Every `update("sales", …)` call site: the refund path (`use-process-return-mutation.ts`, already `void_refund_sales`), the reseller-commission redeem, and a debt payment (`customers.ts`). No re-assign customer, no note/reference edit, no payment-method correction; `transaction-details-dialog.tsx`'s only buttons are payment, return, reprint and commission. |
| `override_credit_limit` | `customers.credit_limit` appears in exactly two places repo-wide: `schema.ts`'s column and one report-export column in `reports.ts`. `use-pos-payment.ts` adds a credit sale straight onto `outstanding_balance` with no ceiling check — not even a soft warning. There is no block, so there is nothing to override. |
| `manage_customer_credit_terms` | The same two places, from the other side: nothing in the app ever **sets** `credit_limit` either — no field in the add/edit customer modals, no terms UI. Both keys would front a feature that is one unused column. |
| `manage_stock_batches` | No batch CRUD screen. `/inventory/batches` was in `generateStaticParams` but `stock-batch-management.tsx` rendered no `<TabsContent>` for it, and its "Add Batch" header action pointed at a `?action=add` nothing handles. `createStockBatch()`'s only caller is `getOrCreateTargetBatchForProduct()`; every other `stock_batches` write is receiving, audit restock or CSV import. Batch expiry is only ever set during receiving (`receive_purchase_orders`). The dead route itself was fixed on 2026-09-29 — see "The dead /inventory/batches route" below. |

**`open_cash_drawer` and `manage_stock_batches` predate the QuickBooks
pass** (the other four were all added in `91c3dfd3` on 2026-09-28, so no
real store could hold them), which means an already-synced
`permission_groups.permissions` array may still carry those two as strings. That is harmless — an unrecognised key grants nothing and
is never read — so no migration backfills them out. The client catalog and
the Laravel seeder were changed together so the two stay in step.

Do **not** re-add any of the six from a fresh QuickBooks comparison without
re-litigating this: the standing rule is that a key and its enforcement ship
in the **same commit**, and that rule now runs in both directions — a key
with no action does not get to sit in the catalog waiting for one.

### The default-group lists themselves (`DEFAULT_GROUP_PERMISSIONS`)

`DEFAULT_GROUP_PERMISSIONS` (`lib/constants/permissions.ts`) is the exact
permission set each of the five default groups is **seeded with**, and the
set "Revert to Default" in the matrix restores a group to. It was not
designed from scratch: every entry was **derived to reproduce the six
coarse `auth-context.tsx` helpers' behaviour exactly, role by role**, and
cross-referenced against `checkIsAdmin` / `checkCanManageStockBatch` /
`checkCanProcessSales` / `checkCanViewAllActivity` / `checkCanFactoryReset`'s
(since removed; the device Factory Reset now keys on the `factory_reset` permission, the cloud reset on `checkCanResetCloudData`) role arrays as they stood **before** the per-permission migration — so
migrating an existing store changed nothing on day one. That is why the
lists look uneven; each omission below is a legacy helper's shape, not an
oversight:

- **`admin`** is `PERMISSION_CATALOG.map(p => p.key)` minus `manage_billing`
  — everything else by construction, so a new catalog key never needs an
  admin edit. Billing is the owner's to delegate (DEC-015); the server
  parity test reads the `!== "key"` filter.
- **`manager`** deliberately excludes `view_activity_log`,
  `manage_roles_permissions`, `manage_billing` and `factory_reset`:
  `checkCanViewAllActivity` and `checkCanFactoryReset` both excluded
  `manager` at migration time.
- **`specialist`** excludes `void_refund_sales`, `apply_discounts` and
  `override_price` (all `checkIsAdmin`-only then), and the whole
  reports / activity-log / staff / store-settings surface. As the
  stock-owning role it holds the cost / price / audit rights but none of
  the destructive (`delete_*`) or money-side (`run_daily_close`) ones.
- **`sales_staff`** and **`auditor`** hold only what their helpers already
  implied; each later addition to those two is annotated with its own
  reasoning in the per-key blocks above, and every one of them is
  behaviour-preserving rather than a widening.

Anything that changes one of these lists is a catalog-version bump, not an
edit in place — see the next section.

### Catalog versioning and the default-group backfill (2026-09-29)

**The seeder only ever runs once per store, so the catalog it seeded with is
the catalog that store is stuck on.** `ensurePermissionGroupsSeeded()`
(`lib/db/queries/permission-groups.ts`) and its server counterpart
`PermissionGroupSeeder::ensureSeeded()` are both gated on
`stores.permission_groups_seeded_at`, and `hasPermission()`
(`lib/hooks/use-permissions.ts`) reads the **stored**
`permission_groups.permissions` array — it only falls back to
`DEFAULT_GROUP_PERMISSIONS` when a user has no group at all, which seeding
makes sure never happens. So every key the 2026-09-28 QuickBooks expansion
and the 2026-09-28/29 enforcement passes added to a default group reached
**new** stores only. An already-seeded store — including the live production
one, which predates the feature — would have had its cashiers lose Hold
Sale/Recall, the whole Recent Sales tab, receipt reprinting, the reseller
price override and the customer-balance block (which carries "Record
Payment"), and its managers lose Daily Close backup/sync, cost visibility,
Start Audit, the Movements tab, the Vendors tab, the deletes, P&L and the
System tab. That is the exact regression each of those grants was chosen to
avoid; it just never arrived.

Two things fix it, and both are load-bearing.

**1. The PHP seeder is a port, and parity is now a test.**
`laravel-server/app/Services/PermissionGroupSeeder.php` is a hand-maintained
copy of `lib/constants/permissions.ts`; it had only ever been edited for
removals and was 20 keys behind. `PermissionCatalogParityTest`
(`laravel-server/tests/Feature/`) parses the TypeScript constants and asserts
`DEFAULT_GROUP_PERMISSIONS`, `PERMISSION_CATALOG_VERSION`,
`DEFAULT_GROUP_PERMISSION_ADDITIONS` and `ALL_GROUP_PERMISSION_ADDITIONS`
match the PHP copies key-for-key, plus a
guard test that the parser actually parsed a plausible catalog rather than
passing on an empty parse. **It lives on the PHP side on purpose**: the
Checks workflow's `client` job has Node but no PHP, while its `server` job
checks out the whole repo (`client/` included) and has PHP — so that is the
only one of the two jobs where both artifacts exist. The client remains the
source of truth; the test just refuses to let the copy drift again.

**2. `stores.permission_catalog_version` + an add-only, delta-scoped
backfill.** `PERMISSION_CATALOG_VERSION` (currently `4`; v4 added `edit_batch_details`) names the revision
the current default lists belong to — `1` is the 2026-09-27 launch lists
(`a5f40463`). `DEFAULT_GROUP_PERMISSION_ADDITIONS` records, per version, the
keys each role **gained** at that version. `backfillDefaultGroupPermissions()`
(client) and `PermissionGroupSeeder::ensureCatalogBackfilled()` (server) read
the store's stamp — NULL means 1 — and, for each `is_default = 1` group,
union in every key owed by a newer version. The column is on `stores` (not
per group) because defaults are seeded per store and the delta is the same
decision for all five groups; it is an ordinary synced column, like
`permission_groups_seeded_at`. A fresh seed stamps the current version, so
the backfill never runs against a store that never needed it.

Three properties make that safe, and each has a test on both sides:

- **Add-only.** It never removes a key, so a retired-but-still-stored key
  (`open_cash_drawer`, `manage_stock_batches`) survives untouched, as the
  removal note above promised.
- **Delta-scoped, not "revert to defaults".** Only keys from versions
  *newer* than the stamp are added, so a key the owner unticked while
  stamped at v2 is never silently restored by a v3 pass. **The known limit**:
  a legacy store has no stamp, so the whole v1→v2 delta applies to it — if
  such a store had already unticked one of those 20 keys, it comes back.
  There is no baseline that distinguishes "never had it" from "had it and
  removed it" for an unstamped store, so this is accepted and documented
  rather than guessed at.
- **Idempotent.** A group is written only when its stored array actually
  changes, so a second run is a genuine no-op — no duplicate keys, no queue
  rows, no `_version` bump.

**`ALL_GROUP_PERMISSION_ADDITIONS` (v3, 2026-10-23): carve-out keys reach
custom groups too.** Most new keys grant something new, so a custom group
not receiving them is correct: the owner never chose them. A *carve-out* key
is the opposite: it splits a right every group already had into a key that
can now be withheld. `view_stock_quantities` is the first. Before it, every
group saw on-hand numbers; after it, only groups holding the key do. A
custom group (an owner's "Supervisor", or one copied from a default) that
did not receive it on upgrade would silently lose stock numbers on every
updated till, which is exactly the regression this section exists to
prevent. So `ALL_GROUP_PERMISSION_ADDITIONS[version]` lists keys that every
non-deleted group in the store, default or custom, gains when the store's
stamp moves past that version. Both backfills read it
(`pendingCatalogAdditions(role, fromVersion, isDefault)` on the client,
`PermissionGroupSeeder::pendingCatalogAdditions()` on the server), and the
rules are unchanged: add-only, delta-scoped on the store stamp, idempotent,
and the server bumps `_version`. A custom group created *after* the store is
stamped at v3 is not touched (it was made with the key visible in the
matrix), and an owner's untick made at v3 survives every later run. The
next carve-out key reuses this table; a key that grants something new
goes in `DEFAULT_GROUP_PERMISSION_ADDITIONS` only.

**`is_default` does NOT track customization — do not read it that way.**
`toggle()`/`toggleMany()`/`revertToDefault()` (`lib/hooks/use-permission-groups.ts`)
never clear the flag, and the sync layer actively refuses to let a payload
change it (`sanitizePermissionGroupSyncPayload`). It means "this is one of
the five seeded role groups", full stop. So `is_default = 1` is the right
filter for *which rows receive a role's default delta* (a copied or
hand-made group is `is_default = 0` and only ever receives the
`ALL_GROUP_PERMISSION_ADDITIONS` carve-out keys above), but it is **not**
what protects a customized default group — the version delta is.

**The client/server race, and how it resolves.** Both sides can backfill the
same store minutes apart, and a third device may still be holding the
pre-backfill array.

- The operation is a **union of a fixed, version-indexed key set computed
  identically on both sides**, so it commutes: client-first and server-first
  converge on the same array. Content is never "last writer wins".
- **The server's backfill bumps `permission_groups._version`.** This is the
  piece that closes the silent-overwrite hole: a device that has not
  backfilled still holds the old array at the old version, and without the
  bump its next push would pass `SyncController::push`'s strict
  version-equality check and erase the backfill. With it, that push is
  rejected as `version_conflict`, which `sync-engine/push.ts` already treats
  as terminal — it drops the queue row (and toasts) and the next pull brings
  the server's superset down. Loud and correct, instead of silent and wrong.
- **The client writes only on change**, so a device that pulled the
  already-backfilled rows first pushes nothing at all and produces no
  conflict.
- **The stamp is queued last**, after the group rows, inside the same local
  transaction — a device can never advertise "v2 applied" ahead of the rows
  that make it true. And nothing derives *content* from the stamp: if a v2
  stamp arrives by pull before the group rows do, that side skips its own
  backfill and the rows themselves still arrive by ordinary pull.
- **The backfill push is rejected, and that rejection is terminal.** It runs
  on *any* signed-in user's login, cashiers included, and its whole job is to
  add keys that user does not hold — which
  `sanitizePermissionGroupSyncPayload`'s escalation and
  `manage_roles_permissions` checks throw on. The fix is **not** to exempt
  that payload; it is to make the rejection terminal on the client. Those two
  throws are a `SyncPushPermissionDeniedException`, which `push()`'s
  per-change catch reports as the stable reason **`permission_denied`**
  (the exception message still carries the specific detail into the log), and
  `push-response.ts`'s `NON_RETRYABLE_CONFLICT_REASONS` lists it beside
  `version_conflict`: the queue row is dropped on the first response instead
  of retried forever. No window rewind for this reason, and no pull settles
  it — the source row is flagged settled instead (see "Push details"). It is
  also in `SILENT_TERMINAL_REASONS`, so no "could not be saved" toast fires —
  the user never made the edit the backfill queued on their behalf, and the
  matrix UI gates a *real* group edit behind `manage_roles_permissions`
  anyway.

  This is correct for the failure class in general, not just for the
  backfill: a payload is frozen once queued and the caller's own grants don't
  change by resending it, so a privilege rejection stays a privilege
  rejection on every attempt — exactly the property that already makes
  `version_conflict` terminal.

  **The cross-tenant `store_id` refusal belongs to this same class** and was
  missing from it until A-161: `normalizePushPayload()`'s "store_id in payload
  is outside the caller's allowed stores" guard threw a bare `\RuntimeException`,
  so `push()` reported its *message* as the reason. A free-text reason matches
  nothing in `NON_RETRYABLE_CONFLICT_REASONS`, so the row backed off and
  retried forever. It now throws `SyncPushPermissionDeniedException` like the
  two checks above it, and a `permission_denied` drop additionally settles the
  source row (`REASONS_SETTLING_SOURCE_ROW`, see "Push details"). Any *new*
  authorization refusal added to this path must use that exception too, not a
  bare throw — a reason string the client cannot match is an infinite retry.

  **An exemption was tried first and was wrong twice over**
  (`isCatalogBackfillOnlyPayload()`, removed 2026-09-29, with
  `backfillableKeysForRole()` on both sides). It was dead code in the real
  ordering: `validateSync()` runs `ensureSeeded()` → `ensureCatalogBackfilled()`
  at the top of **every** push and pull, before any change is processed, so
  the server row already holds the v2 superset when the device's own backfill
  push arrives — the payload adds nothing, the exemption's `added` set is
  empty, and it falls through to the privilege check anyway. Every upgrading
  cashier device therefore ended up with 5 permanently-stuck
  `permission_groups` queue rows, and `pull.ts` skips pulling any record with
  a pending queue row, so those devices would never have received another
  server-side change to any default group again. It also did not "cover
  nothing but the backfill": it accepted any key in that role's delta set at
  any time, so a staff device could re-add a key the owner had deliberately
  removed post-backfill and the server took it.

`DEFAULT_GROUP_PERMISSION_ADDITIONS` is **deliberately a literal,
hand-written table rather than a diff computed against a stored snapshot of
each old default list.** The same table has to exist byte-for-byte in PHP
(`PermissionGroupSeeder`, enforced by `PermissionCatalogParityTest`), and a
literal ports across without either side re-deriving anything — a computed
diff would have to reproduce the derivation identically in two languages to
stay in parity.

Bumping `PERMISSION_CATALOG_VERSION` therefore means: add the version's entry
to `DEFAULT_GROUP_PERMISSION_ADDITIONS` (and to
`ALL_GROUP_PERMISSION_ADDITIONS` if the new key is a carve-out), mirror them
into the PHP seeder (the parity test fails otherwise), and decide whether an
old bundle can strip the key by writing a group (see "Old bundles writing a
group" in the `view_stock_quantities` section). The backfill, the stamping
and the race handling are already generic over the version number.

### The dead `/inventory/batches` route (2026-09-29)

`/inventory/batches` was a generated route with nothing behind it:
`app/(dashboard)/inventory/[tab]/page.tsx` lists `batches` in
`generateStaticParams`, but `stock-batch-management.tsx` renders no
`<TabsContent value="batches">`, so the page resolved to the tab bar and an
empty panel. Three things pointed at it — the `/inventory/batches` header
action ("Add Batch", `?action=add`, which nothing anywhere handles),
`needs-attention.tsx`'s "View batch" card and
`use-action-center-alerts.ts`'s expiring-items alert.

The fix is a **redirect to `/inventory/catalog`**, not a new Add Batch
dialog, because there is no batch-create flow to point the button at:
`createStockBatch()`'s only caller is `getOrCreateTargetBatchForProduct()`,
and every other `stock_batches` write is receiving, audit restock or CSV
import (this is the same finding that removed `manage_stock_batches`, and it
is still true). The Catalog tab is the all-products-with-stock view all
three callers actually meant.

It redirects **client-side, in `use-stock-batch-management.ts`**, beside the
existing `audits` and `ledger` redirects, rather than server-side in the tab
page. That is not a style choice: `next.config.mjs` sets `output: "export"`,
so a `redirect()` inside a statically generated param is evaluated at build
time, and `batches` has to stay in `generateStaticParams` or an existing
bookmark 404s instead of redirecting. The route still generates; the page
bounces on mount.

The `/inventory/batches` `PAGE_ROUTES` entry was **deleted** rather than
repointed — it existed only to title a page that never rendered and to offer
an action that landed nowhere, and `/inventory`'s own entry (Inventory
Dashboard / Add Product) already covers the prefix. The two in-app callers
were repointed at `/inventory/catalog` directly so they do not flash through
the redirect.

### The 2026-09-28 granularity pass

The catalog was compared against QuickBooks Point of Sale's own
security-rights matrix and 24 keys were added, all **catalog-only** (no
call site yet) except where noted — they are visible and settable in the
matrix but the repo's incremental-rollout rule still holds: **wire
enforcement and add the key in the same commit**, and add the key to
`ENFORCED_PERMISSION_KEYS` in that same commit.

- **Sales & POS** — `hold_sales`, `view_sales_history`,
  `edit_completed_sale`, `reprint_receipt`, `run_daily_close`,
  `view_drawer_counts`, `override_credit_limit`. (`edit_completed_sale`,
  `view_drawer_counts` and `override_credit_limit` were removed again on
  2026-09-29 — see "Removed from the catalog" above.) These split apart what
  `process_sales` and `void_refund_sales` currently cover as one lump:
  reading history vs. making a sale, parking a sale vs. completing one,
  amending a finished sale vs. voiding it, and the end-of-day/drawer
  surfaces (`daily-close-report.tsx`) which today are role-gated by a
  direct `user?.role === "sales_staff"` check rather than by a key.
  `hold_sales`, `view_sales_history` and `reprint_receipt` were wired up
  later the same day (along with `override_price`), and `run_daily_close` on
  2026-09-29 — read its entry above before re-investigating.
- **Inventory & Stock** — `view_cost_fields`, `edit_product_cost`,
  `edit_product_price`, `delete_products`, `perform_stock_audit`,
  `view_stock_adjustment_history`, `print_product_labels`,
  `export_product_list`, `view_suppliers`, `delete_suppliers`. `manage_products`
  today grants cost, price, quantity, deletion and supplier writes all at
  once; these are the pieces. All of these except `delete_products`,
  `delete_suppliers` and `print_product_labels` were wired up later the
  same day, along with `adjust_stock_counts`, `manage_purchase_orders`,
  `receive_purchase_orders`, `manage_suppliers` and
  `request_stock_transfers`; `print_product_labels` followed on 2026-09-29,
  and `delete_products`/`delete_suppliers` on the same day, once the delete
  features they front were actually built — see the Inventory & Stock block
  above before re-investigating any of them. `view_cost_fields` is the key form of the cashier cost/margin
  gating described below; that conversion has now happened for
  `product-pricing-info.tsx`, and the remaining
  `role === "sales_staff"` sites (`daily-close-report.tsx`,
  `transaction-metrics.tsx`, `transaction-details-dialog.tsx`) are the
  next ones to move.
- **Customers & Loyalty** — `delete_customers`, `view_customer_balances`,
  `manage_customer_credit_terms`. The first two were wired up later the
  same day, along with `manage_customers` and `manage_loyalty`;
  `manage_customer_credit_terms` was removed on 2026-09-29 — see the
  Customers & Loyalty block and "Removed from the catalog" above before
  re-investigating any of them.
- **Reports & Activity** — `view_dashboard`, `view_financial_reports`.
  `view_reports` stays the broad "can open Report Center" right;
  `view_financial_reports` is the P&L/margin tier on top of it (QuickBooks'
  level-3/4 report split).
- **Store & Settings** — `manage_device_settings` (this workstation's own
  preferences, as distinct from store-wide `manage_store_settings`),
  `install_app_updates` (`components/tauri/auto-updater.tsx`). Both were
  wired up later the same day, along with the rest of the category —
  `manage_store_settings`, `manage_payment_accounts`, `manage_online_store`,
  `manage_billing` and `backup_restore_data` — see the Store & Settings block
  above, and the completion note after it, before re-investigating any of
  them.

Deliberately **not** imported from QuickBooks: anything about
QuickBooks-desktop mechanics (company-file open/close/create/rename/clean-up,
convert-from-previous-version, license management, setup interview,
integrated-application login, linked QuickBooks transactions,
update/recover QuickBooks), its hardware wizards and troubleshooter, its
Dashboard-webpage rights, "Exit Point of Sale"/"Customize program
interface", and its Departments concept (DumosRx has product categories,
not departments — `manage_products` covers them).

## Roles & Permissions matrix: hierarchical categories

`permission-matrix.tsx` renders each `PermissionCatalogEntry.category` as a
collapsible section header row with a **tri-state checkbox per group
column** (`data-testid="category-checkbox"`). The maths lives in
`category-selection.ts` (pure, unit-tested): all children granted =
checked, none = unchecked, some = indeterminate (set on the native input
via a ref, since `<input type="checkbox">` exposes `indeterminate` as a DOM
property, not an attribute). Clicking a checked category clears its
children; clicking an unchecked *or* indeterminate one grants them all.

Two things a new category-level control must keep:

1. It writes through `usePermissionGroups().toggleMany(groupId, keys, granted)`,
   **not** a loop over `toggle()` — each `toggle()` reads the `groups` state
   captured by the current render, so the second write in a loop would
   overwrite the first with a set that predates it.
2. `getCategoryToggleKeys()` filters out locked keys. Today that is the
   acting user's own `manage_roles_permissions` plus every key the acting
   user can't grant (below), which the per-cell UI renders disabled;
   without the filter the category checkbox would be a way round those
   guards. A category whose writable set comes out empty renders its
   checkbox disabled rather than as a click that silently writes nothing.

Sections default to expanded — the matrix's job is being scannable at a
glance — and collapse state is local component state, not persisted.

### "You can't grant what you don't hold" (2026-09-29)

The matrix's only gate used to be `canManage` (holding
`manage_roles_permissions`), but the sync server's
`sanitizePermissionGroupSyncPayload()` enforces a second, narrower rule,
and the two disagreed. `lib/permissions/grant-scope.ts` now mirrors the
server's rule exactly and `useOwnGrantScope()` feeds it to the matrix:

- **Unrestricted roles are `store_owner`, `admin` and `super_admin`** —
  the server's own list, which is **not** the same as `hasPermission()`'s
  short-circuit (that one omits `admin`). Follow the server here; a
  mismatch either over-restricts a legitimate owner action or lets the
  silent revert below back in.
- Everyone else may only grant keys **their own permission group row**
  carries. The server has no role-based fallback for this check, so a
  caller with no group row can grant nothing — `buildGrantScope()`
  deliberately does not reuse `fallbackPermissions()`.
- The check runs against the **whole resulting `permissions` array**, not
  the one key that changed, and `toggle()`/`toggleMany()` always write the
  whole array. So a group that *already* holds a key the caller can't
  grant can't be edited by that caller at all — the matrix disables that
  group's entire column, with its own explanatory title, rather than
  letting an untick be rejected too.

Both refusals are **disabled cells with a `title`, never hidden cells** —
the same "show something true, never a mystery-disabled control" rule the
`factory_reset` surface follows.

**Why this replaces relying on the sync layer's behavior.** Without it, a
manager-tier user ticking a key they don't personally hold got a local
write that applied instantly, showed as ON, pushed as `permission_denied`,
had its queue row dropped terminally, and was reverted by the next pull —
with **no toast at all**, because `permission_denied` is in
`SILENT_TERMINAL_REASONS` (`lib/db/sync-engine/push-conflict-toasts.ts`). That silencing is
correct and stays: it exists for the automatic catalog backfill's own push,
an edit no user made and no user is waiting on. Narrowing it by "was this
queued by machinery or by a human" would need an origin marker on the sync
queue row (the two pushes are indistinguishable today — same table, same
column, same shape), so the fix belongs in the UI, where the edit can be
refused before it is ever written locally.

**Known residual.** The matrix is now honest, but `revertToDefault()` and
`copyGroup()` (the group toolbar) still write permission sets a restricted
caller may not be able to grant, and would hit the same silent
`permission_denied` drop. They are not gated yet.

## Reports: on-screen view

Every Report Center report returns the same pre-labelled
`Record<string, unknown>[]` from `useReportExport`'s `getRows()`, and one
generic `components/reports/report-table-view.tsx` (column-driven, wired to
`useSortableData` + `SortableHeaderCell`) renders all six. Column order comes
from `getReportHeaders(reportId)` so the view, the CSV and the PDF can't
drift. `fetchSalesReportData` also selects a "Cashier" column (`LEFT JOIN
users`).

### Report list and inline panel (2026-12-15 redesign)

Spec: `docs/superpowers/specs/2026-12-15-reports-redesign-design.md`. The card
grid, the View dialog and the Recent Downloads card are gone.

- **The list is `lib/constants/report-catalog.ts`.** `getReportCatalog()`
  groups reports by area (Sales, Inventory, Customers, Finance) and applies
  the permission rules: Profit & loss only with `view_financial_reports`;
  the stock report is titled "Stock levels" without `view_cost_fields`.
  `findReportEntry()` resolves the URL's `report` param **through** the
  catalog, so a shared link can't open a report the viewer can't see. Each
  entry carries its own `emptyHint`, shown when the report has no rows.
- **State lives in `lib/hooks/use-report-center.ts`.** The open report is in
  the URL (`/reports?tab=reports&report=sales`); below `lg` there is no
  default, so the list and the report are separate screens and the panel's
  back button clears the param (`router.replace`). Rows load through
  TanStack Query (`queryKeys.bi.reportRows`), so a filter change re-fetches
  and a sync invalidates them. Filters are kept per report in a `Map` for the
  session: switching reports doesn't carry one report's staff filter into
  another.
- **Which filters render is still `REPORT_CONFIG`.**
  `reportSupportsDateRange()` / `reportSupportsSalesFilters()` decide; the
  period control is the existing `DateRangePicker` (presets plus a calendar,
  where a single day is a valid range).
- **Search filters the rows already on screen** (`genericFuzzySearch`), with
  no query behind it.
- **Freshness note and "Generated" line** come from
  `lib/utils/report-run-description.ts`. The note reads the last sync time
  and the sync queue count (`useSyncQueueCount`, now exported from
  `use-sync-indicator-state.ts`); the queue holds every pending change, not
  just sales, so the copy says "changes". The "Generated" line uses the
  query's `dataUpdatedAt`, not render time.
- **Summary totals** come from `lib/utils/report-summary.ts`, computed from
  the rows on screen. A Profit & Loss month whose profit is "Unknown" makes
  the summed net profit Unknown rather than a partial sum. Detailed sales'
  "Refunded" is what was refunded *on these sales*, at any time, because that
  is what the row's Refunded column holds.
- **Recent chips** are built from the existing recent-downloads list in
  localStorage (matched by the export label), so they open a report the
  viewer exported recently, with fresh data and default filters.
- **Payment method labels** come from `PAYMENT_METHOD_OPTIONS`
  (`payment-method-select.tsx`): "On credit (owed)" and "Split" instead of
  "Credit" and "Mixed". The values sent to the query are unchanged, and
  filtering by Cash still excludes split sales (deferred, see the spec).

### Analytics: daily sales bars (2026-12-15)

`SalesTrendCard` shows one bar per day when the period is 92 days or fewer
(`buildDailySeries` in `lib/utils/daily-sales-series.ts` returns `null`
beyond that, and the query is not run), and the monthly bars otherwise. Every
day in the range gets a bar, zero where nothing sold. The daily figure is
gross `total_amount` per local day (`getDailySalesTotals`), before refunds,
and the card says so; the monthly bars stay net of VAT and refunds.

### Payment method filters and split sales (2026-12-15)

`salesFilterClause()` (`lib/db/queries/report-helpers.ts`) returns a `share`
SQL expression next to `clause`/`params`: the part of each sale paid by the
filtered method, built by `paymentMethodShareSql()`
(`payment-method-share-sql.ts`). It is `1.0` for a sale paid wholly that way,
the method's share of `payment_details.splits` for a `mixed` sale (with
`change_given` taken off the cash splits, because splits record what was
tendered), and `1.0` everywhere when no method is chosen. The method is a
whitelisted literal (`cash`/`card`/`transfer`/`credit`), never user text;
any other value ("mixed", legacy values) falls back to an exact match.
**Every sale-level money aggregate in a filterable query must be multiplied
by `share`** (revenue, tax, COGS, refunds, uncosted revenue via the `weight`
argument of `UNCOSTED_REVENUE_SQL` / `RETURNED_UNCOSTED_REVENUE_SQL`); counts
are not. `transfer` also matches legacy `mobile`. Detailed Sales adds a
"Paid by Method" column (`PAID_BY_METHOD_COLUMN`) only when filtered, and its
summary uses it. `getPaymentMethodBreakdown()` uses the same share for the
Analytics "How customers paid" card, so its buckets add up to total sales.
Pinned by `__tests__/split-payment-method-filter.test.ts`.

### Report config and the newer reports (2026-12-15)

`REPORT_CONFIG` moved to `lib/constants/report-config.ts`. Per-report
`costColumns` (stripped from rows and headers without `view_cost_fields`),
`nameColumns` (uppercase-display), `dateColumns` (DD/MM/YYYY) and
`dateTimeColumns` (DD/MM/YYYY HH:mm) replace the old hard-coded lists. The
six reports added on 2026-12-15 live in `lib/db/queries/reports-extended.ts`:
near-expiry (90 days, `NEAR_EXPIRY_WINDOW_DAYS`), low stock (same rules as
`getLowStockAlerts`, no LIMIT), stock adjustments (`stock_adjustment` and
`stock_audit` movements only), returns & refunds, VAT summary, prescriptions
dispensed (catalog shows it only when `storeType === "pharmacy"`). Pinned by
`__tests__/new-report-queries.test.ts`. The low stock report also carries
"Max Stock" and "Suggested Order Qty" (`max_stock_level` minus stock on hand,
floored at 0, blank with no maximum) and `LOW_STOCK_SUGGESTED_ORDER_NOTE` on
the PDF and CSV; it does not subtract open purchase orders
(`__tests__/max-stock-level.test.ts`). The controlled drugs register is
deliberately not built (see `docs/FEATURE_ROADMAP_SPEC.md`).

### Daily Close is a list of days; Branches lives in Analytics (2026-12-15)

`DayClosesView` (`components/reports/daily-close/`) lists days from
`getDayCloseSummaries()` (sales, cash taken via the cash share, refunds, who
sold) for a period, and opens a day through `?tab=daily_close&day=YYYY-MM-DD`. The page no longer has its own date picker.
The Branches tab is gone: `FleetOverview` is a **Branches sub-tab** of
Analytics (the `branches` slot of `BusinessIntelligenceDashboard`, hiding the
period filters and freshness note because the snapshot is account-wide; it
used to sit under every tab). Analytics shows for `view_reports` **or**
`manage_store_settings`, each part behind its own key; a branch manager
without `view_reports` gets `FleetOverview` on its own. `resolveReportsTab`
maps old `?tab=branches` links to `analytics`, and the page passes
`initialTab="branches"` so they open that sub-tab.

Analytics has the same Print / Export menu as the reports (`ReportExportMenu`:
Print, Download PDF, Download CSV) on every sub-tab, gated by `export_reports`.
Sales, Profit & Loss, Stock and Customers export the matching report
(`sales`, `profit-loss`, `stock_batches`, `customers`) through
`useReportExport`; Staff and Branches have no report, so they use
`TableExportMenu` (`components/reports/table-export-menu.tsx`, helpers in
`lib/utils/table-export.ts`), which prints the on-screen table or builds a PDF
or CSV from display rows (CSV keeps plain numbers). The Daily Close day list
uses the same component. The button used to export Profit & Loss from every
tab. `FleetStatsTable` never shows
an offline branch's figure without "as of its last sync" ("Not synced" when
there is none).

### Report table formatting, totals and shared period (2026-12-15, round 3)

`lib/utils/report-cell-format.ts` owns on-screen cell text: `formatReportMoney`
(the one rounding rule for every Reporting Center surface, whole naira for
NGN), `shortReceiptNumber` (display only, `…` plus the last 8 characters of a
`TXN-` reference; drill-down and exports keep the full
`transaction_number`) and `reportTotals` (sums a report's `totalColumns`,
"Unknown" when any value is non-numeric). Per-report `moneyColumns`,
`totalColumns` and `wideColumns` live in `REPORT_CONFIG`;
`getReportLayout(reportId, headers)` filters them to the visible headers so a
cost column hidden by `view_cost_fields` never reaches the totals. A wide column's
desktop cell keeps its padding and `title` and puts `line-clamp-2
overflow-hidden` on an inner `<div>`: clamping the padded cell itself let a
third line show through the bottom padding on iPad Safari. PDFs get
formatted money (`formatMoneyForPrint`), CSVs keep raw numbers. Every report and
table CSV (`formatCsv`, `rowsToCsv`) escapes cells with `csvEscapeField`
(`lib/utils/spreadsheet-io.ts`): quotes on `,` `"` CR or LF, and a `'` before a
text cell starting `=` `+` `-` `@` (numbers, negatives included, pass through).
Report exports default to `canViewCost: false`; Report Center and Analytics pass
`view_cost_fields`. Detailed Sales
selects the full `transaction_date` (shown DD/MM/YYYY HH:mm) and an `Items`
column (correlated `GROUP_CONCAT` over `sale_items`). Every default period is
`defaultReportRange()` (`lib/utils/date-range.ts`, last 30 days counting today),
which the date-range picker's "Last 30 days" preset also uses.

### Daily Close day page and the staff My day page (2026-12-15, round 3)

`getDayCloseSummaries` returns every day of a period of 92 days or fewer
(quiet days included; longer periods list active days only) with split-aware
cash/transfer/card/credit, refunds and cash paid out (cash or blank-method
expenses). `DayPage` (`components/reports/daily-close/day-page.tsx`) replaces
`DailyCloseReport`, its header banner (Backup / Cloud Sync buttons) and the
metric cards: nine tappable numbers computed with `salePaymentParts`
(`lib/utils/sale-payment-parts.ts`, the JS twin of the SQL share: change comes
off the cash splits, parts always add up to the sale; `daySalesTotals` sums
them for a day and is what the day page, My day and the dashboard read), plus
"Sales after refunds" (`aggregatedTotals.total`, gross minus refunds) beside
the gross "Total sales" headline. Profit there follows
`view_financial_reports`. `SalesListModal` filters with `saleUsesMethod`, so
"Cash" includes split sales. `getDailyCloseData(reportDate, storeType, userId?)`
and `getCashExpensesForDate(reportDate, userId?)` take an optional staff id;
`/my-day` (`components/reports/my-day/`) passes the signed-in user, opens with
`process_sales` or `run_daily_close` (default `sales_staff` has only the first),
never shows profit, and shares a text summary through
`WHATSAPP_SHARE_URL`. The sidebar and the Daily close quick action send users
without `view_reports` there.

### Daily Close lands on today (2026-12-15, round 4)

`resolveDailyCloseView` (`lib/hooks/use-day-closes.ts`) decides what
`/reports?tab=daily_close` shows: today's day page by default, the day in
`day=YYYY-MM-DD` (future or malformed falls back to today), or the list when
`view=days`. `dailyCloseHref` builds every link (today has no `day` param so a
bookmarked link follows the calendar) and every move is a `router.push`, so
browser back/forward retrace the visits. Pinned by
`__tests__/daily-close-landing.test.ts`.

### Store-wide Daily close needs View reports (2026-12-29, A-573, DEC-085)

Every Reports tab needs a key: All reports and Daily close need
`view_reports`, Analytics needs `view_reports` or `manage_store_settings`.
`resolveReportsTab` returns `daily_close` only with `view_reports`, and
`defaultReportsTab` gives `reports`, then `analytics` for a branch manager, then
`null`. On the page, a user without `view_reports` who asked for `daily_close`
(or has no tab at all) and holds `process_sales` or `run_daily_close` is sent
to `/my-day` with `router.replace`, keeping `day=`; with no tab and neither key
the page shows "You don't have access to reports" (`EmptyState` in the house
card). `DayClosesView` is not mounted for them, so `getDayCloseSummaries`,
`getDailyCloseData` and the cash expense queries never run; its `day=` and
`view=days` links and Print / Export menus sit inside it. This is a display gate
on the device's own local data, not a security boundary: a user can still read
the local SQLite on their own device, and what data a device holds is decided
by the server's sync scoping. My day is unchanged. Pinned by
`__tests__/reports-daily-close-access.test.tsx` and
`__tests__/reports-tab-permission.test.tsx`.

### Dashboard Today data and Daily close's Sales after refunds (2026-12-29)

`useDashboardToday()` (`lib/hooks/use-dashboard-today.ts`) is the data for the
dashboard's Today cards and is built on Daily close's own pieces, so its
figures equal Daily close by construction: `useDailyCloseData(today, …)` for
refunds, sales after refunds, profit (`totalProfit`, already after the day's
returns, with sales of uncosted items left out; `uncostedProductCount` is the
number of distinct products sold with no cost price) and the cash figures, and
`daySalesTotals` for gross, sale count and the payment split. The split is
gross: a split sale counts under each method, refunds never change it, and any
method outside cash/transfer/card/credit goes to `other`, so the parts always
add up to Sales today. `daySalesTotals` rounds `total` and each `byMethod`
part to kobo with `roundMoney` and puts the leftover kobo on the largest part,
so a ₦1,000 split a third / two thirds reads ₦333.33 + ₦666.67 and the parts
still sum to the rounded total exactly (DEC-086). The CSV writes every money
cell through `roundMoney`, so no cell carries more than 2 decimals; card and
transfer account sub-lines are rounded only on output. Daily close's `aggregatedTotals` method buckets, which
the CSV and the PDF print, are the same `daySalesTotals` figures (A-568, DEC-067),
and its card/transfer account sub-lines come from `saleAccountParts`, which
scales each split's account share the same way, so they add up to their
method. `aggregatedTotals.total` and `.refunds` stay after/of refunds.
Yesterday's full-day profit (`profit.yesterday`) is a second
`useDailyCloseData(yesterday, false, staffId, showProfit, true)`: its
`totalProfit` is Daily close's own rule, and with `showProfit` false nothing
of it loads. With `showProfit` it is also the whole-day yesterday read (its
sales read is the same query as `withItems: false`), so yesterday is read once.

The Profit card's percentage (`profit.margin`, DEC-090) is
`profitMargin(totalProfit, costedNetSales)` from `lib/utils/sale-line-profit.ts`:
`costedNetSales` is `useDailyCloseData`'s gross − refunds − tax − sales of
uncosted items, the same revenue base `profitIsKnown` checks and the profit
line subtracts, so the percentage is over the money the profit was earned on.
It is `null` (no line shown) when profit is unknown or that base is ≤ 0.
`profitMarginLabel` reads "N% of net sales" when the day had refunds and
"N% of sales" when it had none; the line carries `PROFIT_MARGIN_FORMULA` as a
`title` and as screen-reader text. The Analytics Profit & loss tab
(`profitKpis` in `components/analytics/tab-kpis.ts`) uses the same two helpers
over `netSales − uncostedRevenue` (its `netSales` is already after VAT and
refunds), so both say the same for the same period. The monthly P&L report's
"Margin %" (`lib/db/queries/reports.ts`) and the assistant's finance answer
were already net profit over revenue after refunds and VAT minus uncosted
sales, so they are unchanged (they show "0%" rather than nothing on a zero base).

"Cash expected in tills" is a different question, what should physically be
in the drawer from the day's activity (DEC-072). `drawerCashForDay(sales,
returns)` (`lib/utils/daily-close-drawer.ts`) returns three amounts:
`cashReceived` (a cash sale's `total_amount + change_given`, i.e. the notes
tendered; a split sale's cash splits as entered), `changeGiven` (every sale's
`change_given`, whatever the method, since change is always handed back in
cash) and `cashRefunds` (a cash sale's refund in full, a split sale's refund
times `salePaymentParts(...).cash` share). `buildNetCashBreakdown()` turns them,
with `getCashExpensesForDate()` and drawer-paid spot sourcing, into the lines
"Cash received from customers", "Change given back in cash", "Cash refunded on
returns", "Cash expenses paid out" and (when any) "Spot-sourced stock
purchased"; `netCashExpected` is their sum, so it can be negative. Change
larger than the cash part (cash 100 + transfer 1,100 on a ₦1,000 sale, ₦200
change) is −₦100 for the drawer; before DEC-072 it counted ₦0. The POS writer
only stores change on cash and mixed sales, but any `change_given` on another
method is taken off too. The Daily close page, My day (and its WhatsApp note),
`useDashboardToday().cash.expected`, the CSV and the PDF all read this one
breakdown. The two paid-out lines carry `paidOut: true`, and
`cashPaidOut(breakdown)` (`lib/utils/daily-close-breakdown.ts`) sums them, so
`useDashboardToday().cash.paidOut` (the staff Cash taken card's "₦X paid out")
is exactly what Cash expected deducts as paid out: cash expenses plus
spot-sourced stock paid from the drawer (DEC-084). My day's own "Paid out" tile
still shows `cashExpenses` only (`components/reports/my-day/my-day-view.tsx`);
switching it to `cashPaidOut(netCashBreakdown)` is the open follow-up. The CSV and the PDF are built from `dailyCloseReportSections()`
(`lib/utils/daily-close-report-sections.ts`): Sales (Total sales before
refunds, Refunds, Sales after refunds), How customers paid (before refunds,
the screen's labels and order, with `METHOD_TOTALS_NOTE`), Cash expected in
tills (the breakdown lines then the total, with the opening-float note) and,
with `view_financial_reports`, Profit. Every section's lines subtract to its
total. Pinned by `__tests__/daily-close-cash-expected.test.tsx` (screen = CSV =
PDF, My day = Daily close) and `__tests__/daily-close-split-algorithms.test.ts`.
"Same time yesterday" is `getDailyCloseData(yesterday, …, { until })` with
`until` one day before now, floored to the minute so the query key changes at
most once a minute; the whole of yesterday is the same call without `until`
(only without `showProfit`; with it the profit read above serves).
Both pass `withItems: false`, which skips the two item reads (and the
`dailyClose.data` key carries `items`/`sales` and the `until` so the variants
never share a cache slot). Day bounds are the shop's local midnight, not UTC.

Scope follows the rule that sends people from Daily close to My day: without
`view_reports` every read is the user's own (`staffId`), so no store-wide
sales, expense or profit read runs at all; refunds are counted by the sale's
cashier, not by who processed the refund, as in My day. Profit loads (items
read, `profit` non-null) only with `view_financial_reports` and store scope.
Pinned by `__tests__/dashboard-today.test.tsx`; the `(store_id,
transaction_date)` index behind these reads is pinned in
`__tests__/schema-indexes.test.ts` (see `docs/LOCAL_DB_INDEXES.md`).
`getDailyCloseData`'s four reads go out together in one `Promise.all`, as in
`getCurrentMonthRevenue`.

### Dashboard page: Today cards, Needs attention, Quick actions, staff view (2026-12-29)

`DashboardOverview` (`components/dashboard/dashboard-overview.tsx`) is one page
with permission checks, not two dashboards. `useDashboardToday().scope` picks
the shape: `store` (has `view_reports`) renders `StoreTodayCards`, Needs
attention, Quick actions and the three slots below; `own` renders
`OwnTodayCards` (Your sales today, Cash taken with what was paid out, i.e.
`cashPaidOut` of the Cash expected breakdown), the
`DailyCloseCard` to `/my-day` (only with `process_sales` or `run_daily_close`),
a "To do" list and `OwnSalesToday` (reads the same `dailyClose.data(today,
user, false)` key as the hook, so no extra query; phones show four, then "See
all N" to `/my-day`). Quick actions show in `own` scope only for someone with a
stock right (`STOCK_ATTENTION_PERMISSIONS`), so default sales staff match the
staff mockup.

- **No full-page spinner.** `app/(dashboard)/dashboard/page.tsx` renders the
  page as soon as it hydrates and every card shows its own skeleton until its
  number arrives. Live updates come from the existing table invalidation (local
  writes and one predicate invalidation per sync pull); `LiveClock` keeps its
  own state in the header, so its tick does not re-render this page.
  **Local midnight.** `useLocalDay()` (`lib/hooks/use-local-day.ts`) holds
  today's local date and changes it from one `setTimeout` to the next local
  midnight plus `visibilitychange`/`focus` (a device that slept through
  midnight catches up when shown); it re-renders only when the date changes.
  `useDashboardToday` takes `today` from it, so `DashboardOverview` and its
  children (Own sales, Branches today, activity) re-render with the new day;
  `useStockAttention` and `usePayablesDue` call it themselves and put the day
  in their keys (`stockBatches.attention(days, day)`,
  `payables.dueSummary(viewerId, day)`), so the sidebar badge and the bell
  move too. Pinned by `__tests__/use-local-day.test.tsx` and the midnight
  cases in `dashboard-today`, `dashboard-sidebar-inventory-badge` and
  `dashboard-needs-attention-payables`.
- **Today cards** (`store-today-cards.tsx`, `today-stat-card.tsx`,
  `payment-split-card.tsx`). Sales today is gross with "₦X ahead of/behind
  yesterday" (same time yesterday) and "N sales · ₦X refunded" or "· ₦X
  average"; before the first sale it shows ₦0 and "Yesterday: ₦…". Profit
  today and Stock value exist only when `today.profit` is non-null
  (`view_financial_reports`), never as locked cards. Profit says "Leaves out N
  items with no cost price"; before the first sale it says "Yesterday: ₦…"
  from `today.profit.yesterday` (null when yesterday had no sales or its profit
  is not known, and then the usual lines show). Stock value uses `formatCompactCurrency`
  (`lib/utils.ts`, "₦18.1m" from a million up) and opens
  `/reports?tab=reports&report=stock_batches`; the others open
  `/reports?tab=daily_close`. How customers paid is one bar with fixed colours
  (cash blue, transfer teal, card violet, credit amber, other slate), skips ₦0
  methods, and shows on phones too (DEC-071). Before today's first sale it
  shows yesterday's full-day split (`today.yesterdayPayments`, from
  `daySalesTotals` over the hook's existing whole-day yesterday query, so no
  extra read) under a "Yesterday" tag, with "How customers paid yesterday" as
  its link name; with no sales yesterday either it shows an empty bar, Cash,
  Transfer, Card and On credit at ₦0 and "Fills in after your first sale".
  A skeleton shows until yesterday's query has loaded. The decoration bars
  are `aria-hidden`, kept clear of the label and number, left off the small
  phone cards and dropped from ₦1,000,000 up.
- **Needs attention** (`dashboard-needs-attention.tsx`, data in
  `lib/hooks/use-dashboard-attention.ts`) replaced the Action Center. Rows,
  most urgent first and only when the count is above 0: an expired paid plan,
  oversold (`getOversoldAlerts`, "sold out" or "oversold" by
  `allow_sale_without_stock`, to `?status=out_of_stock`), expired
  stock, supplier payments overdue (red, to `/procurement?status=overdue`),
  online orders to pack (`usePendingOnlineOrdersQuery`, so the same
  `process_sales` + `online_store_enabled` + auth-token gate, and hidden
  offline), out of stock among items sold in the last 30 days, supplier
  payments due within 3 days (amber, to `/procurement?status=due-soon`),
  a paid plan ending within 7 days (or a trial in its last 3 days when
  Finish setting up is not showing it: no `manage_billing`, or the card was
  hidden in the trial's last week; `buildTrialSetupRow` decides, rules in
  `lib/utils/dashboard-plan-attention.ts`), units owed to customers
  (`useOutstandingBackorders`, `?status=stock_owed`), and stock expiring
  within the shop's warning period, then running low. Plan, oversold and owed
  rows need `manage_staff` and the store scope; their queries do not run
  otherwise. Renew goes to Billing with `manage_billing`, else to the account
  manager. Supplier payment rows (DEC-084) read `usePayablesDue(viewerId,
  enabled)` (`getPayablesDueSummary`, local SQLite only) with "₦X outstanding
  past its due date." / "₦X outstanding." via `formatCurrency`. They need
  `PROCUREMENT_PAGE_PERMISSIONS` (`manage_staff` or `manage_products`, the
  same rule `RequireRole` applies to `/procurement`) and the plan's
  `canUseProcurement`; otherwise the query does not run. `viewerId` comes from
  `usePurchaseOrderViewerId()` (`lib/hooks/use-purchase-orders.ts`), the hook
  the Orders list uses, so someone without `view_activity_log`,
  `manage_purchase_orders` or `receive_purchase_orders` is counted only their
  own orders, as the list shows them; both sides classify orders with
  `getPayableDueState`, and the list's tab filter is the exported
  `matchesPurchaseOrderTab`. The notification bell still calls
  `usePayablesDue()` store-wide through `buildPayableAlerts`. Stock counts are product
  counts from `useStockAttention()`, so they equal the catalog lists each row
  opens (`?status=expired|sold_out_of_stock|expiring_soon|sold_low_stock|over_stock`).
  The last row, "N items are above their maximum stock" (blue, `overStock`),
  lists tracked products whose dispensable on-hand is above a
  `max_stock_level` that was set (`getStockAttention().overStock`); a product
  with no maximum is never over-stocked. It is an alert only: nothing at the
  POS checks the maximum.
  Stock rows need one of `STOCK_ATTENTION_PERMISSIONS`; the expired cost figure
  needs `view_cost_fields`. The expiring row's second line is "First:
  <product> on DD/MM/YYYY." from `getStockAttention().expiring.nearestProduct`
  (the first product by name when several share the nearest date) and
  `nearestExpiry`, built by `expiringFirstLine` (`lib/utils/needs-attention-text.ts`).
  The running low row's second line adds "Plus N more below reorder level not
  sold in 30 days." when `getStockAttention().lowStock.unsoldCount` is above
  0: tracked products with `reorder_level > 0` whose dispensable on-hand is
  above 0 and at or under it but that were not sold in 30 days (the same CTE
  and on-hand rule, no second query). The row still shows only when its own
  sold count is above 0, and still has one action: a nested "See all low
  stock" link would put a link inside the row link, and catalog
  `?status=low_stock` also lists out of stock and untracked-reorder items, so
  it is not a list of those N.
  In `own` scope the card is "To do": online orders
  and the store's parked sales (`hold_sales`; `/pos?action=held` opens the held
  sales dialog), hidden when empty. Each row is one link or button: an outline
  button look on desktop, a chevron on phones, three rows then "Show N more".
- **Quick actions** (`dashboard-quick-actions.tsx`): Scan (`process_sales`),
  Add stock (`manage_purchase_orders`/`receive_purchase_orders`), Daily close
  (`view_reports` to the store page, else `/my-day`), Reorder
  (`manage_purchase_orders`), Add expense (`record_expenses`), Reports
  (`view_reports`). Three per row on every screen.
- **Layout** (`data-slot` attributes in the composition). From `lg`, the left
  column is Needs attention then `recent-activity`
  (`DashboardRecentActivitySlot`); the right column is Quick actions, `tip`
  (`DidYouKnowCard`), `branches-today` (`DashboardBranchesToday`) and
  `finish-setup` (`DashboardSetupCard`), in that order.
  Below `lg` the columns use `display: contents` and `order-*` stacks them as
  Needs attention, Quick actions, tip, Branches today, Recent activity,
  Finish setting up (last on phones, `order-6`, DEC-071).
  Slots that can render nothing carry `empty:hidden` so no gap is left.
- **No Action Center** (deleted, DEC-065). Its items live in Needs attention
  (plan, oversold, owed, supplier payments) and Finish setting up (store
  profile, cloud account, staff, widget); supplier payments are also in the
  notification bell, unsent
  changes on the sync button. `AlertItem` (`lib/hooks/alert-item.ts`) is
  still the shape `buildGetTheAppAlert` and `buildPayableAlerts` return.
- `getDashboardOverviewData` no longer reads today's or yesterday's totals or
  the category count; it returns only the activity feed.

Pinned by `__tests__/dashboard-redesign.test.tsx` (permission matrix incl.
which queries a cashier never runs, row order and offline hiding, payment
split sum, empty shop and its ₦0 chips, yesterday's split before the first
sale, phone order, no spinner, no Action Center slot);
the plan, oversold and owed rows by
`__tests__/dashboard-needs-attention-account-rows.test.tsx`; supplier payments
(counts and totals equal `getPurchaseOrders(viewerId)` filtered by
`matchesPurchaseOrderTab`, order, own-orders scope, no read for sales staff or
without the plan feature) and the low stock footnote by
`__tests__/dashboard-needs-attention-payables.test.tsx`.

### Dashboard Branches today (2026-12-29, DEC-070)

`DashboardBranchesToday` (`components/dashboard/dashboard-branches-today.tsx`)
with `useBranchesToday()` (`lib/hooks/use-branches-today.ts`) and the pure
row rules in `lib/utils/branches-today.ts`.

- **Who sees it.** `canManageMultiStore && availableStores.length > 1 &&
  hasPermission("view_reports")`, the header's multi-store test plus reports.
  Otherwise it renders nothing and no request is made, so a one-branch shop
  and a cashier who can switch between two branches never see it. The server
  re-checks both (`laravel-server/AGENTS.md`, "`GET /dashboard/branches-today`").
- **Figures.** Other branches come from `apiClient.getBranchesToday()`
  (`fleet.branchesToday(userId)` key, refreshed every 5 minutes). This branch
  comes from the local database (`dailyClose.data(today, undefined, false)`
  through `daySalesTotals`), so it reads "N sales · up to now" and equals Sales
  today. Rows are the store switcher's `availableStores` merged with the cloud
  rows by id, so a branch the cloud didn't return says "Figures not available"
  (or "Needs a connection" offline) without blanking the others. Amounts use
  `formatCurrency(total, branch.currency)`; "Synced 20 minutes ago" carries the
  absolute `dd/MM/yyyy HH:mm` in `title` and screen-reader text.
- **More than four branches.** This branch first, then the top three by
  number of sales (ties by total, then name), then "See all N branches", a
  dialog listing every row.
- **Total.** The header total shows only when every row has a figure and all
  share one currency.
- **Offline.** Each successful fetch is written to
  `STORAGE_KEYS.dashboardBranchesToday` through `per-user-storage` (keyed by
  user id) with its `fetchedAt`, and seeds the query as `initialData`. While
  offline, not cloud-linked or after a failed fetch, the card keeps those
  figures and says "Last updated DD/MM/YYYY HH:mm"; with nothing cached it says
  "Needs a connection" rather than loading forever.

Pinned by `__tests__/dashboard-branches-today.test.tsx`.

### Product names follow the till's capitalisation rule (2026-12-15, round 4)

Product and category names are stored lowercase; the till shows them through
`useUppercaseDisplayClass` / `useDisplayName` (`lib/hooks/use-uppercase-display.ts`).
Every Reporting Center surface that prints a name uses the same rule:
`REPORT_CONFIG.nameColumns` (now also the `Items` column of Detailed Sales,
Returns & refunds and Prescriptions dispensed, which applies to their CSV/PDF
exactly as it already did for Product columns), `useDisplayName` on the
Analytics Stock lists, the Daily Close day page, its sales list and My day.
Pinned by `__tests__/reports-till-capitalisation.test.tsx`.

### Analytics tabs have their own numbers (2026-12-15, round 3)

`BIKeyMetrics` is gone. Each tab renders a `KpiRow` built by
`components/analytics/tab-kpis.ts`; tab-only reads come from
`useAnalyticsInsights` (gated by the active tab): hours
(`busiestWindows`, three-hour clock ranges), customer summary, staff summary
(refunds by the person who processed them, discounts, cash they paid out; no
voids because none exist), restock list (`fetchLowStockReportData`, which now
includes any tracked product with nothing on hand) and expiring-soon (60 days).
`useStockBatchAlerts` and `usePurchasePatterns` were removed with the old
tabs. The P&L trend chart needs 3+ months; category cards hide while every
category is Uncategorized.

### Report row drill-down: a row opens its own record (2026-10-14)

A row in the Detailed Sales Report opens that sale's line items, the same
way Daily Close's Total-sales list does, and for the same reason: a report
listing transactions is where you ask "what was in that one?".

- **Which reports drill down is config, like every other per-report
  capability.** `getReportDrilldownColumn(reportId)`
  (`lib/hooks/use-report-export.ts`) returns the column holding the
  reference a row resolves on — `"Transaction #"` for `sales`, `undefined`
  for everything else. The other five are aggregates or point-in-time
  snapshots: a Profit & Loss month or a stock-valuation line stands for no
  single record, so their rows must not look clickable, and don't. The one
  column name is shared with the `sales` headers array so the two cannot
  drift.
- **A dashboard card leads to where its figure is itemised.** The Today cards
  are links (see "Dashboard page: Today cards, Needs attention, Quick actions,
  staff view"). **Check the viewer can open a destination before linking a
  card to a gated page**, since a reachable page whose data call 403s is the
  trap root `AGENTS.md` §9 describes.
- **`TransactionDetailsDialog` is mounted only while a sale is selected**, not
  unconditionally with `open={!!selected}` the way Daily Close mounts it. It
  calls `useAuth()`, which throws outside `AuthProvider`, and two
  `report-center-*-permission` tests render `ReportCenter` bare; the
  conditional mount keeps them honest without adding a mock, and avoids
  running the dialog's queries when nothing is open. The cost is that Radix's
  close animation is cut, since the component unmounts the instant the
  selection clears.
- **`ReportTableView` stays generic.** It takes an optional `onRowClick`;
  without it a row has no `tabIndex`, no handler and keeps its plain hover.
  With it the row is focusable and answers Enter/Space as well as a click
  (same contract as a clickable `MetricCard`, above) — a div/ARIA row, so
  nothing gives it that for free.
- **The row carries no sale id, and doesn't need one.** The report's SQL is
  untouched: `useSaleDrilldown` (`lib/hooks/use-sale-drilldown.ts`) resolves
  the transaction number already on screen through the existing
  `getSaleByTransactionNumber()`, and toasts if nothing matches (possible on
  a device whose sale rows are present but whose report row came from a
  stale view) rather than opening an empty dialog. **That lookup is scoped to
  the active store** as of 2026-10-14: `sales.transaction_number` is globally
  `UNIQUE` on both sides, so an unscoped read could not return another store's
  row — but the function is now reachable from a UI that lists one store's
  rows, every neighbour in `queries/sales.ts` scopes, and a lookup that is
  only safe because of a uniqueness constraint elsewhere is the kind of thing
  A-248/A-249 were both about. Adding a hidden id column
  to the query would have leaked into the CSV/PDF column order, which is
  derived from the same config.
- **The sale dialog is a sibling, not a child.** `TransactionDetailsDialog`
  is rendered by `report-center.tsx` alongside `ReportViewDialog`, exactly
  as `daily-close-report.tsx` renders it alongside `SalesListModal`. Both
  are `ResponsiveModal`s, so on desktop that is a Radix dialog over a Radix
  dialog and on mobile a vaul drawer over a drawer — a pairing already
  proven by Daily Close, which is why it was copied instead of flattening
  the view dialog into a detail pane with a back action. The report view
  stays open behind the sale, so closing the sale returns you to your place
  in the list.

## Cashier (`sales_staff`) visibility gating — a recurring pattern, not a one-off

A cashier account should never see store-wide profit/margin figures or
manage stock/settings beyond their own sales. The established check is a
direct `user?.role === "sales_staff"` (or `!== "sales_staff"` to show
something to everyone else), matching the pattern already used in
`daily-close-report.tsx`, `transaction-metrics.tsx`,
and `transaction-details-dialog.tsx`. It is being **migrated to the
`view_cost_fields` permission key**, whose default grants
(admin/manager/specialist/auditor, never `sales_staff`) reproduce it
exactly; `product-pricing-info.tsx` moved on 2026-09-28 and the three
sites above are next. Until then, a new profit/margin display uses
whichever of the two matches its neighbours — **not**
`checkIsAdmin()`/`isAdmin`, which also excludes `auditor` and `specialist`
(read-only/stock-managing roles that have no reason to be denied a
profit figure they can already derive from data they can see elsewhere).
When adding a new profit/margin display, gate it the same way and check
sibling surfaces: profit has leaked from more than one place before
(Daily Close's aggregate was gated once, then found still visible via
drilling into an individual sale's `TransactionDetailsDialog` from three
different entry points — POS history, the dashboard activity feed, and
Daily Close's own sales list — because the dialog itself wasn't gated).
For a permission that's admin-plus-one-specific-role rather than a clean
admin/non-admin split (e.g. "cashiers can also reach this, but auditors
still can't"), see `dashboard-page-routes.ts`'s `actionAllowSalesStaff`
flag and `RequireRole`'s `allowSalesStaff` prop for the pattern — don't
just delete/loosen the existing `actionAdminOnly`/`canManageStockBatch`
check, that widens the gate for every non-admin role at once, not just
the one you meant to add.

Stock **quantities** follow the same idea through a key rather than a role
check: `useStockVisibility()` (`lib/hooks/use-stock-visibility.ts`) and the
pure `describeStock()` (`lib/utils/stock-status.ts`) turn a number into
In stock / Low stock / Out of stock for a user without
`view_stock_quantities`. A new screen that shows an on-hand quantity uses
them; see the `view_stock_quantities` section above for the full call-site
list and the screens deliberately left showing numbers.

The in-app assistant follows the same convention by a different mechanism:
rather than hiding a store-wide answer, its router *narrows* the question —
a cashier without `view_reports` asking a sales-shaped question is answered
with their own sales instead of refused. See `REROUTE_ON_DENIAL` in the
assistant routing section below.

## PWA offline precaching

`public/sw.js` does both runtime caching (stale-while-revalidate for
same-origin static assets, network-first-with-cache-fallback for
navigations) and, since 2026-09-23, install-time **precaching**: a
`postbuild` script (`scripts/generate-precache-manifest.ts`) walks the
static export's `out/` directory and writes `precache-manifest.json`,
which `sw.js`'s `install` handler fetches and caches per-URL (not the
atomic `cache.addAll()` — one bad URL degrades instead of silently
killing the whole precache) before calling `skipWaiting()`. **On any
change to the install/precache logic, an async handler that merely
`console.error`s a caught failure and returns normally still reports
"install succeeded" to the browser** — a real failure must `throw` so the
`event.waitUntil()` promise actually rejects, otherwise this SW version
activates with an empty/partial cache instead of leaving whatever worker
was previously in charge running. Bump `CACHE_VERSION` on any change to
the caching *strategy* itself (not on every deploy — the runtime-caching
half already refreshes assets on every successful fetch). This only
matters for the browser/PWA target; Tauri loads `out/` directly off disk
via its own protocol and doesn't go through this service worker at all.

**Every navigation response must be verified as real HTML before it's
cached or returned** (`isHtmlResponse` in `sw.js`, added 2026-09-23,
`CACHE_VERSION` bumped to `v3`). This app's static export
(`output: "export"`) writes each route as **both** `route.html` (the
real page) and `route.txt` (the React Server Component flight payload
Next's client router fetches for soft/client-side transitions) —
confirmed live: an iPhone home-screen install, restarted offline, showed
the raw serialized RSC text on screen instead of the app, because
something had ended up cached under the page's own URL with a non-HTML
body and the navigate handler served it back with no check. The guard
applies on **both** the network path and the offline cache-fallback
path, and deliberately does **not** also require `response.ok` — a
genuine, current 404/500 HTML error page from the network is still real
information and must be shown as-is; only its *content-type* determines
trustworthiness, not its status code. (An earlier version of this fix
did gate on `response.ok` too and was caught by code review: it made a
real current error page get treated identically to being offline,
serving stale cached content instead.)

The **catch-all stale-while-revalidate branch** (every other same-origin
GET: JS/CSS chunks, the sql.js WASM binary, manifest, icons, Next's `.txt`
RSC payloads) got the mirror-image guard on 2026-09-26, with `CACHE_VERSION`
bumped to `v4` so `activate()`'s prune also drops any already-poisoned
entry. It used to cache anything on a bare `response.ok`, so a captive
portal or misconfigured proxy answering a chunk/WASM request with its own
login page (still `200 OK`) would poison that entry under the real asset's
cache key and keep being served long after the network recovered. The check
is inverted relative to the navigation path: `expectsNonHtml` tests the
request pathname's extension, and HTML is refused only for those requests —
so a legitimately-HTML response on some other same-origin GET still caches
as before.

### `activate()`'s prune keeps two generations of chunks (P3-2, 2026-10-01)

`activate()` deletes cache entries missing from the current build's manifest
(necessary — `CACHE_VERSION` is not bumped per deploy, so without it every
deploy's newly hashed chunks accumulate until iOS evicts the whole origin).
That prune was also the mechanism behind `P3-2`: a tab left open across a
deploy still runs the *previous* build's JS, and the moment it lazy-loads a
route it doesn't already hold, the chunk is gone from both the cache and the
server. On this host that doesn't even 404 — the static-export fallback
returns `index.html` with `200 OK`, which the browser tries to execute as a
module (hence `chunk-error.ts`'s `Unexpected token '<'` pattern).

`computeCachePrunePlan(cachedPathnames, currentUrls, previouslyRetained)` now
holds the immediately-previous build's hashed `/_next/static/**.{js,css}` back
for exactly one more deploy cycle, writes the list of what it kept into the
cache under `RETAINED_RECORD_KEY` (`/__sw_retained_chunks.json`), and reads
that record on the next activation to delete anything now two generations
behind. Storage growth is therefore bounded at roughly two builds' chunks and
self-prunes with no deploy-pipeline involvement. Retention is deliberately
limited to hashed JS/CSS: nothing else changes filename per build, so nothing
else accumulates, and an HTML document is keyed on its pathname (a new build
overwrites it), so retaining one would only risk serving a previous deploy's
shell. The record's own key is excluded from both prune and retention.

**Why this rather than deploy-asset retention,** which is what
`docs/KNOWN_BUGS.md` originally proposed: both `deploy-client.yml` and
`deploy-dev.yml` publish via `FTP-Deploy-Action`, which mirrors `out/` and
deletes server-side files by diffing its own remote state file. It has no
supported "keep N previous builds" mode, so retaining assets there would mean
hand-rolling an FTP sync and verifying it against the shared host's real
behaviour — not something reachable or testable from the repo. The service
worker closes the same gap for every SW-controlled tab without touching the
pipeline. **Residual gap:** a tab that is not yet SW-controlled (very first
visit, before registration completes) still goes to the network and can hit
the removed chunk; `chunk-error.ts`'s one-time auto-reload remains the
backstop for that case. Tauri is unaffected — it loads `out/` off disk.

`computeCachePrunePlan` is a pure function precisely so it can be tested:
`__tests__/sw-cache-retention.test.ts` evaluates `public/sw.js` against a stub
`self` and reads the policy off `self.__swInternals`. The cache plumbing around
it (`cache.keys()`/`delete`/`put`) is not unit-tested and needs a browser check
after any change to it.

### Updates are offered, not forced (A-444, DEC-006, 2026-12-02)

`sw.js` still calls `skipWaiting()` after a successful precache and
`clients.claim()` at the end of `activate()`, so a new deploy's worker takes
over open pages at once and fires `controllerchange`. `PwaRegistrar` no longer
reloads on that event. It shows one persistent sonner toast, "A new version is
ready", with **Update now** (`reloadAfterFlush()`: run the `registerBeforeReload`
flushes for up to 2 s, then reload) and **Later**. Closing or swiping the toast
counts as Later. After Later:

- the toast comes back every 15 minutes while the old page keeps running;
- the next route change (`usePathname`) reloads the page, which is a full load
  of the destination, unless `hasUnsavedWork()` is true. Then it waits for a
  later route change.

`hasUnsavedWork()` (`lib/utils/reload-guard.ts`) is true when the catalog's
`useUnsavedEdit` guard holds an edit or any `registerUnsavedWork(isDirty)`
callback returns true. `useUnsavedWork(flag)` (`lib/hooks/use-unsaved-work.ts`)
registers while `flag` is true. Registered today: the Add/Edit Product dialog
while open, the POS while the cart is non-empty or the payment dialog is open,
the PO receiving panel while a PO is open, and the PO order screen while its
autosave is failing. Do not register screens that autosave locally (PO drafts,
cycle counts, stock adjustments, the persisted POS cart contents); their
`registerBeforeReload` flush already covers a reload. A registration on a page
component only matters while that component is still mounted after the route
change (shared layouts, persisted stores); a page the user leaves unmounts and
unregisters first.

Unchanged: no notice and no reload when the page had no controller at load
(first install); the module-level `hasPromptedForUpdate` flag stops repeated
`controllerchange` events stacking notices. A failed lazy chunk still reloads
once per build (`shouldReloadForChunkError`, A-257) from `GlobalErrorListener`
and `ErrorBoundary`, now through `reloadAfterFlush()`. That matters more now: a
page deferred across two deploys has lost its chunks to `activate()`'s prune.
Next's own build-ID check can still turn a client navigation into a hard load
after a deploy; the unsaved-work gate cannot stop that.

Tauri does not use this path: the desktop and Android apps bundle `out/`
(`frontendDist`) and update through `components/tauri/auto-updater.tsx`
(desktop minor/patch: silent download, then a "Restart to Apply" banner; desktop
major: asks first; Android: fetches `updater.json` and prompts to install the
new build). Their webviews are not expected to register `sw.js`, but
`PwaRegistrar` has no `isTauri()` check, so that rests on webview behaviour and
has not been verified on a device.

## Tauri webview content-security policy

`src-tauri/tauri.conf.json`'s `app.security.csp` is a real policy, not `null`,
and `withGlobalTauri` is gone. It only governs the **bundled** desktop/Android
build: Tauri applies the CSP to assets it serves over its own protocol, so
`npm run tauri dev` (which loads `devUrl` from the Next dev server) is
unaffected and Next's HMR `eval` keeps working. The web/PWA build at
`app.dumosrx.com` is served by a plain host and is not covered by this at all.

The policy and why each source is in it:

- `script-src 'self' 'wasm-unsafe-eval'` — no `'unsafe-inline'` and no
  `'unsafe-eval'`. It does **not** need them: `tauri-codegen` sha256-hashes
  every non-empty inline `<script>` in each exported HTML file at build time
  and appends those hashes to this directive, which covers Next's static
  `self.__next_f.push(...)` payload scripts (94 of them across the 47 pages in
  `out/`). `'wasm-unsafe-eval'` is for sql.js instantiating
  `public/sql-wasm.wasm`; the desktop/Android build uses native SQLite rather
  than sql.js, so it is belt-and-braces, but it costs nothing and the fallback
  path exists in `lib/db/core.ts`.
- `style-src 'self' 'unsafe-inline'` — load-bearing. `components/ui/chart.tsx`
  writes a `<style>` via `dangerouslySetInnerHTML`, React 19 hoists
  `<style precedence>` tags, and Radix's scroll-lock injects its own. Note the
  CSP-3 rule that a nonce or hash in a directive makes `'unsafe-inline'`
  ignored: this works **because** the exported HTML contains zero build-time
  `<style>` tags, so Tauri adds no style nonce. **Adding an inline `<style>` to
  the exported HTML would silently disable `'unsafe-inline'` and break every
  runtime-injected stylesheet.**
- `worker-src 'self' blob:` — `lib/utils/report-pdf.tsx` spawns the PDF worker.
- `img-src`/`media-src` with `data:` and `blob:` — receipts, barcodes and the
  generated PDFs.
- `connect-src` includes `ipc:` and `http://ipc.localhost` (Tauri v2's IPC
  channel is `ipc://localhost` on macOS/Linux, `http://ipc.localhost` on
  Windows/Android) plus `https:` and the localhost/`10.0.2.2` entries, because
  `components/ui/server-selector.tsx` lets the API host be repointed at
  runtime.
- `object-src 'none'`, `frame-src 'none'`, `base-uri 'self'`,
  `form-action 'self'` — the app embeds nothing and posts nowhere.

`withGlobalTauri` was dropped because nothing depends on it: the only two
readers of `window.__TAURI__` (`lib/db/core.ts`'s `isTauri()` and
`lib/utils/error-logger.ts`) already fall through to `window.__TAURI_INTERNALS__`,
which Tauri v2 injects regardless. `__tests__/tauri-csp-config.test.ts` pins
all of the above.

## Stale-chunk auto-recovery

A tab left open across an auto-deploy (the storefront rebuild pipeline,
or any redeploy of this app itself) holds JS chunk hashes a fresh build
has already deleted from the server — the moment it lazy-loads a route it
doesn't already have in memory, that 404s as `ChunkLoadError` (Chromium:
`"Loading chunk N failed"`; Safari: `"Importing a module script failed"`;
Firefox: `"error loading dynamically imported module"` — see
`CHUNK_ERROR_PATTERN` in `lib/utils/chunk-error.ts`, shared so the
pattern can't drift between call sites). This isn't a real crash, just
the browser needing a fresh copy, and is handled by a **one-time
auto-reload per tab session** rather than showing the crash screen:

- `components/tauri/error-boundary.tsx`'s `componentDidCatch` catches
  the **React-render-time** case (a lazy-loaded component throwing while
  mounting).
- `components/tauri/global-error-listener.tsx`'s `window` `error`/
  `unhandledrejection` handlers catch the **more common** case: most
  real `ChunkLoadError`s are a rejected dynamic `import()` promise (a
  route-level code-split chunk failing to fetch during client-side
  navigation), which never reaches a React throw at all.

Both funnel through the same `sessionStorage` guard
(`CHUNK_RELOAD_GUARD_KEY`) so a genuinely-broken deploy (the chunk still
404s after the reload) falls through to the normal crash screen instead
of reload-looping forever; `GlobalErrorListener`'s mount effect clears
the guard on every clean boot, so a *later*, unrelated chunk error in the
same tab session still gets its own fresh one-time retry.

## UI conventions worth knowing before changing shared components

- **Headings and numbers are Inter; money uses tabular numerals** (2026-12-29,
  dashboard and settings redesign briefs: "no screen shows a serif font").
  `app/globals.css` maps `--font-serif` to the Inter stack in `@theme inline`,
  so the ~70 legacy `font-serif` headings and figures render Inter without
  touching each call site, and `body` carries `tabular-nums` so every amount
  lines up in columns. Montserrat (`--font-heading`) was loaded but never used
  and is gone. New code drops `font-serif` instead of adding it; `web/` keeps
  its own typography (see `.agents/AGENTS.md` §6).

- **Scroll areas that hold fields leave room for the focus ring; fields never
  get `mx-`/`px-` nudges for it** (2026-12-10). `overflow-y-auto` forces
  `overflow-x` to `auto`, so a scroll box clips anything past its padding
  box, and a field flush with its edge lost part of its 3px focus ring (the
  Selling price field in the new product modal). `ResponsiveModal` gives its
  own content area 4px of padding on every side cancelled by an equal negative
  margin (`-mx-1 px-1 -my-1 py-1`, layout unchanged), on desktop and in the
  drawer; the drawer drops the sideways half when the caller passes `px-0` or
  `p-0`, because there is no drawer padding to borrow and the content owns its
  inset. A modal that scrolls its own body uses `ResponsiveModalBody` from
  `components/ui/responsive-modal.tsx` (`flex-1 min-h-0 overflow-y-auto
  stable-scrollbar` plus the same ring room) instead of a hand-rolled scroll
  div. Where the body already has padding of 4px or more on a side, pass it
  with the matching zero margin (`px-4 mx-0`, `py-2 my-0`) rather than relying
  on class order; `cn` merges them. Pinned in
  `__tests__/responsive-modal-focus-ring-room.test.tsx`.
- **A button that sits beside a field uses `size="field"` or
  `size="field-icon"`** (2026-12-10). `Input` is a fixed `h-9`, but the
  default and `icon` button sizes grow to `h-11` on a coarse pointer, so on a
  phone or tablet the Scan barcode button stood 8px taller than the Name field
  next to it. The field sizes are `h-9`/`size-9` on every pointer, matching the
  input; the input stays `h-9` because growing it would override every
  explicit input height in the app on touch. Do not hand-tune `h-9 w-9` on a
  `size="icon"` button: `pointer-coarse:size-11` survives the merge and wins on
  touch. Stand-alone action buttons keep the 44px touch sizes. Pinned in
  `__tests__/button-field-size.test.tsx`.
- **React Compiler lint rules (`react-hooks/set-state-in-effect`, `refs`,
  `purity`, `static-components`) have house fixes; reuse them** (2026-10-24).
  A "mounted" flag or a mount-time `localStorage`/`sessionStorage`/`navigator`
  read is `useHydrated()` (`lib/hooks/use-hydrated.ts`, `false` during the
  prerender/hydration pass, `true` after) plus a render-time read gated on it.
  Keeping a dialog's last target on screen through its exit animation is
  `useLastNonNull(value)` (`lib/hooks/use-last-non-null.ts`), not a ref written
  during render. Re-seeding a form when a dialog opens or its target changes is
  React's "adjust state while rendering" pattern: keep the inputs it was last
  seeded from in state and compare (see `edit-customer-modal.tsx`,
  `add-expense-dialog.tsx`), not an effect. An intentional full document load
  goes through `navigateWithFullReload()` (`lib/utils/full-page-navigate.ts`)
  so Next's `no-location-assign-relative-destination` keeps catching the
  accidental ones. `react-hooks/incompatible-library` is off in
  `eslint.config.mjs`: it reports the compiler safely skipping components that
  call TanStack Virtual's `useVirtualizer()`, matched by import name, so no
  version, `"use no memo"` or wrapper avoids it (a wrapper would only make the
  callers look safe to memoize). The compiler is not enabled in
  `next.config.mjs`. Turn the rule back on in the same change that enables
  `reactCompiler`, and check no virtualizer value reaches a memoized child.

- **The A4 receipt fills the page; only the thermal one is a narrow column**
  (2026-10-14). `ReceiptView`'s A4 branch used `max-w-[400px] mx-auto`, so a
  receipt printed on A4 was a 400px strip centred in a sea of white — a real
  customer compared it against their previous system's full-width printout and
  ours looked unfinished. A4 is now `w-full` (the print iframe clones the node
  into a bare `<body>`, so `w-full` is the page width inside the `@page`
  margin), with wider qty/money columns and `text-sm` rows; thermal keeps its
  `w-[80mm]` and `text-xs`. Any new column widths in that file must stay
  conditional on `isThermal`, never fixed.

- **The receipt earns every line it prints** (2026-10-15). After the width fix
  a customer reported the A4 copy was still far too long: measured on a
  five-item sale, the items were 17% of the printed height and chrome was the
  other 83%. `ReceiptView` now drops anything that repeats a figure the reader
  already has — `Sub total` renders only when tax or a discount makes it differ
  from `Total`, `Total paid` only when it differs from `Total`, there is
  change, or the sale was on credit (a settled credit sale's only record that
  it was paid is that line — caught in review, after the first cut hid it) —
  and a part-paid or credit sale (`total > amountPaid`) prints `Balance due:`
  with the outstanding debt amount (A-269) — and the boxed heading is a quote-only thing, because "Proforma
  Invoice" is a legal distinction a buyer must see while "Receipt" above an
  `RCT-` number is not. A tax invoice says so in its meta label
  (`Tax invoice no:`) rather than in a 14mm box. Meta rows pair into two
  columns on A4 (`grid-cols-2`, still `isThermal`-conditional per the rule
  above); the barcode is compact and caption-free; vendor branding is one line,
  now entirely under the `remove_branding` gate — the old
  `DumosRx - NextGen … POS` line sat outside it, so a store that had paid to
  remove branding still printed ours. A4's own `p-6` is `print:p-0`, since the
  `@page` margin (now 10mm) already supplies the page edge; the on-screen
  dialog keeps its padding because `ReceiptView` is its own preview. Together
  that is ~188mm → ~125mm on that sale. Don't go below a 10mm `@page` margin:
  office lasers cannot print the outer 4-5mm and many inkjets have a 12-15mm
  bottom dead zone, and Chrome clips rather than scales, so the footer would
  silently vanish.

- **The receipt number is the searchable transaction_number** (A-270). `ReceiptTransaction` carries `transactionNumber` / `transaction_number`, `ReceiptView` prints it as `Receipt no:`, and the barcode encodes `transactionNumber` instead of the internal `sale.id` UUID. This ensures the printed number and the scanned barcode both match the `transaction_number` search field in POS sales history, while legacy receipts and short UUIDs remain searchable in history via backward-compatible indexing.

- **The receipt footer's default lives in the field, not the renderer**
  (2026-10-15). `ReceiptView` printed `receipt_footer || "Thank you for your
  patronage!"`, so clearing the field just brought the text back and a store
  that did not want a thank-you had no way to say so. The renderer now reads
  `receipt_footer ?? RECEIPT_FOOTER_DEFAULT` (`lib/constants.ts`) and prints
  nothing for an empty string, while the settings form prefills the constant —
  so the stored value is the words themselves and clearing the field is a
  deliberate "print no footer".
  - **This needed a backfill, and the reason is worth remembering.** The form
    previously initialised to `""`, so *every* store that had ever saved its
    receipt settings held an empty string meaning "show the default". Flipping
    the empty string to mean "blank" would have silently stopped a footer those
    stores have always printed. `2026_10_15_000001_backfill_receipt_footer_default`
    writes the text they are already getting, so no receipt changes and an
    empty string is unambiguous from then on. It covers soft-deleted stores
    too, because `restoreStore()` brings one back months later and a trashed
    row left holding `""` would return printing nothing. It sets `updated_at`
    from PHP, never MySQL's `NOW()` (root `AGENTS.md` §7) — but that is
    bookkeeping, not the propagation mechanism: `stores` is **exempt from the
    pull cursor** (`PullPager::applyPullCursor`), so every pull returns
    every owned store row regardless of its timestamp.
  - **One window the backfill cannot close**: a device holding an *unpushed*
    `stores` edit across the deploy pushes its old `""` afterwards and, since
    the backfill deliberately leaves `_version` alone, it is accepted and
    overwrites the default. Bumping `_version` would be worse — it would
    reject that device's whole pending store edit, whatever else it carried,
    and drop it. If a store reports a vanished footer just after a release,
    this is why; re-typing it fixes it permanently.
  - **Old bundles still print the fallback** for a store that deliberately
    clears the footer, because `||` is what they ship. Retirable once every
    active device reports a build at or past this release; until then the worst
    case is an unwanted thank-you on an old till, not a wrong figure.
  - There is deliberately **no `show_footer_on_receipt` toggle**: an empty text
    field already expresses "none", and a second control for the same decision
    is what the barcode toggle exists to avoid duplicating.

- **The settings Live Preview *is* `ReceiptView`** (2026-10-15). It used to be a
  hand-drawn miniature in `receipt-preview.tsx` with its own header, item rows
  and totals, and it drifted from the real thing every time the receipt
  changed: it printed a boxed `Invoice` badge no receipt renders, labelled the
  number `Invoice no:` when no variant has said that since the tax/quote split,
  and — the complaint that started this — it ignored the paper-size selector
  sitting directly beside it, because it had no `paperSize` prop at all. Each
  drift had to be noticed and patched by hand. The miniature is gone;
  `ReceiptPreview` renders the real component with a sample sale, so the
  preview cannot promise anything the printer will not produce. Unsaved form
  values reach it through `ReceiptView`'s `profileOverride` prop, merged over
  the store context — the context holds only what has been *saved*, and the
  preview's whole job is to show what has not been. Feature gates are not
  re-applied there: `ReceiptView` already consults `useFeatureGate`, so a plan
  that cannot remove branding sees the branding in its preview too, which is
  the truth, and the card no longer pre-applies `canRemoveBranding` on its way
  in (the save path in `use-settings.ts` still enforces it, which is the copy
  that matters). The box uses CSS `zoom` rather than `transform: scale` so the
  panel reserves the shrunken height instead of a full page's. Pinned by
  `__tests__/receipt-preview-follows-paper-size.test.tsx`. **Don't hand-draw a
  receipt for any new surface** — render `ReceiptView`.

- **Receipt sections are flat `stores` columns, not a settings blob.**
  `show_barcode_on_receipt` (2026-10-15) follows `show_phone_on_receipt`'s
  pattern exactly: a column on `stores`, the ALTER in `schema-migrations.ts`,
  a Laravel migration, `Store::$fillable`, the `StoreProfile` type, the
  `use-settings-form`/`use-settings` pair, a `ReceiptToggleRow`, and a prop on
  `receipt-preview.tsx`, which forwards it to the real `ReceiptView` (see the
  Live Preview bullet above — the preview used to be a hand-drawn copy, and a
  toggle that missed it advertised a layout the printer never produced).
  Read it as
  `!== 0`, never `=== 1`: a store whose profile predates the column has no
  value and must keep printing the barcode. Ship the Laravel migration
  **before** the client bundle — `stores` pushes apply via `forceFill()`, so an
  unknown column fails every subsequent store push with "Unknown column".

- **A table/card layout switch belongs at `1024px`, the nav-chrome
  breakpoint.** `MobileBottomNav` (`components/dashboard/mobile-bottom-nav.tsx`)
  is `lg:hidden`, so mobile chrome is anything below `1024px`. Any list that
  branches between a wide desktop table and a mobile card list must use
  `useMediaQuery`/`useResolvedMediaQuery("(min-width: 1024px)")` to match it —
  otherwise a 768–1023px device shows the mobile bottom nav and the desktop
  table at once. `__tests__/responsive-table-breakpoint-convention.test.ts`
  pins those components and the nav's own class so the two cannot drift again.
  This is specifically about *table vs. card layout*. Dialog- and
  toast-presentation breakpoints are a separate, unrelated decision and stay
  where they are: `ResponsiveModal`, `Sonner`, `DateRangePicker` and the
  assistant panel's Sheet-vs-Drawer split all deliberately switch at `768px`,
  and the adjustment/PO *item-builder* lists at `640px`.
- **Safe-area insets flow through `--tauri-top` / `--tauri-bottom`, not `body` top/bottom padding**:
  In non-Tauri browser/PWA mode, `app/layout.tsx` and `useTauriWindow()` set
  `--tauri-top` to `env(safe-area-inset-top, 0px)` and `--tauri-bottom` to
  `env(safe-area-inset-bottom, 0px)` (while Tauri desktop sets `40px`/`0px` and
  Tauri mobile sets `max(env(safe-area-inset-*), 24px/16px)`), and headers/overlays
  fall back to `env(safe-area-inset-top, 0px)` (`var(--tauri-top, env(safe-area-inset-top, 0px))`).
  Keep top/bottom `env(safe-area-inset-*)` padding *off* `body` in `globals.css`:
  combining `body` top/bottom padding with a `100dvh` child (`DashboardLayout`)
  makes the document taller than `100dvh` on iOS PWAs and lets page scroll push
  `DashboardHeader` behind the Dynamic Island/clock (caught on iPhone 17 Pro Edge PWA).
- **Full-screen page takeover**: `fixed inset-0 z-50 flex flex-col
  bg-background` (no dashboard shell, no sidebar), used for
  `stock-batch/stock-audits.tsx` (Cycle Count) and both
  `app/(dashboard)/procurement/new|edit/page.tsx`. Header uses `style={{
  paddingTop: "calc(var(--tauri-top, env(safe-area-inset-top, 0px)) + 1.25rem)" }}`
  (`+ 0.75rem` when `compact`) to clear the status bar / Tauri title bar. Reach for this pattern (over an embedded
  `rounded-2xl border` panel inside the dashboard shell) for any
  multi-step or dense-table flow that deserves the user's full attention.
- **Search-to-create combobox pattern**: `components/ui/product-combobox.tsx`
  (generic, also used for the product name field) and
  `components/procurement/supplier-combobox.tsx` (vendor-specific) both
  follow the same shape: type to fuzzy-filter, click/scroll to pick, and a
  pinned "Create ..." row — tinted `bg-primary/10 text-primary`,
  `font-semibold` — that stays visible at the top of the dropdown
  regardless of whether matches also exist below it (a "only show create
  when zero matches" rule was tried and rejected: fuzzy search almost
  always finds *something*, so that hid the create option in practice).
  `ProductCombobox` has opt-in flags for reuse in different contexts:
  `showGlobalSuggestions` (catalog matches vs. the static
  non-catalog name-suggestion list — never mix both in one dropdown),
  `showCreateNewOption` (off for the Add/Edit Product dialog's own name
  field — "create the product you're naming" isn't meaningful there), and
  `showSearchIcon` (leading `Search` icon, hidden below `sm`, for contexts
  that are genuinely a search bar rather than a name field).

- **`ProductCombobox` stock-status prioritization and casing:**
  When provided with a catalog containing stock quantities (e.g. `POItemBuilder` via `getActiveProductsForPO()` and `useOutstandingBackorders()`), options display contextual stock badges (`X owed` in amber, `0 in stock` in rose, `Low (N)` in orange when $\le$ `lowStockThreshold(reorder_level)`, and `N in stock`). Items are prioritized by restocking urgency: stock owed first (highest owed first), then 0 stock, then low stock (most depleted first), then normal stock. While browsing without a search term, the dropdown separates items into "Needs Restocking" and "All Products" section headers. Product names in the dropdown, the search input, and the create-option row consistently follow the store's casing settings via `useUppercaseDisplayClass()`.

- **Category pickers read the `categories` table, never `suggestions.ts`.**
  `components/ui/category-combobox.tsx` is the one picker for *choosing* a
  category (Add/Edit Product, and the receive flow's inline fix-up). It
  queries `getCategoryList()` (`lib/db/queries/categories.ts` — the canonical
  one; the near-duplicate `getCategoriesList()` in `queries/products.ts` was
  deleted, along with `queryKeys.categories.all`, so there is only
  `queryKeys.categories.list()` now) and shows a pinned `Create "{typed}"`
  row, which is what keeps it open-ended: both save paths
  (`use-save-product-mutation.ts`, `use-product-quick-edit-mutation.ts`)
  create a missing category by name. `FORM_SUGGESTIONS.categories`
  (`lib/constants/suggestions.ts`) is only ever allowed in a category
  *creation* field (`settings/store/category-form-dialog.tsx`), never as
  options in a picker — a fresh install shows an empty list plus the create
  row rather than pharmacy reference data a construction-materials store
  will never use.
  It is deliberately an **in-DOM absolutely positioned** dropdown, not a
  `createPortal` one like `components/ui/searchable-input.tsx`: every caller
  sits inside a Radix dialog, and that dialog's `react-remove-scroll` lock
  blocks wheel/touch scrolling over a portaled sibling of the dialog
  content, so a portaled option list could not be scrolled at all. Don't
  "simplify" it back to `SearchableInput` inside a dialog.
- **Scroll affordances** (`components/ui/scroll-fade.tsx`,
  `components/ui/scroll-to-top-button.tsx`). `ScrollFade` (top/bottom) and
  `HorizontalScrollFade` (left/right) are the house cue for a clipped
  scroll region; the horizontal one exists specifically for the
  `.touch-hide-scrollbar` metric/card strips, which have no scrollbar on
  touch screens to give the game away (mouse users still get one). `ScrollToTopButton` takes the *same* ref the list's
  `useVirtualizer` holds and portals a fixed button measured off that
  element's bounding rect (the lists sit inside cards with their own
  overflow/transform contexts, which would clip or re-anchor an absolute
  child). All three no-op safely where `ResizeObserver` is missing (jsdom).
  Tab rails (`components/ui/tabs.tsx` and the `TabsList`-based status
  filters) deliberately get no fade — the active-tab indicator is already
  their orientation cue.
  The always-visible scrollbar block in `app/globals.css` now colours the
  thumb with `color-mix(in srgb, var(--primary) …%, transparent)` rather
  than a neutral grey, so every theme variant and both light/dark modes
  follow from the one token; don't hardcode a per-theme hex there.
- **`FilterPill`** (`components/ui/filter-pill.tsx`): a "Label: value"
  dropdown that replaces a long row of one-per-value quick-filter chips.
  Used for Category/Inventory filters on the product catalog and the audit
  ledger's category picker. Prefer this over adding another chip row when a
  filter has more than ~4-5 possible values.
- **`ResponsiveTabLabel`** (`components/ui/responsive-tab-label.tsx`):
  `<span className="md:hidden">{short}</span>` / `<span className="hidden
  md:inline">{long}</span>`: the house pattern for abbreviating table
  headers/labels on small screens instead of letting them force horizontal
  scroll.
- **Click-to-expand a truncated list item**: keep the `line-clamp-*` on the
  row and add a detail modal beside it — never widen the row or drop the
  clamp. The row's click handler sets a nullable `target` state and the
  `ResponsiveModal`-based `<Entity>DetailModal` renders from it
  (`components/stock-batch/stock-movement-detail-modal.tsx` is the reference;
  `components/dashboard/notification-detail-modal.tsx`, reached by clicking a
  clamped broadcast in the notification bell, is the smallest example). When
  the row lives inside a `DropdownMenu` or `Drawer`, the modal is rendered as
  a **sibling of that menu, not a child of it**, and the click closes the menu
  before opening the modal — two dismissable layers mounted at once is what
  leaves `document.body.style.pointerEvents` stuck (the same failure
  `ResponsiveModal`'s `mounted` gate exists to avoid). `NotificationBell`
  falls back to the detail modal only when a notification has no other action
  (no `link`, not an online order), so it never displaces existing navigation.
- **Notification Bell Redesign (Humanized labels, clear unread demarcation):**
  Notifications shown to store users must NEVER expose developer snake_case strings
  (e.g. `TILL_RELINK_CODE_ISSUED`, `RECEIVE_PO`) or database action templates (e.g.
  `Action: RECEIVE_PO on purchase_orders`). `formatNotificationTitle` and
  `formatNotificationDescription` in `components/dashboard/format-notification.ts`
  enforce human Title Case and friendly natural sentences. Each item renders with
  demarcating dividers, distinct unread styling (soft tint, bolder title, and blue
  indicator dot vs. muted read styling), soft-colored category avatar icons,
  contextual badge pills (e.g. "Payables", "Enterprise", "Pro", "Security", "Inventory"),
  and an unread count badge + "Mark all as read" button in the header.
- **No raw `<table>` elements, ever.** Every data table in the app is
  div-based with ARIA roles standing in for real `<table>` semantics
  (`role="table"` / `"rowgroup"` / `"row"` / `"columnheader"` / `"cell"`),
  laid out with CSS Grid (a single `grid-cols-[...]` template string shared
  between the header row and every body row (never repeat per-column
  widths in each row separately, that's exactly how header/body columns
  drift out of alignment). See `components/stock-batch/supplier-table.tsx`
  for the reference implementation, or `components/activity-log/activity-log-page.tsx`
  for one with a sticky first column and row click/keyboard handling.
  `components/ui/table.tsx` (the shadcn `<table>`-based primitive) exists
  but is intentionally unused, don't reach for it.
  `components/settings/roles-permissions/permission-matrix.tsx` was migrated
  to this pattern on 2026-09-28 (it had been missed by the earlier sweep);
  because its column count is the group count and so isn't knowable at build
  time, its shared template lives in one `gridStyle` object spread onto the
  header row and every body row instead of a Tailwind `grid-cols-[...]`
  class — the rule is "one template, one place", not "must be a class".
  `components/stock-batch/stock-audits.tsx`'s off-screen printable sheet
  followed on the same day, and is the one documented **layout** exception:
  it is div-based with the same ARIA roles, but laid out with `display:
  table*` utilities (`table` / `table-header-group` / `table-row` /
  `table-cell`) instead of CSS Grid, because a browser only repeats a header
  across printed pages when that header box is a `table-header-group`, and
  that sheet routinely runs to several pages. Any other **print-only** sheet
  should copy that shape; on-screen tables stay on grid. No raw `<table>`
  elements remain in the app outside the unused `components/ui/table.tsx`.
- **Dense "ledger" tables** (receive-goods, stock audit): same div/grid/ARIA
  pattern, with a `sticky left-0` item-name column and `overflow-x-auto` on
  the wrapper: the agreed pattern for "QuickBooks/Moniebook-style" dense
  editable grids. Match header and body cell padding exactly (`px-3 py-2`
  convention); a mismatch here is an easy-to-miss bug that makes columns
  look misaligned under their headers.
- **Paginated tables** get a standard footer via `components/ui/table-pagination.tsx`:
  a rows-per-page selector, "Showing X-Y of Z", and "Page A of B" with
  prev/next. Use it for any new paginated table instead of hand-rolling
  pagination controls.
- **`hover:` variant is redefined project-wide** in `app/globals.css` to
  only apply under `(hover: hover) and (pointer: fine)`: this fixes an iOS
  Safari/WebKit double-tap-to-hover bug. Every existing `hover:` utility
  picks this up automatically; don't reintroduce a raw media query for the
  same problem.
- **`--input` CSS variable** is the *border* color for form controls
  (`border-input` on Input/Select/Textarea/Switch), not a background.
  Don't set it to something close to `--card`/`--background` or borders go
  invisible (this exact bug shipped once; see commit `54272f5`).
- **PO number / SKU-style IDs**: `PO-XXXXXXXX` (first 8 chars of the UUID,
  uppercased) is the display convention for order/audit IDs, see
  `formatPONumber` in `components/procurement/purchase-order-table.tsx` for
  the canonical helper; don't reintroduce ad-hoc `id.split("-")[0]` calls.
- **Header day format**: short weekday (`Thu, Aug 13`), not long, see
  `components/dashboard/dashboard-header.tsx`.
- **Right-click row actions** (`components/ui/context-menu.tsx`, the shadcn
  wrapper over `@radix-ui/react-context-menu`, added 2026-09-29): the
  Product Catalog row (`components/products/catalog-row.tsx`) is the first
  and so far only user. Rules that made it work, and that a second row-based
  screen should copy:
  - **Never the only path to an action.** Every item in the catalog's menu
    also exists as a button inside the product details panel
    (`catalog-detail-panel.tsx`'s kebab menu). Right-click is a shortcut
    for people who already know the action exists, not a place to hide one
    — touch devices and keyboard users have no right-click at all.
  - **Reuse the dialog, don't rebuild it.** The row itself owns no dialog
    and no mutation: it calls `onPrintLabel`/`onDeleteProduct`, and
    `catalog-list.tsx` hosts one `BarcodePrintDialog` and one
    `ProductDeleteDialog` for the whole virtualized list. Mounting a pair
    of dialogs per row would have been a dialog per visible row, and the
    delete dialog carries a mutation plus a blockers query each.
  - **Permission gating is disabled-with-a-reason, not hidden** — the
    opposite of the detail panel's kebab menu, which omits the items
    outright. A menu that changes shape per user teaches nothing; a
    disabled row with a `title` naming the missing permission
    ("Print Product Labels" / "Delete Products") does. Same reasoning as
    the roles matrix, see `permission-matrix.tsx`. The keys are the
    existing `print_product_labels` and `delete_products` — the context
    menu introduced no permission key of its own.
  - **`CatalogRow` is `React.memo`'d**, so the two new callbacks are
    `useCallback`-stable in `catalog-list.tsx` for the same reason the
    save handlers are; see the comment on `quickEditProduct` there.
  - Dropped from this pass: a "jump to batches" item. `CatalogDetailPanel`
    drives its tabs with an uncontrolled `<Tabs defaultValue="details">`,
    so there is no existing trigger to reuse — adding one means lifting
    that tab state into a prop, which is a change to the panel, not to the
    catalog row. Do that first if the item is wanted.
  - Tests: `__tests__/catalog-row-context-menu.test.tsx`. Note that
    `CatalogList` tests must stub both dialogs (as they already stub
    `RequestItemDialog`) or they need a `QueryClientProvider`.

- **Scrollbars are native (DEC-017, 2026-12-10).**
  - `app/globals.css` sets one base rule: `* { scrollbar-width: thin;
    scrollbar-color: <muted-foreground at 45%> transparent }`, plus a slim
    `::-webkit-scrollbar` fallback (8px, same colour, round thumb) for
    browsers that ignore the standard properties. No JS scrollbar library,
    no shadcn `ScrollArea`, no custom thumb behaviour. `web/app/globals.css`
    holds the same block; keep the two in step.
  - `.stable-scrollbar` now only reserves the gutter (`scrollbar-gutter:
    stable`) so content doesn't shift; it no longer paints a thick
    `--primary` thumb (the settings sidebar looked wrong with it).
  - Never force-hide a scrollbar. The only exception is `.touch-hide-scrollbar`,
    which hides it under `(pointer: coarse)` only, for horizontal strips
    where swiping is the affordance: `TabsList` (clipped last tab),
    `HorizontalScrollFade` metric strips (edge fades: customers insights,
    dashboard stats and quick actions, expense insights, POS category/product
    rows, daily close and stock batch metrics), snap card strips
    (`bi-key-metrics`, `transaction-metrics`), filter chip rows
    (`product-performance-mobile-list`, customers directory), the status
    filter `TabsList`s, the mobile settings header badge strip, and the two
    web admin tab strips. Mouse and trackpad users always see the native bar.
  - `useArrowKeyScroll(ref)` (`lib/hooks/use-arrow-key-scroll.ts`) makes the
    arrow keys scroll one container the way a browser scrolls a plain page,
    for tabs whose content lives in an `overflow-auto` div rather than the
    document scroller. Call it on the container from the page/tab that owns
    it — it is not a global listener, because arrow keys are already spoken
    for on plenty of screens. Wired to Catalog, Movements and Adjustments
    (the two ledgers gate it on `isDesktop`, since only the desktop branch
    owns the scroller). It stands down for text fields, selects,
    contenteditable, anything matching `ARROW_CONSUMING_SELECTOR`
    (combobox/menu/tablist/grid/slider roles, or an explicit
    `data-arrow-keys="own"`), modified or already-handled keypresses,
    nested scrollers, and — rescanned at most every 200ms — any page that
    has a second visible scroll region, which is what suspends it while a
    detail panel, dropdown or dialog is open. Guards are covered by
    `__tests__/use-arrow-key-scroll.test.tsx`; note jsdom lays nothing out,
    so a test element must state `scrollHeight`/`clientHeight` and
    `getClientRects` itself.

## Testing & verification

- `npm test`: Vitest unit tests. Cover: DB transaction semantics
  (`db-transaction.test.ts`), sync engine behavior
  (`sync-engine.test.ts`), stock audit math (`stock-audit.test.ts`), query-key
  factory shape (`query-keys.test.ts`), and various calculation/parsing
  utilities.
- `npm run test:e2e`: Playwright, full user flows (auth, sales lifecycle,
  procurement, products, dashboard, expenses, customers, assistant). Since a fresh
  browser context starts with an empty IndexedDB, don't rely on network
  interception or the "Setup New Store" flow for initial state — a
  `global.setup.ts` script pre-seeds `idb-keyval` with a dedicated test
  account (`admin@dumosrx.com`, PIN `1234`) and mock data once; test files
  import `test`/`expect` from `e2e/fixtures.ts` (not `@playwright/test`
  directly) to inject that seeded database via `window.restoreDatabase()`
  before navigating. Avoid `page.goto()` for internal navigation (forces a
  full reload, resetting SPA state); click through sidebar links instead.
  New pages should get E2E coverage alongside the existing core set
  (Dashboard, POS, Inventory, Customers, Procurement, Expenses, Reports) so
  the whole app stays covered, not just the area you're adding.
  - **Read this before you believe a Playwright failure: 10 specs fail on
    `main` today.** The suite has drifted behind the UI it drives, nothing in
    CI runs it, and the owner has confirmed the specs were not maintained
    through recent UI work — logged as **A-262** in `docs/KNOWN_BUGS.md` with
    the exact list. So a red run proves nothing on its own: check the same
    spec out at `origin/main` and run it there before concluding your change
    broke it. That is how PR #160's one genuine regression was separated from
    the ten pre-existing ones (an `/Cash Expected/i` locator that went
    ambiguous once a second card was named "Net Cash Expected" — the fix was
    `{ exact: true }` in the spec, not in the app).
  - A run rewrites the tracked fixture `e2e/.auth/test-db.bin`, and
    `next dev` re-injects a `nextjs-agent-rules` block into this file. Both
    are artifacts: `git restore` them, don't commit them.
  - **Screenshots go to `test.info().outputPath(name)`** (under
    `test-results/`, per test), never an absolute path: two specs once wrote
    to a hardcoded `/Users/admin/.gemini/...` folder that exists on one
    machine only.
  - If you add or rename a card, tab or heading, grep `e2e/` for the old
    text. A loose regex locator elsewhere in the suite may now match two
    elements, which Playwright fails on in strict mode.
  - **Port:** `playwright.config.ts` reads `E2E_PORT` (default 3000) for
    both `baseURL` and the `webServer` it starts. `reuseExistingServer` is on
    locally, so when something else already owns :3000 (another session's
    dev server), run `E2E_PORT=3100 npx playwright test …` rather than let the
    suite drive a server built from a different checkout. In a git worktree,
    copy `node_modules` (`cp -cR`, an APFS clone) instead of symlinking it:
    Turbopack refuses a `node_modules` symlink that points outside the root.
  - **Seeding rows instead of clicking them in (`e2e/local-db.ts`):** the
    checked-in fixture predates newer tables (`services`, `sale_services`…),
    so `getMigratedFixture()` boots it once per worker to let the app's own
    migrations run and exports the result. `seedAndLogin()`
    (`e2e/services-pos-ui.ts`) applies `SeedStatement`s to that copy with
    sql.js in Node and writes it to IndexedDB before login; `queryLocalDb()`
    reads the live page DB back through `window.getDatabaseBinary()` for
    stored-row assertions. Role users (`e2e/services-seed.ts`'s
    `roleUsers()`: `admin`, `specialist`, `sales_staff`, `auditor`, PIN 1234)
    have no permission-group row, so they get `fallbackPermissions(role)` —
    the role defaults, same as a device before its first sync. `login(page,
    username)` takes the username; a non-owner's dashboard reads "My Sales
    Today", which it also waits for.
  - **Services POS specs** (`services-catalog-permissions`,
    `services-pos-checkout`, `services-pos-held`,
    `services-pos-sourcing-layout`): catalog gating per role and the
    no-active-store refusal; mixed checkout with no stock movement for the
    service line; split and full service returns reaching `refunded`; held
    service repricing notices; and the cart's "Source outside"/"Spot Sourced"
    labels at 390×844 in light and dark: one line, unclipped, the spot cost
    visible, at least 6px clear of the quantity stepper on either axis, and
    the delete backdrop transparent at rest; "Source outside" absent on an
    in-stock line even at exactly the shelf stock, and offered with "1 short"
    once a backordered line goes one over; the two-line
    name; and "Clear cart" at >= 4.5:1. `e2e/layout-metrics.ts` composites
    translucent backgrounds when it measures contrast (set `E2E_SCREENSHOT_DIR` to keep the
    screenshots; dark is applied by swapping the `<html>` class, which is all
    `ThemeProvider` does). `theme-persistence.spec.ts` pins that a Pro store's
    stored dark theme survives a reload (A-367): `ThemeRestrictor`
    (`license-guard.tsx`) forces light only once the store profile has loaded,
    because until then `useFeatureGate()` reports `"free"` for every store.
- `npm run test:schema`: diffs local SQLite schema against the Laravel
  backend's live MySQL schema. Requires the sibling `../laravel-server` repo
  and a working `php artisan tinker` in it. Two things about it are load
  bearing: `CLIENT_TO_SERVER_TABLE` in `scripts/verify-schema-sync.ts` maps a
  client table onto the server table the sync engine really writes
  (`audit_logs` -> `activity_logs`, mirroring `SyncController`'s
  `getModelForTable()`; MySQL's own unused `audit_logs` table is vestigial),
  so add an entry there whenever `getModelForTable()` gains a mismatched
  pair; and the column parser strips inline `-- ...` comments before
  splitting `SCHEMA_SQL` on commas, because a comment's own commas otherwise
  invent phantom columns and swallow the real column after it. Its pure
  parts (`parseSQLiteSchema`, `serverTableFor`) are exported and covered by
  `__tests__/verify-schema-sync-parsing.test.ts`; the script only
  self-executes when run directly. Remaining warnings today are all
  MySQL-only columns (`deleted_at`, Laravel-side `activity_logs` extras) —
  nothing the client writes is missing server-side.
- **There is no substitute for exercising a change in the actual app** for
  anything touching a live screen. This session's convention has been:
  start the dev server (`npm run dev`, already runs on `:3000` in most
  sessions, check before starting a second one), drive it via the
  claude-in-chrome browser tools, and actually click through the flow
  rather than trusting `tsc`/tests alone for UI-shaped changes. If you edit
  files while the dev server is mid-session and hit a `Rendered more hooks
  than during the previous render` error that traces into Next's *router*
  internals (not your component), that's stale Fast Refresh state after
  adding/removing files. Ask for (or do, if permitted) a dev-server
  restart rather than debugging it as a real bug.
- `npm run lint` (ESLint) and `tsc --noEmit` (no dedicated script currently,
  run `npx tsc --noEmit -p .`) before considering non-trivial changes done.
- These are no longer advisory. `.github/workflows/checks.yml` runs
  `npm ci --legacy-peer-deps`, `npx tsc --noEmit` and `npx vitest run` for
  `client/` and `php artisan test` for `laravel-server/`, and every deploy
  and release workflow calls it as a `needs:` gate — a red check stops the
  deploy, it does not just annotate it. `next.config.mjs` no longer sets
  `typescript.ignoreBuildErrors`, so `next build` type-checks too. Running
  both locally first is still the fast path; CI is the backstop.

### Console noise is suppressed in CI (2026-10-07)

`vitest.setup.ts` wraps `console.log`/`console.warn` to drop lines starting
with a known app prefix (`[Logger]`, `[Sync]`, `[DB]`, `[LicenseGuard]`,
`[API Error]`, `API request failed:`). Gated on `process.env.CI`, so a local
run keeps the output you debug with. The predicate and the wiring both live in
`test-support/console-noise.ts` and are pinned by
`__tests__/console-noise-filter.test.ts`.

**Why, because this is not cosmetic.** Vitest's worker forwards every console
call to the reporter over an rpc, and the worker closes as soon as the last
test finishes. Fire-and-forget async work — `void logCrash(...)`, a sync-engine
catch, a DB retry — can write a line *after* that point, leaving a flush in
flight when the rpc closes:

```
Test Files  391 passed (391)
Tests       2461 passed (2461)
Errors      1 error
EnvironmentTeardownError: [vitest-worker]: Closing rpc while "onUserConsoleLog" was pending
```

Every test passes and the job still exits non-zero, which trains everyone to
ignore a red check. The straggler caught in CI was a mock missing an export,
making the crash path throw and log the caught error with a full stack — the
biggest payload, so the slowest to flush.

**Things that look like fixes and are not:**

- **`silent` / `silent: 'passed-only'`** — reporter-side only. `sendLog()` in
  vitest's worker calls `rpc.onUserConsoleLog()` unconditionally, so the race
  is unchanged. (Vitest 4 already hides passing tests' logs locally, which is
  why this output appears in CI but not on your machine.)
- **The `onConsoleLog` config hook** — also reporter-side. Returning `false`
  suppresses printing, not the send.
- **`dangerouslyIgnoreUnhandledErrors`** — would hide real unhandled errors too.

Only *not writing the line* works, which is what this does. `info` and `error`
are deliberately left alone: five test files assert on them.

**Do not add a prefix to the list to quieten a test you are debugging.** The
list is for lines the app emits from async work no test awaits. A noisy test
you own is a test to fix.

### CI runs the suite once per push (2026-10-07)

`checks.yml` is both a `workflow_call` target (gating `deploy-dev`,
`deploy-client`, `deploy-backend`, `release`) and a `pull_request` workflow. A
push to `dev` with a `dev -> main` PR open therefore triggered it **twice** —
identical work, doubled minutes, and two independent chances for the teardown
flake above to show a red check on a green suite (which is exactly what
happened on PR #137).

All four jobs (`client`, `web`, `server`, `e2e`) carry
`if: github.event_name != 'pull_request' || github.head_ref != 'dev'`. In a
called workflow `github.event_name` is the *caller's* event (`push`), so the
deploy path is unaffected; only the redundant standalone copy skips, and only
for a `dev` head. A PR from any other branch still gets it, since
`deploy-dev.yml` never runs for those.

**`main`'s branch protection requires the prefixed contexts**, which only a
*called* run produces. That is why the standalone copy is the one that gives
way. So on a `dev -> main` PR the four unprefixed `Checks` jobs always show
"skipped" after a second or two; that is expected, and the real results are the
`checks / ...` rows from `Deploy Dev Environment` on the same PR. As of
2026-12-15 the protection list holds only `checks / Server — phpunit` and
`checks / Client — tsc + vitest`; `checks / Web — tsc + vitest` and
`checks / Client — e2e smoke` run but a red one does not block the merge until
they are added in the repo's branch protection settings. It also means a branch that never pushes to `dev` — a hotfix opened
straight against `main` — produces only the unprefixed contexts and cannot
satisfy protection. Fix the protection list, not this file, if that comes up.

### Tests pin the timezone: `TZ=Africa/Lagos`, set in `vitest.config.ts`

Tests that assert 24-hour `HH:mm` output pin the time-format preference in
`beforeEach` with `useTimeFormatPreference.getState().setTimeFormat("24h")`;
the app default is 12-hour. LiveClock seconds and 12/24-hour output are
covered in `__tests__/time-format-preference.test.tsx`.

This app's date handling is deliberately **local-time**, because "local" means
the timezone the till is physically standing in: `parseLocalDateOnly()`
(`lib/utils/date-utils.ts`) builds a `Date` from the components of a bare
`YYYY-MM-DD` so it lands on *local* midnight rather than UTC midnight, and
every month/day/hour bucket in `lib/db/queries/reports.ts` carries SQLite's
`'localtime'` modifier so reports agree with the dashboard and daily close.
Both of those are fixes for real shipped bugs, and the tests covering them
(`__tests__/date-utils.test.ts`, `__tests__/finance-reports.test.ts`) assert
behaviour that only distinguishes the fix from the bug **at a UTC-offset day
or month boundary** — a sale at `2026-01-31T23:30Z` is February in Lagos and
January in UTC.

Those tests were written on WAT machines and silently depended on the runner
being UTC+1. GitHub Actions runs UTC, so its very first run of
`.github/workflows/checks.yml` turned four of them red while every local run
stayed green. `vitest.config.ts` therefore sets `process.env.TZ =
'Africa/Lagos'` at module scope — before Vitest forks its workers, so they
inherit it — which makes the whole suite's pass/fail independent of the
machine running it, for `npm test`, a bare `npx vitest run`, and CI alike.

The rule that follows: **a test asserting local-time behaviour may rely on the
pinned `Africa/Lagos` offset, but must never rely on the host's timezone.**
Don't "fix" such a test by rewriting its expectation to whatever UTC produces
— that just moves the fragility to "green in CI, red on every dev machine".
And don't remove the `TZ` line: SQLite's `'localtime'` and JS's local getters
both read the process timezone, so dropping it silently reintroduces the
split.

Pinning the timezone is not the whole story, though — **a fixture's own date
values must be derived from the local calendar too, never from
`new Date().toISOString()`.** That was `A-121` (fixed 2026-10-01): three
`finance-reports.test.ts` fixtures dated rows with a full UTC ISO instant while
the queries under test bucket by local month, so for the ~1 hour after local
midnight on the 1st of a month (Lagos is UTC+1, so UTC is still on the 30th/
31st) the fixture row landed in the previous month and every assertion built on
it read `undefined`/`0` — a real, reproducible monthly flake with no code change
behind it. The file now carries three helpers for this, and new fixtures should
use them rather than `todayISO()`:

- `firstDayOfMonthLocal()` — bare `YYYY-MM-01` for the local month.
- `todayLocal()` / `todayLocalMonth()` — bare `YYYY-MM-DD` / `YYYY-MM` for the
  local day and month. Use these for bare-date columns like `expenses.date`
  and for any expected month key.
- `todayLocalStartISO()` — local midnight today as the UTC instant it actually
  is, for full-timestamp columns (`sales.transaction_date`,
  `returns.created_at`). Anchoring at local midnight rather than, say, noon UTC
  matters because report queries such as `getAdvancedMonthlySalesData()` cap
  their upper bound at `new Date()`, so a fixture timestamp must be in the past
  as well as on the right local day.

The `describe("fixture dates stay on the local calendar day (A-121)")` block
pins all three with fake timers frozen at the exact boundary instant
(`2026-09-30T23:11Z`), so the regression is caught at any clock position rather
than only in the monthly window where it used to surface.

### Named capture groups need `new RegExp(...)`, not a regex literal

`tsconfig.json` sets `"target": "ES6"`, and TypeScript rejects a regex
*literal* containing a named capture group under that target (`TS1503:
Named capturing groups are only available when targeting 'ES2018' or
later`). The runtime supports them fine — only the literal syntax is
checked. So anywhere a pattern needs named groups (the assistant's
`IntentDefinition.phrases`, whose captures feed `buildArgs`, is the main
case), build it with `new RegExp("...(?<name>...)...")` instead of `/.../`.
Don't raise the compile target to work around this.

### `TOOL_REGISTRY` entries need an explicit cast

`lib/assistant/tools/index.ts` types the registry as `ReadonlyMap<string,
AssistantTool>` — i.e. `AssistantTool<Record<string, unknown>, unknown>` —
because the router only ever has an untyped `args` bag and an opaque
result to hand around. A concrete tool is declared with its own argument
and result types (e.g. `AssistantTool<{ topic: string }, HelpTopic |
null>`), and under `strictFunctionTypes` that is **not** assignable to the
registry's element type: `execute`/`format` are property-style function
types, so their parameters are contravariant and `Record<string, unknown>`
is not assignable to `{ topic: string }`. Registering a tool therefore
goes through an explicit `as unknown as AssistantTool` at the map entry,
which is also where a tool's own signature stays precise for its direct
callers and its tests. Don't "fix" a new tool's registration by widening
its declared argument type to `Record<string, unknown>` — that throws away
the typing inside `execute`/`format` — and don't loosen the registry's
element type to `any`.

### "All tests passed but the run still exited 1"

Vitest fails the whole run when it catches a **process-level** unhandled
rejection or uncaught exception, independently of any assertion. The summary
then reads `Test Files 312 passed / Tests 1708 passed` followed by
`Errors 1 error` and exit code 1, and the offending stack is printed in an
`Unhandled Errors` block **above** the summary — always scroll up to it
before theorising, and note the `This error originated in "<file>"` line,
which names the test file that was running, not necessarily the file at
fault.

These are timing races, so they reproduce on a loaded CI runner and almost
never locally, and the same commit can be green on one trigger and red on
another. Two have happened so far, with different mechanisms:

1. **2026-09-28, after `fe374fe5`** (the `audit_logs` retention prune). The
   prune runs from `sync()`, so `sync-skips-when-offline.test.ts` and
   `sync-blocked-during-impersonation.test.ts` suddenly reached real sql.js,
   whose Emscripten `abort()` escapes *outside* the awaited promise chain —
   the `.catch()` on `pruneSyncedAuditLogs()` in `sync-engine/index.ts`
   cannot catch it. Fixed in `036829f2` by mocking `@/lib/db/retention` in
   those two files rather than trying to catch an uncatchable abort.
2. **2026-09-29.** `ReferenceError: window is not defined` thrown from
   `Timeout._onTimeout` in `node_modules/input-otp`, through React's
   `dispatchSetState` → `resolveUpdatePriority`. `input-otp` schedules three
   `setTimeout`s (0ms / 10ms / 50ms, its `syncTimeouts` helper) per OTP-input
   mount, each ending in a `setState`, and **clears none of them on
   unmount**. A test file that finishes while one is still pending has it
   delivered after Vitest has torn that file's jsdom environment down, so
   React reads a `window` that no longer exists. Nothing to do with promises
   at all, despite the identical symptom. Fixed by
   `__tests__/helpers/input-otp-timers.ts`'s `drainInputOtpSyncTimeouts()`,
   an `afterAll` that waits out the longest of those timers while `window` is
   still alive; called from `pin-entry-lockout-ui.test.tsx` and
   `staff-form-group-dropdown.test.tsx`, the only two files that mount an OTP
   input. **Any new test file that mounts `components/ui/input-otp` (directly
   or via PinEntry / StaffFormFields / ConfirmDialog's PIN step / LockScreen
   / the register step) must call it too.**

The general rule both share: **fix the thing that leaks the async work, at
the file that leaks it.** Do not add a blanket `unhandledRejection` /
`uncaughtException` swallower to `vitest.config.ts` — that detector is
exactly what would catch a real production fire-and-forget rejection, and
silencing it globally trades one flaky check for a whole class of invisible
bugs. A useful sanity check while hunting one of these: reproduce it
deliberately by deleting `globalThis.window` in an `afterAll` and waiting a
few hundred ms, which turns the race into a deterministic failure.

## In-app Assistant (`lib/assistant/`) — start here

`lib/assistant/` is an offline, zero-cost, zero-API-key chat assistant. A
deterministic pipeline — normalize → `matchIntent` → `buildArgs` →
`authorizeToolCall` → `execute` → `format` — resolves a typed question to one
of a fixed set of `AssistantTool`s in `tools/`. Each tool wraps an existing
query function and is gated by the same `hasPermission()` used everywhere
else in the app. The sections that follow document each stage; read this one
first for the decisions that apply to all of them.

- **Plan-gated (Pro/Enterprise), entirely client-side.** The assistant is
  entitled by the `ai_assistant` plan feature, resolved as
  `useFeatureGate().canUseAiAssistant` (fallback `isPro || isEnterprise`,
  matching the `smart_suggestions` split it mirrors). Because the feature
  has **no backend endpoint at all** — it is rule-based routing over
  already-synced local data — there is no middleware or server check that
  could back this up: the client gate is the only enforcement there is, so
  every entry point has to be covered. There are three, and all three are:
  the header launcher (`components/assistant/assistant-launcher.tsx`), the
  account-menu "Ask …" action (`lib/hooks/use-account-actions.ts`), and the
  panel itself, which is rendered through
  `components/assistant/gated-assistant-panel.tsx` in `dashboard-layout.tsx`
  rather than directly. Gating only the launcher would not be enough —
  `useAssistantPanel.getState().open()` is callable from anywhere, so the
  panel must refuse to render on its own.
- **The gate upsells, it does not hide.** The launcher icon stays visible on
  an unentitled plan, switches to a lock, and routes its click through
  `withRestriction(..., { enforceMobileAccess: false })` so clicking it
  raises the standard "Feature Locked" upgrade toast naming the lowest plan
  that carries it. This is the deliberate choice over
  `locked-module-overlay.tsx`: that overlay is built for a whole module's
  page body and is wrong for a single header icon, and silent disappearance
  would read as a bug to existing Free/Starter stores who already had the
  feature. Adding a *new* restricted module should still prefer the overlay.
  Changing the tier split is a Platform Settings toggle per tier
  (`ai_assistant`), not a code change.
- **Why deterministic, not an LLM.** No model download, no bundle-size cost,
  no API key, no network: it works identically offline on Tauri, Android and
  the PWA. `AssistantBrain` (`types.ts`) is the only seam a future LLM brain
  would need — it would reuse `tools/`, `reply-formatters.ts` and
  `permission-gate.ts` unchanged, which is also what
  `docs/FEATURE_ROADMAP_SPEC.md`'s "AI Assistant Module" entry now points at.
- **No persistence, anywhere.** The thread lives only in the
  `useAssistantPanel` Zustand store, in memory. No new SQLite table, no
  `localStorage`, no sync-engine push/pull coverage, so nothing here appears
  in `npm run test:schema`.
- **No audit logging and no crash reporting.** The router writes no
  `audit_logs` row and calls no `logCrash()` — a read-only convenience
  surface that emitted a syncable row per question would be pure sync churn.
- **Everything is read-only.** Nothing under `tools/` calls
  `insert`/`update`/`softDelete`, and a reply's only side effect is a
  `ReplyAction` link the user may choose to follow.
- **The six tools** are `navigate_help`, `product_stock`, `inventory_status`,
  `my_sales_today`, `sales_summary` and `profit_summary`, registered in
  `tools/index.ts`.

**Adding a capability:** add an `AssistantTool` in `tools/`, an
`IntentDefinition` in `intents/`, and register both in `tools/index.ts` and
`intents/index.ts`. Declare the tool's `requiredPermission` rather than
checking permissions inside `execute()` (see the authorization section), give
it at least one `examples` entry (the suggestion chips and the no-match reply
are built from those), and add its permission key's assistant call site to
the comment in `ENFORCED_PERMISSION_KEYS` (`lib/constants/permissions.ts`) in
the same change.

## Assistant intent layer (`lib/assistant/normalize.ts`, `intent-matcher.ts`, `intents/`, `help-catalog.ts`)

`normalizeUtterance()` lowercases, collapses whitespace and strips
punctuation **except `/` and `-`**, which `parseDatePhrase` (`date-phrases.ts`)
still needs to read a typed date. `matchIntent()` then scores every
`IntentDefinition` in `INTENTS`: 3 points per matching `phrases` regex, 1 per
matching `keywords` entry, with a floor of 3 — so a keyword alone never
matches and a single phrase hit always does. A unique top score is a match, a
tie is `ambiguous` (the router renders "Did you mean: …?" from the intents'
`label`s and runs nothing), everything below the floor is `none`.

- **Named capture groups feed `buildArgs`**, and under this repo's ES6 target
  they must be built with `new RegExp("…")` rather than a regex literal — see
  "Named capture groups need `new RegExp(...)`" above.
- **First capture wins, and an unmatched group never overwrites one.**
  `scoreIntent` merges a phrase's `groups` *under* what it already has and
  drops empty values, so ordering an intent's phrases most-specific-first is
  meaningful. Before this, a later broad phrase clobbered a correct capture
  ("how much ibuprofen do we have left" captured `left`).
- **Date defaults live in the intent, not the tool.** Every date-taking
  `buildArgs` runs `parseDatePhrase(utterance, ctx.now)` and falls back to
  `toDateOnly(ctx.now)`, so `execute()` always receives an explicit date. The
  router's reroute note depends on this (it compares `args.date` to today).
- **`parseDatePhrase` understands `today`/`yesterday`/`this month`/`last
  month`, a `from … to …` range, and a literal date as ISO `YYYY-MM-DD` or
  **`DD/MM/YYYY`** — day-first, per the repo-wide date convention in
  `.agents/AGENTS.md` §6. It validates the calendar date (`31/02/2026`
  returns `null`, it does not roll over into March) and returns `null`
  rather than guessing, which is what makes the intent's `ctx.now` fallback
  the single place "no date given" is decided.
- **The phrase/keyword lists are pinned by a table-driven coverage sweep.**
  `__tests__/assistant-utterance-coverage.test.ts` runs 266 realistic
  utterances through the real `matchIntent`/`INTENTS` (no DB, no context
  beyond what `buildArgs` needs) and asserts the exact intent id each one
  resolves to, plus 18 that must stay `none` and a dedicated refund guard.
  It exists because the plan's post-data-tools sweep was skipped once and
  26% of realistic phrasings fell through to `buildNoMatchReply` — widen a
  phrase list and add the utterance here in the same change. A later
  exhaustiveness trace of 220 fresh phrasings measured a 75.5% miss rate
  against the original 65-row table, which is why the table is now this
  large: the canonical phrasings passing says nothing about breadth. The
  table is also the guard against the *other* failure mode: a widened
  phrase that ties with another intent and turns a working question
  permanently `ambiguous`.
- **Negative guards live inside the phrase regex, not in a separate field.**
  Three lists need one, and each exists for a measured tie or false
  positive:
  - `sales_summary`'s dated form is
    `new RegExp("(?<!\\bmy )\\bsales (on|for|today|…)\\b")`. Without the
    lookbehind, "what are my sales today" and "my sales for today" tie
    `my_sales_today`/`sales_summary` and go permanently `ambiguous`. A
    lookbehind in a regex *literal* does compile under this repo's ES6
    target (unlike a named group), but this one is kept in `new RegExp`
    string form to match the validated phrase list it came from.
  - `view_reports`'s main phrase is a negative lookahead on
    `today|yesterday|this month|last month|DD/MM/YYYY|YYYY-MM-DD`, so
    "show me the sales report for today" stays a `sales_summary` data
    question while "where can i see the sales report" stays navigation —
    without it they tie 4/4.
  - `inventory_status`'s expiry phrase excludes
    `subscription|licen[cs]e|plan|trial|password|session|token|card`,
    because a bare `\bexpired\b` answered "my subscription expired" with
    an inventory report.
  If a fourth guard appears, promote them to an explicit
  `excludes?: RegExp[]` on `IntentDefinition` rather than growing the
  strings further.
- **`product_stock` builds its `(?<product>…)` group from a per-word stop
  list** (`STOP_WORDS`/`WORD`/`PRODUCT`/`TAIL` at the top of
  `intents/inventory-intents.ts`). Every word of the captured product must
  be a non-stop-word, not just the first: a first-word-only exclusion let
  `^<product> stock$` swallow "how do i reorder stock", "we good on stock",
  "i need to buy more stock", "count stock" (tied `start_audit`) and "what
  products are out of stock" (beat `inventory_status`). The group is lazy
  and every phrase is anchored with `$` or `TAIL`, which is what keeps
  "do we have panadol in stock" capturing `panadol` rather than
  `panadol in stock`.
- **`stock` must stay out of `inventory_status`'s keywords.** Adding it
  makes "stock level of paracetamol" score 4 for `inventory_status` against
  `product_stock`'s 4 — a tie, so a plain product lookup becomes
  `ambiguous`. Aggregate stock questions are reached by phrases
  (`how much (stock|inventory) (do we have|…)`, `(inventory|stock)
  (situation|check|report|…)`) instead.
- **`NAVIGATION_INTENTS` is derived from `HELP_TOPICS`, not hand-written.**
  `intents/navigation-intents.ts` maps each topic to an intent whose phrases,
  keywords and label are the topic's own, and whose `buildArgs` returns that
  topic's id. A new "how do I…" answer is therefore *one* entry in
  `help-catalog.ts` — adding a matching intent by hand would double-register
  it and make every such question permanently ambiguous.

## Assistant tool authorization (`lib/assistant/permission-gate.ts`)

Every assistant tool call passes through `authorizeToolCall(tool, ctx)`,
which returns `{ ok: true }` or `{ ok: false, reason }`. It is the single
gate: no signed-in `ctx.user` denies everything, a tool with no
`requiredPermission` is open to any signed-in user, and a gated tool is
checked with `hasPermission(user, permissionGroup, requiredPermission,
"any")` — so `requiredPermission` may be an array and any one key suffices,
and `store_owner`/`super_admin` keep the blanket allow `hasPermission`
already gives them everywhere else. Don't reimplement the role/fallback
logic here or gate tools ad hoc inside `execute`; declare
`requiredPermission` on the tool and let the gate do it, so the router can
answer with a `denied` reply instead of running the query.

**The accepted exception: a permission that shapes an answer rather than
gating it.** Three tools read a permission themselves, and both do it to vary
*what is in* an answer they are allowed to give, never to decide whether to
give one:

- `inventoryStatusTool` calls `hasPermission(…, "view_cost_fields")` inside
  its own `execute()` and uses the result only to decide whether the reply
  mentions total stock value; the counts themselves are open to any
  signed-in user. Declaring `view_cost_fields` as the tool's
  `requiredPermission` would instead refuse the whole "what's low on stock"
  question to every cashier, which is the wrong answer.
- `productStockTool` calls `hasPermission(…, "view_stock_quantities")` in
  `execute()`. Without it the reply is "Amoxil: low stock" (the
  `describeStock` word, lowercased) with no number and no reorder level, and
  the result object carries `stock: null` and `reorderLevel: null`, so the
  number never leaves `execute`. Refusing would be wrong: "do we have X" is a
  question a cashier must be able to ask. `inventoryStatusTool` never printed
  a per-item quantity, and since 2026-10-23 its `lowStockItems` carry only
  the product name, so it no longer holds one either.
- `navigateHelpTool` checks the matched `HelpTopic`'s own optional
  `requiredPermission` in `format()`, and on a miss returns the steps-free
  "…you'll need permission from your store owner" reply with **no**
  `ReplyAction`, so the assistant never hands out a deep link into a screen
  the user would only bounce off. It cannot be a tool-level
  `requiredPermission`: one tool answers all fourteen help topics, thirteen
  of which carry a different key each (`switch_account` carries none, and is
  also the one topic with a `null` `href` — it explains a thing you do from
  the account menu, not a screen to link to; the generic `settings` topic
  below is also ungated — it's a navigational landing page, not a privileged
  action).
- **Bare/short topic-name queries need their own anchored phrase, not just a
  verb phrase.** A cashier typing a single word — "customers?", "staff",
  "audit", "procurements?" — was falling through even though a full
  sentence like "how do i add a customer" already matched. Each topic that
  makes sense as a one-word answer gets a `/^word$/`-style anchor (e.g.
  `/^customers?$/`, `/^audits?$/`) in addition to its verb phrases, not a
  keyword — a bare keyword alone (1 point) never crosses the 3-point floor.
  `/^reports?$/` on `view_reports` was the first of these; `settings`,
  `create_purchase_order`, `add_customer`, `add_staff`, `record_expense` and
  `start_audit` followed the same pattern. Skip a bare anchor for a topic
  whose one-word form is genuinely ambiguous with something else (bare
  "sales"/"inventory"/"orders" were deliberately left alone — they'd either
  collide with a data intent or don't have one unambiguous topic to land
  on). There is no generic "Settings" screen topic before this addition;
  `settings` (href `/settings`) is new, added specifically to answer a bare
  `settings?` query — the per-tab topics (`receipt_settings`, `backup_data`,
  `add_staff`'s `/settings/staff`) are unaffected and still win on their own
  more specific phrases.

So there is no second permission system — `hasPermission()` is still the
only check anywhere — just two places it is consulted, with one rule
separating them: **the gate is the only thing that *denies* a call.** When a
tool redacts, it must keep the redacted value out of the result object too
(`inventoryStatusTool` zeroes `stockValue` when the check fails rather than
trusting `format` to skip it).

## Assistant routing pipeline (`lib/assistant/router.ts`)

`answer(utterance, ctx, brain?)` is the single entry point every assistant
turn goes through, and it is deliberately the only place that decides *what*
to say: a brain resolves the utterance to a `BrainOutcome`, the router turns
that outcome into an `AssistantReply`. The default brain is
`intentRouterBrain` (`intent-router-brain.ts`: normalize → `matchIntent`
against `INTENTS` → `buildArgs`); the parameter exists so tests can inject a
stub brain and so a future brain can be swapped in without touching the
reply/authorization/error handling around it.

- **`buildArgs` receives the normalized utterance as its own argument**, not
  smuggled through `captures`. A date-taking intent re-parses the full
  sentence with `parseDatePhrase`; it must not have to cast a magic key out
  of the captures bag.
- **Ambiguous candidates carry `{ tool, label }` only.** Disambiguation
  renders text ("Did you mean: … or …?"), it never runs a tool, so building
  full `ToolCall`s for candidates would be dead weight — and the reply names
  the human-readable `label`, never the internal tool name.
- **Errors never escape.** A throwing `execute()`/`format()` returns
  `buildErrorReply()` and logs via `devLog` only, and `brain.resolve()` is
  wrapped the same way — a `matchIntent`/`buildArgs` throw becomes an error
  reply instead of a rejected promise, so `answer()` never rejects and a UI
  caller can't be left with a floating rejection. Keep that wrap around the
  `resolve()` call only: the no-match/ambiguous/call branching stays outside
  it so a bug in reply construction isn't silently swallowed as a "tool
  error". This path writes no
  `audit_logs` row and calls no `logCrash()`: the assistant is a read-only
  convenience surface, and a crash report that itself becomes a syncable
  row is the exact shape of the A-27 incident above.
- **`REROUTE_ON_DENIAL` (`router-reroutes.ts`) is the one exception to "a
  denied call ends the turn".** It maps a tool name to a narrower fallback
  tool tried when the first is denied and the fallback *is* permitted — the
  cashier case: a sales-shaped question from a user without `view_reports`
  is answered with their own sales rather than refused. It currently holds
  exactly one pair, `sales_summary → my_sales_today`, and is extended as
  further such pairs appear. The reroute is only ever a
  *narrowing*, and it must not silently answer a different question than
  the one asked: if the denied call carried a `date` arg that isn't
  `ctx.now`'s date, the rerouted reply appends an explicit note saying so.
  Keep that note — dropping it turns "you can only see today's, yours" into
  a confidently wrong answer about yesterday.
- **`TOOL_REGISTRY` is imported statically** here and in
  `fallback-replies.ts`. Nothing under `tools/` imports back from
  `router.ts`, so there is no cycle needing a dynamic `import()`.

**Testing gotcha: `store_owner` is not a useful role for a denial test.**
`hasPermission()` blanket-allows `store_owner`/`super_admin` regardless of
the permission group, so a test that expects `authorizeToolCall` to *deny*
must use a non-privileged role (e.g. `sales_staff`) with a
`permissionGroup` that lacks the key. Given a `store_owner` ctx the gate
returns `ok`, the tool runs, and the assertion fails against a perfectly
correct router.

## Assistant data tools (`lib/assistant/tools/inventory-tools.ts`)

A data tool reads the local database through the same query layer the UI
uses — `productStockTool` calls `getProductsWithStock()` and ranks the
catalog with `searchProducts()` from `lib/utils/search.ts` rather than
writing its own `LIKE` query, so the assistant's idea of "which product did
you mean" is the same one the POS search bar has (exact → starts-with →
token → fuzzy fallback, in that order), and a tie is reported as
alternates instead of silently picking one.

`inventoryStatusTool` is the aggregate counterpart: `getStockBatchStats()`
for the low/critical/expiring/expired counts and the valuation, plus
`getLowStockAlerts()` for the (already `LIMIT 5`) named items. The **counts**
are the same ones the dashboard cards show, and since `A-53` both queries now
answer over the **same population** (see "Low-stock card and its list"
below) — but the named list is still capped at five, so it remains a
*sample*, not the whole set, and the reply must not imply otherwise. It says
"Low-stock alerts include: …" rather than the old "Top low-stock items
(of N): …", which could read "2 product(s) low on stock" above five names,
and it drops the list entirely when the count is `0` (naming products under
"0 product(s) low on stock" is the same contradiction the other way round).
That phrasing is kept for the `LIMIT 5` reason alone; the population
divergence it was originally written for is gone. Note
`getStockBatchStats()` returns **a single row object, not an array** — it
already does `result[0]` internally, so destructuring it as `const [stats]`
yields `undefined`. It takes `ctx.expiryWarningDays` so "expiring soon"
means the same window as the store's own setting.

**Testing a data tool: seed the real schema, not the migrated one.**
`__tests__/assistant-inventory-tools.test.ts` is the reference harness — a
throwaway sql.js database running `SCHEMA_SQL`, injected via
`core.__setDatabaseForTesting()`. The trap is that `SCHEMA_SQL`'s
`CREATE TABLE products` / `CREATE TABLE stock_batches` have **no
`store_id` column**: it is one of the columns added at runtime by
`SYNC_COLUMN_MIGRATIONS` (`lib/db/schema-migrations.ts`), and
`__setDatabaseForTesting()` deliberately bypasses that migration pass. An
`INSERT ... (store_id, ...)` against a bare `SCHEMA_SQL` database therefore
throws `table products has no column named store_id`. Either run the
migrations too, or — simpler, and what this test does — call
`core.setActiveStoreId(null)` in `beforeEach` so the query's
`storeId ? " AND p.store_id = ?" : ""` branch drops out, and seed rows
without a store.

The same trap applies to `sales`: `SCHEMA_SQL`'s `CREATE TABLE sales` has no
`store_id` column either, so a sales-tool test seeds rows without one and
calls `core.setActiveStoreId(null)` — see
`__tests__/assistant-sales-tools.test.ts` and the older
`__tests__/get-recent-sales-date-range.test.ts`. Two further column facts
that bite when seeding it: `transaction_number` is `UNIQUE NOT NULL` (every
seeded row needs its own), and the money column is `total_amount`, not
`total`.

## Assistant sales tools (`lib/assistant/tools/sales-tools.ts`)

`mySalesTodayTool` ("my sales today") answers for the signed-in user only:
it passes `ctx.user?.id` and a `{ from, to }` of `toDateOnly(ctx.now)` to
`getRecentSales()`, so the day boundary is the store's local calendar day
and the filtering happens in SQL (the undated form of that query caps at
`LIMIT 100`, which would silently drop a busy cashier's earliest sales —
`get-recent-sales-date-range.test.ts` pins this). The reported total is
**net**: each row goes through `calculateNetSaleAmount(total_amount,
total_refunded)`, `total_refunded` being the `returns` subquery
`getRecentSales()` already computes, so a refunded sale doesn't overstate
the cashier's day.

Its `requiredPermission` is `process_sales` — the permission every user who
can ring a sale already has, and the narrow half of the reroute pair the
router's `REROUTE_ON_DENIAL` exists for: a cashier without `view_reports`
asking a sales-shaped question gets their own numbers rather than a refusal.
`getRecentSales()` also filters by `getActiveStoreId()`, so nothing here
needs its own store scoping.

`salesSummaryTool` ("total sales yesterday") is the store-wide counterpart
and the wide half of that reroute pair: `requiredPermission` is
`view_reports`, and it sums `getSalesTotalsByPaymentMethod(date)` across
payment methods for the total while taking the count from
`getTransactionCountByDate(date)`. Unlike `mySalesTodayTool` it reports
**gross** — both queries aggregate `sales` alone and neither joins
`returns` — so the two tools' numbers for the same day are not directly
comparable, by design: one is a cashier's own net takings, the other the
store's transaction ledger.

**A requested *range* is disclosed, not dropped.** Both of `sales_summary`'s
queries are single-date only, so "total sales from 2026-09-01 to 2026-09-15"
cannot be answered as a range without new queries. `buildArgs` therefore adds
`requestedTo` when `parseDatePhrase` returned a real range (`parsed.to !==
parsed.from`), and `format()` appends "(You asked about a range up to …; this
is just …)". Dropping `parsed.to` silently, as it used to, answered one day of
a fifteen-day question. `profit_summary` takes a genuine `{ from, to }` and
needs none of this — don't assume the two tools handle a range alike.

**The date default lives in the intent, not the tool.** `sales_summary`'s
`buildArgs` runs `parseDatePhrase(utterance, ctx.now)` and falls back to
`toDateOnly(ctx.now)`, so `execute()` always receives an explicit `date`
and never has to invent one. That is also what makes the router's reroute
note correct: it compares `args.date` against today to decide whether to
warn that the rerouted answer is about a different day, which it can only
do because the requested date is always present in the args.

**These two queries filter `transaction_date`, not `created_at`** (which is
what `getRecentSales()` uses). A test seeding `sales` rows for them must set
`transaction_date`, or the queries return zero rows with no error — the
shared `insertSale()` helper in `__tests__/assistant-sales-tools.test.ts`
writes both columns plus `payment_method` for exactly this reason.

## Assistant finance tool (`lib/assistant/tools/finance-tools.ts`)

`profitSummaryTool` ("gross profit today", "net profit last month") reuses
`fetchProfitLossReportData()` — the same query the Report Center's P&L
export runs — and sums its per-month rows into one `{ revenue, cogs,
grossProfit, expenses, netProfit, margin }`. Reusing it is the point: the
assistant's profit figure can then never drift from the exported report's,
including every judgement already baked into that query (revenue excludes
`tax_amount`, refunds and returned COGS are netted out, expenses are
amortized rather than lumped). Its `requiredPermission` is
`view_financial_reports`, the permission the P&L report itself is gated on,
and it is deliberately not part of the router's `REROUTE_ON_DENIAL` pair —
there is no narrower "your own profit" question to fall back to.

**`fetchProfitLossReportData()` expects full ISO instants, not date-only
strings, so the tool widens its args through `toQueryRange()` first.** The
function compares `dateFrom`/`dateTo` directly against `s.transaction_date`
as strings, and `'2026-09-15T12:00:00.000Z' <= '2026-09-15'` is false — a
bare date-only `dateTo` silently excludes every sale on the last day of the
range (and a plain string compare against `expenses.date` misses the first
day's expenses, which is why `getSmoothedExpensesByMonth` wraps both sides
in `date(?, 'localtime')`). Every UI caller already goes through
`toQueryRange()`, which widens a date-only value to that day's **local**
midnight/end-of-day; the tool does the same rather than hand-rolling
bounds. `getSalesTotalsByPaymentMethod()` does this widening internally,
which is why `sales_summary` can pass a bare date and this one cannot —
don't assume the convention is shared across query modules.

**`examples[0]` must be a relative date.** `use-assistant.ts` takes
`examples.slice(0, 1)` for the suggestion chip, so the literal-date example
(`"how much gross profit did we make on 2026-09-01"`, kept second because it
is what pins the typed-date path) would otherwise be a permanent chip asking
about a fixed past day. The relative `"net profit this month"` leads instead.

`margin` is `netProfit / revenue`, guarded to `0` when revenue is `0`, and
is a fraction (the reply multiplies by 100), not the `"Margin %"` string
column the report row carries. Like `sales_summary`, the date default lives
in the intent (`intents/finance-intents.ts`: `parseDatePhrase(utterance,
ctx.now)` falling back to `toDateOnly(ctx.now)` for both ends), so
`execute()` always receives an explicit `from`/`to`.

`__tests__/assistant-finance-tool.test.ts` seeds the sale at local noon via
`toISOString()` precisely so the widening stays pinned — seeding a bare
date-only `transaction_date` (as `finance-reports.test.ts` does) passes
either way and would not catch a regression here.

## Assistant React state (`lib/store/use-assistant-panel.ts`, `lib/hooks/use-assistant.ts`)

The assistant's React surface is split in two on purpose. `useAssistantPanel`
is a plain Zustand store (`{ isOpen, messages, open, close, append, clear }`)
holding only what must survive a component unmounting — the open flag and the
thread — and `useAssistant()` is the hook every UI piece actually calls,
returning `{ messages, isThinking, suggestions, send }`. Keeping the thread in
Zustand rather than in the panel component means closing the panel mid-answer
does not lose the conversation, and a second entry point (a header button, a
command palette) can open it onto the same thread. `isThinking` deliberately
stays component-local `useState`: it belongs to the in-flight `send()` call,
not to the thread.

- **`buildToolContext()` lives here and nowhere else.** It is the only bridge
  between the app's contexts and `ToolContext`, and it reads the *real* shapes:
  `useAuth()` gives `user` and `permissionGroup` (`{ id, permissions } | null`
  — structurally assignable to `ToolContext`'s `{ permissions } | null`, no
  cast needed), and `useStore()` gives `storeProfile.currency`,
  `storeProfile.expiry_warning_days`, and — note — `storeType` as a
  **top-level** field, not nested under `storeProfile`, plus the terminology
  function named **`t`**, not `getTerm`. `expiryWarningDays` falls back to 90
  when the store has not set one, matching the tools' "expiring soon" window.
- **`now` is minted per call, inside `send()`.** Every date-defaulting intent
  resolves "today" from `ctx.now`, so a context built once at mount would make
  an app left open overnight answer yesterday's question. The `suggestions`
  memo builds its own throwaway context for the same reason it can afford to:
  `authorizeToolCall` reads only `user`/`permissionGroup`.
- **Suggestions are permission-filtered, not a static list.** They are one
  example per tool the current user is actually allowed to call, capped at 5 —
  so a cashier is never invited to ask a question that can only be answered
  with a denial. They go through the same `authorizeToolCall()` the router
  uses; don't hand-maintain a parallel list, it would drift from the gate the
  moment a tool's `requiredPermission` changes.
- **`navigate_help` needs a second filter, and it lives in
  `lib/assistant/suggestion-examples.ts`.** That tool has no tool-level
  `requiredPermission` (one tool, thirteen topics, twelve different keys), so
  `authorizeToolCall` always passes it and `examples[0]` —
  `"how do i make a sale"` — used to be offered to every role, including an
  `auditor` with no `process_sales`, who was then refused on tapping it.
  `suggestionExampleFor(tool, ctx)` returns `examples[0]` for every other tool
  and, for `navigate_help`, the example built from the **first `HELP_TOPICS`
  entry the user passes `hasPermission(…, topic.requiredPermission, "any")`
  for** — the same check `navigateHelpTool.format()` already makes. It returns
  `undefined` when no topic qualifies and both callers drop it. Both the
  hook's `suggestions` memo and `fallback-replies.ts`'s `permittedExamples`
  go through it; keep it that way, or the no-match reply and the chips will
  disagree about what a role may ask. `helpTopicExample(topic)` in
  `tools/navigation-tools.ts` is the single derivation of the string, so the
  helper never has to index `examples` positionally.
  Tests: `__tests__/assistant-suggestion-examples.test.ts` and the auditor
  case in `__tests__/use-assistant.test.ts`.
- **The thread is cleared when the identity changes, not on every render.**
  The effect compares `${user?.id}:${activeStoreId}` against a ref seeded to
  `null`, so the first run only records the identity and a genuine
  user-switch or store-switch wipes the thread. Without this, switching
  stores would leave the previous store's figures sitting in the transcript
  looking like answers about the new one.
- **`send()` does not reject on a routing failure.** `answer()` swallows every
  throw from `brain.resolve()` (normalize → `matchIntent` → `buildArgs`) as
  well as from `execute`/`format` into an error reply, so a malformed capture
  surfaces as a message in the thread rather than an unhandled rejection off a
  chat input. `isThinking` is still cleared in a `finally`, which covers the
  remaining ways `send()` could throw (`buildToolContext` on a malformed
  context, `append`).

## Assistant chat UI (`components/assistant/`)

Seven small presentational pieces sit on top of that state:
`assistant-panel.tsx` (the only one wired to global state — it reads
`isOpen`/`close` from `useAssistantPanel` itself and calls `useAssistant()`),
plus `assistant-message-list.tsx`, `assistant-message-bubble.tsx`
(one message, including its reveal animation), `assistant-composer.tsx`,
`assistant-suggestion-chips.tsx`, `assistant-launcher.tsx` and
`assistant-brand.tsx` (the name + BETA tag, see below), all of which
take everything through props. Mounting them is a separate concern — the
panel is designed to be rendered once globally and the launcher wherever an
entry point is wanted.

**Where they are actually mounted.** `<AssistantPanel />` is rendered exactly
once, in `components/dashboard/dashboard-layout.tsx` beside `<FeedbackForm />`
and `<OnlineOrdersModal />`, so it survives route changes and is available on
every dashboard route. There are two entry points into the same thread:
`<AssistantLauncher />` in `dashboard-header.tsx` (beside `NotificationBell`,
in the same rounded-border wrapper), and an "Ask <name> (Beta)" action at the
top of `navActions` in `lib/hooks/use-account-actions.ts`, which reaches every
account surface at once (desktop dropdown, mobile avatar drawer, the bottom
nav's "More" sheet). That action calls `useAssistantPanel.getState().open()`
rather than a hook, because `navActions` is built inside a callback array, and
it calls `onClose()` first so the drawer it was tapped in is not left stacked
under the panel. Unlike the `feedback` entry it is not conditional — it needs
no host-supplied callback.

- **The launcher requires a `TooltipProvider` ancestor.** The real one is
  global, in `app/layout.tsx`. Any test that renders `DashboardHeader` (or the
  launcher) must supply its own or Radix throws ``Tooltip` must be used within
  `TooltipProvider``— see `__tests__/dashboard-header-action-permission.test.tsx`.

- **The panel funnels every send through one guarded `handleSend`.** Both the
  composer and the suggestion chips call it, and it dispatches via
  `Promise.resolve().then(() => send(text)).catch(...)` so a *synchronous*
  throw out of `send()` (the `buildToolContext` path noted above, the one
  failure `answer()` cannot swallow) is caught in the same place as a
  rejection. The composer repeats the same wrapper around its `onSend` prop,
  because that prop is an arbitrary callback and the composer must not be able
  to strand its own input on a throw it did not expect. `onSend` is typed
  `(text: string) => void | Promise<void>` for that reason.
- **The panel is a docked right-hand `Sheet` on desktop and a bottom `Drawer`
  on mobile — not `ResponsiveModal`.** It branches on
  `useResolvedMediaQuery("(min-width: 768px)")` (the same breakpoint
  `ResponsiveModal` uses) and renders nothing until `resolved`, for exactly the
  reason documented on that hook: branching on the uncorrected `false` mounts
  the wrong tree first and races two scroll-lock implementations. A chat
  thread wants to sit beside the page it is about, so the centred dialog was
  replaced; `ResponsiveModal` is untouched and still used everywhere else.
- **The pinned composer is built by hand, because `Sheet` has no `footer`
  prop.** Both branches render the same `body`: a `flex-1 min-h-0` column
  holding the chips + message list, then a `shrink-0` composer. Don't put the
  composer inside the scrollable region — it scrolls away from the user
  mid-conversation. `SheetContent` and `DrawerContent` get `p-0` plus
  `overflow-hidden`, and the sheet re-passes `style.paddingTop/Bottom` as the
  bare `--tauri-top`/`--tauri-bottom` insets: those paddings are *inline* on
  `SheetContent`, so `p-0` alone cannot remove them.
- **Both headers are a `bg-primary` band** (`HEADER_CLASS` on desktop's
  `SheetHeader`, title/description in `text-primary-foreground`/`/80`), with
  `hideClose` on `SheetContent` and an explicit `SheetClose`/`DrawerClose` in
  the band — the built-in close button is `foreground`-coloured and
  disappears against the primary fill.
- **The mobile grab handle lives inside the blue band, not above it.**
  `DrawerContent`'s own handle (`components/ui/drawer.tsx`) renders in the
  plain `bg-background` area *before* whatever children a caller passes, so
  with the panel's full-bleed `bg-primary` header starting right after it,
  the default handle's white backdrop showed as a visible seam — a second,
  paler panel stacked above the blue one. Fixed by passing `hideHandle` to
  `DrawerContent` (an opt-in prop, default off, so the other 8 `Drawer`
  consumers — POS cart, notification bell, user nav, etc. — are unaffected)
  and rendering the panel's own handle (`GRAB_HANDLE_CLASS`,
  `bg-primary-foreground/40`) as the first child of a `HEADER_WRAP_CLASS`
  wrapper that now carries the `bg-primary` fill itself; `DrawerHeader` below
  it is just the flex row (`HEADER_ROW_CLASS`), no background of its own.
  Desktop's `Sheet` needs no handle and is untouched.
- **`ScrollFade`'s two class props are not interchangeable.**
  `containerClassName` is the positioning wrapper and is what must carry
  `flex-1 min-h-0` to participate in the panel's flex column;
  `className` lands on the element that actually scrolls and carries padding.
  Swapping them collapses the message list to zero height inside a flex
  parent.
- **The message list uses `stable-scrollbar`** (native thin scrollbar with a
  reserved gutter). The old hover-only `hover-scrollbar` was removed with
  DEC-017: a scrollbar that appears only on hover hides the affordance from
  mouse users.
- **The message list scrolls itself.** `assistant-message-list.tsx` keeps a
  `bottomRef` sentinel `<div>` after the thinking indicator and
  `scrollIntoView({ behavior: "smooth", block: "end" })`s it on every change
  to `messages.length` or `isThinking`. The panel is full-height on desktop and
  `h-[85vh]` on mobile, so without it the newest reply renders below the fold after ~3 exchanges and
  the user has to scroll to read the answer they just asked for. jsdom
  implements `scrollIntoView` as a no-op, so the test stubs
  `Element.prototype.scrollIntoView` with a spy in `beforeEach` to assert it
  fired.
- **Action buttons close the panel** (`onActionClick` → `close`): a reply's
  action is a navigation, and leaving a modal open over the page it just
  routed to hides the thing the user asked for.
- **Both roles have an avatar, and neither is bespoke.** An assistant bubble
  keeps its `Sparkles`-in-`bg-primary` circle on the *left*; a user bubble
  gets the app's standard initials avatar on the *right* — the same
  `Avatar`/`AvatarFallback` + `border border-border` /
  `bg-primary/10 text-primary text-xs font-semibold` pair
  `components/dashboard/user-nav.tsx` uses for the sidebar/account menu,
  sized `h-7 w-7` to match the assistant circle's `size-7` footprint. Don't
  invent a second avatar treatment here; if that styling changes, change it
  in both places. The user row is `flex items-start justify-end gap-2` so the
  two layouts mirror each other. Both circles carry `aria-hidden="true"` and
  `shrink-0` — the `AvatarFallback`'s initials are ordinary text, not
  decorative markup, so without `aria-hidden` a screen reader announces them
  before every user utterance inside the `aria-live` log; `shrink-0` stops
  the initials avatar (the one flex child otherwise without shrink
  protection) compressing under a long, unbreakable message.
- **The initials are threaded down as a prop, not read from context in the
  bubble.** `assistant-panel.tsx` — the one component wired to global state —
  calls `useAuth()` alongside `useAssistant()` and computes
  `getUserInitials(user?.first_name, user?.last_name)` (from `lib/utils.ts`),
  passing it as `userInitials` through `assistant-message-list.tsx` to
  `assistant-message-bubble.tsx`. `useAssistant()` reads `useAuth()` too but
  deliberately does not re-export `user`: its contract is the conversation,
  not the signed-in identity. `getUserInitials` already returns `"U"` for
  missing/empty names and a single letter when only one part is known, so no
  extra guarding is needed at the call site.

**The word-by-word reveal is presentational only — the full text is in the DOM
from the first frame.** `assistant-message-bubble.tsx` animates a newly
appended *assistant* message in at 45ms per step, capped at a 1.5s total
budget (`MAX_REVEAL_MS`) by revealing `ceil(words / 33)` words per tick, so a
long reply speeds up instead of dragging. While a message is still revealing,
its paragraph holds one span per word, toggled between `opacity-0` and
`opacity-100` (`data-revealed`); the concatenated text of those spans is the
**complete** reply from the first frame, so nothing is ever missing from the
DOM. Once the reveal finishes — and for any message that never animates — the
paragraph is a single plain text node.

- **There must only ever be ONE element in the bubble whose text is the full
  reply.** An earlier version layered two: an `absolute inset-0 opacity-0
  select-none` span with the complete text plus an `aria-hidden` span of
  per-word spans. That broke `e2e/assistant.spec.ts` twice over — Playwright
  located the `opacity-0` copy and `toBeVisible()` failed (opacity 0 is not
  visible to Playwright, `select-none`/`pointer-events-none` notwithstanding),
  and both spans matched the same text, which is a **strict-mode violation**.
  Strict-mode violations are *not* retried away by `expect`'s timeout, so even a
  duplicate that exists for only the ~1.5s reveal window fails the test
  immediately. Do not reintroduce a hidden full-text layer.
- **The animated paragraph collapses back to a plain text node at
  `fullyRevealed`** (`layered && !fullyRevealed` picks the animated branch).
  The two branches render identical text with identical styling, so the swap is
  visually seamless; the cost is that the `aria-live` region sees a
  remove+insert of the same string and a screen reader may repeat the reply.
  That trade is deliberate: the settled DOM has to be plain text for anything
  that queries by text (Playwright, Testing Library) to behave.
- **Do not switch this to growing the visible text content per tick.** The list
  is `role="log" aria-live="polite"`: incremental text mutation makes a screen
  reader announce every partial fragment. The invariant is: complete text in
  the DOM immediately, reveal is visual only.
- Splitting on `/(\s+)/` and wrapping only the non-whitespace segments is what
  keeps `whitespace-pre-wrap` newlines intact. Note that while a message is
  revealing, Testing Library's `getByText(fullString)` matches **nothing** — its
  default matcher reads an element's *direct* text nodes, and the paragraph's
  are only the whitespace between word spans. Assert on
  `element.textContent`/`[data-revealed]` for the in-flight state, and on
  `getByText` only after the reveal has finished.
- Only messages that were absent on the list's first render animate, tracked in
  a `preexistingIds` ref, so reopening the panel doesn't replay the thread.
  User messages never animate, and `prefers-reduced-motion: reduce` reveals
  instantly (guarded for jsdom, which has no reliable `matchMedia`). The check
  itself lives in `lib/prefers-reduced-motion.ts` — one helper shared by the
  reveal and by the thinking indicator, so the two can't drift. Any new motion
  in this panel goes through it (or through a CSS
  `@media (prefers-reduced-motion: reduce)` override, as the launcher does).
- **`actions` render only once the text has fully revealed**, so a link can't be
  clicked out from under a reply that is still arriving.

**Branding: the assistant has a name, and it lives in exactly one place.**
`components/assistant/assistant-brand.tsx` exports `ASSISTANT_NAME`
(currently `"Dumo"`) and `AssistantBetaTag`. Every user-visible mention of the
assistant reads that constant — the panel/drawer title, the launcher's tooltip,
and the `navActions` entry in `lib/hooks/use-account-actions.ts` (which imports
the constant rather than repeating the string, so a rename is one edit). The
feature is still labelled **Beta**: `AssistantBetaTag` is a compact pill
(`text-[10px] uppercase tracking-wide rounded-full`) with two tones —
`onPrimary` for the primary-filled panel header, `onSurface` for a normal
background like the tooltip. The nav-menu row is too tight for a chip, so it
inlines "(Beta)" in its label instead.

- **The visible name and the `aria-label`s are deliberately different strings.**
  `assistant-launcher.tsx` keeps `aria-label="Open assistant"` and
  `assistant-composer.tsx` keeps `aria-label="Ask the assistant"`; these are the
  stable accessibility identifiers `e2e/assistant.spec.ts` and
  `__tests__/assistant-panel.test.tsx` locate by exact match. Rebrand the
  visible text freely; renaming those two labels means updating both test files,
  so don't do it incidentally.

**The launcher is deliberately loud.** `assistant-launcher.tsx` is a default
(primary) `Button` carrying `animate-assistant-sheen` plus
`bg-gradient-to-br from-primary via-primary/60 to-primary` — a gradient built
only from `--primary` so it survives every theme preset in `globals.css`
(note `--accent` *equals* `--primary` in the light theme, so a
`from-primary to-accent` gradient would render as a flat fill there). The
`animate-assistant-sheen` utility in `globals.css` oversizes the gradient to
220% and slides `background-position` on a 6s loop, and a
`@media (prefers-reduced-motion: reduce)` block next to it sets
`animation: none` — the CSS carries the reduced-motion opt-out, so no JS check
is needed for this one. The `Sparkles` icon stays `text-primary-foreground`,
which is the contrast pair for every shade the gradient passes through.

**Visual language** (`.agents/AGENTS.md` §6, semantic tokens only — no hex):
`bg-primary` header band; user bubbles `bg-primary`/`text-primary-foreground`,
assistant bubbles `bg-muted` with a `border-border` and a small
`bg-primary` `Sparkles` avatar (same icon as the launcher); suggestion chips
and reply actions are `rounded-full` `border-primary/40 text-primary`
outline buttons; the composer is a rounded `Input` plus a circular
`size="icon"` `SendHorizontal` submit button (`aria-label="Send"`); the
thinking state is three `animate-bounce` dots (staggered `animationDelay`,
`role="status"` `aria-label="Thinking"`), falling back to a static "Thinking…"
label under `prefers-reduced-motion: reduce`. The `role`/`aria-label` pair is
identical in both branches, so the indicator is found the same way either way.
Glassmorphism lives on `SheetContent`/`DrawerContent`
(`bg-background/95 backdrop-blur-sm`) and the composer bar — `Sheet` ships
plain `bg-background`, so it has to be added here.
Avoid `hover:border-primary/40` anywhere in this panel: `globals.css`
deliberately neutralises that exact class on hover; the chips use a static
`border-primary/40` with `hover:bg-primary/10` instead.

- Tests: `__tests__/assistant-panel.test.tsx` (wiring) and
  `__tests__/assistant-message-reveal.test.tsx` (reveal, with fake timers and
  `[data-revealed="false"]` as the stable hook). The panel test flattens
  `@/components/ui/sheet` to plain divs and mocks
  `@/hooks/use-media-query` to a resolved desktop match — the repo's standing
  pattern for modal-hosted behaviour, since the real components are Radix plus
  a media query jsdom has no `matchMedia` for. It also mocks `next/link`, and
  because the action links now wait for the reveal, it asserts them with
  `findByRole` rather than `getByRole`. There is no
  `@testing-library/jest-dom` in this repo, so assertions are plain
  (`toBeTruthy()`, `getAttribute("href")`), not
  `toBeInTheDocument()`/`toHaveAttribute()`.
- E2E: `e2e/assistant.spec.ts` covers the wired-up panel end to end (launcher →
  composer → reply → action link navigation). It needed no changes for the
  sidepanel redesign: `Sheet` is the same Radix Dialog primitive, so
  `getByRole('dialog')` still resolves at the Desktop Chrome viewport, and the
  reveal only animates per-word `opacity` inside one paragraph, which Playwright
  still resolves as a single visible element (and it auto-waits for the action
  link that appears after the reveal). **Run this spec after any change to the
  reveal's DOM** — the unit tests cannot see Playwright's visibility or
  strict-mode rules, which is exactly how the two-layer regression shipped.
  Scope every assertion to
  `page.getByRole('dialog')` rather than the whole page: the user's own message
  bubble echoes the question verbatim, so a bare `getByText(/low on stock/)`
  matches both bubbles and trips Playwright strict mode. For the same reason
  assert on text unique to the reply (`/Make a sale: Open POS/`,
  `/product\(s\) low on stock/`), not on the help topic's title — that title is
  also the action button's label.

## Non-JSON 2xx responses (`lib/api/base-client.ts`)

`parseJsonResponse()` reads the body as **text once** and `JSON.parse`s the
string, rather than calling `response.json()`. That is deliberate and the
history is worth knowing, because the obvious implementation was tried twice:

- A-171's first draft promised a body excerpt via `response.clone()`, which
  always threw `Body has already been consumed` because `.json()` had taken it.
  Reading text first is what makes an excerpt possible at all.
- A-206 then showed that naming the endpoint, status and content-type is not
  enough. Three different faults produce a non-parsing 2xx on this shared host
  and the report could not tell them apart: a body truncated mid-stream, a
  valid body with PHP output appended, and an HTML error page served as 200.

So the error now carries the body's **length**, its **first and last 120
characters** (JSON-stringified, so whitespace and the truncation point are
visible), and the **failure's own `name`**. That last field is the useful one:
a `SyntaxError` is a real parse failure of a body that arrived, while a
`TypeError` means the body stream was cut after the headers — a network drop or
a proxy idle timeout, not a server bug. Those two call for opposite
investigations and nothing else distinguishes them.

A body that cannot even be read as text still produces the same error, with
`body unreadable` in place of the excerpt, so the handler can never throw out
of itself and lose the endpoint. A response object with no `text()` at all
falls back to `.json()` and forfeits the excerpt: a real `fetch` Response
always has `text()`, but plenty of tests hand this client a hand-rolled
`{ ok, status, json }` object, and a diagnostic improvement is not worth
breaking every one of them over.

A cut stream (`TypeError` from the body read, so `body unreadable`) also sets
`bodyUnreadable: true` on the thrown error. A `SyntaxError` from a body that
did arrive never sets it. Only the sync pull reads the flag:
`fetchPullPage()` (`lib/db/sync-engine/pull-page-fetch.ts`) retries the same
page twice more (500 ms, then 1.5 s), then once with `page_limit: 100` after 3 s,
and rethrows the last error unchanged, so the final failure carries the same
text and reaches Sentry through `pull.ts`'s `logCrash` exactly as before. Each
failed attempt still goes to `/logs/client-error` from `request()`. Push and
every other endpoint are not retried: re-sending a write whose response was cut
could apply it twice. See `docs/SYNC_PULL_PAGINATION.md`, "Cut response bodies".
The generic `withNetworkRetry()` (`lib/api/retry-on-network-error.ts`) is not
used here because it retries every status-less error, `SyntaxError` included,
and has no smaller-page step.

`isChunkLoadError()` (`lib/utils/chunk-error.ts`) excludes V8's
`… is not valid JSON` wording for exactly this reason — a failing API response
must not be mistaken for a stale chunk and trigger a reload loop.

## Running things

```
npm run dev              # Next dev server, 0.0.0.0:3000
npm run tauri dev        # (if configured) desktop app against the dev server
npm run build             # production Next build
npm run release           # scripts/release.ts: version bump + release flow
```

## Online storefront orders (`components/pos/online-orders-modal.tsx`)

Orders placed on the public storefront (`web/app/s/[store_slug]/`) are
fetched from the API, never synced into local SQLite — there is no
`online_orders` table in `lib/db/schema.ts`. Fulfilling one is what turns it
into local data.

**Server-first fulfilment (2026-12-23, online-order design R1; reverses the
old "local first, don't re-invert" rule, decision D-4).** Fulfilling needs a
live connection and a server claim; it is never done locally and queued
(DEC-026). Flow (`lib/hooks/use-online-order-fulfilment.ts`):

1. **Claim** (`POST …/claim`): the server locks the order for this user and
   till and returns a `claim_token`, a fixed `fulfilment_sale_id`, a 5-minute
   lease and the 30-minute hold end. Server times are shifted onto the local
   clock with `server_time` (`toLocalClaim`). The dialog renews every 60 s
   while the tab is visible and someone touched the till in the last 5
   minutes; a renew with no answer disables Confirm and says when the hold
   ends. Close, sign-out, unmount and `pagehide` release with `keepalive`
   (never queued).
2. **Plan** (`lib/online-orders/sale-plan.ts`, `planOnlineOrderSale`): reads
   only, and returns every row the sale will write with its id and
   `created_at` (the snapshot). It reuses the POS writer through
   `planSaleItemStock()` with a shared `SaleStockPlanContext`, so a later line
   sees earlier lines' planned deductions and the batch they last touched, as
   the sequential writer would. POS checkout still calls the combined
   `recordSaleItemStock()`, which is now plan-then-`applySaleRows()`; the
   equivalence test is `online-order-sale-plan.test.ts`. Ties on
   `updated_at` in the old "most recent batch" fallback were arbitrary; the
   plan resolves them to the batch last touched.
3. **Complete** (`lib/online-orders/fulfilment.ts`, `completeAndApply`): the
   attempt is saved in `localStorage["dumosrx.onlineOrderClaim.{storeId}"]`
   first, then sent with the token. Only a 200 writes: `applySalePlan()`
   inserts the server's copy of the snapshot verbatim in one `transaction()`
   (no price, cost, tax, FEFO or setting is read). A 4xx forgets the attempt
   and wrote nothing. No answer or a 5xx is "result unknown": nothing is
   written and the same token is retried (`resolvePendingComplete`) before
   this till claims anything else, and on every poll.
4. **Recovery**: `resumeOwnFulfilments()` (run from the layout poll) finishes
   this till's own confirmed fulfilments that have no local sale, via
   `POST …/resume`. Managers recover another till's orphan with
   `recoverOrphanedSale()`: sync first (`pullBeforeCount`), then
   `POST …/recover`, then apply; a snapshot naming a batch this till does not
   have refuses with `SnapshotRecordsMissingError` and writes nothing.
   Identical ids make any second copy a resent insert on the server.

**Alerts and access.** `useOnlineOrderAlerts()` (mounted in
`DashboardLayout`) polls `GET /app/online-orders?status=pending` every 60 s,
plus focus and reconnect, for the active store when the till is cloud-linked,
online, the storefront is on and the user holds `process_sales`. It toasts
(15 s, View) and chimes once per new order per till, using
`localStorage["dumosrx.seenOnlineOrderIds.{storeId}"]`; the first run seeds
silently except orders under 10 minutes old. The chime goes through
`playNotificationChime()` (see "Notification chime" below). Badges: the POS header Online Orders button
beside Held Sales, the sidebar POS item and the bottom-nav POS button, all
from the same query (`50+` when `has_more`, muted offline). The count is the
server's `pending` state; dismissing a notification changes nothing. Deep
link: `/pos?panel=online-orders&order={id}`; the bell opens the order, or asks
to switch store when the notification names another store.

**List states.** `useOnlineOrdersList()` keys by store
(`queryKeys.onlineOrders.list(storeId)`), refetches on open, sends
`X-Store-Id` and the till headers (`syncHeaders`) on every online-order call,
and the modal shows offline, loading, error and empty as different states;
"No online orders found" only follows a successful empty answer. Cards show
who holds a live claim ("Ada is handling this on Front till."), Take over for
`manage_online_store`, Cancel for `void_refund_sales` (server-enforced), and
"Sale not recorded" with Recover (managers) or "Ask a manager" for an
orphaned fulfilment.

**Blocked duplicate sales.** The server refuses a second `ONL-` sale and its
children at push with reason `online_order_duplicate`, which this bundle
treats as terminal. `PhantomSaleBanner` (POS) lists this till's refused
duplicates that still exist locally; the owner or a `void_refund_sales`
holder removes one with `repairPhantomSale()`: the server verifies it first,
then one local transaction soft-deletes the sale and its children (batch
quantities rebuild from movements), drops their queue entries and the
quantity-only batch updates the deletes produced, rewinds the
`stock_batches` pull window and reports back.

`GET /app/online-orders` is bounded to 50 newest-first with `has_more`; a
deeper history needs a real paginated view.

**Booked services (2026-11-17).** A storefront order can carry service lines.
The server returns them in `service_items` (each with `service.name`), never in
`items`, so a bundle older than this change only ever sees product lines; see
`laravel-server/AGENTS.md`, "Storefront service bookings". The modal lists them
under the products with a "Booking" badge, the stock check ignores them, and
fulfilment writes one `sale_services` row per line (name and price snapshotted
from the order) in the same snapshot and local transaction as the sale, with
no stock movement (`online-order-sale-plan.test.ts`). An older till that
fulfils a mixed order records the sale at the order's full total but without
the service lines.

## Individual device tracking (IMEI and serial, 2026-12-23, Phase 1 foundation)

Design: `docs/superpowers/specs/2026-12-22-individual-device-tracking-design.md`.
`products.unit_tracking` (`'imei'` / `'serial'` / null, set under Stock in
the product form, never for restaurants or add-ons, and only offered in
electronics, general and other stores (`DEVICE_TRACKING_STORE_TYPES`), in any store
where `useSupportsDeviceTracking()` is true, or on a product that already has it, so
a pharmacy never sees IMEI or Serial; the "Sell phones and gadgets by IMEI or serial"
Did-you-know tip carries the same `storeTypes` list) turns a product into
devices. Each device is an `inventory_units` row (synced, store-scoped, rank
2 in the push order); `store_id`, `product_id` and `stock_batch_id` never
change. Registering writes no movement. Every exit or re-entry is a ±1
`stock_movements` row carrying `inventory_unit_id`, so a device's state is
derived (`lib/db/queries/inventory-units-state.ts`): `on_hand = (deleted ? 0
: 1) + Σ movements`, the last exit movement names why it left, a device named
as another's `source_unit_id` is superseded. `identity_status` is written by
the server (the till only writes NULL on register or identifier edit);
verified means `'verified'`, synced and not queued, or a transfer
continuation of a verified device with the same identifiers. Unconfirmed
means the product has a `needs_attribution` count movement in the store:
such a device sells by scan only.

- **Register** (`inventory-units-register.ts`): normalised identifiers
  (`lib/units/identifier-normalise.ts`, mirrored on the server), Luhn as a
  warning the user confirms, blocked when live on this till, capped at the
  batch's unregistered capacity. Product details show a Devices section with
  Register devices (scan, paste, dual-SIM pairing).
- **Sell** (`inventory-sale-units.ts`): a cart line carries `unit_picks`
  (`{id, pickedBy}`); `recordSaleItemStock({ units })` skips FEFO and writes
  one `'sale'` −1 per device at its batch cost, re-checking each device in the
  same transaction. `writeSaleTransaction` refuses a unit-tracked line without
  one pick per unit (`UnitRequiredError`), except spot-sourced lines. Adding a
  tracked product opens `DevicePickerDialog`; a POS scan that matches no
  barcode is looked up as an IMEI or serial (`use-pos-device-scan.ts`).
  Device lines can't change quantity by +/-.
- **Transfer** (`stock-transfer-units.ts`): `transferStock({ unitIds })` is
  required for tracked products; one `transfer_out` per device, and the
  destination gets a continuing row (`source_unit_id`, same identifiers,
  `registered_via = 'transfer'`). `createDestProduct` copies `unit_tracking`.
- **Returns** (`inventory-units-returns.ts`): `'return'` +1 per device, plus
  `'adjustment'` −1 `Damage: …` for faulty ones, only for devices on that sale.
- **Counts and attribution** (`inventory-units-attribution.ts`): a cycle-count
  shortfall on a tracked product is written with `status =
  'needs_attribution'`; `attributeShortfall()` ticks the missing devices as
  `unit_attribution` pairs (+1 no unit, −1 unit; the batch nets to zero) and
  marks the source `attributed`. `reassignSale()` moves a sold-twice exit to
  the device that really left. `unit_attribution` is in
  `HIDDEN_MOVEMENT_TYPES`.
- **Online orders**: the fulfil dialog asks for each tracked line's devices
  (`OnlineOrderDevicePicks`); a fast keystroke burst counts as a scan, a typed
  number needs a manager other than the packer to confirm with their PIN. The
  plan carries the device movements and `device_picks` (identifiers as
  committed); recovery refuses with `SnapshotDevicesMissingError` when a
  device hasn't reached this till.
- **Units needing attention** (`DeviceAttentionPanel`, product details, for
  `adjust_stock_counts`): "Which devices are missing?" for an open count
  shortfall, and Reassign for a device recorded as sold twice.
- **Identify and sell** (`inventory-units-identify.ts`): the device picker's
  "New device?" field registers the number as `'pos'` on the oldest batch with
  unregistered capacity and adds it as a pending line. `PendingDeviceStrip`
  polls the device every 2 s, triggers one sync, and after 20 s (or offline)
  offers Retry and Remove line, with Hold sale through the normal Hold button.
  Only Pay waits: `guardPendingDevices` gates the checkout, and the writer
  refuses a pending device anyway.
- **Registration branch check** (`lib/units/branch-lookup.ts`): online, each
  number is looked up at the business's other branches with a 2 s timeout
  (`GET /app/inventory-units/lookup`); a live match blocks with "Transfer it
  instead". Offline or slow, the check is skipped and the dialog says so.
- **Receipts and reprints**: cart lines carry each pick's `label`; sale lines
  get `device_identifiers` and `devices` from `attachDeviceIdentifiers()`
  (`sale-line-devices.ts`, a separate query so a missing table never breaks a
  receipt), and the receipt prints them under the line.
- **Returns**: a device line in the return dialog shows `ReturnDeviceTicksRow`;
  ticks set the quantity, "Faulty" sets the discard, and the mutation calls
  `recordUnitReturns()`. Without ticks, `returnSaleLineDevices()` still returns
  a whole line.
- **Inventory > Find IMEI / serial** (`components/devices/`): shown only
  when `useSupportsDeviceTracking()` (`lib/hooks/use-supports-device-tracking.ts`)
  is true: never for restaurants, always for `electronics`, and for any other
  store type once the active store has a live `products.unit_tracking` row
  (so a beauty store with no tracked products never sees it, and a pharmacy
  tracking serial-numbered devices still does). Any new device-tools entry
  point must use the same hook. Find (offline, with the device timeline across the transfer
  chain) and Conflicts (online, `GET /app/inventory-units/conflicts`): fix
  the number or remove the registration (synced, `edit_batch_details`, only
  for a device here; removal refuses a device with movements), "Different
  devices" for serials (`adjust_stock_counts`, note required), and "Record an
  IMEI exception" for the owner only, with a PIN and a 20-character reason.
- **Settings > Stock alerts > Device alerts** sets `stores.device_alert_emails`
  (Owner / Owner and managers / Off).
- **Online device holds** (Phase 2): every change to the fulfil dialog's
  device picks is sent to `claim/allocate` first and kept only if the server
  accepts it (`allocate` in `use-online-order-fulfilment.ts`); offline it is
  refused without a request. The POS reads the last poll's
  `allocated_unit_ids` (`lib/online-orders/reservations.ts`, straight from the
  query cache) and refuses those devices in scans and the picker with "Being
  packed for online order #… by … on …". That is display data up to 60 s old
  and absent offline, so an offline till can still sell a held device; the
  server raises a reservation incident, shown in Inventory > Find IMEI /
  serial > Conflicts with a Close action for managers.
- The count done screen lists tracked products that came up short, linking to
  each product's Devices panel (`audit-device-shortfalls.tsx`).
- Device writers use `atomically()` (`lib/db/atomically.ts`), which joins an
  open transaction instead of queueing behind it.

## Publishing products to the online storefront

`products.show_online` defaults **on** since storefront Phase 1 (2026-11-02);
it used to default off, which left a newly enabled online store empty. Every
client creation path now writes the field explicitly rather than leaning on
the column default, because `schema.ts`'s `DEFAULT 1` only reaches **new
installs** (SQLite cannot change an existing column's default) and `insert()`
pushes only the keys it was given, so an omitted field would land as `0`
locally on an old install and `1` on the server:

- the add-product form (`emptyProductForm()` → `showOnline: true`);
- the importer — a new row uses `row.showOnline ?? true`; a matched row still
  leaves the field alone when the column is absent or blank;
- `createDestProduct()` (stock transfer into a store that has never carried
  the product) writes `show_online: 1`.

- **Controlled substance interlock (PG-21):** Marking a product as a Controlled
  Substance (`isControlled = true`) automatically sets `showOnline: false` via
  `applyProductFormChange()` (`client/components/products/add-product-form-state.ts`).
  Controlled items are also blocked at the server API layer from being listed or purchased.

`lib/demo/loader.ts` is the one path that still omits it, so demo products
follow the column default locally and the server's `true` once pulled.

**Known limit, server side:** tills older than this release send an explicit
`show_online: 0` on every product they create (their form defaulted to
`false`), and the server cannot tell that from an owner deliberately hiding
the product, so new products from an old till stay hidden. No shim exists for
it; the condition for dropping this note is that clients older than this
release stop reporting in. Existing hidden products are switched on once by
`php artisan products:backfill-show-online` (see `laravel-server/AGENTS.md`,
"Products are shown online by default", including why it does not bump
`_version`).

Three ways to change it, in increasing bulk:

1. The per-product switch in `add-product-dialog.tsx`.
2. The **CSV/XLSX importer** (`lib/utils/product-import-export.ts` and
   `lib/product-import/`): see `## Product import (lib/product-import/)` below.
   The exporter emits `Yes`/`No` under "Show in Online Store", the same
   spelling the importer reads, so export → edit → re-import is itself a bulk
   path.
3. The **"Online" dropdown** on the catalog toolbar
   (`components/products/bulk-show-online-action.tsx`), which follows that
   toolbar's existing convention of acting on the **currently-filtered set**
   ("what's on screen", same as Export) and falls back to the whole store when
   no filter is active. Hidden unless `storeProfile.online_store_enabled`.
   `setProductsShowOnline()` skips rows already in the target state so it
   doesn't queue a no-op sync push per product.

There is no row-checkbox bulk-selection pattern in the products table and

## Product import (lib/product-import/)

- **Shared identity matcher (`product-identity.ts`)**: used for both the
  existing store catalog (`loadProductIndex()`) and products planned earlier
  in the same file, in two passes (Pass 1: rows with category or strength; Pass 2:
  rows with both null) so grouping is order-independent. Barcode is checked
  first, then normalised name with compatible category and strength (null acts as
  wildcard; different non-blank categories or strengths mean different products).
  `nearKey` surfaces similar existing products as suggestions without
  auto-merging.
- **Planner & decision table (`import-plan.ts`)**:
  - Matched products overwrite `selling_price`, `reorder_level`,
    `max_stock_level` ("Max Stock" column, whole numbers only; blank keeps the
    stored value; a maximum below the restock point is refused: `mapRowWithIssues`
    leaves it blank with a cell issue when the same row has both, and
    `resolveGroupFields` keeps the restock point at or below the maximum across
    group rows and stored values: a maximum below the effective restock point
    is left out before conflicts are resolved, a restock point above the stored
    or imported maximum is left out, and each drop adds a preview notice) and `show_online` only when they differ, and fill `category_id`, `barcode`, and
    `strength` only when NULL/empty (never rewriting `name`). No-change matches
    emit zero `update()` calls and zero `_sync_queue` rows (re-import is
    idempotent). Stock is untouched unless `updateStockForMatched` is on, which
    recounts to the sum of the group's quantities via `submitStockAudit`.
  - New products create one batch per distinct `batchKey` with `quantity > 0`.
    Repeated rows sharing the same `batchKey` merge and sum their quantities.
    `stock_batches` are inserted holding their `quantity` (with
    `skipBatchSync: true` on the initial `stock_movements` insert) so
    `syncBatchQuantityForMovement` writes no extra `UPDATE` or audit row
    (at most 6 `_sync_queue` rows per single-batch new product).
- **Batch naming (`assignBatchNumbers()`)**: ordered by expiry ascending (blank
  expiry last), then first sheet row. Generated batches take `Opening Stock`,
  `Opening Stock 2`, `Opening Stock 3`, ... per product (case-insensitive against
  any mapped lot numbers). `po-line-intelligence.ts` excludes legacy
  `Opening Stock` / `Opening Stock <digits>` placeholders and batches with
  `reference_type = 'import'` purchase movements from supplier price quotes
  (accepting the collision if a manufacturer lot is literally named
  `Opening Stock 2027`).
- **Spreadsheet contract (`product-import-export.ts`, `row-mapping.ts`, `spreadsheet-io.ts`)**:
  - `ParsedSpreadsheet` carries `sheetRows: number[]` parallel to `rows`
    (Excel row `r` for XLSX, record index + 2 for CSV) so skipped blank rows
    never shift reported row numbers.
  - Accepted fields include `Batch / Lot Number` (`batch_number`: `batch`,
    `batch no`, `batch number`, `batch no.`, `lot`, `lot no`, `lot number`,
    `batch / lot`, `lot / batch`), `Size / Strength` (`strength`),
    `Shelf / Location` (`location`: `shelf`, `location`, `shelf / location`,
    `location / shelf`, `shelf location`, `storage location`, `shelf no`,
    `shelf number`, `bin`, `bin location`, `aisle`, `rack`), and
    `Expiry Date` (`expiry_date`).
  - `mapRowWithIssues()` leaves invalid cells blank and records `CellIssue`
    entries: non-integer/negative quantities, unreadable expiries, unrecognised
    `show_online` values, scientific-notation barcodes (`/^\d(\.\d+)?e\+\d+$/i`),
    lot numbers >100 chars, and shelf/location values >255 chars.
- **Traceability & Undo (`product-import-runs.ts`, `import-history-dialog.tsx`)**:
  - Every `applyImportPlan()` generates a `runId` (`correlation_id` on all
    written rows, `stock_movements.reference_id = runId`) and logs one
    `PRODUCT_IMPORT_RUN` summary audit row with the file's SHA-256.
  - `undoImportRun()` (gated on `manage_products` + `delete_products`, once per
    run) reverses only untouched imported batches (no movements other than the
    run's own import movement) via compensating `import_undo` adjustments and
    soft-deletes, and soft-deletes newly created products only when all their
    batches are removed and no sales/POs/prescriptions reference them. Field
    updates, recounts, categories, and suppliers are never reversed.
  - Undo refuses to run while `navigator.onLine` is false or `getSyncQueueCount()`
    is non-zero (checked after the already-undone check), because a sale another
    till has not yet pushed is invisible locally and its batch would look
    untouched. The undo AlertDialog also tells the user to sync every other
    device first; that part cannot be enforced from one till. Compensating
    movements use `PRODUCT_IMPORT_UNDO_REFERENCE_TYPE` (`"import_undo"`) from
    `lib/constants/stock-adjustments.ts`.
- **Accepted two-device limitation**: importing the same file on two devices
  before either syncs creates distinct product UUIDs on each device and
  duplicates in the cloud. Mitigations: stale-sync warning (>15 min) and file
  fingerprint warning once synced; remedy is import undo.
none was invented for this; the filtered-set convention already existed. The
spreadsheet reader/writer plumbing lives in `lib/utils/spreadsheet-io.ts` and
is re-exported from `product-import-export.ts` (that file was over the
350-line limit); import either path, they're the same symbols.

Changing `show_online`, `selling_price`, `name` or `is_active` server-side
dirties the owning store's storefront and schedules a full static rebuild
(~15 minutes at best) — see `laravel-server/AGENTS.md`. The UI copy says as
much, so don't promise instant updates anywhere.

## Storefront plan entitlements in the till (2026-11-24)

- **Source.** `useFeatureGate().storefrontEntitlements`, from the computed
  `storefront_entitlements` map the server adds to the cached `subscription_plans`
  config, keyed by the store's tier (`resolveStorefrontEntitlements()`,
  `lib/utils/storefront-entitlements.ts`). No `store_url` means
  `LOCKED_STOREFRONT`; a server older than the map means the old unrestricted
  storefront, which is what that server enforces. The server is the authority
  for everything (laravel-server/AGENTS.md, "Storefront plan entitlements"); the
  till only locks, hides and explains.
- **`canUseEcommerce` reads `store_url`** (with `ecommerce` as an alt key for an
  old saved config). Bundles before this change read `ecommerce` first with an
  Enterprise-only default, so a Pro owner on an old bundle still sees the
  upgrade message on the List on online store switch until the till updates (A-429).
- **Online Storefront card.** A plan without `storefront_enabled` sees an
  upgrade prompt instead of the address (naming Starter too once the plan map
  gives Starter a storefront, `useFeatureGate().starterHasStorefront`). An
  `on_demand` plan (Enterprise) gets `StorefrontRebuildButton` ("Publish
  changes now", `POST /app/storefront/rebuild`, online only, server
  rate-limited).
- **Starter opt-in (2026-11-27).** When the plan map marks the plan
  `owner_opt_in_required`, the address panel is wrapped in
  `StorefrontOptInGate` (`storefront-opt-in.tsx`), the only place the card
  reads `useStorefrontSettings`, so Pro/Enterprise make no extra request. While
  the settings say `opt_in_required && !opted_in` it shows what Starter
  includes and "Turn on my online store" (`useOptInStorefront`, `POST
  /app/storefront/opt-in`, then invalidates the settings query); a refusal
  toasts the server's message. A failed load falls through to the address
  panel, which the server's own gate makes harmless.
- **Plan features panel.** `StorefrontPlanFeatures` badges each locked feature
  with the lowest plan that has it, from the plan map's `pro` entry
  (`PlanBadge`, `EnterpriseBadge` is the Enterprise wrapper): Starter sees
  "More styles", "Up to 300 products online" and transfer payments as Pro, the
  rest as Enterprise. Without a map entry for Pro (old server) every lock reads
  Enterprise, which is the Pro view unchanged.
- **Payment Methods.** `OnlinePaymentsSection` (Paystack onboarding) renders only
  with `checkout_paystack`; otherwise a note with an Enterprise badge.
- **Listing cap.** `useOnlineListingCap()` counts this store's listed products
  locally (`countListedProducts()`, `queryKeys.products.onlineListedCount`) and
  applies only with a `max_online_products` and `online_store_enabled = 1`. The
  add/edit product dialog refuses to turn List on online store on for a product not
  already listed once the count reaches the cap (toast with
  `overCapMessage()`), and a new product starts unlisted at the cap. The bulk
  action (Product actions > "Online store visibility" > "List all products on
  online store" / "Remove all products from online store",
  `bulk-show-online-actions.tsx`) always covers every product of the active
  store, never the catalog filter. Before confirming it runs
  `previewBulkListing()` (`{ toList, controlled, listed }`, counting only rows
  that would change) and recomputes the cap from that fresh `listed` count; a
  full cap toasts `overCapMessage()` with no dialog. The dialog
  (`lib/utils/bulk-online-listing.ts`) names the count, the plan's cap and how
  many will actually be listed, and the controlled substances that will be
  skipped; Remove names the listed count. `setProductsShowOnline(showOnline,
  maxToList)` returns `{ changed, skippedCap, skippedControlled }`, never lists
  an `is_controlled` product, and Remove also clears a controlled product left
  listed by old data; the toast reports listed and skipped counts with each
  reason. Wording uses "list"/"remove", never "offline" (that word means the
  app's offline mode). `OnlineListingCapBanner` on the
  Products page shows when the cap is reached or exceeded. The server enforces
  the same cap on push and versions the row back if a device gets past this.
  For an `owner_opt_in_required` plan the cap applies only once the settings
  say `opted_in` (one `GET /app/storefront-settings`, only on that plan), as
  the server does. Messages name the plan and the next one up
  (`capPlanNames()`: Starter to Pro, Pro to Enterprise; `tier` on the cap
  state).
- Coverage: `storefront-entitlements.test.ts`, `online-listing-count.test.ts`,
  `add-product-listing-cap.test.tsx`, `online-listing-cap-banner.test.tsx`,
  `storefront-plan-gates.test.tsx`, `storefront-appearance.test.tsx`,
  `storefront-starter-plan.test.tsx`.

## Online Payments settings panel (`components/settings/store/online-payments-section.tsx`)

Lets a store owner connect a Paystack subaccount so the storefront's `paystack`
checkout option (`web/`) becomes available — country select, bank select
(populated from `GET /store/payment-banks`), account number, an inline
"resolve" confirmation step, then `POST /store/payment-account`. Wired into
the Payment Methods settings panel alongside the existing
`PaymentAccountsCard`.

Two states, one component: a store whose pulled `storeProfile` already has a
`paystack_subaccount_code` gets the read-only **connected** view (bank code +
`****last4`, "contact support to change your bank details"), never the
onboarding form again — changing banks is deliberately a support path, and the
server 409s a second `POST /store/payment-account` anyway. The last-4 and bank
code are synced down for exactly this display.

**"We can't verify this" is not the same as "this account number is wrong."**
`POST /store/payment-account/resolve` returns `verifiable` alongside
`account_name`: `false` means Paystack has no resolver for that country at all
(Kenya/South Africa/Rwanda/Côte d'Ivoire) and is the **only** case where the
"I have double-checked these details" override may be offered — the server
refuses `confirmed_unverifiable` for a verifiable country (Nigeria/Ghana),
where a null `account_name` means the details are simply wrong. Never infer
either from a hardcoded country list in this app; the server reports it per
request.

**Never write `paystack_subaccount_code`/`paystack_subaccount_country`/
`paystack_bank_code`/`paystack_account_number_last4`/`paystack_fee_dirty_at`
locally as if this client owns them.** These five `stores` columns exist in
the local schema only so pull sync's dynamic column list doesn't break on an
unknown column (the same reason `storefront_dirty_at`/`store_slug_changed_at`
are mirrored — see `laravel-server/AGENTS.md`'s model `boot()` hooks
section). The subaccount is created **server-side** by
`PaystackSubaccountService::createSubaccount()`, which is the only source of
truth for whether a store has one; this panel's job is to call the
`/store/payment-*` endpoints and then rely on the next pull sync to bring the
real values down, not to write a locally-guessed subaccount code/masked
number into local SQLite and hope it matches. Treat this exactly like the
"server-only bookkeeping column" convention documented in
`laravel-server/AGENTS.md` — writing one of these fields via `insert()`/
`update()` from this client is a bug, not a shortcut.

### Stored instants are real ISO instants; legacy zone-less values read as UTC (A-333, 2026-10-24)

Write an instant with `new Date().toISOString()` (`2026-10-24T20:17:00.000Z`),
never `.slice(0, 19).replace("T", " ")`. That form (`2026-10-24 20:17:00`) is
what MySQL `DATETIME` wants, and the push already produces it:
`normalizeDatetimeFields()` in `sync-engine/push-queue-prep.ts` rewrites every
ISO-shaped string just before it is sent. Storing it locally, as purchase
receipts did, drops the zone, and `new Date("2026-10-24 20:17:00")` then reads
it as local time, one hour early in Lagos.

Rows already stored that way, here and on the server, are not backfilled.
`toUtcInstant()` in `lib/utils/date-utils.ts` turns a zone-less
`YYYY-MM-DD HH:mm:ss` into its UTC instant and leaves anything else alone; it is
applied where a movement's date enters a view (`mapMovement`,
`adjustment-derivations.ts`, the movement details dialog). Remove it once no
device still holds a zone-less `created_at` or `movement_date`, which the
`LEGACY_PRODUCT_IMPORT_REASON` precedent handles the same way. `formatDateSafe`
is deliberately not changed, so other callers keep parsing exactly as before.

## Current focus / recent work (update this section as work continues)

Most recent work (2026-09-29, latest) shipped the **in-app assistant**
(`lib/assistant/`, `components/assistant/`, `lib/store/use-assistant-panel.ts`,
`lib/hooks/use-assistant.ts`): an offline, deterministic intent router — no
LLM, no API key, no network — answering thirteen procedural "how do I…"
topics and six read-only data questions from the same local query functions
the UI uses. Read the "In-app Assistant" section above and the Assistant
sections following it before touching any of it; the two decisions most
likely to be undone by accident are that **no permission check belongs
inside a tool's `execute()` except to redact part of an allowed answer**, and
that **the assistant persists and logs nothing** (no table, no sync
coverage, no `audit_logs`/`logCrash()` rows). `docs/FEATURE_ROADMAP_SPEC.md`'s
"AI Assistant Module" entry is still live — but only as a *future* LLM phase
that would slot in behind the existing `AssistantBrain` interface, not as a
replacement for what shipped.

Work just before that (2026-09-29) **re-investigated all twelve
catalog-only keys** left by the 2026-09-28 category-by-category pass, on the
premise that some had been dismissed too quickly. Two had: `run_daily_close`
is now wired to the Daily Close banner's backup/sync buttons (which were a
real data-export leak open to cashiers), and `print_product_labels` to a new
"Print Labels" item in the catalog detail panel's overflow menu, which
finally makes the long-finished barcode dialog reachable. The other nine were
confirmed dead and **removed from the catalog** outright.

Two of those nine came straight back the same day, by a different route:
`delete_products` and `delete_suppliers`. The removal finding was correct —
there really was no delete anywhere — but the owner's call was that this is
a **product gap, not a catalog-cleanup item**, so the features were built
(`deleteProduct()` / `deleteSupplier()`, a confirmation dialog each, gated
menu/action-row triggers) and both keys returned with their enforcement in
the same commit. Read their entries in the Inventory & Stock block for the
**deactivate-vs-delete** design: products get a hard guard (stock on hand,
open purchase order) because they have no deactivate state worth the blast
radius of adding one; suppliers get a debt guard plus a signpost to the
Inactive toggle they already have. The same day's other fix retired the dead
`/inventory/batches` route, which now redirects to the Catalog tab.

46 of the catalog's 47 keys now have a real call site; only `view_dashboard`
is catalog-only, and deliberately so. Read the Enforced permissions section —
especially "The category-by-category pass is complete", "Removed from the
catalog (2026-09-29)" and "The dead `/inventory/batches` route" — before
touching a permission key or re-adding a removed one.

Most recent work (2026-09-28, later) worked through a live client's
("Cynthia", construction-materials store) feedback list — see the
Category-picker, Receiving-cost-scale, Enforced-permissions and
Reports-on-screen-view sections above for the durable rules each item
produced. Deliberately skipped, with reasons: the `TabsList` status-filter
rails got no horizontal fade (their active-tab indicator is the cue, same
call as `components/ui/tabs.tsx`); three virtualized lists
(`pos-virtualized-product-grid.tsx`, `transaction-list.tsx`,
`audit-ledger-step.tsx`) got no scroll-to-top button because their scroll
element is owned by a parent/prop rather than the list itself; POS
Transaction History got no cashier filter (scope creep, Report Center now
covers the need); and `purchase_order_items.unit_cost` is still not
rewritten on receipt (see the receiving section for why).


Most recent work (later on 2026-09-23, ~20:35-23:07 — see `git log` for
full detail) was a second, evening bug-fix/small-feature batch working
directly through a store owner's live testing notes, then a full
`/code-review high` pass against the whole batch's diff:

- **Cashier dashboard metrics fixed properly**: the "Today's Sales" card
  was showing store-wide revenue to cashiers even though a separate "My
  Sales Today" card already existed right next to it — replaced with "My
  Transactions Today" (a count, scoped to the cashier). Both cashier-
  scoped cards were then found (by the same review pass) to be built on
  `getRecentSales(user?.id)` called **undated** — `LIMIT 100`, filtered
  for "today" client-side afterward — so a cashier ringing more than 100
  sales in one day had the earliest same-day ones silently dropped by the
  `LIMIT` before the "is today" filter ever ran. Fixed by using
  `getRecentSales`'s existing (previously unused by this hook)
  `dateRange` param, which filters in SQL and raises the cap to 500 — see
  `lib/hooks/use-my-today-sales.ts`.
- **Reseller vs. store-markup sales split**: the "Reseller sale" POS cart
  toggle was being used for two different business things — an actual
  reseller/agent sale (commission owed) and a store staff member simply
  pricing above normal for their own reasons (no commission, the code's
  own long-standing comment called this "the reseller toggle used purely
  as a price-override mechanism"). These now branch at the point of sale:
  new `sales.markup_type` (`'reseller' | 'store'`, default `'reseller'`
  so nothing about existing rows changes), a required choice before
  checkout when the reseller toggle is on
  (`validatePaymentReadiness` in `lib/hooks/use-pos-payment-helpers.ts`
  blocks otherwise), and a store-markup sale is **pre-settled at
  checkout** (no commission computed, `reseller_commission_redeemed`/
  `claim_type`/`redeemed_at`/`by` all set immediately) instead of sitting
  pending until someone remembers to click "Store Claims Markup" later.
  Distinct badges everywhere a reseller badge already showed (violet
  Handshake "Reseller" vs. blue Tag "Store Markup" — POS transaction
  list, dashboard Recent Activity), plus its own Transaction History
  filter, so an owner can audit every staff-applied markup separately
  from genuine reseller business. Gated behind the new `canUseMarkupSales`
  tier-AND-toggle combined gate — see the Licensing/tiers bullet above.
- **Cross-store transfer requests, now admin-controllable**: a new
  `stores.staff_can_request_transfers` toggle (default off, Settings →
  Multiple Stores) decides whether non-admin staff (specialist,
  `sales_staff`) can use the POS header's "Request stock from another
  store" button added in the earlier same-day batch — admin-tier roles
  (`checkIsAdmin`) can always request one regardless. The combined
  role+setting check is `checkCanRequestStockTransfer()`
  (`lib/context/auth-context.tsx`), extracted as a pure function so it's
  unit-testable independent of the plan-tier/store-count checks
  `pos-layout-header.tsx` also applies.
- **Cancellable stock-audit PDF export**: the PDF render already runs off
  the main thread in a Web Worker, so the app wasn't actually frozen at
  "Rendering PDF... (60%)" — but the full-viewport `LoadingOverlay` gave
  no way out, so a large audit read as an unrecoverable hang. Added an
  opt-in `onCancel` to `LoadingOverlay` and threaded an `AbortSignal`
  through `generateReportPdfBlob` (`lib/utils/report-pdf.tsx`) so
  cancelling actually terminates the worker.
- **Stale-chunk auto-recovery** and the **RSC-payload-served-as-a-page
  PWA bug**: see their own sections above.
- **Review-driven fixes worth internalizing as patterns**, beyond what's
  already covered above: (1) a `useEffect` resetting `isResellerSale`/
  `markupType` when `canUseMarkupSales` flips false mid-session — without
  it, a cart that already had the flag persisted true would lose the
  entire row (including its own reset control) while checkout stayed
  blocked, no way out short of discarding the cart; (2) the "Enable
  Markup Sales" settings switch had no plan-tier gate despite a comment
  elsewhere claiming it did — always grep for the actual usage a comment
  describes, don't trust it; (3) **the exact same "new client-synced
  column, no Laravel migration" failure class from the earlier same-day
  batch (see below) recurred immediately** for `sales.markup_type` and
  the two new `stores.*` toggles — see `laravel-server/AGENTS.md`, this
  is now a proven-recurring gotcha, not a one-off.
- **Verification**: full client (`vitest`, 778 tests) and server
  (`php artisan test`, 278 tests) suites green throughout; the server-side
  migration fix was verified by actually running the full migration chain
  against a throwaway sqlite db and checking the resulting columns/defaults,
  not just reviewing the migration file.

Before that, earlier the same day (2026-09-23, see `git log` for full
detail) was a large,
mostly-independent bug-fix/small-feature batch, largely driven by "what's
still annoying a cashier or a store owner" feedback. Notable pieces beyond
what's already covered above:

- **Cashier UX/permission sweep**: last-bought-price column on the
  Catalog (sourced from the most recently received, non-`ADJ-%` stock
  batch — see `getProductsWithDetails()`), customer deletion (soft
  delete, blocked while the customer has an outstanding balance),
  "remove from this device" on login-picker tiles (local-only, doesn't
  touch the account), Expenses surfaced to cashiers, and the profit-hiding
  sweep described in the Cashier visibility section above.
- **Reseller sales merged into Recent Transactions**: the old standalone
  admin-only "Reseller Commission" tab/panel (shipped 2026-09-16/17) is
  **gone** — reseller sales now show inline in
  `pos-transaction-history.tsx` with a badge + a "Sale Type" filter, and
  the redeem/store-claim actions live directly in
  `TransactionDetailsDialog` (visible to admins and the cashier who made
  the sale). If you find a stale reference
  to `reseller-commission-panel.tsx`, it's dead documentation.
- **Cross-store stock transfer**: a cashier can now request stock from
  another store directly from POS (`pos-layout-header.tsx`, gated on
  `checkCanProcessSales` + multi-store access) — it takes effect
  immediately (pull-only: the destination is locked to their own active
  store, they can't push stock out to an arbitrary one), flagged
  `stock_movements.status = "needs_review"` for the owner to check
  afterward (see the "Needs Review" badge in `stock-movement-*-row.tsx`).
- **Stock audit export**: split the single ambiguous "Print" action
  (PDF-then-`window.open`, which neither printed nor downloaded cleanly)
  into real Print (native dialog via `printNode()` against a hidden
  printable table), Download PDF, and new Export CSV/Excel.
- **Receipt logo position**: per-store "above"/"beside" toggle
  (`stores.receipt_logo_position`), Settings → Receipt.
- **PO fixes**: "Amount Paid" hidden entirely (not just disabled) when
  "Fully Paid" is selected, its submitted value taken directly from the
  order total rather than a possibly-stale field on both create and edit;
  the edit page's `totalAmount` now derives from `getLineTotal()`
  (`item.subtotal` only updates on cost edits, not quantity ones — a
  "Fully Paid" order with an edited quantity was persisting a mismatched
  `amount_paid`).
- **PWA offline precaching** and **audit-log correlation grouping**: see
  their own sections above.
- **Cross-repo lesson, hit live in production**: added a client column
  without its matching Laravel migration + `$fillable` entry breaks sync
  for every device touching that column, permanently, until fixed —
  happened twice in this session alone (`activity_logs.correlation_id`,
  and a years-old pre-existing case, `stock_movements.movement_type`
  being a MySQL `ENUM` that never actually matched the client's values).
  See `laravel-server/AGENTS.md`'s sync-engine section for the fuller
  writeup — read it before adding any new synced column.

Before that, the **Procurement revamp**: replacing one-at-a-time PO item
entry with the Moniebook-inspired bulk ledger table, and splitting
Standard vs. Immediate PO types. The design doc and plan for it are no longer in the repo; the decisions
are summarized in Domain model essentials above. Key pieces, beyond
what's already covered above:

- `getActiveProductsForPO()` (`lib/db/queries/procurement.ts`) returns the
  most recent purchase cost (`last_bought_price`, ignoring adjustment batches)
  with fallback to average cost plus `stock_quantity` and `reorder_level`. This
  aligns procurement with industry-standard replacement cost, avoiding ₦0
  defaults on out-of-stock items and fractional kobo averages.
- **Zero-price warning before receiving:** `POImmediateConfirmDialog` (`po-immediate-confirm-dialog.tsx`) and `ReceivePOPanel` (`receive-po-panel.tsx`) inspect line items before receipt and warn prominently if any product is being received with ₦0 cost price (`getZeroCostLineItems`) or ₦0 selling price (`getZeroSellingPriceLineItems`, read from the product's catalog price). Prevents accidental zero-cost receipts that distort inventory valuation and margins, giving the user an explicit "Go Back & Edit Prices" choice or an amber/destructive "Receive with ₦0 Price" / "Proceed Anyway" override.
- `components/procurement/po-sell-price-cell.tsx`: the product's selling
  price, read-only, with a pencil to the product form and a margin cue.
  It replaced `po-review-price-popover.tsx` (removed 2026-11-18), which let
  an order rewrite the catalog price.
- Retired/deleted: `po-review-price-popover.tsx`, `notify-selling-price-updates.ts`,
  `po-add-item-form.tsx`, `po-line-items-list.tsx`,
  `po-order-form-fields.tsx`, `po-summary-pane.tsx` — all superseded by the
  components named in the Domain model bullet above. If you find a stale
  reference to any of these, it's dead documentation, not a hint they still
  exist.

Before that, work focused on the **Inventory** area:

- Purchase order / receiving tables: refactored for readability, fixed
  input-border visibility, made the receive-goods ledger responsive
  (shortened headers on mobile, aligned padding, full-width inputs).
- **Stock audits reworked into a single "Ledger" flow**: removed the old
  Setup step and Standard (one-item-at-a-time) mode entirely. Now opens
  straight into a dense, QuickBooks-style table covering the whole catalog
  at once, with a category filter (top-left, defaults to All) and search as
  pure view filters, not scope gates, so switching categories mid-count
  never loses progress. Added live Diff Qty/Cost/Selling columns and widened
  the layout to 1280px to fit them comfortably.
- Product catalog filters consolidated from a long horizontal chip row into
  `FilterPill` dropdowns (Category, Inventory, including a new "Expiring
  Soon" state distinct from "Expired").
- Category management lives inline in Settings → Store Profile
  (`CategoriesCard`) as a grid of tiles (icon, editable name, live product
  count) instead of a separate "Manage Categories" modal — the modal
  (`manage-categories-dialog.tsx`) is gone. The Catalog page's "Manage
  categories" action now just navigates to Settings → Categories instead
  of opening it.
- Added `last_audited_at` tracking end-to-end (query → type → UI), with a
  staleness banner on the product detail panel.
- Renamed the "Ledger" inventory tab to "Movements" (it shows stock
  movement history, a different concept from the new audit "Ledger" mode,
  and the rename removes the resulting ambiguity).
- Activity Log rebuilt to match the Catalog page's look: search + `FilterPill`
  filters live inside the table's card, search is fuzzy (against action/table/staff),
  and raw rows (`INSERT`/`purchase_orders`) are humanized into sentences
  ("Created a purchase order") via `components/activity-log/describe-activity.ts`.
  Rows are clickable, opening a slide-in detail panel with the parsed audit payload.
- Migrated every remaining raw `<table>` in the app to the div/grid/ARIA
  pattern (`receive-ledger-table.tsx`, `audit-ledger-step.tsx`,
  `activity-log-page.tsx`, `online-orders-modal.tsx`, `customer-behavior-tab.tsx`)
  and added the shared `TablePagination` footer, see the UI conventions
  section above, which used to (incorrectly) describe `<table>` as fine to use.

**Known open threads / natural next steps** (not started, just discussed):
- Settings and Reports areas were flagged for the same
  Moniebook-reference-driven review the Procurement revamp got, but that
  review was deferred ("Procurement first, then settings, then reports" —
  only Procurement has actually happened so far).
- Invoice/attachment upload and a "vendor bill" toggle on Immediate
  Purchases (both present in Moniebook's flow) were explicitly scoped out
  of the Procurement revamp, not forgotten — see the design doc's
  Non-Goals section.
- QuickBooks/Moniebook CSV/XLS catalog import (real reference file:
  `QB POS Inventory Items Export.xls` under `refs/`) is still an open,
  unscoped feature idea from the same requirements-gathering session.

**Also still open, from the 2026-09-23 batch:**
- PO draft persistence resurfaced a UI gap rather than a data one: values
  now round-trip correctly, but nothing surfaces them anywhere except the
  edit screen's ledger table — no read-only summary view shows a resumed
  draft's saved overrides before you open it for editing.
- Audit Log's pagination count is still computed over ungrouped rows, so
  "25 of N" can show noticeably fewer than 25 visible entries on a page
  with a large sale in it (grouping is presentational-only by design, see
  the correlationId section above — the SQL/pagination layer was
  deliberately left untouched, this is the known cost of that choice).
- **One window per install.** `public/manifest.json` carries `id: "/"`, `scope: "/"` and
  `launch_handler: { client_mode: "focus-existing" }`, so relaunching the installed PWA
  focuses the open window on Chromium instead of opening a second, read-only one
  (`isReadOnlyTab` stays as the fallback for Safari, Firefox and plain tabs). Keep `id` equal
  to the old implicit value (`start_url`) or browsers treat it as a new app. Tauri desktop
  uses `tauri-plugin-single-instance`; the writer lock does not run there.
- **Unlinked tills.** Only a 401 on `/refresh` clears the token; a 403 (suspended, archived,
  unverified) leaves it. The indicator reads "Not Backed Up" when a till is unlinked and has
  unsynced changes. Till tokens live 180 days (`laravel-server/AGENTS.md`, "Token lifetimes").
  To re-link without the owner's password, the owner clicks "Generate till re-link code" in
  Settings > Security > Sessions & Devices (`relink-code-dialog.tsx`, owner-only, hidden while
  impersonating), and anyone at the till who can open the Data tab (`backup_restore_data`) enters
  it in the CloudLinkDialog's "Have a re-link code?" path. Both link paths live in `lib/hooks/use-cloud-link.ts` and share
  `adoptCloudToken()`. The code path deliberately skips `linkCloudAccount`'s "email must match
  the local user" guard and its local-email rewrite: the server binds the code to the store in
  `X-Store-Id`, not to a login. It is also not wrapped in `withNetworkRetry`, because the code
  is single use and a retry after a lost response would only burn it.
- **Sessions & Devices display.** Each session row in `client/components/settings/account/sessions-list.tsx`
  renders its device name, stable monospace device ID (`(session.is_current ? getDeviceId() : null) || session.device_id`),
  and IP/last-active timestamp. Generic token names like `"web"` fall back to UA parsing
  (e.g. `"Chrome on macOS"`) or `"Web Browser"`, and the active device carries a "Current Device" badge.
- The PWA precache manifest includes every file in the static export
  (every route's HTML/JS chunks, both sql.js wasm binaries) with no
  curation — fine at current app size, but worth revisiting (a smaller
  "app shell only" manifest, lazy-caching the rest) if the export grows
  enough to make first-install download size a real complaint.

**Also still open, from the later 2026-09-23 evening batch:**
- **Rollout consideration, not a bug**: `markup_sales_enabled` defaults
  to 0, so every existing Pro/Enterprise store that was already actively
  using reseller-commission sales loses the POS "Reseller sale" row the
  moment this ships, until the owner finds and flips the new toggle in
  Settings → Register Configs. Deliberately not "fixed" by defaulting
  existing rows to on — that was an explicit requirement, not an
  oversight — but worth a release note / in-app notice if this actually
  ships, since it's a silent regression from that store's point of view.
- `getRecentSales`'s undated form is still capped at `LIMIT 100` for
  every other caller (`use-pos-data.ts`'s "recent activity" list, the
  base `pos-transaction-history.tsx` view before a date range is picked)
  — only the cashier-scoped "my sales today" path was moved to a dated
  query this batch. Same theoretical undercount risk exists anywhere
  else that reads it undated and a single user/store can exceed 100 rows
  in the relevant window; not fixed elsewhere because no other caller was
  reported as actually hitting it.
- `sw.js`'s catch-all stale-while-revalidate branch was fixed on
  2026-09-26 — see the PWA section above. `sw.js` still has **no test
  coverage** of any kind, which remains the real open item here.

## Sale-line list price (`sale_items.list_price`)

- Added 2026-10-21 with the removal of the reseller price floor
  (`updateUnitPrice` now only stops a price going below 0). `list_price` is the
  catalog price at ring-up (`item.original_unit_price`), nullable: lines from
  before the column, online-order fulfilments and demo data carry `NULL` and
  are treated as "unknown", never as zero. Server column is
  `decimal(12,2) nullable` (migration `2026_10_21_000001`), so deploy the
  server migration before clients that write it.
- The sale-level totals `price_markup_total` / `price_cut_total` are **not
  stored**: they are derived per read by `PRICE_ADJUSTMENT_COLUMNS_SQL`
  (`lib/db/queries/price-adjustment-sql.ts`) in `getRecentSales`,
  `getResellerCommissionSales`, the dashboard feed and `getDailyCloseData`, and
  by `sumPriceAdjustments()` over loaded lines in the details dialog. Shown via
  `PriceAdjustmentBadge` / `LinePriceNote`. Customer receipts deliberately omit it.
- Commission is on the **net** markup: `computeResellerCommission` sums every
  line's signed `(unit_price - original_unit_price) * quantity` and floors the
  sale total at 0, so a cut offsets a markup on another line. Sales stored
  before 2026-10-21 used a per-line floor; nothing is backfilled, every reader
  uses the stored amounts. A return re-derives the sale's markup and *unpaid* commission from the surviving lines (`resellerPatchAfterReturn`, `lib/utils/reseller-return-adjustment.ts`, called from `use-process-return-mutation.ts`); commission already redeemed is kept as history and the refundable part is written to `sales.reseller_commission_owed_back` (shown in the return dialog and the details, subtracted in daily close), and a sale with any line lacking `list_price` is left as stored. Returning a price-cut line raises the net markup (floored at zero overall), so `owed_back` is `max(0, redeemed − recomputed)` and an underpaid reseller is not recorded; the recompute is a client-side patch, so concurrent offline returns on one sale are open as A-309. Server column: migration `2026_10_21_000002`, deploy it before clients that write it.

## Reseller markup-type guard sits on the Charge button

- `POSCart.handleCharge` stops a reseller sale with no `markupType` before the
  payment dialog opens: error toast, `scrollIntoView` on the picker, and
  `animate-attention-shake` plus a destructive ring for 1.5s (`app/globals.css`;
  the shake is disabled under `prefers-reduced-motion`, the ring still shows).
  The mobile drawer's `onCheckout` wrapper (which closes the drawer) is only
  invoked when the guard passes, so the drawer stays open on the picker.
  `validatePaymentInput` keeps its own message as a backstop.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Procurement price handling: no order path writes a selling price, cost stays per batch

**Selling price is read-only on an order (2026-11-18)**
- No purchase-order path writes `products.selling_price`: not `createPurchaseOrder`, `updatePurchaseOrder`, `createAndReceivePurchaseOrder` or `receivePurchaseOrder`. `applyChangedSellingPrices`, `markRepricedLines`, `countSellingPriceOverrides`, the review-price popover and the receive panel's "New Selling Price" input are gone. A draft used to rewrite the catalog price the moment it was saved, which an autosave would have turned into repricing live products mid-typing.
- Every line shows the product's live price read-only (`POSellPriceCell`), with a pencil that opens the full product form (`POEditProductDialog`, gated by `manage_products`). That form invalidates `procurement.productsForPO`, which is what `useProcurementData` reads, so the line's price refreshes after the edit.
- `getMarginCue()` (`po-line-item-math.ts`) is a non-blocking cue on the line and a count in the confirmation sheet: the line's per-base-unit cost at or above the selling price ("At or below cost"), or above the product's previous cost ("Thinner margin"). A ₦0 price or cost is left to the existing zero-price warnings, which now read the catalog price only, never a line's stored one.
- Cost never goes to the catalog; it lives on `stock_batches`, so Avg/Last cost move only when goods are received.

**What is still stored, for older tills (§11)**
- `purchase_order_items.selling_price` keeps being written and read: a new line stores whatever it carries (nothing, from this build) and an edited line keeps its stored value, because the edit page no longer replaces it with the live price. Older tills still apply a line price they see changed; nothing on this build acts on it. Retire the column once every active device reports this build or later.

**Order type is written for older tills, not chosen (2026-11-18)**
- There is no type step any more. Every new order, and every order this build saves, is written `type = 'immediate'` (`ORDER_TYPE_WRITTEN_FOR_OLD_TILLS` in `lib/db/procurement.ts`), including orders sent to a vendor. The type now means nothing to this build; it exists because an older till's edit page strips cost, lot, expiry and price from any order not typed `immediate`, and its receive panel only pre-fills those fields for `immediate` orders. Writing `standard` on send, as first proposed, would have reopened that strip for every sent order. Retire with the column above.
- `createPurchaseOrder()` takes a `status` of `pending` or `sent` instead of a type, so "Send to vendor" on a new order is one write.
- What the user picks instead is the vendor. A walk-in order (`supplier_id` NULL) leads with "Receive stock" and has no "Send to vendor"; a named vendor leads with "Send to vendor" with "Receive stock" beside it, because buying from a named wholesaler at the counter is a real case. The same rule drives the order panel footer for drafts (`po-details-footer.tsx`), whatever the stored type. Sent orders are labelled **Ordered**; the stored status is still `sent`.
- Receiving needs `receive_purchase_orders` everywhere, including a new order's "Receive stock", which used to need only `manage_purchase_orders`.

**Receiving a draft**
- A draft is received from its order panel: "Receive stock" opens `POImmediateConfirmDialog` through `PODraftReceiveDialog` and then runs `receivePurchaseOrder()` with the saved lines' quantity, lot, expiry and cost override, so it gets the deterministic receipt ids. Lines still at 0 are listed as left off the receipt. That sheet is for roles that can also edit the order (`manage_purchase_orders`). A receive-only role (`receive_purchase_orders` alone) cannot fix a draft's quantities, so its "Receive stock" opens `ReceivePOPanel` instead, as an Immediate draft's "Receive Goods" did before 2026-11-18: quantities (uncounted lines uncapped), lot, expiry and cost are typed there.
- A line ordered at 0 with nothing received is **uncounted**. `receivableLimit()` leaves its quantity input uncapped, and `receivePurchaseOrder()` records the entered count as both `bulk_quantity` and `quantity_received`, sets its `subtotal`, and re-totals the order from its lines. It still sends `bulk_quantity` and `units_per_bulk` together. A line left at 0 does not hold the order open. A non-numeric or negative quantity now receives nothing; it used to book `NaN`.

**Receive panel prefill**
- `ReceivePOPanel` seeds from the saved line only for orders typed `immediate` (all new ones): `cost_price` (the order's `cost_price_override`, per base unit) on every receipt, and `lot_number` / `expiry_date` on the first receipt only, since those belong to one delivery. Without the cost seed, a follow-up batch falls back to the line's order-time `unit_cost`, not the catalog average.
- Any new per-line field the PO form saves must be added to `buildInitialReceivedItems` too.
- The Lot / Batch box stores keystrokes raw and parses GS1 only on Enter or blur (`gs1LotInputHandlers` in `components/procurement/apply-gs1-lot-input.ts`). A keyboard-wedge scanner types one character at a time, so parsing per keystroke rewrote the field mid-scan (serial glued onto the lot, expiry lost when `(10)` precedes `(17)`, a toast per key). A GS1 code with an expiry but no `(10)` leaves the lot empty. The product form's Barcode box follows the same rule (`onBarcodeCommit` in `product-basic-info-fields.tsx`; the camera scanner result is parsed straight away). `parseGs1Barcode()` never truncates a variable-length `(10)`/`(21)` value: over 20 characters, or (with no GS after it) containing what looks like a date AI such as `17YYMMDD`, means the scanner dropped a separator, so that one lot/serial value is dropped while the GTIN, expiry and any delimited fields are kept (product matching still works; PO receiving fills the expiry and leaves the lot empty).

**Requested Products arrival alert**
- `notifyArrivedCustomerRequests()` (`lib/utils/notify-arrived-requests.ts`) matches each `pending`/`ordered` request whose `product_name` equals a received product's name (trimmed, whitespace-collapsed, case-insensitive) or barcode, toasts "Call X: Y just arrived!" for those with a contact, and sets every matched request (with or without a contact) to `status = 'arrived'` so a later receipt does not repeat the prompt. `arrived` is a new value in the existing `status` string column (no schema change); older tills render it as "Ordered" and never re-alert it, because they only match `pending`/`ordered`. A new request for the same product starts a fresh `pending` row, since `logRequestedProduct()` only merges into `pending`.
- `requested_by_customer` is `VARCHAR(255)` on the server and strict MySQL rejects longer pushes. `mergeRequestedByContactList()` caps the merged list at `REQUESTED_BY_MAX_LENGTH` by dropping the oldest whole contacts, and truncates with `…` only when a single contact is itself too long. Inserts go through the same cap. A row stored over the limit by an older build is capped once the next time `getRequestedProducts()` reads it, through `update()`, so the fix is queued for push.

**Compatibility test**
- `__tests__/procurement-old-till-compat.test.ts` replays the shipped edit save and receive-panel seeding in plain SQL (never this build's code) against orders this build wrote, including an older standard draft it re-typed, and checks that quantity, lot, expiry, cost and `payment_status` survive. `procurement-open-legacy-orders.test.tsx` opens every legacy shape (uncounted Immediate draft, cleared standard draft, sent, paid with no stored amount, paid with a due date, partially received, legacy `draft` status, NULL lock columns) and asserts that opening writes nothing. `pull-new-order-into-old-till.test.ts` pulls a closed order carrying the lock columns into a schema without them. The schema rebuild that keeps the lock columns is pinned in `init-database-migrations.test.ts`. Extend these when the order shape changes.

## Batch cost correction (`lib/db/queries/batch-cost-correction.ts`)

One dialog, three entry points (2026-11-20). `CostBreakdownDialog` (`components/products/batch-cost/cost-breakdown-dialog.tsx`, rows in `cost-breakdown-rows.tsx`, summary and preview in `cost-breakdown-summary.tsx`) is the only place a batch is read or edited: one pencil per batch expands one form holding the cost, lot number, expiry date and manufacture date. It is hosted once by `CatalogDetailPanel` (opened by "From N batches", the Batches tab's pencil and the Details tab's Next expiry Add/Edit, the last two with `initialEditBatchId`; a sold-out batch opens with the sold-out list expanded so its row is visible) and by `catalog-cost-cell.tsx` (loads batches only once opened, stops its clicks reaching the row). Saving writes details first (`correctBatchDetails()`), then cost (`correctBatchCostPrice()`), as two audit entries; if the cost fails after the details went through the toast says so. **One permission governs all of it: `edit_batch_details`** (`canEdit`), whatever the field. `view_cost_fields` (`canViewCost`) only decides whether costs are shown: without it the dialog is titled "Batch details" and shows no cost column, input, average working or preview, so a user can fix an expiry without seeing a cost. `edit_product_cost` no longer gates any batch edit; it still gates the Counted Cost cell in the stock-audit ledger. It replaced `BatchCostBreakdown`, `BatchCostEditor`, `BatchCostPreviewList`, `BatchCostEditDialog` and a short-lived `BatchDetailsDialog`; do not recreate a second editor.

- **The dialog:** a centred `Dialog` at every width. Batches are listed oldest first with the latest tagged, the one that sells first marked "Sells first", and each row shows the received date and time, the source (`From PO-…` or `From <supplier>`), lot, expiry and units left. Sold-out batches sit behind a toggle and stay editable. `canSeeQuantities` removes the Units left column, the average working, the stock value and the margin rows; `canEditCost` removes the pencil. The reason is a select defaulting to "Typo at receiving".
- **Preview and warnings** are client-side over the loaded batches (`lib/utils/batch-cost-breakdown.ts`): the average cost, the stock value and the margin (all only with quantity visibility) and profit per unit at the current selling price, old to new, with a "Change selling price" link that closes the dialog and opens the product edit form. Warnings: a cost of 0; a cost at least 5x above or below the median of the product's other costed batches (the extra-zero typo); and each batch that will sell before the edited one, flagged when its cost is at or above the selling price.
- **Reason:** `correctBatchCostPrice(batchId, cost, reason?)` adds `reason` (`lib/constants/batch-cost-reasons.ts`; unknown values are dropped) to the audit details; the History tab prints "Reason: …" with or without cost visibility. Older bundles ignore the key.

- **What it writes:** one `update("stock_batches", id, { cost_price })`, rounded to 2 dp, so it syncs as a cost-only UPDATE. A cost-only push is *not* quantity-only, so the server applies its normal strict `_version` check (`SyncEndpointTest::test_push_sync_keeps_a_cost_correction_valid_after_another_device_sells`); no server change was needed. The server does not validate the value, so the client range check (`isValidBatchCostPrice`: finite, 0 to 1,000,000,000) is the only one. An unchanged cost writes nothing.
- **Audit trail:** the same `update()` call logs the row under the named action `BATCH_COST_CORRECTED`, with `previous_cost_price`, `batch_number` and `product_id` merged into the logged details through `update()`'s `auditDetails` option. No stock movement and no `stock_audits` row: quantity does not change, and `stock_audits` is product-level. `getProductHistory()` pulls these rows into the product's History tab by batch, which is why `queryKeys.products.history` also lists `stock_batches`. Without `view_cost_fields` the History tab prints the row without either cost (`describeAuditDetails(..., canViewCost)`; the permission is part of the query key). The Activity Log detail panel does not gate them yet (A-380).
- **What it changes:** stock value, the product's average and last-bought cost (all read live from `stock_batches`), and the COGS of future sales that take units from that batch (see "Sale COGS is the cost of the batches the sale consumed"). **What it does not:** `sale_items.cost_price` (sale-time snapshot, used by every COGS/profit figure), customer return valuation (which uses the sale-time `sale_items.cost_price` snapshot to guarantee full returns net COGS to zero, per A-374), the receipt's `stock_movements.unit_cost/total_cost` (so stock MoM history stays as received), and `purchase_order_items` (what was ordered and paid, per "Receiving cost scale" above).
- Expired, sold-out and inactive batches are editable on purpose: a zero-quantity batch still feeds Last Bought Price and return valuation.

## Sale COGS is the cost of the batches the sale consumed (2026-11-18)

Owner decision: profit uses the real FEFO batch cost, not the active-batch average. `writeSaleItemStock()` (`lib/db/queries/inventory-sale-stock.ts`) works out its deductions first and only then inserts the `sale_items` row, so it can write:

- `sale_items.cost_price` = the unit-weighted cost of what the line actually took, rounded to the kobo: 2 units of a ₦600 batch and 3 of a ₦800 one book ₦720.
- each `sale` movement's `unit_cost`/`total_cost` = that batch's cost, so a line spanning two batches leaves two movements at two costs.
- **The fallback is the Last Bought Price, then the cart's average** (owner decision, 2026-11-19). Units a batch did not hold (an oversell, the fallback/expired/`SALE-` batches) and units from a batch whose `cost_price` is `NULL` or `<= 0` are costed at `getLastPurchaseCost()` (`lastBoughtPriceSql` in `products.ts`: the newest batch with a cost above 0 whose number is not `ADJ-%`, read once before any `SALE-` batch is opened, active or not). A `SALE-` batch opened by the sale is created at that cost too. Only when no such batch exists does the line use the cart's average (`costPrice`). The uncosted-batch rule keeps A-335's reasoning: a batch with no cost must not book the whole price as profit. Spot-sourced lines are unchanged (`sourcingCost`). **Effect on reported profit:** an oversold or uncosted unit is now costed at what the store last actually paid, not the blended average, so on a product whose cost is rising its COGS is higher (profit lower) than it was before this change, and lower on one whose cost is falling. One quirk: an earlier sale's `SALE-` batch counts as a "real" cost, because `lastBoughtPriceSql` only excludes `ADJ-%`.
- **A line booked as owed stays wholly at the average**, and the Last Bought Price fallback above does not apply to it. When `recordShortfallAsOwed` leaves units owed, the held units are costed at the average too. `recostSale()` (`backorders.ts`) re-costs from `estimate + settled shift / units`, where the estimate is the `backorder` rows' cost; a till on an older bundle re-costs that way, so a batch-weighted base would make an old and a new till rewrite the same `sale_items` row back and forth on every pull. This can go once every active till runs the 2026-11-18 bundle or later: then the base can be the sale movements' weighted `unit_cost` (falling back to the estimate when they are not local) and the held units can use their batch cost.

**What that means for reported profit.** Every report still sums the `sale_items.cost_price` snapshot (`reports.ts`, `bi-metrics.ts`, `report-trends.ts`, `finance.ts`), so nothing there changed; what changed is the number written into it. Margin now moves with the batch mix: selling the last of a cheap batch shows more profit than the next sale from a dearer one. Historical sales are not rewritten. A till still on an older bundle keeps booking the average, so during the rollout a store's profit is a mix of both; both are sale-time snapshots, so neither is wrong for the sale it describes. Offline, each till costs a sale from its local batches, so two tills that disagree about which batch is left book what each one saw.

**Returns still net to zero.** Return valuation reads the sale's own `sale_items.cost_price` (A-374), so a full return reverses exactly what the sale booked. Covered by `__tests__/sale-cogs-fefo-batch-cost.test.ts` and the FEFO case in `__tests__/returns-cost-basis-sale-item.test.ts`.

**Catalog inline cells (`components/products/catalog-editable-cells.tsx`).** Every inline cell (selling price, stock quantity, reorder level, category) follows one rule, with no per-cell switch: an untouched cell closes on click-away; an edited one stays open with an amber "unsaved" ring until Enter, the tick, or (for category) picking a suggestion saves it, or Escape or the cross cancels it. Nothing saves on click-away, so a stray click can never change a price or write a stock-adjustment movement row, and a typed value is never silently thrown away. Opening a cell clears the "skip the next blur" flag a previous close left behind, otherwise the first click-away after a cancel is swallowed and an untouched cell stays open. An unsaved cell announces itself to screen readers through an `sr-only` `role="status"` line and registers with `useUnsavedEdit()` (`lib/hooks/use-unsaved-edit.ts`): while any cell is unsaved the browser asks before a tab close or refresh (`beforeunload`), and `UnsavedEditsGuard` (mounted once in `DashboardLayout`, with page-neutral copy since the Business Info edit form registers too) catches clicks on same-origin links in the capture phase and asks "Stay / Leave without saving" before `router.push`. The browser Back button is held back too: a capture-phase `popstate` listener stops the app router seeing the navigation (`stopImmediatePropagation`), puts the page's address back with `pushState` (the URL recorded when the first unsaved cell registered), and asks the same question; "Leave without saving" then calls `history.back()`. Not guarded: programmatic `router.push` calls. Every edit-mode wrapper stops keyboard events as well as clicks, otherwise Enter reaches the row's own key handler and opens the product panel behind the save. The tick and cross are not squeezed into the 90px column: `InlineEditFrame` floats them in a Radix `Popover` under the input (never clipped, never over the next cell), 32px on a mouse and 44px on a touch screen (`pointer-coarse:`), and they swallow `pointerdown` as well as `mousedown` so a tap on an iPad does not blur the input first and run the blur-commit path.

**Product details panel (`components/products/catalog-detail-panel.tsx`).** The Details tab is `product-details/product-overview-cards.tsx`: KPI tiles, then Pricing / Stock & expiry / Product details as a `Section` (heading outside, flush-row card inside; the house card, not `bg-card`). Cost-derived figures render only with `view_cost_fields`. "Last counted" reads `product.lastAuditedAt` (latest reconciled `stock_audits` row, so a product counted with no variance on a day it was not in a count still shows its previous date). The tab bar (`product-detail-tab-nav.tsx`) must override the shared `TabsTrigger`'s active `bg-primary` with `data-[state=active]:bg-transparent` (and its hover twin), otherwise the active label renders primary-on-primary. `products.location` stores the product's default Shelf / Location (editable in Add/Edit Product modal's Additional Details, inherited by newly received PO batches, and synced across client/server). The Movements text for a product's audit rows lives in `product-details/product-audit-description.ts`: empty fields are dropped on create, and only the four real flags (`is_active`, `show_online`, `requires_prescription`, `is_controlled`) render as Yes/No, so `units_per_bulk` 1 is "1", not "Yes". "Add to order" deep-links `/procurement/new?productId=`, which `PoOrderScreen` seeds through its `initialProductId` prop into the same add-after-create path.

**Editing a batch's other details (`edit_batch_details`, 2026-11-20).** `correctBatchDetails()` (`lib/db/queries/batch-details-correction.ts`) is the only writer of a batch's `batch_number`, `expiry_date`, `manufacture_date`, and `location` after receipt, via `update("stock_batches", …)` with action `BATCH_DETAILS_CORRECTED` and audit details `{ product_id, batch_number, changes: { field: { from, to } } }`. Quantity still changes only through Adjust stock. It validates before writing (real `YYYY-MM-DD` dates, manufacture not after expiry, lot at most 50 characters, location at most 100 characters, a blank value clears the field, a past expiry is allowed so an expired batch can be fixed), writes only the fields that changed, and writes nothing when nothing did. The permission shipped as catalog version 4 (admin, manager and specialist defaults via `DEFAULT_GROUP_PERMISSION_ADDITIONS[4]`, mirrored in `PermissionGroupSeeder`) **plus `CARRY_OVER_ADDITIONS[4]`: any group, default or custom, that already holds `edit_product_cost` gains `edit_batch_details`**, because batch cost correction was gated on `edit_product_cost` before and a custom group must not lose it. The carry-over is evaluated inside `backfillDefaultGroupPermissions()` / `ensureCatalogBackfilled()` against each group's stored keys. The server enforces it too (A-421, fixed 2026-11-21): `StockBatchWriteGuard` refuses a push that really changes a batch's cost (`edit_batch_details`, `edit_product_cost` for the stock-audit correction, or `manage_products` for import) or its lot, expiry, manufacture date, or location (`edit_batch_details`), answering `permission_denied`, which the client treats as terminal and re-pulls `stock_batches` on. The History tab and the Activity Log both show the change.

**FEFO order lives in one place:** `FEFO_ORDER_SQL` in `lib/db/queries/inventory-batches.ts` (expiry ascending, `NULL` and `''` both last, then `created_at`). The FEFO batch lookups behind a sale and the transfer source query use it; `fefoSellOrder()` (`lib/utils/batch-cost-breakdown.ts`) is its JS twin for the "Sells first" marker. Change both together (A-420).

## "Average cost" always carries a tooltip

Average cost is a quantity-weighted blend across stock batches, and clients read a single number as "the cost". Wherever it is shown (catalog Avg Cost header, the cost breakdown popover's footer, product pricing card, PO "New Cost" header and phone card) wrap the label in `HintTooltip` with `AVG_COST_HINT` / `CURRENT_COST_HINT` from `lib/constants/cost-hints.ts`. `SortableHeaderCell` takes a `tooltip` prop for sortable headers. Since sale COGS moved to the consumed batch cost (2026-11-18) the hint also says a sale is costed at the batch it sells from, not at the average; keep that sentence while the average is shown anywhere near profit.

## Money inputs use `step="any"`

Currency amount inputs use `step="any"`. The arrow keys still move by 1 (a hundredth of a unit is meaningless for most African currencies), but nothing is ever a step mismatch, so a decimal amount can be typed and submitted in a native `<form>`. A fixed `step="1"` (or the browser default of 1, when no step is set) makes the browser refuse to submit a value like 12.5, and jsdom does not enforce that, so no test catches it. Percentages and multipliers (VAT, loyalty, commission) keep their own steps.

## Staff Deletion vs. Deactivation & Recovery

- **Deactivate vs. Soft Delete:**
  - **Deactivate (`is_active = 0`):** Retains the staff member in the default Staff Roster with an "Inactive" badge and a "Reactivate" button. Use this for temporary suspensions or leaves of absence.
  - **Soft Delete (`_deleted = 1`):** Removes the staff member from the active Staff Roster completely so they do not clutter the roster view. Credential suffixes (`_del_${Date.now()}`) are appended to `username` and `email` to release those credentials for re-use. Historical references (sales, receipts, stock adjustments, audit logs) remain fully preserved.
- **Deleted Accounts View & Filter:**
  - Store owners can switch to the **Deleted Accounts (N)** tab or select the **Deleted** option under the Status filter pill to view soft-deleted staff members.
  - The deleted list cleans up the appended `_del_` timestamp suffixes for display, shows the role and deletion timestamp, and provides a **Recover Account** action.
- **Account Recovery (`restoreUser`):**
  - Restoring strips the deletion timestamp suffix from username and email, validates that the username does not collide with an existing active staff member in the same store, restores `_deleted = 0` and `is_active = 0` (requiring intentional reactivation), logs an audit event, and queues an `UPDATE` delta for cloud sync.
- **Sync & Authorization:**
  - `laravel-server/app/Services/Sync/SyncOwnershipResolver.php` includes `User::withTrashed()` when querying tenant-scoped user IDs. Without `withTrashed()`, soft-deleted users were omitted from tenant authorization scopes, causing push updates for soft-delete and restoration to fail with `"forbidden"`.
  - Pushed restore payloads include `_deleted: 0` and the record's current base `_version` to permit atomic server incrementation without version conflicts.

## Dashboard scroll container and the bottom gap (lg+)

- At `lg+` `<main>` is `lg:flex-1 lg:min-h-0`, so it is bounded to the viewport.
  Pages with an internal scroller rely on that. A page that scrolls as a whole
  overflows `<main>`, and `<main>`'s own `pb` sits at its box bottom, underneath
  the overflow, so the content ran flush to the window edge.
- `ScrollEndSpacer` (`components/dashboard/scroll-end-spacer.tsx`) fixes this
  without changing either kind of page: when `main.scrollHeight > clientHeight`
  it renders an absolutely positioned 1rem (+ safe-area) block at
  `offsetTop + scrollHeight` inside the scroll container, extending the
  scrollable area. Internal-scroll pages never overflow, so they get no spacer.
- Padding on the scroll container does not work: Chromium does not add end
  padding after overflow coming from a nested flex item. Removing `lg:min-h-0`
  from `<main>` also fails, because it makes internal-scroll pages (activity
  log, ledger, adjustments) grow with their rows and scroll as a whole.
- Default layout only; POS, settings and create-PO manage their own padding.
- `e2e/layout-bottom-gap.spec.ts` guards it at 1440x500 on twelve dashboard
  routes: scrolled to the end, the scroll container's bottom must sit at least
  10px below the lowest in-flow content of `#main-content` (fixed elements and
  content inside an internal scroller are ignored). Without the spacer the
  pages that scroll as a whole fail; ledger, adjustments, prescriptions and
  activity log scroll internally and pass either way. Add new default-layout
  routes to its list.

## NAFDAC Greenbook catalog and barcode bridge (pharmacy)

- **Local table:** `nafdac_catalog` (SQLite, read-only reference data; indexes
  `idx_nafdac_catalog_nrn` / `_name` live in `schema-migrations.ts`, see
  `docs/LOCAL_DB_INDEXES.md`). It is not a synced store table and has no
  `_version`/`store_id`.
- **Download:** `syncNafdacCatalogFromServer()` (`lib/db/queries/nafdac-catalog.ts`)
  runs fire-and-forget from the sync engine, writer tab only, and only when
  `hasLocalPharmacyStore()`. It pages `GET /api/v1/app/catalog/nafdac` at 1000
  rows, pinned to a `snapshotVersion`, with a resumable cursor in
  `localStorage`. A stored version is trusted only after
  `resolveVerifiedLocalSince()` checks it against the table, so wiped SQLite
  with surviving `localStorage` re-downloads. A server `reset` or a lower
  server version deletes the table and starts again. Force Full Resync resets
  the watermark.
- **Lookup:** `lookupNafdacByNrn()` / `searchNafdacCatalog()` normalise input
  with `normalizeNrn()` / `normalizeNafdacName()` (hyphens, spaces and
  `NAFDAC REG. NO.` stripped). The status badge in `nafdac-number-field.tsx`
  matches the **exact** normalised number only; a prefix match must never name
  a product.
- **Barcode bridge:** `linkNafdacBarcode()` (`client-catalog.ts`) posts after a
  product save, never while impersonating, offline, or without a token.
  `greenbookProductId` lives on the form `Product` only; `buildProductPayload()`
  whitelists fields, so it is never saved or synced with the product.

### New product smart detection (2026-12-16)

- **Detector:** `detectIdentifier()` in `lib/utils/detect-identifier.ts` is the
  one classifier for Name, NAFDAC Number and Barcode. A barcode is 8/12/13/14
  digits with a valid GS1 mod-10 check digit; anything else is not a barcode
  (an 11-digit phone number, a bad check digit). NRNs match `A4-1234`,
  `04-1234`, `A41234`, `A10-0907`.
- **Hooks:** `use-identifier-entry.ts` wires picks, scans and notices;
  `use-product-autofill.ts` applies `planAutofill()` (`product-autofill.ts`):
  only empty fields, plus the field the search was typed in; it keeps the
  previous values for Undo and flashes filled inputs (`.autofill-flash`, one
  timer per input, reset on re-flash and cleared on unmount). A Greenbook id
  links only to a non-empty matching NRN; any NAFDAC Number edit clears it
  (`applyProductFormChange`).
  `use-barcode-prefill.ts` runs the debounced (300 ms), abortable barcode
  lookup (other stores, NAFDAC barcode bridge, Open Food Facts) and drops a
  result whose source field changed meanwhile. Lookups dedupe on the code per
  field (Barcode-field and scan lookups share one; a scan origin is kept), and
  a lookup that throws ends as "failed" with Look up again.
- **Name field:** the same `ProductCombobox`; `suggestOnEmpty={false}`, so it
  opens only once something is typed. A barcode with no match moves to the
  Barcode field and Name is cleared, but only once committed: a scan burst,
  paste, plain Enter or blur (`commitName`). A typing pause only looks it up,
  so half-typed digits that pass the check digit are never moved. "In Catalog" picks never copy into the new
  product: `NameFieldStatus` shows "Already in your catalog" with
  `OpenProductLink` (`/inventory/catalog?productId=`), which closes the modal.
- **NAFDAC field:** `ProductCombobox` with `nrnOnly` (no fuzzy name matches,
  Greenbook rows filtered to the typed NRN prefix). Rows put the NRN first with
  the matched part in a `<mark>` (`nrn-match-label.tsx`).
- **Scanner:** `useScanBurst()` (`lib/hooks/use-scan-burst.ts`) reuses the POS
  wedge calibration (`SCAN_BURST_MAX_KEY_GAP_MS = WEDGE_MAX_KEY_GAP_MS`, 50 ms).
  `ProductFormFields` listens in the capture phase, so a burst ending in Enter
  never reaches a combobox's Enter (no row pick) or the form (no submit). A
  burst landing in another form field restores that field to its pre-burst
  value (`SCAN_RESTORABLE`); if Barcode already holds a different code the scan
  is not used and Name's status says so. Plain Enter in any `<input>` except
  button-like types is swallowed by `AddProductDialog` (checkboxes and radios
  too, since browsers submit implicitly from them); only Ctrl/Cmd+Enter and
  Shift+Ctrl/Cmd+Enter submit.

## POS Payment Amount Resynchronization & Quick Cash Tender

- **Automatic Total Resynchronization (`usePOSPayment`):** When the POS cart changes (e.g. items added, removed, swapped, or discounted), if `amountPaid` matched the previous total, was 0, or was blank, `usePOSPayment` automatically resynchronizes `amountPaid` to the new cart total. If `paymentSplits` has a single split that matched the previous total (or 0), that split amount is also automatically updated to the new total. Intentionally custom partial amounts typed by cashiers are preserved. When the cart is emptied, `prevTotalRef.current` resets to 0.
- **Auto-Fill Awareness across Dialog Close/Reopen (`POSPaymentDialog`):** `lastAutoFilledRef.current` is not cleared on modal close within the same sale so reopening the dialog does not mistake an auto-filled total for a manually entered partial amount.
- **Shortfall Resolution & Quick Tender:**
  - Cash shortfall alert displays a 1-click **"Pay Exact ({total})"** button beside the shortfall text so the cashier can instantly resolve shortages with one tap without manual retyping.
  - `<QuickCashTender />` displays smart tender chips (`Exact`, rounded bill denominations such as ₦1,000, ₦2,000, ₦5,000) for rapid cash handling.
  - In `PaymentSplits`, when splits under-cover the total, the exact shortfall is shown alongside a 1-click **"Cover Remaining ({shortage})"** button that fills the remaining balance into the split automatically.

## POS Calculator (`components/pos/calculator/`)

- Design handoff: `refs/UI-UX-focused-redesigns/dumosrx-pos-calculator/CLAUDE-CODE-PROMPT.md` (mockup hex colours are stand-ins; the UI uses `primary`, `muted`, `destructive` and `background` tokens).
- Maths lives in `lib/pos/calculator/` and is pure: `calculator-math.ts` evaluates the key tokens as exact BigInt rationals (no float drift, no mathjs dependency), rounds answers to 12 significant digits, reports division by zero and results over 18 integer digits as safe states instead of `Infinity`/exponents; `calculator-input.ts` holds the key-press rules (operator replaces operator, one decimal point, 12 digits per number, `×` inserted after `%`, after `=` a digit starts fresh and an operator continues). A percent that is a whole `+`/`−` term is relative to the running total (`7250 − 10%` = 6525); anywhere else it is `/100`. Only strings matching a plain decimal are ever inserted.
- State is `lib/store/use-pos-calculator.ts` (Zustand, memory only, never synced or written to storage). `clearLocalDrafts()` resets it, so sign-out, sign-in and store switch clear the sum and history on shared tills.
- `PosCalculatorHost` (mounted once in `pos-system.tsx`) renders a non-modal, draggable `<section aria-label="Calculator">` portalled to `body` on `md+`, and a vaul bottom sheet below. The panel deliberately has no `role="dialog"`, because `useBarcodeWedge` stands down while any dialog is open. It carries `data-keeps-modal-open`, which `ResponsiveModal` honours so pressing keys never dismisses checkout. `ResponsiveModal` gained `headerActions` for the checkout button.
- Focus: opening never moves focus, and key buttons `preventDefault` on `mousedown`, so the search field keeps focus for scans. Physical keys only reach the calculator when its display is focused, and `useCalculatorKeyboard` holds them for `WEDGE_MAX_KEY_GAP_MS + 30` ms, discarding a burst of `WEDGE_MIN_CODE_LENGTH`+ keys as a scan (the wedge consumes the Enter). Inside the desktop checkout dialog the Radix focus trap keeps the display from taking focus, so keyboard entry there is mouse/touch only.
- Alt + C toggles it (matched on `event.code` because macOS turns Alt + C into `ç`), except while an input, textarea, select or contenteditable has focus, so Option + C still types `ç` there. Every key the display handles, Esc included, calls `stopPropagation()` so the POS window shortcuts (`usePOSKeyboardShortcuts`: Esc clears search or asks to clear the cart) never also fire; the barcode wedge is unaffected because it listens in the window capture phase, before the display sees the key.

## Barcode Scanning on the POS

- **Camera scan mode (`components/pos/scan-mode/`, 2026-12-19, phase 1 of
  `refs/UI-UX-focused-redesigns/pos-scan-redesign-191226-103457/CLAUDE-CODE-PROMPT.md`):**
  the POS header Scan button, the mobile search scan button and
  `/pos?action=scan` open a full-screen scan mode (`isMobileScannerOpen` in
  `usePOSSystem`, rendered by `POSScanModeHost`) instead of the one-shot
  `CameraScannerDialog`. It stays open after each scan and shows the live cart
  (the same `usePOSCartStore`, rows are `POSCartItem` with `canIncrease` off at
  the product's stock), the existing `POSCustomerSelector`, Total and Checkout
  (Checkout closes scan mode and opens the unchanged payment dialog; closing
  keeps the cart).
  - **Pipeline (`lib/pos/scan-pipeline.ts`, pure):** `resolveScan` trims the code
    (letters kept), matches through `findScanMatches` (the same barcode /
    batch_number / GS1 candidates `usePOSScan` uses) and returns `unknown`,
    `multiple_matches`, `addon_only`, `out_of_stock`, `insufficient_stock` or
    `match`. The stock check mirrors `validateDemandIncrease` and lets a
    zero-stock product through only when a spot-sourced line for it is already
    in the cart, so scan mode never opens the spot-sourcing dialog.
    `usePOSScanMode.handleScannedCode(code, source)` runs a `match` through the
    normal `handleAddToCart(product, { quiet: true })` (`quiet` only skips the
    "added to cart" sonner toast) and diffs the cart store before/after
    (`diffScanAdd`) to get `added` with the exact line and delta, or
    `not_added` when an existing rule refused it or opened a picker (that rule's
    own toast explains why). Undo applies `undoScanAdd`, which subtracts that
    delta, so a later manual bump on the same line survives.
  - **Camera dedupe (`lib/pos/camera-dedupe.ts`):** `CAMERA_DUPLICATE_WINDOW_MS`
    (1000). A camera code is accepted again only after it has gone undecoded for
    the whole window; every decode resets it. `hid`/`manual` are not deduped.
  - **Feedback (`lib/pos/scan-feedback.ts`):** one shared `AudioContext`,
    created/resumed by `primeScanAudio()` inside the tap that opens scan mode
    (and on any pointerdown inside it, for the `?action=scan` entry). Added = one
    1800 Hz square beep (90 ms); errors = 420 Hz then 300 Hz. `navigator.vibrate`
    only where it exists. The sound toggle is per device in
    `STORAGE_KEYS.scanModeSound`. Frame flash 700 ms, one replaced
    `role="status"` toast that hides after 3.5 s, row highlight via
    `useRevealChangedCartLine`, scan line hidden under reduced motion.
  - **Camera (`components/scanner/barcode-camera.tsx` + `lib/hooks/use-barcode-camera.ts`):**
    reusable, no POS knowledge (`onScan`, `formats`, `paused`, `torchOn`). Own
    `<video>` + `getUserMedia` (environment camera, last `deviceId` remembered in
    `STORAGE_KEYS.scanCameraDeviceId`), decodes the centre band of the frame about
    8 times a second, torch only when `getCapabilities().torch`, stops every
    track on unmount and on `visibilitychange` to hidden and restarts when
    visible. Each start takes a token and `stop()` bumps it, so a stream or
    decoder that resolves after a hide/show or unmount is stopped/disposed and
    only one stream is ever live. `MAX_CONSECUTIVE_DECODE_FAILURES` (5) thrown
    `detect()` errors in a row (worker/wasm failed to load; an empty frame is
    not a failure) stop the stream, drop the decoder and set status `error`,
    which `BarcodeCamera` shows as "The camera scanner could not start" and the
    dialog as "Couldn't start the camera" + Try Again. `BarcodeCamera` re-applies
    the `torchOn` prop whenever status becomes `running`, so a hide/show keeps
    the torch matching the button. Lifecycle tests:
    `barcode-camera-lifecycle.test.tsx`. Decoder per DEC-023 (`lib/barcode/`): native `BarcodeDetector` only
    when `getSupportedFormats()` covers every format in `SCAN_FORMATS`
    (EAN-13/8, UPC-A/E, Code128, DataMatrix), otherwise the `barcode-detector`
    ponyfill in a module Web Worker (`zxing-decoder.worker.ts`). The worker's
    `.wasm` is self-hosted at `public/vendor/zxing-wasm/<ZXING_WASM_VERSION>/zxing_reader.wasm`
    and so lands in the precache manifest; **when `barcode-detector`/`zxing-wasm`
    is upgraded, copy the new `node_modules/zxing-wasm/dist/reader/zxing_reader.wasm`
    into a new version folder** (`scan-decoder-selection.test.ts` fails on a
    hash mismatch). Turbopack also emits a raw copy of the worker source under
    `out/_next/static/media/` (unused; the real worker is a bundled chunk),
    which is why `tsconfig.json` excludes `out` and
    `scripts/generate-precache-manifest.ts` skips `.ts` files.
  - **Tauri macOS camera permission:** `src-tauri/Info.plist` carries
    `NSCameraUsageDescription`; Tauri 2 merges that file into the bundle's
    Info.plist automatically. The app is not notarized with the hardened
    runtime, so no `com.apple.security.device.camera` entitlement is needed;
    add one if signing with hardened runtime is ever turned on.
  - **Layouts (`lg` = 1024px), one cart UI:** below `lg`, `POSScanMode` is a
    fixed full-screen section (dark `ScanModeHeader`, camera panel, phone cart
    panel). At `lg` and up it replaces only the POS page's left column
    (`POSSystem` hides that column with `contents lg:hidden`, so phone state is
    kept, and the scan-mode section takes `lg:order-first`): light
    `ScanModeDesktopHeader` (back, "Point of sale", store, "Scan mode" chip, USB
    chip, sound, Exit scan mode), then the camera card (switch camera when more
    than one, Pause/Resume camera, which unmounts `BarcodeCamera` and so stops
    its tracks; toast bottom-left), the `ScanModeBarcodeInput` card (submits
    through `handleScannedCode(code, "manual")`, not deduped, on Enter or on
    Tab when it holds a code, so Tab-terminating scanners work while it has
    focus; Tab or Shift+Tab with an empty box moves focus as normal) and `ScanModeLog`
    (last `SCAN_LOG_LIMIT` = 10 outcomes, `HH:mm:ss`, `+n`, stock results,
    unknown codes in red with a Link action); the left area scrolls on its own.
    **The right column is the main POS `POSCartPanels` unchanged** (Current
    sale, customer chip, reseller toggle, rows, Add discount, Total, Request /
    Hold / Clear / Preview, Charge through the normal payment flow); scan mode
    has no desktop cart of its own. `POSSystem` passes `lineLimitNote` from
    `useCartLineLimitNote` to `POSCartPanels` only while scan mode is open, so
    `POSCart` disables + and shows "Only N in stock" there and the normal POS
    cart is unchanged. Decoding pauses while payment or the receipt is open.
    The phone cart (`ScanModeCart`, `lg:hidden`) keeps the design's fixed Total
    and Checkout footer but is built from the shared pieces: `POSCartItem` rows,
    `POSCustomerSelector` (with `showHeader={false}`, so "Current sale" and the
    count appear once, in the scan cart's header), and `POSCartDiscount` ("+ Add
    discount"). Not shared on the phone: the reseller toggle, reward
    redemption, VAT line and the Request / Hold / Clear / Preview actions (they
    stay on the main POS cart and drawer). `useMediaQuery(DESKTOP_MEDIA_QUERY)`
    is used only where behaviour differs (whether an unknown code blocks).
  - **Unknown codes, several matches and stock (phase 2):** the scan hook keeps a
    `sheet` (`unknown`, `link` or `matches`). While a sheet is open camera
    decoding pauses (`BarcodeCamera` `paused`; the stream keeps running) and
    the barcode box still works. On a phone an unknown code opens the
    "Barcode not in your products" sheet: Link to existing product and New
    product only for `manage_products`, Search (closes scan mode and focuses the
    POS search), Skip and keep scanning. On desktop an unknown code does not
    block; the toast and scan log offer Link. Link searches the in-memory POS
    products; picking one calls `linkBarcodeToProduct`
    (`lib/pos/link-scanned-barcode.ts`): the normal `update("products", id,
    { barcode })` write, so `_synced = 0`, a `_sync_queue` UPDATE, the audit log
    and query invalidation all happen as for any product edit (the server
    `Product` model is unguarded and `products.barcode` is only indexed, not
    unique). It refuses a code another non-deleted product in the active store
    already has (`BarcodeInUseError`, matching the product form's one-barcode-
    per-product rule), and a product that already has a barcode needs a
    "Replace and add" confirmation because `products` holds one barcode. After
    linking, the product goes through `resolveProductForCart` (same add-on and
    stock rules as a scan) and into the cart. New product opens the existing
    `AddProductDialog` with `initialData.barcode` from `POSScanModeHost`; the
    new product is not added to the cart (it has no stock yet). Several matches
    open a picker sheet in scan mode (the `BarcodeDisambiguationDialog` is now
    only used by the search box and the USB listener outside scan mode); the pick goes
    through `resolveProductForCart`. Cart rows at the stock limit show
    "Only N in stock" (amber) with + disabled.
  - **USB/Bluetooth scanners in scan mode (phase 3):** `POSScanMode` mounts its
    own `useBarcodeWedge` (same 50 ms gap, min length 4, Enter/Tab terminators)
    that routes bursts to `handleScannedCode(code, "hid")`, which is never
    deduped. The POS screen's wedge stays disabled while `isMobileScannerOpen`,
    so exactly one listener runs. The usual guards apply: bursts into any
    input (customer search, the Barcode box, which has its own submit) are
    left alone; a confirmed scan's Enter is `preventDefault`ed so it cannot
    press a focused Add or Checkout button; it stands down while any
    `[role=dialog]` is in the DOM (the scan-mode sheets are dialogs, and so is
    payment) and while the host passes `paused` (spot-source, add-on picker,
    New product). The first scanner burst of the app session, on the POS
    screen or in scan mode, sets `useHidScannerStore.seen`
    (`lib/hooks/use-hid-scanner-seen.ts`), which shows the "USB scanner ready"
    chip in both scan-mode headers; the hardware cannot be detected earlier.
    `searchInputRef` is optional on `useBarcodeWedge` for this second caller.
  - **Cart row surface:** `POSCartItem` takes `surfaceClassName` (default
    `bg-background`); the phone scan cart passes the white card surface. A highlighted
    line's inner row is transparent so the `bg-primary/10` tint shows (A-469).
- **Camera scanner dialog (`components/pos/camera-scanner-dialog.tsx`, product form and stock audit only since 2026-12-19):** a one-read modal on the same `BarcodeCamera` as scan mode (since 2026-12-19; `html5-qrcode` has been removed from the app). It mounts `BarcodeCamera` with `SCAN_FORMATS_WITH_QR` (scan-mode formats plus `qr_code`, which html5-qrcode used to read), maps its `onStatusChange` to the dialog's own starting / scanning / denied / error screens, offers torch (only when supported) and switch camera (only with two or more cameras), takes the first code, then unmounts the camera (stopping its tracks) and calls `onScanSuccess` and `onClose`. "Try Again" remounts the camera with a fresh key. On open it
  asks `navigator.permissions.query({ name: "camera" })`. `granted` starts the
  camera straight away; `denied` shows the denied screen; `prompt` keeps the
  "Enable Camera" screen, so the browser's own prompt only ever follows a tap.
  A throw (Firefox/older Safari reject the `camera` name) or no Permissions API
  falls back to a per-device `localStorage` flag (`cameraScannerAllowed`, set on
  the first successful start, cleared on `NotAllowedError`), so those browsers
  also skip the screen after the first grant; the flag is never trusted when the
  browser reports `prompt`.
  The permission read is cancelled by the effect cleanup, and
  `useBarcodeCamera` stops a stream that resolves after its effect was cleaned
  up, so strict mode's double effect leaves one camera running and closing
  mid-start leaves none. Tests mock only `getUserMedia`/`enumerateDevices` and
  `createScanDecoder` (`camera-scanner-auto-start.test.tsx`); caller tests use
  `__tests__/helpers/barcode-camera-stand-in.tsx`.
- **Keyboard-wedge scanners (`lib/hooks/use-barcode-wedge.ts`, wired in
  `components/pos/pos-system.tsx`, so it only runs on `/pos`):** a capture-phase
  `window` keydown listener collects printable keys arriving at most
  `WEDGE_MAX_KEY_GAP_MS` (50ms) apart and, on a key in `WEDGE_TERMINATOR_KEYS`
  (Enter, Tab) with at least `WEDGE_MIN_CODE_LENGTH` (4) characters buffered,
  calls the same `handleScanSuccess` as the search box. Only a confirmed scan's
  terminator is `preventDefault`ed and stopped, so the Enter cannot also click a
  focused product tile; the burst's characters themselves are not swallowed.
  It stands down for any `input`/`textarea`/`select`/contenteditable target,
  **including the POS search input, which keeps its own Enter path in
  `usePOSScan.handleKeyPress`** (exactly one path fires), for Ctrl/Alt/Meta
  chords, while any `[role=dialog]`/`[role=alertdialog]` is in the DOM, and
  while payment, receipt, scan mode, spot sourcing or the add-on picker is open.
  `handleScanSuccess` matches exactly (case-insensitive) on `barcode` or
  `batch_number`; no match shows a "No product found for barcode" error toast
  and leaves the cart alone.

## Service POS (Walk-In Services Alongside Physical Products)

- **Separate Tables & Data Isolation:**
  - Services are managed via dedicated `services`, `sale_services`, and `return_services` tables on both SQLite and MySQL rather than overloading `products` or `stock_batches`.
  - Services generate pure revenue in `sales` and detail line snapshots in `sale_services`. They never receive rows in `stock_movements`, `stock_batches`, or `sale_items`.
- **Historical Immutability:**
  - At checkout, `writeSaleTransaction` snapshots `service_name` and `unit_price` directly onto `sale_services`. Subsequent price or name changes in the `services` catalog never mutate past financial receipts.
- **Held service lines keep their quote:** recalling a held cart keeps a service's `unit_price` *and* its held `original_unit_price` (the catalog price when it was rung up); it never resets `original_unit_price` to today's catalog price, which would make a reprice look like a cashier override. The "catalog prices have changed" notice compares the catalog price to the held `original_unit_price`, so a cashier's own override is not reported as a reprice.
- **Mixed Cart Checkout:**
  - `usePOSCart` supports mixed carts with both `item_type: "product"` and `item_type: "service"`.
  - Services bypass inventory stock validation, out-of-stock gating, and spot-sourcing dialogs.
  - At payment execution, stock is decremented and recorded in `stock_movements` solely for physical items.
- **Returns & Refunds:**
  - Service returns insert into `return_services` and cleanly reverse revenue without creating phantom inventory restocks or damage write-offs.
  - A mixed return considers a sale fully refunded (`payment_status = 'refunded'`) only when all physical products AND all services on the sale have been completely returned.
  - Service completeness is read from SQLite after this return's `return_services` rows are written (`getSaleServices()`' summed `returned_quantity` against `quantity`), not from a caller-supplied list. The dialog used to pass a mapped list without `returned_quantity`, so a qty-2 service returned in two goes never reached `refunded` (pinned by `process-return-partial-services.test.ts`).
- **POS services query:** `usePOSData` reads services through `queryKeys.services.list()` with `getServices({ storeId: getActiveStoreId() })`, so a multi-store owner never sees another store's services or a cache from the store they just switched away from. `queryKeys.sales.transactionDetails` is tagged with `sale_services` and `return_services` so a service return refreshes an open receipt.
- **Views that list a sale's lines must read `sale_services` too.** `getCustomerTransactions()` (customer purchase history) counts and names service lines beside product lines (`customer-purchase-history-services.test.ts`). `sales.ts`'s `getRecentSales()`, `getSaleById()`, `getSaleByTransactionNumber()` and `getResellerCommissionSales()` do the same (A-365, `sales-history-services.test.ts`). All of them build the subqueries from `lib/db/queries/sale-line-summary-sql.ts`: `SALE_LINE_NAMES_SQL`, `SALE_LINE_COUNT_SQL` (lines, used by purchase history) and `SALE_UNIT_COUNT_SQL` (units, used by sales history, which always counted quantity); add a new view's summary there rather than hand-writing another `sale_items`-only subquery. The BI report (A-364) still reads `sale_items` only.
- **Clearing the cart:** `usePOSCart().clearCart()` calls `clearPOSCartContents()`, which empties the cart, discount, redeemed option and reseller state but keeps the cashier's chosen `discountType` for the next sale. `clearPOSCartStorage()` (store switch, logout) also resets `discountType` to `"fixed"` (`use-pos-cart-reseller.test.ts`).
- **Inventory Services Catalog (`/inventory/services`):**
  - Services are managed in the back-office inventory hub under the `Services` tab (`/inventory/services`) alongside `Catalog` (physical products).
  - Every role reaches the tab (the Inventory nav is not role-gated), so writes reuse the product catalog's permissions: add/edit (including `?action=add`) needs `manage_products` (`canManageStockBatch`), delete needs `delete_products`. With default groups that is owner/admin and manager for all three, specialist for add/edit only, and sales_staff/auditor read-only. Without the permission the buttons, the empty-state action and the dialog itself are not rendered (`services-database-permissions.test.tsx`).
  - `createService()` throws when `store_id` is empty, and the dialog shows that message: a storeless service was never pulled by any other till and the server could not scope its edits (the server now backfills and guards it too; see `laravel-server/AGENTS.md`, "Service POS & Sync Engine Scoping").
  - Cashiers in POS remain focused strictly on ringing up sales. The POS Services tab includes an `EmptyState` with a direct link to `"Manage Services in Inventory"`.
- **Unified POS Search Bar:**
  - The top search bar in `POSLayoutHeader` is the single search input for the entire POS, dynamically adapting its placeholder and search target to the active tab (`Products` vs `Services`).
  - Redundant duplicate search bars inside the Services tab are removed on desktop, leaving only a mobile input on small screens.

## Fonts are self-hosted (2026-11-14)

`app/layout.tsx` in both `client/` and `web/` loads Inter (`--font-sans`) and
Montserrat (`--font-heading`) with `next/font/local` from `app/fonts/*.woff2`
(the variable, latin-subset files from the Fontsource packages, SIL Open Font
License). They used to come from `next/font/google`, which fetches the fonts
from Google at **build** time: a flaky runner network failed the dev deploy
("Module not found ... font/google"), and `client/` is an offline-first PWA, so
the fonts now ship inside the build. Nothing requests `fonts.googleapis.com` or
`fonts.gstatic.com`, at build time or in the browser (`web/out` and `client/out`
contain neither host). To change a font, drop a new woff2 into `app/fonts/` and
update the `localFont` call; do not reintroduce `next/font/google`.

## TanStack Query runs offline-first (2026-11-14)

`lib/query-client.ts` sets `networkMode: "offlineFirst"` for every query. The
TanStack default (`online`) refuses to start a query while the browser has
reported offline, and nearly every query here reads the local database, so a
till that went offline mid-session showed an empty Cycle Count sheet for any
product list it had not already cached (reproduced in a browser; firing the
`online` event made the rows appear). A device that **cold-started** offline
never had the problem, because `onlineManager` only learns about offline from
the browser's `offline` event. With `offlineFirst` the first attempt always
runs, so local reads work in both cases; a query that calls the API tries once
and, if that fails while offline, holds its retries until the browser is back
online (it does not retry-spam). `networkMode: "always"` was rejected as a
default because it would keep retrying API queries while offline. Mutations keep
their own default (an offline checkout was checked and completes).
`__tests__/query-client-offline-first.test.ts` pins both behaviours.


## Purchase order list visibility and line edits (2026-11-15)


## Product images (2026-11-14)

Design, env vars and failure modes: `docs/PRODUCT_IMAGES_DESIGN.md`; server rules in `laravel-server/AGENTS.md`, "Product images".

- **Visibility comes from the server.** `lib/product-images/config-store.ts` holds `GET /app/product-images/config`, fetched once per session (first `useProductImageConfig()` mount, online and signed in) and cached in `localStorage` (`STORAGE_KEYS.productImageConfig`) keyed by the API base URL, so images render offline and a server switch does not inherit another server's CDN. Disabled means: no Image section, no row thumbnails, no settings toggle, and POS tiles render exactly as before.
- **`products.image_key` is written locally only by `useProductImageUpload`**, with a raw `execute()` that does not queue a push: the server owns the column and strips it from every push, and the next pull brings the same value. Do not route it through `update()`.
- **`<ProductImage>`** (`components/products/product-image.tsx`) is the one renderer: CDN URL from config + key, fixed box, `loading="lazy"`, `crossOrigin="anonymous"` (the service worker needs a CORS response to cache it), category icon on no key, disabled feature, `showImage={false}` or a load error. A new key retries after a failed one.
- **The upload path** (`lib/hooks/use-product-image-upload.ts`): `compressProductImage()` (`lib/product-images/compress.ts`: non-image or >5 MB rejected, fit in 512x512, WebP stepping quality down to <=120 KB, JPEG when the browser cannot encode WebP, refused above the server's `max_bytes`) → presign → `PUT` to the upload URL → confirm → local write. Offline it refuses before any request with `OFFLINE_IMAGE_MESSAGE`; product saving never depends on it.
- **Service worker:** product image requests (destination `image`, path `/stores/*/products/*/*.{webp,jpg,png}` on any origin) are cache-first in `dumosrx-product-images-v1`, trimmed to the newest 500, and exempt from `activate()`'s cache cleanup. Keys are immutable (a replacement gets a new key), so there is no revalidation. `CACHE_VERSION` was deliberately not bumped: the shell's strategy is unchanged. Tauri does not run the service worker and relies on the webview HTTP cache.
- **Zoom and fallback.** `<ProductImage zoom="full"|"overlay">` opens `ProductImageLightbox`; the POS tile uses `overlay` (hover-centred button, corner on touch) because the tile is itself a button. The icon fallback gets `productName` so it uses `getProductIcon`.
- **`stores.pos_show_product_images`** (default 1) is the Register Configs toggle "Show product images in POS grid"; it is only listed while the feature is enabled. The POS tile reads it from `storeProfile` directly.
- **The catalog detail panel now shows the live list row** (`product-database.tsx` resolves the selected product by id from the current list), so an image change, or any other edit, shows without reselecting.
- The Orders tab shows every PO to anyone holding `view_activity_log`,
  `manage_purchase_orders` or `receive_purchase_orders`; only holders of none of
  them see just their own (`ordered_by`). The filter used to key on
  `view_activity_log` alone, which managers and custom stock roles lack.
- `createPurchaseOrder` and `createImmediatePurchaseOrder` now stamp
  `ordered_by` with the signed-in user. Before this, no client ever wrote it, so
  the own-orders filter matched nothing and POs older than this change keep a
  NULL `ordered_by`. Those stay visible only to the all-orders roles above;
  drop that caveat once no store has NULL `ordered_by` rows.
- A pencil beside each PO line's name opens the catalog's product edit modal
  (`POEditProductDialog`, reusing `useAddProduct`); a rename is copied onto the
  draft's lines for that product. Lot/Batch sits after Expiry in the ledger.
- `app/globals.css` floors text fields at 16px on iOS (`-webkit-touch-callout`
  guard): sub-16px inputs such as `text-[13px]` made iPhone Safari zoom in on
  focus. Pinch-zoom itself stays enabled (WCAG 1.4.4).
- New lines are prepended, so the row just added is always in view.
- The edit screen's "Save changes" button appears only while the draft differs
  from its last-saved snapshot and keeps the user on the page; "Save" still
  saves and returns to the order.
- `DatePickerInput` records the value it last emitted, so a parent echoing `""`
  for an incomplete date no longer wipes the half-typed text.

## Product icons (2026-11-16)

- `getProductIcon(category, name)` in `lib/constants/product-icons.ts` picks the
  POS tile icon. The category decides a family (health, beauty, food) and the
  product name refines the icon only through rules of that family, so "carrot"
  in a soap or lotion stays a soap or lotion. When the category matches no
  keyword, the name rules of every family apply before the hash fallback.
- Category keywords of three letters or fewer match whole words only (`ear`,
  `eye`, `pet`, `tea`), so "carpet" is not a pet. Keywords were extended from the
  production category list of 2026-11-16 (perfume, lotion, wash, soap, scrub,
  spray, wipes, pasta, sweet, machine, uncategorized and others). The
  storefront's own mapping in `web/lib/storefront-categories.ts` is separate.
- Name rules were tuned on the production catalogs of 2026-11-16 (drugs,
  cosmetics, toiletries, perfume, provision, beverages): antimalarial, antibiotic
  and vitamin brands, gummies, detergents, insecticides, air fresheners, stationery
  and the usual food and drink brands, including the misspellings stores type
  (`bodyspary`, `spagheti`, `bisciut`, `youghort`). The category and product
  suggestions in `lib/constants/suggestions.ts` were extended from the same data.

## Mobile keyboard handling, payables due (2026-11-15)

- `useKeyboardViewport` ignores a pinch-zoomed viewport (`visualViewport.scale` above 1.05), so zooming in is not mistaken for the keyboard. `getProductIcon` caches its result per category and name.
- `useKeyboardViewport` also toggles `data-keyboard-open` on `<html>` while the
  keyboard covers more than 120px. `ResponsiveModal` uses it to hide the
  description and tighten header and footer, and the Add Product sheet hides
  its Cancel button, so the form keeps room above the keyboard.
- `useNumberInputWheelGuard` (mounted in `DashboardLayout`) blurs a focused
  `type="number"` input when the wheel or a trackpad swipe passes over it, so a
  stray scroll cannot change a quantity. Arrow keys still step the value.
- `useKeyboardViewport` (mounted once in `DashboardLayout`) publishes
  `--vv-height`, `--vv-top` and `--kb-inset` from `window.visualViewport` and
  scrolls a focused field to the centre. Full-screen takeovers use the
  `.fixed-visual-viewport` class so they track the visible area, and pad their
  scroll area by `var(--kb-inset)` so the last field clears the keyboard.
  iOS Safari does not resize the layout viewport; do not rely on `100dvh`.
  Do not set the viewport `interactiveWidget` to `resizes-content`: it stacks
  with vaul's own input repositioning (the assistant drawer) and leaves the
  drawer shifted with a blank gap under the input.
- `ResponsiveModal` takes `swipeToDismiss={false}` for forms: drag only from
  the grab handle, outside tap blocked; X and Esc still close.
- A PO due date drives `getPayableDueState` (`lib/utils/payables.ts`): overdue
  once past, "due soon" within 3 days. Only unpaid, non-draft orders count. It
  feeds the notification bell and an order badge.

## Catalog actions, product form and camera (2026-11-17)

- The catalog toolbar has one "Product actions" menu (`product-database-filters.tsx`)
  instead of separate Print labels, Import, Export, Online and Manage buttons.
  `useImportExportActions` and `useBulkShowOnlineActions` return
  `{ menuItems, overlays }`: the items go inside the menu, the dialogs and
  loading overlay render outside it, so their state survives the menu closing.
  Below 640px `ProductActionsMenu` opens a vaul `Drawer` bottom sheet instead
  (the hooks also expose `renderSheetItems(close)`). Until `useHydrated()` is
  true it renders the desktop DropdownMenu trigger, whose `sm:` classes already
  look right at every width, so wide screens never flash the mobile button.
- `EditProductPencil` sits after the product name in catalog rows and PO line
  items. It opens the edit modal directly, shows on row hover (parent needs
  `group`) and stays visible on touch devices. The "No Generic" badge is gone.
- The Add/Edit Product form (redesigned 2026-12-09 from
  `refs/UI-UX-focused-redesigns/new-product-modal-redesign-091226`, all store types):
  title `New <noun>` / `Edit <noun>` where noun is `t("product")` lower-cased, or "add-on"
  while `isAddon`; new-item subtitle "Only the name is required. You can fill in the rest
  later." Sections in order, each its own component under `components/products/`:
  1. `ProductKindPicker`: "What are you adding?" native-radio cards (`t("product")` / Add-on,
     sets `isAddon`, saved as `is_addon: 1 | null`). Shown only for restaurants or items already
     `is_addon`; the Add-on card is disabled while linked add-ons exist (save also blocks it).
  2. Basics (`product-basic-info-fields.tsx`): Name (`ProductCombobox`) with a Scan barcode
     button beside it (opens `CameraScannerDialog`) and `NameFieldStatus` under it (size helper,
     or the autofill summary with Undo, or the in-catalog / barcode-owner notice; see "New
     product smart detection"); Selling price (placeholder "e.g. 1500", lighter than a value)
     (`CurrencyInput`, add-on default-price helper); category with `CategoryQuickPicks`
     (top 5 categories by product count, last-used first).
  3. Stock (`product-stock-fields.tsx`): a radio segment worded by `terminology(storeType)` (`stock_not_counted` | `stock_counted`: "Not counted | Counted in stock", Fashion "Made to order | Ready-made", Restaurant "Made fresh | Packaged or bottled", with shared `stock_*_hint` helper text; an add-on always uses the neutral General wording, in the form, the catalog row and the detail card) that
     sets `trackStock` (`track_stock: 0 | null`). Hidden for tracked pharmacy items (a legacy
     untracked pharmacy item can switch back once); the not-counted choice is disabled while stock is
     on hand ("Sell or adjust the remaining stock to zero first."). a not-counted item shows
     Estimated cost per item (`default_cost_price`, blank = `NULL`, 0 kept) plus a Profit per
     sale tile from `profitPerSale()` (hidden for blank cost or zero price) and the Expenses
     double-count note. a counted item shows `ProductPackagingFields`: Sold and counted in
     (`base_unit`, default "Unit"), Bought in (`bulk_unit`, optional), a pack-size field
     labelled by `perBulkLabel()` (e.g. "Bottles per crate", "Units per bulk" when blank) and
     "Warn me when stock falls to N <units>" (`reorder_level`), then an optional "Maximum stock"
     (`max_stock_level`, blank = `NULL`). `maxStockLevelError()` in `add-product-form-state.ts`
     refuses a maximum that is not a whole number or is below the restock point, and
     `saveProductToLocalDb` stores anything else that is not a whole number >= 0 as `NULL`.
     Hidden values stay in form state and are saved unchanged. The catalog's inline restock-point
     edit (`saveReorderLevel` in `use-catalog-quick-edits.ts`, which also holds the category and selling-price savers) runs the same check and toasts instead of saving
     a restock point above the product's maximum. The product detail panel's stock card
     (`product-overview-cards.tsx`) reads "Reorder at N · Max M" when a maximum is set, with no extra
     permission check, like the restock point beside it. `ProductStockInfo` is not mounted anywhere.
  4. Add-ons (`MenuItemAddonFields`, restaurants only, hidden while `isAddon`): a table of
     linked `product_addons` (`MenuItemAddonRow`: price on this dish = `price_override`,
     blank uses the default; move up/down sets `sort_order`), "Link an add-on" select,
     "Create a new add-on" (`MenuItemAddonQuickCreate`: name + default price, saved at once
     through `useSaveProductMutation` with `buildProductPayload()` as an untracked
     `is_addon = 1` product, then linked), "Copy from another item" and "Apply to menu
     section". Links save atomically with the parent's pre-generated UUID.
  5. More details (`product-additional-details-fields.tsx`): a collapsed card (`inert` while
     collapsed, state in `STORAGE_KEYS.productFormDetailsOpen`) whose header shows a status
     chip ("N filled · Barcode added · Online: shown/hidden", N = autofilled More details fields). It holds Size or Strength / Size, the size
     group (`variant_group`, restaurant/fashion/beauty/general), pharmacy Dosage Form and
     Generic Name (full width), `ProductBarcodeField` (automatic lookup, "Look up again" only after a
     failed or empty lookup, camera), Manufacturer and Reg. No (hidden
     for restaurants, values kept), Where it's kept (`location`), pharmacy Rx/controlled
     switches and Show on online store. Storefront listing-cap checks reserve slots
     atomically by distinct `variant_group` + ungrouped items (`useSaveProductMutation`,
     `useBulkShowOnline`).
  `AddProductDialogFooter` holds Cancel (desktop), Save & add another ("Add & next" on
  mobile) and the primary `Add <noun>`; the form handles Cmd/Ctrl+Enter (save) and
  Shift+Cmd/Ctrl+Enter (save and start another) and the footer shows that hint on desktop.
  The payload is built only by `buildProductPayload()` in `add-product-form-state.ts`.
  The redesign uses visible labels and helper text; the older fields that remain
  (pharmacy fields, size, location) still use `FieldLabel` with a `HintTooltip`.
- Pharmacies use the plain "Category" label (`store-terminology.ts`).
- `CategoryCombobox` takes `lastUsed` and pins it first while the field is
  empty. Saving a new product stores it in `STORAGE_KEYS.lastProductCategory`;
  "Save & Add Another" also keeps the category in the cleared form.
  While the field has a value (and is not disabled) it shows a "Clear
  category" X (`HintTooltip`, 1000ms) that calls `onValueChange("")`, keeps
  focus in the input and closes the list so the quick-pick chips stay
  reachable; the input gets `pr-8` so long names never run under it. Category
  is optional in all three callers (product form, receive-category editor,
  service form): an empty value saves as no category, so there is no
  validation to trigger (2026-12-10).
- `ProductCombobox` hides a global suggestion whose name already matches a
  catalog product (case-insensitive).
- `CameraScannerDialog` does not enumerate cameras before starting: it asks
  for `facingMode: environment` (or the remembered camera) straight away and
  lists cameras after the stream is up (for the switch button). When permission
  is granted or remembered it shows "Starting camera..." and never the
  permission wait.
- POS product card image area is `h-12 sm:h-20`; the virtualized grid's row
  estimate is `120` / `164` to match.

## PO details panel (2026-11-17)

- `PurchaseOrderDetails` follows `refs/UI-UX-focused-redesigns/po-panel-redesign-v3`.
  The header carries the status badge and a "More actions" menu (`PoOrderMenu`):
  Edit order (sent orders only), Download PDF, Delete order… (draft and sent).
- The footer (`PoDetailsFooter`) never has more than two buttons. Draft: Edit +
  Mark as Sent (or Receive Goods for an immediate purchase). Sent: Download PDF +
  Receive Items. Partially received: Download PDF + Receive Remaining. Received:
  Download PDF and a "locked" note. Edit stays gated to `pending`/`sent` (see the
  partial-receipt note above); on a draft it is the footer's Edit button, on a
  sent order it lives in the menu.
- Line items (`PoLineItems`) show `qty × unit cost` and, once any receiving has
  happened, a per-line progress bar. `PoStatusTimeline` is a horizontal stepper;
  an immediate purchase skips the Sent step.
- The PDF download is `usePoPdfDownload`; it keeps the lazy `@react-pdf/renderer`
  imports, which `heavy-dependency-laziness.test.ts` pins.

## Barcode metadata lookup is an outbound call (2026-12-01)

`lookupBarcodeMetadata()` (`lib/utils/barcode-product-lookup.ts`) first checks other stores' products in local SQLite, then calls the public Open Beauty Facts and Open Food Facts product APIs (`BARCODE_LOOKUP_ENDPOINTS` in `lib/constants/barcode-lookup.ts`, overridable with `NEXT_PUBLIC_BARCODE_LOOKUP_URL`). Only the barcode digits leave the device. It must never slow or break scanning:
- It runs only from the product form, through `useBarcodePrefill`: automatically (debounced) once Name or Barcode holds a valid GTIN, at once after a camera or wedge scan, and from "Look up again" after a failed lookup. It fills only empty fields.
- One `BARCODE_LOOKUP_TIMEOUT_MS` (3s) deadline covers every endpoint and candidate code together, raced against the fetches, so a registry that ignores the abort still cannot hold it.
- Offline (`navigator.onLine === false`), an empty or malformed code, a network error, a non-200 or unparseable answer all return `null`; the Barcode field then says "No match found — you can still save" (or "Couldn’t look up — you can still save" offline). Pinned by `__tests__/barcode-lookup-resilience.test.ts`.

## Duplicate products (2026-11-17)

- Names are not unique on purpose: two real products can share a name and
  differ by strength/size. `findDuplicateProducts` (`lib/utils/duplicate-product.ts`)
  calls a product a duplicate only when the trimmed, case-insensitive name AND
  strength match (both empty counts as a match). The Add/Edit form then shows an
  inline warning under the name field; saving is still allowed.
- A barcode is different: the same non-empty barcode on a second product is a
  validation error, because scanning at the till has to resolve to one product.
- The check runs on this device's local catalog (`getProductList`, which now
  also selects `barcode`). Two offline tills can still each create the same name
  or barcode before syncing; there is no server-side uniqueness rule, so this is
  a guard against typing mistakes, not a guarantee.

## Cycle-count draft catalog reconciliation (2026-11-17, A-259)

- `reconcileAuditDraftWithCatalog()` (`components/stock-batch/audit-reconciliation.ts`) reconciles a resumed draft against live catalog products on load and refetch.
- Products created since the draft was saved are appended to the sheet as uncounted rows so they can be audited without discarding the in-progress draft.
- Products soft-deleted from the catalog are pruned from the sheet if uncounted, or marked `isDeleted: true` if previously counted.
- `selectAdjustedAuditItems()` and `toStockAuditSubmissions()` exclude `isDeleted` rows, preventing adjustments against deleted products. `AuditLedgerRowCells` renders a "Deleted" badge and disables inputs for deleted rows. Uncounted live rows have their system stock and prices refreshed from live catalog data.

## Uncategorized products filtering (2026-11-17, A-187)

- Products without an assigned category (`category_id` or `category_name` is null or empty) are labelled "Uncategorized" in tables and POS cards.
- Both the POS category tab bar (`usePOSProductFilter`, `pos-category-filter.tsx`) and the Catalog filter bar (`product-database.tsx`, `product-database-filters.tsx`) use `UNCATEGORIZED_CATEGORY_VALUE = "__uncategorized__"` from `client/lib/constants/categories.ts` as a reserved filter sentinel.
- When any product in the active catalog has no category, the "Uncategorized" filter option is dynamically appended to category choices. Selecting it filters to rows where `category_id` or `category_name` is empty. The sentinel is never stored in the database or sent to the server.

- The catalog's Inventory filter has a "Possible Duplicates (N)" option. `findDuplicateProductIds`
  returns every product sharing a name+strength or a non-empty barcode with another, and
  `matchesCatalogStatus` (`components/products/catalog-status.ts`) holds all the status-filter rules.
  It is the way to find duplicates that offline tills created before they synced.

## Sentry identity (2026-11-17)

- Every client event carries the store and the staff member: tags `store_id`, `store_name`, `store_type`,
  `staff_name`, `staff_role` plus the Sentry user (`id`, `username`, `name`, `role`), all set in one place,
  `applySentryIdentity` (`lib/utils/sentry-identity.ts`), called from `StoreProvider` whenever the signed-in
  user or the store profile changes. It used to be set only inside the login call, so a till restoring a saved
  session after a reload sent events with no user at all (DUMOSRX-CLIENT-2J had none).
- Tags show in Sentry's alert emails and can be searched (`store_name:"..."`); they are the staff member's name
  and the store's name, never an email address or PIN.

## Service categories (2026-11-17)

- `services.category` stays free text; there is no services category table and no schema change.
  Service categories are deliberately separate from product `categories` so "Consultation" never
  appears in the product category picker or product filters.
- The service form uses `CategoryCombobox` with its `options` prop (the distinct categories of this
  store's services, via `useServiceCategories`), and saves through `resolveServiceCategory`, which
  reuses an existing spelling when only case or spacing differs. Case variants already in the data are
  grouped by `groupServiceCategories` under their most-used spelling; stored values are not rewritten
  until someone renames the category (`renameServiceCategory`, `clearServiceCategory` update each
  service through the sync-aware `update()` helper, scoped to the active store).
- The services tab has a "Services actions" menu beside the search (`ServicesActionsMenu`, same place as the
  catalog's Product actions): "Export services list" (CSV/XLSX/PDF of the rows on screen, gated by
  `export_product_list`) and "Manage categories", which opens Settings → Categories on its Services tab
  (`/settings/categories?type=services`). That page (`CategoriesTabs`) has Products and Services tabs; the
  Services tab is `ServiceCategoriesCard`, the rename/remove manager. The services list and its category
  cells follow the store's capitalisation setting like the product catalog.
- Backward compatibility (§11): nothing about the stored shape changed, so older bundles keep working;
  they just keep their free-text input.

## Services parity with products (2026-11-17)

- **Inventory services table** sorts by any header (name, code, category, price, status) with the shared
  `useSortableData` + `SortableHeaderCell`, like the product catalog. The mobile cards follow the same sort, so the order holds when the viewport crosses 640px.
- **POS services tab** uses `POSCategoryFilter`, the products tab's chip row (outlined when inactive), and
  each service card draws `CategoryIcon` from its category, the same matcher the product cards use.
- **Recent Sales "Sale Type"** offers Product, Service, Reseller and Store Markup. `getRecentSales()` returns
  `has_product_lines`/`has_service_lines` (`SALE_HAS_*_LINES_SQL` in `sale-line-summary-sql.ts`, live lines
  only); `matchesSaleTypeFilter()` (`lib/utils/sale-type-filter.ts`) applies the choice, and a mixed sale
  matches both Product and Service.
- **Recent Sales customer names** are shown through `capitalizeWords()` ("chidimma mgbeke" reads
  "Chidimma Mgbeke"); the stored name and the search keep the original text.
- **Activity Log for services.** Create, edit and delete go through `insert()`/`update()`/`softDelete()`, so
  each writes an `audit_logs` row; the log reads them as "Created a service" and so on (`describe-activity.ts`).
  `updateServiceDetails()` adds `previous_price` to the UPDATE row when the price actually changed, so a price
  change shows old and new (`service-inventory-tab.test.ts`). Product price edits still log only the new price
  (`docs/KNOWN_BUGS.md`).

## Mobile keyboard and touch targets (2026-11-17)

- While the on-screen keyboard is open `useKeyboardViewport` sets `data-keyboard-open` on `<html>`. Secondary chrome hides with the `[[data-keyboard-open]_&]:hidden` variant: the PO vendor summary bar, the Add Product "Save & Add Another" button and the dialog description. New forms should do the same so the field being typed in and its results keep most of the visible height.
- Touch sizing is applied in the shared primitives with Tailwind's `pointer-coarse:` variant (Button 40-44px, Select trigger, Tabs pill). Bare text links and small buttons keep their look and grow only the hit area with `pointer-coarse:-my-3 pointer-coarse:py-3`.
- A product name in a mobile list row wraps to two lines (`line-clamp-2`) instead of clipping; `truncate` on a flex container does not ellipsise its children.
- `e2e/mobile-ux.spec.ts` guards this at 375px: no sideways scroll on the main routes, wrapped catalog names, 40px+ primary buttons, and the POS search, Add Product name field and PO item search staying above a simulated 300px keyboard (it fakes `visualViewport.height`, which is how iOS and Android Chrome report an open keyboard).

## Retail value beside inventory value (2026-11-17)

- A store that does not enter cost prices (Cutis) sees an Inventory Value of 0, because the cost figure is
  `SUM(quantity * cost_price)`. `getStockBatchStats` now also returns `total_retail_value`:
  per product, on-hand quantity (all non-deleted batches of this store, floored at zero) times
  `products.selling_price`. It is a projection, not an accounting figure, and it is separate from the three
  cost-based value computations above, which still must agree with each other.
- `describeStockValue()` (`lib/utils/stock-value-display.ts`) decides what the dashboard Inventory Value card
  and the inventory overview card show: cost value with a "Worth X at selling price" caption when costs exist;
  the selling-price value with "At selling price (no cost prices set)" when the cost value is 0.
  The BI dashboard and the valuation report are still cost-only.

## Mobile PWA layout, branding, and drawer conventions (2026-11-22)

- **`BrandLogo` theme tinting (`components/ui/brand-logo.tsx`)**: Renders `/logo.png` and `/logo-icon.png` (transparent backgrounds) with CSS `mask-image` + `bg-primary` instead of `--logo-filter` `hue-rotate()`, avoiding purple hue drift against bluish `--primary` themes on auth/lock screens and sidebars.
- **Viewport lock & bottom sheets (`dashboard-layout.tsx`, `use-keyboard-viewport.ts`, `drawer.tsx`, `responsive-detail-panel.tsx`, `catalog-detail-panel.tsx`)**: `DashboardLayout` stays pinned with `fixed inset-0 overflow-hidden` and resets `window.scrollTo(0, 0)` on route changes and keyboard close; `Drawer` sets `shouldScaleBackground = false` by default and uses `bg-muted-foreground/30` for visible drag handles; `ResponsiveDetailPanel` gives mobile `DrawerContent` an explicit `h-[88dvh]` so `CatalogDetailPanel` tabs scroll cleanly to safe-area padding.
- **Mobile navigation, flow layouts & haptics**: `PrescriptionList` switches to flow cards below `1024px` (listed in `responsive-table-breakpoint-convention.test.ts`) and `PrescriptionManagement` portals `NewPrescription` to `document.body` at `z-[60]` (above `z-50` shell nav, so `PopoverContent` and `SelectContent` use `z-[70]` to stay clickable above it); `ReportCenter` hides its duplicate title and outer wrapper `Card` below `lg`; `HeaderStoreSwitcher` opens a `Drawer` bottom sheet below `768px`; `NeedsAttention` (including "View batch") and `FastMovers` pass `onSelectProduct` into `StockOverview` to open `CatalogDetailPanel`; `triggerHapticFeedback()` (`lib/utils/haptics.ts`) falls back synchronously to a hidden `<input type="checkbox" switch>` label click on Apple touch devices lacking `navigator.vibrate`.

## Business Info settings page (2026-12-09, revised 2026-12-10)

`app/(dashboard)/settings/[tab]/panels/business-info-panel.tsx` drives a view/edit page through `useBusinessInfoEditor` (`hooks/use-business-info-editor.ts`). Everything on the page is the current store's own `stores` row: no field is shared across branches, so the copy says "Used by this store only".

- **View mode** renders `ProfileCompletenessCard`, then one `BusinessProfileView` card ("Business profile": identity and logo, Contact, Registration & tax) whose last, tinted group is `StoreSettingsGroup` (`store-settings-group.tsx`, "Store settings": PCN premises licence for pharmacies, Loyalty program, Include retail items in suggestions for pharmacies), then `TaxCurrencySection` ("Tax & currency", pattern B) and `BusinessVerticalCard` ("Business type"). The contact-specialist card moved to Billing and the storefront card to Online store in the 2026-12-10 revamp. **Edit mode** renders only `BusinessProfileEditForm`, which edits the profile fields only.
- **Registration number** is labelled "Business registration number" with the helper "Your company or business registration number, if you have one" and no placeholder, because the CAC wording is Nigeria-only and Cameroon stores exist. The column stays `registration_number`.
- **Completeness** (`lib/business-profile-completeness.ts`) is the one count used by this page, the dashboard `StoreProfileChecklistDialog` and the Finish setting up Business info row. It counts saved, trimmed values: name, logo, address, phone, email, business registration number (`registration_number`), TIN (`tax_number`), plus PCN licence (`pcn_license`) for pharmacies, giving 8 items for pharmacies and 7 otherwise. Callers pass `normalizeStoreType(store_type)`, so a store with no saved type counts as a pharmacy everywhere. The card hides at 100%. "Complete profile" and each "+ Add ..." link call `focusField(fieldId)`, which opens edit mode with that input `autoFocus`ed. `pcn` opens the inline PCN editor instead. The checklist dialog rows link to `/settings/business-info#<fieldId>` from the same items.
- **Deep links:** a URL hash naming a profile field id (`store-name`, `address`, `phone`, `email`, `registration-number`, `tax-number`, `business-logo`) opens edit mode, and `#pcn` opens the PCN editor inside the Business profile card. The hash is read with `useSyncExternalStore` so SSR renders view mode.
- **Saving:** "Save changes" still calls `handleSaveProfile` (same full payload) inside `withRestriction`, and it leaves edit mode only if the save ran. Save is disabled while the business name is blank. Cancel with edits (`isDirty` compares the six text fields to `storeProfile`) opens `DiscardChangesDialog`, an AlertDialog. Logo upload and remove still write at once through `handleLogoUpload`/`handleRemoveLogo`, which the form's helper text states.
- **Leaving with unsaved edits:** while editing with changes the editor registers through `useUnsavedEdit`, so a reload or tab close gets the browser's `beforeunload` prompt and `UnsavedEditsGuard` (mounted in `DashboardLayout`) asks before a same-origin link or browser Back. `settings-client.tsx` wraps the header back button and the settings tab rail (`Tabs onValueChange`) in `leaveSafely`, which opens `DiscardChangesDialog` when `hasUnsavedEdits()`; Discard calls `discardAllUnsavedEdits()` and `resetToSaved()` and then navigates. Not guarded: programmatic navigation started elsewhere (idle auto-lock, logout, session expiry, a forced PWA reload after a deploy).
- **Refetches keep edits (A-460):** `useSettingsForm` holds every settings field in one state object. On a new `storeProfile` it moves a field to the fresh value only when the field still equals what the previous profile gave it, so a sync refetch or logo upload never overwrites typed text and untouched fields follow fresh data. `resetToSaved()` puts every field back to the saved profile.
- **Store settings** write straight away through `updateStoreProfile` with only their own field (`pcn_license`, `loyalty_program_enabled`, `show_retail_suggestions`), wrapped in `withRestriction`, and flash a "Saved" pill in the group header. They stay operable in view mode. Loyalty is still plan-gated (`canAccessLoyaltyProgramPlan` shows the upgrade toast). PCN and retail suggestions still show only for pharmacies.
- **Business type card** (`business-vertical-card.tsx` and `business-type-dialog.tsx`): shows the current `STORE_TYPES` entry with its icon, "Applies to <store name>", and a Change button. Change opens a `ResponsiveModal` (Dialog on desktop, Drawer below 768px) listing all 13 types in `STORE_TYPES` order, two columns from `sm`, one below, inside `ResponsiveModalBody`. The current type carries a "Current" pill, the choice is an `aria-pressed` button with a check, and Continue stays disabled until a different type is chosen. The confirm step reads "Switch from X to Y?" and lists `describeStoreTypeSwitch(from, to)` (`lib/store-type-switch.ts`): label changes from `terminology()`, Prescriptions leaving or joining the menu, pharmacy stock tracking (client save and the server `ProductBehaviourGuard` turn `track_stock` back on), the PCN licence, restaurant add-ons (`is_addon` cleared on the next save outside a restaurant), and that products, sales, customers and reports are kept. "Switch to Y" still calls `handleSwitchVertical`, which writes only `{ store_type }` through `updateStoreProfile`; the row syncs like any `stores` change and other devices of the store pick it up on their next pull. There is no extra permission check: the card is reachable only through the Business info page, which needs `manage_store_settings` and is closed to on-till inspections. `store_type` is per store, so the copy never claims the change reaches other branches.
- **Phone** stays free text with no fixed `+234` prefix, because there is no store-country field and Cameroon stores exist.


## Settings structure (2026-12-10 revamp)

- **One nav config:** `components/settings/settings-nav-items.ts` (`SETTINGS_NAV_GROUPS`: `account`, `branch`, `device`, `support`, `danger`) feeds both the desktop rail (`settings-tab-nav.tsx`) and the mobile list (`settings-mobile-menu.tsx`), plus page titles (`settingsTabLabel`). Panels are mounted in `app/(dashboard)/settings/[tab]/settings-panels.tsx`; `settings-client.tsx` only lays out the rail, header and dialogs. Branch pages show the active branch name above the title; Billing carries an "Owner and billing access" chip and Data & sync a "This device" chip. The `support` group has no header: Help & support (`help-support`, every role) sits above Danger zone, with Diagnostics below it for support sessions only.
- **Slugs and redirects:** `lib/constants/settings-tabs.ts` holds `ALL_SETTINGS_TABS`, `SETTINGS_TAB_ALIASES` (old slug to new: `personal-info`/`account` to `my-profile`, `store` to `business-info`, `general` to `appearance`, `alerts`/`notifications` to `stock-alerts`, `register-configs` to `checkout`, `product-units` to `units`, `receipt-settings` to `receipts`, `data`/`cloud` to `data-sync`, `system` to `app-updates`) and `resolveSettingsTabAlias`. `useSettingsTabResolution` `router.replace`s an alias to its new URL, keeping the query and hash, and `/settings/cloud` still opens the cloud-link dialog when unlinked. `generateStaticParams` emits every new slug and every alias, so the static export still has a page at each old URL.
- **Gates:** `canAccessSettingsTab(tab, isAdmin, hasKey, { inspecting, impersonating })`. Billing needs `manage_billing`, which `hasPermission` grants the owner implicitly and no built-in role by default (DEC-015; the server enforces the same rule). Help & support is open to every role. Online store needs `manage_online_store`; Checkout, Receipts, Business info and Branches need `manage_store_settings`; Payment methods `manage_payment_accounts`; Data & sync `backup_restore_data`; App & updates `manage_device_settings`; the rest fall back to `isAdmin`.
- **Billing history dates (A-519, 2026-12-27):** `billing-history.tsx` renders each row's `created_at` (ISO-8601 UTC, additive) with `formatDateSafe(created_at, "dd/MM/yyyy HH:mm", date)`, so it follows the time-format preference; a server older than 2026-12-27 sends only `date` (`Dec 27, 2026`), which is shown as is. Covered by `__tests__/billing-history-rebate.test.tsx`.
- **Branch switcher:** `SettingsBranchSwitcher` wraps `HeaderStoreSwitcher` (same audit-draft reminder, same `switchStore`), so choosing a branch in Settings switches the whole device's active branch. `useGuardedBranchSwitch` runs the audit reminder first, then, if checkout has items, `OpenSaleSwitchDialog` (dialog on desktop, bottom sheet on mobile): Hold sale and switch writes a `held_transactions` row for the outgoing branch via `parkOpenSale()` (`lib/pos/park-open-sale.ts`, walk-in customer, same row shape as the POS Hold button via `heldTransactionRow`), Discard clears the cart, Cancel stays. A toast says where the sale went. If the hold fails the branch is not switched. Branches > Open settings does the same, then opens Business info. Users with a fixed `store_id` see the name only. Its trigger sets `pointer-coarse:my-0 pointer-coarse:py-0`: the header switcher's coarse-pointer `-my-3` hit-area trick made the picker overlap the This branch heading and Business info on an iPad. In the desktop nav its wrapper is `mt-1 mb-2`.
- **Shared components** (`components/settings/shared/`): `SettingsCard`, `SettingRow` (rows separated by dividers, `nested` for a dependent row), `SettingsLinkCard`, `EditableSection` plus `ReadOnlyField` (pattern B: Edit, blue border, Cancel / Save changes, registers `useUnsavedEdit`), `SavedPill` with `useSavedFlash` (2 s), `ScopeChip` (`device`, `this-device`, `billing`, `all-branches`, `branch`, `this-branch`), `SegmentedControl` (radio group for single choices) and `RowActions` (edit icon plus a ⋯ menu). `Tabs variant="underline"` is for page-level tabs. `Switch` now reads off with a grey track and a white knob, and has a 44 px hit area.
- **Time format (Appearance > Time, 2026-12-22):** `TimeFormatCard` sets `timeFormat` (`"12h"` default, `"24h"`) and `showClockSeconds` (default on) in `useTimeFormatPreference` (`lib/store/use-time-format-preference.ts`, zustand `persist` v1 to localStorage key `drx_time_format_preference`; device-local, never synced, scope chip `device`). `merge`/`migrate` run every stored value through `sanitizeTimeFormatPreference`: an unknown `timeFormat` or a non-boolean `showClockSeconds` (including the string `"false"`) falls back to the default; a valid pre-version (v0) value is kept. A `storage` event for the key rehydrates, so other open tabs follow. `formatDateSafe` reads it through `displayTimePattern`: in 12-hour mode `HH:mm` / `HH:mm:ss` / `HH:mm:ss.SSS` become `hh:mm a` / `hh:mm:ss a` / `hh:mm:ss.SSS a` (`22/12/2026 01:43 PM`, midnight `12:05 AM`, noon `12:00 PM`); text inside quoted literals is never rewritten, and a lone `HH` without `:mm` (e.g. `HH'h'`) is deliberately left 24-hour; calendar-only patterns pass through. `formatDateLong({ withTime })` (and so `formatDateTime`) formats the time the same way, zero-padded (`01:43 PM` / `13:43`). `displayHourLabel(hour)` gives `01:00 PM` / `13:00` for whole hours (Analytics busiest-times windows: `12:00 PM – 03:00 PM` / `12:00–15:00`). `formatGeneratedStamp()` is the PDF "generated" stamp (report, purchase order and daily close PDFs: `22 Dec 2026, 01:43 PM`), and the printed receipt date uses `formatDateSafe`, so both follow the preference. Report PDF table date-time cells follow it as well: `buildReportPdfBlob` calls `getRows(…, "display")`, which formats `dateTimeColumns` with `formatDateSafe` (ACT-012). Only these stay 24-hour: CSV/XLSX export date-time columns and the on-screen Report Center table (`getRows` default `"export"`, `formatDateExact` in `use-report-export.ts`), anything machine-read, keyed, sorted or persisted, the license clock-tamper readout (`license-blocked-card.tsx`) and server-formatted strings. Components that don't subscribe to the store pick up a change on their next render; `LiveClock` subscribes and ticks on each second boundary with seconds shown, or on each minute boundary with them hidden (seconds were dropped on 2026-12-15 and restored behind the switch). Display sites should call `formatDateSafe` with `HH:mm`, never `h:mm a` or `toLocaleTimeString`, so they follow the preference; give 12-hour times a `whitespace-nowrap` cell wide enough for `hh:mm AM` (Staff > Activity log time column is `w-20`).
- **Scope chips mark real data scope:** the colour theme and Sync automatically are `stores` columns, so they carry "Every device at this branch" inside This device pages; "Let staff request transfers" (`stores.staff_can_request_transfers`) lives on Checkout, whose scope it matches; paper width is device-local.
- **Data & sync:** `DataSettingsBackups` asks before every restore. A web restore that saved its pre-restore snapshot calls `offerRestoreUndo()` (sessionStorage), and the page shows an "Undo restore" banner until the tab closes. The snapshot itself stays in IndexedDB until the next restore. The desktop app keeps no undo. Unsynced local changes are lost on restore, which the confirm says.
- **Roles:** `RolesPanel` shows one role at a time (`RoleDetail`, `RolePermissionGroups`), with labels from `role-labels.ts`. Edit permissions saves the whole set in one `setPermissions` write. A role's permissions reach a device when that device next syncs (`auth-context` reloads the group on `syncCompleted`). Compare all roles shows the old `PermissionMatrix`.
- **Moved:** Currency and VAT to Business info (`TaxCurrencySection`), reseller commission to Checkout (`ResellerCommissionRow`), contact specialist to Billing (and, for every role, to Help & support; `ACCOUNT_MANAGER_ROUTE` is where the help page and Online store send people), storefront and Online payments to Online store, fleet KPIs and Send daily summary to Reports > Branches (`/reports?tab=branches`, `manage_store_settings`; since 2026-12-15 a section of the Analytics tab, and that link opens it). The Subscription & Billing card on App & updates and the staff stat cards were removed; Deleted staff is a Status filter value.
- **Security:** a Sign-in card (PIN with an inline Cancel / Save changes form; Auto-lock dropdown, pattern A) and a Devices card. Each device row (`device-row.tsx`) shows the server `device_label` (owner nickname or sniffed label, else the UA guess), a "This device" badge, "Works as {branch}" from `GET /sessions` `store_name` (the device's `user_devices.store_id`; the current device uses the active branch), last active as DD/MM/YYYY HH:mm, and ID · IP in monospace. Other devices get a ⋯ menu: Rename (owner only, once the device has synced: `PUT /sessions/{id}/name`, which writes `device_nicknames`) and Sign out. "Sign out all other devices" asks first. Link a new device (owner only) picks the branch when there is more than one; the code is tied to that branch and works only on a device that presents the same `X-Store-Id`.
- **Follow-up layout fixes (2026-12-10):** the desktop rail is one white bordered card (`rounded-xl`, flat rows, `rounded-lg` active pill, dividers between groups, none before Danger zone). Mobile Roles picks the role from a labelled Select; the role list shows from `lg`. Mobile Receipts puts "Preview · 80 mm roll" first with a Show / Hide button (`ReceiptPreview` `expanded`, `onToggle`); from `lg` the preview always shows. Branch rows show sync status under the name and details. Receiving accounts' + Add account sits under its description. `SettingRow inline` keeps a button on its text's line (Data & sync rows). Staff rows put Edit, Disable sign-in / Turn sign-in back on and Delete in one ⋯ menu (`staffRowMenu`); none for the owner or default-admin. Business type dialogs keep Cancel and the primary action on one row at the bottom right.
- **Wrap rule (2026-12-10):** a control beside a title or description wraps *under* its text when the row is narrower than 480px, and the text keeps the full width; from 480px it sits beside. One shared pattern does it: `WRAP_ROW` on the flex row (a named `@container/row`) and `WRAP_ROW_TEXT` on the text block (`basis-full`, `@min-[30rem]/row:basis-0`). A row holding a `Switch` keeps it beside at every width (`group-has-[[data-slot=switch]]`). `SettingRow`, `SettingsCardHeader` and `SettingsLinkCard` use it, as do the hand-built rows in Staff, Roles, Branches, Business type, Online store, Billing, Data & sync and the account manager card. Use the constants for any new row rather than a per-page breakpoint.
- **Branch status:** a Branches row shows Online when the branch's cloud `stores.last_sync_at` is under 30 minutes old (same window as the server's fleet stats), plus "synced N minutes ago", a full date after a day, or "never synced" (`lib/branch-sync-status.ts`). It used to read `store.status`, which on `/stores` is the suspension column ("Active"), so every branch read Offline and the synced text never showed.
- **Billing links:** `useBillingLink(label)` picks Billing for the owner or a Manage billing holder and "Contact account manager" (`ACCOUNT_MANAGER_ROUTE`) otherwise; use it for every plan or renewal link.
- **Staff activity log:** `StaffActivitiesTab` reads local `audit_logs` for the active branch, grouped by day (`groupActivityByDay`: TODAY, then "THU 3 DEC"), times as HH:mm with the full DD/MM/YYYY HH:mm on hover, 25 rows at a time with Load more, default range the last 7 days. Action-type chips come from `lib/activity-kinds.ts` (Sale, Stock, Settings, Sign-in, Other); `activityKindCondition` is the SQL twin of `activityKind`, used by `getActivityLog({ kind })`. Without `view_activity_log` the tab keeps showing staff-account changes only and hides the action filter. There is no branch filter or device column: the device pulls only its active branch's logs and `audit_logs` has no device id.

## Notification chime (device-local, all notifications)

Every notification sound goes through `playNotificationChime(category)` in
`lib/notifications/chime.ts`, which returns early when
`useNotificationChime` (`lib/store/use-notification-chime.ts`, localStorage
key `drx_online_order_chime`, kept from the online-order-only version so the
existing choice carries over; on by default, not synced) is off, and
swallows autoplay refusals from the `AudioContext` constructor, `resume()`
and `close()`. Categories: `online_order` (`useOnlineOrderAlerts`) and
`notification` (new unread bell items, `useNewNotificationChime` in
`NotificationBell`: seeds silently on a store's first load and waits until
broadcasts, payables and cloud notifications have all loaded, then chimes
once per new id, remembered in
`localStorage["dumosrx.chimedNotificationIds.{storeId}"]`). Payable alerts use fixed ids
(`payables-overdue`, `payables-due-soon`), so each chimes once per store. There are no
per-category toggles: a new category follows the one switch in Settings >
Appearance > Notifications. Scan-mode beeps (`lib/pos/scan-feedback.ts`) are
input feedback with their own toggle, not notifications.
`__tests__/notification-chime.test.ts` fails if Web Audio or `new Audio(` is
used anywhere else in `app/`, `components/`, `hooks/` or `lib/`.

## POS header actions (2026-12-24)

Right side, in order: sync badge, Calculator, Request stock from another
store (when allowed), Online orders, Held transactions. The desktop-only
fullscreen toggle and its `usePosFullscreenStore` (which also hid the
sidebar) were removed at the owner's request; there was no shortcut or
command-palette entry for it. `__tests__/pos-layout-header-no-fullscreen.test.tsx`
pins the order and the absence of the control.
