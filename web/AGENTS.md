# AGENTS.md: DumosRx Web

This file exists so any AI (or human) picking up this repo cold can get
oriented quickly. Keep it updated when architecture, conventions, or the
current focus of work change — see `client/AGENTS.md` for the sibling
package's version of this same file and the same maintenance expectation.
The standing rule for that (docs ship in the same change as the code,
including moving a fixed finding from `docs/KNOWN_BUGS.md` into
`docs/FIXED_BUGS.md`) lives in `.agents/AGENTS.md` §2, not here.

## What this is

`web/` is the **public marketing site + store-owner dashboard + platform
admin panel** for DumosRx, a Next.js 16 (App Router) app statically exported
(`output: "export"` in `next.config.ts`, deployed via FTP — see
`trailingSlash: true` and `images.unoptimized`). It is a *separate* Next.js
app from `client/` (the offline-first Tauri POS app) and a separate repo
concern from `laravel-server/` (the API both talk to).

Rough map of `app/`:
- Public/marketing pages (`page.tsx`, `faq`, `support`, `terms`, `privacy`, `downloads`)
- `(auth)`, `login`, `register`, `forgot-password`, `reset-password` — store-owner auth
- `dashboard/` — now redirect-only stubs pointing at `client/`'s deployed app
  (`getAppURL()`); the real dashboard UI was migrated to `client/` and this
  folder was deliberately gutted, not abandoned mid-work
- `admin/` — the **platform admin panel** (super_admin / platform_admin /
  agent roles): stores, staff, billing, broadcasts, feedback, system config,
  impersonation. This is the security-sensitive part of this package.

Tech stack: Next.js 16 App Router, React 19, TypeScript, Tailwind, Zustand
(`lib/store/`), TanStack Query, axios (`lib/api/`), react-hook-form + zod.

## Admin auth architecture (redesigned 2026-08-26 — read before touching auth)

**Do not put the admin access token back in `localStorage`.** This was
audited and fixed because the old design kept the *same* plaintext Sanctum
token duplicated in both `localStorage["drx_admin_token"]` and an
`HttpOnly` cookie, promoted to a bearer header for every API route by a
now-deleted middleware (`AuthenticateFromCookie`) with `SameSite=None` and
zero CSRF protection — a real CSRF-shaped hole plus no actual XSS
defense-in-depth (both storage locations were equally readable/exploitable
together). The current design:

- **Access token**: held only in memory, in `useAdminAuthStore`
  (`lib/store/use-admin-auth-store.ts`, `token` field). `persist`'s
  `partialize` deliberately excludes it from localStorage — don't remove
  that exclusion, and don't add a new `localStorage.setItem` for it anywhere
  (login form, impersonation handoff, base-client interceptors — all of
  these were fixed to use the zustand store instead).
- **Refresh**: a separate, `refresh`-ability-scoped Sanctum token lives
  *only* in the `drx_admin_session` cookie (`HttpOnly`, `SameSite=Strict`,
  never appears in any JSON response). Because the access token doesn't
  survive a page reload, `useAdminAuthStore.getState().initSession()` calls
  `POST /admin/session/refresh` on mount
  (`components/admin/admin-layout-client.tsx`, `admin/login/page.tsx`) to
  silently re-establish a session from that
  cookie — this replaced the old pattern of checking `localStorage` then
  calling `/user` (which cascaded into a doomed `/refresh` 401 on every
  cold, logged-out visit).
- **Backend**: `laravel-server/app/Http/Controllers/Api/AuthController.php`
  — `login()` mints the access token normally but only mints the
  refresh-ability cookie token when `device_name === 'web'` (i.e. this app,
  specifically — not `client/`'s desktop app, which has its own, unrelated,
  bearer-token-based `/refresh` flow via `client/lib/api/token-manager.ts`
  and must not be touched by changes here). `refreshAdminSession()` is the
  new cookie-only endpoint (`POST /admin/session/refresh`, registered
  outside the `auth:sanctum` group in `routes/api.php` since it has no
  bearer token to check). `logout()` now also revokes the refresh token and
  clears the cookie.
- **Web Device Identity (`web/lib/utils/device-id.ts`)**: `getOrCreateWebDeviceId()` generates
  and persists a `DRX-WEB-...` UUID in `localStorage`. Both `login()` and `register()` in `web/lib/api/client.ts`
  send this identifier in the request body and `X-Device-Id` header, populating `personal_access_tokens.device_id`
  so that web browser sessions are tracked with stable device identifiers in the admin/settings session lists.
- **The old `AuthenticateFromCookie` middleware is gone** (deleted, and its
  global registration removed from `bootstrap/app.php`). Nothing should
  ever again silently promote an ambient cookie into an `Authorization`
  header for general API routes — that was the actual vulnerability.
  `PersonalAccessToken::findToken()` is called directly, only inside
  `refreshAdminSession()`/`logout()`, on the cookie's raw value.
- **"`refresh`-ability-scoped" is enforced only where the cookie is read.**
  Nothing on the `auth:sanctum` routes checks abilities, so the same token
  sent as `Authorization: Bearer` is accepted everywhere (A-315 in
  `docs/KNOWN_BUGS.md`). The cookie's `HttpOnly`/`SameSite=Strict` is what
  keeps it out of reach today; don't build anything that assumes the
  ability alone confines it.

- **Dashboard-shell access gate (`checkCanAccessAdmin`, fixed 2026-10-02,
  A-141):** `use-admin-auth-store.ts`'s `checkCanAccessAdmin(user)` decides
  whether the login form/layout guard let a session into `/admin` at all.
  It used to hardcode the 3 built-in platform role slugs, which bounced
  every custom platform role created via the admin-delegation "create
  role" UI even after the backend granted it access — it is now
  `checkHasPermission(user, "manage_platform")`, the literal frontend
  mirror of the `permission:manage_platform` gate wrapping the entire
  `/admin/*` route group server-side (`laravel-server/AGENTS.md`'s
  delegation section). Never go back to a role-slug allow-list here: a new
  custom role must never need a frontend code change to sign in.

- **The `/admin` layout is split in two, and the split is load-bearing.**
  `app/admin/layout.tsx` is a server component holding only `metadata` (see
  the Admin PWA section for why that must stay server-side);
  `components/admin/admin-layout-client.tsx` holds the whole session guard.
  Three details of that guard that are not obvious from reading it:
  - **`/admin/login` and `/admin/handoff` bypass the guard** (`bypassGuard`).
    `/admin/handoff` restores a `super_admin` session from a handoff code
    when returning from store impersonation, so it holds no token when it
    loads — inside the guard, the auth check redirects it to `/admin/login`
    before its own effect can consume the code and establish the session.
  - **`verifyingRef` and `checking` are both needed, and are not redundant.**
    `checking` is state, so the redirect effect — which React runs in the
    same commit, right after the auth effect — would still read the previous
    render's value and treat "not verified yet" as "logged out". The ref is
    written synchronously so both effects agree within one commit; the state
    drives the spinner and the re-render once the check settles.
  - **The auth effect keys on `sessionVerified`, not `user`.** `user` is
    persisted to localStorage and is therefore client-editable; gating on it
    alone would let a forged entry paint the whole admin shell before the
    first 401 cascade resolved.

**Known adjacent surface that intentionally was *not* touched:**
- `app/admin/stores/page.tsx` (impersonation) and
  `app/admin/handoff/page.tsx` (return-from-impersonation) use a *different*
  mechanism: one-time handoff codes (`AuthHandoffController`,
  `webApiClient.createHandoffCode`/`consumeHandoffCode`) that wrap an
  already-minted token for cross-origin transfer to `getAppURL()`. These
  were updated only to read/write the token via `useAdminAuthStore` instead
  of the now-removed `localStorage["drx_admin_token"]` key — the handoff
  code mechanism itself is unchanged and out of scope.
- `AdminStoreController::restoreSession()` (`/admin/restore-session`) is
  dead code from the current UI's perspective — `useRestoreSessionMutation`
  in `lib/api/admin-hooks-stores.ts` is defined but never called anywhere.
  Left in place (in case it's wired up later) but hardened in the
  2026-09-24 review: it now sets `drx_admin_session` via the same shared
  `ManagesAdminSessionCookie::buildAdminSessionCookie()` helper
  `login()`/`refreshAdminSession()` use (`Strict`), not a hand-rolled
  `SameSite=None` copy. `AdminStoreController::impersonateStore()` — used
  live by `app/admin/stores/page.tsx` above — previously had the same
  hand-rolled `SameSite=None` cookie write; it's removed entirely there,
  since the impersonation flow only ever consumes the JSON body's `token`
  for the handoff-code exchange, never this cookie. See
  `docs/FIXED_BUGS.md`.
- `client/`'s login/refresh flow (`client/lib/api/token-manager.ts`) is
  entirely separate and was deliberately left untouched — it's bearer-token
  based, has no cookie dependency, and silently refreshes only after 7 days
  via `refreshTokenSilently`.

## Storefront checkout: redirect lock and named reprice removals (A-105/A-106)

- **Don't clear `loading` on the Paystack branch.** `window.location.href = ...`
  starts a navigation but keeps running JavaScript, so the old
  `finally { setLoading(false) }` re-enabled "Place Order" for the whole
  interval before the browser unloaded — a second tap minted a second,
  orphaned payment intent (A-105). `handleSubmit` now tracks a local
  `redirectStarted` flag (the `finally` skips the reset) plus a `redirecting`
  state the button honours and labels ("Redirecting to Paystack...").
- **`useCartRepricing` names what it removed.** It splits the reprice result
  into `removed` (absent from the catalog response) and `repriced`, and names
  the items in each toast instead of the old blanket "Some prices or items in
  your cart changed" (A-106). The structural half is **fixed (2026-11-14)**: it
  no longer reads the capped `GET /storefront/{slug}` landing list. It asks
  `GET /storefront/{slug}/products?ids=<cart ids>&per_page=100` (the endpoint
  accepts up to 100 comma-separated ids and returns only products still listed
  online), so an item far down a catalogue of thousands is found. At most 100
  cart lines are checked; any beyond that are left exactly as they were rather
  than dropped. Currency and `online_payment_available` come from the
  response's `store` block.

## Storefront money is formatted from the store's own currency (PG-4)

`GET /storefront/{slug}` returns `store.currency` (the store's ISO code,
falling back to the platform default only for a row with no currency at all —
see `StorefrontController::storeCurrency()`). `useCartRepricing` surfaces it as
`currency`, and `components/storefront/checkout-form.tsx` formats every amount
through **`lib/utils/currency.ts`'s `formatMoney(amount, currency)`** instead
of the three hardcoded `₦` literals it used to carry: a Ghana or Kenya store
charged in its own currency but displayed a naira sign at checkout. `currency`
is `null` until the catalog call resolves, and `formatMoney` falls back to NGN
for that window, so the summary can briefly show `₦` before the fetch lands —
acceptable because the submit button is disabled while `pricesLoading`.

`formatMoney` uses `Intl` `narrowSymbol` and degrades to the raw ISO code for a
currency with no widely-recognised symbol (KES renders as `KES`, GHS as `GH₵`)
rather than guessing.

**Still open, deliberately out of PG-4's scope:** the rest of `web/` keeps its
own hardcoded naira — `storefront-cart.tsx`, `product-card.tsx`, the
`referrals-*`/`plan-tier-card`/`subscription-config-tab` per-file `naira()`
helpers, `revenue-overview.tsx`, `lib/constants/subscription-plans.ts`. The
admin/subscription ones are genuinely naira (platform billing is NGN); the two
storefront ones are the same bug as PG-4 and should move to `formatMoney` when
the storefront product/cart views next get touched.

The product cards and the cart drawer (`components/storefront/product-card.tsx`, `storefront-cart.tsx`) take `currency` from `store.currency` on the storefront page and format through the same `formatMoney`; they used to print a hardcoded naira sign.

## Storefront chrome and display conventions (storefront Phases 1–5, 2026-11-02; home refresh and themes 2026-11-13)

- **Product images (2026-11-14):** `StorefrontProduct.image_url` is optional and nullable (older API responses omit it). `ProductCard` renders a plain `<img>` (static export, no `next/image` loader) with `alt` = the display-cased name, `width`/`height` 512, `loading="lazy"`, in a square box, and drops the image on a load error. No image means no image box, so a store without photos looks exactly as before. The URL is derived server-side (`docs/PRODUCT_IMAGES_DESIGN.md`); demo data sets `image_url: null` rather than pointing at a real host.

- **Storefront routes (refreshed 2026-11-13):**
  - Home (`app/s/[store_slug]/page.tsx`, redesigned 2026-11-14, storefront
    redesign phase 2; see `docs/storefront-redesign.md`), top to bottom:
    utility bar ("Store pickup · Local delivery"), header, hero
    (`StorefrontHero`), **Products** (`FeaturedProducts`, a client component:
    category chips filter the show endpoint's `products` in the
    page into a two-row grid ending in a "+ N more" tile, see below, with "All · N" and "View all N products" → `/catalog`), **Services** when switched on, "How ordering
    works" (`OrderingSteps`, three numbered steps, worded by
    its `isPharmacy` prop, so only a pharmacy mentions prescriptions) and a quiet footer. The hero H1 is
    the owner's `storefront.tagline`, else `storefront.headline`, else
    `storefrontTaglineKey(store)` for the store type. The hero's layout follows the
    preset (`band` shows the `StoreInfoPanel` at lg+, `tint` and `centered`
    do not); status ("Open · closes at 6:00 pm") comes from
    `storefront.opening_hours` and is computed **in the browser**
    (`StoreOpenStatus`, `lib/storefront-hours.ts`) because the page is a static
    export, so it renders nothing until mounted and at build time. The
    WhatsApp button and every "Ask" button exist only when `storefront.whatsapp`
    has digits; panel rows with no value are omitted. The About, Locations, FAQ
    and Contact sections, the headline band and the pill label are gone from
    the home page; `/about`, `/locations` and `/faq` still render those
    section components for old links. Opening hours are grouped by identical
    time, not by neighbouring day (`summarizeHoursLines`): "Mon – Wed, Fri – Sat
    · 9:00 am – 7:00 pm" then "Thu · 9:00 am – 6:00 pm". The info panel puts
    each group on its own line; the hero and footer join them with "; ".
  - **Product card** (`product-card.tsx`): a 4:3 `CategoryTile` (tint hashed
    from the category name over the accent, line icon by keyword in
    `lib/storefront-categories.ts`, neutral box when nothing matches; renders
    `product.image` instead once the API sends one, absolutely positioned
    `object-contain` inside a `relative overflow-hidden` 4:3 box so a portrait
    photo cannot make the tile taller than its neighbours), name (with `product.strength`
    size/portion shown when present via `formatProductDisplayName` / size label), price in the preset's
    price font, a stock/availability hint (`productAvailability()` / `stockHint()`: `"Temporarily unavailable"` when `is_available === false` disabling the add button; when available and `track_stock === false` shows available without a stock count; otherwise `"In stock"`, `"Only N left"` at 5 or fewer, `"Out of stock"` disabling the add button) and one 44px "+" button
    labelled "Add to cart: {name}". A price of 0 or missing reads "Price on
    request" with an "Ask" WhatsApp link, never a zero. Stock comes from
    `stock_quantity`/`in_stock` on the product payload (units on hand at the
    branch, before pending online orders); an older API without them shows no
    hint. For `restaurant` stores, copy uses `"Menu"` wording (`storefront-copy.ts`), and dishes with linked extras (`product.addons[]`) open `AddonPickerDialog` (`per_unit_quantity`); `use-cart-store` (v3) assigns distinct `lineId` keys while `useCartRepricing` queries root `productId`s and keeps pure line helpers in `lib/storefront-cart-lines.ts`, and `OrderConfirmation` indents child add-ons in both the web summary and bilingual WhatsApp messages. Known category typos are corrected by `correctCategoryName()`.
  - **Size-group cards (2026-12-26, `docs/superpowers/specs/2026-12-26-storefront-size-group-cards-design.md`):** the catalog page and `useStorefrontCatalog` request `?group=sizes`, so a size group arrives as one item with `sizes[]` (cheapest first); `StorefrontCatalogView` renders it as `SizeGroupCard` and everything else as `ProductCard`. The card shows `toDisplayTitle(variant_group)`, the first size photo, "from {lowest price}" (the chosen size's price once a chip is chosen), a chip per size (`isOrderableSize()`: disabled when sold out, unavailable or price-on-request; only sold-out chips are struck through, a price-on-request chip says so to screen readers) and "+". The "from" price ignores price-on-request sizes; when no size is orderable but one is price on request (and not sold out) the card reads "Price on request" with the same `AskPriceLink` (WhatsApp, else phone) as `ProductCard`, so `StorefrontCatalogView` passes `whatsapp`/`phone` to both cards. With a chip chosen, "+" adds that size (`nameWithSize`, the size's own product id) or opens `AddonPickerDialog` for that size's extras; with no chip, "+" or the dish title opens `AddonPickerDialog` with `sizes`, a required size radiogroup (nothing preselected) followed by the chosen size's add-ons. The title is a real `<button>` inside the `<h3>` whose `::after` stretches over the card (image included), with the chips and price row raised above it (`relative z-10`), so the card has one keyboard control for the picker and no nested interactive elements; it is plain text when no size is orderable. A chosen size is looked up among orderable sizes only, so a size that turns unavailable on a live refresh drops back to "from" and is never added (the picker does the same). The chosen size shows its stock hint ("Available", "Only N left"); nothing shows before a choice. The whole card reads sold out only when no size is orderable or askable, worded by `stockHintLabel()` (shared with `ProductCard`: Sold out for restaurants, otherwise Unavailable when every size is `is_available === false`, else Out of stock). In size mode the picker's title is "Order {name}" with "Pick a size, then the quantity." until a size is chosen, "This size has no extras. Choose the quantity." for a size without extras, and the usual "Customize {name}" once a size has extras. Its radios use a roving tabindex (the chosen, else the first orderable size, is the one tab stop); arrow keys move and select among orderable sizes and wrap, Home/End go to the first/last. The 4:3 tile test (`storefront-product-card-image.test.tsx`) only checks classes, not layout. The home page does the same since 2026-12-28: `getStorefrontData()` always sends `group=sizes` to the landing endpoint, so the build-time `products` and `product_count` are by dish, and `FeaturedProducts` renders `SizeGroupCard` for an item with `sizes` and `ProductCard` otherwise (an older API returns a flat list, which renders per size). `useLiveFeatured` refreshes only the items on show (`featuredView()`: active category, then `shownCount`), every size id of each by `ids=` (flat), packed into requests of at most 100 without splitting a dish (`chunkDishIds()`); later items are fetched as they come into view, no id twice. A failed request (including a 429) or one an older API answered with other ids is dropped without retry while the others apply, and a dish is merged (`mergeLiveProduct()`) only when all its sizes were answered, else it keeps its build-time data: it keeps its still-listed sizes with live price and stock, sorted by price with the cheapest as the dish payload, and drops out only when no size is left; a refresh never splits or merges dishes. Answers are keyed by store slug. Dish cards (home and shop) are keyed by `storefrontItemKey()` (`dish:` + `variant_group`), so a picked chip survives a refresh that changes the cheapest size; the dish's category is its cheapest size's. Cart repricing (`ids=`) stays flat.
  - **Mobile:** 2-column grid, a compact header (name with the open status
    beneath it, a search icon linking to the shop) and `MobileCartBar`, a fixed
    "View cart · count · total" bar rendered by the layout once the cart has
    items (hidden on `/checkout`); it opens the cart sheet through the
    `storefront:open-cart` window event, because the sheet's state lives in
    `StorefrontCart` inside a header whose `backdrop-blur` would trap a fixed
    child.
  - **N in "View all N products" is the show endpoint's `product_count`**
    (2026-11-13), the uncapped total of the branch's online-visible products,
    counted by dish since 2026-12-28 (the home page asks with `group=sizes`), the
    same as the shop's `meta.total`.
    `products` itself stays capped at
    `StorefrontCatalogService::MAX_STOREFRONT_PRODUCTS` (50), so its length is
    not the total. `viewAllProductsLabel()` (`lib/storefront-display.ts`) falls
    back for an API that predates `product_count`: it shows
    `products.length` while that is under the cap (mirrored on the web as
    `STOREFRONT_LANDING_PRODUCT_CAP`), and plain "View all products" once the
    list is full, since the real total is unknown. The fallback can go once
    every deployed API returns `product_count` (the same release as this
    change). One product reads "View all 1 product". The shop page's own count comes from its paginated `meta.total`.
  - Shop (`/catalog`, labelled **Shop** in breadcrumbs, title and heading;
    the route name stays `catalog` so old links work; rebuilt 2026-11-14,
    storefront redesign phase 3). The page shell and its first 50 products are
    built statically, but `StorefrontCatalogView` (via `useStorefrontCatalog`)
    **refetches page 1 from `GET /storefront/{slug}/products` on every load**,
    so prices, stock and new products are live and a build never has to be
    redone for them. Search filters as the user types (350 ms debounce,
    stale responses discarded; there is no Search button) and starts from
    `?q=`, which the header search form sets. Categories are a sticky sidebar at
    lg+ and a horizontally scrolling chip row below it, from the response's
    `categories` (id, name, count). There is no pagination: pages of 48 append
    as the sentinel nears the viewport (`IntersectionObserver`), with a "Load
    more products" button always present as the keyboard and no-observer
    fallback, and duplicates are dropped because stock changes can shift
    offsets. The endpoint is throttled at 120 requests a minute per IP
    (`storefront-read`), which debounced typing plus scrolling stays well
    inside. Server-rendered products and per-product pages are deliberately
    not built (static export; see `docs/storefront-redesign.md`).
  - `/about`, `/locations`, `/faq` stay as routes so old links and anything
    indexed keep resolving, and render the same section components as the
    home page (with `headingAs="h1"`). Never fork their content back into the
    page files.
  - Checkout (`/checkout`): order confirmation and Paystack payment.
- **The header has no nav links** (2026-11-14): logo (or the store's initial in
  the accent), name with "type · location" beneath, a search box that submits
  `GET /s/<slug>/catalog?q=` (the shop view reads `q` on load), the branch
  selector when there are several branches, and the cart. The old
  Home/Shop/Contact list (`lib/storefront-nav.ts`) is deleted; contact details
  live in the hero panel and footer.
- **Upload Rx and Track Order are intentionally unlinked** (2026-11-13). The
  `/prescription` and `/track` routes and their components stay, still
  prerendered, but no storefront page links them. Track Order: a store can
  only move an online order from pending straight to fulfilled or cancelled
  from the POS, so there is no in-between progress for a customer to watch;
  re-link it once stores can set packed / out-for-delivery, and the intended
  placement then is a Track Order section on the home page. Upload Rx was
  pulled from the nav in the same refresh to keep the nav to three items;
  relink it when prescription intake is part of the order flow. Do not
  re-add either link as a side effect of other work.
- **Footer** (`storefront-footer.tsx`): deliberately quiet, white with a top
  border: logo, "© year name", address and hours, and "Powered by
  {WEB_APP_HOST}" (the host of `WEB_APP_URL` without `www.`) linking
  `WEB_APP_URL`, hidden only when the payload's `show_powered_by` is `false`
  (Enterprise's `remove_powered_by_badge`; a payload without the field keeps
  the badge). No links to storefront routes, no about text, no social links
  (`storefronts.social_links` is not exposed by `GET /storefront/{slug}`).
- **Languages (English and French, 2026-11-14).** Everything the storefront
  itself says comes from `lib/storefront-messages-en.ts` and
  `-fr.ts` (French is typed `Record<MessageKey, string>`, and
  `__tests__/storefront-i18n.test.ts` fails if any key is missing, untranslated
  or has different `{placeholders}`). `lib/storefront-i18n.ts` holds
  `translate`, `translatePlural` (French treats 0 as singular), the locale list
  (pinned equal to `laravel-server/app/Support/StorefrontLocales.php`) and
  `formatStorefrontMoney` (`Intl`, so `1 500 FCFA` in French and `₦1,500` in
  English; `formatMoney` in `lib/utils/currency.ts` now delegates to it and
  prints a space after a bare currency code, e.g. `KES 1,000`). The layout wraps
  every storefront route in `StorefrontI18nProvider` with the store's
  `storefront.locale` as the default and `enabled_locales` as the choices; the
  visitor's pick is kept in `localStorage` (`dumosrx-storefront-locale`) and
  only honoured if the store offers it. Because the pages are static, the HTML
  is built in the store's default language and switches after hydration, via
  `useSyncExternalStore` (server snapshot = default) so there is no mismatch.
  `LanguageSwitch` sits in the utility bar and renders only with two or more
  languages. Components read text through `useStorefrontI18n()` (`t`, `tp`,
  `money`); a component rendered outside a provider falls back to English, which
  is why component tests need no wrapper. Opening hours and times are locale
  aware (`18h00`, `lun – sam` in French). Page `<title>` and Open Graph text use
  the store's default language. **Not translated:** the `/about`, `/faq`,
  `/locations`, `/track` and `/prescription` pages (unlinked, reachable only by
  old URLs), error text that comes back from the API, and `<html lang>` in the
  initial HTML (the root layout fixes it to `en`; the provider corrects it after
  hydration). Product names, categories and the owner's tagline are never
  translated. To add a language: a messages file, `STOREFRONT_LOCALES`,
  `LOCALE_NAMES`, the PHP list, and a plural rule if it is not one/other.
- **Branch paths (2026-11-17).** Branch pages live at `/s/<brand>/<branch>/...` (home, catalog,
  checkout, order); about, FAQ, locations, track and prescription stay brand-level. The trick that
  keeps the diff small: the whole storefront already threads one `storeSlug` prop, so a branch
  page passes `"<brand>/<branch>"` (a *scope*, `lib/storefront-scope.ts`) and every link and the
  cart key come out per branch for free. API helpers (`getStorefrontData`, `getStorefrontProducts`,
  services, repricing, checkout) split the scope with `parseStorefrontScope` and send the branch
  as `?branch=` / `branch_id`. The `[branch]` routes are thin wrappers (`lib/storefront-branch-route.ts`)
  that call the brand page with the scope. `MobileCartBar` sits in the shared layout, so it reads
  the scope from the pathname (`scopeFromPathname`, which treats any second segment that is not a
  page name as a branch). `output: export` refuses an empty `generateStaticParams`, so a build with
  no multi-branch storefront emits one `_none/_none` pair that the route turns into a 404;
  `verify-storefront-output.mjs` skips that directory. Carts are per branch, so switching branch
  no longer clears the cart.
  A multi-branch storefront's brand-level home, catalog, checkout and order pages redirect in the
  browser (`BranchCanonicalizer`, in the shared layout) to the main branch's page, so a customer always
  has one per-branch cart; static pages cannot redirect on the server. The branch switcher keeps the
  catalog page when you switch. Paystack's return address is the branch's own checkout
  (`StorefrontBranchSlugs::checkoutPath`), otherwise the return would land on the main branch with
  the wrong cart.
- **Old `/store/` links (2026-11-17).** `app/store/[store_slug]/[[...rest]]` is a static redirect page
  (`LegacyStoreRedirect`) for every old brand-level path (`LEGACY_STORE_PAGES`), keeping the query string
  and hash, so a till that still shows `dumosrx.com/store/<slug>`, a shared link, or a Paystack return
  (`?reference=`) started before the rename still lands on `/s/...`. It needs no host configuration (an
  `.htaccess` rule would, and the host's current file is not in the repo). Remove it once no till build
  older than 2026-11-17 is in the field and no pre-rename Paystack payment can still return; say so in the
  PR that removes it. Related housekeeping: the `_none/_none` placeholder is excluded from both web FTP
  syncs, the reserved branch names are pinned equal to the server's list by `storefront-scope.test.ts` and
  `StorefrontBranchSlugsTest`, and a cart saved under the brand slug is carried to the main branch's scope
  by `BranchCanonicalizer` (`moveCart`) when the storefront gains a second branch. The canonicalizer never redirects a URL carrying `?reference=` or `?trxref=` (a Paystack return), because the pending checkout is stored under the scope the payment started in and a redirect would make the form look under another key and show the orphan-reference state for a customer who has already paid.
- **Services (2026-11-16; bookable 2026-11-17).** When `storefront.show_services` is set (baked at build),
  `StorefrontServices` fetches `/storefront/{slug}/services` in the browser and renders
  nothing if the list is empty. It has a count, category chips ("All · N" plus each category) and
  `StorefrontServiceCard`s (a `CategoryTile` for the icon, name, description, price). A priced service has a
  "+" button ("Book: {name}") that adds it to the cart as `kind: "service"`; a service with no price shows
  "Price on request" and Enquire on WhatsApp instead. `lib/storefront-cart-lines.ts` turns a cart line into
  `{ service_id }` or `{ product_id }` for checkout and `checkout/initialize`; it lives outside
  `use-cart-store.ts` because several tests mock that module whole. `useCartRepricing` re-prices the cart on mount
  because the server prices an order from ids and quantities, never from the cart's cached prices, and a failed
  products lookup is shown as unconfirmed pricing rather than passed off as confirmed. It asks for products and,
  when the cart holds a booking, the services list at the same time (`Promise.all`); the products lookup still
  gets every cart id and supplies currency and `online_payment_available`. A service the store stopped offering
  is dropped. A failed services lookup leaves booked lines at their cart price and does not mark the product
  prices unconfirmed; checkout re-prices them on the server anyway. The cart drawer, checkout summary
  and confirmation tag service lines "Booking". `OrderingSteps` takes `hasServices` and then explains booking
  and pay-now/pay-at-store; without it the copy is unchanged. The order confirmation shows when it was placed
  (`dd/MM/yyyy HH:mm`), a booking note when any line `is_service`, and a Print button (`window.print()`, the
  buttons are `print:hidden`). There are no time slots by design (spec
  `docs/superpowers/specs/2026-11-17-storefront-service-booking-design.md`). Ship the API before the web build:
  an API older than this change answers a `service_id` line with a 422, so a customer's booking would fail.
- **Home grids end in a "+ N more" tile (2026-11-17).** `homeGridLayout()` (`lib/storefront-home-grid.ts`)
  fills two rows at lg (4 columns) and xl (5) and four rows of products or three of services on a phone
  (2 columns); when the list overflows, the last cell is `HomeGridMoreTile` with the count left at that width.
  Every card is in the DOM and hidden per breakpoint with literal `hidden`/`lg:block`/`xl:block` classes,
  because the page is a static export and cannot measure the viewport; the tile renders one count per
  breakpoint the same way. The products tile links to `/catalog` (the "View all N products" button stays
  below it); the services tile expands the section in place, since there is no services page, 50 services at a
  time with a "Show more services" button for the next 50 (§8 pagination). Chips share
  `categoryChip()` in `lib/storefront-styles.ts`. Both sections use the theme's CSS variables only, so every
  theme and preset styles them the same way the product cards are styled.
- **Checkout (2026-11-15).** `CheckoutForm` takes the store's
  `payment_instructions`, `delivery_available`, `delivery_note` and
  `pay_on_delivery`. `CheckoutContactFields` collects name, phone and an optional
  email (required only for Paystack), a pickup/delivery choice when the store
  delivers, and an address only for delivery. `availablePaymentMethods()`
  (`lib/storefront-checkout.ts`) decides what is offered: pay at pickup or on
  delivery (delivery only if the store accepts it), transfer **only when the
  store wrote payment instructions** (so nobody is offered a way to pay with no
  details), and Paystack when the store has a payout account; if none remain the
  form says so and blocks the order. The chosen method is whatever is actually
  offered, so switching to delivery cannot submit an option that vanished. On
  success the customer lands on `/s/<slug>/order/?id=<order id>`
  (`OrderConfirmation`, static page, id read from the URL, order fetched from the
  public lookup): order code, items, total, how it is received and paid, the
  store's payment details for a transfer, a prefilled **Send my order on
  WhatsApp** button (only if the store has a WhatsApp number), the store's phone,
  and plain wording that the store may phone to confirm and that **no text
  message is sent**. The customer's name, phone, email and address are remembered
  in `localStorage` (`dumosrx-checkout-details`) after a successful order and
  prefill the next one. The confirmation page also reflects the order's state:
  "the store says it is ready" once staff mark it ready, and an expiry message
  for an unpaid order that timed out (`ready`/`cancel_reason` from the lookup).
- **Stock, prices and time zones are live, never trusted from the build
  (2026-11-14).** Stock movements do not dirty a storefront, so the
  `stock_quantity`/`in_stock` baked into the static HTML can be arbitrarily
  stale: a card built "Out of stock" would stay disabled after a restock. So
  `withoutStock()` strips them until a live list arrives (the home page's
  `useLiveFeatured` refetches just the products (and every size of each dish) on show, by id, via
  `GET /storefront/{slug}/products?ids=` (cheap, and keeps the built order; an
  answer containing ids it was not asked for, i.e. an older API that ignored
  `ids`, is ignored, as is the same case in cart repricing); the shop's
  `useStorefrontCatalog` refetches page 1), and cards show no hint and a working
  "+" until then. Open/closed status is computed against the store's own time
  zone (`store.timezone` from the API, via `Intl`); a missing, `UTC` (the column
  default, i.e. unset) or unknown zone falls back to the visitor's clock. The
  add button is the accent with `--primary-foreground` on every preset, because
  an accent-coloured icon on the dark workshop ink failed 3:1 for most accents.
  A WhatsApp number must start with `+` and the country code (`wa.me` rejects a
  local `0803...` number).
- **Storefront states and accessibility (phase 5, 2026-11-14).** The home and
  shop show `StoreClosedNotice` under the header while the store is closed by
  its hours (browser clock, nothing when no hours are set); a store with no
  products gets a card, not bare text; the shop hides the category sidebar and
  chips when the store has no categories; `ProductGridSkeleton` stands in while
  the first load is under way. Every storefront button, chip, link and input
  takes the shared `FOCUS_RING` (`lib/storefront-styles.ts`), the header opens
  with a "Skip to content" link to each page's `#main-content`, and the cart
  button's accessible name is its visible text plus the count ("Cart 2") so it
  passes Lighthouse's label-in-name audit. The shop reads `?q=`/`?branch=`
  from `window.location` through `useSyncExternalStore`, **not**
  `useSearchParams`, which would force the whole shop out of the static HTML
  into client-side rendering. Measured mobile Lighthouse (local, gzip,
  2026-11-14): accessibility 100 home and 98 shop, performance 86 on both;
  see `docs/KNOWN_BUGS.md`, Engineering notes.
- **Storefront themes** (`lib/storefront-themes.ts`). Each theme sets
  `--primary`, `--primary-foreground` and `--ring` for light and dark mode.
  `app/s/[store_slug]/layout.tsx` is the one place a theme is applied
  for every storefront route: it renders a `display: contents` wrapper with
  `data-storefront-theme=<id>` and one `<style>` from `storefrontThemeCss()`,
  whose rules match `:root:has([data-storefront-theme=…])` so portalled UI
  (the cart sheet, dialogs, toasts) is themed too, not only the page tree.
  The id `emerald` is the default and emits **no** rules, so a store without
  a theme looks exactly as before; its registry values are a copy of
  `globals.css`'s `--primary`/`--ring` (which is a blue, despite the name:
  the id predates the palette and is the DB column default, so it cannot be
  renamed) and `__tests__/storefront-themes.test.ts` fails if they drift.
  The same test computes every theme's foreground-on-primary contrast
  (≥ 4.5:1, light and dark) and pins the id list equal to
  `laravel-server/app/Support/StorefrontThemes.php`, which is the allow-list
  the server validates against. An unknown or missing theme falls back to
  `emerald`. To add a theme: add it to both lists, run that test.
- **Style presets** (`lib/storefront-presets.ts`, storefront redesign phase 1,
  2026-11-14; plan and decisions in `docs/storefront-redesign.md`). A preset
  (`workshop`, `clinic`, `studio`, and the admin-only `market`, `boutique`, `grove`) is a bundle of tokens (fonts, page and ink
  colours, card radius, button shape, hero variant, default accent) and is
  also a theme id: the three ids sit in `STOREFRONT_THEMES` and in the PHP
  allow-list, so the existing admin picker assigns them. A legacy accent
  theme has no preset of its own and resolves through
  `resolveStorefrontPreset(themeId, storeType)` to `clinic` for a pharmacy and
  `workshop` otherwise, keeping its accent. The layout emits
  `data-storefront-preset` and `storefrontPresetCss()` (the `--sf-*` variables,
  same `:root:has()` pattern as themes), plus `storefrontAccentCss()` when
  `storefront.accent` is a valid `#RRGGBB`; `lib/storefront-accent.ts` picks
  white or ink text on it (WCAG 4.5:1) and reports `readable: false` when
  neither passes. Adding a look is one `STOREFRONT_PRESETS` entry plus the
  PHP id. Nothing reads the `--sf-*` variables yet: phase 2 (home page and
  product card) is the first consumer, so existing stores look unchanged.
  Preset fonts are self-hosted from `public/store-fonts/` and **not** loaded
  through `next/font` (changed 2026-11-14): `lib/storefront-fonts.ts` emits
  `@font-face` rules for only the active preset's faces
  (`storefrontFontFaceCss([id])`, rendered in the layout's `<style>`) and the
  layout calls `react-dom`'s `preload()` for that preset's display font alone,
  so a store downloads and preloads nothing from the other presets. The admin
  Storefront tab declares all faces once for its previews. A new preset's fonts
  go in `public/store-fonts/` and `FONTS`/`PRESET_FONTS`; the test checks every
  referenced file exists. The family names in `STOREFRONT_PRESETS` are the same
  strings as the `@font-face` families. Presets define a light palette only; storefront dark mode
  reuses the same accent and has not been designed per preset.
- **Only a super admin changes a store's look, and it ships by hand**
  (storefront redesign phase 4, 2026-11-14; rebuilt as one draft form in Phase 9,
  2026-12-29). The admin store detail's **Storefront** tab is described under
  "Store details is five tabs" (`storefront` bullet). Style tiles use
  `StorefrontPresetPreview`, which applies the preset's tokens and accent as
  inline custom properties, never the global `storefrontThemeCss()`, whose
  `:root:has()` rules would recolour the whole admin; the full draft preview runs
  in a same-origin frame for the same reason. Admin saves only mark the store
  pending; nothing ships until the 03:00 Africa/Lagos rebuild or **Rebuild
  storefronts now** (`StorefrontRebuildButton`, behind a `ConfirmDialog`,
  `POST /admin/storefront/rebuild`), which redeploys every storefront. Store owners can also change the look from the till, but only for a store where a super admin turns on "Let the owner change the look" (`owner_style_enabled`, off by default, because each owner save queues a full automatic rebuild); otherwise the till tells them to contact their account manager.
- **Storefront Header Branch Selector:** `StoreBranchSelector`, wrapped in
  `<Suspense fallback={null}>`. When multiple branches exist under the owner,
  users can switch branches (`?branch=<id>`), with a confirmation modal
  clearing the cart if items were staged.
- **Offline / Sandbox Builds:** When `STOREFRONT_ALLOW_EMPTY=1` is set in offline or
  sandbox environments without a live backend, `lib/api/storefront-data.ts` supplies
  the placeholders in `lib/api/storefront-demo-data.ts` (a storefront profile and
  12 sample products, so the home page and shop render something to look at) and
  static export prerendering (`/s/demo`, `/about`, `/locations`, `/faq`,
  `/catalog`, `/track`, `/prescription`, `/checkout`) succeeds without a mock
  server. `next.config.ts` republishes the flag to the browser as
  `NEXT_PUBLIC_STOREFRONT_SANDBOX`, because the shop refetches its products at
  runtime and would otherwise call a real API; `demoCatalog()` answers search and
  category filters from the demo products. `STOREFRONT_DEMO_THEME=<id>` previews the demo store in a theme, and
  `STOREFRONT_DEMO_STORE_TYPE=<type>` (default `pharmacy`; e.g. `beauty`, `hardware`, `retail`) previews that type's copy, and
  `STOREFRONT_DEMO_ACCENT=#RRGGBB` previews an accent override.
- **Store-type copy** (`lib/storefront-copy.ts`). `GET /storefront/{slug}`
  returns `store.store_type` (the selected branch's, since 2026-11-14). Every
  piece of storefront copy that differs by store type (FAQ, About, Locations
  subtitle, footer fallback, the order tracker's labels) comes from
  `storefrontCopy(store)` and the hero's default tagline from
  `storefrontTaglineKey(store)`; do not hardcode pharmacy wording in a component.
  `pharmacy` gets the pharmacy copy, `beauty` and `hardware` get their own
  FAQ/About wording and tagline (`tagline.beauty`, `tagline.hardware`), and every
  other type, including a missing, null or unknown one, gets the neutral retail
  copy with no prescription Q&A and no dispensary/medication wording. Since
  2026-11-27 a missing type is no longer read as `pharmacy`: the server has sent
  `store_type` on every storefront payload since the field existed and now
  normalizes unknown values to `general` (`App\Support\StoreTypes`), so the
  only way to get no type is a fixture. `isPharmacyStore()` is true only for
  an explicit `pharmacy`.
- **Store type list** (`lib/constants/store-types.ts`). `STORE_TYPES` feeds the
  register form's select and its zod enum, and the storefront header's type
  label (`type.<value>` in both message files, plus the legacy `type.retail`).
  It is a deliberate copy of `client/lib/constants/store-types.ts`, because the
  two packages share no code; `__tests__/store-types.test.tsx` pins it to
  `laravel-server/app/Support/StoreTypes.php::IDS`. Add a type in all three.
- **A storefront never renders the DumosRx marketing footer.** All
  `[store_slug]` routes use `components/storefront/storefront-header.tsx`
  (logo + store name, linking home, the nav and the cart) and
  `storefront-footer.tsx`. The checkout page fetches the store too, so its
  header shows the store and its cart formats in the store's currency;
  `getStorefrontData()` is a plain GET `fetch`, which Next request-memoizes
  within one render, so the page, the layout and `generateMetadata` share
  one request.
- **The header store name wraps, it does not truncate.** It is
  `line-clamp-2 leading-tight break-words` beside the logo inside the fixed
  `h-16` header, and `storeNameTextClass()` (`lib/storefront-display.ts`) steps
  the font down for names over 16 characters on phones and over 28 on wider
  screens, so a real name such as "Cutis Aesthetics & Med Spa" shows whole at
  390px. The nav and cart are `shrink-0 whitespace-nowrap`, so the name gives
  way instead of them. Anything past two lines is clamped; the full name stays
  on the home link's `title` and accessible name. The footer and breadcrumb
  print the name unclamped.
- **Contact details are one labelled block**, `store-contact-block.tsx`
  (Address / Phone / Email, `tel:`/`mailto:` links), rendered only when the
  store has at least one. `lib/storefront-display.ts`'s `storeAddressLine()`
  joins `address` and `location` and drops a case-insensitive duplicate.
- **Product names are title-cased at display time only**, through
  `toDisplayTitle()` — card, toast, cart drawer and checkout summary. The cart
  and the checkout payload keep the raw catalogue name. A word containing a
  digit is left as typed (`500MG`, `B12`), because guessing unit casing is
  worse than leaving it.
- **Colours are semantic theme classes** (`text-primary`,
  `text-muted-foreground`, `bg-muted/40`, `text-destructive`, ...), never
  palette literals such as `text-emerald-600`/`bg-gray-50`, because the
  per-store themes above work only by swapping those variables.
- Carts are partitioned per storefront by `storeSlug`
  (`lib/store/use-cart-store.ts`), which is why every storefront component
  takes the slug. A single global cart (the pre-2026-09 shape) sent items added at one store to another store's checkout; the persisted v1 shape is dropped on load (persist `version: 2`) because its items cannot be attributed to a store. `reconcilePrices` drops any line missing from the price map it is given. Prefer `useCart(storeSlug)` over touching `carts`.
- Both routes must `await params`: under Next 16 it is a plain Promise in a
  production build, and reading `params.store_slug` synchronously yields
  `undefined` (see "Running things" below). `CheckoutForm` reads
  `useSearchParams()` for the Paystack return, so it stays inside a
  `<Suspense>` boundary or the static export's prerender of the checkout page
  fails.

## Store subdomains (`{label}.dumosrx.com`, 2026-12-03, DEC-008)

- **How it works:** the cPanel wildcard `*.dumosrx.com` uses the same `/dumosrx.com` docroot. `public/.htaccess`
  (copied to `out/` by `next build`) internally rewrites `{label}.dumosrx.com/x` to `/s/{label}/x`, so the
  address bar keeps the subdomain. Not rewritten: paths under `/s/`, `/_next/`, `/store-fonts/`, `/images/`, any
  existing file, the apex, every reserved label (the alternation in the host condition), two-level hosts
  (`api.dev`, `report.care`, ...) and uppercase hosts (browsers send lowercase). A path whose last segment has no
  dot and no trailing slash gets a 301 to the same path plus `/` (relative, so it keeps the scheme) because the
  export uses `trailingSlash`; RSC payloads (`*.txt`) are rewritten without the slash.
- **The file replaces the live one.** The FTP sync makes the server match `out/`, so `.htaccess` must keep the
  live file's only line, `Options -Indexes`, first. `scripts/verify-storefront-output.mjs` fails the deploy if
  `out/.htaccess` is missing. The same file also lands in `/dev.dumosrx.com/` via `deploy-dev.yml`; there the
  host never matches, so only `Options -Indexes` applies.
- **Reserved labels** equal `App\Support\ReservedStoreSlugs::ALL` and `RESERVED_SUBDOMAINS` in
  `lib/storefront-host.ts`; `__tests__/store-subdomain-htaccess.test.ts` and the server's
  `ReservedStoreSlugsTest` pin all three equal. Add a label in all three in one change.
- **The test is an emulation of the rule text, not Apache.** It parses the `RewriteCond`/`RewriteRule` lines
  and replays them in JS for sample hosts and paths. It does not prove real mod_rewrite (or LiteSpeed) behaviour:
  PCRE lookahead support, `%N` backreferences (the host condition is last in each block on purpose, because
  `%N` comes from the last matched condition), `-f` against the real disk and `DirectoryIndex`. Smoke-test a
  real `{label}.dumosrx.com` after the first deploy.
- **No force-HTTPS yet.** HTTPS on the wildcard works (checked 2026-12-09 with one read-only request to an
  unused `{label}.dumosrx.com`: TLS 1.3, served by Cloudflare, certificate for `*.dumosrx.com` issued by
  Let's Encrypt, expiring 2027-03-04). Which runbook steps below were executed, and whether the origin runs Full
  (strict), is unrecorded. Add this block at the top of the `<IfModule>` only after HTTPS is verified on a real
  store `{label}.dumosrx.com` and the SSL mode is confirmed. Behind Cloudflare Full (strict) the origin sees
  HTTPS, so `%{HTTPS} !=on` is safe; under Flexible SSL the origin sees HTTP and this rule would loop:
  ```apache
  RewriteCond %{HTTPS} !=on
  RewriteCond %{HTTP_HOST} ^(?!(?:api|app|care|dev|downloads|report|www|admin|mail|ftp|cpanel|webmail)\.)([a-z0-9-]+)\.dumosrx\.com$
  RewriteRule ^ https://%{HTTP_HOST}%{REQUEST_URI} [R=301,L]
  ```
  Then relax the test that asserts the file has no `%{HTTPS}`.
- **In the browser:** the static HTML is shared, so links still render as `/s/{slug}/...` (no hydration
  change). `SubdomainUrlCleaner` (storefront layout) replaces the address with the clean path after every
  navigation, on the store's own subdomain only (`toHostPath`); Next's patched `history.replaceState` keeps
  `usePathname` in step. Next reads `usePathname` from the address bar, so code that parses the storefront path
  must pass it through `toStorefrontPathname(pathname, hostname)` first (`MobileCartBar`, `BranchCanonicalizer`);
  otherwise `/ikeja/catalog/` loses its branch cart scope. Server render sees no hostname and is unchanged.
- **Paystack return:** a checkout started on the store's own subdomain returns there (`/checkout/?reference=`), so the
  per-origin cart and pending checkout are found (A-451, `StorefrontBranchSlugs::checkoutUrl` on the server).
- **Tab icon and title (A-447, A-456):** every storefront page's metadata uses `storefrontIcons(storefront)` from
  `lib/storefront-metadata.ts` (the profile's `logo_image_url`, else an `https://` `logo_url`, else the neutral
  `public/storefront-icon.svg`, never the DumosRx favicon or an inline data URI). Read the logo from
  `storefront`, not `store`: the API's `store` object has no `logo_url`, which is why every live tab showed the
  neutral icon before A-456 and an `{ absolute }` title (`withStorefrontTitle`), so the root `"%s | DumosRx"` template never
  applies. A new storefront page must do both; `__tests__/storefront-page-metadata.test.ts` lists every page.
- **Share tags and manifest (A-452, 2026-12-04):** all storefront metadata goes through `storefrontShareMetadata`
  in `lib/storefront-metadata.ts`, so no storefront page inherits the root DumosRx `openGraph`, `twitter`,
  description or manifest. Each page carries `og:title` (its own title), `og:url` and canonical (its own page under
  `https://dumosrx.com/s/{slug}/`, branch pages under `/s/{slug}/{branch}/`; subdomain canonicals are not decided),
  `og:site_name` (store name), `og:locale` (`en_US`/`fr_FR` from the store locale), `og:type`, `twitter:card` and
  `og:image`. The image is the same logo as the icon (`logo_image_url`, the API's
  `GET /storefront/{slug}/logo` that serves the stored data URI as a real image, or an `https://` `logo_url`) with
  `twitter:card` `summary`; with no logo image it is the neutral 1200x630 `public/storefront-og.png`
  (`summary_large_image`). The header and footer `<img>` still use the inline data URI (A-453). `manifest: null` stops a storefront offering to
  install as DumosRx; the trade-off is that a storefront is not installable at all (a per-store manifest would need
  a generated file per slug). The service worker registration (`PwaRegistrar`) is unchanged. After a local
  `STOREFRONT_ALLOW_EMPTY=1 npx next build --webpack` (Turbopack refuses a symlinked `node_modules` in a worktree),
  `__tests__/storefront-built-html-share-tags.test.ts` checks the real `<head>` of every demo page; it is skipped
  when `out/` is absent, as in CI. To check the logo path, build and run the test with the same
  `STOREFRONT_DEMO_LOGO_IMAGE_URL` (it becomes the demo's `logo_image_url`).
- **WhatsApp shows no link preview: checks (production only, none verified yet).**
  1. `curl -sIL -A "WhatsApp/2.23.20.0" https://dumosrx.com/s/{slug}/` must end in one `200` with `text/html`,
     no more than one redirect (`/s/{slug}` without the slash costs a 301), and no 403/406/challenge page. Repeat
     with `-A "facebookexternalhit/1.1"`. A 403 means the host (Namecheap Imunify360/ModSecurity) or, once it is in
     front, Cloudflare (Bot Fight Mode, WAF custom rules, Browser Integrity Check, "Under Attack" mode) blocks the
     crawler; allow both user agents (Cloudflare: skip rule for verified bots).
  2. `curl -s -A "WhatsApp/2.23.20.0" https://dumosrx.com/s/{slug}/ | grep -o '<meta property="og:[^>]*>'` must
     list the tags; `og:title` must sit near the top of `<head>` (at ~3.5 KB after dropping `experimental.inlineCss` for A-454; do not re-enable `inlineCss` without ensuring share tags stay ahead of CSS).
  3. `curl -sI https://dumosrx.com/storefront-og.png` must be `200` `image/png` over a valid certificate.
  4. Paste the URL into the Facebook Sharing Debugger (developers.facebook.com/tools/debug), press Scrape Again,
     and read its warnings.
  5. WhatsApp caches a preview per exact URL: test with a fresh query each time (`/s/{slug}/?v=2`), in a chat
     where the link was never sent, and wait for the preview before sending.
  6. Store logo (A-456): `curl -s https://dumosrx.com/s/{slug}/ | grep -o '<link rel="icon"[^>]*>'` must show
     `https://api.dumosrx.com/api/v1/storefront/{slug}/logo?v=...` for a store with a PNG/JPEG/WebP/GIF logo, and
     `curl -sI` on that URL must be `200` with the image type and `Cache-Control: public, max-age=86400`. Then
     open the store (subdomain and `/s/{slug}/`), hard-reload (Cmd+Shift+R) to bypass the favicon cache and check
     the tab icon; browsers keep favicons in a separate cache, so a private window is the surer check. Re-run
     check 5 with a fresh `?v=` and expect the logo as a small `summary` preview.
- **Cloudflare SSL runbook (partly in place: Cloudflare already fronts `*.dumosrx.com` as of 2026-12-09; step status UNVERIFIED).** Goal: HTTPS for `*.dumosrx.com` without buying a
  wildcard certificate.
  1. In cPanel Zone Editor, export the `dumosrx.com` zone (keep the file as the rollback).
  2. Add the site to Cloudflare (Free) and recreate every record from the export; check MX, TXT (SPF, DKIM,
     DMARC) and every explicit host before changing nameservers.
  3. `*` (wildcard A record to the cPanel IP): Proxied (orange cloud), so Cloudflare Universal SSL covers
     `{label}.dumosrx.com`.
  4. Explicit hosts DNS only (grey cloud), keeping their cPanel AutoSSL certificates: `api`, `app`, `care`, `dev`,
     `downloads`, `report`, `www` and the two-level hosts (`api.dev`, `app.dev`, `api.care`, `report.care`), plus
     `mail`, `ftp`, `cpanel`, `webmail` (mail and FTP cannot go through the proxy). Proxy the apex only once it is
     checked to work proxied.
  5. Switch the nameservers at Namecheap to Cloudflare's; wait for the zone to be Active.
  6. SSL/TLS mode **Full** first (the origin's AutoSSL certificate does not cover the wildcard; Full accepts it),
     then create a Cloudflare **Origin CA** certificate for `dumosrx.com` and `*.dumosrx.com`, install it in cPanel
     SSL/TLS for the wildcard host, then switch to **Full (strict)**. Never Flexible: the origin would see HTTP.
  7. Turn on **Always Use HTTPS** at the edge. That replaces the `.htaccess` force-HTTPS snippet above, which then
     stays out of the file.
  8. Verify on a real store: `https://{label}.dumosrx.com/`, `/catalog/`, a branch page, add to cart, a Paystack
     test checkout that returns to the subdomain.
  9. Re-run the WhatsApp checks above through Cloudflare: Bot Fight Mode and Super Bot Fight Mode can challenge
     `facebookexternalhit`/WhatsApp, so allow verified bots before testing a shared link.

## Download and site URLs come from `lib/constants.ts` (A-104)

`DOWNLOAD_URL` and `WEB_APP_URL` are env-overridable
(`NEXT_PUBLIC_DOWNLOAD_URL`, `NEXT_PUBLIC_WEB_APP_URL`), so nothing under
`app/`, `components/` or `hooks/` may spell those domains out — a hardcoded
copy silently makes the override a no-op (a staging build pointing testers at
production binaries). Both Downloads pages now share
`FALLBACK_RELEASE_LINKS` from `lib/api/release-hooks.ts` instead of their own
literal defaults, and `app/layout.tsx`'s OpenGraph/Twitter metadata is built
from `WEB_APP_URL` like `app/sitemap.ts` already was.
`__tests__/no-hardcoded-domains.test.ts` scans those three directories and
fails on any new literal.

## What an admin card may render from a failed request (A-224)

`lib/api/base-client.ts`'s response interceptor no longer promotes
`error.response.data.message` onto `error.message` unconditionally — it asks
`presentableErrorMessage(status, data)` first, and every admin card inherits
that decision because they all render `error.message`.

- A **5xx**, a status-less response, a body carrying Laravel's debug keys
  (`exception`/`file`/`line`/`trace`), or a message matching
  `EXCEPTION_SHAPED_MESSAGE` becomes `SERVER_FAULT_MESSAGE`. Before this, a
  `QueryException` rendered verbatim in the Till Access card, bcrypt hash,
  encrypted code value, DB host and schema name included.
- A **deliberate 4xx refusal keeps the server's own wording** — the 422
  till-code cap, the 422 storefront-slug messages. That is A-207's fix and it
  must not regress: an invisible refusal costs more than a blunt one.
- The **raw** message still goes to the log buffer and the
  `/logs/client-error` report. Detail belongs in the log; the card gets a
  sentence an operator can act on.

So: do not add a card that reads `error.response.data.message` directly, and
do not widen the gate to make a 500 "more helpful". If a 5xx needs a specific
message, the server should return it as a deliberate 4xx. The one other direct
reader, `components/admin/views/email-templates-tab.tsx`, routes through the
same helper (it still prefers a 422's per-field `errors`, which is detail the
server validated on purpose).

## A Sentry event count is a sample, not an occurrence count (2026-10-19)

`AdminHealthService::getRecentErrors()` reads Sentry's own `count` per
unresolved issue and `components/admin/operations/sentry-issues-card.tsx`
renders it. Since 2026-10-19 that number is a **lower bound**, not a total:
`logCrash` throttles the Sentry send to one event per crash fingerprint per
hour (`SENTRY_THROTTLE_MS`, see `client/AGENTS.md`, "What reaches Sentry") and
non-production environments set `SENTRY_SAMPLE_RATE=0.1`. Sentry groups
repeats, but it only ever counts the events it was actually sent.

So the card renders `≥ N events` with the sampling named in the header, and
the **true** figure is `feedback.occurrence_count` — maintained per fingerprint
by `logCrash`, synced up with the crash row, and touched by no throttle. The
feedback list (`components/admin/views/feedback-tab.tsx`) shows it whenever it
is above 1; `FeedbackItem.occurrence_count` is optional because older rows and
older client bundles do not carry it, so a missing value reads as 1 rather
than as zero.

Do not re-render a bare Sentry count anywhere, and do not try to join a Sentry
issue to a `feedback` row: Sentry's grouping key and our
`area|message|first stack line` fingerprint are different schemes and there is
no reliable mapping between them. The honest presentation is the two numbers
side by side, each labelled for what it is.

## Telemetry redaction and session-end cache hygiene (A-100/A-107)

`lib/api/logger.ts`'s `sanitizePayload` masks (never drops) sensitive values,
so a report keeps its shape and stays diagnosable. It matches two ways:
`SENSITIVE_KEY_FRAGMENTS` as substrings (`password`, `token`, `pin`,
`credentials`, `customer_*`) and `SENSITIVE_KEY_NAMES` as whole keys
(`email`, `phone`, `address`, …) so `store_name`/`product_name` survive while
a bare `email` does not. This matters because the response interceptor
reports **every** failed request's body to `/logs/client-error`, which is
unauthenticated on non-`/admin` paths, and the storefront checkout body is
the one place a member of the public types their name, phone, email and
delivery address (A-107). Adding a PII field to a public form means adding
its key here.

**Anywhere `sessionVerified` goes false, `useAdminStore.getState().reset()`
must run** — it is what removes the persisted `admin-storage` platform
summary (revenue, recent store names, owner emails) from `localStorage`.
Call sites: `logout()`, `initSession()`'s catch, and `base-client.ts`'s 401
refresh-failure branch. Previously only Sign Out cleared it, so a lapsed
session left the summary readable on a shared machine indefinitely (A-100).

## Numeric platform-config fields: draft/commit, never raw `Number()` (A-97/A-98)

`components/admin/numeric-config-input.tsx` (`NumericConfigInput`) is the only
way a number should reach platform config state. `onChange={(e) => Number(e.target.value)}`
is banned on these fields: `Number("") === 0`, so clearing a box to retype it
used to commit `0` instantly — a zero-day trial, a paid tier admitting no
staff, a 0% referral reward, a 0% platform commission (A-97). The component
holds the raw text as a local draft, commits only a value its `isAcceptable`
predicate accepts, shows the rejection inline, and **discards the draft on
blur** so what's on screen is always what would be saved (so a test that
clears a field and then types must clear again after touching another field).

Current call sites: `plan-tier-card.tsx` (prices, staff/store limits),
`subscription-config-tab.tsx` (`trial_days`), `storefront-commission-card.tsx`,
`marketing/referrals-settings-form.tsx`. Server-side floors mirror them in
`laravel-server`'s `SystemConfigController::validatePlanPricing()` /
`rejectZeroTierLimits()` — a staff/store limit of `0` is rejected outright
(`-1` means unlimited), as is `trial_days` outside 1–365.

**Storefront Commission has its own card** (`storefront-commission-card.tsx`,
split out of `subscription-config-tab.tsx`) because it needed the same
`try`/`catch` + `toast.error` shape as its siblings and a `ConfirmDialog`
naming the before/after rate: its save previously had no error handling at
all, so a 422 was indistinguishable from success (A-98). Every save handler
on this tab surfaces `error.message`; don't pass a bare `async` function to
`onClick`.

**Plan price edits are confirmed by name.** They are the one change on
`subscription-config-tab.tsx` that takes money-visible effect the moment it
saves, so the tab keeps `savedConfig` (the last configuration known to be
stored server-side) and `describePriceChanges()`
(`views/subscription-price-changes.ts`) names every before/after price in the
confirmation. Both config queries gate the whole tab with `ConfigLoadError`:
the Save buttons submit the form's state, so rendering the editor off bundled
defaults after a failed fetch is exactly what let one click reset live plan
pricing.

**The referral wallet adjust dialog picks its user by search**
(`marketing/referrals-user-search-select.tsx`). It replaced a plain `<Select>`
fed by `useAdminUsers()` with default args — page 1 only, ten users, no
search — so on any real platform most wallets could not be selected and
similarly-named users were easy to confuse. Same Command+Popover pattern as
`components/admin/user-selector.tsx`, narrowed to a single selection.

## `platform_admin`/`agent`: "My Stores", the scoped fleet view (A-113)

These two roles register stores (`create_accounts`) but must not see the
platform-wide fleet list — `GET /admin/stores` is `role:super_admin` because
its rows carry every store's revenue. They now get `/admin/stores/mine`,
backed by `GET /admin/stores/registered-by-me`
(`AdminStoreController::storesRegisteredByMe` → `AdminStoreService::getStoresRegisteredBy`),
which returns only stores whose owner carries the caller's id in
`users.registered_by_id` — the column `registerStore()` already sets — and
**no revenue fields at all**. The route is gated on
`permission:create_accounts`, the same permission that lets them register a
store, not on a role string; it must stay registered *above* `/stores/{id}`
or the wildcard swallows it. Coverage:
`laravel-server/tests/Feature/Admin/AdminRegisteredStoresScopeTest.php` and
`web/__tests__/admin-my-stores.test.tsx`.

Still missing for these roles (deliberately deferred, was the other half of
A-113): a UI for `grant-trial`/`activate-plan`. Note those routes are
`permission:grant_trials`, which `RolesAndPermissionsSeeder` grants
`platform_admin` but **not** `agent` — so that surface belongs to
`platform_admin` only, and the sidebar item would need `roles: ["platform_admin"]`.

## Admin nav: one role filter, two renderers (A-96)

`components/admin/sidebar-items.ts` owns both the `sidebarItems` list and
`visibleSidebarItems(role)`, the single role filter. An item with no `roles`
field is **super_admin-only** — that's the default, so only list `roles`
explicitly for what `platform_admin`/`agent` should see. Everything hidden
here is still enforced per-endpoint server-side; the filter exists so those
roles don't get dead links that only 403.

Two components render that list and **both must go through
`visibleSidebarItems`**: `admin-sidebar.tsx` (desktop, `hidden lg:flex`) and
`admin-header.tsx`'s mobile `Sheet`. The sheet is the *only* navigation below
1024px, and it previously mapped `sidebarItems` raw — so an agent on a tablet
saw the whole super_admin nav (A-96). `__tests__/admin-nav-role-visibility.test.tsx`
asserts both renderers agree; don't reintroduce a second copy of the filter.

**A nav item's gate must match its page's narrowest endpoint gate, not the
page's general area.** This rule has already been broken once, in admin Phase 1:
the new Operations item was gated `permissions: ["view_platform_data"]` because
it lives alongside Stores and Platform Users, but the only two endpoints it
calls — `GET /admin/health` and `GET /admin/errors` — are `role:super_admin` in
`routes/api.php`. A delegated role saw the link, clicked it, and got "Failed to
load system data" from a 403. Every backend test passed; only a logged-in
browser check caught it, which is why `.agents/AGENTS.md` §9 requires one for
nav changes. Before adding an item, read the routes its page actually calls.

## Admin information architecture (Phase 1, 2026-10-06)

Spec: `docs/superpowers/specs/2026-10-06-admin-panel-phase-1-design.md`.

- **`/admin/operations` is the single telemetry surface.** It owns
  infrastructure health, the live service probes, and the Sentry issue feed.
  Before Phase 1 this was split in two: a Settings "System Health" tab, and an
  `/admin/system` page that **was not in `sidebar-items.ts` at all** and so was
  reachable only by typing the URL — which is why the Sentry feed was built and
  then never seen. Don't re-add a second telemetry surface.
- **`/admin/system` is a redirect, not a deletion.** It `router.replace`s to
  `/admin/operations` so existing bookmarks resolve. Verified in a browser with
  a live session; note that a hard navigation to any `/admin/*` deep link first
  passes through the layout's `initSession()` restore, so the redirect only runs
  once that succeeds.
- **Operations is super_admin-only**, matching its endpoints (see the rule
  above). If `/admin/health` and `/admin/errors` are ever relaxed to
  `permission:view_platform_data`, relax the nav item in the same change.
- **Email Templates lives under Communications**, beside the broadcast and
  email-campaign tabs that consume templates — not under Platform Settings,
  where editing a template and sending it were two different pages.
- **`DefaultAccountManagerCard` moved the other way**, off the system page into
  Platform Settings, because it is configuration rather than telemetry.
  Settings' default tab is now `billing`.

### Unmeasurable metrics render as unavailable, never as zero

The phase's central rule, and the reason several of these components look
defensive. `AdminHealth`'s `loadAverage`, `memory` and `disk` are `| null`:
`null` means *this host could not measure it*, and the UI must say so
("Unavailable on this host"), never fall back to a `0` or a plausible string.
A zeroed progress bar reads as a healthy idle server; `'Unknown'` reads as a
value. Both are lies. This is not hypothetical — `shell_exec('free -m')` is
blocked on the Namecheap shared host, so the memory reading is `null` in
production, which is exactly what the admin should see.

The same rule governs money and counts: `Subscription Revenue` renders "No
payments yet" rather than `₦0`, and `sync_success_rate_today` renders "No sync
activity" rather than the optimistic `100%` the old UI defaulted to.
`__tests__/no-fabricated-metrics.test.ts` fails the build if any of the
literals Phase 1 removed (`"42ms"`, `|| '100%'`, `High Performance`,
`Status Page Pending`, `WebSocket`, `Global Inventory`) reappears under
`app/admin` or `components/admin`.

### A surface gated more narrowly than the layout needs its own page guard

`app/admin/layout.tsx` admits anyone holding `manage_platform`. So for any page
restricted *beyond* that — super_admin-only, or permission-specific — hiding the
nav item is not enough: a bookmark, a pasted link or a colleague's "have a look
at this" loads the page shell, fires the query, takes a 403, and renders a
generic "failed to load / Retry" screen. That is indistinguishable from an
outage, and the colleague files a bug.

`app/admin/subscriptions/page.tsx` is the pattern to copy: it checks
`checkIsSuperAdmin(user?.role)` **before rendering or fetching anything** and
returns an explicit "only available to super admins" state with a link back to
Overview. A refused role issues **no request at all** — pinned by
`__tests__/admin-subscriptions-gate.test.tsx`.

**This is presentation, not protection.** The route middleware is what refuses
the data; the guard is what makes the refusal legible. Never treat a page guard
(or a hidden button) as a security control. PG-20 is this same defect on
`/admin` (a bookmarked URL; the logo link was fixed under PG-15) — when fixing
it, copy this pattern.

### Subscriptions (Phase 3, 2026-10-07)

Spec: `docs/superpowers/specs/2026-10-07-admin-panel-phase-3-subscription-lifecycle-design.md`.

- **A worklist, not a report.** Four buckets — expiring, trials ending, lapsed,
  payments needing attention — each row carrying the action that resolves it.
- **The actions are the existing ones.** "Change plan" opens the store's
  `ChangePlanDialog` (store summary from `useStoreSummary(store_id)`, which is
  `useAdminStoreDetail` + `toSummary`), so every plan change from the worklist
  records `payment_method` like the store menu does (phase 10 W8, DEC-082). A
  row without a `store_id` keeps only Notify. `EndTrialDialog` and
  `SendNotificationDialog` are unchanged. This page adds no mutation endpoint
  and does not proxy any, so no action's authorisation can be widened from here. Buttons are **hidden via
  `checkHasPermission`, never disabled**.
- **Gated at four layers**: `role:super_admin` route middleware (the control),
  a nav item defaulting to super_admin-only, the page guard above, and
  per-action permission checks on both sides. super_admin-only is a v1 decision:
  these lists carry subscription money data, which `RegisteredStoreSummary`
  already withholds from `platform_admin`/`agent`. A scoped
  "my registered stores" view via `registered_by_id` is the logged follow-up.
- **`trial_conversion_rate` is `null` when no trials started** — render "No
  trials started", never `0%` (reads as "the trial is failing") or `100%`.
- `end_date` is a bare `YYYY-MM-DD`, so it goes through
  `formatDateOnlyToDDMMYYYY`; payment timestamps are ISO and go through
  `formatDateToDDMMYYYY`.
- **The tab labels carry `bucket_counts`** (`BucketTabsList`), so an operator can
  see where the work is without opening all four. The page owns the
  `useAdminSubscriptionLifecycle` call and passes the payload down to both the
  figures and the tabs — one query, not two. While it is loading, labels render
  bare: a count of zero is a fact, an absent payload is not.
- **End trial (DEC-032).** The old `SharedActivatePlanDialog` Start select and
  `SharedGrantTrialDialog` were deleted in phase 10 (W8); the store's Change plan
  offers the queue as "Start when the current plan ends". `EndTrialDialog` is a
  `ConfirmDialog` with `closeOnConfirm={false}`: it stays open and disabled
  while the request runs, closes on success and stays open on a failure (the
  toast explains). It reads `trial` and `covered_after_trial_until` from the
  schedule, so it says a queued plan starts now, or moves up to start when the
  other covering plan ends, or that the other plan keeps running, rather than
  promising Free. It is offered from the store menu and the store detail page
  only when `on_trial` is true, and from the trials worklist (rows with a store),
  all behind `grant_trials`. The store page Plan card shows
  `subscription.scheduled` as "Next: {plan} from … to …, already paid".
- **Rebate (DEC-034).** `ActivatePlanRebateFields`
  (`components/admin/activate-plan-rebate-fields.tsx`) adds "Rebate (₦,
  optional)" and "Rebate reason" (max 120) under Amount Paid. `checkRebate()`
  mirrors the server: a rebate above zero needs a reason, a reason with no
  rebate blocks confirming, and an empty or 0 rebate sends neither field. The
  rebate must be plain naira with at most 2 decimals (`/^\d+(\.\d{1,2})?$/`,
  so `0.001` and `1e3` are refused like the server's `decimal:0,2`) and at
  most `REBATE_MAX` (9999999999.99, the column limit), so the dialog blocks
  what the server would 422. A helper line under the reason says the store
  owner sees it in their Billing history; keep the placeholder free of
  internal-note wording. The subscription worklist's activation now toasts a
  refusal (`onError`), like the store and user pages.
  `ActivatePlanInput` carries `rebateAmount` / `rebateReason`, sent as
  `rebate_amount` / `rebate_reason` on both the `now` and `after_current` paths.
  Amount Paid stays the cash received. Billing history rows carry `rebate`
  (server-formatted: whole naira like `amount`, or with kobo, `₦12,500.50`) and `rebate_reason`, both optional/null on
  rows without one; `BillingRebateNote` renders "Paid ₦50,000 · Rebate ₦30,000
  (reason)" in the store Billing History dialog and the store page Payments to
  DumosRx card, and nothing for legacy rows.
- **Store Billing History dialog** (`BillingHistoryDialog` in
  `components/admin/stores/store-dialogs.tsx`) reads the admin-scoped
  `GET admin/stores/{id}/billing-history`; the owner's own
  `subscription/billing-history` is scoped to the signed-in user, so it cannot
  serve an arbitrary store.
- **Billing and revenue dates (A-519, 2026-12-27):** the Billing History
  dialog, the store detail Recent Transactions card and the Revenue overview
  table render the row's `created_at` (ISO-8601 UTC, additive) with
  `formatDateSafe(created_at, "dd/MM/yyyy HH:mm", date)`; a row without it
  (older server) falls back to the legacy `date` string. Covered by
  `__tests__/admin-billing-history-dates.test.tsx`.
- **Changing the day window resets paging.** A paginated list whose filter
  changes under it keeps asking for a page that no longer exists, and the panel
  then renders "Nothing needs attention here" over a bucket that has entries.
  `useResettingPage(days)` (in `hooks/`) is the seam; reach for it in any panel
  that pairs a page cursor with a filter control.

### Stuck data and divergence visibility (2026-10-07)

> Superseded 2026-12-25 by "Store Sync tab: one row per device". The files named here are deleted; the rules that still apply moved there.

Spec: `docs/superpowers/specs/2026-10-07-stuck-data-and-divergence-visibility-design.md`.

Three sections on the store detail page, all **per-device** — the entire point
is that two devices of one store disagree.

- **`store-stock-divergence-section.tsx`** shows what each device reported
  against what the server computed, snapshotted at report time. Both sides are
  stored, never recomputed on read, so a historical row cannot change meaning
  later.
  - **The figures no longer share a horizontal axis with the controls**
    (2026-10-19, see "The agreement rows are tables" below). Each device is a
    header strip — identity left, status badge / timestamp / actions right,
    `flex-wrap` on the strip's own width — above a **full-width comparison
    table**. That retires the 2026-10-15 hazard at the root rather than
    tuning around it: the actions cluster used to sit *beside* the figures with
    `flex-1` on the wrong column, so on a real store (five-figure counts, a
    long label, a queued-report notice) it outgrew its box and, being
    `justify-end`, overflowed leftwards **across the device's own numbers** —
    the owner saw sentences printed on top of each other. Nothing can now
    collide with the figures because nothing else is on their line. Controls
    still go in the header strip's right cluster.
  - **Counts are `toLocaleString()`'d**: "49680 across 2692 batches" is what
    reached the owner, and five digits are unreadable raw. The queued-report
    state is a fixed-height dashed pill, not loose text, so a row's height does
    not change when a report is requested.
- **`store-queue-state-section.tsx`** lists what is stuck on each device, with
  attempts and a canonical reason. The reason is a slug the device already
  canonicalised — it is never raw error text, and nothing here should start
- **Device version and deployment tell-tale:** Every device row across
  `StoreStockDivergenceSection`, `StoreTableAgreementSection`, `StoreQueueStateSection`,
  `StoreStaffList`, and `StaffDeviceHistory` renders `<DeviceVersionBadge />` (and `<DeviceIdentity />`).
  Wrapped in `<LatestBuildShaProvider value={clientVersion?.build_sha}>` (fed by `useAdminClientVersion()`),
  it compares the device's reported `build_sha` against the live deployed PWA build:
  - 🟢 **Emerald**: `Up to date` when the device's build SHA matches the live deployed PWA manifest.
  - 🟡 **Amber**: `Update pending` when the device's build SHA lags behind the live deployed PWA manifest.
  - **Slate**: neutral fallback when `latestBuildSha` is unknown or running `local` dev.
  rendering one.
- **A store that has never reported says so.** "No reports yet" is not
  "0 divergence" and not an empty table that reads like agreement. This is the
  Phase 1 rule in the place where breaking it costs the most: a silent device
  is exactly the one worth looking at.

**Gating.** The panels are `view_platform_health`; the *commands* are
`role:super_admin` on the route. Because those differ, `StuckItemActions`
checks `checkIsSuperAdmin` itself and renders **nothing** for a delegated
operator — otherwise they see buttons that only ever return 403. Hidden, never
disabled, per the rule above.

**`Abandon` is hidden for business tables.** `ABANDONABLE_TABLES` here mirrors
the server's allowlist (`feedback`, `audit_logs`). The device holds the only
copy of a sale or stock movement, so the control is absent rather than
shown-and-refused. Keep the two lists in step; the server is the enforcement.

**A queued command replaces the buttons.** A command applies on the device's
next sync, which may be hours away or never. `StuckItemActions` reads
`useStoreSyncCommands` and, when a `pending` command matches this exact
device + table + record, renders "<action> queued — applies on <device>'s next
sync" instead of the action buttons. Without that the operator reloads, sees an
ordinary Retry and fires it again. The match is on all three fields: a pending
command for a different row, a different device, or one already `applied`,
must leave the buttons alone.

### Requesting a device report (2026-10-09)

> Superseded 2026-12-25 by "Store Sync tab: one row per device". The files named here are deleted; the rules that still apply moved there.

`send_device_report` shipped end to end on 2026-10-08 — `SyncCommandService`,
the client handler in `sync-commands.ts`, server tests — with **nothing in
`web/` that issued it**. The feature was unusable from the panel for a day,
and it was needed on the first real incident after it shipped. If you add a
sync command action server-side, add its trigger in the same change or it
does not exist.

The divergence row's **header strip** wraps on its own width (`flex-wrap`, a
`10rem`-basis identity block, the action cluster right-aligned), not on a
viewport `sm:` prefix. The panel sits in a narrow column of a wide page, so a
viewport-keyed `sm:flex-row` turned the row horizontal and then crushed the
figures into a four-line ribbon beside the buttons (seen 2026-10-14). Any
control added here must keep that property — key it to the container, never to
the viewport. The figures themselves are now a separate full-width table below
the strip, so they are no longer in that contest at all.

`device-row-actions.tsx` sits beside it in the same row: a pencil that names
the device (`PUT .../devices/{deviceId}/nickname`, blank clears it back to the
client's own sniffed label) and a trash that deletes that device's stock
snapshot (`DELETE .../stock-divergence/{deviceId}`) so retired tills stop
filling the panel. Both are `checkIsSuperAdmin`-gated for the same reason as
the report control, the delete confirms through `ConfirmDialog` (never
`window.confirm`), and the nickname is server-side the only label any admin
screen shows for that device once set — see laravel-server/AGENTS.md.

`device-report-action.tsx` sits in each row of the stock-divergence list,
which is the right place: that list is where you have just read a device's
drift and decided you want its diagnostics. It follows `StuckItemActions`
exactly — `checkIsSuperAdmin` itself (the panel is `view_platform_health`, the
route is `role:super_admin`), and a `pending` command for this device and this
action replaces the button rather than offering a second one.

**An outcome and an action must coexist on every terminal state (2026-10-18,
`docs/FIXED_BUGS.md` A-276).** A-274 gave this control the command's real
status, and `applied` was written to return the "Report received" badge
**alone**. That made one successful report permanent: the control became a
label and the device could never be re-checked after a change, which is the
only reason to want a report. Only `pending` and `sent` may replace the button
— a request is genuinely in flight then. Every terminal state (`applied`,
`refused`, `failed`) renders its outcome **and** an enabled control, stacked,
and the button reads **"Request again"** whenever a prior command exists so it
does not look like a no-op beside a stale badge. The badge keeps
`formatDateSafe(…, "dd/MM/yyyy HH:mm")` and deliberately does not age: unlike
A-274's stock snapshots, a report is a one-off artefact and its timestamp is
the point. The toast names the device's label as well as its id (root
`AGENTS.md` §6) — the label is passed down from the divergence row, which
already had it.

**A command needs an exact `device_id`.** `SyncCommandService::pendingFor()`
claims with `where('device_id', $deviceId)`, so a command carrying a null or
empty one is never claimed by any device and sits `pending` for ever. The API
validates `device_id` as `required`; the control passes the row's own id and a
test pins that it is non-empty. Do not add a "request from any device of this
store" affordance without changing the claim side first.

**Identifying the on-site device:** `user_devices.store_id` is the device's
*last active* store, not where it lives, so a store switch rewrites it and
every device of a multi-store owner reads as whichever store they opened last.
Use `device_stock_reports` (a device only reports for the store it counted) or
a staff member's own sync history via `StaffDeviceHistory` — staff accounts
only ever sign in on the shop's own terminal.

### Store actions live in one hook, used by two surfaces (2026-10-09)

`hooks/use-store-actions.ts` owns every store-level action: the mutations,
the dialog open state, the selected store, and the handler bodies. It returns
`{ handlers, pendingStoreId, dialogHost }`, which spread straight into the
menus and `StoreDialogHost`. The handler shape (`StoreRowActionHandlers`) lives
in `hooks/use-store-menu-items.ts`.

**Which items a menu shows (Phase 5 W6, 2026-12-25)** is decided once, by
`useStoreMenuItems(store, surface, handlers, pendingStoreId, router)` in
`hooks/use-store-menu-items.ts`, which reads the real admin auth store
(`useStoreRowPermissions`) and returns permission-filtered groups. Three
renderers consume it, so they cannot drift:
- `StoreRowActions` (`store-row-actions.tsx`): the desktop list row's kebab
  (`surface="list"`, named "Actions for {store}") and the store page's
  labelled "More" button (`surface="detail"`, rendered by `StorePageHeader`
  from `sm` up). The menu keeps `ADMIN_ROW_MENU_PLACEMENT` (opens
  below the trigger, flips above, never over the header, A-506) and uses the
  house dialog surface.
- `StoreRowSheet` (`store-row-sheet.tsx`): the phone card's 44px trigger
  opens a `Dialog` styled by `MOBILE_SHEET_DIALOG` (a bottom sheet below `sm`,
  matching phone `02`), titled with the store name, with a 44px Close and
  56px rows. The trigger is a `DialogTrigger`, so Close and Escape return
  focus to it. Choosing an item closes the sheet, then opens its dialog. It
  takes `surface` too: the store page renders it below `sm` with
  `surface="detail"` (an outlined 44px ⋮ beside WhatsApp and Use as store).
- **List items (desktop `02`), in three groups:** Open store; WhatsApp owner
  (a `wa.me` link from `owner_whatsapp`, hidden when null); Use as this store
  (`impersonate_store`) | Help them sign in (`impersonate_store` or
  `reset_user_passwords`); Change plan (`grant_trials`) | Mark as test store /
  Not a test store (super admin, the route is `role:super_admin`); Suspend /
  Unsuspend (`manage_account_status`). Kept from the plan-scheduling and
  demo-slug work: End trial (`grant_trials`, only when the row's `on_trial` is
  true; `handleOpenEndTrial` opens `EndTrialDialog` from `StoreDialogHost`)
  sits after Change plan, and Memorable demo link (`impersonate_store`, test
  stores, off production) after Help them sign in. Hidden, never disabled; a toggle with
  its mutation in flight shows a spinner and is disabled.
- **Archived rows:** Open store and Bring back (super admin) only (O8).
- **Store page More (Phase 6 W1, 2026-12-25):** the row items without the
  first group (Open store, WhatsApp owner, Use as this store: the last two are
  header buttons), so Help them sign in, Change plan, the test toggle and
  Suspend, then Billing history (super admin) and Activity log; an archived
  store gets Billing history, Activity log and Bring back. **Archive and
  Delete are in no menu**: they live only in the Details tab's Status card.
- **Use as this store is hidden on a suspended store** in every menu and the
  header (O7, A-516): suspending deactivates the owner, so the impersonation
  token would be refused.
- **One actions instance per page.** `app/admin/stores/details/page.tsx`
  calls `useStoreActions` once and passes it to `StorePageHeader`,
  `StoreDetailTabs({ store, actions })` and one `StoreDialogHost`, so a
  dialog opened from a tab (Change plan, See payments, Archive, Delete) uses
  the same host and focus returns correctly. `toSummary()` (the
  `AdminStoreDetail` → `AdminStoreSummary` mapping, now carrying
  `operating_status` and `location`) and `storeSubtitle()` live in
  `lib/admin/store-detail-summary.ts`.
- **Suspend dialog** (`store-dialogs.tsx`): "Suspend {store}?", "Locks the
  app for everyone at this store the next time each device connects. Their
  data stays, and you can undo this." Suspending also deactivates the owner
  (`StoreSuspensionService`), so when `owner_store_count > 1` it adds
  "{owner} can't sign in to their other store(s) either." The reason is
  required because the owner sees it as the explanation for the lock-out.
- **Use as this store** asks first ("Use the app as {store}?") and then runs
  the unchanged impersonation flow; see `docs/ADMIN_IMPERSONATION.md` for the
  audit row and DEC-058.
- **Billing history** reads the admin-scoped
  `GET admin/stores/{id}/billing-history`, because the owner's
  `subscription/billing-history` serves only the signed-in user.
- `pendingStoreId` is the store with an unsuspend or test-store mutation in
  flight, read from TanStack's own `variables`; the handlers also return
  early while one runs, against a double fire.
- **Delete (Phase 5 W7, desktop `11`, phone `10`)**:
  `components/admin/stores/delete-store-dialog.tsx`, opened from the store
  page's Delete (super admin). It fetches `GET admin/stores/{id}/purge-preview`
  (`useStorePurgePreview`, only while open) and lists "This removes, for
  good:" with the real counts, "{owner}'s account and plan, because this is
  their only store" when `owner_deleted_too` (else "{owner} keeps their
  account and plan for their other store(s)." from the preview's
  `owner_other_stores_count`, which counts archived stores as the purge
  does; the detail page's `owner_store_count` does not), and
  one amber line per device with unsent changes, named by `device_label`
  ("Unnamed device" otherwise) and "as of its last report (dd/MM/yyyy HH:mm)".
  A failed preview says so and still allows the delete. A preview with
  `blocked_reason` (the purge would refuse: the admin's own store, or a
  platform-owned one) shows it in rose and keeps "Delete for good" off. "Delete for good"
  stays off until the typed text matches the store name trimmed and in any
  case (`storeNameMatches`, the server's rule, O5); the typed text is sent as
  `confirmation`. A second press while the purge is in flight is ignored
  (a ref in `use-store-deletion-actions.ts`, released on settle), so a double
  click cannot send a second DELETE that 404s after the first succeeded.
  After a purge from the store page it goes back to `/admin/stores`
  (`useStoreActions(onChanged, onPurged)`) instead of refetching a store that
  no longer exists. On an archived store the phone footer is one full-width
  button, because there is no "Archive instead". The UI no longer accepts `DumosRx`, which the server takes
  for one release only (ACT-048). "Archive instead" closes it and opens the
  Archive dialog, whose wording is now "Hides the store and signs everyone
  out. It can't sync until you bring it back. Their plan isn't changed."
  Both are bottom sheets below `sm`. Tests:
  `__tests__/admin-store-delete-dialog.test.tsx`.
- **Tests:** `__tests__/admin-store-row-menu.test.tsx` (the seven items in
  order, the per-permission matrix, WhatsApp, the archived row, the phone
  sheet, the suspend wording, the store page extras), with the trigger
  helpers `tableMenuTrigger`/`cardMenuTrigger` in
  `__tests__/helpers/admin-stores.tsx`.

- **Change plan (Phase 5 W5, 2026-12-25)** replaces the store menu's "Grant
  Trial" and "Activate Paid Plan" (list row, phone card, detail Actions), shown
  with `grant_trials` (hidden otherwise). It opens
  `components/admin/stores/change-plan-dialog.tsx` (plan and duration radios in
  `change-plan-options.tsx`, state and submit in `hooks/use-change-plan.ts`,
  the date, summary and button maths in pure `lib/admin/change-plan.ts`),
  matching desktop `09` and phone `08`, a bottom sheet below `sm`.
  - **Plans** come from `GET /system-configs/subscription_plans`
    (`useSystemConfig`): monthly and yearly prices from `tiers`, never the
    bundled defaults; the blurb from `storefront_entitlements` ("{n} products
    online" only when that plan's storefront is on, "Every storefront style and
    card checkout" for the plan with the widest presets and card checkout);
    "What they have now" marks the live plan.
  - **Duration:** One month, One year (`activate-plan`), Free trial
    (`grant-trial` with the `TRIAL_DURATIONS` presets; no custom date here).
  - **Starts** is read-only and shows today, the `start_date` the server
    writes. While a plan or free trial is running (`liveEnd`), a "Start when
    the current plan ends" checkbox sends `start: "after_current"`: Starts
    shows that end, the plan runs a month or year from it, the summary says
    "Their current plan keeps running to …, then Pro runs to …" and the button
    "Record ₦9,000 and schedule Pro" (the server queues one plan at a time and
    422s a second). Otherwise `start: "now"`. The end date mirrors the server (A-513,
    DEC-062, pending owner confirmation): the later of now and the paid-to date,
    plus one or twelve months added in UTC with the month-end clamp of
    `addMonthNoOverflow` (date-fns would add in the browser's zone and lose a
    day for a late-evening end in Lagos). The paid-to date is
    `plan_summary.paid_to` from `GET /admin/stores/{id}` (fetched when the
    dialog opens, cached on the store page), the same query the server extends
    from; the row's `subscription` is only the fallback for an older server.
    The button stays off while that request runs. Summary lines: "Pro will run
    to … The time they already paid for is kept." / "Enterprise starts today
    and runs to … The days left on Pro carry over." / "… Their free trial ends
    today." The button always names what is recorded: "Record ₦9,000 and
    extend", "Record ₦150,000 and start Enterprise", "Start 14-day trial". A
    trial that would end before the paid-to date, or before a running free
    trial, is blocked with the reason, because the server refuses both.
  - **Money:** NGN stores pay the configured price; any other currency gets a
    required "Amount paid (FCFA)" field (more than 0, as the server requires),
    recorded in the store's currency. The
    referral box (super admin only) then warns that the reward is still worked
    out as naira (A-501).
  - **How they paid** (Transfer, Cash, Card (POS), Mobile money, Other) is sent
    as `payment_method`; the reference is optional. The shared
    `ActivatePlanRebateFields` add an optional rebate and reason
    (`rebate_amount` / `rebate_reason`, checked by `checkRebate`), which block
    the button until valid.
  - **Owner-wide:** with `owner_store_count > 1` the dialog says the plan
    applies to all of the owner's stores. The detail page maps `plan_summary`,
    `currency` and `owner_store_count` from `GET /admin/stores/{id}`.
  - The close button is the 44px square from Help them sign in. A ref guard
    makes a double click record once. Tests:
    `admin-change-plan-dialog.test.tsx`, `admin-change-plan.test.ts`.

- **Help them sign in (Phase 5 W4, 2026-12-25)** replaces the separate "Generate
  Till Re-link Code", "Copy Demo Link", "Regenerate Demo Link" and "Generate
  One-Time Sign-in Link" menu items. The store menu (list row, phone card and
  the detail page's Actions) has one "Help them sign in" item, shown when the
  admin holds `impersonate_store` or `reset_user_passwords` (hidden otherwise).
  It opens `components/admin/stores/help-sign-in-dialog.tsx` (result panel in
  `help-sign-in-result.tsx`, logic in `hooks/use-help-sign-in.ts`), matching
  `refs/UI-UX-focused-redesigns/DumosRx-stores-and-users/` desktop `10` and
  phone `09`; below `sm` it is a bottom sheet through the CSS-only
  `lib/admin/mobile-sheet-dialog.ts` class string.
  - **Options** (a `RadioGroup`, each gated like its endpoint):
    "Sign-in link" (`impersonate_store`, `POST /admin/stores/{id}/onboarding-link`)
    or, on a test store, "Demo link" (`POST …/demo-link`); "Till re-link code"
    (`impersonate_store`, `POST …/relink-code`); "New password"
    (`reset_user_passwords`, `POST /admin/users/{owner_id}/reset-password` with
    `store_id` = the store being viewed, so the audit row lands on that branch;
    hidden when the row has no `owner_id`). Without an email it stays visible
    with "No email on file" and no send button, because that is a data state.
  - **Owner ruling O6:** picking an option never calls the server. Only the
    explicit button ("Make sign-in link", "Show demo link", "Make code", "Send
    reset link") mints, because each is a live credential and an audit row.
    "Make a new demo link" goes through a `ConfirmDialog` first. The credential
    is shown once in the dialog (never in a toast or log) with Copy and, when
    the row has `owner_whatsapp`, "Send on WhatsApp" (`whatsappLink`); closing
    the dialog or switching option forgets it. A response that arrives after
    the dialog closed, the option changed or the store changed is dropped: the
    hook bumps a session counter on pick, clear and unmount, and only shows a
    result tagged with the current store and option. A ref blocks a second mint
    while one is in flight (double click). Once `expires_at` (code) or
    `expires_in` (link) has passed, checked every 15 s, the panel says "This
    link has expired." / "This code has expired." with "Make a new one", and
    Copy and WhatsApp are withdrawn. A store with `owner_id: null` gets no
    options and "This store has no owner account, so there is no one to help
    sign in."; the close button is a 44px target.
  - **Wording** is true to the code (investigation §3, DEC-059): the link's
    minutes come from `expires_in`; the code "only works on a till that already
    has this store on it, not a new or wiped browser" (consume checks
    `X-Store-Id`); New password "sends the owner a link … their current password
    keeps working until they use it". Times are `dd/MM/yyyy HH:mm`. The footer
    "Anyone with this link can get in, so send it only to {owner_phone}. Your
    name goes in the activity log." is true: onboarding, demo (every fetch,
    including a copy of the existing key), relink and reset each write an
    activity row with the admin and the store.
  - The link is `getAppURL() + "/start#key=" + encodeURIComponent(key)`;
    `appUrlEnvironmentMismatch()` (A-448) adds an amber warning in the result
    panel when a non-production API would hand out a production app link.
  - The store detail page fills `owner_id`, `owner_has_email`, `owner_phone`
    and `owner_whatsapp` (from the detail payload, same international form as
    the list row) in `toSummary` (`lib/admin/store-detail-summary.ts`).
  - `useResetUserPasswordMutation` now takes `{ id, storeId? }` (the Users
    page sends no `storeId`). Design: `docs/ADMIN_IMPERSONATION.md`. Tests:
    `__tests__/admin-help-sign-in-dialog.test.tsx` and
    `admin-help-sign-in-races.test.tsx` (shared setup in
    `__tests__/helpers/help-sign-in.tsx`). Browser check: ACT-040.
- **Memorable demo link (2026-12-29, kept through the Help them sign in merge)**:
  on a test store, holders of `impersonate_store` also get "Memorable demo
  link" in the store menu (`use-store-menu-items.ts`, `handleSetDemoSlug`,
  optional). It opens `components/admin/stores/demo-slug-dialog.tsx`
  (rendered by `StoreDialogHost`), which reads the current slug from
  `GET admin/stores/{id}/demo-link` (`useStoreDemoSlug`) when it opens and
  shows no field until it has it; the fleet row no longer carries
  `demo_slug` (DEC-087). Saving posts `{ regenerate: false, slug }` (empty
  clears it) through `hooks/use-demo-slug.ts`, invalidates that query and copies
  `getAppURL() + "/start/" + slug`. `useDemoSlug().requestSlug` is `undefined`
  when `isProductionApi()`, so the item is hidden against production; the
  server refuses there anyway. Tests: `__tests__/admin-store-demo-slug.test.tsx`.

### Guides & Video Tutorials Hub (`/guides` & `/guides/[slug]`, 2026-11-11)

- **Routes:**
  - Catalog index: `app/guides/page.tsx` (`/guides`), featuring responsive
    search, category pills, and 2-column `GuideListCard` previews with video
    thumbnails and duration badges.
  - Dedicated slug pages: `app/guides/[slug]/page.tsx` (`/guides/[slug]`),
    statically prerendered via `generateStaticParams()` matching every entry in
    `web/lib/guides-data.ts`.
- **Standing Rule — Guides Ship with Features:** Whenever a new user-facing
  feature is implemented, a new guide entry MUST be added to `web/lib/guides/`
  (`pos-guides.ts`, `inventory-guides.ts`, `finance-guides.ts`, or
  `operations-guides.ts`), giving store owners and release emails a permanent,
  shareable direct URL (`https://dumosrx.com/guides/<slug>`).
- **Data & Components:** Types defined in `lib/guides/types.ts`. Detailed pages
  rendered with `components/guides/guide-detail-view.tsx` containing interactive
  video player previews, numbered visual steps, business impact pro-tips, and
  one-click link sharing. Keep all guide definition files under 350 lines.

### Admin PWA and the production server switcher (2026-10-07)

- **Scoped to `/admin/`, deliberately.** `public/admin-manifest.webmanifest`
  sets `start_url` and `scope` to `/admin/`. A site-wide manifest would offer
  to install the *admin app* from the marketing site and from a store owner's
  dashboard.
- **The manifest `<link>` is declared at build time, in
  `app/admin/layout.tsx`'s `metadata` — never injected from an effect.**
  Next merges metadata per segment, so the deepest `manifest` wins: every
  exported `/admin/**/index.html` ships
  `<link rel="manifest" href="/admin-manifest.webmanifest">` and no other
  route does. Verified against a real `next build` export, not assumed.
  This is why `app/admin/layout.tsx` is a **server** component that renders
  `components/admin/admin-layout-client.tsx` — a `"use client"` layout cannot
  export `metadata`, and Next ignores the export silently if one does, with
  no error anywhere. `__tests__/admin-layout-manifest.test.ts` asserts both
  the metadata and the absence of `"use client"` for that reason.
  **Do not go back to injecting it from `AdminPwaRegistrar`** (fixed
  2026-10-07, A-181). The registrar swapped the root layout's link `href` in
  a `useEffect`, i.e. after hydration. iOS Safari's "Add to Home Screen"
  reads the manifest attached at load, so it installed `site.webmanifest`
  instead — originally `start_url: /dashboard` (a cross-origin bounce to
  `getAppURL()`). Since A-182, `site.webmanifest` explicitly declares `id: "/dashboard"` (the legacy install identity, kept so existing installs migrate),
  `start_url: "/"`, and `scope: "/"`, keeping the marketing site installation
  cleanly in-scope on its own origin. Two further holes in that approach: the
  layout rendered no registrar at all during the session check or for an
  unauthorized user, so a cold `/admin/` load had no admin manifest in the
  DOM even after hydration; and the registrar restored the site manifest on
  unmount, so the link's value depended on render state. Build-time metadata
  has none of these windows.
- **iOS needs the legacy capability meta explicitly.** The layout's
  `metadata.other` sets `apple-mobile-web-app-capable: yes`, because Next
  renders `appleWebApp: { capable: true }` as `mobile-web-app-capable` — the
  modern name, which Apple does not read. iOS 16.4+ takes standalone from
  the manifest's `display`; older iOS takes it from that meta tag only.
  `appleWebApp.title` is what labels the home-screen icon "DumosRx Admin".
- **`AdminPwaRegistrar` is mounted once, from the server layout, so it is
  unconditional.** It no longer sits inside the guard's render branches,
  where it was absent during the session check and for an unauthorized user.
  Registering `admin-sw.js` for a visitor who cannot sign in is harmless (it
  caches nothing), and it keeps the panel installable from `/admin/login` —
  which already rendered it, and is where an operator actually installs it.
- **Why `AdminPwaRegistrar` scopes the worker to `/admin/`:** so installing
  the panel never takes over the marketing site or a store owner's dashboard.
  That is the whole of what the component does now; it holds no manifest
  logic.
- **The service worker caches nothing at all.** `public/admin-sw.js` is
  network-only for every request; its `fetch` handler is empty and its
  `activate` handler deletes any `dumosrx-admin-*` cache an earlier version
  left behind. It exists solely to make the panel installable.
  Two reasons, and both must survive any rewrite:
  1. **Caching platform data would lie.** Every screen here reports live
     state — sync health, revenue, what is stuck — and showing an operator a
     stale number they are about to act on is worse than showing nothing.
  2. **Caching static assets is unsafe *on this host*.** It serves
     `index.html` with `200 OK` for any path it does not have, and the FTP
     deploy deletes old hashed chunks. A cache-first worker would store an
     HTML document under a `/_next/static/` chunk URL after a deploy and
     serve it forever — a sticky `Unexpected token '<'` that a reload cannot
     clear. `client/` recovers from this via `chunk-error.ts`; `web/` has no
     such recovery. An earlier draft of this worker did exactly that and was
     caught in review.
  **Do not add caching to make it "work offline".** There is no useful
  offline mode to build here.
- **It does not register in development** — a worker holding the shell makes
  hot reloads behave strangely.
- **Root `PwaRegistrar` respects the same guards:** `components/pwa-registrar.tsx`
  registers `/sw.js` only in production (`process.env.NODE_ENV === "production"`)
  and skips registration on `/admin*` paths so it does not register redundantly
  alongside `AdminPwaRegistrar` (A-183).
- **The server switcher is visible in production for super admins only.**
  `ServerSelector` stays hidden in production by default so a customer can
  never point their app at the wrong API; `allowInProduction` is opt-in and
  the admin header passes it from `checkIsSuperAdmin`. It exists so an
  installed PWA on a phone can be pointed at an environment.
- **In a production build the override is honoured only against the shipped
  environment list** (`lib/api/server-environments.ts`). This is the whole
  design, and the naive version is a vulnerability: `dumos_api_url` and
  `dumos_app_url` are plain localStorage keys, writable by any XSS foothold
  on this origin, and `app/admin/stores` builds the impersonation handoff
  redirect from the app URL — a redirect carrying a live super_admin session
  code. Reading the key unconditionally in production would let one written
  key send that code to a server the attacker controls. Matching against
  `API_ENVIRONMENTS`/`APP_ENVIRONMENTS` means an attacker who can write the
  key can at most move the session between servers we already run.
  Outside production any URL is accepted — that is a developer pointing at
  their own box.
  - The comparison ignores a trailing slash and nothing else. It is an
    equality check against the list, **never** a prefix or `includes` test:
    `https://api.dev.dumosrx.com/api/v1@evil.example.com` starts with a known
    URL and must be refused.
  - Because the production build now honours it, the App URL control renders
    as a picklist there rather than the dev free-text field — a field whose
    value would be silently discarded on reload is worse than no field.
  - **`useApiEnvironmentName` derives from the live base URL, not from
    `NEXT_PUBLIC_APP_ENV`.** That variable is baked in at build time and
    cannot see an override, so a production build pointed at the dev API
    would otherwise keep calling itself "Production" — and that label is what
    the migration dialog's irreversible-action warning is written from. The
    build-time value survives only as the pre-mount default that keeps SSR
    and the first client render agreeing.

### Activity (Phase 6, 2026-10-07)

Spec: `docs/superpowers/specs/2026-10-07-admin-panel-phase-6-activity-feed-design.md`.

- **`/admin/activity` is two tabs now.** **Feed** (default) is the merged
  stream; **Admin actions** is the original `activity_logs` table with its
  richer search/action/store/user/date/role filters, extracted unchanged into
  `components/admin/activity/admin-actions-view.tsx`. The feed does not replace
  it — that view is more capable for its one source.
- **Quick filters come from the server.** The response carries
  `available_types` for the caller and only those render. A filter a caller
  cannot use is **absent**, never a button that returns a refusal.
- **Payments are super_admin-only, enforced server-side.** Phases 3 and 4 both
  restrict revenue, and the feed must not be the hole in that. A
  `platform_admin` requesting `type=payment` gets **422**, not an empty list —
  an empty list would assert "no payments happened", which is a different and
  false claim.
- **Subscription events are derived and say so.** There is no subscription
  event table; a row yields *started* from `start_date` and *ended* from
  `end_date` once that date has passed. Every such row carries a **Derived**
  badge. A future `end_date` is not an event.
- **The filter buttons outlive the fetch.** `ActivityFeedPanel` keeps the last
  `available_types` it saw in state (adjusted during render, not in an effect):
  the query key changes on every filter click, so reading them straight from
  `data` unmounted the button the operator had just pressed until the
  response landed.
- **Cursor pagination, not page numbers.** "Skip 20" means something different
  in each source, so the feed advances by timestamp and renders "Load more".
  Don't add a page-number control; it cannot be made correct here.
- **Type labels and icons use a `Map`/`switch`, never `obj[key]`** — the key
  comes from the API response, and §8 forbids bracket lookup on input-derived
  values. The icon is a `switch` returning JSX rather than a looked-up
  component reference, which would reset its state on every render.

### Trends (Phase 4, 2026-10-07)

Spec: `docs/superpowers/specs/2026-10-07-admin-panel-phase-4-trends-design.md`.

- **There is no MRR, deliberately.** `subscriptions` holds no amount and no
  billing cycle, and nothing records whether a plan auto-renews, so the page
  reports **cash collected** — successful payments, labelled as such. Don't add
  an "estimated MRR"; that is the class of number Phase 1 deleted.
- **One line per currency, never a total.** This system holds no exchange rate,
  so a combined revenue line would be meaningless. `CashCollectedChart` renders
  per-currency lines and nothing else.
- **A trend must not rewrite its own past.** Store signups uses `withTrashed()`:
  a store that signed up in March and was deleted in August still signed up in
  March. Filtering soft-deleted rows would shrink past buckets every time
  someone deletes a store, so the chart's history would change under the reader.
  This is the opposite of Phase 1's "active stores", which correctly excludes
  them — because that answers *how many exist now*. Demo stores **are**
  excluded; a demo store is not a signup, and this is the first place `is_demo`
  changes a number.
- **Three distinct empty states, and they must not collapse into one.** An
  absent payload is *unavailable* (we could not look). A zero-filled bucket is
  *data* (we looked, there was nothing) and still draws. A window with no
  payments at all says "No payments recorded in this window" rather than
  rendering an empty grid, which reads as broken — that last one was found by
  the browser smoke test, not the suite.
- **Charts use `recharts`** with colours from the theme's `--chart-1..5`
  variables, never hex (§6). `TrendChart` owns axes, grid, tooltip and
  responsive config so the six charts don't each re-specify them.
- **Bucket labels are DD/MM/YYYY** for daily windows via
  `formatDateOnlyToDDMMYYYY` (which parses a bare `YYYY-MM-DD` without the UTC
  shift); monthly buckets render as "Oct 2026" rather than inventing a day.

### Maintenance (Phase 5, 2026-10-07)

Spec: `docs/superpowers/specs/2026-10-07-admin-panel-phase-5-maintenance-design.md`.

- **The runner lives on its own page, not as an action on Operations.** Applying
  schema changes to production should not be one mis-click away from a dashboard
  somebody opened to read a sync graph. `/admin/operations` carries an
  informational card only; `/admin/maintenance` carries the actions.
- **Gated at four layers**, same shape as Subscriptions: `role:super_admin` route
  middleware (the control), a nav item defaulting to super_admin-only, a page
  guard that runs before anything fetches, and server-side permission checks on
  the actions themselves.
- **An unknown migration status renders "unavailable", never "0 pending".** The
  API returns `pending_count: null` when it cannot read the migrator, precisely
  so the UI cannot render the one sentence that is indistinguishable from "all
  good" — that false statement is what A-170 consisted of.
- **Three separate actions, separate confirmations.** Running migrations no
  longer seeds (A-174), so "sync roles and permissions" is its own button;
  a permission added to `RolesAndPermissionsSeeder` does not exist in production
  until someone presses it. `DatabaseBackupPanel` surfaces `R2_BACKUP_BUCKET` /
  `BACKUP_ENCRYPTION_PUBLIC_KEY` config status, the last recorded run (`last_run`: `ok`/`failed`,
  `scheduled`/`manual`, `dd/MM/yyyy HH:mm`, and error if failed), recent `daily/` backups (`dd/MM/yyyy HH:mm`),
  any R2 listing error, and a confirmed `"Run backup now"` trigger.
- **The migration runner names the environment it is about to touch.** The
  dialog and the page header both read `useApiEnvironmentName()`, which
  reflects which API this session is talking to rather than which build it is
  — so running migrations against `dev.dumosrx.com` says "the Staging / Dev
  database", and the "take a database backup first" line appears only on
  production. A warning that overstates gets clicked through exactly as fast
  as one that understates.
- **The confirmation states the specific risk, not "are you sure".** It names the
  count, names how many pending migrations alter existing data, says this host
  cannot roll back a half-failed migration, and warns that a timeout does not
  mean the migration did not apply. A dialog that always shows the worst case
  trains people to click through it, so the destructive warning appears only
  when the scan actually flagged something.
- **Dialogs are built on `components/ui/dialog` with `role="alertdialog"`**, not
  Radix AlertDialog — `web/` has no `@radix-ui/react-alert-dialog` dependency and
  its house primitive is `components/ui/confirm-dialog.tsx`. §9 requires a custom
  modal, not a specific library.
- **After a run, re-read rather than trust the response.** The run mutation
  invalidates the status query `onSettled`, not `onSuccess`.

### Sync health (Phase 2, 2026-10-06)

Spec: `docs/superpowers/specs/2026-10-06-admin-panel-phase-2-sync-health-design.md`.

- **Operations owns the platform view** (`SyncHealthCard`): today/7d success rate,
  refusals grouped by reason, and the worst-affected stores. The **per-store
  drill-down** lives on the store detail page, not a new route, because that is
  where the operator already is when a customer calls.
- **Reason strings are glossed, and the raw string stays visible.**
  `syncReasonLabel()` in `lib/api/admin-hooks-sync.ts` maps the server's
  vocabulary (`permission_denied`, `forbidden`, …) to a sentence an operator can
  act on, and the component renders the raw string underneath so a support
  conversation can quote it. An unrecognised reason falls back to the raw string
  **alone** — don't render it twice. The lookup uses `Object.hasOwn`, not a bare
  bracket index (§8).
- **A `null` rate means nothing synced in the window**, and renders "No sync
  activity" — never `0%`. A store with no history reads "Never synced", never
  "0% success". This is Phase 1's rule and the reason PG-16 existed.
- **What this surface itself cannot show.** It reports only what reached the
  server. A device sitting on a backlog that never transmitted is invisible
  *to this card* — that is what the device queue-state panel below it is for
  (PG-17, fixed 2026-10-07). Keep the two distinct in the copy: this card is
  "what the server was told", the queue panel is "what the device is holding".
  A device only appears in the queue panel once it runs a build that reports,
  so a store with no queue report is "no reports yet", never "nothing stuck".
- Dates go through `formatDateToDDMMYYYY` (§6); a default `toLocaleDateString()`
  silently produces US order.

### Admin money is per currency, never converted

`CurrencyStatValue` renders one `formatMoney` line per currency present and
takes an `emptyLabel` for its no-data state. Stores span NGN/GHS/KES/CFA, so a
single summed total is not an honest number and there is deliberately no FX
table — see `laravel-server/AGENTS.md` for the server-side half
(`App\Support\CurrencyTotals`). The Overview "Subscription Revenue" stat goes
through it. The Stores list totals row (`store-list-totals.tsx`, `CurrencyLines`)
follows the same rule: one line per currency from `meta.totals`, formatted with
`formatStoreMoney` (`lib/admin/store-row-format.ts`), which mirrors the server's
`CurrencyTotals::format` (`₦` for NGN, otherwise the code and a space, whole units
rounded half up) so a totals line matches the server-formatted row amounts above it.
Changing the server's notation (for example "FCFA" for XAF, as the design shows)
means changing both together.

Money is **absent, not empty**, for a non-super_admin, because the server
withholds platform money figures from `platform_admin`/`agent`. The Stores list
hides its money columns and totals row for them instead of defaulting to `{}`,
which would say "no sales", which is false. The old "Total Stock Value" card
(`stock_value_by_currency`) was removed from the Stores page on 2026-12-24 and
the web no longer reads that key; the server can retire it one release later.

## Delegated admin action buttons: hide via `checkHasPermission`, never disable

Every admin UI control that triggers one of the backend's delegated
`permission:*`-gated routes (suspend/unsuspend a store, deactivate/reactivate
a user, force a password reset, notify/bulk-notify, impersonate, broadcast
create/edit/delete/toggle — see `laravel-server/AGENTS.md` for the full
`permission:*` route list) must be wrapped in
`checkHasPermission(viewerUser, '<matching slug>')`, not just hidden behind
the sidebar nav entry (A-96's filter only keeps a role from landing on a page
it can't use — it does nothing once they're already on it, e.g. via a direct
URL). `checkHasPermission` (from `use-admin-auth-store.ts`) already returns
`true` unconditionally for `super_admin`, so callers never need a separate
`isSuperAdmin ||` check alongside it.

- **Hide the control, never disable it.** Matches the sidebar's own pattern
  (A-96) and every other role gate in this codebase — no new "disabled +
  tooltip" affordance was invented for this.
- **Two valid wiring shapes, pick based on how many permissions a component
  needs:** a component needing only one or two slugs computes them itself
  (`const { user } = useAdminAuthStore(); const canX =
  checkHasPermission(user, "slug")`) right where it's rendered — see
  `hooks/use-user-menu-items.ts`, `broadcasts-tab.tsx`. A
  component whose parent already computes role-derived booleans for other
  reasons (`store-list-table.tsx` computes `isSuperAdmin`/`canGrantTrials`
  once in `useStoreRowPermissions`) prop-drills the new booleans alongside the
  existing ones instead of introducing a second, inconsistent computation
  style in the same file (`canImpersonate`/`canManageAccountStatus` on
  `StoreRowActions`).
- **A super_admin-exclusive action (no `permission:*` slug at all, just
  `role:super_admin` on the route) still gates on `checkIsSuperAdmin`, not
  `checkHasPermission`** — don't invent a fake permission slug for it. The
  Communications page is the example: `admin/mail/send` and `admin/feedback`
  are both `role:super_admin` in `routes/api.php`, so the Mail Campaigns and
  User Feedback tabs' triggers and content in
  `app/admin/communications/page.tsx` are both wrapped in
  `checkIsSuperAdmin(user?.role)`, while the page itself (and its sibling
  Broadcasts tab) are reachable by anyone holding `send_notifications`. Any
  new tab added to a page whose nav entry is keyed off a narrower permission
  than "every tab inside it needs" has to be gated the same way — the nav
  filter only controls whether the page is reachable at all, not which of
  its tabs are.
- **A person in the Users directory opens a side panel over the list, kept in the URL.**
  Clicking a row, the name, or "Open" in the kebab sets `?user={id}` on `/admin/users/`
  (`adminUserDetailPath`), so the panel can be linked and survives a refresh; closing it
  drops the param and puts focus back on the row's name. The old
  `/admin/users/details/?id=` page is a redirect to that URL. See "Platform users list
  and panel" below.
- **Email compose tools are shared.** `components/admin/email-compose-tools.tsx`
  (preview iframe, `sandbox=""`, plus "Send a test to") serves both Broadcasts and
  Email Campaigns; each caller passes its own `renderPreview` and `sendTest`. Enter in
  the test-address field sends the test and must never submit the surrounding form,
  or it would dispatch the real campaign or broadcast.
  Email Campaigns adds `components/admin/mail-placeholder-bar.tsx` under the body: buttons
  insert `{{first_name}}`/`{{name}}`/`{{store_name}}` at the cursor (`insertAtSelection` in
  `lib/admin/mail-placeholders.ts`), and the preview's `unknown_placeholders` show as an amber
  warning that clears on the next edit. Substitution happens server-side (`EmailPlaceholders`).
  The user picker (`components/admin/user-selector.tsx`) pages through accounts 10 at a time;
  Email Campaigns turns on its account-type filter (Everyone, Store owners, Staff, Admins)
  with `showAccountTypeFilter`. Broadcasts leave it off, because broadcast email only
  reaches store owners, so an admin picked there would silently receive nothing.
- **Confirm/compose dialogs opened by a gated button don't need their own
  internal permission check** — `reset-password-dialog.tsx`,
  `user-dialog-host.tsx`'s turn-off confirm, `send-notification-dialog.tsx`,
  `store-dialogs.tsx`'s `SuspendStoreDialog`, etc. have no independent entry
  point, so gating lives entirely at the trigger that opens them.
- **`reset-password-dialog.tsx` sends a reset link; it never shows a password
  (A-497).** On success it toasts "Reset link sent to <email>" from the
  response's `email` and closes. The response's `temp_password` is always
  `null` now; do not bring back a copy-the-password screen. The recipient wording
  follows the target: `is_store_owner` "the owner", else a `store_id` "this
  staff member", else "them". Because the old password stays valid until the
  link is used, the copy points to Deactivate Account for a compromised login. The toast falls
  back to the selected user's email, then to plain "Reset link sent", and a
  pending request ignores further clicks so a double-click sends one link
  (a second link would silently replace the first token). A 422 (user has no
  email) surfaces the server message in the error toast. Server side:
  `laravel-server/AGENTS.md` "Admin "New password": a reset link, never a
  password".
- **A sidebar item that only exposes one delegated capability needs a
  matching `permissions: ["<slug>"]` entry**, same as `view_platform_data`
  already does for Stores/Users/Activity Log — e.g. `communications` needs
  `permissions: ["send_notifications"]` so a `platform_admin`/`agent` holding
  it can reach `/admin/communications` at all, even though that page also
  hosts a super_admin-only tab (gated per the point above, not by hiding the
  whole page from everyone else).

- **A whole card that only a super_admin may see gates itself** and returns
  `null`, rather than being conditionally rendered by its parent page:
  `components/admin/views/all-till-codes-card.tsx` (every admin's till access
  code in clear — see `laravel-server/AGENTS.md` for the trade-off) is dropped
  into the Till Access tab unconditionally and hides itself for everyone else,
  which keeps the gate testable in isolation instead of buried in
  `settings-client.tsx`. It also fetches nothing until the super_admin clicks
  Reveal, because the server audits every call.
  Its sibling `till-codes-card.tsx` (the admin's own codes) calls
  `issue.reset()` when the freshly issued code is dismissed: the mutation keeps
  its result in observer state (and React Query devtools), so clearing only the
  card's own copy would leave the code readable for the life of the page.
  Both cards render `expires_at` (A-208, 90-day expiry), displaying "Expires DD/MM/YYYY HH:mm"
  or "Never expires" for legacy rows.

Covered by `__tests__/admin-action-permission-gating.test.tsx` (per-action
hidden/shown/super_admin-bypass cases across `StoreRowActions`, `StoreListTable`'s
real slug mapping, and `BroadcastsTab` including its per-row menu) and, for the
users page, `__tests__/admin-users-page.test.tsx`, `admin-user-owner-panel.test.tsx`
and `admin-user-team.test.tsx`.

## Admin panel: store owners, staff, and the Store Details page

### Platform users list and panel (phase 10, 2026-12-29)

**Staff are not listed here; they are on each store's page.** `app/admin/users/page.tsx`
has two tabs: *Store owners* (`account_type=owners`) and *Your team*
(`account_type=platform`, super admin only, O7/DEC-083; a non-super admin with
`tab=team` in the URL stays on owners). `hooks/use-users-url.ts` keeps `tab`,
`search`, `signed_in`, `page`, `user` and `add` in the query string. The list asks
for `per_page=50` (`USERS_PER_PAGE`); tab badges come from `meta.counts.owners` /
`platform`, and the quick filter (Everyone / Never signed in / Not in 30 days,
`signed_in=never|stale_30d`) from `meta.counts.everyone/never/stale_30d`. Search
says "Name, phone, email or store" (the server matches phone digits and store names).
Below `md` the rows become cards (`owner-list-cards.tsx`, `team-list-cards.tsx`).

**Owner row** (`owner-list-table.tsx`): name + email, phone + WhatsApp icon
(`whatsappLink(owner_whatsapp)`), store + status line, Last signed in, Joined.
The line under the store is the store's status, not the owner's
(`ownerStoreLine()` in `lib/admin/user-row-format.ts`: the `storeChip` label in the
`TONE_CLASSES` tone, "Quiet, no sales since Friday", Suspended from
`display_label`; two or more branches read "{first store}, {n} branches" with
"Both selling"/"All selling" only when every branch was sent and is selling, else
the branch that most needs you by `needs_rank`). `signInLine()` gives "Today HH:mm",
"Yesterday", days, weeks, months or "Never", amber after 30 days, and "Staff are
using it" when the owner never signed in but the first store is selling or quiet.
Older servers without `stores`/`counts` still render: the plain `store` name, no
status line, no count badges.

**Row menu** (`user-row-menu.tsx`, items from `useUserMenuItems`): Open, Send app
message (`send_notifications`), WhatsApp, Get a sign-in link (`impersonate_store`,
owners with a store; `HelpSignInDialog` with `preset="link"`), Reset password
(`reset_user_passwords`, `ResetPasswordDialog`), Turn off sign-in / Turn sign-in back on
(`manage_account_status`; hidden on your own row and, for a non-super admin, on a
super admin). There is **no Delete and no plan action** on this page (O1/DEC-082,
O5/DEC-081): plans change only from the store's Change plan. Dialogs live in
`user-dialog-host.tsx`; Message all owners is the unchanged `BulkNotifyDialog`, sent
with `{account_type: "owners", search, signed_in}` so it reaches exactly the counted set.

**Panel** (`user-panel.tsx`): a right `Sheet`, `md:max-w-xl`, full screen with a
"‹ Platform users" back button below `md`. It reads `GET /admin/users/{id}`
(`useAdminUser`); 404 shows "No one was found.", other errors a Retry, and a 405 from
an older server falls back to the old list search by id. Owner body
(`owner-panel-body.tsx`): WhatsApp and Send app message, Contact details with an inline
edit (`user-contact-card.tsx`, super admin; "They sign in with this." under Email; role
row "Store owner · Can't be changed"), the Store card (`StoreStatusChip`, "{location}.
{plan}, paid to dd/MM/yyyy. {n} staff." from the detail's `plan_*`/`staff_count`, link to
the store), Signing in (last signed in, "{n} devices" from `sign_in.devices`, Get a
sign-in link, Reset password; no "Sign out" or browser names, DEC-081) and a footer with
Turn off sign-in. Its confirm says what really happens (DEC-080): "Stops {first} signing
in. Tills set up with {first}'s account stop syncing and lock until you turn it back on.
Staff on their own sign-in keep working." Team body (`team-member-panel.tsx`): role
radios (`usePlatformRoleOptions` with long descriptions), Save role sends only `{role}`
and is enabled only when it changed, Manage permissions (not on a super admin), Looks
after (`looks_after_stores` with chips), Contact details, and Remove from team / Add
back, which is deactivate / reactivate (O9/DEC-083: removed members stay listed with a
"Removed" chip). On your own row there is no menu, the radios are disabled with "You
can't change your own role", and there is no Remove. A refusal (the server's
last-super-admin 422, or 403 for a non-super admin) is toasted with the server's message.

**Role descriptions come from the live permission matrix.** `roleSummary(slug,
permissions, "short"|"long")` turns a role's permissions from `GET /admin/roles` into
phrases in a fixed order (registers stores, gives trials, turns accounts off and on,
sends password links, opens stores as the owner, messages owners, sees every store and
owner); the row shows the first two, the radios all of them, with "Partner or
co-founder." before the platform admin's. `super_admin` is always "Everything" / "Can
do everything, including deleting stores and changing roles." `mergePlatformRoleOptions`
uses it whenever the roles endpoint sends permissions, so custom roles are described the
same way; the static descriptions in `PLATFORM_ROLE_OPTIONS` are only the fallback.

**Add to team** (`add-to-team-dialog.tsx`, `?tab=team&add=1`; the old
`/admin/users/new` redirects there): first/last name, email ("They sign in with this"),
optional phone, role radios defaulting to Agent; picking Super admin keeps the second
confirmation (`confirm-super-admin-dialog.tsx`). "Send invite" posts **without a
password**; the server emails the 60-minute reset link with `&next=admin` (DEC-081).
`invited: false` toasts "Account made, but the email didn't send. Use Reset password to
send it again." `app/reset-password/page.tsx` sends a reset to `/admin/login` only when
`next` is the literal `admin`, so the link cannot redirect anywhere else. Add to team needs
a phase 10 server: an older one still requires `password` and answers 422 "The password
field is required.", which is toasted (web and server deploy together).

**Message all owners** (`bulk-notify-dialog.tsx`) is two clicks, because it reaches
every matching account by in-app notification and email; the confirm names the
filters in words ("store owners, not signed in for 30 days") and quotes the list's
`meta.total`, which the server's bulk notify matches exactly. The button waits while the
list is still showing the previous filter's results.

**"Export" on Stores and "Export all matching (N)" on Platform Users (A-505)** is
super admin only (hidden otherwise) and exports every row matching the current
filters, not the visible page: `exportAllStores`/`exportAllUsers`
(`lib/admin-store-export.ts`, `lib/admin-user-export.ts`) walk
`GET admin/{stores,users}/export` 50 rows at a time through
`fetchAllListRows` (`lib/admin-list-export.ts`), building the query with the
same `storeListApiQuery`/`buildUsersQuery` the list hooks use (so the Stores
export carries the tab, search, status, plan, manager and sort), then write the CSV
with `escapeCsvCell`. N is the list's `meta.total`. The stores CSV pairs
`Device ID` with `Device name` (`device_label`, else "Unnamed device"). A 429
toasts "wait a minute" (`listExportError`). **Platform admins and agents lost
the export:** before A-505 they could download their visible page; the button
is now hidden for them because the export endpoints are super admin only.

**Row menus clear the admin header (A-506).** The Store Fleet row menu
(`store-row-actions.tsx`) and the users row menu (`user-row-menu.tsx`) spread
`ADMIN_ROW_MENU_PLACEMENT` (`lib/admin/row-menu-placement.ts`): `side="bottom"`
plus `collisionPadding` of 88px at the top (the 80px `AdminHeader` and a gap).
Radix keeps the menu on its trigger, flips it above only when it does not fit
below, and the existing `max-h` of the available height makes a tall menu
scroll instead of sliding over the header. Update the padding if the header
height changes.

**Sign-in and join dates are two labelled values (A-499).** The users list has
separate "Last signed in" and "Joined"/"Added" columns; the panel shows full
`dd/MM/yyyy HH:mm` timestamps from the ISO `last_login_at`, falling back to the legacy
`joinedAt` string when an older server omits `created_at`. The owner card on Store
Details uses the same two labels.

**Editing contact details** is the inline form in `user-contact-card.tsx` (super admin
only). Validation and payload shaping stay in `user-profile-edit-validation.ts` (pure,
unit-tested): `buildUserProfileUpdate()` sends **only the fields that actually
changed**, which keeps an unedited email from tripping the server's uniqueness rule.
The form never has role, password, status or plan fields (the server `prohibited`s the
last three). A role changes only from the team panel's radios. See
`laravel-server/AGENTS.md` for the self-demotion, last-active-super_admin and
store-tenant guards. Covered by `__tests__/admin-user-profile-edit.test.tsx` and
`admin-user-owner-panel.test.tsx`.

**Per-admin permission overrides**: "Manage permissions" in the team panel swaps the
body for
`user-permission-overrides-form.tsx`, shown to a super admin for a team member who
is not a super admin and not themselves (owners never get the team panel).
Each catalog permission (`PLATFORM_PERMISSION_OPTIONS`) gets a 3-state
`Select` — Inherited/Granted/Revoked, mapping to `null`/`true`/`false`.
The form fetches the one user's effective permissions on demand
(`useAdminUserEffectivePermissions`) rather than having them carried on the
paginated user list, which would re-run that N+1-prone accessor per row of
every page (laravel-server commit `b7a39eea`). It seeds its rows once, during
render, the first time that query stops loading.

**Only the rows the operator actually touches in that session are submitted**
(tracked in a `touchedPermissions` set) — this is not a style choice, it's
load-bearing: `GET /admin/users` doesn't serialize `effective_permissions`
(see `docs/KNOWN_BUGS.md` A-133), so every row starts at "Inherited" unless
the caller happens to already know better, and `null` (Inherited) deletes
that permission's `permission_user` override row server-side
(`AdminRoleService::setUserPermissionOverride`). Submitting every row
unconditionally — the first version of this form did — would silently wipe
out any pre-existing override (including a deliberate revoke) on the very
first save. The form shows a visible notice that its starting state isn't
confirmed from the server, for the same reason. Don't "simplify" this back
to submitting the whole `overrides` object; the display gap in A-133 is
cosmetic, but reverting the touched-only submission reopens a real
data-integrity bug.

**Staff are reached from the store's page**, which renders
`components/admin/stores/store-staff-list.tsx` off `useStoreStaff(storeId)`
(`GET /admin/users?account_type=staff&store_id=`). The owner panel shows only a
staff count per store and links to the store (phase 10). Don't add a second
staff endpoint or a second list component.

**Each staff row also shows last-synced info (2026-10-02)**: `lastSyncedAt`/
`lastSyncDevice` on the same `AdminUser` the list already fetches (no extra
request), plus a "Sync history" drill-down
(`components/admin/stores/staff-device-history.tsx`, a `Popover` fetching
`useStaffDevices(userId, open)` lazily — only once opened, via `GET
/admin/users/{id}/devices`) listing every device that staff member has ever
synced from. This is sync activity, not login activity — a staff member can
be logged in without having synced yet, so don't conflate it with the
existing `lastActive` field. See `laravel-server/AGENTS.md`, "Per-device
sync visibility", for where the data comes from.

**Store Details is a page, not a modal** (`app/admin/stores/details/page.tsx`,
reached at `/admin/stores/details/?id=<storeId>`; the old `ViewStoreDialog` in
`store-dialogs.tsx` is gone). Two things drove that:

- The content no longer fits a dialog — profile, owner, subscription, staff,
  account manager, sync health, storefront publish state, Paystack/payment
  config, recent transactions and recent activity, over a stat-tile row.
- **It is a query-param route, not `app/admin/stores/[id]/`, and that is not
  stylistic.** This app is `output: "export"`; a dynamic segment would need
  `generateStaticParams` to enumerate every store id at build time, which is
  both impossible for an admin panel and would bake customer ids into the
  static bundle. `/admin/handoff` is the existing precedent for reading state
  off the URL in a statically-exported admin route. Because the page reads
  `useSearchParams()`, it needs its own `<Suspense>` boundary — see the
  storefront section below for why `tsc`/`vitest` won't catch a missing one.

**Build the detail link with `adminStoreDetailPath()`** (`lib/admin-routes.ts`)
— never by hand. The fleet row click, the row kebab and the dashboard's Recent
Stores dialog all share it; the dialog used to deep-link to
`/admin/stores?search=<uuid>` instead, landing on a filtered list rather than
the store. The fleet row navigates on click, so the kebab's cell stops `click`
and `keydown` propagation; any new interactive control in a row must do the
same. Archive / restore / permanent-delete entries are super_admin-only in the
kebab and enforced again server-side, and the permanent one is gated on typing
`DumosRx`. See `docs/ADMIN_STORE_LIFECYCLE.md`.

The page fetches `GET /admin/stores/{id}` via `useAdminStoreDetail`; the fleet
list row (`AdminStoreSummary`) is not enough and must not be passed through
router state, since the page has to survive a reload and a pasted link.
Section components live under `components/admin/stores/details/`.

**Never trust a sync-originated column's declared type at a render site.**
Every column on `stores` originates on the Tauri client, where it is a SQLite
TEXT value, and reaches MySQL through `SyncController::push()` ->
`Model::forceFill()`. A declared `string[]` in `lib/types/admin-store-detail.ts`
describes the shape the server is *supposed* to send, not a runtime guarantee —
`enabled_payment_methods` arrived as a JSON **string** in production and
`.join()` on it took the entire admin panel down (see `docs/FIXED_BUGS.md` ->
A-29). `StorePaymentsCard` therefore narrows through
`normalizeEnabledPaymentMethods()` rather than indexing straight off the type,
and the field is typed `unknown` so the next person cannot skip the narrowing
by accident. Apply the same treatment to any other JSON-ish `stores` column
before rendering it.

### Store Details: bounded lists, the storefront switch, separators (2026-10-10)

**Long lists on this page get a max height and their own scroll, using the
house `stable-scrollbar` utility**, which since DEC-017 only reserves the
gutter; the scrollbar itself is the native thin one set in `app/globals.css`
(same block as `client/app/globals.css`, keep them in step).

Which lists are capped is a judgement about the server's own limit, not a
blanket rule:

- *Sync Activity* → "Recent refusals" is `AdminSyncHealthService::PER_PAGE`
  = **50** rows, each a multi-line card. On a real store that was ~50
  identical `version_conflict` entries and the page became unusable. Capped
  (`max-h-96`). "Recent days" is **30** one-line rows, capped at
  `max-h-64`.
- *Payments to DumosRx* (5, `RECENT_TRANSACTION_LIMIT`) is short by
  construction and deliberately **not** capped — a scroll region around five
  rows is worse than the rows. If the server-side limit is raised, cap it
  then. The store Activity feed pages 50 events with Show older instead.

**The storefront is switchable from the detail page** (`store-storefront-card.tsx`,
split out of the since-removed `store-detail-sections.tsx` once it gained behaviour) via
`useSetStoreStorefrontMutation` → `PUT /admin/stores/{id}/storefront`, gated on
`manage_account_status` — the same permission that governs suspending a store,
which also takes the storefront offline. The `Switch` is **hidden** without that
permission, leaving the read-only Published/Disabled text, per the hide-never-
disable rule above. Three things to know before changing it:

- **Setting the flag is necessary but not sufficient for a reachable page.**
  `StorefrontController` additionally requires a `store_slug` and the owner's
  current `store_url` entitlement, so a published store on a downgraded plan
  still serves nothing. The server refuses to enable a store with no slug
  (422) rather than reporting "Published" for a page that resolves to nothing.
- **The same card sets the slug, because refusing without one left no way out.**
  The slug used to be read-only here, so a slugless store could not be published
  from the panel at all — the toggle just failed. `PUT .../storefront` now
  accepts an optional `store_slug` beside `enabled`, under the *same*
  `manage_account_status` gate, and the card shows a "Set address" /
  "Change address" control that is hidden (not disabled) without it.
  `AdminStoreStorefrontService::applySlug()` slugifies via `Str::slug` — the
  same normalisation `StoreController::checkSlug()` uses, so the admin panel and
  the owner's app cannot disagree about what a given input becomes — and refuses
  with 422 rather than storing a surprise when the result is empty or over 100
  characters, when another store holds it, or when the 6-month cooldown is live.
  Two specifics worth not rediscovering:
  - **Uniqueness must be checked `withTrashed()`.** `store_slug` is DB-unique
    across soft-deleted rows, so an archived store's slug is not free. It is
    also a public URL: a collision would serve one store's page at another's
    address, which is why this is a hard refusal and not a last-write-wins.
  - **`Store::saving()` reverts the slug attribute instead of failing** when the
    cooldown is live, so a naive write gets a 200 reporting a slug that was
    never stored. `applySlug()` saves, re-reads, and throws if what came back
    is not what it asked for — reusing the model hook as the single source of
    truth for the cooldown rather than duplicating the 6-month rule here.
- **Changing a live slug is confirmed; setting a first one is not.** Replacing
  an existing slug breaks every link already shared or printed, so the card
  raises a `ConfirmDialog` naming the `/s/<slug>` URL that stops resolving
  and the 6-month limit. A store with no slug has no URL to break and nothing
  to warn about, so that path submits directly — a confirmation with no cost
  behind it is the kind users learn to click through, which is exactly how
  A-213's retired Health Sync button kept being pressed.
- **The published page is stale until the next rebuild.** Saving stamps
  `storefront_dirty_at` via `Store::boot()`'s `saved` hook (the flag is in
  `STOREFRONT_PUBLISHED_FIELDS`), and the scheduled `storefront:rebuild-if-dirty`
  command picks it up. The card already surfaces that as "Pending Rebuild".
- **The owner's device is the other writer of this column.** It is not in
  `PushPayloadNormalizer::STORE_SYNC_FORBIDDEN_FIELDS`, deliberately — the owner
  toggles the same flag in the POS app's store settings. An admin toggle bumps
  `stores.updated_at`, so a device converges on the next pull; a device holding
  an unsynced local change to the same field still wins when it pushes. Don't
  "fix" that by adding the column to the forbidden list, which would break the
  owner's own in-app toggle. The same holds for `store_slug`: the admin write
  goes through `->save()`, which bumps `updated_at` (pinned by a test), so
  devices pull the new slug. The owner's app enforces the same 6-month cooldown
  client-side, so the two writers cannot race each other into a loop.

**`·` is this page's separator, not an em dash.** `Last Active` on
Operational Metrics rendered `50 minutes ago — Device sync` and now reads
`50 minutes ago · Device sync`, matching the header line, the inventory/book
fields and the staff rows. The remaining em dashes on the page are the
`Field` component's empty-value placeholder and prose inside toasts/dialogs,
which are not separators — leave those alone.

## Referral credits in the admin panel (2026-12-04)

- **Adjust dialog** (`components/admin/marketing/referrals-adjust-dialog.tsx`):
  the form resets on every close, not only on success, so a cancelled
  adjustment never carries its user and amount into the next one. The amount
  is checked in `handleReview()` because the dialog is not a form submit and
  the input's `min` never fires; the type carries the direction and the
  amount is always positive (the server enforces `min:0.01` too). The
  optional "Referred user" picker (`referrals-referred-user-select.tsx`)
  lists only the selected wallet owner's referrals
  (`useReferrerReferrals`, `admin/referrals?referrer_id=…&per_page=50`) and
  is hidden and cleared for a deduction. The confirm step shows the exact
  ledger description the server will store
  (`adjustmentLedgerDescription`, including `(ref: …)`).
- **Activate paid plan** is the store's Change plan (store menu, store page and
  the subscription worklist), which renders `ActivatePlanReferralReward`, the
  "Award referrer's reward" checkbox. It reads
  `admin/stores/{id}/referral-reward-preview`, shows the referrer and
  `referralRewardAmount()` of the typed amount, and is disabled with the
  server's reason (no referrer, program off, `first` trigger already used,
  not a super admin). The flag is sent as `award_referral_reward` (false
  unless ticked).
  Server rules: `laravel-server/AGENTS.md`, "Referral rewards: one service,
  idempotent per subscription".

## Error boundaries: `app/admin/error.tsx` and `app/global-error.tsx`

Until 2026-09-29 this app had **no error boundary anywhere**, so a single
uncaught render exception in any admin route replaced the whole document with
the browser's native "This page couldn't load" screen — no recovery, no
report, no breadcrumb. Two boundaries now exist and both must stay:

- `app/admin/error.tsx` — the per-route boundary for everything under
  `/admin`. Renders a recovery card wired to the `reset()` prop.
- `app/global-error.tsx` — the last resort for a crash in the root layout
  itself. It must render its own `<html>`/`<body>` (Next replaces the whole
  document at this level), which is why it uses inline styles and no shared
  UI components: a boundary that depends on the tree it is catching for is
  not a boundary.

Both report through `reportClientError()` from `lib/api/logger.ts` — the
channel that already backs `POST /logs/client-error`. **Do not add a second
error-reporting pipeline**; there is no Sentry SDK on this origin (the Sentry
references in `app/admin/system/page.tsx` read the *client* app's issues
through the admin API, they do not instrument `web/`). Reporting is guarded by
a ref keyed on the error identity so a re-render does not re-report.

## Broadcasts: the "Also send by email" toggle

`components/admin/broadcasts/broadcast-dialogs.tsx` carries a `send_email`
switch alongside the in-app announcement fields. Two things about it are load-
bearing and easy to break:

- The email **only ever fires when the broadcast is created**. The edit dialog
  therefore passes `isEdit` to `BroadcastFormFields`, which renders the switch
  disabled with copy saying so. Don't re-enable it there: `PUT
  /admin/announcements/{id}` persists the flag but never sends, so an enabled
  switch would silently promise a resend that never happens.
- The helper copy says store owners only for a reason — the server skips every
  staff account, because staff are created with a placeholder
  `<username>@local.dumosrx.com` address. Full recipient-resolution rules are
  in `laravel-server/AGENTS.md`.

The field itself rides the existing `BroadcastFormData` payload through
`webApiClient.createBroadcast()`/`updateBroadcast()`; no separate endpoint
sets it.

`components/admin/broadcasts/broadcast-email-tools.tsx` renders under the
switch, **only in the create dialog and only while the switch is on** —
previewing or testing an email nobody is sending makes no sense, and the edit
dialog can't send one at all. It does have its own two endpoints, both of
which create no broadcast (see `laravel-server/AGENTS.md`):

- "Preview Email" fetches `POST /admin/announcements/preview-email` and drops
  the returned HTML into a `sandbox=""` `srcDoc` iframe, so the admin sees the
  server-rendered mailable — header, footer and all — rather than the raw text
  already in the form. It's fetched on demand, hence the explicit "Refresh"
  button: the pane does not follow later edits on its own.
- "Send Test" posts `POST /admin/announcements/test-email` to one address,
  defaulting to `useAdminAuthStore`'s logged-in email but overridable. The
  input's Enter key is deliberately intercepted (`preventDefault`) — it sits
  inside the create `<form>`, so an unhandled Enter would dispatch the real
  broadcast instead of sending a test.
- **State and handlers live in `broadcasts/use-broadcasts-manager.ts`**;
  `views/broadcasts-tab.tsx` only renders. `selectedUsers` is a display-only
  companion to `formData.user_ids`: the selector renders whole user objects,
  but only ids are ever submitted (the backend matches recipients with
  `whereJsonContains('user_ids', $user->id)`), and
  `handleSelectedUsersChange` keeps the two in lockstep. Editing a broadcast
  starts the selector empty because only ids are known there; the existing
  ids stay in `formData` until the admin picks a new set. `expires_at` is
  loaded through `formatDateSafe`, which tolerates both
  `2026-01-01T00:00:00Z` and `2026-01-01 00:00:00` (and garbage).

## Storefront checkout: the three states of a Paystack return (A-95)

`components/storefront/checkout-form.tsx` handles a `?reference=`/`?trxref=`
return from Paystack. The customer has already paid by then, so **none of the
three outcomes may render the ordinary `Delivery & Payment` form** — its
"Place Order" button creates a *second* order for a cart that is still full,
and "Pay Online" takes a second real charge. The panels live in
`components/storefront/checkout-reference-panels.tsx`:

- **Confirmed** — `POST /storefront/{slug}/checkout` succeeds: the
  `sessionStorage` pending entry is removed, the cart is cleared, and the
  customer is pushed back to the store.
- **Orphan reference** (no pending entry in `sessionStorage` at all — a new
  tab, a different session, cleared storage): `OrphanReferencePanel`. Nothing
  local can identify the order, so the reference is quoted and the customer is
  told to contact the store.
- **Failed confirmation** (there *was* a pending entry, but the POST failed):
  `FailedConfirmationPanel`. Distinct state (`failedReference`), not the
  orphan one. It quotes the reference, says the payment may have gone through,
  and offers **Retry confirmation**, which re-posts the retained pending
  entry. The retry is safe because `StorefrontController::checkout()` rejects
  a reference already consumed by an `OnlineOrder` or a `PaymentTransaction`
  with a 422, so a retry can never create a second order. The pending entry is
  therefore deliberately **kept** on failure — don't "clean it up".
  A 422 body carrying `refunded: true` (the server refunded an unfulfillable
  paid checkout) switches the copy to refund wording and removes the retry
  button, since a refunded payment must not be re-confirmed.

The auto-confirm effect is guarded by an `autoConfirmedReference` ref, so one
reference is confirmed at most once per mount no matter how often the
component re-renders; only the explicit retry button posts again.

## Public pages must only call public endpoints (A-94)

`base-client.ts` attaches the admin bearer token **only** when
`window.location.pathname.startsWith('/admin')`, because `/admin` is the one
authenticated surface on this origin. Two consequences that are easy to
re-break:

- A public/marketing page (`downloads`, `faq`, `support`, the landing page,
  the storefront) may only call endpoints that are unauthenticated
  server-side. Calling an `admin/*` endpoint from one sends an anonymous
  request that answers 401. If a public page needs data an admin endpoint
  already returns, add a public route on the server and a **separate hook** —
  don't share one hook across both surfaces. The Downloads page is the worked
  example: `usePublicLatestRelease()` vs. `useLatestRelease()`, documented in
  `docs/DOWNLOADS_MANIFEST.md`.
- 401 handling is admin-only. `shouldRecoverFromUnauthorized(pathname, url)`
  gates the whole refresh-and-redirect branch of the response interceptor on
  an `/admin*` pathname, so a 401 on a public page is an ordinary rejected
  promise. Previously it refreshed and then navigated to `/login` from
  anywhere, which threw anonymous visitors off the marketing site entirely.
  There is no non-admin refresh path any more (this origin stores no
  non-admin bearer token), and the admin path still shares one in-flight
  refresh via `useAdminAuthStore.initSession()` — that shared slot is the
  A-51 race fix, covered by `__tests__/admin-session-refresh-race.test.tsx`;
  don't give the interceptor its own `POST /refresh` back.

## Running things

```
npm run dev      # Next dev server
npm run build    # static export build — fails outright in a sandboxed/offline
                  # environment, by design since 2026-09-26 (see below)
npx tsc --noEmit # typecheck
npx vitest run   # unit tests (new as of the Paystack subaccount plan — see below)
npm run verify:storefront-output   # post-build storefront guard (see below)
```

**`npm run build` now fails hard when the API is unreachable, on purpose.**
`getStorefrontSlugs()` used to swallow every failure and return the single
`demo` placeholder, which exited 0 and let the deploy's FTP *sync* delete
every live `/s/<slug>/` directory from production (`SF-P0-1`). Two
deliberate escape routes exist, and nothing else:

```
STOREFRONT_ALLOW_EMPTY=1 npm run build           # build the demo placeholder only
NEXT_PUBLIC_API_URL=http://127.0.0.1:8899/api/v1 npm run build   # build against a stub
```

`STOREFRONT_ALLOW_EMPTY=1` is for offline/sandbox work and also skips
`verify:storefront-output`. Use it when you genuinely don't care about the
storefront routes; use the stub (below) when you're changing them.

Historical note, since it comes up: the old "`/s/demo` fails to
prerender offline" behaviour was a `ConnectTimeoutError` reaching
`dumosrx.test:443`, nothing more. A pre-launch review speculated it was
really the `params`-as-Promise bug in the two `[store_slug]` routes; it was
not. That bug was real and is now fixed, but it failed *silently* — the
build still exited 0 and emitted `/s/demo/index.html` as a rendered 404
page, because `params.store_slug` was `undefined`, the page fetched
`/storefront/undefined`, and `getStorefrontData` turned the miss into
`notFound()`. Two independent problems at the same URL. Neither now exits 0.

To actually exercise these routes offline, point the build at a local stub
instead of reaching for the dev domain — `generateStaticParams`,
`generateMetadata` and the page fetch all honor `NEXT_PUBLIC_API_URL`:

```
NEXT_PUBLIC_API_URL=http://127.0.0.1:8899/api/v1 npm run build
```

serving `GET /storefront-slugs` → `{"slugs":[...]}` and `GET
/storefront/<slug>` → `{"store":{...},"products":[...]}`. Worth doing for
any change to `app/s/[store_slug]/`: a typecheck cannot catch a params
regression here, since both routes declare their own local `params`
interface rather than Next's generated `PageProps`.

**Before changing anything under `app/s/[store_slug]/`, read
`docs/STOREFRONT_REVIEW.md`** (2026-09-26 audit of the whole storefront
surface; 15 of its 16 findings were fixed the same day, and it carries a
per-finding status). The storefront contract as it now stands:

- **The page is frozen at build time, full stop.** There is no `revalidate`
  anywhere in these routes and there must not be: under `output: "export"`
  there is no server, so `next: { revalidate: 60 }` was inert and its
  `// Cache for 60 seconds` comment actively misleading (`SF-P3-1`). A
  storefront is stale until the next **full site rebuild**, which the API
  triggers via `storefront_dirty_at` → `RebuildStorefrontIfDirty` →
  `repository_dispatch` → `deploy-web.yml` (`deploy-dev.yml`'s web job on dev,
  via `storefront-changed-dev`) (~15 minutes at best). What does
  and doesn't dirty a storefront is documented in
  `laravel-server/AGENTS.md`.
- **Build-time fetch failures are fatal, not degraded.** `getStorefrontSlugs()`
  throws; `getStorefrontData()` (`lib/api/storefront-data.ts`, shared by both
  routes) returns `null` **only** for a 404/403 — a store genuinely not
  published — and throws `StorefrontFetchError` for a 5xx, a network failure
  or a non-JSON body, so the last good deploy stays live instead of being
  overwritten with a rendered 404. **Don't "helpfully" catch either of these.**
- **`verify:storefront-output` runs between the build and the FTP sync** in
  `deploy-web.yml`. It re-asks the API for the slug list and asserts each one
  has an `out/s/<slug>/index.html`. Keep it before the sync step: the
  whole point is to abort *before* anything is uploaded or deleted.
- **Both routes have `generateMetadata`** (`lib/storefront-metadata.ts`), so a
  store's link previews as the store and not as DumosRx. It reuses the same
  `getStorefrontData()` call the page makes — Next memoizes the fetch per
  render, so don't add a second one. `app/sitemap.ts` / `app/robots.ts` emit
  real files under `output: "export"` + `trailingSlash: true`; both were
  verified in a real build, and both take their base URL from
  `lib/constants.ts`'s `WEB_APP_URL`, never a hardcoded domain.
- **Next's `.next/cache` fetch cache can mask a storefront fetch failure**
  across successive local builds — a previously-successful response is
  replayed and the build passes. `rm -rf .next` before trying to reproduce
  one. CI checks out fresh, so the real pipeline is unaffected.
- **`checkout-form.tsx` now offers a third `paystack` radio**, shown only
  when `GET /storefront/{slug}`'s `online_payment_available` flag is true
  (read off the reprice fetch already in flight — no second request; the
  flag reflects whether the store has a connected Paystack subaccount, see
  `laravel-server/AGENTS.md`'s subaccount section). Selecting it reveals a
  required email field; on submit the form calls
  `POST /storefront/{slug}/checkout/initialize`, stashes the pending
  order's `formData`/`items` under `sessionStorage`
  (`dumos_pending_checkout_${storeSlug}`), and redirects the whole page to
  Paystack's returned `payment_url` — this is a full navigation away from
  the app, not a modal/iframe. **Return handling is `sessionStorage`-based,
  not a server round-trip:** on remount, a `useEffect` reads
  `?reference=`/`?trxref=` off `useSearchParams()`, and if it finds a
  matching pending-checkout entry it POSTs
  `/storefront/{slug}/checkout` with `payment_method: 'paystack'` and the
  reference, clearing the `sessionStorage` entry on success. A failed
  confirm shows a toast naming the payment reference so the customer has
  something to quote the store — don't let that detail regress (a past fix,
  `ef2e0512`, exists specifically because `AxiosError instanceof Error` made
  an earlier version show a generic HTTP status instead). **A reference with
  no pending entry is never a silent no-op:** a customer returning in a new
  tab/session (or with storage cleared) gets a dedicated panel quoting the
  reference and telling them to contact the store, never the ordinary
  empty-cart view — they have paid, and the reference in the URL is the only
  thing that can find their money. A 422 from the confirm call may also carry
  `refunded: true`, meaning the order became unfulfillable after payment and
  the server has already refunded it (see `laravel-server/AGENTS.md`). This was the SF-P1-2
  gap; the money-flow design it needed first is
  `docs/superpowers/specs/2026-09-26-storefront-paystack-subaccounts-design.md`.
  The `in_store`/`transfer` flows are unchanged.
- **`web/` has its own vitest test infrastructure now** (`vitest.config.ts`,
  `vitest.setup.ts`, `__tests__/`), added alongside the Paystack checkout
  work because this package previously had no test runner at all — it
  mirrors `client/`'s vitest setup. Any new `web/` component work should get
  test coverage under `npx vitest run` the same way `client/` does; don't
  assume `web/` is typecheck-only going forward.
- **Neither `tsc --noEmit` nor `vitest` catches a missing Suspense boundary
  around `useSearchParams()`.** The checkout return-handling `useEffect`
  above shipped without one and passed every check this repo normally
  runs — `tsc`, `vitest`, the reviewed diff — until the actual `next build`
  failed in CI (`⨯ useSearchParams() should be wrapped in a suspense
  boundary`, only surfaces at static-export prerender time). Any page-level
  component that calls `useSearchParams()` directly needs its own
  `<Suspense>` wrapper in the page (see `app/s/[store_slug]/checkout/
  page.tsx`) — run a real `npm run build` (per the local-stub instructions
  above) whenever touching one, not just `tsc`/`vitest`.

Backend verification for anything touching `laravel-server/`:
```
cd ../laravel-server && ./vendor/bin/phpunit --testsuite=Feature
```
(**1162 Feature tests passing as of 2026-10-07's InnoDB conversion** — treat any
drop from that as a regression; it was 539 at the 2026-09-29 admin
owner-vs-staff split and 447 at the 2026-09-26 Paystack subaccount plan. The "89 tests" this line used to quote was
the count at the 2026-08-26 auth redesign and had been stale for a month; 399
was the count after that day's earlier storefront remediation, before the
subaccount work.)

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## A queued command must show its outcome, not just its queueing

> Superseded 2026-12-25 by "Store Sync tab: one row per device". The files named here are deleted; the rules that still apply moved there.

`sync_commands` rows move `pending` → `sent` (the device claimed it) →
`applied` / `refused` / `failed` (what the device did). A surface that renders
only `pending` goes blank the moment the device picks the command up, which
looks exactly like never having asked — that was
`device-report-action.tsx` before A-274, and it meant the till's own rate-limit
refusal ("Too many reports sent just now…") had never been seen by anyone.

So: take the **most recent** command for that `(device_id, action)` pair from
`useStoreSyncCommands` — `SyncCommandService::forStore()` already orders by
`issued_at` desc and already returns `status`, `result` and `acted_at`, so this
needs no API change — and render every state. `applied` carries `result` in the
`title`; `refused`/`failed` put the reason on screen and keep the action
available so the operator can retry. Timestamps are `dd/MM/yyyy HH:mm` via
`formatDateSafe` (root `AGENTS.md` §6), never a bare date.

**And every state keeps the action available, `pending` and `sent` included
(2026-10-19, A-300).** Those two used to render a badge and nothing else, on
the reasoning that a request already in flight should not be re-sent. But
`sent` only means *a device claimed it*; nothing ages the row out, so a till
that then goes quiet — offline, stale bundle, read-only tab — left the operator
with no control for as long as the silence lasted. Observed stuck at "Sent to
till" for seven days, which blocked every other diagnosis, because the device
report is the only surface carrying a till's queue breakdown, its unsynced
counts, its stock integrity and its build hash. A badge may describe the last
request; it may never be the only thing on screen.

## The admin header owns the refresh control (2026-10-19)

There is no pull-to-refresh in an installed admin PWA and no address bar, so a
phone had no way to get fresh figures at all. `AdminHeaderRefresh`
(`components/admin/admin-header-refresh.tsx`) sits in the header rather than on
any one page, because the need is panel-wide and a per-page button would have
to be added to each new view and forgotten on one.

It calls `queryClient.invalidateQueries()` with no filter — refetch everything
this panel holds — and tracks its own `isRefreshing` rather than reading
`useIsFetching()`: a background poll would otherwise leave the button spinning
and disabled with nothing to do with the operator's click. It renders at every
breakpoint; the figures it refreshes are exactly the ones an operator reads on
a phone during a support call.

Sibling header components are stubbed in `admin-nav-role-visibility.test.tsx`
rather than wrapped in a provider — that test is about nav role filtering, and
the real app always has `QueryClientProvider` above the header from
`app/layout.tsx`.

## Store Sync tab: one row per device (Phase 7, 2026-12-25)

Designs `05`/`06` and phone `05`. `store-sync-tab.tsx` is one column:
**Needs you** (or the all-good card), **Devices** with the **stopped
reporting** group inside it, then **Last 7 days** and **Why changes were
refused** side by side from `xl`, stacked below. The four older panels
(Device Table Agreement, Device Stock Agreement, Stuck On Devices, Sync
Activity), `device-row-actions.tsx`, `device-report-action.tsx`,
`reported-at.tsx` and the Sync Settings card (`StoreSyncCard`, O9) are gone;
their behaviour lives in the pieces below.

**Data.** `useStoreSyncDevices` reads `GET admin/stores/{id}/sync-devices`
(`{summary, devices[≤50], stopped[≤50]}`, laravel AGENTS "Store status and
sync state (one function)"). The server decides every verdict with the same
`classify()` the tab badge uses, so a row and the badge cannot disagree; the
web only words them. `useAdminStoreSyncHealth` feeds Last 7 days and the
refusal groups (`reasons`), and `useStoreSyncFailures(storeId, reason, page)`
the See dialog (`?reason=`, 50 a page). Types: `lib/types/admin-sync-devices.ts`.
An older server answers 404 for `sync-devices` and sends no `reasons`; the
Devices card then says the server needs updating and the refusals card says
it can't group refusals yet, never "no devices" or "None".

**Wording is pure and tested** (`__tests__/admin-sync-device-cells.test.ts`):
- `lib/admin/sync-device-cells.ts`: `waitingCell` ("{n} stuck" red, "50 or
  more stuck" at exactly 50 with `truncated` false because old clients cap
  the count at 50 (A-517, O10), "{n} waiting" since the server only knows what
  was queued at report time (O5), "Nothing", "Not reported"); `recordsCell`
  ("Match", "After it sends", "Old report" for `not_comparable`, "Not
  reported", "{n} sale(s) behind/ahead" from the one off table, else "{n}
  tables behind/differ"); `stockCell` ("{n} units more/fewer", "{n} batches
  more/fewer" when units match, amber or red from the server verdict);
  `appCell` ("Older build" in amber from the build hash only, O4; semver is not
  maintained). `reportRequestNote` words the latest `send_device_report`
  command under Last report (super admins only; the command routes are
  super_admin).
- `lib/admin/sync-reasons.ts`: a short name for every server and device reason
  slug (`Map`, raw slug for an unknown one). `syncReasonLabel` is still
  re-exported from `admin-hooks-sync.ts` for the Operations card. The raw slug
  stays visible in The error, the See dialog and Copy error.
- `lib/admin/sync-copy-error.ts`: Copy error lines `Reason`, `Table`,
  `Record ID`, `Device ID (label)`, `App version`, `Time`. A stuck item uses the
  first refusal time, else its queue report's time, and the device's current
  app version; a refusal row uses its own `created_at` and recorded version.
  Anything missing reads "Not recorded" (refusals from before the server kept
  device and version).
- `lib/admin/store-sync-needs-you.ts`: one stuck line per device ("Main till:
  120 changes stuck since 09:12", since only when the server matched a
  refusal; the body says how many other changes were waiting at the last
  report and that nothing is lost, never that the stuck row blocks the queue);
  live amber/red stock devices grouped by their unit difference, with "no cost
  price" only when the money keys are present and value and batch deltas are
  zero, and "Ask for a new report first" when one is catching up; the
  all-good card only at `summary.level === 'agrees'`, worded from the oldest
  live report (hour, N hours, day). A device whose records are `amber` while
  its stock agrees gets its own line ("Back office laptop: 2 records behind
  the cloud", Ask it to report), so Needs you never stays empty under a
  "differs" badge.
- `lib/admin/sync-history.ts`: the last 7 **UTC** days (`sync_health_daily`
  is stored by UTC date, O8) zero-filled, "Today" then "EEE d"; group lines
  "Stock batches, last on Tue 22 at 19:32"; "None in the last 7 days." and
  "{n} in the last 7 days. Nothing is stuck now." (the server cannot know a
  refusal later went through). Group totals and daily totals differ on
  purpose: a rejected push is one failure row but counts every change in the
  daily tally. "Today" in a group line means the same UTC day, as Last 7
  days does. The See dialog pages through **all** of a reason's recorded
  refusals (the server's `?reason=` has no window) and says so, while the
  count beside the reason is the last 7 days.

**Devices card** (`store-sync-devices-card.tsx`, `aria-label="Devices"`
table from `md`, a card list below). The ⌄ opens `sync-device-compare.tsx`:
the server's compared tables (`sales`, `sale_items` as **"Sale lines"**, never
"Items sold", since it is a row count, `stock_movements`, plus any table that
does not agree), Units in stock, Batches and Stock at cost (super admin only;
the server sends no money keys to anyone else, O2). When the records and stock
reports are more than an hour apart the panel states both times (A-274). A
value-only difference under agreeing units reads "Cost prices differ" (O1).
Stuck changes list there with `StuckItemActions` (retry, abandon for
`feedback`/`audit_logs` only, since a business record lives only on the device
that made it). The ⋮ menu (`sync-device-menu.tsx`, super admin only, like
every action here) has Ask to report, Name this device (pre-fills the
nickname, never the sniffed label, so a no-op save can't freeze "Chrome on
macOS") and Copy device ID. Ask all to report sends one command per live
device, never a stopped one, then one toast (`hooks/use-ask-devices-to-report.ts`;
move to a bulk route if a store passes 20 devices). Renaming invalidates
`sync-devices`, the store detail and the store list. The name shown is
`device_label` (nickname first, then the sniffed label) with `user_name` and
the id beneath; a bare `DRX-` id never shows alone.

**Stopped reporting** (`store-sync-stopped-group.tsx`): devices with no report
for 14 days, closed by default while any device is live. Each row shows the
last report as dd/MM/yyyy (time in the tooltip, O6) and "{n} change(s) waiting
at its last report", never "never sent". Remove (super admin) calls
`DELETE sync-devices/{id}`, which forgets the three reports and nothing else
(O3); the confirm says what was waiting and that the changes stay on the
device (O7). It invalidates `sync-devices`, the store detail and the store
list, and moves focus to the group heading once the row goes. Rename, Remove
and See open as bottom sheets on a phone (`MOBILE_SHEET_DIALOG`;
`ConfirmDialog` takes a `className` for it), and Enter in the rename box is
ignored while a save is in flight.

**Tables, not sentences.** Every comparison is a real `<table>` with
`scope="col"`/`scope="row"` and an `sr-only` caption, numbers `tabular-nums`
and right-aligned. Every colour has its word; rose and amber only emphasise a
label. The last-7-days bars are CSS widths inside the table.

**Not carried over yet (ACT-046):** the "products name a category that no
longer exists" note from `table-agreement`, and telling a stale report from a
device with no local copy (both read "Old report" now).

Tests: `admin-sync-device-cells`, `admin-store-sync-needs-you`,
`admin-store-sync-devices-card`, `admin-store-sync-stopped-group`,
`admin-store-sync-history`, `admin-store-sync-tab`, plus the gating and badge
files.

## Store details is five tabs, and the Sync tab carries the server's sync badge (2026-10-19; Storefront tab added 2026-11-14; badge from the server 2026-12-24; header and Details tab 2026-12-25)

`app/admin/stores/details/page.tsx` renders `StorePageHeader`
(`store-page-header.tsx`, designs `03`/`08`, phone `03`/`07`) on every tab:
a "‹ Stores" link, the serif name with `StoreStatusChip` (the list's
`storeChip`: Suspended wins, "Not checked yet" without `operating_status`)
and "Test store" / "Archived dd/MM/yyyy" chips, then
"{location} · {owner name}, {owner phone} · With us since dd/MM/yyyy" from
`registered_at` (falling back to the legacy `created_at` string; missing parts
are left out, never "—"). Actions: WhatsApp owner (only with
`owner_whatsapp`), Use as this store (`impersonate_store`, hidden on an
archived or suspended store, O7) and More. The six stat tiles are gone. The
body is five underline tabs (Overview, Storefront, Sync, Activity, Details),
one grid each, in `components/admin/stores/details/`. The Sync badge is a
light tone chip (rose for stuck, amber for differ).

**Phone and desktop layout (Phase 6 W5).** Below `lg` the header stacks
(title block, then the action row); below `sm` the action row is WhatsApp,
Use as store and an outlined 44px ⋮ that opens `StoreRowSheet` as a bottom
sheet (`MOBILE_SHEET_DIALOG`), from `sm` up it is WhatsApp owner, Use as this
store and the More dropdown. The tab strip scrolls sideways and scrolls the
active trigger into view whenever the tab changes. The four numbers are a
2×2 grid below `lg`. Overview and Details are two columns from `xl` (the
sidebar leaves about 700px at 1024) and one column below, in the phone order
of designs `03`/`07`. Every control is at least 44px tall (the Test store
switch is 28px, inside a full-width row). Covered by
`__tests__/admin-store-page-phone.test.tsx`; layout itself needs the browser
check (V1):

- **`overview`** (`store-overview-tab.tsx`) — opens with **Needs you**
  (`store-needs-you-card.tsx` over the pure `storeNeedsYou(store, now)` in
  `lib/admin/store-needs-you.ts`: Suspended, "{n} changes stuck" (no "since",
  the server does not know when the oldest change got stuck), offline over
  24h, payment overdue (`in_grace`/`lapsed`), trial ending within 3 days,
  quiet; a lapsed trial reads "Trial ended dd/MM/yyyy", never "Payment
  overdue"; the card renders nothing when the list is empty; "See the errors"
  only with `view_platform_health`, Change plan with `grant_trials`, Unsuspend
  with `manage_account_status`) and the **four numbers**
  (`store-overview-numbers.tsx`, a 2×2 grid on phones, 4 across from `lg`) from
  the server's `overview` block: Sales today (count; amount "as of HH:mm"),
  Last 30 days, Stock at cost (products), All sales so far. "as of HH:mm" is
  told in `overview.timezone`, the zone "today" uses. Amounts show only
  when the server sent them (super_admin, O1), always through
  `formatStoreMoney` in the store's own currency; without them the tiles show
  counts and Stock at cost becomes Products. An older server without
  `overview` gets All sales so far and Products from the legacy `counts`.
  Below them, from `xl` two columns (chart and In the store left, Plan and
  People right; one grid with `row-[1/span_2]` so People starts right under
  Plan), one column below in the phone order chart, Plan, People, In the store:
  - **Sales chart** (`store-sales-chart.tsx`): recharts bars of sale
    **counts** (O4), 30 store-local days or, with the `aria-pressed` toggle, 6
    months; the last bar (today or this month) is drawn dashed through the
    data's `current` flag. Growth line from `count_change_pct` ("2% less than
    the 30 days before.", nothing when null). An sr-only table carries every
    bucket (tests read it; jsdom draws no bars). The 30 bars are calendar days
    and the Last 30 days number is a rolling 30×24h, so they need not sum.
  - **Plan** (`store-plan-card.tsx`): plan name, the config list price "₦8,000
    a month" only for an NGN store with a known `billing_cycle` (O8), "Paid to
    dd/MM/yyyy, N days from now." / trial "Ends …" / "Ended …"; with
    `billing_summary` only, "Paid DumosRx … so far, in N payments." (one line
    per currency, "across their N stores" for multi-store owners;
    `paid_by_currency` may be `[]` or `{}` when empty) and See payments (the
    existing Billing history dialog). Change plan (`grant_trials`) opens the
    existing dialog through the page's one actions instance.
  - **People** (`store-people-card.tsx`, `useStoreStaff`): owner ("Signed in
    …", or "Never signed in" when the server sends `Never`; Open owner → `adminUserDetailPath`), first 5 staff with "On {device
    label or Unnamed device}, {when}", then "and N more". Rows with
    `is_support_login` are left out and not counted; "You also have support
    access…" shows only when `support_access.includes_viewer`.
  - **In the store** (`store-in-the-store-card.tsx`): products in categories,
    customers, suppliers, stock counts and adjustments (last 30 days / in all;
    Adjustments only when the server sends it).
  `SectionCard`/`InfoRow` (`store-page-primitives.tsx`) are the house
  `rounded-3xl` surface with a serif title, on every tab including Sync.
  The old business/operational metrics cards, the Subscription card
  ("Lifetime Revenue", A-515) and the staff list left the page;
  `StoreStaffList` lives on in the user profile panel.
- **`sync`** (`store-sync-tab.tsx`) — see "Store Sync tab: one row per device"
  above.
- **`storefront`** (`store-storefront-tab.tsx`, design `04`, phone `04`,
  Phase 9 2026-12-29) — a form column and, from `lg`, a sticky 22rem
  **Preview** column (hidden below `lg`; "Open" does that job on a phone).
  - **Online store** (`store-storefront-card.tsx`): the On switch saves at once
    when turning on and asks first when turning off (`ConfirmDialog` as a bottom
    sheet on phones: "Turn off {name}'s online store? Customers can't see it or
    order from it until it's back on. Its pages stay up until the next rebuild.
    Open orders stay, and customers can still track them."): `setEnabled` queues no
    rebuild, so the built `/s/{slug}` pages stay up while the public API (profile,
    products, checkout, services, prescriptions) answers 404 at once; order tracking
    keeps working. Both and Change/Set address
    need `manage_account_status`. The address is
    `${STOREFRONT_BASE_URL}/{slug}` (branch: `{brand}/{branch}`) with Open and
    Copy link for everyone. The line under it is `storefrontStatusLine()`: off
    ("Off. Customers can't order online. Its pages stay up until the next rebuild."),
    "Saved changes go live at the next rebuild (changed {dirty_since})." while
    pending, else "Live and up to date. Last updated dd/MM/yyyy HH:mm." with the
    time only when the server sends `last_published_at` (global, from
    rebuild-complete). The Starter opt-in line and Rebuild now (super admin)
    sit below.
  - **Look / Pickup and delivery / Paying by transfer / Other settings**
    (`storefront-look-card.tsx`, `-pickup-card`, `-transfer-card`,
    `-other-card`) edit one draft from `useStorefrontDraft(store)`
    (`hooks/use-storefront-draft.ts`) over the pure rules in
    `lib/admin/storefront-draft.ts`. Nothing saves by itself: the sticky
    `StorefrontSaveBar` appears only with changes ("{n} changes not saved:
    colour and Saturday hours" from `storefrontChanges()`, "Changes go live at
    the next rebuild.") and Save sends one `PUT …/storefront/settings` with only
    the changed keys (`toSettings()`; the four `transfer_*`, the language pair
    and the delivery trio always travel together; `theme` rides in the same
    body). The draft resets only on Discard or after a successful save, so a
    background refetch never wipes edits; the tab stays mounted
    (`forceMount` once first opened) so switching tabs keeps it, and
    `beforeunload` warns while dirty. Only a super admin edits; everyone else
    sees the same cards disabled with no save bar, no "Set each day" and no
    suggested bank split. After a save the baseline is the draft that was sent,
    not the refetched store: fine while the server's only normalisation is
    composing `payment_instructions`; revisit if it starts normalising a field
    the form diffs.
  - **Plan awareness** reads `storefront.plan`/`entitlements` from the payload:
    styles outside `allowed_presets` are disabled "Not on {Plan}". The ring and
    the colour row follow `effectiveTheme()` (the server's `effectiveTheme`: an
    out-of-plan preset shows as `allowed_presets[0]`), and a saved out-of-plan
    style is only a note ("Saved as Studio, which Starter doesn't include.
    Customers see Clinic."); clicking the ringed tile saves it as the style.
    `colourMode()` gives Enterprise (or an older server
    with no entitlements) the accent swatches + hex, other plans the style's own
    colour plus the seven classic ids only on the store type's default style
    (picking one sets `theme`), and on any other style the line "This style uses
    its own colour. {Plan} doesn't include a colour of your own." Per-control notes ("Starter
    doesn't show transfers at checkout.") come from the entitlement flags, never
    a literal.
  - **Opening hours** show `groupHours()` rows (consecutive days with the same
    times, "Monday to Friday", "Every day") fixed from load/reset; a row edit
    writes every day in it, "Set each day" opens the seven-row
    `StorefrontHoursEditor`. Pickup is a select (10–120 minutes, "Don't show",
    plus any other saved value).
  - **Bank details** are three fields plus "Other ways to pay (mobile money,
    notes)" (`transfer_note`); the server composes `payment_instructions` from
    them and the web never sends `payment_instructions` (sending it alone clears
    the fields; all four null clears the details). When only the old text
    exists, `splitTransferNote()` (`lib/admin/transfer-note.ts`) prefills the
    fields only for exactly three labelled lines (bank, account number with ≥6
    digits, account name) and says so, which makes the form dirty on load (save
    bar and unload prompt before anyone types, on purpose: the split is a
    suggestion to confirm); otherwise an amber box shows the text customers see
    today and "Other ways to pay" starts with that text in both baseline and
    draft, so the form stays clean until something changes. An older server
    without the fields gets the old single text box.
  - **Preview** (`storefront-preview-frame.tsx`) frames the static route
    `app/storefront-preview/page.tsx` (`/storefront-preview/` with the trailing
    slash `trailingSlash: true` wants; `noindex` from its layout; same origin,
    `inert`), which renders the
    real `StorefrontHeader`, `StorefrontHero` and four `ProductCard`s with the
    storefront theme CSS only inside the frame. The admin posts
    `{slug, store, storefront: previewProfile(draft, store), products, sample}`
    300ms after the draft settles; the route accepts messages only from its own
    origin and parent. `previewProfile()` (`lib/admin/storefront-preview.ts`)
    drops what the plan drops (accent, WhatsApp, visitor languages, services)
    and maps an out-of-plan style to the first allowed one, as the server's
    `effectiveTheme` does. Products are the live store's first four (one public
    `GET storefront/{slug}?group=sizes`, published stores with their own
    `store_slug` only, so branch storefronts always show samples), else the demo
    products labelled "Sample products". The frame's `StorefrontI18nProvider`
    still honours a visitor language saved in the admin's own browser, so the
    preview can open in French for an admin who once switched a storefront.
  - Placeholders (WhatsApp, old payment text, delivery note) come from
    `storefrontExamplesFor(store.currency)` in `lib/admin/storefront-examples.ts`
    (NGN: +234/Lagos/₦, XAF: +237/Douala/FCFA, anything else a neutral hint).
    Never put a real customer's name or one country's number in a placeholder (A-498).
- **`activity`** (`store-activity-tab.tsx`, design `07`, phone `06`) —
  **Activity** left, **Payments to DumosRx** right from `xl` (the sidebar
  leaves about 700px at 1024, so `lg` would squeeze the feed), stacked below
  with Payments second.
  - **Activity** (`store-activity-card.tsx`) reads
    `GET admin/stores/{id}/activity` through `useStoreActivity(storeId, kind)`
    (`lib/api/admin-hooks-store-activity.ts`, `useInfiniteQuery` on
    `next_cursor`, one cache slot per kind so a filter change starts at page
    one). The All / Sales / Stock / People control is the `aria-pressed`
    group from `store-sales-chart.tsx`; the kind is filtered on the server.
    Days come grouped by the server in the store's zone; `dayLabel(date,
    store_today)` (`lib/admin/store-activity-format.ts`) says Today,
    Yesterday or "Monday 21 December" (year added outside the store's
    current year) and `mergeDays` joins a day that spans two pages. Each row
    is the server's `title` (plus ", {total}" only when the server sent
    `total`, i.e. super admins), `detail`, and `start_time`/"start to end"
    (store-local 24-hour, server-formatted) in a column from `md`, under the
    detail below it; the time's `title` tooltip is
    `formatDateSafe(first_at/last_at, "dd/MM/yyyy HH:mm")`. Icons come from a
    `Map` on the server's `icon`. The web never words an event: wording,
    grouping, money gating and DEC-058 rows are the server's (laravel AGENTS,
    "Store Activity tab: one event per sale"). Show older appears only with a
    `next_cursor`; Raw log links `adminStoreActivityPath` (it replaced the
    Open Activity Log button). States: a `role="status"` skeleton; the
    empty line per filter ("Nothing recorded yet.", "No sales recorded
    yet.", …) **only when there is no `next_cursor`**; "Couldn't load
    activity." with Retry; and on a 404 (an older server without the
    endpoint) a "needs the latest server update" line that points at the
    Raw log. When the server's read budget runs out it returns `days: []`
    with a cursor and `truncated: true` (optional in the type; older servers
    never send an empty page with a cursor), so whenever the newest page is
    empty and has a cursor the card says "Nothing turned up in the stretch
    we looked through. Show older looks further back." and keeps Show
    older, on the first page or after a Show older alike. A failed Show
    older keeps the loaded rows and says "Couldn't load older activity."
    (`role="status"`) beside the button, which is the retry. The design's "See sales/count/prices/delivery"
    links, device lines and sync events are left out (DEC-064 O2, O3, O5).
  - **Payments to DumosRx** (`store-payments-card.tsx`) renders only when the
    payload carries `recent_transactions` (super admin). Each row is
    "{plan}, one month|year" and "dd/MM/yyyy, by {method}. To dd/MM/yyyy."
    from the billing row's `billing_cycle`, `payment_method` and
    `period_end` (date-only, parsed with `parseISO` so it never shifts a
    day); each part is left out when null or absent (an older server sends
    none), and `other` reads as no method. Failed or pending rows keep their
    status word. Footer: `paidLines(store)` (needs `billing_summary`) and
    `planStatusLine`. The rows are the owner's payments, which can cover
    several branches; `paidLines` says so.
  - `recent_activity` on the detail payload is no longer read; the old
    Recent Activity / Recent Transactions cards and
    `store-detail-sections.tsx` are gone.
- **`details`** (`store-details-tab.tsx`, design `08`, phone `07`) — left:
  **Store details** (`store-profile-section.tsx`): Name, Type
  (`STORE_TYPES` label), Address (address plus town unless it already names
  it), Phone, Email, Money ("Naira (₦)"), Time zone ("Lagos (UTC+1)" via
  `Intl`), VAT, PCN licence (pharmacy stores, or when one is recorded, O10)
  and CAC number ("Not added" in amber when empty), Store ID in mono; Edit
  (super_admin) opens the unchanged `StoreProfileEditDialog`
  (`PUT /admin/stores/{id}`, changed fields only). **How customers pay**: the
  till's methods as one sentence ("Cash, card, transfer, credit, or a mix";
  a missing, empty or malformed list reads as the till's defaults, as
  `client/lib/payment-methods.ts` does) and Card online ("Paystack (not)
  connected", the subaccount code in mono for super_admin only, O9). The
  formatting is pure, in `lib/admin/store-details-format.ts`. Right:
  **Owner** (Name, Phone, Email, Open owner → the user page, which edits;
  there is no owner Edit on the store page, O6), **Looked after by**
  (`account-manager-card.tsx`: super_admin gets the Team member select and
  Save; anyone else sees the name only and never calls
  `GET admin/account-managers`, which is super_admin-only and 403s), and
  **Status** (`store-status-card.tsx`): Test store switch (super_admin, takes
  effect at once with a toast, O12; "Keeps it out of every total."), Suspend
  / Unsuspend (`manage_account_status`; "Locks the app for everyone at this
  store the next time each device connects. You can undo this."; a suspended
  store reads "The app is locked for everyone at this store once each device
  connects, until you unsuspend it.", because offline tills keep selling until
  they connect), Archive
  ("Hides the store and signs everyone out. Their plan isn't changed. You can
  bring it back.") and Delete for good (super_admin). An archived store shows
  Bring back and Delete only; the card renders nothing when no row is
  allowed. Every row calls the page's one `actions.handlers`, so Suspend,
  Archive and Delete open the existing dialogs. The Archive dialog adds
  "{owner} is signed out of their other stores too, and can sign back in."
  when `owner_store_count > 1`. The design's "…and all billing", "stops its
  plan" and "Nobody at the store can sign in" lines were wrong and are not
  used (see `docs/ADMIN_STORE_LIFECYCLE.md`).

**The tab lives in `?tab=`, read with `useSearchParams()` and resolved with a
`switch`** over `"storefront" | "sync" | "activity" | "details"` — anything else is `overview`. §8 forbids
a bracket lookup on a URL value, and the `switch` also makes a hand-edited
`?tab=whatever` render the default rather than an empty page. `overview` is
canonical **with no param**, matching the settings page's `DEFAULT_TAB`
convention, and the path is built from `adminStoreDetailPath()` so the
`trailingSlash: true` export stays consistent. Changing tab calls
`router.replace(…, { scroll: false })` — **`replace`, not `push`**, because a
tab is a view preference and Back must return to the fleet list rather than
walk the tabs; `scroll: false` so switching on a phone does not jump. `Tabs`
is **controlled** (`value={activeTab}`), so a deep link and the strip can never
disagree.

### The Sync tab is gated on `view_platform_health` (A-290)

Every request it makes is server-gated on that permission
(`routes/api.php`), so `StoreDetailTabs` hides the **trigger**, the
**content** and the badge behind
`checkHasPermission(user, "view_platform_health")`, and `resolveTab()` takes
the same flag so a shared `?tab=sync` link lands an unpermitted operator on
`overview` instead of an empty tab. Hide, never disable — the same rule as
`sync-device-menu.tsx`, `stuck-item-actions.tsx` and the Remove button beside it.

**The badge is suppressed, not degraded.** The server omits
`operational_metrics.sync_state` for a caller without the permission, and the
tab strip also ignores it unless `canViewSync`, so an unpermitted operator sees
no badge and the live region stays empty.

`StoreSyncTab` repeats the check and returns `null` for an unpermitted caller.
That is A-135's lesson — a tab whose only protection is its parent's choice to
render it gets re-exposed by the next refactor or default-tab change.

Covered by `__tests__/admin-store-sync-tab-gating.test.tsx`. **A reviewer
confirming this in a browser** needs a `platform_admin` or `agent` *without*
`view_platform_health`, then: open any store's details and check the tab strip
reads Overview / Storefront / Activity / Details; paste `…/admin/stores/details/?id=<id>&tab=sync`
and check it opens Overview with no Sync trigger; and confirm the network tab
shows no request to `sync-devices` or `sync/stores` (the tab strip makes
none; only the Sync tab does). Then grant the permission and check every card
loads.

### The badge

The badge and the "Sync Health" field render the server's verdict; the web
holds no sync logic. `GET /admin/stores/{id}` returns
`operational_metrics.sync_state` (`StoreStatus/SyncStateResolver`, see
laravel-server/AGENTS.md "Store status and sync state (one function)"), and
`StoreDetailTabs` shows `sync_state.badge` in a pill coloured by
`sync_state.tone` (red `bg-rose-500 text-white`, amber `bg-amber-500
text-white`, green `bg-emerald-500/15 text-emerald-700 dark:text-emerald-400`,
neutral `bg-background/80 text-muted-foreground`). Only the levels that need a
human carry a badge (`"214 stuck"`, `"4 differ"`); `agrees`, `offline`,
`catching_up`, `stopped_reporting`, `no_local_copy` and `not_measured` show
none. The live region announces `Sync: {label}` plus the badge. A server
without `sync_state` (older than phase 4) shows no badge and announces
nothing. `StoreOperationalMetricsCard` shows `sync_state.label` as "Sync
Health" and falls back to the deprecated `sync_health` recency string only
when `sync_state` is absent. That keeps the A-511 contradiction ("Healthy"
beside "4 devices disagree") off the Sync tab, but it does not make the field
right for everyone: an admin with a per-user denial of `view_platform_health`
gets no `sync_state` and no Sync tab, so "Sync Health" can still read "Healthy"
for a stuck store (every seeded admin role holds the permission, so only that
denial reaches it). Before `sync_health` is retired, fall back to
`operating_status.label` instead. A brand-new store that has never synced
reads sync level **Offline** while its status reads Setting up; that is
expected, the two answer different questions.

Removing a stopped device (`useForgetSyncDeviceMutation`) also
invalidates `["admin-store-detail", storeId]`, so the badge reflects the
server's new state. `syncVerdict()` and its two test files were deleted; their
cases live server-side in `tests/Unit/StoreStatus/SyncStateResolverTest.php`.
Its old "Stopped reporting while disagreeing" state could never fire on real
data (the report services force `diverged` false once stale); the server now
counts that as `counts.stale_disagreeing`. Covered by
`__tests__/admin-store-sync-badge.test.tsx`.

**Do not special-case a known bug by table name.** The verdict is computed
server-side, or "diverged" acquires two definitions. Suppressing `sale_items`
and friends would have blinded the panel in exactly the tables October's bugs
lived in; A-284 was fixed at source instead (`docs/FIXED_BUGS.md`).

### Why the live region is a sibling of `TabsList`, not inside a trigger

`role="tab"` has **presentational children**, so a `role="status"` span placed
inside a `TabsTrigger` is flattened by the browser and announces nothing. The
pill's visible text instead becomes part of the tab's accessible name — "Sync
214 stuck" — which is what you want. The live region is a **single
sibling of `TabsList`**:

```tsx
<p role="status" aria-atomic="true" className="sr-only">{syncAnnouncement(syncState)}</p>
```

One region on the page, atomic, a whole sentence. Never a bare number, never
one per badge.

**The trigger needs a literal space before the pill:** `{"Sync "}`, not `Sync`
on its own line. JSX strips the newline, the accessible-name computation
concatenates text nodes with no separator, and the tab announces as
"Sync214 stuck". `admin-store-sync-badge.test.tsx` pins the name with the
space in it.

### Deferral is Radix unmounting, not `enabled` flags

Radix `TabsContent` unmounts inactive content, so `useAdminStoreSyncHealth`,
`useStoreQueueState` and `useStoreSyncCommands` simply do not run until the
Sync tab is opened. **Do not add `enabled` flags and do not add `forceMount` to
any tab** — `forceMount` appears nowhere in `web/`, which is what makes this
free. Switching back remounts into the existing 60s cache. The badge needs no
hook of its own: it comes with the store detail payload.

The strip follows `app/admin/activity/page.tsx`'s shape
(`mb-4 bg-muted w-full flex overflow-x-auto whitespace-nowrap justify-start p-1 h-12 gap-1`;
`app/admin/communications/page.tsx` uses a different one — follow activity).
For a strip like this use `touch-hide-scrollbar` (hidden on touch screens only;
see `client/AGENTS.md` "Scrollbars are native"), never a class that hides the
scrollbar for mouse users. Triggers are `px-4 shrink-0 gap-2 min-h-11`, and
because "Sync · 2 devices disagree" overflows 360px the strip scrolls; a mount
effect calls `scrollIntoView({ inline: "nearest", block: "nearest" })` on the
active trigger so a deep link to `?tab=activity` on a phone does not open with
the strip scrolled away. Radix's default keyboard behaviour
(Left/Right/Home/End, automatic activation) is kept as-is.

The tab's permission gate is "The Sync tab is gated on
`view_platform_health` (A-290)" above.

## CI & Automated Quality Gates (`checks.yml`)

`web/` runs in `.github/workflows/checks.yml` (`Web — tsc + vitest`) on PRs and
pushes to `dev`/`main`. The job executes:
- `npm run lint` (ESLint)
- `npx tsc --noEmit` (TypeScript typecheck)
- `npx vitest run` (85 test files, 478 tests)

`deploy-web.yml` gates on `checks.yml` for all code pushes to `main` before
running `next build` and syncing to FTP (storefront-change repository dispatches
bypass checks so storefront toggles stay fast).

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
`--font-mono` in `app/globals.css` is a plain system stack ending in the
generic `monospace` (no webfont); never point it back at `var(--font-mono)`,
which is a cycle and dropped `font-mono` text to Times (A-496).

## Storefront plans in web (Pro/Enterprise split, 2026-11-24)

The server applies the owner's plan to every storefront payload
(laravel-server/AGENTS.md, "Storefront plan entitlements"), so the public pages
need no plan logic of their own: `theme`, `accent`, `show_services`,
`enabled_locales`, `online_payment_available` and `show_powered_by` already
arrive as the plan allows. Checkout offers Paystack only when the live
`/products` call reports `online_payment_available` (`availablePaymentMethods()`),
which is false on Pro.

- **Plan editor.** `plan-tier-card.tsx` binds "Online Storefront" to `store_url`,
  the single storefront key; `ecommerce` is no longer shown or edited but stays
  in stored data (`TierFeatures.ecommerce?`) for old till bundles. The pricing
  copy (`subscription-plans.ts`, and the landing page's `lib/landing/plan-receipts.ts`)
  reads `store_url` and describes the Pro and Enterprise storefronts.
- **Pro presets.** `StorefrontProPresetsCard` (Platform Settings > Billing, under
  the plan config; super admin only, as the whole settings page is) lists every
  preset with a checkbox and how many Pro storefronts use it
  (`GET /admin/storefront/pro-presets`). Saving a list that removes a preset with
  a count above 0 first fetches a fresh `?proposed=` preview and, only if it
  still moves stores, asks in a `ConfirmDialog` how many will switch and to
  which style; the save proceeds on confirm. The server recomputes the count
  itself and logs it, so the dialog is a courtesy, not the control. web has no
  `AlertDialog` primitive; `ConfirmDialog` is its custom modal.
- **Starter (2026-11-27).** No web plan logic either: the server sends
  Starter's single preset as `theme`, `show_powered_by: true`,
  `online_payment_available: false` and `payment_instructions: null`, so
  `availablePaymentMethods()` offers only pickup and pay on delivery. The plan
  cards add `STARTER_STOREFRONT_LINE` to Starter only when its `store_url` is
  on (so nothing changes until a super admin ticks Online Storefront for
  Starter in the plan editor); prices are untouched. The 50 in that line, like
  Pro's 300, is copy: keep it in step with `config/storefront_entitlements.php`.
  `StorefrontProPresetsCard` says Starter always uses its store type's default
  style; its counts stay Pro-only.
- **Plan card numbers come from the plan map.** `starterStorefrontLine()` and
  `upToProducts()` (`lib/constants/subscription-plans.ts`) read
  `storefront_entitlements[plan].max_online_products` from the same
  `GET /system-configs/subscription_plans` the pricing cards already fetch at
  runtime, so the numbers follow `config/storefront_entitlements.php`. With no
  map (an older server) the line leaves the number out rather than guess.
- **Payment-aware storefront wording (`storefront-payment-ways.ts`).**
  `paymentWaysOf(storefront, store)` builds the store's real payment flags
  (pickup always, pay on delivery when the store delivers with it, transfer
  when `payment_instructions` is sent — withheld on Starter — and online when
  `online_payment_available`), and drives all three storefront payment copy
  surfaces in English and French:
  - `paymentStepBody()` in `OrderingSteps` ("How ordering works", both the
    goods variant and the `"services"` variant), using keys
    `steps.pay.body.ways`, `steps.pay.way.*` and `steps.pay.or`.
  - `paymentFaqAnswer()` in `storefrontCopy()` / `StoreFaqSection` (`faq.payments.answer`).
  - `paymentMetaSentence()` in `buildStorefrontMetadata()` (`meta.pay*` inside
    `meta.description.*`), keeping byte-identical text for a store with online
    and transfer enabled while omitting them when absent.
- **Admin store detail: Starter opt-in.** `StorefrontOptInStatus`
  (`components/admin/stores/details/storefront-opt-in-status.tsx`, in the
  Online Storefront card) shows, only on an opt-in plan, who opted in (owner,
  admin, or kept from an earlier plan) and when as `dd/MM/yyyy HH:mm`, or "not
  live yet" with a "Put it live for the owner" button for a store that is
  switched on but dormant.
- **Guides:** `lib/guides/storefront-guides.ts`, slugs `storefront-plans` and
  `starter-online-storefront`.
- Coverage: `admin-storefront-pro-presets.test.tsx`, `storefront-footer-badge.test.tsx`,
  `subscription-plans-starter-storefront.test.ts`, `guides.test.ts`,
  `storefront-payment-ways.test.ts`, `storefront-metadata-payment.test.ts`,
  `admin-storefront-opt-in-status.test.tsx`,
  `storefront-themes.test.ts` (server `CLASSIC_IDS` + `PRESET_IDS` pinned to the web lists).

## Marketing landing page (redesign, 2026-12-25)

`app/page.tsx` is a server component that composes one responsive page from
`components/landing/*` (one file per section). The approved designs and brief
live in `refs/DumosRx-landing-page/` (`brief.md` is authoritative). The page is
light only (no `ModeToggle`; the root sets `bg-white` and `scheme-light`, so a
dark system theme does not bleed in) and uses only the brief's colours, exposed
as Tailwind tokens in `app/globals.css`: `lp-blue`, `lp-deep`, `lp-ink`,
`lp-tint`, plus `lp-cutis` and `lp-divamax` for the two store cards only. Tints
and muted text are opacity steps of those tokens (`text-lp-ink/70`), never new
hex values. The hero switches to two columns at the `lp-wide` breakpoint
(70rem); `lp-xwide` (83.125rem) bounds the range where the demo hides its two
extra tiles. Arbitrary `min-[...]` breakpoints sort before the named ones in
Tailwind v4 and lose to `sm:`, which is why these are named tokens.

- **Plan names** are Free, Starter, Pro and Enterprise everywhere; no "Most
  popular" badge.
- **Pricing renders in the first HTML.** `buildLandingPricing()`
  (`lib/landing/plan-receipts.ts`) turns a `subscription_plans` config into four
  receipts with the same six lines in the same order (devices = `limits.stores`,
  staff, online backup from `cloud_sync` + `limits.sync_interval`, online store
  from `store_url` + `storefront_entitlements`, phone app from
  `mobile_app ?? mobile_access`, prescriptions + expenses; `mobile_access` is the
  stored seed's phone-app key on Free/Starter/Pro, and the till's
  `use-feature-gate.ts` likewise reads `mobile_app` first, then it). With no config it uses
  `LANDING_PLAN_DEFAULTS` (`lib/landing/plan-defaults.ts`), which mirrors
  `laravel-server/database/seeders/data/subscription_plans.json` and
  `config/storefront_entitlements.php`; `landing-plan-receipts.test.ts` reads
  both files and fails when they drift. `useLandingPricing()` then fetches the
  public `GET /system-configs/subscription_plans` and re-renders only if the live
  config differs. A failed fetch keeps the build-time receipts (they are already
  in the HTML) rather than showing an error. Inactive tiers are dropped. A
  sync interval of 0 (Enterprise) reads "15 minutes or less" until the instant
  mode is confirmed for marketing. Starter's store line stays "None" until a
  super admin turns `store_url` on for Starter. Billing is per account
  (`SubscriptionController` charges the tier price once), so no line says "per shop".
- **Hero demo** (`components/landing/pos-demo*.tsx`, `hooks/use-pos-demo.ts`,
  reducer in `lib/landing/pos-demo.ts`) is front end only: no API calls, nothing
  stored. It starts offline with three products and two saved sales; Charge
  queues a slip; turning the network on shows "Sending N sales", slides the slips
  away after `SEND_DELAY_MS` + `SLIDE_OUT_MS`, then "Up to date". At most three
  slips show while the sentence keeps the full count. Reduced motion skips the
  slide step and CSS transitions.
- **Loading.** Inter latin comes from `app/layout.tsx`; the page adds the
  latin-ext subset (`app/fonts/inter-latin-ext-wght-normal.woff2`, needed for
  ₦) through its own `localFont` variable `--font-inter-ext`, listed first in
  `.landing`'s font stack. Store and stock images are WebP at displayed size in
  `public/images/landing/` and lazy-load; the stock screenshot is a plain `<img>`
  with a 1x/2x `srcSet` because `next/image` drops `srcSet` under the
  unoptimized static export.
- **Smartsupp** never loads on `/` (it competes with WhatsApp and covers phone
  buttons). `SmartSuppWidget` skips script injection on `/` and on the whole
  `/admin` tree: third-party JS on the same origin as a super_admin session
  could hook fetch/XHR and read the bearer header, and once the loader is in the
  document it cannot be unloaded, so the guard sits in the effect, not only the
  render path. A soft navigation from a public page into `/admin` or `/` can
  leave an already-running widget behind; the injected CSS hides it there. The
  widget names the signed-in user and clears the identity on sign-out so agents
  see no stale data.
- **Server Config** (`ServerSelector`) stays in the header and hides itself in
  production builds.
- Links: WhatsApp sales number and paths come from `lib/landing/links.ts`
  (`NEXT_PUBLIC_SALES_WHATSAPP_URL` overrides the wa.me link); store cards link
  to `/s/{slug}/`; counter situations link to their `/guides/{slug}/` pages.
- **Copy derived from the plan config.** The trial length in the pricing lead,
  `TrialFinePrint`, the questions ("What happens after N days?") and the closing
  line comes from `useLandingPricing().trialDays`. The page metadata and the
  first paint of the static HTML use the build-time plan defaults
  (`LANDING_PLAN_DEFAULTS` via `buildLandingPricing()`); in the browser the
  copy refreshes from `GET /system-configs/subscription_plans`, but the
  metadata stays at the build-time values until the next build. The yearly
  tab label is `yearlySaving()`: "N months free" only when every paid plan's
  `price_monthly * 12 - price_yearly` is the same whole number of months,
  otherwise "save up to X%" (the largest saving, rounded down), and plain
  "Yearly" when nothing is saved.
- **Questions.** Phones get a button per question (`aria-expanded`, tap to
  open). From `sm` up the button is `display: none` and a plain copy of the
  question sits in the `h3`, with every answer shown, so there is no focusable
  control that does nothing.
- **Footer year** is `CurrentYear` (`useSyncExternalStore`): the static HTML
  carries the build year as the server snapshot and the browser swaps in the
  current year after hydration, with no mismatch warning.
- Coverage: `landing-plan-receipts.test.ts`, `landing-pricing-section.test.tsx`,
  `landing-pos-demo.test.ts`, `landing-pos-demo-component.test.tsx`,
  `landing-questions-section.test.tsx`, `landing-footer-year.test.tsx`.
- Outstanding before launch: the brief's "Before it goes live" list (owner
  approvals of the Cynthia/Favour copy, photos, the live product count for
  Cutis, the original white logo file, analytics events).

## Admin Global Products catalog page (2026-12-24)

Replaces the old per-store rollup at `/admin/products`. Reads the server catalog (`laravel-server/AGENTS.md` "Global products catalog"); it never touches store data. No guide or "Did you know?" tip (Super Admin only, deliberate).

- **Files:** `web/app/admin/products/` (`page.tsx` shell and tabs; `catalog-tab`, `catalog-table`, `catalog-filters`, `catalog-pagination`, `catalog-states`, `missing-cards`; panel: `product-panel`, `panel-banner`, `panel-fields`, `panel-variants`, `panel-stores`, `panel-actions`, `variant-row-actions`, `merged-variant-row`, `provenance-chip`; dialogs: `edit-dialog`, `merge-dialog`, `merge-into-picker`, `decision-actions`, `selection-bar`; `possible-matches`, `bulk-selection-bar`, `difference-notes`, `use-catalog-bulk`, `candidate-options`; hooks `use-catalog-filters`, `use-catalog-actions`; data panel: `catalog-data-panel`, `catalog-data-counts`, `catalog-run-actions`, `catalog-run-status`). Shared: `web/lib/hooks/use-admin-catalog.ts` (TanStack Query), `web/lib/hooks/use-catalog-runner.ts`, `web/lib/catalog-run-messages.ts`, `web/lib/types/admin-catalog.ts`, `web/lib/catalog-filters.ts`, `web/lib/catalog-decisions.ts`, `web/lib/catalog-edit.ts`.
- **URL state:** `search` (trimmed, max 100), `missing` (category|barcode|nafdac|details), `status` (active default|archived|all), `source` (You|NAFDAC|Suggestions|Store), `page`, `per_page` (10|25|50; anything else falls back to 50, and 50 is omitted from the URL; changing it resets `page` to 1; shared by both tabs via the "Rows per page" Select in `catalog-pagination`), `tab=matches`, `family=<id>` (opens the side panel). Unknown values fall back to defaults. Server-paginated, 50 rows by default.
- **Gating:** `page.tsx` renders nothing unless `checkIsSuperAdmin(user?.role)`; the server enforces `role:super_admin` as well.
- **Privacy (amended 2026-12-24):** the page is Super Admin only, so store names and selling prices are shown (decision in `docs/superpowers/specs/2026-12-24-catalog-prices-names-parsing-design.md`); cost, stock and supplier data never reach it, and each export chooses its own masking (see Export). Prices are per currency, never mixed, formatted with `formatMoney` (`web/lib/utils/currency.ts`, helpers in `lib/catalog-price.ts`). List: "Avg price" column and mobile line (`price-cells.tsx`: one currency = average plus muted "min - max", several = first plus "+N more currencies" with a 1000 ms Radix tooltip and aria-label, none = "-" labelled "No prices yet", "N stores priced" when it differs from the stores count). Detail: `panel-prices.tsx` card above Stores; store rows show the store name, price (0 or null = "No price") and a "Demo" badge (demo stores are excluded from the stats). Possible matches rows show store name and price, labelled identity values (Strength/Form/Pack/Barcode), a 3-candidate list with an in-place "+N more" (`candidate-list.tsx`), pager noun "products", and the page in the URL as `mpage` (`parseMatchesPage`: digits, safe integer 1..100000, page 1 omitted; changing filters, tab or page size resets it). List rows with one shared provenance source show a single "All from X" chip. Tests: `admin-catalog-prices.test.tsx`, `admin-catalog-tidy.test.tsx`.
- **Actions:** every edit/archive/merge/decision is its own request with an Undo toast (server `DELETE /decisions/{id}`). Archive and merge stay reversible after the toast closes: the family detail returns `archive_decision_id` / `merge_decision_id`, shown as the Unarchive / Undo merge banners, and `merged_variants` rows offer Undo merge. Confirmations use the Dialog-based `ConfirmDialog` (never `window.confirm`). A global one-mutation-at-a-time guard (`useIsMutating`) disables actions and toasts "busy" if a second is attempted. Errors map to fixed safe messages (403/422/other); raw server text is never shown.
- **Catalog data panel (2026-12-24):** collapsible "Catalog data" card above the tabs (`catalog-data-panel`, `catalog-data-counts`, `catalog-run-actions`, `catalog-run-status`), Super Admin only (the page already renders nothing otherwise, so lower roles never request `GET admin/catalog/data`). Shows counts and each action's last run (dd/MM/yyyy HH:mm, Succeeded/Failed/Abandoned badge, fixed message, "N stores could not be read" for `stores_failed`). A `ConfirmDialog` names what each action does before any run. `useCatalogRunner` (`web/lib/hooks/use-catalog-runner.ts`) owns the loop: `POST admin/catalog/runs {action}` (or resume the `active_run` that `data()` reports, once on load), then `POST runs/{id}/step` one at a time until `succeeded|failed|abandoned`, stops on unmount, one run per browser (a busy ref drops a second `start`), and invalidates `["admin-catalog"]` when the run finishes. `data()` polls every 3 s only while the runner is running. When a step returns the same status, processed and summary as before (the server's per-run lock was taken by another window or an earlier step), the loop waits 2500 ms (cancelled on unmount) before the next step and pauses after 5 consecutive unchanged responses with "Another window is running this. Press Continue to check again.". A 404 on step shows "This run no longer exists. Start it again." and Continue starts fresh; 403 and 422 without an `error_code` are terminal with a fixed message and no Continue. The rebuild warning also shows when the last rebuild failed. A request error keeps the run resumable: no response shows "Connection lost. Press Continue to resume.", any other error shows a generic fixed sentence; Continue steps the same run id (or re-posts start if no run was created). A 422 gate refusal (`refresh_disabled`, `imports_disabled`) shows its fixed message. Every message comes from `web/lib/catalog-run-messages.ts` keyed by `error_code` (unknown code gives a generic fixed sentence); server text is never rendered. `refresh_enabled` false hides Refresh/Reconcile/Rebuild and `imports_enabled` false hides both imports, each with one fixed sentence. While a rebuild runs, or the last rebuild was abandoned, the warning "Matches are being rebuilt. Counts below may be incomplete." shows. The empty list with no filters and `counts.families === 0` shows the empty-catalog card whose button opens the panel. Tests: `web/__tests__/admin-catalog-data-panel.test.tsx`.
- **Differences vs blanks (2026-12-24):** rows carry `differing_fields` (real conflicts only) and `missing_fields` (blank on one side). `difference-notes.tsx` shows "Different: <fields>" only for real conflicts and a muted "No strength, form recorded" line for blanks, on Possible matches rows and detail store rows; a store row is never labelled "differs in" for blanks. Test: `admin-catalog-differences.test.tsx`.
- **Bulk review decisions (2026-12-24):** Possible matches rows have a labelled checkbox plus a "Select page" header checkbox (Super Admin only; hidden for lower roles). Selection is keyed to `page:perPage` so it clears on page or size change, unmounts with the tab, and clears after a successful apply; it is limited to the loaded page (max 50), with no "ignore all" or cross-page control. `bulk-selection-bar.tsx` (sticky, `role=region` "Bulk actions", `aria-live=polite` count) offers "Confirm selected matches", "Keep as separate product" (sends `keep_separate`; `new_product` is the same server operation), "Ignore selected" and "Clear selection", each behind a `ConfirmDialog` that states the count. `use-catalog-bulk.ts` posts `POST admin/catalog/decisions/bulk {action, items}` (no `variant_id`), shows "Applied N" ("Nothing was applied" when 0) with a description "N skipped (reasons in plain words)" and an Undo action (`DELETE admin/catalog/decisions/batches/{batch_id}`) only when `batch_id` is non-null; same one-mutation-at-a-time guard and busy refusal as the other Undo toasts, plus a ref so a double click posts once. Every error code (`duplicate_items`, `unknown_observation`, `unknown_variant`, `invalid_item_count`, `batch_already_reverted`, 404) and skip reason (`already_grouped`, `already_ignored`, `already_separate`, `not_possible`, `no_candidate`, `ambiguous_candidates`) maps to fixed text in `web/lib/catalog-bulk-messages.ts`; server `message` is never rendered. Test: `admin-catalog-bulk.test.tsx`.
- **Shared UI change:** `web/components/ui/confirm-dialog.tsx` was restyled to the house dialog style for this page, which changes every confirm dialog in `web/`.
- **Recent decisions tab (2026-12-24):** third tab `?tab=decisions` (`recent-decisions.tsx`, `decision-entry.tsx`, `use-decision-undo.ts`, copy in `lib/catalog-decision-copy.ts`, `useAdminCatalogRecentDecisions` reading `GET /decisions/recent`). Paging uses `dpage` (sanitised by `parseDecisionsPage` like `mpage`, dropped for tab changes) and the shared `per_page` selector (the request always sends `page` and `per_page`). Rows show a plain-words action phrase ("Ignored 2 store products", "Kept 3 store products as separate products", "Confirmed 5 matches"), up to 3 server labels plus "+N more", actor and `dd/MM/yyyy HH:mm` via `formatDateSafe`, and an Active / Undone / Partly undone badge; reverted entries are greyed with no Undo. Undo (Super Admin only, hidden otherwise) opens `ConfirmDialog`, then calls `DELETE decisions/batches/{batch_id}` for batches and `DELETE decisions/{id}` for singles through a ref-guarded one-at-a-time mutation that also refuses while any catalog mutation is in flight; success toasts "Undone" and invalidates every `admin-catalog` query. Errors are fixed text, never server text: 404 "This change no longer exists.", 422 `batch_already_reverted` "Already undone.", any other 422 "This change can't be undone yet. Undo the newer related change first.", else the generic retry message. Empty state "No decisions yet."; load failure uses `CatalogError`. Possible-matches toasts are unchanged. No guide or tip (Super Admin only).
- **Export (2026-12-24, DEC-057):** an "Export" button at the end of the Catalog tab filter bar (`export-dialog.tsx` `CatalogExportButton`, hidden unless `checkIsSuperAdmin`) opens a house-style dialog: Format radio (CSV default, XLSX), "Include price statistics" and "Include store names" checkboxes, both unchecked every time it opens (nothing is remembered, no localStorage), the warning "Prices and store names are your clients' commercial data. Don't share this file outside DumosRx." while either is ticked, "Exports the products matching your current filters: <summary>" (`describeCatalogFilters`) and "About N products, one row per pack size" from the list total. Logic lives in `use-catalog-export.ts` (one export at a time via an `AbortController` ref; Cancel or closing the dialog aborts), `lib/catalog-export.ts` (body, file name, fixed error text, CSV download, JSON paging) and `lib/catalog-xlsx.ts`. Both formats are assembled in the browser from the audited paged feed (the server's streamed `format=csv` is only the scripted/API path): `fetchCatalogExportRows` pages `format=json` 500 at a time through `webApiClient.request` (the token stays in the Authorization header, never a URL), one request in flight, sending only `{format, limit, after, export_id}` after the first page, and shows "Fetched N of about M rows" with a progress bar; any failed page aborts the export with the fixed message and saves nothing, and only reaching `next_after: null` produces a file, so a truncated export can never look successful. The dialog says "CSV is built in your browser like XLSX; keep the tab open until it finishes." CSV is written by `lib/catalog-csv.ts` (UTF-8 BOM, RFC 4180: text fields quoted with doubled quotes, CRLF line ends, numeric columns as bare numbers with prices to 2 decimals). XLSX builds the workbook with `exceljs` (`^4.4.0`, same as `client/`, loaded with `await import("exceljs")` only when an XLSX export runs): one sheet "Catalog", bold frozen header, autofilter, set widths, price columns as numbers with `0.00`, counts as numbers, text through `neutralizeCell` (both writers share `catalogExportCell` in `lib/catalog-export.ts`). Files are saved with `saveBlob` (`lib/admin-metrics-export.ts`). **Memory ceiling:** both formats hold all rows in browser memory. Measured in Node with 19 columns: CSV 10k rows 3.3 MB in 40 ms, 50k rows 16.5 MB (~40 MB heap) in 0.2 s; XLSX 10k rows ~110 MB heap in 0.9 s, 50k rows ~870 MB heap (1.3 GB RSS) in 3 s. So CSV is comfortable well past 50k rows, while XLSX should stay around 20k rows; when XLSX is chosen and the list total is above 20,000 products (`XLSX_COMFORT_ROWS`) the dialog says "More than 20,000 products match, so the file has at least that many rows..." and suggests CSV (the total counts families, a lower bound on rows, and the dialog words it that way). `saveBlob` revokes the object URL in a `setTimeout(..., 0)` after the click so the download is not cut off. File names are `dumosrx-catalog-YYYY-MM-DD-HHmm.{csv,xlsx}` in UTC (`catalogExportFileName`, same stamp as the server). Errors map by status only (403, 422, 429, other) to fixed text; server text never renders. Success shows the toast "Export ready". `neutralizeCell` in `lib/utils.ts` is the one injection rule (a cell whose first character after any whitespace, line feed or BOM is `=`, `+`, `-`, `@`, tab or CR gets a leading `'`), and `escapeCsvCell` now uses it, so every web CSV export also neutralises tab and CR. Tests: `admin-catalog-export.test.tsx` (dialog, CSV and XLSX from pages, failed page saves nothing, XLSX read back with exceljs, cancel, errors, gating), `admin-catalog-export-csv.test.ts` (writer round-trip with hostile, quoted, multi-line and ₦ values, BOM, 2,500 rows over five pages), `admin-catalog-export-lib.test.ts`.
- **Known gaps:** a single-decision revert 422 carries no machine code, so an already-undone single entry from a stale list shows the stacked-merge message until the list refetches (the list is invalidated on every undo failure); category and form option lists in the edit dialog are hard-coded (`web/lib/catalog-edit.ts`, KNOWN_BUGS A-488); the Select path of the edit dialog is untested; browser verification pending (ACT-019).

## Admin Stores list (Phase 5, 2026-12-24)

`/admin/stores` follows the redesign in `refs/UI-UX-focused-redesigns/DumosRx-stores-and-users/` (desktop and phone `01`). Server half: `laravel-server/AGENTS.md` "Server-side sort and filter".

- **URL state** (`lib/admin/store-list-filters.ts`, pure; `hooks/use-store-list-filters.ts`, same shape as the catalog's `use-catalog-filters`): `tab` (all default|need_you|trial|test|archived), `search` (trimmed, max 100; the header's `?search=` deep link still lands here), `status` (sync_failing|offline|setting_up|quiet|selling|suspended, sent to the server as `operating_status`), `plan` (starter|pro|enterprise), `manager` (a user id or `none`), `sort` (needs_you default|created_at|name; name is sent with `direction=asc`, Newest with `desc`), `page`. Unknown values fall back to defaults and defaults are left out of the URL. Every filter, tab or sort change resets the page, and a `page` past `meta.last_page` is moved back to the last page once the real response arrives. Search is debounced 300 ms.
- **Data:** `useAdminStores(filters)` (`lib/api/admin-hooks-stores.ts`) builds its query with `storeListApiQuery`. The tab and sort are only sent when given, so the Activity store picker (`useAdminStores({ search })`) keeps the server's old no-tab behaviour (test stores included).
- **Header and tabs** (`components/admin/stores/list/`): `store-list-header.tsx` ("Stores", "N stores with M owners. Test stores are left out of every total." on the All tab, from `meta.tab_counts.all` (else `meta.total`) and `meta.owner_count`; on the other tabs, and from an older server without `owner_count`, it reads "N stores. …" with N still the All count, because `owner_count` covers the current tab only), Export (super admin) and Register store (`create_accounts`), hidden, never disabled. `store-list-tabs.tsx` is Radix Tabs with counts from `meta.tab_counts`; each trigger's accessible name carries the count ("Need you, 3"); without `tab_counts` the tabs show no count. The list surface is the children of the active tab's `TabsContent`; every tab has a force-mounted panel (empty and `hidden` unless active) so each trigger's `aria-controls` resolves, and `activationMode="manual"` means arrow keys move focus and Enter or Space switches (each switch is a navigation and a fetch).
- **Toolbar** (`store-list-toolbar.tsx`, selects in `store-list-selects.tsx`): search ("Store, town, owner, phone or device ID"), Status (counts from `meta.status_counts`, including `suspended`), Plan, Looked after by (super admin only, because `GET admin/account-managers` is `role:super_admin`; options Anyone, Nobody, then the candidates), and Sort (Needs you first, Newest, Name; no money sort, since amounts in different currencies cannot be compared). A polite live region announces "N stores found".
- **Table** (`store-list-table.tsx`, cells in `store-list-cells.tsx`, `store-status-chip.tsx`, pure line helpers in `lib/admin/store-row-format.ts`): Store (name link plus town), Owner (name plus `owner_phone`, which the server fills from the owner's phone, else the store's), Status chip, Sales, 30 days (amount plus sales count), Stock at cost (amount plus products), Last sync, Plan, and the row menu (see "Store actions live in one hook"). The id, device id and email left the row; the search still matches them. The store name is a real link: a plain click navigates in-app, while a Cmd, Ctrl, Shift or Alt click is left to the browser (new tab or window). Between `md` and `xl` the Owner and Last sync columns fold under Store and Status (CSS only, `hidden xl:table-cell` plus `xl:hidden` copies).
  - **Chips:** Sync failing (rose, AlertTriangle), Quiet (amber, Clock), Selling (emerald, Check), Offline (slate, CloudOff), Setting up (indigo, Plus), Suspended (rose, Ban; from `stores.status`, so it wins over the computed key), and "Not checked yet" (slate) when `operating_status` is null. Icons are `aria-hidden`; the words carry the meaning.
  - **Last sync:** "Just now", "N min ago" within the hour, then "HH:mm today", "Yesterday HH:mm", then `dd/MM/yyyy HH:mm` (all through `formatDateSafe`; `web/` has no 12-hour preference, so times are 24-hour like the rest of the admin); "Never" without a contact. The time carries a 1000 ms Radix tooltip "Last in touch dd/MM/yyyy HH:mm" (`SyncTime`, focusable, so keyboard users get it too); the phone card reads "Synced 09:12 today". The reason line: "N changes stuck" (rose) on Sync failing, "No sales since {weekday}" within 6 days (else the date, or "No sales yet") on Quiet, "Offline for N hours" (N days from 48 hours) on Offline.
  - **Plan:** the `subscription` name ("Pro", "Pro trial"), then "N days overdue" or "Due today" (rose) from `overdue_days`, "Ends dd/MM/yyyy" for a trial (amber within 3 days), else "Paid to dd/MM/yyyy". Past its end date the line reads "Ended dd/MM/yyyy" (rose), worked out in the browser from `ends_at`, because the plan columns come from the status snapshot and can be about 2h stale; a trial is never "overdue" (nothing was owed), so a lapsed trial also reads "Ended …", and the phone card prefixes trial lines with "Trial" ("Trial ends …", "Trial ended …") (owner ruling O1: DD/MM/YYYY, not "17 Jan"; no "Renews" line, O10). An older server without `subscription` shows the `plan` string alone.
  - **Money** renders only for super_admin; the columns are hidden otherwise. "None yet" when the 30-day sales count is 0, "Not known yet" when the snapshot has no figure. The figures are server-formatted in each store's own currency.
  - **Totals row:** a `<tfoot>` row headed "Total for N stores" (`meta.totals.store_count`) with one line per currency through `formatStoreMoney`, never added together. Hidden on the Test stores and Archived tabs (O8), when the server sends no `totals`, when the list is empty, and while the rows on screen are the previous request's placeholder (`isPlaceholderData`), so leaving the Test tab never flashes its zero totals. The money and totals guards are also enforced client-side for non-super admins, tested with a server that sends them anyway.
- **Phone (below `md`, CSS-switched, no JS media query):** the header buttons become 44px icon-only buttons labelled "Export" and "Register store" and the subtitle hides below `sm`; the tabs scroll sideways. The desktop selects and Sort hide and a "Filters" button (`store-list-filter-sheet.tsx`, accessible name "Filters, N on" when filters are set) opens a bottom `Sheet` "Filter stores" with the same selects plus Sort, held as a draft and applied by "Show stores", which closes the sheet. A totals block (`StoreListPhoneTotals`, a region named "Total for N stores", same hiding rules as the table footer) sits above the cards. `store-list-cards.tsx` renders a `ul` "Stores" of cards: name link with the actions sheet (`StoreRowSheet`, 44px trigger), "town · owner", the status chip with "Synced {when}" (same tooltip), then "{amount} in 30 days" (super_admin only; "No sales yet" for none) and the plan line ("Trial ends dd/MM/yyyy" for trials), from the same `store-row-format` helpers as the table. The empty state (`StoreListEmpty`) is shared by both layouts.
- **Export CSV** gained Store status, Town, Phone, Sales, 30 days and Stock at cost after the old columns, blank when the server sent none.
- **Errors:** a failed load shows the fixed "The stores could not be loaded." with Retry; server text is never rendered. No match shows "No stores match these filters".
- **Tests:** `admin-store-list-filters.test.ts`, `admin-stores-list-toolbar.test.tsx`, `admin-store-row-format.test.ts`, `admin-stores-list-table.test.tsx`, `admin-stores-list-phone.test.tsx`, plus the updated `admin-store-table-revenue-gating`, `admin-store-fleet-navigation`, `admin-action-permission-gating` and `admin-list-export` (helpers in `__tests__/helpers/admin-stores.tsx`: real auth store and QueryClient, network mocked at `webApiClient.request`).
- **Not yet:** the store page's Details tab, which will take Archive and Delete. Browser check owed (ACT-040; ACT-037 is the Sync badge check and does not cover this page).

### Admin store hooks (`lib/api/admin-hooks-stores.ts`)

Moved here from inline comments on 2026-12-25.

- `useAdminSummary` is timed: the admin header's "Cloud API: Nms" badge needs a real round trip, and this is the one request every admin page makes (it refetches as it goes stale, `staleTime` 5 minutes), so it doubles as the ping instead of a dedicated health poll (`useAdminStore.setLatency`).
- `useMyRegisteredStores` is the scoped list `platform_admin`/`agent` get on "My Stores": the stores whose owner they registered (`GET admin/stores/registered-by-me`).
- `useAdminStoreDetail` backs the Store Details page and carries far more than a list row; the staff list is a separate call (`useStoreStaff`) so the owner profile dialog can reuse it.
- `useAdminStoreBillingHistory` is the admin-scoped twin of the owner's `subscription/billing-history`, which only serves the signed-in user (`AdminController::billingHistory`, `AdminService::getBillingHistoryForStore`).
- `useAdminHealth` polls every 30 s; `useAdminErrors` every minute, because Sentry issue counts don't need 30 s freshness.

## Storefront tile icons (2026-11-16)

`categoryIcon(category, productName)` in `web/lib/storefront-categories.ts` mirrors
the POS matcher in `client/lib/constants/product-icons.ts`: the category picks the
icon and a family (health, beauty, food), and the product name may refine it only
through that family's rules. An unrecognised category stays a neutral box and the
name is not used to guess. Categories were extended from the production list of
2026-11-16.
