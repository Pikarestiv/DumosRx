# DumosRx Reports redesign (Dec 2026, revision 2)

UI/UX reference for revamping the Reporting Center. This is a design reference, not production code: rebuild it in the app's own components, don't copy the markup.

## Folder layout

```
NN-design/
  web/     PNG screenshots at 2x (1440px wide, so 2880px images) + NN-design-web-html.zip
  mobile/  PNG screenshots at 2x (390x844, so 780x1688 images) + NN-design-mobile-html.zip
```

Each HTML zip holds:
- `index.html`: the design, still clickable. Unzip and open it in a browser; no server or internet needed.
- `_<state>.html`: the same page opened straight on each state shown in the PNGs.
- `source/*.dc.html`: the original design file. The `<script data-dc-script>` block at the bottom holds the sample data and every calculation (what "cash expected", "profit after expenses", etc. are made of). **Treat it as the spec.**
- `dc-lite.js`: a tiny renderer that makes the page work without the design tool. Not part of the design.
- `fonts/`: Inter and Source Serif 4.

## The designs

| Folder | Who | What it shows |
|---|---|---|
| 01-reports | Owner / manager | Grouped report list with the open report beside it on web and on its own screen on mobile. Each report has only the filters that apply to it. Print and export are one menu; on mobile it's a bottom sheet. |
| 02-daily-close-owner | Owner / manager | **Read-only.** All days in the period, quiet days included, with takings by payment method. Open a day to get its own page with 9 tappable numbers (total sales, cash, transfer, POS/card, on credit, refunds, cash expected in tills, profit before and after expenses). Each opens what's behind it: the sales list, filterable by method, or the calculation line by line. Step to the previous or next day with the arrows. |
| 03-analytics | Owner / manager | Five sub-tabs (Sales, Profit, Stock, Customers, Staff), each with its own headline numbers. No repeated decorative card row. |
| 04-daily-close-staff | Sales staff | **Read-only.** Reached from the staff dashboard; staff have no Reports access. Shows their own sales only: takings by payment method, what should be in their drawer, the day's sales, a previous/next day switcher plus date picker, print, and "Send to owner on WhatsApp". |

Counting cash and closing the till are deliberately left out for now.

## Decisions worth keeping

- **Filters belong to the report, not the page.** Stock reports are snapshots, so they show "As of" instead of a period.
- **Every Period filter has presets plus "Or pick a day"** (the phone's own date picker on mobile).
- **Sync is visible everywhere.** Header pill, a note on every report or day, a sync sheet, and a "Generated … · filters" line that exports and printouts also carry.
- **An offline branch shows as "not synced", never as ₦0.**
- **"Split" payments count toward each method they used.**
- **"On credit" means a customer owes you;** it's shown in amber.
- **Every chart and bar is real data. Empty states explain why and what to do.**
- **Analytics notes:**
  - Profit uses a P&L statement plus "Where each ₦100 of sales went"; no donut.
  - Stock shows what needs restocking and what expires soon. Category charts stay hidden while everything is Uncategorized.
  - Customers is honest about walk-ins instead of showing a 0% repeat rate.
  - Staff shows refunds, discounts, voids and paid-outs (useful for spotting losses).
- **Mobile** uses the app's header (store switcher, serif title, sync pill, AI / bell / avatar) and bottom nav (Home, Inventory, the centre cart button, Customers, More). Reports sits under More.

## Assumptions to confirm

- "Cash expected in tills" (owner) leaves opening floats out. The staff page adds the ₦5,000 float to show what should physically be in the drawer.
- Reports marked "New" need backend support.
- Every number is sample data built from real product names; totals add up across screens. Customer names are placeholders ([Customer A]).
