# DumosRx Reports redesign (Dec 2026)

UI/UX reference for revamping the Reporting Center. This is a design reference, not production code: rebuild it in the app's own components (Next.js / React Native), don't copy the markup.

## Folder layout

```
NN-design/
  web/     PNG screenshots at 2x (1440px wide, so 2880px images) + NN-design-web-html.zip
  mobile/  PNG screenshots at 2x (390x844, so 780x1688 images) + NN-design-mobile-html.zip
```

Each HTML zip holds:
- `index.html`: the design, still clickable. Unzip and open it in a browser; no server or internet needed.
- `_<state>.html`: the same page opened straight on each state shown in the PNGs (sheets, menus, steps).
- `source/*.dc.html`: the original design file. The `<script data-dc-script>` block at the bottom holds the sample data, the filter logic and every state. **Read this first:** it is the clearest spec.
- `dc-lite.js`: a tiny renderer that makes the page work without the design tool. Not part of the design.
- `fonts/`: Inter and Source Serif 4 (the serif page titles).

## The designs

| Folder | Who | What it shows |
|---|---|---|
| 01-reports | Owner / manager | A list of reports grouped by area, with the open report beside it on web and on its own screen on mobile. Each report has only the filters that apply to it. Print and export are one menu; on mobile it's a bottom sheet. |
| 02-analytics | Owner / manager | Headline numbers, daily sales chart, sales by payment method, by staff and by product, and the sync status of each branch. |
| 03-day-closes-owner | Owner / manager | Every till close in a period. "Or pick a day" date picker; tap a close to see its full summary (who closed it and when, payments, expected vs counted cash, the note). Owner can reopen a day. |
| 04-close-today-staff | Sales staff | Close today as its own page, reached from the staff dashboard. Staff have no Reports access. Steps: review, count cash (by note or enter a total), confirm, closed. |
| 05-past-closes-staff | Sales staff | Staff see their own till's past closes only: a "Jump to a day" date picker plus a recent list. Closed days are read-only. |

## Decisions worth keeping

- **Filters belong to the report, not the page.** Stock reports (Inventory valuation, Near-expiry, Low stock, Balances) are snapshots, so they show "As of" etc. instead of a period, staff and payment method.
- **The Period filter has presets plus "Or pick a day"** (the phone's own date picker on mobile). A single day works in every period-based report.
- **Sync is visible everywhere.** Header pill ("2 waiting to sync" / "Cloud active"), a note on every report ("Data as of the 2:43 PM sync…"), a sync sheet listing unsynced sales and branches, and a "Generated … · filters" line that exports and printouts also carry.
- **An offline branch shows as "not synced", never as ₦0.**
- **"Split" payments count toward each method they used**, so filtering by Cash includes the cash part.
- **"On credit" means a customer owes you.** It's not a credit card, so it never sits next to "Card" without that label.
- **No decorative charts:** every bar is real data.
- **Empty states explain why and what to do** ("VAT isn't set up… Set up VAT").
- **Closing a till** needs the cash counted, both checks ticked (transfer seen in the bank app, POS slip total), and a note when the count is off. It works offline. Only the owner can reopen a closed day.
- **Mobile** uses the app's existing header (store switcher, serif title, sync pill, AI / bell / avatar) and bottom nav (Home, Inventory, the centre cart button, Customers, More). Reports sits under More. The close flow hides the bottom nav so nobody taps away mid-count.

## Assumptions to confirm before building

- Closing is per cashier's till, not one close for the whole store.
- Opening float is ₦5,000.
- The reports marked "New" (Near-expiry, Low stock, Stock adjustments, Returns/refunds/voids, Day closes, VAT, Controlled drugs register, Prescriptions dispensed) are proposals. They need backend support.
- Every number is sample data built from real product names; totals add up across reports. Customer names are placeholders ([Customer A]).
