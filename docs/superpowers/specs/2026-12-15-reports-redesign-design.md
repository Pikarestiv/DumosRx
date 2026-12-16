# Reports section redesign (2026-12-15)

Source: `refs/UI-UX-focused-redesigns/Reports-redesign-150126-155851/` (Claude Chat design, made without
knowledge of this codebase). The folder now holds **revision 2** (filed 2026-12-15): `01-reports`,
`02-daily-close-owner`, `03-analytics`, `04-daily-close-staff`. Revision 1's `02-analytics`,
`03-day-closes-owner`, `04-close-today-staff` and `05-past-closes-staff` were removed: counting cash and
closing a till are out of scope, and a read-only Daily Close replaces them (owner view in `02`, a
read-only staff page reached from the staff dashboard in `04`). References below to "first-revision"
designs point at that removed set; git history still has them. This spec records what the client build takes from it, what it changes,
and what waits for backend work. Branch: `feat/reports-redesign`.

## What exists today (the baseline the design was drawn without)

- `/reports` is one page with tabs: Operational Reports (`ReportCenter`), Daily Close, Analytics &
  Insights (`BusinessIntelligenceDashboard`), Branches (`FleetOverview`). `view_reports` gates
  Reports and Analytics; Daily Close is open to everyone; Branches needs `manage_store_settings`.
- Six reports, all read from the device's local SQLite through `useReportExport().getRows()` and
  `REPORT_CONFIG`: Detailed Sales, Inventory Valuation (cost columns hidden without
  `view_cost_fields`), Profit & Loss (needs `view_financial_reports`), Customer Loyalty, Expense
  Categories, Top Sellers. Export (PDF/CSV) and Print need `export_reports`.
- Reports render as cards; "View" opens `ReportViewDialog` with its own filters, search and table.
- Daily Close is a computed per-day summary (`useDailyCloseData`). There is **no** recorded till
  close: no counted cash, no float, no per-cashier close, no reopen, no table for any of it on the
  client, the server or in sync.

## What gets built

### 01 Reports (All reports tab)

- Master-detail layout. Left: "Find a report" search, "Recent" chips, and the reports grouped by
  area (Sales, Inventory, Customers, Finance). Right: the open report inline, replacing the
  card grid and the View dialog. Below `lg` the list and the open report are separate screens with a
  back button; the selected report lives in the URL (`?tab=reports&report=sales`) so the browser
  back button and a shared link both work.
- Filters belong to the report: each report shows only the controls its query takes
  (`reportSupportsDateRange` / `reportSupportsSalesFilters`, unchanged). Snapshot reports show none.
- The period control is the existing `DateRangePicker`, which already has presets (Today, Yesterday,
  Last 7/30 days, This/Last month, ...) and a calendar where a single day is a valid range. That
  covers "presets plus pick a day".
- One "Print / Export" menu (Print, Download PDF, Download CSV) gated by `export_reports`.
- A freshness note on every report: "Data as of the HH:mm sync" plus "N changes on this device
  haven't synced yet" when the queue is non-empty, read from the existing sync queue count and
  last-sync time.
- A summary strip computed from the rows on screen (for example Detailed Sales: gross sales,
  transactions, average sale, refunds).
- A "Generated DD/MM/YYYY HH:mm · period · staff · method · store" line under the table.
- Payment method labels: "Credit" reads "On credit" and "Mixed" reads "Split", so a customer debt is
  never mistaken for a card.

### 03 Analytics (numbered 02 in the first revision)

- Existing tab structure stays (Sales, P&L, Stock, Customers, Staff).
- Sales over time shows **daily** totals when the selected period is 92 days or shorter, and the
  existing monthly bars otherwise. Every day in the range gets a bar, so an empty day shows as
  zero sales, not a missing day.

### Day closes (first-revision designs 03 / 04 / 05, since replaced)

- Nothing new is built beyond keeping the existing Daily Close tab. See "Deferred".

## Deliberate deviations from the design

| Design | Build | Why |
|---|---|---|
| Big serif "Reports" title and underline tabs | Keep the app header title, sr-only `h1` and the house pill tab nav | Every dashboard route uses that pattern; one page diverging would look like a different app. |
| "Close today" button in the header | Not added | There is no close action to run (see Deferred). A button that only opens a report would promise something the app can't do. |
| Branch filter on reports and analytics | Not added | Reports read the active store's local data; the store switcher already picks the branch. Fleet sync status per branch already lives in the Branches tab. |
| Header sync pill and sync sheet listing unsynced sales | Freshness note on each report only | The app already has a global sync indicator; a second one would compete with it. |
| Payment badges, items column, receipt numbers on Detailed Sales | Existing columns (Transaction #, Customer, Cashier, Payment Method, ...) | The design's columns need a per-sale item join the report doesn't do; the row already drills into the sale's items. |
| Total row under the table | Summary strip above the table | Same figures, one place, works for every report. |
| Excel download, Share on WhatsApp | PDF and CSV only | No xlsx writer is bundled; WhatsApp sharing needs a share-target flow per platform. |
| Analytics replaced by one overview page | Existing tabs kept, daily chart added | The current tabs hold P&L, stock and customer analysis the design doesn't have; dropping them loses features owners use. |
| "How customers paid" analytics card | Deferred | Needs a range-level split-payment aggregation; the only correct one today is day-scoped inside `useDailyCloseData`. |
| Recent runs with saved filters | Recent chips from the existing recent-downloads list, opening the report fresh | Uses data the app already keeps; no new storage. |

## Deferred (and why)

- **Recorded till closes (first-revision designs 03, 04, 05):** counted cash by denomination, opening float, the transfer
  and POS-slip checks, a variance note, per-cashier closes, owner-only reopen, staff past-closes
  list. All of it needs a new synced table (client schema, Laravel migration, push/pull), new
  permissions and backward-compatible handling for shipped clients. The README's assumptions
  (per-cashier till, ₦5,000 float) are unconfirmed and must be settled with the owner first.
- **"New" reports:** Near-expiry & expired, Low stock & reorder, Stock adjustments, Returns/refunds/
  voids, Day closes, VAT summary, Controlled drugs register, Prescriptions dispensed. Each needs a
  new query and config entry at minimum; the controlled drugs register needs a data model that
  doesn't exist. They are not shown as disabled "New" items, because a list of reports you can't
  open is noise.
- **Split payments counted under each method when filtering:** `salesFilterClause` matches
  `payment_method` exactly, so filtering by Cash excludes split sales. Counting the cash part means
  prorating totals per split in every report query; a change to report semantics, not layout.
- **Payment method breakdown on Analytics** (see table above).
- **"Sync now" inside the note:** the global sync indicator already owns triggering a sync.

## Round 2 (2026-12-15, after the user's decisions)

The "Deferred" list above is superseded where this section says so.

### The eight "New" reports: opinion and outcome

| Report | Verdict | Why |
|---|---|---|
| Near-expiry & expired | Built (snapshot) | `stock_batches.expiry_date` and quantity. Expired plus the next 90 days, soonest first, "Expired" / "Expires in N days", value at cost hidden without `view_cost_fields`. Batches without an expiry date are not listed (said in the empty state). |
| Low stock & reorder | Built (snapshot) | Same population and on-hand rules as the dashboard's low-stock alert (`getLowStockAlerts`): tracked products, reorder level > 0, expired stock not counted. Shows "Short by". |
| Stock adjustments | Built | `stock_movements` with `reference_type` `stock_adjustment` (manual) or `stock_audit` (stock counts): date and time, product, change, value at cost, reason, who. Sale, transfer, backorder and oversell movements are left out on purpose. |
| Returns, refunds & voids | Built as "Returns & refunds" | `returns` + `return_items` + the sale: items, amount, reason, who processed it. Voids are dropped: the POS never voids a sale (only a purchase-order receipt can be voided), so a "voids" column would always be empty. Date range only; staff and method filters would describe the original sale, not the return, so they are not offered. |
| Day closes | Folded into the Daily Close tab | It is the same data as the Daily Close tab; a second copy in the report list would be two ways to see one thing. |
| VAT summary | Built | `sales.tax_amount` per month, minus the VAT share of refunds (`total_refunded × tax / total`), "Sales incl. VAT" alongside. Months with no VAT are left out; the empty state says how to set the VAT rate. |
| Controlled drugs register | Deferred | Regulatory; the data can't produce an accurate register. Exact gap in `docs/FEATURE_ROADMAP_SPEC.md` ("Controlled drugs register"). |
| Prescriptions dispensed | Built (pharmacy stores only) | `prescriptions` with status dispensed/completed and `dispensed_at` in the period, patient, doctor, items, total. The person column is "Entered by" (`prescriptions.user_id`) because nothing records who dispensed. |

### Split payments

- A method filter includes a split sale under every method it used, and counts only that method's part. The part is `method splits / all splits`, with `change_given` taken off the cash splits first (splits record what was tendered). That share weights every sale-level money figure in every report and Analytics query (revenue, tax, COGS, refunds, returned COGS, uncosted revenue, top sellers revenue, cashier totals, daily and monthly bars). Counts are not weighted: a split sale is one transaction that used cash.
- No filter means a share of 1.0 for every sale, so totals are exactly what they were; no double counting.
- Detailed Sales keeps each sale's own Total (it is a list of sales) and adds a "Paid by Method" column only when a method is chosen; its summary totals use that column, and its Refunded total is prorated the same way.
- Top Sellers weights revenue but not units sold. Avg Price stays the real unit price.
- "Transfer" now also matches legacy `mobile` sales. "Split" still means sales paid more than one way.
- The same share logic fixed A-468: Daily Close counted the change handed back on an over-tendered split sale as cash in the drawer.

### How customers paid (Analytics)

Gross sales by method for the period, with split sales divided by the share above, so the buckets add up to total sales. Unknown or blank methods go under "Other or not recorded". It follows the staff filter but not the method filter (the card says so when one is set). It reads only this device's synced data, and Analytics now carries the same freshness note as the reports.

### Daily Close

The tab is a list of days for the period (default last 7 days, presets or a single day on the calendar): sales count, total, cash taken (split-aware, net of change), refunds and who sold. Opening a day shows the existing Daily Close summary for that day (`?tab=daily_close&day=YYYY-MM-DD`), with "All days" to go back and "Open today" as a shortcut. Counted cash, float, checks, notes and reopen are deferred: see `docs/FEATURE_ROADMAP_SPEC.md` ("Register configurations") and ACT-010.

### Tabs and Branches

Recommendation: three tabs, not two. Daily Close stays a tab because it is the only Reports surface sales staff see, and their path should not change shape for them. Branches moved into Analytics as a section, reusing the existing `/dashboard/stats` endpoint (status, last sync, total sales per branch); an offline branch's figure now reads "as of its last sync", or "Not synced" when there is none, never a bare number. The Analytics tab shows for `view_reports` or `manage_store_settings`, each part behind its own key. Old `?tab=branches` links open Analytics and scroll to Branches. Nothing new needs the server.

### Still deferred

- Recorded till closes (first-revision 03 counted parts, 04, 05; removed from the design in revision 2).
- Controlled drugs register.
- Excel and WhatsApp export, a "Sync now" button inside the note.

## Round 3 (2026-12-15): revision 2 of the design and the vetting fixes

### Built

- **Report tables:** money shows with the currency sign and separators, right-aligned, rounded by one shared rule (`formatReportMoney`, whole naira for NGN); a totals row (on mobile, a totals card) sums each report's total columns and says "Unknown" rather than a partial sum. Receipt numbers show short (`TXN-0EE664AB12CD` → `0EE664AB`; numeric `TXN-…` keeps its last 8 digits) on screen, full in CSV and PDF; the row still drills down on the full number. Detailed Sales shows date and time (DD/MM/YYYY HH:mm) and an Items column (per-sale join). Headers no longer wrap. PDFs carry formatted money; CSV keeps plain numbers for spreadsheets.
- **One period default:** `defaultReportRange()` (last 30 days, today counted) is shared by All reports, Analytics, Daily close and the date-range picker's "Last 30 days" preset.
- **Money rounding:** every Reporting Center surface (reports, Analytics, Daily Close and its lists) uses `formatReportMoney`.
- **Daily close (owner, design 02):** every day in the period, quiet days greyed with "No sales"; columns Day, Sales, Total, Cash, Transfer, POS / Card, On credit, Refunds, Paid out, plus a totals row; "View today"; summary says "Cash taken, before refunds". Opening a day shows the rebuilt day page: nine tappable numbers (total sales, cash, transfer, POS / card, on credit, refunds, cash expected in tills, profit before and after expenses), cards for how customers paid, sold by and top products, previous/next day arrows, DD/MM/YYYY headings, Print / Export. Sales numbers open the sales list filtered by method (split sales included), Refunds opens the refunds list, cash expected and both profits open the line-by-line calculation. The legacy "Daily Close Ready" banner with Backup / Cloud Sync buttons and the decorative card bars are gone (backup and sync live in Settings and the sync indicator). Cash expected leaves opening floats out (they are not stored).
- **Profit visibility on the day page** now follows `view_financial_reports` (was "everyone but sales_staff"). Managers and auditors hold that key by default, so they keep seeing profit; a custom group without it no longer does. Open question logged as ACT-011.
- **Analytics (design 03):** the repeated five-card row is gone; each tab has its own headline numbers. Sales: net sales, average sale, best day, refunds; busiest times as three-hour clock ranges (e.g. 12:00–15:00); the category card hides while everything is Uncategorized. Profit: P&L statement plus "Where each ₦100 of sales went" (no donut); the trend chart is hidden with fewer than 3 months. Stock: stock value at cost (cost permission) and at selling price, out of stock (+ running low), expiring in 60 days, "Needs restocking" with "Out of stock" / "Low" / "Oversold" labels, and "Expiring soon". Customers: who bought, sales to named customers, walk-in sales, owed; says plainly when most sales are walk-ins, no red 0% or period arrows. Staff: sales, total, average, refunds given, discounts, cash paid out.
- **Low stock & reorder** now lists every tracked product with nothing on hand, even with a reorder level of 0, with a Status column.
- **Header and sidebar:** the clock shows HH:mm and ticks every 15 s; the sidebar's "Last synced" uses a compact age ("5 min ago") with the full time on hover.
- **Staff Daily Close (design 04):** a read-only `/my-day` page gated by the existing `run_daily_close` permission (sales staff hold it by default; permission groups already sync it, so no server change). It shows only the signed-in person's sales, refunds on those sales and cash they paid out: takings by method, cash from their sales to hand in, their sales list, previous/next day plus a date picker, Print, and "Send to owner on WhatsApp" (a `wa.me/?text=` link built from `WHATSAPP_SHARE_URL`). Staff without `view_reports` reach it from the sidebar and the dashboard's End of Day action; owners keep the Reporting Center tab. Old `/reports?tab=daily_close` links still work.

### Deviations from revision 2, and why

| Design | Build | Why |
|---|---|---|
| Underline tab style for the Reporting Center | Kept the existing filled pill tabs and their labels | Not adopted at the user's request. |
| Staff drawer figure adds a ₦5,000 float | Shows "cash from your sales" and says the float isn't recorded | No float is stored anywhere; inventing ₦5,000 would be wrong for most stores. |
| Daily close list Staff and Branch filters | Not added | The day data isn't staff-filterable for the owner view yet, and branch is the store switcher. |
| Daily close list Print / Export | Day page has Print / Export; the list doesn't | The existing export is per day. |
| Staff table "Voids" column | Omitted, and the card says why | The POS never voids a sale, so it would always be 0. |
| Sold by in the day list | On the day page only | Matches the design; the list stays one row per day. |
| "Send to owner on WhatsApp" attaches a PDF | Sends a text summary | `wa.me` links carry text only. |
| Excel export, Branch section in the sales tab | Not built | No xlsx writer; Branches lives at the bottom of Analytics. |

### Vetting points checked and left as they are

- **Inventory's 99+ badge** is intended: it counts low-stock, expired and expiring-soon items, capped at "99+". A store with more than 99 such items sees 99+.
- **"Smoke test return"** in a live store's refunds list is test data, not code. Nothing touched.

## Round 4 (2026-12-15)

- **Daily Close opens on today's close.** `/reports?tab=daily_close` shows today's day page (nine tappable numbers, previous/next arrows); "All days" opens the list (`&view=days`), which keeps its period picker, greyed quiet days and totals row, and has "Back to today" instead of "View today". `&day=YYYY-MM-DD` still opens that day; a future or malformed day falls back to today. Every move is a history push, so back/forward walk today → other days → list as visited. Reason: most visits ask "how did today go?", the arrows cover yesterday, and the list is for scanning a period. Old links and the dashboard End of Day action land on today without change. Staff `/my-day` already landed on today.
- **Product names follow the till's capitalisation rule everywhere they show on screen in the Reporting Center** (Analytics stock lists, top products, Daily Close day page and sales list, report tables). Exports keep their existing behaviour.
- **Analytics card footers:** the report link sits pinned to the bottom of every card, empty or not; an empty message centres in the space above it.
