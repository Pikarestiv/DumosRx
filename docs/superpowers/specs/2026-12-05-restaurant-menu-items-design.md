# Restaurant and made-to-order menu items (Design)

Status: Phase 1A (`DEC-010`) and Phase 1B (`DEC-011`) implemented on branch `dev` (Plans: `docs/superpowers/plans/2026-12-05-restaurant-phase-1a-plan.md`, `docs/superpowers/plans/2026-12-05-restaurant-phase-1b-plan.md`); awaiting production deploy/migrations (`ACT-006`, `ACT-007`). Phase 2 (size-group picker) remains a separate future plan.

## 1. Intent and why

A food business (pizza and similar) is being onboarded. Its items are made on demand, so they have no stock count and no procurement. Customers pick a size and optional extras (extra cheese, toppings), at the till and above all on the online storefront. Today every product assumes stock: the cart refuses at stock 0, storefront checkout rejects out-of-stock items, and there is no way to group sizes, attach extras or mark an item unavailable for the night.

The goal is to let a restaurant sell sized items with real linked extras, at the till and online, without breaking stock integrity for pharmacies and shops, and without a rewrite.

## 2. Goals, non-goals, anti-goals

Goals:
- Items that do not track stock sell at the till and on the storefront with no batches, no owed backorders and no stock alerts.
- A `restaurant` store type that renames terms and hides pharmacy-only fields.
- Sizes shown clearly (storefront card, cart, WhatsApp text, receipts).
- Optional add-ons that belong to a menu item, chosen while configuring it, priced by the server.
- A temporary "sold out" state that is independent of publishing and of stock tracking.

Non-goals (not now): recipes and ingredient deduction, kitchen tickets and order status, required or min/max add-on groups, a full Square/Shopify-style variants table, in-app delivery (the storefront already has it), a dedicated food storefront preset.

Anti-goals: any change to pharmacy behaviour; any client-trusted price on checkout; services reused as menu items; a rewrite of stock, batches or sync; calling online add-ons "supported" before the picker exists; showing missing cost as 100% profit.

## 3. Constraints

- Offline-first: any new column or table must match `client/lib/db/schema.ts`, `schema-migrations.ts`, the Laravel migration, and sync push/pull (`.agents/AGENTS.md` section 5). The server migration deploys before the client.
- Deployment reality (owner, 2026-12-05): about 3 customers and roughly 9 tills, all PWAs, none of them restaurants (pharmacy, hardware and building materials, supermarket). New tills pick up a new version within minutes, so backward compatibility is kept simple (section 8): correct migrations and sync, server before client, and a pre-launch check that the restaurant's tills run the new version. The design does not build a version-enforcement framework for hypothetical old native clients. Revisit if a native or desktop customer appears or the fleet grows.
- Storefront checkout re-prices from the database (`StorefrontCheckoutService`); that stays.
- Cost per item stays optional with warnings.
- Documentation obligations: `.agents/AGENTS.md` section 2 (guides, the "Did you know?" tip catalog, feature docs, decision log).

## 4. Approaches considered

Stock: (A) services as menu items; (B) a per-product `track_stock` flag; (C) the sell-at-zero stopgap. **Picked: B.** A lacks image, `show_online` and plan reach; C fails online and fills the store with owed rows nothing settles.

Variants: (i) separate product rows showing the `strength` label; (ii) rows plus an optional `variant_group` key and a size picker; (iii) a variants table. **Picked: rows now with the `variant_group` key introduced in 1A (so the listing cap can count a group as one), the size picker in phase 2, never (iii).** Every size already is a row with its own price, stock and barcode.

Add-ons: (i) ordinary products sold as separate lines; (ii) a modifier-group model; (iii) a hybrid with add-on products linked to parents. **Picked: (iii) in phase 1B.** It reuses pricing, `track_stock`, returns, VAT, loyalty and reports. (i) is rejected for launch: it makes customers order toppings as unrelated products and cannot say which pizza an extra belongs to.

## 5. Owner decisions

1. Receipts snapshot the displayed item description including the size (see 6.3); renaming a product or changing its size label must not rewrite past receipts. No restaurant stores exist yet, so the new store type needs no migration of existing data.
2. For non-pharmacy stores the size label is shown next to the name for display; the stored name is untouched.
3. Add-ons attach per item, with "copy add-ons from another item" and "apply to category" shortcuts.
4. A size group counts as one listing slot; add-ons count as none (Starter 50, Pro 300).
5. Takeaway packs are an optional add-on in phase 1; a required add-on later.
6. Restaurants default to the `market` storefront preset; a dedicated food preset later.
7. Services stay on Starter, Pro and Enterprise (shipped, DEC-009).
8. Linked optional add-ons are in the restaurant launch scope (phase 1B), not deferred.
9. An add-on is not sold alone, at the till or online, by default. A business that wants the same thing sold alone creates a normal menu item.
10. A temporary availability state ships in 1A, independent of `show_online` and `track_stock`.
11. Phase 2 (size-group picker, richer add-on selection and management) gets its own plan and review.
12. `is_available` applies to every store type; `track_stock` stays restaurant-only. The owner's deployment is about 9 PWAs with no restaurant stores, so backward-compatibility work is kept to the minimum in section 8.

Decisions after the 1A plan review (2026-12-05):

13. Untracked items show profit as Unknown in 1A, never zero; there is no per-product `standard_cost` column. Every report that sums `sale_items.cost_price` excludes uncosted revenue from profit and margin.
14. Till availability words: restaurant = Available / Sold out, every other store type = Available / Unavailable (new terminology keys). The storefront uses Unavailable for non-restaurants. Availability is independent of inventory: an item can be Available with 0 stock and Unavailable with stock.
15. `sale_items.product_name` keeps its name; the till queries' `product_name` join alias is renamed and one resolver produces every sale line name.
16. Any user with `process_sales` may toggle availability (not only `manage_products`); the change is audited and shown in the Activity Log.
17. The tracked-to-untracked block while stock is on hand is enforced on the till and on the server.
18. A-441 (controlled products counted by the listing cap and the trim ranking) is fixed in 1A; its other half (an INSERT omitting `show_online`) is a separate follow-up.
19. No pull re-wind and no version gate: the fleet is small and no server row holds the new columns before updated tills write them.

## 6. Design

### 6.1 Three separate switches on a product (phase 1A)
- `show_online`: published on the storefront (exists).
- `is_available`: can currently be ordered. A new synced column, NULL or 1 means available. When 0 the storefront shows the item as "Sold out" (restaurants) or "Unavailable" (other stores) and checkout refuses it; the till greys it out with a one-tap toggle any `process_sales` user can use. Online orders already accepted are still fulfilled at the till. It is a generic concept and applies to every store type (owner decision 12).
- `track_stock`: whether sales affect inventory. NULL or 1 tracked, 0 not tracked. Offered only to `restaurant` stores, because it is about product behaviour (made-to-order items versus stocked items), not compatibility.

Two availability checks exist and must never be confused. **Inventory availability** (is there enough stock?) is skipped when `track_stock = 0`. **Business availability** (has the owner marked it sold out?) is always enforced, at the till and at storefront checkout, whatever `track_stock` says. An untracked pizza with zero inventory is orderable; an owner-marked sold-out pizza is always refused.

### 6.2 `track_stock = 0` behaviour (phase 1A)
- The till cart skips stock checks (`use-pos-cart.ts`); `writeSaleItemStock` takes the existing no-batch branch used for spot-sourced lines (a `sale_items` row with `stock_batch_id NULL`, no movements).
- Returns do not restock.
- The item drops out of low-stock, oversold, purchase-order suggestion and stock-audit lists.
- Storefront `in_stock` is true while `is_available` is true, the inventory check in `checkAvailability` is skipped (the `is_available` check is not), and in-stock-first ordering does not demote it; checkout still re-prices from the database.
- Switching tracked to untracked is blocked while stock is on hand, on the till and on the server (the server reverts the flag and the till pulls it back); switching back leaves it at zero until stock is received. A store-less product is not corrected. If a restaurant changes store type, its untracked items revert to tracked on their next write.
- Profit: an untracked item has no cost in 1A (no batches, no per-product cost), so its sale line stores `cost_price = NULL` and every profit figure shows it as Unknown, never as 100%. Spot-sourced and pharmacy lines keep `cost_price = 0` and today's maths.

### 6.3 Receipt snapshot (phase 1A)
`sale_items` gains a `product_name` that stores the description shown at sale time, including the size label (for example "Chicken Pizza – Medium"). Past receipts never read the live name or size.

### 6.4 `restaurant` store type (phase 1A)
Add it to `StoreTypes.php` first, then the client and web allow-lists (a drift test compares them). Terminology: products become Menu items, catalog becomes Menu, category becomes Menu section, "In stock" becomes "Available", "Out of stock" becomes "Sold out" (`client/lib/context/store-terminology.ts`, `web/lib/storefront-copy.ts`, tagline and ordering-step messages). The product form labels "Strength / Size" as "Size". The preset default is mapped in `StorefrontThemes.php`, `web/lib/storefront-themes.ts` and `storefront-appearance.tsx`.

### 6.5 Listing metadata and size display (phase 1A)
- `products.variant_group TEXT NULL`, set from the product form ("Part of a size group"; shown for restaurant, fashion, beauty and general stores, hidden for pharmacy). In 1A sizes still render as separate cards (superseded on the storefront menu on 2026-12-26 and on the home page on 2026-12-28 by one card per group: `2026-12-26-storefront-size-group-cards-design.md`); the listing-cap logic (`StorefrontListingTrimmer`, `StorefrontCatalogService`) counts one slot per group and treats a group atomically: Small, Medium and Large are included or trimmed together, never partially. The 1A plan must test this.
- `products.is_addon` (NULL or 0 means a normal item). The column ships in 1A but the switch is not exposed in the product form, and the server refuses to set it, until 1B ships the add-on picker; otherwise an item could vanish from the storefront menu without being selectable anywhere. Once active, add-ons are excluded from the listing cap and from the storefront menu list.
- Show `strength` beside the name on the storefront card, cart and WhatsApp text and on the till receipt for non-pharmacy stores.

### 6.6 Linked add-ons (phase 1B)
- Link table `product_addons(parent_product_id, addon_product_id, price_override NULL, sort)`. Add-ons attach to each size row, with `price_override` where a size costs more.
- `sale_items` and `online_order_items` gain `parent_line_id NULL`; cart lines get an instance id in both carts (`use-pos-cart.ts`, `web/lib/store/use-cart-store.ts`; today one line per product id).
- Till and storefront both offer an optional add-on picker when configuring an item; totals update immediately.
- Storefront checkout accepts `items[].addons[] = {product_id, per_unit_quantity}`, validates the parent link, prices from `products` or `price_override`, computes the authoritative absolute child quantity (`per_unit_quantity * parent_quantity`), and skips the stock check for untracked add-ons. Hidden add-ons (`show_online = 0`) must therefore be allowed through this path only; standalone ordering of an add-on is refused.
- Not built: required groups, min/max, modifier groups.
- A tracked add-on (a bottled drink) deducts through the normal stock path.
- Returns: `return_items` is keyed by `product_id`, so returning a parent that has children needs a pairing column (`sale_item_id` or equivalent). The 1B plan must explicitly design partial returns: returning the pizza but not the extras, returning one of two extra toppings, and the refund and quantity totals that follow. 1B implementation does not start until its return, pricing, cart identity and sync design has been reviewed.

### 6.7 Later
Size-group picker, add-on management improvements (phase 2); required and min/max groups, packs as required add-ons, recipes, kitchen tickets (they read `parent_line_id`).

## 7. Phases

| Phase | Scope | Size |
|---|---|---|
| 1A Restaurant foundation | `track_stock` (restaurant only) and `is_available` (all stores), `restaurant` type and terminology, size display, receipt snapshot, `variant_group` and `is_addon` columns (add-on switch not exposed until 1B) with atomic listing-cap handling and tests, section 8 items, unknown-profit reporting, docs | M |
| 1B Basic add-ons (own plan and review gate) | `product_addons`, `parent_line_id`, cart instance ids, picker in till and storefront, server-side add-on pricing, add-on exclusion from the menu, partial-return design, activating `is_addon` | M |
| 2 Better menu | size-group picker (storefront menu shipped 2026-12-26, home page products 2026-12-28; POS not yet), richer add-on selection and management (own plan) | M |
| Later | groups with min/max, packs required, recipes, kitchen tickets | L |

Order for every phase: Laravel migration, model, resource and tests; then client schema and `schema-migrations.ts`; `npm run test:schema` (it talks to the real local MySQL, so applying the migration locally needs explicit owner approval per AGENTS.md section 12); ship the server before the client. Do not describe online add-ons as supported until 1B ships.

## 8. Old-client safety (verified from code, scaled to the real fleet)

Verified findings (read-only investigation of sync code, 2026-12-05):
- **Push merge is safe.** An old till sends only changed fields; the server's `forceFill` + `save()` writes only changed attributes, so omitted columns keep their value. Conflicts use a strict `_version` check (first pusher wins), so an old till cannot reset `track_stock`, `is_available`, `variant_group` or `is_addon`.
- **Existing bug A-455** (`PushPayloadNormalizer` `:147-157`, `PushRowWriter` `:57-64`) resets `pack_size` and `unit_of_measure` on every partial product UPDATE. Do not add the new columns to that default-filling block, and fix it to apply on INSERT only; PHP's `empty(0)` is true, so an `empty($payload['track_stock'])` default would turn every 0 into 1.
- **Pull is safe:** unknown columns are dropped and unknown tables skipped, but a `product_addons` table in the bundle makes any stale device log a crash per pull.
- **A tills-that-have-not-updated device** still refuses an untracked item at stock 0 (or builds phantom batches), can still sell an `is_available = 0` item, and restocks returns into phantom batches. Offline sales it uploads are accepted; the builder must not add push-side refusals.
- **Add-on lines (1B)** must stay flat in `items`, with per-line `subtotal` and absolute `quantity`, so an unupdated till does not drop or double-count lines.

What is built (kept small, owner decision 12):
1. Fix the default-filling block to INSERT only, with tests that a partial UPDATE leaves all new columns unchanged, including through the full-row resend path (`force-sync.ts`, `reconcile-identity.ts`).
2. Server-side: refuse `track_stock = 0` for stores that are not `restaurant`.
3. Make `OversellCompensationService` and the stock-integrity reports skip `track_stock = 0` products.
4. Client: fall back to the live name and size when `sale_items.product_name` is NULL. No `products` pull re-wind is needed (owner, 2026-12-05): no server row has a non-NULL value in the new columns until the updated server or an updated till writes one. No server endpoint outside sync push writes `is_available` today; any future one must stamp `_version` and `_synced_at`.
5. Release checklist before enabling a restaurant: confirm every till of that store runs the new version (`user_devices.app_version`). A PWA may download the new bundle without an open tab switching to it (DEC-006: a new web version is offered, not forced), so verify the real update and reload behaviour on a restaurant till, not just the two-minute window.

Not built, on purpose: a restaurant-only minimum-version block in `SyncGate`, a version gate on the `product_addons` pull table, and any Tauri updater investigation (no customer runs Tauri). Revisit all three if a native or desktop customer appears, if stores number in the tens, or if stale-device crash reports appear.

The riskiest work stays in phase 1B (cart line identity in both carts, checkout validation, return pairing).

## 9. Calls made without the owner (proposals, change any)

- "Apply add-ons to category" copies links at the time of use; it does not create a live link.
- Switching tracked to untracked is blocked while stock is on hand (confirmed by the owner, enforced on till and server).
- A tracked add-on deducts through the normal stock path.

## 10. Left to the builder

Exact migration and column names within the conventions above, minimum-version mechanics, picker UI details, WhatsApp message layout, the return pairing design, and the test matrix under `.agents/skills/strict-testing/SKILL.md`.

## 11. Not verified

Server write paths to `products` outside sync push; the sync count and fingerprint comparisons; the Tauri updater's behaviour; how the WhatsApp order message and receipt printing treat child lines; how loyalty and discounts treat a zero-priced or price-overridden add-on; whether Laravel sales reports also group by `product_id`; how `StorefrontListingTrimmer` counts a size group.
