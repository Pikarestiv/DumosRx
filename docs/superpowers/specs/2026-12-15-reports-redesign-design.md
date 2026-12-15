# Reports section redesign (2026-12-15)

Source: `refs/UI-UX-focused-redesigns/Reports-redesign-150126-155851/` (Claude Chat design, made without
knowledge of this codebase). This spec records what the client build takes from it, what it changes,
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

### 02 Analytics

- Existing tab structure stays (Sales, P&L, Stock, Customers, Staff).
- Sales over time shows **daily** totals when the selected period is 92 days or shorter, and the
  existing monthly bars otherwise. Every day in the range gets a bar, so an empty day shows as
  zero sales, not a missing day.

### 03 / 04 / 05 Day closes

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

- **Recorded till closes (03, 04, 05):** counted cash by denomination, opening float, the transfer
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
