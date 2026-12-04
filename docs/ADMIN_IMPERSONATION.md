# Admin impersonation handoff

The Store Fleet row action that signs a super admin into the app as a store
owner. Implemented by `web/hooks/use-store-impersonation.ts`; the server
side is `POST /admin/stores/{id}/impersonate` plus `AuthHandoffController`.

## Environment mismatch challenge

A dev/staging admin session (talking to a non-production API) whose "App
URL" override was never set falls back to the hardcoded production
`app.dumosrx.com`, which would send a real handoff code to production from
a session the admin believes is fully sandboxed. The hook challenges
exactly that mismatch — non-production API plus an un-overridden production
app URL — and leaves a genuine production session alone.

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
`{app}/demo#key=<demo_access_key>`. Anyone who opens it lands in the app as
the demo store's owner. Security is deliberately relaxed here: demo stores hold
no real business data, so the link is reusable and never expires.

- **Admin side.** Store Fleet row menu, "Copy Demo Link" / "Regenerate Demo
  Link" (`web/hooks/use-store-demo-link.ts`), visible for demo stores to
  holders of `impersonate_store`. `POST /admin/stores/{id}/demo-link` creates
  `stores.demo_access_key` (48 random characters) on first call and returns
  the same key afterwards; `{ regenerate: true }` rotates it. A non-demo store
  gets a 422. Every issue or rotation writes an `ADMIN_DEMO_LINK_ISSUED`
  activity log row. The impersonation environment-mismatch check is shared
  (`web/lib/app-url-environment.ts`); for a demo link it only turns the toast
  into a warning, because a mismatched link fails harmlessly (the key does not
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
  header. `/demo` strips it from the address bar before the network call.
- **Revocation** is either "Regenerate Demo Link" (old links 404 at once) or
  unticking demo on the store (every link 404s, and stays dead if the flag is
  later turned back on until it is re-copied, since the key is kept). Unknown
  key, non-demo store and ownerless store all answer the same 404 so the
  endpoint does not reveal which case applied.
- **The key never reaches clients through sync.** It is in `Store::$hidden`
  (sync pull serialises with `toArray()`) and in
  `PushPayloadNormalizer::STORE_SYNC_FORBIDDEN_FIELDS`.
- **Why `/demo` does not reuse the `/auth/callback` path.** The handoff
  callback calls `loginFromHandoff()`, which marks the session as an
  impersonation, and an impersonated session never syncs. On a fresh browser
  the local database is empty, so a prospect would see an empty app. `/demo`
  instead follows the setup tab's cloud-restore path: adopt the token as a
  normal cloud link (`linkWithToken`, which clears any impersonation flag),
  set the active store, then `useOnboardingSync().startSyncProcess(email)`
  pulls the store, signs the owner in without a PIN, and goes to
  `/dashboard`. If the browser already holds a **different** store, `/demo`
  refuses rather than wiping it and asks for a private window.
- **What can still block a prospect:** the same things that block an owner's
  first cloud restore. If `require_email_verification` is on and the demo
  owner's email is unverified, `EnsureEmailIsVerified` refuses every non-GET
  request, which includes `POST /app/sync/pull`, so the demo data never
  downloads and `/demo` shows its load-failed message. Make sure demo owners
  are verified. A demo store's plan also governs sync as usual, though the
  first (device-init) pull is exempt from the plan's `cloud_sync` gate.
