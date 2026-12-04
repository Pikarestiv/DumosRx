# Runtime Storefront Shell and Wildcard Subdomains (Design)

Status: DEFERRED until DumosRx moves to a VPS (DEC-008). Not approved, the runtime shell is not implemented. Only the wildcard subdomain part shipped, as an Apache rewrite onto the existing static export (`web/public/.htaccess`); rebuild frequency is handled by the debounce (ACT-005), not by this design. If this is ever revived: the shipped reserved list is `App\Support\ReservedStoreSlugs`, not the list in section 4, and section 4's head rewriting must keep the A-447 rules (store logo icon with a neutral fallback, absolute titles). Date: 2026-12-03.

## 1. Goal and constraints

One static frontend deployment serves every store. A new store, product, price, image or storefront setting becomes visible without a GitHub Actions build. Stores are reachable at `dumosrx.com/s/{slug}` (kept) and `{slug}.dumosrx.com` (new).

Hard constraints: Namecheap shared hosting, Apache plus PHP only, no persistent Node process, no SSR/ISR, `output: "export"` stays.

## 2. Current state (verified in the repo)

- 11 `web/app/s/[store_slug]/**/page.tsx` files plus `layout.tsx` fetch `getStorefrontData()` at build time and call `generateStaticParams()` from `web/lib/api/storefront-slugs.ts`. One `out/s/<slug>/` directory per store.
- `web/components/storefront/` has 39 components; only `store-about-section`, `store-locations-section`, `store-faq-section`, `store-contact-block`, `store-logo`, `store-section-heading` are not `"use client"`. Checkout, cart, tracking and product lists already fetch at runtime.
- `layout.tsx` computes theme, preset, fonts, accent and locale on the server.
- Rebuilds: `RebuildStorefrontIfDirty` (every 15 min, plus a daily run at 03:00 Africa/Lagos) dispatches `storefront-changed`, which runs `deploy-web.yml`. `Product::markStorefrontsDirty` sets the dirty flags.
- `config/storefront_entitlements.php`: `rebuild_mode` is `scheduled` for free, starter and pro, `on_demand` for enterprise. Enterprise owners also get a "publish now" action (`StorefrontOwnerRebuildController`, 3 per hour). `custom_domain` is an enterprise entitlement.
- `StorefrontController` sets no cache headers and uses no `Cache::remember`. Rate limit `storefront-read` is 120/min/IP. `CACHE_STORE=database` in `.env.example`.
- `config/cors.php` has `supports_credentials => true` and an exact origin list. `checkout-form.tsx` and `order-confirmation.tsx` use `apiClient` (`withCredentials: true`).
- No reserved-slug blocklist was found (`AdminStoreStorefrontController` only slugifies, checks length, uniqueness and the 6-month cooldown).
- There is no product detail page today (routes: home, catalog, order, track, checkout, faq, about, locations, prescription, branch variants). Product-level Open Graph is therefore out of scope until one exists.

## 3. Static SPA fallback: proof of concept result

Built a throwaway app (`output: "export"`, `trailingSlash: true`) with one route `app/s/[[...path]]`, `generateStaticParams` returning `[{ path: [] }]`, and a client shell that reads `usePathname()`. Served with a Node server emulating the planned Apache rule, driven with Playwright Chromium.

Generated files: `out/s/index.html`, `out/s/index.txt`, `out/s/__next._tree.txt`, `out/s/__next._full.txt`, `out/s/__next.s.$oc$path.__PAGE__.txt`.

| Scenario | Result |
|---|---|
| Hard load `/s/koscent/catalog/` | shell served, hydrates, handlers work |
| `<Link>` to `/s/koscent/` | client navigation, correct pathname |
| Browser back | returns to `/s/koscent/catalog/` |
| Hard reload | works |
| Unknown deep path `/s/koscent/nope/deep/er/` | shell served; app must render its own 404 state |

Findings that shape the design:
1. Next fetches `<url>/__next._tree.txt?_rsc=...` and `<url>/index.txt?_rsc=...` for client navigation. The rewrite must map those to `out/s/__next._tree.txt` and `out/s/index.txt` (the PoC did). Without it Next falls back to a hard navigation, which still works but is slower.
2. Rendering anything derived from `usePathname()` during the first render produced React error #418 (hydration mismatch), because the prerendered path is `/s` and the browser's differs. The shell must render nothing location-dependent until after mount.
3. The domain was `localhost`, not a subdomain. Host-based slug resolution (section 4.2) is not yet exercised and needs a hosts-file or real-subdomain test.
4. Not tested: the real storefront components, the placeholder's effect on `generateMetadata`, service worker interplay, and real Apache `mod_rewrite` (only an emulation).

If this proves unreliable for the real app, the fallback is to keep one HTML file per route shape (`/s/_/catalog/index.html`, and so on) and rewrite to the matching shape instead of a single file. The PoC suggests that is not needed.

## 4. Design

### 4.1 Routes
Replace `app/s/[store_slug]/**` with `app/s/[[...path]]/page.tsx` (one placeholder param) and a client `StorefrontApp` that:
- parses `{slug, branch, page}` from `window.location` (a pure function, unit-tested; the existing `parseStorefrontScope` and `storefront-scope.ts` are the starting point);
- renders the matching page component;
- renders a client 404 view when the API answers 404 or 403.

`app/store/[store_slug]/[[...rest]]` (legacy redirect) gets the same treatment: one placeholder, redirect in the browser.

### 4.2 Resolving the store
- Host `{label}.dumosrx.com` where `label` is not reserved: slug = label.
- Host `dumosrx.com` / `www`: slug from `/s/{slug}`.
- Any other host (enterprise `custom_domain`): call a new `GET /storefront-by-host?host=` endpoint. Not needed for phase 1; the design must not hard-code `split('.')[0]`.

### 4.3 Data
A client provider calls `getStorefrontData` once (TanStack Query, `staleTime` 60 s). It supplies theme CSS, fonts, accent, locale, branches and the products list to the existing components. The six server components become client components. `storefrontPresetCss`, `storefrontFontFaceCss` and the `<style>` block move into the provider. Product pagination already exists via `getStorefrontProducts`.

### 4.4 Apache (`web/public/.htaccess`, deployed to `/dumosrx.com/`)
Rules, in order:
1. Existing files and directories are served as-is (static assets, `_next/`, `store-fonts/`, `images/`, the rest of the marketing site).
2. `{label}.dumosrx.com` (label not in `www|app|api|admin|care|dev|…`) maps to the storefront shell, with the RSC `.txt` rewrites from section 3.
3. `/s/*` maps to the shell the same way.
4. If a PHP metadata layer exists, steps 2 and 3 go to `storefront.php` instead and `storefront.php` reads the shell file (section 4.5).

Cautions: the wildcard document root must be `/home/dumomvte/dumosrx.com`; the existing `.htaccess` on the server must be inspected first, because the FTP sync deletes any server file that is not in `web/out/` (only `.git*`, `node_modules` and `_none` are excluded). Confirm `public/.htaccess` is emitted to `web/out/.htaccess` and that FTP-Deploy uploads dotfiles (not yet verified).

### 4.5 Link previews and SEO (PHP metadata injector)
`web/public/storefront.php`:
1. Resolve the slug from `HTTP_HOST` or the request path; reject anything not matching `^[a-z0-9-]{1,100}$`.
2. Read `storage` cache (a file under a writable directory, 5 min TTL, one file per slug). On miss, `GET https://api.dumosrx.com/api/v1/storefront/{slug}` with a short timeout; on API failure, serve stale cache if present, else the plain shell with a 503 for crawlers.
3. Read `index.html` of the shell, replace `<title>`, `<meta name=description>`, `og:title`, `og:description`, `og:image`, `og:url`, `twitter:card`, and `<link rel=canonical>`.
4. Status: 200 for a published store; 404 for an unknown or unpublished store (the shell then shows its 404 view).
5. Escape every injected value with `htmlspecialchars(..., ENT_QUOTES)`.

This gives correct store-level previews. It does not give search engines server-rendered product listings; Google can render the JS shell, and a structured-data `<script type="application/ld+json">` for the store can be injected the same way. Product-level previews need a product page first.

Testing real WhatsApp previews: deploy to a real subdomain, share the URL in a WhatsApp chat, and also run the Facebook Sharing Debugger and `curl -A WhatsApp/2 <url>` to inspect raw HTML. WhatsApp caches previews aggressively, so test each change with a fresh `?v=` query.

### 4.6 Laravel API caching
- Add `Cache-Control: public, max-age=60, s-maxage=60` plus an `ETag` to `GET /storefront/{slug}`, `/storefront/{slug}/products`, `/storefront/{slug}/services`, `/storefront-slugs`. Do not add it to `trackOrder`, checkout, prescription upload or anything authenticated.
- `Cache::remember` the presenter output per `(slug, branch)`. Switch the cache store from `database` to `file` (or Redis if available) for these keys; a database cache store adds a query to every read, which defeats the purpose on shared hosting.
- Invalidation: extend `Product::markStorefrontsDirty` and the storefront settings, theme and branch writers to `Cache::forget` the affected keys (or bump a per-store version key).
- CORS: the API must send `Vary: Origin` (Laravel's CORS middleware does for allowed origins) so a shared cache does not serve one origin's CORS headers to another. Public GETs should be credential-free and may use `Access-Control-Allow-Origin` echoing for any `*.dumosrx.com`; checkout keeps credentials, so it needs the explicit origin pattern `#^https://[a-z0-9-]+\.dumosrx\.com$#`.
- Rate limit: 120/min/IP is per IP and counts every request; with HTTP and browser caching the real request rate falls, but NAT-shared shop networks could still trip it. Re-check after launch.

### 4.7 Rebuild modes (unresolved commercial question)
Today: free, starter and pro get a daily 03:00 Lagos publish; enterprise gets 15-minute debounced publishing and a "publish now" button. The intent is not documented in the repo, so I cannot say whether it is a deliberate paid differentiator or a way of limiting build cost.

Proposed mapping (needs a product decision before anything is removed):
- `on_demand`: cache TTL 60 s and immediate bust on write. "Publish now" becomes a cache bust.
- `scheduled`: a per-store "published version" key that is bumped at 03:00 Lagos by the existing scheduled command; public responses are cached under that version, so edits appear next morning as today.

The alternative is to give everyone immediate updates and drop the differentiator.

### 4.8 Migration
- Keep `/s/{slug}` working (the rewrite covers it).
- Cart: `localStorage` is per origin, so subdomain carts start empty. Do not redirect `/s/` to the subdomain until a cart hand-off or an accepted loss is decided.
- Canonical URLs: pick one canonical per store (subdomain once stable) and inject it via `storefront.php`; until then keep `/s/`.
- Host-aware links: `storefront-scope.ts` builds absolute `/s/${slug}` paths; on a subdomain they should be relative to the root.
- Reserved slugs: add a blocklist (`www, app, api, admin, care, dev, mail, ftp, cpanel, webmail, status, docs, blog, …`) in `AdminStoreStorefrontController` and wherever slugs are generated or edited, plus a test and a data check for existing stores.
- Keep `RebuildStorefrontIfDirty`, `deploy-web.yml` slug generation and `verify-storefront-output.mjs` until the new path has run in production without incident.

## 5. Scope

Add: `web/app/s/[[...path]]/page.tsx`, `StorefrontApp`, storefront data provider, host/path parser, `web/public/.htaccess`, `web/public/storefront.php`, reserved-slug list, `GET /storefront-by-host` (later).

Modify: `web/app/s/[store_slug]/layout.tsx` (its logic moves into the provider), the six server components, `web/lib/storefront-metadata.ts`, `web/lib/storefront-scope.ts`, `laravel-server/config/cors.php`, `StorefrontController`, `Product::markStorefrontsDirty` and the other storefront writers, `AdminStoreStorefrontController`, `web/lib/guides/` and `client/lib/constants/did-you-know-tips-catalog.ts` (URL wording).

Eventually remove: `web/lib/api/storefront-slugs.ts`, `web/scripts/verify-storefront-output.mjs`, the `_none` placeholder, `RebuildStorefrontIfDirty`, `StorefrontRebuildDispatcher`, `StorefrontRebuildController`, the rebuild schedule in `routes/console.php`, the `storefront-changed` trigger in `deploy-web.yml`, `rebuild_mode` handling.

Tests: parser unit tests (slug, branch, page, reserved hosts, odd paths); Playwright matrix from section 3 against the real shell with a mocked API; PHP injector tests (escaping, unknown store, stale cache, API failure); Laravel feature tests for cache headers, invalidation after product, price and settings changes, no caching on checkout, CORS pattern, reserved slugs.

## 6. Risks and rollback

- Apache rewrite and `.htaccess` mistakes can break the main site: test on a staging subdomain first, keep a copy of the current server `.htaccess`, and roll back by removing the added rules.
- Shell failures or a wrong slug parse: keep the per-store static pages deployed in parallel; the rewrite falls through to a real file when one exists, so rollback is removing the shell rule.
- API load: measure after enabling; the cache headers and server cache are prerequisites, not follow-ups.
- Enterprise expectations: the publish-now button changes meaning; the mapping in 4.7 needs sign-off.
- SSL: confirm the AutoSSL certificate covers `*.dumosrx.com` before announcing subdomains; fallback is Cloudflare with an Origin CA certificate.

## 7. Open questions

1. Is the daily versus immediate publish difference a deliberate plan differentiator?
2. Should `/s/{slug}` eventually redirect to the subdomain, and how is the cart handled?
3. Is a product detail page planned (it decides whether product-level previews matter)?
4. Does the server already have a hand-managed `/dumosrx.com/.htaccess`?
