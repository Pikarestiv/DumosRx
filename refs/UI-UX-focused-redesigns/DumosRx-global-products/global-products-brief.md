# DumosRx Global products: implementation brief

Turn the admin **Global Products** page from a list of every store's products into a **master catalog** you can clean, import into, export from and publish to stores.

- `desktop/` and `mobile/`: `2x` images of each screen
- `desktop/html/` and `mobile/html/`: the same screens as static HTML, for exact sizes, spacing and colours (buttons don't work in these files)
- Working version: the "DumosRx Global products redesign" canvas

The designs are mockups. Match layout, copy and behaviour using our existing components and theme tokens. Don't copy the mockup markup. Product names and NAFDAC numbers in them are real. Store names, prices, dates and most totals are made up, and every barcode starts with 952, a range GS1 keeps for demos. **Never seed the database from the mockups.**

They were made without seeing the code, so **push back** where the data doesn't work the way this assumes. Answer section 11 before you write code.

---

## 1. What's wrong today

| On the page now | Problem | Do this |
|---|---|---|
| 2,628 "SKUs", each in 0 or 1 stores | It looks like every store's own rows joined together, so the same product appears once per store | Split into a master catalog and store products (section 2) |
| Every category is "General" | "Most stocked category" and "-99.6% growth" mean nothing | Remove the card. Fill categories in from NAFDAC (section 6) |
| Stock flag rate 57%, 1,499 alerts | That is 1,499 of 2,628 products. Stock is a store matter, not a catalog one | Move to Operations. Remove the Stock health column |
| "PCN compliance" | PCN licenses pharmacists and premises. NAFDAC registers products | Move to Stores. Show the NAFDAC number here |
| Verification says "Online" on every row | It isn't a verification | Replace with a real status (section 4) |
| Product UUID under each name, in a serif font | Nobody can use it | Show ingredient, strength, form and maker. UUID only in the ⋯ menu as "Copy ID" |
| Every row action says "Soon" | Nothing can be managed | View, edit, merge, archive and bulk actions all work in phase 1 |
| 263 pages of 10 | Slow to work through | 50 per page, real search and filters, bulk actions |

## 2. The core idea: two lists, one link

- **Catalog product**: one entry per real product. Owned by DumosRx. Only admins edit it.
- **Store product**: what a store typed or scanned. Owned by the store.
- A store product **links** to zero or one catalog product.

**Rules that must hold**
1. **Linking never changes a store's name, price, cost or stock.** It may fill in details the store left blank, and nothing else.
2. **Editing, merging or archiving a catalog product never changes stock or sales in any store.** A merge moves the links.
3. **Every merge, link and import can be undone** from the product's history.
4. A store product can be marked **"Keep in this store only"** (for example "smoke burger"). It then leaves the review list for good.

## 3. Data

Suggested tables. Adjust the names to fit ours.

| Table | Main fields |
|---|---|
| `catalog_products` | kind (medicine / shop item), name, form, pack size, category, maker, sold in Nigeria by, NAFDAC number, registration status and expiry, sale type (over the counter / prescription only), ATC code, status, archived_at, merged_into_id |
| `catalog_ingredients` | product, ingredient, amount, unit, per amount, per unit, position |
| `catalog_barcodes` | product, barcode, pack description, source. **One product can have several** |
| `catalog_aliases` | product, other names people type. Used by search and matching |
| `catalog_field_sources` | product, field, value, source, fetched_at, is_current. **One row for each source's version of each field** |
| `catalog_makers` | name, aliases |
| `catalog_imports`, `catalog_import_rows` | file, who, when, each row before and after. This is what makes an import undoable |
| `catalog_releases` | version, published_at, who, file hash, counts |
| `store products` (existing) | add `catalog_product_id` (nullable), `link_status` (unreviewed / linked / store only), linked_by, linked_at |

- **Strength belongs to the ingredient, not the product.** With one text field for all strengths, a mix-up like Zorgesic's goes unnoticed (section 5).
- **"Made by" and "Sold in Nigeria by" are two fields.** Lonart appears in our file under Greenlife in one row and Bliss GVS in another. Both are right: Bliss makes it, and Greenlife holds the registration.
- Backend: Policies, Actions, Form Requests and API Resources, with thin controllers, as in the rest of the refactor. Every change goes to the Activity Log.

## 4. The page

Header: **Import**, **Export**, **+ Add product**. Under it, three tabs, plus the publish status on the right ("App suggestions v12 · 37 changes not published").

### Catalog (`01`, `02`)
- **What's missing:** four counts (category, barcode, NAFDAC number, details). Tapping one filters the table. This replaces the three cards, because it says what to do next.
- **Search** covers name, other names, ingredient, NAFDAC number, barcode and maker. Filters: kind, category, status, source. **Columns** lets you show others, such as price range.
- **Bulk bar** when rows are selected: Set category, Set maker, Look up details, Merge, Export, Archive. "Select all" on a filtered list offers "Select all 2,141".
- Filters, sort and page live in the URL, so a view can be bookmarked.
- There is no hard delete. Archive hides a product from stores and keeps its links.

**Status: one per product**

| Status | Meaning |
|---|---|
| **Verified** | The NAFDAC number, name, ingredients and strength match the register, or a person confirmed it from the pack |
| **Not checked** | Has enough details, but nobody has confirmed them |
| **Needs details** | Medicine without ingredient, strength or form. Shop item without brand or size |

If a registration has expired, show it as a separate amber note, "Registration expired [date]".

### Product details and edit (`03`, `04`)
- Side panel on desktop, full page on phones.
- Each detail shows **where it came from**: NAFDAC, Store scan, Suggestions file, You.
- **Edit** follows pattern B from the settings brief. A field you change is marked "You", and **no import may overwrite it**. If a source later disagrees, it goes to review.
- "In stores" shows each store's own name and price for the product, for admins only.
- **+ Add product** opens the same form empty. Typing a NAFDAC number or scanning a barcode looks it up first and fills in the rest.

### To review (`05`, `06`)

| List | What's in it | Choices |
|---|---|---|
| **Possible matches** | Store products that look like a catalog product | Link, Add as new, Keep in this store only, Skip |
| **New from stores** | Store products that match nothing | Add as new, Keep in this store only, Skip |
| **Duplicates** | Catalog products that may be the same | Merge, They're different (never ask again) |
| **Sources disagree** | Two sources give different values for one field | Same layout as Duplicates, one column per source |

After each choice, go straight to the next item. Keyboard: Enter for the main button, N for new, S for skip. The badge on the tab and in the sidebar is the total waiting.

### Sources (`07`), Import (`08`), Export (`09`), Publish (`10`)
See sections 6, 5, 8 and 7.

## 5. First import: `suggestions.ts`

I ran checks over the file. It has **2,775 products** (1,407 pharmacy, 1,368 shop).

- **2,135 (77%) are only a name.** 640 have at least one detail, 412 have a NAFDAC number, and **none has a barcode or a category**.
- 166 spellings of maker names cover 623 products ("Bond Chemical" and "Bond Chemical Industries Limited"; three spellings of Alcon-Couvreur).

| Problem | Found | Example | Default |
|---|---|---|---|
| Space inside the NAFDAC number | 3 | `A4 -1970`, `A4 -1971`, `04- 9502` | Fix |
| `$1` or `$2` left in the name | 2 | "BROMATAN 3 mg $2", "AMYVIL 25 TABLETS $1" | Fix |
| Same strength written two ways | 16 | `500mg`, `500 mg` | Fix: number, space, unit |
| Same NAFDAC number twice | 5 | Maldox Tablet / Maldox Tablets, `04-2911` | Review |
| Same name, spaced differently | 13 | Capri Sun / Caprisun | Review |
| In both the pharmacy and shop lists | 4 | Honey, Fiesta, Rough Rider, Vaseline Ordinary | Keep one |
| Ingredients and strengths don't line up | 9 | Fumecon Cream: 1 ingredient, 2 strengths | Review |

If all 22 duplicates are merged, 2,775 rows become **2,753 products**.

**Check these by hand, against the pack**

| Product | In our file | Why it looks wrong |
|---|---|---|
| Dequadin Lozenges | Dequalinium **250 mg** | Its [product licence](https://assets.hpra.ie/products/Human/23674/LicenseSPC_PA0979-036-001_27122009221501.pdf) says **0.25 mg**. That's 1,000 times less |
| Tumol Extra Caplets | Paracetamol **50 mg** + caffeine 30 mg | Similar products are 500 mg + 30 mg |
| Zorgesic | Orphenadrine **500 mg**, paracetamol **35 mg** | Looks swapped. Anorol, the same mix, is 35 mg + 450 mg |
| Realflex | Phenylephrine **400 mg** tablet | Cold tablets on the register have 5 to 10 mg |
| Eva Water | Nestle Nigeria | [NAFDAC](https://nafdac.gov.ng/?p=3968) names Nigerian Bottling Company |
| Gino Oil, Gino Tomato Paste | Erisco Foods | Gino Tomato Mix is under Africa GB Foods. The rows disagree |

So **"matches NAFDAC" can still be wrong.** Find out whether these came from the register or from our import. Either way, add a check that flags any strength 10 times above or below other products with the same ingredient and form.

**Import works the same for every file** (CSV, Excel, JSON, our `.ts`): choose file → match columns → check → done. Nothing is saved before the last step. Running the same file twice must change nothing.

## 6. Matching and sources

### Matching, in this order
1. **Same barcode** (valid check digit, and not a code the store printed itself, which usually starts with 2) → strong match.
2. **Same NAFDAC number** → strong match.
3. **Similar name** → suggestion only.

- Strong matches can be linked in bulk, but only if **no other detail disagrees**.
- **A similar name alone never links or merges a medicine automatically.** These pairs in our own file are one letter apart and are different products: Alaxin DS / Alaxin TS, Zomal / Co-Mal (different malaria drugs), Vitamin C / Vitamin E, Astyfer Syrup / Astyfer Z Syrup.
- Treat DS, TS, QS, Forte, Plus, Extra, Junior and numbers in a name as **meaning**, not noise.
- Different strength or form → show "Different" in amber, and never pick it as the best match.

### Get more from the Greenbook first
You already have the connection, and it's the best source for medicines. It listed [about 7,000 drugs](https://guardian.ng/?p=2345121) at launch, and we hold 412. Its [product pages](https://greenbook.nafdac.gov.ng/products/details/8750) also have fields we don't store:

| Greenbook field | Use |
|---|---|
| ATC code | **Sets the category by itself** (`P01BF01` → Antimalarials). Build one small ATC-to-category table |
| Applicant | Sold in Nigeria by |
| Marketing category | Sale type: over the counter or prescription only |
| Pack size | Pack size |
| Status, approval date, expiry date | Registration status, and a warning when it runs out |

It covers drugs only. Food, cosmetics and water also have NAFDAC numbers, which you can check one at a time on [NAPAMS](https://registration.nafdac.gov.ng).

### Barcodes: your stores are the best source
`suggestions.ts` has none. Save the barcode each time a store scans a product that's linked to the catalog. Mark it confirmed once 2 stores with different owners have scanned it. Before building any barcode connection, **test 50 barcodes from a client's shelf** by hand in each database, and only build the ones that find enough of them.

### Which sources to use, and what they allow
You may want to sell this data later, so the licence matters from day one. I'm not a lawyer. Read each licence, and get advice before selling.

| Source | Use it for | Can you resell it? |
|---|---|---|
| NAFDAC Greenbook | Medicines | I found no stated licence. **Ask NAFDAC in writing** |
| Open Food / Beauty / Products Facts | Shop items by barcode | **Careful.** If you [combine it with your data](https://support.openfoodfacts.org/help/en-gb/12-api-data-reuse/94-are-there-conditions-to-use-the-api) and share the result, the result must be open too. Keep it in its own table and never copy it into catalog fields |
| [Verified by GS1](https://support.gs1.org/support/solutions/articles/43000734075-how-many-queries-can-a-user-perform-using-the-verified-by-gs1-service-on-gs1-org-) | Who owns a barcode. 615 = registered in Nigeria | 30 lookups a day by hand. Ask GS1 Nigeria about a bulk service |
| [UPCitemdb](https://www.upcitemdb.com/wp/docs/main/development/plan/) | Imported shop items | 100 a day free. Its terms cover your own operations only |
| [RxNorm](https://www.nlm.nih.gov/research/umls/rxnorm/docs/termsofservice.html), [openFDA](https://open.fda.gov/license), [NHS dm+d](https://isd.hscic.gov.uk/trud/users/guest/filters/0/licence/9) | Standard spelling of ingredients and forms | Yes. Credit them, and use RxNorm's own names only |
| [WHO essential medicines](https://list.essentialmeds.org/licencing) | "Essential medicine" flag | Yes for the **electronic list**. The PDF version is for non-commercial use only |
| [Drugs.com](https://www.drugs.com/support/terms.html) | Reading only | **No.** Automatic downloads and commercial use are banned |
| EMDEX | Reading only | Commercial publication. Ask the publisher for a licence |
| Supplier price lists | Names, pack sizes, sometimes barcodes | Ask each supplier. Never share cost prices |

**Skip for now:** PubChem, ChEMBL, CosIng, USDA FoodData Central and FAO/INFOODS. They describe chemicals, cosmetic ingredients and nutrients, not packs on a Nigerian shelf. The Beauty API and Barcode Lookup can wait for the 50-barcode test.

**When sources disagree**, the higher one is shown and the others stay on record.
- Medicine details: your edits, NAFDAC, supplier lists, what stores typed.
- Barcodes: your edits, scans in 2 or more stores, supplier lists, open databases.

## 7. Publishing to stores (replaces `suggestions.ts`)

Today every fix to `suggestions.ts` needs a new deploy, and every device downloads the whole list as part of the app (about 195 KB of source, 36 KB compressed).

- **Publish** creates a numbered version. Devices compare version numbers when they sync, download the new one if there is one, and save it locally, so suggestions still work offline.
- Keep a copy in the app as the fallback for a first run with no internet.
- **Includes:** name, other names, ingredients, form, pack size, maker, NAFDAC number, barcodes, category, sale type.
- **Never includes:** store names, store counts, prices, costs, stock, or anything from a source that must be kept separate.
- Skip products that still need details and don't exist in the current version. Existing name-only suggestions stay, so nobody loses anything on day one.
- **Prescription-only medicines are suggested to pharmacies only.** The file lists tramadol, pentazocine, codeine and several sedatives, so check what a non-pharmacy store sees today.
- When someone picks a suggestion, the new store product is **linked straight away**. That's how the review list shrinks over time.
- "Go back to v11" publishes the old content as a new version.

**Never suggest a price from other stores.** With only a few clients, a "typical price" is really one competitor's price.

## 8. Export

- **Which products:** all, the current filter, or the selected ones.
- **What it's for** decides what goes in:
  - **Our own use:** everything.
  - **Sharing or selling:** no store data, and every field whose source doesn't allow sharing is left blank. The file lists the sources to credit.
- **File type:** Excel, CSV, JSON, `suggestions.ts`.
- Big exports run in the background and notify you when ready. Every export goes to the Activity Log.
- Keep NAFDAC numbers and barcodes as **text**, so Excel doesn't change them.

## 9. Phones

One component set, responsive. Tables become cards, and filters and export open as bottom sheets. The product opens as its own page, and review shows one item at a time. Tap targets are at least 44 px. Leave about 88 px at the bottom for the floating bubble. Importing can stay desktop only.

## 10. Phases

1. **Catalog:** tables, import of `suggestions.ts` with the checks above, new Catalog tab, product panel, edit, bulk actions, export, and the Duplicates list with merge and undo. Move the stock and PCN cards.
2. **Linking:** link store products, and the other three To review lists.
3. **Greenbook:** full import with the extra fields, ATC categories, regular re-check, Sources tab.
4. **Publishing:** versions, offline download, stop editing `suggestions.ts` by hand.
5. **Barcodes:** collect from store scans, then the 50-barcode test, then at most one or two outside databases.

## 11. Check before you start

1. Is each row on this page one store's product? How is "Store instances" worked out, and why do some products have 0 stores but still have a price?
2. Which columns do store products have today for category, NAFDAC number, barcode, strength and form?
3. How did the 412 NAFDAC rows get into `suggestions.ts`? Can we run it again with the extra fields, and does it follow the site's rules?
4. Which screens read `FORM_SUGGESTIONS`? It also holds categories, units, locations, states and banks. Those can stay in the app for now.
5. Do our terms let us use store product names and barcodes in a shared catalog? The file says part of it came from a client's inventory. If the terms don't cover it, fix them before phase 2, and remove the client's name from the code.
6. Who can open this page? It should be Super Admin only, checked on the server.

## 12. Done when

- [ ] Importing `suggestions.ts` shows the counts in section 5, and importing it again changes nothing.
- [ ] Undoing an import puts the catalog back exactly as it was.
- [ ] Linking, merging or archiving leaves every store's name, price, cost and stock unchanged. Covered by tests.
- [ ] Alaxin DS and Alaxin TS are never offered as "Link all", and neither are Zomal and Co-Mal.
- [ ] A field I edited survives the next Greenbook import.
- [ ] Searching a barcode, a NAFDAC number or a misspelled other name finds the product.
- [ ] A "Sharing or selling" export has no store data, and no field from a source marked as not shareable.
- [ ] After publishing, a device that syncs shows the new suggestion without an app update, and still shows it in airplane mode.
- [ ] A non-pharmacy store isn't offered prescription-only medicines.
- [ ] No card on the page shows a number nobody can act on.
- [ ] The table stays fast with 20,000 products. Counts come from the database, not from the loaded page.
- [ ] It looks right on phone and desktop, light and dark.
