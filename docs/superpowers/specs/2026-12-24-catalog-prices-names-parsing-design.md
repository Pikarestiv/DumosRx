# Catalog: store names, selling prices, name hints, tidy-ups — Short Design

Status: approved in conversation 2026-12-24 ("Fix all. No need hiding store names, i will be the only one viewing it... exports can decide whether to hide or not", after the question "why am I not seeing the prices or average prices?"). Amends `2026-12-23-global-products-catalog-design.md`.

## Decisions (owner)

- The catalog page is Super Admin only and the owner is the only viewer: **store names and selling prices may be shown on it.** The earlier rule "no store names, no prices in catalog responses" is retired for the admin API/UI.
- **Exports decide masking themselves.** The Super Admin export (DEC-057, 2026-12-24) does this per export: identity only by default, prices and store names opt-in. Anything published, shared, synced to devices or sold must still exclude store names and prices unless that artifact's own design says otherwise.
- Still excluded everywhere: cost, stock quantities, supplier data, customer data.
- Still true: stores are only read; no synced-table writes; refresh stays behind `CATALOG_REFRESH_ENABLED`. Reading selling prices widens what the refresh copies, which strengthens the open client-agreement check (ACT-015): record it in the decision log and action register.

## Goals

1. **Prices.** Each product family shows lowest, average and highest selling price and the number of stores pricing it, per currency; the detail panel lists each store's name and its price. The catalog list gets an "Avg price" column.
2. **Store names** replace the opaque short ids everywhere on the page (detail panel store list, Possible matches rows).
3. **Name hints.** When a store product has a blank strength or dosage form (the cause of most of the 1,090 review items), derive them from its name conservatively so more matches resolve without review.
4. **Tidy-ups** in Possible matches and the list (below).

## Design

### Prices and store names (backend)

- `catalog_observations.selling_price decimal(14,2) nullable`; copied by the refresher from `products.selling_price` (SELECT only, new column in the explicit select list; `cost`/stock/supplier columns still never selected). It is NOT part of the identity fingerprint. Incremental refresh updates it for rows picked up by the `updated_at` watermark; reconcile also compares the stored price to the live price and updates it when different, so a stale `updated_at` cannot freeze a price.
- Store names and currency are read at query time from `stores` (id, name, currency, is_demo; SELECT only, never copied, so renames flow through). Demo stores (`is_demo`) are excluded from price statistics and flagged in the per-store list.
- Aggregates are computed in SQL per currency over non-removed, non-demo observations with a non-null price that are matched to a variant of the family; they are never averaged across currencies. `CatalogListQuery` adds `price` = array of `{currency, min, avg, max, stores}` per family with constant query count per page; `CatalogDetailBuilder` adds the same aggregate plus per-store rows `{store_id, store_name, currency, selling_price, observed fields, differences}`; `CatalogPossibleMatches` rows add `store_name`. Prices are numbers as stored (per base unit as the store sells it); the UI says "per base unit as sold by the store".
- Tests that forbade store tables, price keys and store names are updated to the new allow-list: `stores` may be read for (id, name, currency, is_demo) only; `products` still never queried by the query layer; key-set tests pin the new keys exactly; cost/stock/supplier keys remain forbidden.

### Web

- Detail panel: price summary card (per currency) and store list with names and prices; list table: "Avg price" column (single currency shows one figure, several shows the first plus "+N"), formatted with the store currency symbol via the existing money formatter (storefront money uses each store's own currency, PG-4); Possible matches rows show the store name and its price.
- Page copy that says stores are anonymous is updated.

### Name hints (matcher)

`CatalogNameHints::from(string $name): {strength?, dosage_form?, pack_size?}` parses only unambiguous patterns from the name (number + unit such as `500mg`, `5mg/5ml`, `250 mcg`, `10%`; a dosage-form word from the existing form synonym map such as tab/tablets/capsules/syrup/susp/inj/cream). Hints fill ONLY blank observation fields, are marked `derived` in the match differences, and are used as follows: (a) candidate narrowing may use them; (b) the family matcher may reach `high` with derived values only when the brand tokens are identical, the derived strength AND form both equal a single candidate family's non-blank strength and form, and no other candidate family satisfies the same condition; otherwise the result stays `possible`; (c) a derived value that CONFLICTS with a candidate's non-blank value is a `different`-direction signal (candidate loses), never a `conflict`. Stored observation fields stay as copied from the store (hints are not persisted over real values). Fixture tests cover the 1,090-queue shapes seen locally (`atenolol 50mg`, `coke plastic`, `biogenic tea m/s`, `lucozade boast 250ml s/s`) and adversarial cases (`Vitamin B 6` vs `12`, `Augmentin 625` vs `1000`, `Mixtard 30/50`).

### Tidy-ups

- Possible matches: label the unlabeled "1 · 717" line (store product id) or drop it now that the store name shows; pager says "products" not "families" and keeps its page number in the URL; candidates render as a short list (first 3, "+N more") instead of one "or" run-on.
- Catalog list rows: when every shown field has the same source, show one source chip for the row ("All from NAFDAC") instead of six identical chips; differing sources still show per-field chips.

## Non-goals

Cost/stock/supplier data, exports, price history, cross-currency conversion, parsing pack sizes into variants, changing decisions/merge behaviour.

## Left to the builder

Column/index details, exact SQL for per-currency aggregates, money formatting helper reuse, copy.
