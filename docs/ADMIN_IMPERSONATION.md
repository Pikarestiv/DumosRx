# Admin impersonation handoff

The store menu's "Use as this store" item (list row, phone sheet and the store
page's Actions menu; formerly "Impersonate (Admin)") that signs an admin
holding `impersonate_store` into the app as a store owner. It asks first
("Use the app as {store}?", which says the admin's name goes in the activity
log). Implemented by `web/hooks/use-store-impersonation.ts`; the server
side is `POST /admin/stores/{id}/impersonate` plus `AuthHandoffController`.

## Audit rows (A-504)

`POST /admin/stores/{id}/impersonate` writes `ADMIN_IMPERSONATION` with the
admin in `user_id`, the store in `store_id` and `properties.owner_id`, so it
shows in that store's activity (Store Details and the store-filtered Activity
Log) with the admin as actor. `POST /admin/restore-session` writes
`ADMIN_IMPERSONATION_END` against the store of that admin's latest
`ADMIN_IMPERSONATION` row (null if none). These rows, and
`ACCOUNT_SUSPENSION`/`ACCOUNT_UNSUSPENSION`, are listed in
`ActivityLog::ADMIN_ONLY_ACTIONS` and kept away from the store: the device
`audit_logs` pull, `/dashboard/summary`, the store Activity log (`GET /logs`)
and the non-super-admin `GET /alerts` all apply
`withoutAdminOnlyActions()` (DEC-058, owner decision pending). The admin store
activity still shows them. The dashboard also applies
`visibleToCurrentOperator()` and serialises each actor as names only
(`ActivityLog::toStoreActivityRow()`), never the user record.

Since Phase 6 (O11) the admin-issued sign-in rows are admin-only too:
`ADMIN_ONBOARDING_LINK_ISSUED`, `ADMIN_ONBOARDING_LINK_USED`,
`ADMIN_DEMO_LINK_ISSUED`, `ADMIN_DEMO_LINK_USED` and
`TILL_RELINK_CODE_ISSUED_BY_ADMIN` (whose description carries the admin's
email, which the store's dashboard used to show). The store's own
`TILL_RELINK_CODE_ISSUED` and `TILL_RELINKED` stay visible.

**Redemption is logged.** `DemoLinkService::consume` writes
`ADMIN_DEMO_LINK_USED` or `ADMIN_ONBOARDING_LINK_USED` after minting the
token: `user_id` = the owner signed in, `store_id`, `ip_address`,
`user_agent` and `properties {issued_by, device_id}` (the token's device id,
generated when the browser sent none). `issued_by` is the admin id cached
with the onboarding key, or for a demo link the latest
`ADMIN_DEMO_LINK_ISSUED` row's admin (a demo key is reusable, so this is who
last handed it out, not necessarily who sent this copy). It is null for an
onboarding key cached before the change. Expired, spent and unknown keys
write nothing, and no row ever holds the key. Every demo-link click adds a
row, like the token it mints.

## Environment mismatch challenge

A dev/staging admin session (talking to a non-production API) whose app
links resolve to production `app.dumosrx.com` would send a real handoff code
to production from a session the admin believes is fully sandboxed. The hook
challenges exactly that mismatch: a non-production API **and** a resolved app
URL (override or build default) equal to `PRODUCTION_APP_URL`
(`web/lib/constants.ts`). A production API never warns. Comparing against
the build default instead was wrong (A-448): the dev web build's default is
already the dev app, so every dev link was flagged.

## The App URL override

`getAppURL()` (`web/lib/constants.ts`) is a runtime override stored in
`localStorage` (`dumos_app_url`), set from the "App URL" field of
`ServerSelector`, in the same vein as `getBaseURL`/`setBaseURL`. It exists
because the `client/` dev server runs on whatever port the developer picked,
unlike the API URLs, which have fixed local targets, so a fixed env default
does not fit. In a production build the stored value is honoured only if it
matches the shipped `APP_ENVIRONMENTS` list (`resolveAppOverride` in
`web/lib/api/server-environments.ts`), for the reason that file records:
impersonation, demo links and one-time links all build their URLs from it,
and those URLs carry a live credential, so a writable `localStorage` key must
not be able to aim them anywhere of its own choosing.

## Two codes, minted one at a time

Impersonation needs two handoff codes: one for the owner's session and one
to get back to the admin's own session. They are minted sequentially rather
than with `Promise.all` so that if the second mint fails we still hold the
first code and can burn it. Consuming a code is the only invalidation
`AuthHandoffController` exposes (`consume` is an atomic `Cache::pull`
get-and-delete), so the hook redeems and discards it instead of leaving a
live code in the cache for the rest of its 60 s TTL. If the burn also
fails, the toast says so explicitly.

## Codes travel in the URL fragment

The redirect puts both codes after `#`, never in the query string. A
fragment is not sent to the destination server and never appears in its
access logs or in a `Referer` header, so the `return_code` — which wraps
the super admin's own live token — stays client-side only.

## Demo login links

A store flagged `is_demo` can carry a permanent sign-in link for prospects:
`{app}/start#key=<demo_access_key>`. (Before 2026-12-04 the route was `/demo`;
it was removed rather than kept as an alias because no `/demo` link had been
shared.) Anyone who opens it lands in the app as
the demo store's owner. Security is deliberately relaxed here: demo stores hold
no real business data, so the link is reusable and never expires.

- **Admin side.** The store menu's "Help them sign in" dialog offers "Demo
  link" on a test store ("Show demo link", and "Make a new demo link" behind a
  confirm; `web/hooks/use-help-sign-in.ts`), to holders of
  `impersonate_store`. The route carries `throttle:admin-demo-link` (10 a
  minute per signed-in admin, `AppServiceProvider`), because every call writes
  an audit row. `POST /admin/stores/{id}/demo-link` creates
  `stores.demo_access_key` (48 random characters) on first call and returns
  the same key afterwards; `{ regenerate: true }` rotates it. A non-demo store
  gets a 422. Every call (first issue, a copy of the existing key, or a
  rotation) writes an `ADMIN_DEMO_LINK_ISSUED` activity log row with the admin
  and the store; the description says issued, copied or regenerated and never
  holds the key. The impersonation environment-mismatch check is shared
  (`web/lib/app-url-environment.ts`); it only adds a warning to the dialog, because a mismatched link fails harmlessly (the key does not
  exist on the other server).
- **Permanent key vs the 60 s handoff code.** The handoff code wraps an
  existing token and is single-use. The demo key is a standing credential in
  the `stores` row, and `POST /auth/demo-link/consume` mints a **new** owner
  till token on every use, stamped with the browser's `X-Device-Id`. Each
  click therefore adds a `Demo Link Token` row to `personal_access_tokens`;
  they expire on the normal till lifetime and nothing prunes them sooner.
  That is acceptable for demo traffic; add pruning if the table grows.
- **The key lives in the fragment** for the same reason as the handoff codes:
  it is never sent to the app's server, its access logs, or a `Referer`
  header. `/start` strips it from the address bar before the network call.
- **Revocation** is either "Make a new demo link" (old links 404 at once) or
  unticking demo on the store (the key is deleted, so every link 404s and
  stays dead if the flag is turned back on; copy a fresh link). Unknown
  key, non-demo store and ownerless store all answer the same 404 so the
  endpoint does not reveal which case applied.
- **The key never reaches clients through sync.** It is in `Store::$hidden`
  (sync pull serialises with `toArray()`) and in
  `PushPayloadNormalizer::STORE_SYNC_FORBIDDEN_FIELDS`.
- **Memorable slug links (non-production only, 2026-12-29).** A demo store
  can also carry `stores.demo_slug`, so `{app}/start/demo-pharmacy` signs in
  like the key link. The store menu's "Memorable demo link"
  (hidden while the panel talks to the production API), posts `{ slug }` to
  the same `POST /admin/stores/{id}/demo-link`; an empty slug clears it. The
  dialog reads the current slug from `GET /admin/stores/{id}/demo-link`
  (`impersonate_store`), never from the store list.
  Slugs are 3-40 lowercase letters, digits and single inner hyphens, unique
  across stores. Each change writes an `ADMIN_DEMO_SLUG_CHANGED` row and
  each successful `GET` an `ADMIN_DEMO_SLUG_VIEWED` row (admin and store
  only). Neither row holds the slug: activity rows are read by every
  `view_platform_data` admin (`/admin/activity-logs`, `/admin/activity-feed`,
  `/admin/stores/{id}/activity`, the store detail page), most of whom lack
  `impersonate_store`. Both actions are in `ActivityLog::ADMIN_ONLY_ACTIONS`,
  so store users and till sync never see them. Rows written before
  2026-12-30 said "... to /start/{slug}"; the data migration
  `2026_12_30_000001_scrub_demo_slug_from_activity_logs` rewrites them, and
  like every migration it runs only from Admin > Maintenance, not on deploy
  (DEC-088). A demo store's tills that pulled those rows earlier keep their
  local copies.
  Regenerating the key leaves the slug alone; unticking demo clears both.
  `POST /auth/demo-link/consume` and `/peek` take `{ slug }` in place of
  `{ key }`. The server honours a slug only when it is not running in
  production, the store is `is_demo` and it has an owner. Every other case,
  and every slug on production, gets the key path's uniform 404. Setting a
  slug on production is refused with a 422. Requests that carry a slug are
  limited to 10 a minute per IP (`demo-slug` limiter) to slow guessing. Why
  dev-only: a slug is guessable, so it has none of the key's secrecy, which
  is acceptable only where the data is fake (decision DEC-035 in
  `docs/project-knowledge/decision-log.md`). Hidden from sync and
  push-forbidden exactly like the key. The client has no
  `app/start/[slug]` page because the static export cannot prerender
  arbitrary slugs: `client/public/.htaccess` serves `/start.html` for
  `/start/<slug>` and the page reads the slug from the path (see
  `client/AGENTS.md`, "Sign-in links").
- **Which stores qualify.** Only stores someone flagged `is_demo` (super
  admin "Mark as Demo", or the demo checkbox when an admin registers a
  store). `is_demo` defaults to false and no seeder or registration path
  sets it, so ordinary dev accounts are not demo stores until flagged.
- **Why `/start` does not reuse the `/auth/callback` path.** The handoff
  callback calls `loginFromHandoff()`, which marks the session as an
  impersonation, and an impersonated session never syncs. On a fresh browser
  the local database is empty, so a prospect would see an empty app. `/start`
  instead follows the setup tab's cloud-restore path: adopt the token as a
  normal cloud link (`linkWithToken`, which clears any impersonation flag),
  set the active store, then `useOnboardingSync().startSyncProcess(email)`
  pulls the store, signs the owner in without a PIN, and goes to
  `/dashboard`. If the browser already holds a **different** store, `/start`
  asks first (see "Another store already on the browser" below).
- **What can still block a prospect:** the same things that block an owner's
  first cloud restore. If `require_email_verification` is on and the demo
  owner's email is unverified, `EnsureEmailIsVerified` refuses every non-GET
  request, which includes `POST /app/sync/pull`, so the demo data never
  downloads and `/start` shows its load-failed message. Make sure demo owners
  are verified. A demo store's plan also governs sync as usual, though the
  first (device-init) pull is exempt from the plan's `cloud_sync` gate.

## One-time onboarding links

For a real client: the owner account is created first (it already has a
password and PIN), then an admin sends a link that signs the client straight
into their store. Because it is a real account the link is short-lived and
single-use.

- **Admin side.** The store menu's "Help them sign in" dialog, option
  "Sign-in link", for non-demo stores, to holders of `impersonate_store`
  (`web/hooks/use-help-sign-in.ts`). Nothing is minted until the admin presses
  "Make sign-in link". `POST /admin/stores/{id}/onboarding-link` returns
  `{ key, expires_in }` and the dialog shows `{app}/start#key=...` once, with
  Copy and Send on WhatsApp. Every press mints a new key (no Regenerate step); earlier keys stay valid until used or expired. A demo store
  gets a 422 pointing at its permanent demo link; a store whose owner is gone
  gets a 422. Each issue writes an `ADMIN_ONBOARDING_LINK_ISSUED` activity log
  row naming the store, never the key. The environment-mismatch helper above
  adds a warning to the dialog's result panel on a mismatched link.
- **Lifetime.** `config('dumos.onboarding_link_ttl_minutes')`
  (`ONBOARDING_LINK_TTL_MINUTES`, default 30).
- **Cache, not DB.** The key is held only in the cache as
  `onboarding_link:{key}` → `{store_id, admin_id}`
  (`DemoLinkService::issueOnboardingKey`). Keys issued before Phase 6 hold
  the plain store id string; `storeById()` accepts both forms. Those keys
  live at most `onboarding_link_ttl_minutes`, so the plain-string branch can
  be removed one release after this ships (ACT-041).
  Nothing about it is stored durably, so a cache flush or restart only kills
  links still outstanding; the admin generates a new one. No migration, no
  sync surface, nothing to prune.
- **Single use.** `POST /auth/demo-link/consume` resolves either kind of key
  (`DemoLinkService::consume`): a demo key first, otherwise `Cache::pull`,
  which reads and deletes atomically like `AuthHandoffController::consume`, so
  a second open gets the same generic 404 as an unknown or expired key. The
  token it mints is named `Onboarding Link Token`, with the same till lifetime
  and `X-Device-Id` stamping as a demo link. The owner is signed in by email
  without a PIN: the link is the credential.
- **In-app browsers are intercepted before consume.** WhatsApp, Facebook,
  Instagram, TikTok and similar open links in their own webview, whose storage
  is thrown away and not shared with the real browser. Consuming there would
  burn the single-use key in the wrong place. `/start` checks
  `isInAppBrowser(navigator.userAgent)` (`client/lib/utils/platform.ts`) first
  and, on a match, calls neither peek nor consume, leaves the key in the URL and shows "Open in your
  browser": Safari on iPhone/iPad, Chrome on Android, Microsoft Edge on desktop
  (Chrome also fine), with a Copy link button. Detection is by user agent and
  **unverified on real devices**; iOS `SFSafariViewController` sends the plain
  Safari user agent and cannot be detected.
- **Another store already on the browser.** `/start` first calls
  `POST /auth/demo-link/peek` (public, `throttle:handoff`,
  `DemoLinkService::peek`), which returns only `{ store_id, store_name }` for
  a demo or one-time key and uses `Cache::get`, so a one-time key stays
  unspent. Unknown, expired, used and ownerless keys get the same 404 as
  consume. Then: no local store, or the same store, signs in straight away; a
  **different** local store opens `StoreSwitchConfirmDialog`
  (`client/components/auth/store-switch-confirm-dialog.tsx`, the same dialog
  the setup tab's cloud-restore switch uses). It names the store on the
  browser and the one being signed into, says local data will be deleted,
  shows the count of unsynced local changes (`getSyncQueueCount`) and any
  unfinished cycle count. "Keep Current Store" changes nothing and never calls
  consume. "Wipe & Sync New Store" runs `clearPreviousStoreFromDevice()`
  (`client/app/setup/clear-previous-store.ts`, shared with the setup tab) and
  only then consumes the key. If the key expires between the prompt and the
  confirm, the previous store is already cleared and the client needs a new
  link.
- **Rate limiting** is server-side only: peek and consume sit in the
  `throttle:handoff` group, and a 48-character random key is not guessable
  within it. No client-side limit is added (decision, 2026-12-04).
- **iOS home-screen caveat (unverified).** An app added to the iPhone home
  screen may not share Safari's storage, so a client who signs in through the
  link in Safari and then opens the home-screen app may have to sign in again
  there with their own password and PIN.
