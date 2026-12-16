# 📖 DumosRx: Complete System Features Guide

Welcome to **DumosRx**! This guide outlines everything our comprehensive retail management system can do for your store. Whether you have a single pharmacy or a chain of retail outlets, DumosRx is built to keep your business running smoothly, even without an internet connection.

---

## 🏗️ 1. The DumosRx Advantage

DumosRx is designed as an **offline-first** platform. This means your cashiers can continue to sell products, manage inventory, and serve customers even if your internet goes down.

The system consists of two main parts working together:

1. **The Desktop POS App:** Installed on your store's computers. This is what your cashiers use every day to ring up sales and manage stock. It works 100% offline.

2. **The Cloud Dashboard:** Your command center on the web. You can log in from your phone or laptop anywhere in the world to see your store's performance, manage staff, and handle billing.

Whenever the internet is connected, the Desktop POS automatically synchronizes its data with your Cloud Dashboard in the background!

---

## 💻 2. The Desktop POS App (For Your Store)

The desktop application is built for speed, reliability, and ease of use. It contains all the tools your staff needs to run the store efficiently.

### 🛒 Point of Sale (POS) & Checkout

**Fast Checkout:** Quickly search your catalog or use a barcode scanner to ring up items.

**Barcode Scanning:** A plug-in (USB or Bluetooth) scanner set to send Enter or Tab after each code works from anywhere on the POS screen, so cashiers never have to click back into the search box first. Scans are ignored while a dialog is open or another field is being typed in. On phones and tablets, the camera scanner starts straight away once camera access has been allowed. A scanned code must match a product's barcode or batch number exactly; if nothing matches, the cashier sees "No product found" and the cart is left unchanged.

**Split Payments:** Customers can pay with a mix of Cash, Card, and Bank Transfers on a single receipt. The system automatically calculates any exact change needed.

**Smart Suggestions:** The system intelligently recommends related products (like suggesting Vitamin C when a customer buys Antibiotics) to help increase your sales.

**Missing Product Log & Arrival Alerts:** Cashiers can log out-of-stock products requested by customers, optionally attaching the customer's name, phone number (auto-filled when selecting a saved customer), and any deposit or urgency note. Procurement displays clickable `tel:` call links, and as soon as a purchase order containing that item is received, DumosRx prompts staff to call the waiting customer.

**Customer Profiles & Loyalty System:** Save customer details, track chronic conditions, and automatically award points using our built-in **Customer Loyalty Program** (e.g. earn 1 point for every ₦1000 spent).

**Customer Debt Ledger:** A dedicated dashboard to track sales made on credit to trusted customers, including a repayment logging system.

**Park Transactions:** Put a customer's cart on "Hold" if they need to grab another item, allowing you to serve the next person in line.

**Custom Receipts:** Print thermal receipts customized with your store's logo and details, with the logo shown above or beside your store name — whichever you prefer. Print a formal **Tax Invoice** variant that adds your store's tax/VAT number to the header, for customers who need one for their own records. Not printing to a till roll? Switch the device to **A4** and the same receipt lays itself out across the full width of the page — the format to use when a customer files your receipt as an invoice. Paper size is remembered per device, so the counter can stay on its roll while the back office prints A4. Receipts print short by design: lines that would only repeat a figure you already have — a sub total identical to the total, a "total paid" with no change to report — are left off, and the barcode at the foot can be switched off entirely under **Settings → Receipt**. The footer message starts as "Thank you for your patronage!" and is yours to rewrite or clear — an empty footer prints nothing at all. A tax invoice always carries its tax number, and the totals a customer needs in order to check what they paid are never hidden.

**Proforma Quotes:** Give a customer a price breakdown for their shopping list before they commit — no sale is recorded and no stock leaves your shelves until it's actually charged.

**Reseller Sales & Store Markups:** Selling above your normal price? Mark the sale up and choose why: for an independent reseller who found their own client (the system works out their commission automatically, a percentage of the markup set once in Settings, for you to pay out whenever they collect it), or as a markup your store simply keeps for itself, with the money going straight into your books instead of sitting around waiting to be settled. Either way it's clearly badged and filterable in your sales history, so you can always tell the two apart. Turn this on for your staff in Settings → Checkout (off by default).

**Sold Above / Below List Price:** Reseller sales may now be priced below the normal price as well as above it. Every sale line remembers the normal (list) price it was rung up against, and wherever the sale shows (sales history, the dashboard feed, daily close and the transaction details) a green `+` or red `Price cut −` badge shows the total charged above or below list; opening the sale shows the list price and per-unit difference on each line. Customer receipts do not show it. Sales recorded before this existed have no list price and show no badge. Returning goods from a reseller sale lowers the markup and any unpaid commission to match what was actually kept; if the commission was already paid, the return screen warns how much the reseller owes back and the sale records it.

**Split-Quantity Customer Returns & Disposition:** When a customer returns products, staff can choose per item how many units are suitable to put back on the shelf (restocked) and how many must be discarded/written off (e.g. unsealed, compromised, or damaged). The customer is refunded in full. Sound units return to their original FEFO batches in exact layer order (or a traceable RETURN batch for spot-sourced items) restoring their exact acquisition cost basis, while discarded units are written off from the corresponding batch layer as damage losses (with null batch ID to prevent double-deducting physical shelf inventory) and synchronised across all devices with zero valuation discrepancy.

**Services Alongside Products:** Sell walk-in services (a haircut, a massage, a consultation, a repair) on the same receipt as physical goods. Services are kept in their own catalog under **Inventory → Services**, where staff with the *Manage Products & Categories* permission add and edit them and staff with *Delete Products* remove them; everyone else can view the list. On the till, the **Services** tab sits beside Products and uses the same search bar. A service never has stock, never blocks a sale, and never touches batches, stock movements or cycle counts. The receipt and sales history keep the name and price the service was sold at, so later catalog changes never rewrite past sales. A held cart keeps the agreed service price when recalled, and tells the cashier if the catalog price has changed or the service has been switched off since. Services can be returned and refunded on their own or with the products on the same sale, in as many goes as needed; the sale only shows as fully refunded once every product and every service unit is back. A service refund is the unit price times the quantity returned, the same way product return lines are valued; tax and sale-level discounts are not re-apportioned onto it. Update every till before selling services: an older till does not see services, held carts containing a service, or service lines on a receipt, and the server stops it from marking such a sale fully refunded. Guide: `/guides/service-sales`.

**Services Work Like Products:** The Inventory → Services table sorts by any column header. On the till, the Services tab uses the same category buttons as Products and each service tile shows its category's icon. In Recent Sales, the Sale Type filter has Product and Service (a sale with both appears under each), and customer names are shown capitalised. Adding, editing and removing a service is written to the Activity Log; a price change records the old price beside the new one.

**Sell Beyond Recorded Stock:** Goods on the yard but not yet entered? Turn on **Allow sales beyond recorded stock** in Settings → Checkout (off by default, available on every plan) and the till lets staff sell more than the system shows. The cashier sees a warning ("Only 3 in stock. 2 will be recorded as owed until stock is received."; staff who are not allowed to see stock numbers get the same warning without the numbers), and the extra units are recorded as owed. When the purchase order is received, the owed units are paid off first and only the rest goes on the shelf, and the receive screen says so ("5 already sold before this delivery. 15 will go on the shelf."). The earlier sales are then re-costed at what the delivery actually cost, so profit already reported for the days they were sold **will change** to the true figure. Owed units keep showing on the dashboard's Action Center and in the stock alerts until a delivery settles them, and the cycle count warns before you count an item with owed units, because counting before receiving would count the delivery twice. An online order you choose to fulfil past stock is recorded as owed in the same way. Update every till before switching this on: older app versions keep refusing sales at zero, and they do not settle owed units when they receive stock.

**Menu-Item Availability, Made-to-Order Dishes & Linked Add-Ons (Restaurant Phases 1A & 1B):** Restaurants can choose **Restaurant** as their business type, pick **Made fresh** (instead of **Packaged or bottled**) for freshly made dishes with zero shelf batches, and group multiple portion sizes under the same **Size group** so sizes share one online listing slot. Extras like cheese or toppings are added as an **Add-on** (the product form asks "What are you adding?") and linked onto dishes with optional per-dish prices, or created and linked in one step with **Create a new add-on** (plus quick **Copy add-ons** and **Apply to menu section** helpers). Cashiers toggle any POS card **Sold out**, configure extras via the POS add-on picker (standalone add-ons are blocked on click, barcode scan, recall, and checkout), and handle partial or linked returns with cumulative refund caps. Online customers customize dish extras from the storefront card without cluttering main menu slots, with nested summaries in cart, checkout, order confirmation, and WhatsApp messages. Receipts keep a snapshot of the dish name and size at sale time, and profit shows as unknown rather than 100% when no cost is recorded.

### 📦 Inventory & Stock Management

**Product Catalog:** Manage your entire list of products, including brand names, generic names, strengths, and NAFDAC regulatory numbers. Price, stock count, reorder level and category can be edited in place: tap the value, type, then Enter or the tick to save. Clicking away with nothing changed just closes the cell; clicking away after a change keeps it open, marked unsaved, until you save or cancel, so nothing changes by accident. If you try to leave the page (a link, the Back button, or closing or refreshing the tab) with a change still unsaved, you are asked first.

**NAFDAC Greenbook Prefill & GTIN ↔ NAFDAC Bridge:** Pharmacies have offline access to the synced NAFDAC Greenbook reference catalog (`nafdac_catalog` in local SQLite, snapshot-pinned and delta-synced from `GET /api/v1/app/catalog/nafdac` and updated via idempotent `php artisan catalog:import-nafdac`, which propagates delisted items as `Withdrawn` only when `--full` is passed). When adding a product, staff can search by product name or type a NAFDAC registration number (with or without hyphens or `NAFDAC REG. NO.` prefixes, e.g. `A41234` or `A4-1234`) in either the **Name** or **NAFDAC Number** field, pick from 1-to-many pack/strength matches without overwriting already-typed fields, and see an exact-match soft Greenbook status badge (`Active`, `Ongoing Renewal`, `Expired`, `Withdrawn`, or `Not found in Greenbook snapshot`) without blocking saves. Matches drop down as you type in both fields (the NRN shown first with the matched part highlighted); a pick fills only empty fields, a summary line under Name says what was filled with Undo, and an "In Catalog" pick offers *Open product* instead of a duplicate. A valid GTIN typed or scanned into Name or Barcode is looked up automatically, and one with no match moves to the Barcode field. Scanning or entering a barcode alongside a disambiguated NAFDAC record records the store-verified `{ barcode, store_id, greenbook_product_id }` bridge (`POST /api/v1/app/catalog/nafdac/barcode-link`, queried via `GET /api/v1/app/catalog/nafdac/barcode-lookup?barcode=...` with `manage_products` RBAC and demo/impersonation isolation) for consensus 1-scan barcode prefills.

**Product Details Panel:** Selecting a product in the Catalog opens a panel with Edit, Adjust stock and Add to order up top (Add to order opens a new purchase order with the product already on a line), then Details, Batches and Movements tabs. Details shows In stock, Selling price, Avg cost (with a 'From N batches' link into the cost breakdown) and Margin, a Pricing table comparing profit and margin at the average cost and at the last cost, Stock & expiry (next expiry and when the product was last counted), and the product's identifying details. Movements shows each change with the date and time, leaving out fields that were never filled in. Staff without permission to view cost do not see cost or margin figures. Guide: `/guides/product-details-panel`.

**Product Images:** Give each product one photo from its details panel in the Catalog (Upload, Replace, Remove). Photos are shrunk on the device before uploading, then shown in the catalog list, on the POS product tiles and on your online store. Changing a photo needs an internet connection; everything else about the product still saves offline. Tills keep the photos they have shown for offline use, and fall back to the category icon when a photo is not available. Slower tills can switch POS images off under Settings > Register Configs.

**Barcode Labels:** Print price-and-barcode stickers for any product from the Catalog (right-click a row and choose **Print barcode label**, or **Print Labels** in a product's actions menu). Type the number of labels or tap a preset (1, 10, 24, 48), up to 500 per print. Choose the paper: a **Label roll** prints one 50 × 25 mm label per page for a thermal label printer; an **A4 sheet** packs 24 labels to a page (3 × 8 grid of 63.5 × 33.9 mm, the common 24-per-sheet sticker size) with no paper wasted between them, and **Start at position** skips the stickers already used on a partly used sheet. The dialog shows how many labels and sheets the job uses, and warns when a barcode is too long to print scannably on the chosen label (a product without a barcode prints its long internal ID, which never fits a 50 mm label). A barcode with characters a label can't encode, such as an accented letter or a currency sign, also prints the internal ID, and the dialog says so. The paper choice is remembered per device. Print at 100% scale with "Fit to page" off so the labels line up with the stickers. Product names follow the store's display-caps setting on screen and on the label. **Many products at once:** on the desktop Catalog, use the search and the Category or Inventory filters to narrow the list, then tap **Print labels** beside the search box. You get one label per product shown (set **Labels per product** to print more), packed across the A4 sheet so a single sheet carries many different products, up to 2000 labels in one job. Products with no barcode, or one that cannot be printed, print their long internal ID and are counted in the dialog. Guide: `/guides/barcode-labels`.

**Batch & Expiry Tracking, Dead Stock & Drug Recall Traceability:** Never lose money to expired goods again. The system tracks exact batch numbers and expiry dates of every item in your store. Inventory Overview highlights **Dead Stock** (exact cash trapped in products with zero sales over 30, 60, or 90 days) and **"Will Expire Before Sold"** batches (comparing FEFO cumulative shelf stock against your 30-day sales velocity). For patient safety and regulatory recalls, **Trace Recall** lets you look up any batch/lot number to see remaining shelf units to quarantine alongside every customer, phone number, receipt, and prescription dispensed from that batch, with refunded units shown as returned so a customer who brought the pack back is not counted as still holding it. Guide: `/guides/dead-stock-and-batch-recall`.

**Profit Uses the Real Batch Cost:** Each sale is costed at the cost of the batch it actually sold from, in first-to-expire order, so a line that empties a ₦600 batch and starts a ₦800 one records both. Profit therefore moves with the batch you are selling from instead of a running average. Units the shelf did not hold, and batches received without a cost, are costed at the last price you actually paid for the product (its Last Bought Price), or at its average if it has never been received with a cost. Units sold while you sell past recorded stock are costed at the average until the delivery that pays them off re-costs the sale. Sales made before this update, and sales from tills not yet updated, keep the average they were recorded with.

**See What a Product Costs:** In the Catalog, click a product's cost to open its cost breakdown: every batch behind it with the date and time it was received, the purchase order it came from, lot, expiry, units left and cost, with the batch that sells first marked. Sold-out batches are tucked behind a toggle. The bottom line spells out the average (for example "Average 670 = (13 x 650 + 2 x 800) / 15 units") and the last cost you received the product at. Staff without permission to edit cost see the breakdown read-only. Guide: `/guides/cost-breakdown`.

**Edit a Batch (Cost, Expiry, Lot, Manufacture Date):** Typed the wrong cost, expiry, lot number or manufacture date when receiving, or never entered an expiry? Tap the one pencil beside the batch (in the cost breakdown, or on the product's Batches tab), or Add/Edit beside Next expiry on the Details tab. One form holds the cost per unit, lot number, expiry date and manufacture date; change what is wrong and tap Save changes. Dates are typed or picked as DD/MM/YYYY, clearing one removes it, a manufacture date cannot be after the expiry, and an expiry in the past is allowed so an expired batch can be corrected. Changing the cost shows, as you type, the average cost, stock value and profit per unit before and after, asks for an optional reason (typo at receiving, supplier invoice corrected, other), and warns about a cost of 0, a cost far from your other batches (an extra zero), and an earlier batch that will sell before this one. Sales already made keep the cost they were sold at, and the purchase order and amount paid are untouched. Quantity is still changed from Adjust stock. Expiry alerts, the Next expiry card, which batch sells first, stock value and the average update straight away, the change syncs to your other tills, and it is recorded in the Activity Log and the product's History with the old and new values and who made it. One permission, Edit Batch Details, governs all of it (on by default for Admin, Manager and Specialist groups; any group that could correct costs keeps it). Staff without View Cost & Margin Fields can fix expiry, lot and manufacture date but never see a cost. Guide: `/guides/correct-batch-cost-price`.

**Stock Adjustments:** Easily log and track write-offs for lost, stolen, or damaged goods. In-progress adjustment entries are store-scoped and saved automatically into local SQLite (`stock_adjustment_drafts`), so switching branches or answering another till preserves any staged items and reason notes without risk of data loss. An oversell (a sale of units the stock ledger did not hold) also appears here as an "Oversell" entry: the stock-in the ledger was missing, so the next count records only what the counter sees. The dashboard's oversold alert means a batch that still owes units today.

**Cycle Count (Stock Audit):** Count the shelves against the system without waiting. Cycle Count opens your cached product catalog immediately while refreshing latest stock from the cloud in the background, then tells you whether and what changed once the sync finishes (offline it counts against the till's last sync, and if an online sync fails it offers Retry or a confirmed "Count anyway"). Turn on **Blind Count** whenever you want counters to enter shelf figures without seeing system quantities, differences, or variance colors. Scan any barcode, batch, or GS1 2D pack with a USB/Bluetooth scanner or camera to jump straight to that product's `Counted Qty` box (with `+` / `−` steppers and bulk-unit conversion reminders, never auto-adding `+1`). Filter by **Location** (supporting products stored across multiple shelves/bins), Category, Counted, Not Counted, or Qty Differences. **Avg. Cost Price** and **Selling Price** sit in compact read-only cells with pencil icons that open the Batch Cost Breakdown and Edit Product modals in place with the price input focused automatically. An in-progress count is saved per store in local SQLite (`stock_audit_drafts`), only changed rows post on submit, and filtered sheets can be printed or exported as CSV/XLSX/PDF. Guide: `/guides/cycle-count`.

- **Multi-Till Cloud Backing & Fencing:** Cycle counts are backed to cloud audit sessions (`audit_sessions` and `audit_session_items`) with a single-editor renewable 5-minute lease and 60s background heartbeat. Other devices in the same store inspect progress in read-only mode, seeing the active till's name and counted tally.
- **Atomic Store Locking & Session Takeover:** Store-level locking (`Store::lockForUpdate()`) strictly prevents concurrent duplicate sessions per store. If a counting device fails or changes hands, another till can explicitly take over the session; takeover increments the fencing `lease_version`, atomically invalidating superseded leases (HTTP 409) while preserving local counts on the older till without silent data loss.
- **Sync-Confirmed Completion Lifecycle:** Local submission via `submitStockAudit()` updates SQLite and queues delta sync immediately to prevent blocking offline tills. Cloud session marks `completion_pending_sync` with `submitted_stock_audit_id`, transitioning to `completed` once the sync engine delivers the reconciled `stock_audits` records to the cloud.

**Procurement & Supplier Intelligence:** One screen for every purchase, and it saves itself. Create Order opens straight on the item list; each line displays inline **Supplier Price History** (what you last paid and from which vendor, plus your cheapest historical supplier) and, for multi-branch stores, flags when another branch has slow-moving or near-expiry stock with a 1-click **Transfer Instead** shortcut. When receiving stock, scanning a GS1 2D DataMatrix pack into the Batch/Lot field automatically fills both the batch number and expiry date, and receiving an item that a customer requested immediately prompts staff to call them. Receiving shows a summary first; a receipt booked by mistake can be voided while its stock is still on the shelf, and an order the vendor will not finish can be closed short so you only owe for what arrived. A purchase order never changes a selling price: each line shows the product's price read-only, with a pencil to edit the product (auto-focusing the field you clicked) and an amber note when the cost is at or above the selling price or higher than last time. Guide: `/guides/po-intelligence-and-requested-items`.

**POS Spot Sourcing (On-the-Spot External Sourcing in Cart):** When a customer needs an out-of-stock item and staff can immediately get it from a neighboring pharmacy or partner shop:
- Cashiers can tap an out-of-stock product tile, or click "Source outside" on a cart line, to open the Spot Source dialog. The cart line offers it only when the quantity exceeds the stock on hand (out of stock, or short), which can only happen when the store allows sales beyond recorded stock; otherwise the out-of-stock product tile is the way in (never for services, and not when the cart holds exactly the shelf stock).
- Staff enters the agreed purchase cost (what was paid to the neighbor) and whether it was paid from the **Cash Drawer** or on **Owner Credit / Paid Externally**.
- **Net shelf stock is zero:** It does not deduct existing batches or create phantom negative stock or backorders.
- **Instant profit accuracy:** The true cost price is saved on the sale line, giving you 100% accurate profit reports instantly.
- **Automatic register cash balance:** If paid from the Cash Drawer, Daily Close subtracts the payout from Net Cash Expected (from the sale's spot-sourcing record, not an expense row), so physical cash reconciles without manual notes and profit is not counted twice.

**External Stock Sourcing (Unlinked Stores & Partner Sourcing via Procurement):** For larger batches collected from an unlinked sister branch or partner store before sales:
- The sale is booked under the selling store (customer receipt issued for full price).
- Sourcing is entered as a purchase received on the spot from the supplying store (treated as a supplier) at the agreed cost price.
- Can be combined with Sell at Zero Stock: cashiers sell the collected stock first, and receiving that purchase later settles the backorder and re-costs the sale line.
- The selling store retains the gross margin (Retail Price − Sourcing Cost).
- If cash is paid immediately to the partner store or runner from the till drawer, an Expense is recorded (Category: Stock Sourcing / Purchase, Payment Method: Cash) to reconcile Net Cash Expected in Daily Close without register discrepancies. If sourced on credit, the payable balance is tracked in the Supplier Debt Ledger until settled.

**Borrow Stock Between Branches:** Running low on something and the owner isn't around? A cashier can pull stock in from another one of your branches right from the checkout screen — it moves immediately, and is flagged for you to review afterward. You decide who's allowed to do this: managers and admins always can, and you can choose whether to extend that to regular staff too (Settings → Multiple Stores, off for staff by default).

**Supplier Debt Ledger:** Track goods received on credit from your suppliers, manage your business cash flow, and log partial or full payments against outstanding purchase orders.

### 🏥 Clinical Prescriptions (For Pharmacies)

**Prescription Registry:** Digitally record and track customer prescriptions.

**Refill Reminders:** The system alerts your cashiers when a chronic patient is due for a refill.

### 📊 Shift Management & Expenses

**End of Day (Daily Close):** The dashboard's "End of Day" shortcut opens Daily Close, a one-day report of sales, refunds, cash expected, payments by account and top sellers, which every role can see. It syncs from the cloud as it opens, without holding the report back, so sales from other tills appear in the figures a moment later; offline, or if the sync fails, it says the report is as of this till's last sync. Count the drawer against its "Net Cash Expected" figure; DumosRx does not yet record the counted amount or a shortage/overage itself.

**Expense Tracking:** Log daily operational expenses directly from the cash register.

**Net Cash Expected:** Daily Close deducts the day's cash-paid expenses from the cash the drawer should hold, so the figure you reconcile against is what you actually expect to find — not gross cash sales. A prepaid expense (one spread over months) is deducted in full on the day it was paid, because that is when the money left the till; the Profit & Loss report still amortises it across the months it covers. Expenses paid by transfer or card never touch this figure.

**See How a Figure Is Made:** Tap "Net Cash Expected", "Profit before expenses (Est.)" or "Profit after expenses (Est.)" on Daily Close to see every number that goes into it — cash sales, cash refunds and cash expenses for the first; sales, refunds, VAT, cost of goods and any reseller commission paid out for the second; the same lines plus the day's expenses for the third — adding up exactly to the figure on the card.

**Profit After Expenses:** Daily Close shows a second profit figure, "Profit after expenses (Est.)", beside "Profit before expenses (Est.)". It takes off every expense dated that day in full, however it was paid, and for an expense spread over several months (such as quarterly rent) one day's share of that month's installment, on every day of the months it covers. Like the first profit figure, it is hidden from cashiers, and it appears in the CSV and PDF exports.

**Expenses by Date Range:** Filter the Expenses list to any range of dates, or pick a preset such as "This month" or "Last month". The total, the spread-cost figure, the top category and the transaction count all follow the range; clear it to go back to every expense.

**Spreading a Prepaid Expense:** When adding an expense, "Spread over how many months?" lets a payment that covers several months (a year's rent, say) count an equal share in each month of your profit reports instead of all at once. The info icon beside the field explains it in place.

**This Device:** Settings → System names the device you are on and shows its device ID, the same one that appears beside its activity in the owner's dashboard — so a support call can identify the right till without guessing.

**Offline Backups:** You can manually export a backup of your entire store's data to a flash drive for extra peace of mind.

### 🤖 In-app Assistant

**Just Ask:** Open the assistant from the icon in the header — or "Ask the assistant" in your account menu — and type a question in plain English.

**Shows You How:** Ask "how do I add a product?" or "how do I run daily close?" and it walks you through the steps, then gives you a button that takes you straight to the right screen. No more hunting through menus or waiting on a support call to train a new staff member.

**Answers About Your Store:** Ask "what's low on stock?", "how many paracetamol do we have?", "total sales yesterday" or "net profit last month" and it reads the answer out of your own store's data.

**Works With No Internet:** Like the rest of the POS, the assistant runs entirely on your store's computer. There is no AI subscription, no API key to buy, and nothing to set up — it works exactly the same on a till that has never been online.

**Included From Pro:** The assistant is part of the Dumos Pro and Enterprise plans, the same as Smart Suggestions. On Free and Starter the icon stays in your header and tells you which plan unlocks it, so you always know it's there. If you'd like it on a different plan for a particular customer, it's a per-plan switch in Platform Settings rather than a code change.

**Respects Your Staff Permissions:** Everyone gets answers to the things they're allowed to see, and only those. A cashier asking about sales gets their *own* sales for the day rather than the store's takings, and profit questions stay with the people you've given financial access to. The suggestions it offers each person are filtered the same way, so nobody is prompted to ask something they'd only be refused.

### 🆘 Help & Support

**Help & Support Hub:** The Help screen gathers everything in one place: step-by-step guides with video walkthroughs (they open on dumosrx.com/guides in your browser so the till stays signed in), the in-app assistant, your account manager's contact details, and a form to send feedback or report a problem. Feedback is saved on the till and syncs when it's online.

---

## 📈 3. The Cloud Dashboard (For Store Owners)

Your Cloud Dashboard is your management hub. Log in from any web browser to get a bird's-eye view of your entire business.

### 📊 Business Insights

**Live Dashboard:** View your total sales, current stock value, and recent growth trends in easy-to-read charts.

**Multi-Store Management:** Do you own multiple branches? Manage all your different store locations from one single account. You can see exactly when each branch last synced its data.

### 👥 Staff & Security Management

**Staff Registry:** Create accounts for your managers, pharmacists, and cashiers. On a multi-branch account the list opens on the branch you are currently working in, with "All Stores" still available in the picker; your staff-account allowance is counted across the whole account, not per branch.

**Staff Deletion & Account Recovery:** Easily remove former staff from your active roster with the Delete button so they no longer appear in your active staff list. Because DumosRx protects business history, deleting an account never breaks old sales records, receipts, or audit logs. Deleted accounts are safely archived and listed under the Staff page's Status filter ("Deleted" status filter), where store owners can review them or restore them with a single click at any time.

**Role-Based Access:** Decide exactly what each staff member is allowed to see or do.

**Hide Stock Numbers From Staff:** Untick "View Stock Quantities" for a group (Settings → Roles) and its members see "In stock", "Low stock" or "Out of stock" instead of how many units you hold, at the till, in the cart, in Inventory, on stock-transfer requests, online orders and when they ask the assistant. They are still told when something is out of stock or when they ask for more than is available, just without the number. Every group keeps seeing numbers until you change this, and staff who can count, adjust or receive stock, view stock history or view reports still see numbers on those screens. It hides numbers from view rather than locking the till's data, and each till picks it up once it is updated. The older "Show stock levels" switch under Settings → Checkout still hides the checkout stock chips for everyone, owners included.

**Secure PIN Login:** Assign unique 4-digit PINs to your cashiers for fast, secure login at the store computers.

**Remote Logout:** Instantly sign out devices remotely if a computer is lost or a staff member leaves the company. Settings → Security lists every signed-in device with the branch it works as; the owner can rename a device so the team recognises it.

**Activity Log in Staff:** See what happened at this branch day by day: sales, stock changes, settings changes and sign-ins, filtered by person, action type and date (last 7 days to start), 25 at a time with Load more.

**Hold Before Switching Branch:** If a sale is in progress when you switch branch, DumosRx asks whether to hold it (it waits under Held sales at the branch you left) or discard it.

**Instant Till Re-link (Owner Self-Service & CRM Fallback):** If a till computer is disconnected, formatted, or unlinked, store owners never have to travel down to the branch or share their master cloud password and PIN with staff. The store owner can generate a single-use 8-character 15-minute Re-link Code from their personal till or mobile browser under **Settings → Security → Sessions & Devices**. Additionally, if the owner is unreachable or unavailable, DumosRx CRM and support agents can generate a re-link code on the owner's behalf directly from the administrative portal. Cashiers simply enter the 8-character code at the till to securely re-authenticate the device immediately.

### 🌐 Online Storefront

**Pro and Enterprise Storefronts (2026-11-24):** An online store is part of the Pro and Enterprise plans; Free sees an upgrade prompt in Settings > Online store. A plan alone does not publish a store: the account manager still switches it on.
- **Starter (2026-11-27):** a limited online store at `dumosrx.com/s/<slug>`, once a super admin gives Starter the Online Storefront feature in the plan editor. Nothing goes online until the owner taps "Turn on my online store" in Settings > Online store or a super admin switches the storefront on for them (the switch-on itself counts; existing Starter stores that merely had the flag set are left exactly as they are). The admin store page shows who turned it on and when. Up to 50 products the owner chooses, orders by WhatsApp or the cart with store pickup or pay on delivery (no card payment and no bank transfer at checkout, refused by the server), services listed and bookable once support switches them on (since 2026-12-05), one style (Clinic for a pharmacy, Workshop otherwise), the "Powered by" badge always shown, nightly rebuilds, no custom domain. The till shows what Pro and Enterprise add with a badge on each. A store moving down from Pro keeps its storefront, keeps its 50 best sellers listed and has the rest stored but hidden; moving up again puts them back online automatically. Guide: `dumosrx.com/guides/starter-online-storefront`.
- **Pro:** up to 300 products online per store (only products switched to List on online store count; the till inventory is never capped), the Workshop, Clinic and Market styles (a super admin can change which styles Pro gets), every classic colour theme, payment by transfer or mobile money and pay on delivery, services (since 2026-12-05), the "Powered by" badge, one language, and the look set by the account manager. The home page (featured products, style, colours, services, languages) is rebuilt every night at 03:00 Lagos time.
- **Enterprise:** unlimited products, every style including new ones, the owner's own accent colour, card payments online (Paystack), a customer language switch, no "Powered by" badge, the owner changing the look themselves, and a "Publish changes now" button.
- **Both:** the Shop page, cart prices, stock and checkout are always live, so a price or stock change is current at checkout even before the nightly rebuild. One rebuild publishes every store, so an Enterprise publish also ships any pending Pro changes early.
- **Changing plan never rewrites settings:** a downgrade only changes what the storefront shows; an upgrade brings back the saved style, colour, services and languages. If online card payment was a store's only way to be paid, the till warns the owner to add transfer instructions or pay on delivery.
- **The 300-product cap:** the till blocks switching on a 301st product (and new products start unlisted at the cap); swapping one off frees a slot. When the cap first applies to a store listing more (the store is switched on, or moves down to Pro), DumosRx keeps the 300 best sellers of the last 90 days listed, unlists the rest once, and sends the owner a notification. Nothing is relisted automatically after an upgrade.
- Guide: `dumosrx.com/guides/storefront-plans`.

**Products Are Listed On The Online Store By Default:** New products are listed on your online store automatically, whether you add them one by one or import them. Untick "Show Online" on any product, or use the bulk toggle, to hide it. Products you already had are listed too once DumosRx runs the one-time update on your account (prescription-controlled items are left unlisted).

**Product Photos Online:** A product's photo appears on its card in your online store, after the store's next automatic refresh.

**Multi-Branch Webstore (One Storefront Per Owner):** Pharmacy owners with multiple branches get a single cohesive webstore under their brand name. Customers can switch between branches using the branch selector (`?branch=...`), which automatically loads that branch's real-time inventory and routes payments directly to that branch's Paystack subaccount. Carts are isolated per branch with an explicit confirmation dialog before switching.

**Storefront Home Page:** `/s/[slug]` is a full shop front: a hero with the store name and a "Shop now" button, your featured products (your best sellers, see below, two rows on a computer ending in a "+ N more" tile) with a "View all N products" button (N is the store's full online product count, not just the products loaded on the page), a headline band built from the storefront headline, then About, Locations (shown when there is more than one branch or the store has an address), FAQ and Contact sections, each with its own anchor (`#about`, `#locations`, `#faq`, `#contact`). The header carries exactly Home, Shop and Contact plus the cart and the branch selector; the Contact section, the hero's "Contact us" button, the Contact nav link and the footer's Contact column all disappear when the store has no phone, email or address. The footer, drawn in the store's theme colour, repeats those links with the store's short about text, phone, email, address, and a small "Powered by dumosrx.com" link; with no about text or headline the footer shows a short sentence about the store instead. A pharmacy's storefront talks about its dispensary, prescriptions and pharmacy return rules; a beauty store gets its own tagline and FAQ (genuine products, shade advice, opened-product returns) and a hardware store gets its own (bulk orders, buying by length or weight); every other store type gets neutral shop wording for the FAQ, About, Locations and footer, with no prescription question.

**Store types:** A store can be a Pharmacy, Supermarket, Grocery, General Store, Beauty & Cosmetics, Hardware & Building Materials, Fashion & Clothing, Electronics & Phones, Auto Parts, Stationery & Books, Agro & Farm Supplies, Restaurant or Other. The same list appears when signing up on the website, in the app's setup wizard and register step, in Settings (Business Vertical) and when adding a branch. Pharmacy-only features (prescriptions, NAFDAC numbers, pharmacy wording, mandatory batch stock tracking) apply to pharmacies; any non-pharmacy store can disable `Track stock` per made-to-order item (at zero active batch stock) and set an optional `Estimated Unit Cost`; restaurant stores default new products to untracked menu items with menu wording and linked dish add-ons; a store whose type is not recognised behaves as a General Store. A missing type shows General Store wording on the online storefront, but the app keeps treating it as a pharmacy, as it always has. Stores saved with the older "retail" type keep working.

**Shop Page:** Customers browse the complete product list at `/s/[slug]/catalog` (labelled "Shop" everywhere a customer sees it) with instant keyword search, category filter badges, and responsive pagination. Available in-stock products automatically rank first before out-of-stock items.

**Featured Products Are Your Best Sellers, Refreshed Nightly:** The featured products on your storefront home page are the products you have sold most over the last 90 days, counting both how many units you sold and how much money they brought in, equally. Every sale counts, whether rung up at the till or an online order you fulfilled (credit sales included; fully refunded or failed sales are not). Products you have in stock come first, and a best seller that has run out drops behind them rather than disappearing. A store with no sales yet shows its products in name order. Every night at 11pm (Lagos time) DumosRx checks whether your top eight changed and, only if it did, refreshes your storefront. Your Shop page keeps listing everything in name order. Hidden and prescription-controlled products are never featured.

**Storefront Themes:** Each storefront has a colour theme (Default, Forest, Navy, Rose, Amber, Slate, Violet) or one of the styles (Workshop, Clinic, Studio, Market, Boutique, Grove). A super admin can set either from the store's detail page in the admin panel; an Enterprise owner whose account manager has switched owner styling on can pick a style themselves in Settings. A Pro storefront on a style outside its plan is shown the first style its plan allows until it upgrades. Changes go live with the next storefront rebuild.

**About, Locations & FAQ pages:** `/s/[slug]/about`, `/locations` and `/faq` still exist so old links and the sitemap keep working, and render the same sections as the home page.

**Order Tracking and Prescription Upload (built, not linked):** `/s/[slug]/track` (order status by reference, customer names masked) and `/s/[slug]/prescription` (scanned prescription or PDF upload) still work but are not linked from any storefront page. Stores can only move an online order from pending straight to fulfilled or cancelled, so there is no in-between progress worth tracking yet; both will be re-linked when that changes.

**Online Orders at the Till:** Orders customers place on your storefront appear in the POS's online orders list. Fulfilling one records it as a normal sale and takes the stock off your shelves at that moment, so it shows in your reports and stock movements like any walk-in sale. Stock is not held at online checkout, so two customers can order the last unit before you fulfil either.

**Book Services Online:** When DumosRx switches on services for your storefront, your home page lists them under Products with a count, category filters and each category's icon. A customer adds a service to the cart with the + button, on its own or alongside products, and checks out in one order: pay now (online or by transfer, where you offer them) or pay at the store. The order code is also the booking code; the confirmation page shows when it was placed, can be printed, and is emailed when the customer gives an email. There are no time slots: you call the customer on the number they gave to arrange a time. On the till the booking appears in Online Orders with a Booking badge, and fulfilling it records the service on the sale without touching stock. A service with no price shows "Price on request" and an Enquire on WhatsApp button instead. Guide: `dumosrx.com/guides/online-service-bookings`.

**Home Page Grids:** On a computer the storefront home shows two rows of products and two of services; on a phone, four rows of products and three of services. When there is more, the last tile reads "+ N more": for products it opens the Shop, for services it shows the rest in place.

### 💳 Billing & Subscriptions

**Easy Renewals:** Manage your DumosRx subscription easily through secure, automated payments.

**Billing Access You Control:** Billing is the owner's by default. Tick "Manage billing" on a role to let someone else pay and see invoices for you; the Danger zone stays with the owner.

**Help & Support for Everyone:** Every staff member finds guides and the account manager's contact under Settings → Help & support.

**Expiry Reminders:** The store owner gets an email before a trial or subscription ends, with the plan, the exact expiry date and time, and a link to Billing. Yearly plans are reminded 30, 14, 7, 3, 2 and 1 days ahead; monthly plans and longer trials 7, 3, 2 and 1 days ahead; trials of 14 days or less 3, 2 and 1 days ahead. One more notice goes out after it lapses, while the grace period still applies. If the store's account manager has a phone number on file, the email offers a WhatsApp link so the team can handle the renewal.

**Referral Rewards:** Get your unique referral code to invite other store owners and earn credits!

---

## 🔒 4. Unmatched Security & Reliability

We take the safety of your business data seriously.

**Always-On Operation:** Your store never stops. If the internet drops, your Desktop POS keeps working flawlessly — even a brand-new install can launch and start ringing up sales fully offline, right from its very first use. Once the connection returns, it quietly backs up all new sales to the cloud.

**Nightly Whole-Database Backup:** Every night at 23:00 (Lagos time) the entire cloud database is copied, encrypted and stored in a private vault. Copies are kept for 30 days, plus the first of every month for a year. The encryption key is held offline by the owner, so the stored copies cannot be read from the server. Technical detail and the restore procedure are in `laravel-server/AGENTS.md`.

**Anti-Tampering Protection:** Our system detects if anyone tries to manipulate the computer's clock to bypass security, immediately locking the terminal to protect your data.

**Cloud Backups:** Your data is continuously backed up to our secure cloud servers, protecting you against hardware failure or theft at the store.

**Every Till Checked Against the Cloud:** Support can now see, for each of your tills and for every kind of record it holds — products, sales, customers, expenses, prescriptions, purchase orders and the rest — whether that till is holding the same records as the cloud, or is still catching up, or genuinely disagrees. Each line says so in words rather than just a colour, and a till that has gone quiet is reported as *stopped reporting* rather than quietly counted as healthy, because silence is not the same as agreement. Previously only stock was compared, so a problem in any other part of your data had nothing watching it at all. The technical detail — including what this check deliberately cannot see — is in `docs/DEVICE_TABLE_AGREEMENT.md`.

**How Long a Change Has Been Waiting:** Alongside "did the last sync succeed", we now track how long the oldest unsent change on a till has actually been waiting, and how quickly recent changes reached the cloud. The question support can answer is no longer just "is the connection working" but "has anything been sitting on this till longer than it should".

**Ask a Till for a Report, and See Whether It Arrived:** Support can request a diagnostic report from one of your tills, and the request now shows its own outcome — sent to the till, received at a given time, or the reason the till refused — and can simply be asked again. No more wondering whether a silent request ever got there.

**Deletions and Corrections Reach Every Till:** When a record is removed or corrected in one place, it now reliably disappears or updates everywhere instead of lingering on some tills. Voided sales now carry their line items to every till as well, so a cancelled sale reads the same on every machine, and a stock correction made for one store can no longer be overwritten by a till that has been offline since before it.

**Instant Broadcasts:** Receive important alerts, updates, and maintenance notices directly on your store's screens.

**Over-The-Air (OTA) Updates:** The system intelligently manages software updates. Minor patches and bug fixes are downloaded automatically in the background without interrupting your workflow, while major new versions will prompt you for installation. Mobile users are seamlessly directed to their respective app stores. In the browser and installed web app, a new version shows a "A new version is ready" notice instead of reloading on its own: choose Update now, or Later and it updates when you next change page, with a reminder every 15 minutes. Update now saves pending work first, and a deferred update waits while a sale is in progress.

---

*DumosRx - Modernizing retail operations, one transaction at a time.*
