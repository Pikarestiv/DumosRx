# Storefront size-group cards (Design)

Status: approved by the owner and built 2026-12-26 (branch `feat/storefront-size-group-cards`). This is the storefront half of the restaurant spec's Phase 2 size-group picker (`2026-12-05-restaurant-menu-items-design.md`, sections 6.5 and 7).

## 1. Intent

A restaurant sells each size as its own product row (Chilli Mixed Pizza, Mini, Medium and Large), linked by `products.variant_group`. Phase 1A showed one storefront card per size, so a menu of ten pizzas in three sizes read as thirty cards, and the inventory guide already promised one dish with a size choice. This change shows one card per dish.

## 2. Goals and non-goals

Goals:
- One card per size group in the online menu (catalog page), with the group name, the first size photo, a "from" price, size chips and a "+" button.
- A dish is never split across catalog pages, search matches the group name or any size, and category counts count dishes.
- Cart lines, product ids and checkout are unchanged: each size is still its own line ("Chilli Mixed Pizza – Large").

Non-goals:
- The POS size picker (still Phase 2 work).
- Featured products on the home page were left out at first and followed on 2026-12-28 (section 8).
- Any change to sync, the till, stock, checkout or `LicenseGuard`.

## 3. Approaches considered

1. **Chips only.** Choosing a chip and tapping "+" is the only way to order. Fast for a dish without extras, but a dish with add-ons needs a second step anyway, and a shopper who taps "+" first gets nothing.
2. **Tap to open a picker.** The card shows the dish and "from" price; every add goes through a dialog with sizes and extras. Consistent, but adds a dialog to every order, even for a plain drink in two sizes.
3. **Hybrid (chosen).** Chips on the card for the quick path; the picker for everything else:
   - chip chosen, then "+": a size with no add-ons goes straight to the cart; a size with add-ons opens the existing `AddonPickerDialog` for that size, so only extras are chosen;
   - "+" with no chip, or a tap on the card: the picker opens with the sizes (and prices) as a required choice, nothing preselected, followed by the chosen size's add-ons.

## 4. Decision

The hybrid. `AddonPickerDialog` gains an optional `sizes` prop instead of a parallel dialog. Sold-out, unavailable or price-on-request sizes are disabled chips and disabled picker options; the card reads Sold out only when every size is.

Review fixes (2026-12-26, branch `fix/storefront-size-group-review-fixes`):
- A price-on-request size is not sold out: its chip is not struck through and says "Price on request" to screen readers, the picker option shows "Price on request" instead of a price, and the "from" price ignores it. When no size can be ordered but one is price on request, the card reads "Price on request" with the same Ask (WhatsApp, else Call) link as a single product card.
- A chosen size that becomes unorderable on a live refresh is dropped, so "+" opens the picker instead of adding it.
- The chosen size shows its stock hint ("Only 3 left"); nothing shows before a choice. Sold-out wording follows the store type, as on a single product card (Sold out for restaurants, Out of stock or Unavailable otherwise).
- The dish title is the card's keyboard control for the picker; the picker's size radios follow the radiogroup keyboard pattern (arrows, Home, End, one tab stop), and its title and description fit a size choice without extras.

Grouping is done on the server, not only in the browser, because the catalog is paged at 50 (48 from the web): grouping one page in the browser would split a dish whose sizes straddle a page boundary and would make totals and category counts count sizes.

## 5. API shape

`GET /storefront/{slug}/products?group=sizes`:
- One item per dish. An ungrouped product (`variant_group` NULL) is its usual payload, with `variant_group: null` and no `sizes` key. A group is the cheapest size's payload plus `sizes`: every listed size of the group, ordered by price, then size label, then name.
- `meta.total`, `per_page` and `last_page` count dishes; a group is atomic per page.
- Search and category filters choose dishes (a match on any one size brings the whole dish); the dish then carries all its listed sizes.
- `categories[].count` counts dishes.
- In-stock first means any size in stock, then the dish name.

Implementation: `StorefrontSizeGroupCatalog` (server), `SizeGroupCard` and `AddonPickerDialog` (web). Details are in the "Storefront size-group cards" sections of `laravel-server/AGENTS.md` and `web/AGENTS.md`.

## 6. Constraints and compatibility

- The new shape is opt-in (`?group=sizes`). Without it the response is unchanged apart from the additive `variant_group` field, so older cached web bundles keep their flat list (AGENTS.md section 11). The flag can never retire, as old bundles never send it, but it costs nothing.
- `ids=` requests (cart repricing, live featured refresh) always return flat rows, even with the flag, because those callers key by product id.
- A new web bundle against a server without the flag gets the flat list and renders per-size cards, as before. The same holds for the home page (section 8).
- NULL `variant_group` is grouped by product id, so ungrouped products never merge, even with the same name. `variant_group` is stored trimmed and lower-cased (`ProductBehaviourGuard`), so the card title goes through `toDisplayTitle()`.
- Every listed size counts as a size of its dish even when it sits in a different category from the others: a category filter that matches one size returns the whole dish with all its sizes, and the dish counts once in each category that holds one of its sizes.
- Sizes are assigned to their dish by the database's own comparison (MySQL `utf8mb4_unicode_ci` treats `crème` and `creme` as one group), so no size can drop off a card whose group the `GROUP BY` merged.

## 7. Not verified

Nothing was checked in a real browser; the behaviour is covered by Laravel feature tests (SQLite in memory) and web component tests. The grouped SQL was written to run on MySQL (`ONLY_FULL_GROUP_BY`) but was only run on SQLite. The accent merge and the size-to-dish key were checked on local MySQL with literal rows only (no tables); SQLite's binary collation cannot reproduce the merge. jsdom has no layout, so the stretched title target over the image and the 4:3 tiles are checked by class only.

## 8. Home page products (2026-12-28, branch `feat/storefront-featured-size-groups`)

The home page's product grid (`FeaturedProducts`, fed by the landing endpoint `GET /storefront/{slug}`) now shows one `SizeGroupCard` per dish too, with the same chips, picker, sold-out, price-on-request and add-on behaviour; ungrouped products keep `ProductCard`.

- **Server, opt-in.** `GET /storefront/{slug}?group=sizes` returns `products` by dish (`StorefrontCatalogService::getLandingDishes()`, through `StorefrontSizeGroupCatalog::top()`, which shares the dish query and size hydration with `paginate()`), and `product_count` by dish (`listedProductCount()`, `DISH_COUNT_SQL`, the same count the shop's `meta.total` gives). The landing list was capped at 50 products, so a cap applied to sizes could have shown a dish with only some of its sizes; the cap now applies to dishes (`LIMIT` on the grouped query), and each dish then carries every listed size of its group at that branch, so a dish is atomic and counts once.
- **Ranking.** A dish is in stock first when any size is, then ranks by the sum of its sizes' best-seller scores, then name. Summing (not the best size) is chosen because a dish whose sales are spread over three sizes is as popular as a single product with the same total; the score is linear in units and revenue, so the sum orders dishes by their total sales under the per-product peaks.
- **Nightly refresh.** `featuredProductIds()` (hashed by `storefront:refresh-featured`) now reads the top 8 dishes. The first nightly run after the deploy marks once every store whose hash changed (stores with size groups, and any store whose name-tie order differs): at most one extra rebuild per store.
- **Web.** `getStorefrontData()` always sends `group=sizes` (no other page reads `products`, so one cached URL per store and branch still serves every page at build time). The page is built statically, so the build-time payload is already grouped.
- **Live refresh.** `useLiveFeatured` refreshes only the items `FeaturedProducts` renders (the same `featuredView()` slice: the active category, then the grid's `shownCount`), asking for every size id of each shown dish by `ids=`, which stays flat. Ids are packed into requests of at most 100 (the server's `ids` limit) without splitting a dish unless it alone has more than 100 sizes. Items that come into view later (a category chip, a dropped item) are fetched then; an id is never asked twice. Each request stands alone: a failed one (network error, a 429 from `storefront-read`, any non-2xx) or one answered with ids it was not asked for (an older API) is dropped and not retried, and the others still apply. A dish is merged only when every one of its sizes was answered; otherwise it keeps its build-time data (stock stripped), so a dish is never half refreshed. A merged plain item is its live row; a merged dish keeps its built sizes that are still listed, with live price and stock, sorted by price (price on request as 0, like the server), the cheapest becoming the dish payload. A size no longer listed drops off its dish and a dish with no size left drops out. A refresh never splits or merges dishes and never adds items. Answers are keyed by store slug and dropped once the page has moved to another store or unmounted.
- **Card identity.** Dish cards are keyed by `storefrontItemKey()` (`dish:` plus the `variant_group`, else the lowest size id), not the cheapest size's id, so a refresh that changes the cheapest size does not remount the card and a chip the shopper picked survives. The shop's `StorefrontCatalogView` uses the same key. A dish's category, like the rest of its payload, is its cheapest size's; when sizes sit in different categories the dish follows the cheapest one in the home page's category chips. This is intended (the shop's category filter instead matches any size, section 6).
- **Ties.** Sizes that tie on price, size label and name are ordered by id, so the dish payload and the nightly featured hash are deterministic.
- **Query cost.** The grouped landing query sums stock over the plain listing's ids, not the ranked query, so the 90-day sales aggregates run twice per request, as on the flat path.
- **Compatibility.** An old bundle against the new server sends no flag and keeps the flat list and per-size count. A new bundle against an old server gets the flat list (the flag is ignored) and renders per-size cards and the per-size count, consistent with each other. Neither case needs a shim; the flag can never retire, as old bundles never send it.
- **Count.** The home page's "N items", "All · N", the "+N more" tile and "View all N products" read `product_count`, so they now count dishes, as the shop does. For a store without size groups nothing changes.
- **Branch routes** (`/s/{slug}/{branch}`) render the same page with `?branch=`, so they behave the same.
- **Not verified:** no real browser; the grouped landing SQL ran on SQLite only (the `SUM` of the score and the grouped ordering are written for MySQL `ONLY_FULL_GROUP_BY`).
