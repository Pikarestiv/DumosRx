# DumosRx dashboard redesign: implementation brief

The designs are in this folder:

- `desktop/` and `mobile/`: `@2x` images of each screen
- `desktop/html/` and `mobile/html/`: the same screens as static HTML, for exact sizes, spacing and colours (buttons don't work in these files)
- Working version: the "DumosRx Dashboard redesign" canvas

| Screen | What it shows |
|---|---|
| `owner-dashboard` | An owner on a busy afternoon |
| `staff-dashboard` | Sales staff: their own numbers only |
| `owner-dashboard-morning` | Before the first sale, with nothing urgent |

The designs are mockups with sample data. Match layout, copy and behaviour using our existing components, icons and theme tokens. Don't copy the mockup markup. They were made without seeing the dashboard's code, so **push back** where something conflicts with how it works. Answer section 1 before you write code.

---

## 1. Check first and tell me

1. **Same time yesterday.** Can we total yesterday's sales up to the current time from the local database, offline?
2. **Items sold recently.** Can we count, locally and fast, the products that sold in the last 30 days? Section 4 depends on it. Test with 3,000 products and a year of sales.
3. **Other branches.** Does this device hold the other branches' sales, or only the cloud? "Branches today" depends on this.
4. **Expired batches.** Does the count skip batches with no stock left? It must.
5. **What sales staff see today.** I designed their view from the daily close design (15 Dec), not from the current screen. List anything on their current dashboard that this would remove.
6. **Online orders and parked sales.** Which permission and plan show each of them? Use the same rules here.

## 2. Header

- Keep the store switcher, date, ticking clock, assistant button, notifications and New Sale.
- **Greeting:** "Good morning" before 12, "Good afternoon" from 12 to 5 PM, "Good evening" after. Remove "Good noon".
- **Sync:** use the same header button the POS has, with the states from the Sync activity brief. Don't build a second one. Once it is on every page, remove the sync block from the sidebar, so there is one place to look.
- **Phone:** drop the New Sale button. The round cart button in the bottom bar already does this. The sync button sits beside the greeting.
- **Font:** headings and numbers are Inter, not the serif. Use tabular numbers for money.

## 3. Today

| Card | Value | Lines under it |
|---|---|---|
| Sales today | Today's sales, minus returns | "₦12,300 ahead of yesterday" (green, up arrow) or "₦4,000 behind yesterday" (grey, down arrow), then "34 sales · ₦2,543 average" |
| Profit today | Sales minus cost of what was sold | "25% of sales", "Before expenses" |
| Stock value | Stock at cost, shortened ("₦18.1m") | "At cost. Sells for ₦27.7m", "2,729 products" |
| How customers paid | One bar split by payment method | Each method with its amount |

- **Compare with yesterday up to the same time**, not the whole day.
- **Before the first sale**, show ₦0 and yesterday's full-day figure ("Yesterday: ₦112,600"). On phones, hide "How customers paid" until there is a sale.
- **Profit and Stock value** need "View financial reports (profit & margins)", because both show cost. Without it, leave those cards out. Don't show locked cards.
- If a sold item has no cost price, say so under Profit ("3 items have no cost price"), because the figure is too high.
- Methods keep the same colour every day: cash, transfer, card, on credit. Leave out methods with ₦0. A split payment counts under each method it used. A refund comes off the method it was paid back in, so the parts always add up to Sales today.
- Tapping Sales, Profit or the payment card opens today in Daily close. Stock value opens Inventory valuation, which has the full figure.
- There is no "Orders today" card. It counted completed sales, which is the "34 sales" already on the first card.
- **The faint bars are decoration.** Keep them clear of the label and the number, hide them from screen readers, and leave them off the small phone cards. If a number is too long to fit beside them (₦1,000,000 and up), hide the bars, not the number.

## 4. Needs attention (replaces Action Center)

One list, most urgent first. Show a row only when its count is above 0:

1. Expired batches still in stock (red icon)
2. Online orders to pack (blue)
3. Items sold in the last 30 days that are **out of stock** (amber)
4. Batches expiring within the shop's warning period, 60 days by default (amber)
5. Items sold in the last 30 days that are **low** (amber)

- **Why "sold in the last 30 days":** the current card says 1,815 items are low out of 2,729. Nobody can act on that. The full low-stock list stays in Inventory and Reports.
- The second line names the thing to act on: the value, the first two products, or the nearest date.
- Desktop: one outline button per row. Phone: the whole row is the button, showing three rows and then "Show 2 more".
- Each button opens the list **already filtered** to exactly those items, and the counts must match.
- Nothing to show: "Nothing needs you right now".
- The red badge on Inventory in the sidebar becomes expired + out of stock from this list (21 in the design), not "99+".
- Unsent changes don't belong here. The sync button covers them.
- Each row follows the user's permissions.

## 5. Quick actions, branches and activity

**Quick actions:** Scan, Add stock, Daily close, Reorder, Add expense, Reports. New Sale isn't here, because it is the blue button at the top (the round button on phones). "End of Day" becomes "Daily close", so the page has one name everywhere. Three per row on every screen, with no sideways scrolling. Hide any that the user has no permission for.

**Branches today:** only for people who have access to more than one branch **and** permission to see reports. A cashier who works at two branches must not see it. Each row: name, number of sales, total, and when that branch last synced. With more than 4 branches, show this one and the top three by sales, then "See all 13 branches". If the figures need the cloud and the device is offline, show the last known figures with their time.

**Recent activity**
- Group by day: TODAY, YESTERDAY, then "SUN 27 DEC".
- Say what happened, not an ID: "Sale: Viva Omo 180g ×2", "Return: …", "Purchase order to [supplier]", "New product: …". Then the payment method or status, and who did it.
- A minus sign and red text only when money went out, such as a refund.
- A purchase order that isn't received yet shows its amount in grey.
- A new product has no amount on the right. Its price goes in the second line.

## 6. Finish setting up

- One small card at the end: Business info, Expiry dates, Install DumosRx. Finished rows disappear, and the card goes when all are done.
- The ✕ hides it for this user on this device. Bring it back after 30 days if something is still unfinished.
- Owner and people who can manage store settings only.
- **Trial:** remove the permanent card. Show it as the first row here, only in the last 7 days, and only to people with billing access.

**"Did you know?" tip**
- Its own card, separate from setup: a title, one or two short sentences, a link that opens the feature, and "Next tip".
- Owner: directly under Quick actions. Sales staff: under To do on desktop, and last on phones.
- Reuse the existing tips. Shorten any whose text is over about 120 characters.
- The ✕ hides tips until the next day. Show one new tip a day, and skip tips for features the user has no permission for or has already used.

## 7. Sales staff

- Their own numbers only: Your sales today, and Cash taken with what was paid out.
- **To do:** online orders to pack and parked sales. With neither, hide the card.
- **Daily close** card, then their own sales today. Phones show four, then "See all 6".
- No profit, stock value, branch totals or setup card.
- Build this as the same page with permission checks, not a second dashboard. Managers get every section they have permission for.

## 8. Rules that must hold

1. Everything except other branches' figures works offline, from the local database.
2. The page shows its layout straight away, and numbers fill in. No full-page spinner.
3. Numbers update after a sale without a reload. Group bursts, so a big sync doesn't re-render the page hundreds of times.
4. The ticking clock must not re-render the rest of the page.
5. Totals here must equal Daily close for the same day.
6. Tap targets are at least 44 px. Small text has at least 4.5:1 contrast.

## Done when

- [ ] Sales, profit and payment split match Daily close for today, including after a return and a split payment.
- [ ] The four payment amounts add up to Sales today.
- [ ] Every Needs attention count matches the list its button opens.
- [ ] A sales staff account sees only its own sales. It never sees profit, stock value, branch totals or other people's sales, even when it works at two branches. The data isn't loaded for them either, not just hidden.
- [ ] A shop with one branch doesn't see "Branches today".
- [ ] In airplane mode the page loads with today's figures.
- [ ] A new shop with no products and no sales looks finished, not broken.
- [ ] Nothing scrolls sideways at 360 px wide.
- [ ] It looks right in light and dark mode, and in every colour theme.
