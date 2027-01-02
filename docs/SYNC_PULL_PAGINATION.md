# Sync pull: paging and resumable progress

How `SyncController::pull()` (server) and `pullChanges()` (`client/lib/db/sync-engine/pull.ts`) page a table that has more changed rows than one response can carry, and why the pieces are shaped the way they are. Written when `A-1`/`A-3` were fixed (see `docs/FIXED_BUGS.md`, 2026-09-28).

## The two cursors

A pull carries **two** independent positions per table, and conflating them is the bug this design exists to prevent.

| | Where it lives | What it means | When it advances |
|---|---|---|---|
| **Window** | `_sync_state.last_synced_at` | "every row changed at or before this is already on this device" | only when the server reports `has_more: false` for the table and no record in the round was skipped |
| **Position** | `_sync_state.server_cursor` (JSON `{updated_at, id}`) | "how far into the current, still-undrained window this device has walked" | after **every** successfully committed page |

The window is what the server filters on (`_synced_at > X OR updated_at > X`). The position is a keyset seek *inside* that filtered set. Keeping them separate is what makes an interrupted round resumable without ever risking a skipped row: a round that stops early leaves the window exactly where it was, so nothing is declared synced that isn't, while the position it reached is preserved so the next round doesn't re-download what it already applied.

A drained table has `server_cursor = NULL`, so an ordinary incremental pull is byte-for-byte the request it always was.

## Why keyset, not OFFSET

`skip($offset)->limit(501)` makes MySQL walk and discard `$offset` rows on every page, so a full initial sync of a table with N changed rows costs O(N²/500). The keyset predicate is:

```
(updated_at, id) > (cursor.updated_at, cursor.id)
```

expressed as `updated_at > ? OR (updated_at = ? AND id > ?)`, over the same `ORDER BY updated_at, id` the pages were always emitted in. Every page costs the same as the first.

The `id` tie-break is not optional: `updated_at` has second precision, and a store that imports a catalogue or runs a bulk price update produces thousands of rows sharing one timestamp. A cursor on `updated_at` alone would either loop forever on that second or skip the rest of it.

**The cursor is formatted with the model's own date format, not ISO8601.** SQLite compares datetimes as text, so `'2026-09-28 10:00:00'` sorts *before* `'2026-09-28 10:00:00.000000'`; a cursor carrying a fractional part that no stored value has would put every row of that second on the wrong side of the `=` branch and drop them. `fetchPullPage()` therefore reformats through `$query->getModel()->getDateFormat()`.

## Compatibility

The change is deliberately additive in both directions, so client and server can deploy independently:

- The client sends **both** `page_offset` (the old contract) and `page_cursor`.
- The server prefers `page_cursor` when a table supplies one and falls back to `page_offset` otherwise, so a client older than this change pages exactly as before.
- A client newer than the server has its `page_cursor` ignored and its `page_offset` honoured, which is the pre-change behaviour.

`page_limit` (added 2026-12-01) is optional too. The server clamps it to 1–500 and treats a missing, zero, negative or non-integer value as 500 (`PullPager::pageLimit()`). A server older than this ignores it and returns a full page, so a newer client's smaller-page retry costs nothing there beyond the extra request.

`normalizePageCursor()` rejects anything that isn't a complete, parseable `(updated_at, id)` pair by returning `null`, which falls back to offset paging rather than throwing — a corrupt cursor costs a re-walk, never a failed pull.

## `audit_logs` cursors carry a UUID (A-578)

The client builds `page_cursor` from the last record it received. For `audit_logs` that record has already been through `PullRowMapper`, which replaces the integer `activity_logs.id` with `properties.client_id` (a UUID) when the row has one. The keyset then compared `id > 'uuid'`: MySQL casts the string to its leading numeric prefix. A UUID starting with a letter becomes 0, so every row of the cursor's second matched again and, once more than one page of audit rows shared a second, each page restarted at the start of that second; the client looped to `MAX_PULL_PAGES` every round (about 500 rows and 900 KB per request). A UUID that starts with digits becomes a large number (`'53451842-…'` is 53451842, `'9e12…'` is 9×10¹²), so `id > prefix` matched nothing and the rest of that second was skipped for good. SQLite, which sorts text above integers, always behaved like the second case. A device that skipped rows this way does not get them back from the fix: only a Force Full Resync does. Bulk imports, repairs and backfills produce such seconds; one local store had 3,394 audit rows in one second.

The fix is server-only, so every shipped client keeps sending the same cursor. `PullPager::auditCursorRowId()` resolves a non-numeric `audit_logs` cursor id to the real id of the row with that `client_id`, on a clone of the same scoped query (tenant scope, admin-only filter and window included) and in the same `updated_at` second, taking the lowest id if a client_id repeats. A numeric cursor id (an audit row without `client_id`) is used as it always was, and other tables are untouched.

If the cursor row cannot be found (deleted, or its `updated_at` moved), the id becomes `0` and the page restarts at the beginning of that second. That can repeat up to one page of rows, which the client upserts harmlessly, but skips none, and the next cursor is a row that exists, so the walk moves on. Continuing strictly after the second instead would guarantee no repeat but would drop every not-yet-delivered row of that second for good, because the window then advances past it.

Rejected alternative: order and compare on the mapped identity (`COALESCE(properties->client_id, id)`). That changes the row order every shipped client is mid-walk on, compares UUIDs and integers as text (`'10' < '9'`), and cannot use an index, so every page would sort the whole scoped set.

Cost: on the local store (8,225 rows, 3,394 in one second) `EXPLAIN` of the lookup is an `index_merge` intersect of `activity_logs_updated_at_index` and `activity_logs_store_id_index` (about 1,700 rows estimated), while the page query itself reads about 3,500 rows by `store_id` with a filesort. A full walk took 17 pages, 16 lookups, 268 ms of lookup time in total and 33 ms at most. A composite `(store_id, updated_at, id)` index would help both queries, but it is not needed for this fix.

## Held-back progress

Two cases deliberately do **not** persist the position for a page:

- **A skipped record.** If a pulled row was skipped (a pending local edit in `_sync_queue`, or a UNIQUE collision under the retry cap), that table's *persisted* position stops advancing for the rest of the round, exactly as its window stamp does — the row must stay re-offerable. The *in-memory* position keeps advancing regardless, or the next request would ask for the same page again and the round would never terminate.
- **`stock_movements` with deferred deltas.** A movement whose `stock_batches` row hadn't arrived yet has its quantity delta recorded in `_pending_stock_deltas` (in the same page transaction as the movement row itself) and drained in a final transaction. Persisting a position that claims those movements as pulled before their deltas land would lose the increments permanently (a movement is only seen by the insert branch once), so both the position and the window stamp are carried into that same final transaction. The persistence is what makes the delta survive an interrupted round at all — see `A-54` in `docs/FIXED_BUGS.md` and `client/AGENTS.md`, "Deferred movement deltas". Only deferrals whose movement belongs to the round's store (or has no `store_id`, or a header-less round) count attempts, report, or rewind `stock_batches`; another store's deferral waits for that store's own round (A-434).

## Cut response bodies

A pull page whose headers arrived but whose body stream was cut (a mobile network drop or a proxy idle timeout) used to abort the whole round before page 1 committed (Sentry DUMOSRX-CLIENT-2J; diagnosis in `A-206`, `docs/FIXED_BUGS.md`). `fetchPullPage()` in `client/lib/db/sync-engine/pull-page-fetch.ts` now retries that one page: the same request twice more after 500 ms and 1.5 s, then once more after 3 s with `page_limit: 100`, so a smaller response has less time on the wire to be cut. It retries only errors that `parseJsonResponse()` marks `bodyUnreadable`. A `SyntaxError` from a body that did arrive, an HTTP error status, and a thrown fetch all surface on the first attempt as before. After the fourth attempt the last error is rethrown unchanged, with the same message and the same `logCrash` report. Retrying is safe because nothing from the page has been applied until its response parses, and the page's cursor and offsets are the same on every attempt. The smaller page affects only that request. Offsets and cursors advance by the rows actually received, so the next page goes back to 500.

## Tenant scoping cost

The six tables with no `store_id` of their own (`sale_items`, `return_items`, `prescription_items`, `purchase_order_items`, `stock_batches`, `sale_item_batches`) scope through their parent. They pass a **Builder** to `whereIn`, which Laravel compiles into a SQL subquery. They previously passed a **Collection** (`->pluck('id')`), which executed the parent query and inlined every id the tenant owned as bound literals — rebuilt once per table per page, several MB of query text for a mature store. `sale_item_batches` nests two levels deep (`sale_item_id IN (SELECT id FROM sale_items WHERE sale_id IN (SELECT id FROM sales WHERE ...))`).

Soft-delete global scopes still apply to each subquery exactly as they did to the pluck. This matters: `counts()`'s `stock_batches` mirror depends on batches of a deleted product being excluded, and broadening that would make the health check permanently report a gap it can never close.

`resolvePullTenantScope()` resolves the owner, owned-store list and staff-id list **once per request** rather than once per table, and `applyPullCursor()`'s `Schema::hasColumn('_synced_at')` probe is memoized per request (Laravel does not cache it; it is a real `INFORMATION_SCHEMA` round trip).

## `MAX_PULL_PAGES`

Still present (1000), but it is a liveness bound, not a correctness one: it stops a single `sync()` call running forever if the server ever reports `has_more: true` indefinitely. Hitting it no longer discards anything, because every page committed its own position on the way.

## `forceFullResync()`

Updated for multi-store scoping (`A-305`): `forceFullResync()` calls `clearPullWindows(windowStoreId)` (clearing `_sync_state` windows for the active store only, with `restorePullWindows` in `finally` if interrupted), so the next pull walks each table from the beginning for that store while leaving other stores' windows intact. With resumable paging, a full resync of a very large table is expected to span several rounds instead of needing to complete in one.
