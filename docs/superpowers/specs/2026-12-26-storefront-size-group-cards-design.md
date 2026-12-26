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
- Featured products on the home page: they come from the landing endpoint's best-seller ranking and still render one card per size.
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
- A new web bundle against a server without the flag gets the flat list and renders per-size cards, as before.
- NULL `variant_group` is grouped by product id, so ungrouped products never merge, even with the same name. `variant_group` is stored trimmed and lower-cased (`ProductBehaviourGuard`), so the card title goes through `toDisplayTitle()`.
- Every listed size counts as a size of its dish even when it sits in a different category from the others: a category filter that matches one size returns the whole dish with all its sizes, and the dish counts once in each category that holds one of its sizes.
- Sizes are assigned to their dish by the database's own comparison (MySQL `utf8mb4_unicode_ci` treats `crème` and `creme` as one group), so no size can drop off a card whose group the `GROUP BY` merged.

## 7. Not verified

Nothing was checked in a real browser; the behaviour is covered by Laravel feature tests (SQLite in memory) and web component tests. The grouped SQL was written to run on MySQL (`ONLY_FULL_GROUP_BY`) but was only run on SQLite. The accent merge and the size-to-dish key were checked on local MySQL with literal rows only (no tables); SQLite's binary collation cannot reproduce the merge. jsdom has no layout, so the stretched title target over the image and the 4:3 tiles are checked by class only.
