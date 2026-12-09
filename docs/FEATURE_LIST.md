# DumosRx — Feature List

A plain list of what the app can do. Grouped by section, no walkthroughs.
Consolidated from the former `docs/features/` per-section walkthrough docs —
see git history for the original narrative detail (live-verification notes,
bug investigations, test-coverage gaps) if it's ever needed; this file only
tracks current behavior.

## Dashboard
- Today's Sales (net of refunds, with a "vs yesterday" comparison), Active Products, Inventory Value, and Orders Today stat cards
- Action Center (admin only): trial days remaining, low-stock count, oversold count, batches missing expiry (opening the catalog filtered to affected products), profile completeness (opens a checklist whose rows jump to the exact setting), "Install the App" (opens the browser's install prompt where available, shows "Tap Share, then Add to Home Screen" on iPhone Safari, otherwise "Get the App" opens the download options in Settings > System; a separate Desktop Download card exists but is switched off, see DEC-007), no cloud account, subscription expiring, no staff accounts, and unsynced-changes count — each a clickable card linking to the relevant screen
- Recent Activity feed (5 most recent, "View All" opens Activity Log), each row opening a details dialog scoped to its type (sale, expense, purchase order, prescription, stock movement, product)
- Quick Actions shortcuts, role-filtered (with responsive mobile labels)
- Role- & plan-aware "Did you know?" feature discovery card: surfaces rotating tips strictly filtered by the viewer's permissions, with an "Available only on …" badge when a tip belongs to a higher subscription tier; a tip can link to a page or run an in-app action (the assistant tip opens the in-app assistant)
- Notifications bell — demarcated unread/read activity-log alerts with humanized labels, distinct from the curated Recent Activity card

## Point of Sale
- Barcode scanning: a USB/Bluetooth scanner set to send Enter (or Tab) after the code works from anywhere on the POS screen, not just the search box (ignored while a dialog is open or another field has focus); the camera scanner starts on its own once camera access has been granted; matching is exact on barcode, batch number, or GS1 2D DataMatrix GTIN/batch, and an unmatched code shows "No product found" without touching the cart
- Search-based product lookup, category filter pills, "goes well with cart" smart suggestions, a "recently sold" row once a sale completes this session
- Cart with quantity adjustment (click-to-type or +/- buttons), per-item discounts, manual price override, swipe-to-delete on touch
- Hold/park a transaction and resume it later (survives item renames/deactivation by re-matching against the live product list on recall)
- Split payments (Cash, Card, Transfer, Credit, Mixed) with automatic change calculation; Card/Transfer can require a destination account, filtered by account type
- Printable/shareable receipts, with separate Receipt, Proforma Invoice, and Tax Invoice variants (tax invoice adds the store's tax number to the header), plus a one-time A4 / Thermal (80mm) paper override directly from the Print dropdown without changing device settings
- Proforma quote: preview a price breakdown for the current cart before checkout, no sale recorded and no stock deducted
- Reseller Sale toggle: mark a sale as sold through an independent reseller at a marked-up price. The store-wide commission percentage is computed against the markup at checkout; later, from the sale's transaction details (admins, or the cashier who made the sale), either **Redeem** (pays the reseller their configured commission cut) or **Store Claims Markup** (the store keeps the entire markup instead, paying the reseller nothing) — whichever is chosen is what actually reduces reported profit
- Redeem Reward: spend a customer's loyalty points against an active redemption option as a line discount at checkout — gated by plan tier AND the store's own Loyalty Program on/off toggle, hidden entirely (not just disabled) when either is off
- Request-item flow for products not yet in the catalog, with optional customer name/phone (auto-filled when selecting an existing customer) and deposit/urgency note, logged for Procurement with clickable `tel:` call links and automatic arrival prompts when received on a PO
- Recent Sales: date range filter (presets + custom range, not just Today/This week), fuzzy search by receipt number, customer, or item name; reseller and store-markup sales carry a badge and a "Sale Type" filter
- Online Orders: orders placed on the store's online storefront are listed at the till, and "Fulfill & Deduct Stock" records them as an ordinary sale (stock leaves at fulfilment, not at online checkout)
- Restaurant Menu Items, Made-to-Order Verticals & Linked Add-Ons (Phases 1A, 1B & `DEC-012`): `restaurant` store vertical with menu/dish wording and items starting on `Made to order` (`track_stock = 0`); all 12 non-pharmacy verticals can pick `Made to order` instead of `Track stock` per item in the product form's Stock section (at zero active batch stock) with optional `Estimated cost per item` and a live Profit per sale tile (`products.default_cost_price`, preserving `NULL` vs `0`) snapshotted into `sale_items.cost_price` at POS checkout and online fulfilment (`pharmacy` remains strictly stock-tracked); per-card POS availability toggle ("Mark sold out" / "Mark unavailable") blocking checkout and showing "Temporarily unavailable" online; dish + size receipt snapshots (`sale_items.product_name`) and unknown-profit reporting when cost is `NULL`; restaurant "What are you adding?" Menu item / Add-on choice (`is_addon`) & `product_addons` links with per-dish `price_override`, inline "Create a new add-on", and section/item copy shortcuts; POS & storefront add-on pickers with standalone add-on refusal, separate cart line instances per add-on configuration, nested receipt/confirmation formatting (`parent_line_id`), and exact partial/linked returns (`return_items.sale_item_id`) with cumulative refund caps

## Inventory
- Overview: stock health stat cards, a "Needs attention" panel (expiring batches, low/out-of-stock products), a Fast Movers panel (last-7-days top sellers), and a Capital Exposure panel showing **Dead Stock** (`30`/`60`/`90`-day zero-sale cash trapped) plus **"Will Expire Before Sold"** batches (FEFO cumulative stock compared against 30-day sales velocity)
- Catalog: full product list with search, category filter, an inventory-status filter (Active/Inactive/Expiring Soon/Expired/Low Stock/Out of Stock/Missing Expiry), sortable columns, multi-shelf location tags (`products.location` + `stock_batches.location`), optional GS1 DataMatrix GTIN extraction and online barcode metadata prefill (`Lookup`) when adding products, optional `Track stock` off (all non-pharmacy verticals; defaults off for restaurants) with optional `Estimated Unit Cost` (`default_cost_price`) and `Size group` (`variant_group`) grouping for size variants, and a category management dialog
- Batch Recall / Customer Traceability: trace any batch/lot number from Product Batches or Capital Exposure to see remaining shelf units to quarantine plus every customer, phone number, receipt, and prescription that received units from that batch (`sale_item_batches` + legacy `sale_items` fallback); refunded units are shown as returned and a fully refunded receipt is not counted as a holder (returns are attributed to other batches of the same sale first, so the count errs towards contacting)
- Product images (when the server has R2 configured): one photo per product, uploaded from the catalog detail panel or captured via the square camera photo dialog (browser-compressed WebP, online only, presigned upload to Cloudflare R2), shown as catalog row thumbnails, on POS tiles (store toggle "Show product images in POS grid") and on storefront cards; cached for offline by the service worker, category icon as fallback
- Barcode labels: print from a catalog row or the product actions menu, on a 50 × 25 mm label roll (one per label) or packed 24 to an A4 sticker sheet (3 × 8) with a start position for partly used sheets, typed quantity with presets, paper/sheet count shown before printing, per-device layout memory, a warning when a barcode is too long to scan, and a Print labels button on the desktop catalog toolbar that prints one label per product for whatever the search and filters show (copies per product, packed across A4 sheets, up to 2000 labels a job)
- Batch details & cost correction: edit a batch's cost price, expiry date, lot number, manufacture date, and shelf location in one form behind `edit_batch_details` (server-enforced on sync push, `A-421`), plus a single-step cost breakdown popover directly from the catalog cost cell (with live preview, warnings, and sells-first context); past sales keep their recorded cost
- Bulk product import: multi-sheet workbook support, auto column-mapping from known header sets (QuickBooks POS, Moniebook, and other common exports), an in-file duplicate warning before committing
- Export: CSV, XLSX, or PDF — all three open the same column-picker dialog (respects whatever search/category/status filter is currently active on the Catalog table)
- Stock Movements ledger: an immutable log of every stock change, searchable by product/reference/user, filterable by type (Sales/Restock/Returns/Damage/Adjustments) and date range
- Cycle Count (Stock Audits): opens cached local stock immediately while syncing in the background (reporting if and what stock changed after sync), with optional **Blind Count** mode, **Scan-to-Jump** (USB/Bluetooth scanner, camera, or Enter in search — locates and focuses `Counted Qty` without auto-adding `+1`), POS-style `+/-` steppers, inline bulk-unit conversion hints, multi-location filtering, read-only **Avg. Cost Price** and **Selling Price** cells with pencil triggers opening the Batch Cost and Edit Product modals (auto-focusing the target price input), live `baselineQty` re-read at count time, review-step freshness check, and printable/CSV/XLSX/PDF count sheets; only changed rows are posted on submit
- An unfinished count or stock adjustment is saved on the device per store (with `cloudSessionId` tracking so completed sessions aren't recreated across tills), so switching stores and coming back restores it
- Multi-till counts: one till holds the count at a time (a 5-minute renewable lease with row-locked server updates); other tills in the store see read-only progress and can explicitly take the count over
- Large PDF exports (Catalog export, stock-audit sheet) render in a background worker with a progress overlay, so the UI doesn't freeze on a big catalog

## Prescriptions (pharmacy stores)
- Gated on both the store's Business Vertical being "Pharmacy" and the plan's prescriptions flag — either condition alone is not enough
- Prescription queue with status filter chips (Needs verification / Refills due / Ready for pickup / History) and fuzzy search by patient/medication
- Create/edit prescriptions with patient info, doctor/license, and per-medication dosage/strength/quantity/refills
- Status flow: Needs verification → Process → In progress → Mark Ready → Ready for pickup → Dispense
- Dispense hands the prescription's items off to POS as a pre-loaded, locked cart; checkout then deducts stock through the exact same path an ordinary walk-in sale uses
- Process Return routes to the POS return flow for the prescription's linked sale, rather than the prescription independently changing its own status

## Customers
- Overview: insights strip (Total Customers, Loyalty Members, Total Points, Avg Points/Member), a loyalty-tier segmentation chart, and retention metrics (Retention Rate, Avg Visits/Mo, Avg Transaction Value)
- Directory: fuzzy search across name/email/phone, filter chips (Has debt / Loyalty members), a detail panel showing phone/address/DOB/joined date/total spent/visit count/loyalty points/last visit/tier badge, with Record Payment (once a balance exists), Edit Profile, and View History actions; a customer can be deleted only once they owe nothing
- Activity: per-customer purchase history with search and a date-range picker
- Loyalty Program: tiers (name, minimum spend, points multiplier, benefits, color) and redemption options (label, points cost, optional monetary discount value) are both fully editable. A configurable **Earn Rate** (points per 100 currency units spent) sets the base accrual rate; a customer's tier — based on their spend *before* the current sale — actually multiplies the points that sale earns. A store-level Program on/off toggle pauses earning and hides the checkout redemption control without touching any tier/reward configuration
- Customer payments: a single recording path used from both the Directory and a sale's transaction details, applying a payment FIFO across the customer's oldest pending/partial credit sales; overpayment clamps the balance to 0 rather than going negative

## Procurement
- Vendors & Suppliers directory with aggregated per-supplier stats (total orders, total value, outstanding debt, last order date; draft orders excluded from vendor debt and counts), a quick-fill combobox of common distributors that still accepts free text
- Unified autosaving Purchase Orders (`saveDraftOrder`): opens directly on the item ledger, saves on the first line item with save/sync indicators, inline supplier price comparison (`"Last bought at ₦X from Vendor A (vs ₦Y from Vendor B)"`), multi-branch excess/expiring stock alerts with 1-click pre-filled Stock Transfer handoff, undo/revert, 30-day draft age nudges, app-update holding until saved, and PDF download/share; supports **Standard** (`pending` → `sent` → `partially_received` → `received` | `closed`) and **Immediate** (atomic order + receipt)
- Multi-till PO draft lock: locks an open draft to the editing device (`editing_device_id`) with Takeover support and server fencing (`PurchaseOrderLockFence`); any contested edits rejected by the server are preserved automatically as a **Recovered copy** draft
- Receiving, Close Short & Receipt Voiding: supports partial receiving (including uncounted 0-qty lines), GS1 DataMatrix scanning into Lot/Batch (auto-filling both batch number and expiry date), **Close short** (re-prices a `partially_received` order to what arrived and closes further receiving), and deterministic **Void receipt** (reverses the batch movement cleanly unless units were already sold or settled backorders); catalog selling prices are shown read-only with a margin cue on orders and are **not** overwritten by PO saves or receipts
- Derived payment status: `payment_status` derives automatically from `amount_paid` vs order total, with a "Paid in full" shortcut
- Requested Products queue, fed by POS's "Request" (Request Item) cart button — supports optional customer name, phone number (`tel:` call links), and deposit/urgency notes, de-dupes by product name while pending, and automatically prompts staff to call waiting customers once when a matching product is received on a purchase order (matched by name ignoring case and spacing, or by the product's barcode), then marks the request **Arrived** (requests logged without a contact are marked Arrived too, just without the call prompt)

## Expenses
- Categorized (Rent / Utilities / Salaries / Maintenance / Marketing / Other), plan-gated (paid tiers only)
- Insights strip: Total (all-time, unsmoothed), This month (smoothed), Top category this month, Transactions count
- "Spread over how many months?" smooths a lump prepaid expense's reporting impact across N months, rather than counting it all in one period
- Inline quick-edit (category + amount only) from the desktop table row, alongside the full Add/Edit dialog
- Delete with a confirmation dialog

## Reports
- **Operational Reports** (admin only): 6 report types — Detailed Sales, Inventory Valuation, Profit & Loss Summary, Customer Loyalty, Expense Categories, Top Sellers — each with Export (PDF/CSV) and Print, a shared date-range/staff/payment-method filter bar, and a device-local Recent Downloads panel
- **Daily Close** (every role): a single-day reconciliation view — Total Sales, Cash Expected, Transfer/Mobile, and Total Refunds metric cards (each opens its own filterable/searchable list of that day's matching transactions or refunds), a Profit before expenses (Est.) card that nets out any reseller markup actually paid out, and beside it a Profit after expenses (Est.) card that also takes off the day's expenses (a spread expense counts one day's share of its month) — both hidden from cashiers and each opening a breakdown that adds up to the card, a Payment Breakdown by account, and a Highest Selling Products table (respects the store's uppercase-display setting); Print or Export (PDF/CSV)
- **Analytics & Insights** (admin only): key metrics (Net Sales, Net Profit, Transactions, Stock Batch Value, Customers) plus five sub-tabs — Sales Analytics, Profit & Loss, Stock Batch Insights, Customer Behaviour, Staff Performance
- Reports itself has no plan-tier gate on the page shell — Daily Close is visible to every role; Operational Reports and Analytics & Insights are admin-only regardless of plan; Advanced Reports is separately plan-gated as a *feature*

## Activity Log
- Store-wide audit trail: every insert/update/soft-delete/hard-delete through the shared DB helpers is logged automatically, plus named actions for login/logout, PO receiving, sale returns, and stock adjustments/damage/expiry
- Filters: search (action, table, or staff member), date range, action type, and (admin-only) role/staff — no dedicated "table" filter pill, but searching a table name matches via the search box
- Row detail panel lists every changed field in the record, humanized; the many rows one action writes (e.g. a sale) collapse into one entry with a "Related Actions" drill-down
- Not plan-gated — every tier sees the full log; non-admin roles only ever see their own actions

## In-app Assistant
- A chat panel from the dashboard header or the account menu, answering typed questions offline with no LLM or API key
- "How do I…" answers with steps and a button to the right screen, plus read-only data answers (a product's stock, inventory status, my sales today, store sales for a date, gross/net profit for a period) from the same local data the screens use
- Permission-aware: answers and suggestion chips follow the user's permissions; a cashier asking about store sales gets their own sales instead. Plan-gated (Pro and Enterprise by default)
- Nothing is saved: the conversation lives in memory only

## Help & Support
- A Help & Support screen linking the dumosrx.com/guides walkthroughs, the assistant, the store's account manager contact, and a feedback/issue form that saves locally and syncs

## Settings
- "This store" card (PCN licence, loyalty and retail-suggestion switches that save as soon as they change), branches (multi-store), and Business Info (profile completeness checklist with "Complete profile" and "+ Add" shortcuts, view/edit profile with an unsaved-changes guard, **12 Business Verticals**: Pharmacy, Supermarket, Grocery, General Store, Beauty & Cosmetics, Hardware & Building Materials, Fashion & Clothing, Electronics & Phones, Auto Parts, Stationery & Books, Agro & Farm Supplies, Other; registration/CAC number, tax/VAT number, logo, reseller commission %, Enable Loyalty Program)
- Staff management: create staff accounts (optional emails stored as `NULL` rather than blank strings so accounts without emails don't collide, `A-422`), assign roles and custom permission groups (store owners editable without a permission group, `A-423`). Accounts can be deactivated ("Inactive") or soft-deleted (removes from active roster while keeping historic sales/audit links)
- Staff Account Recovery: dedicated "Deleted Accounts" archive tab and "Deleted" status filter with search, role badges, deleted dates, and a 1-click "Recover Account" action (with duplicate username detection and credentials restoration)
- Roles & Permissions: granular permission groups across POS, Inventory, Customers, Procurement, Expenses, Reports, and Settings, customizable per store
- Payment methods (5 independently toggleable: Cash/Card/Transfer/Credit/Mixed) and named destination accounts; receipt customization (paper size is device-local, not synced)
- Regional settings: currency (including CFA franc, XAF/XOF, displayed with the symbol as a suffix rather than a prefix), VAT percentage
- Register configuration: require sale notes, display stock levels at checkout
- Product units (a large built-in list plus custom units, including Metre for by-length sales) and categories, both simple tag-list CRUD
- Notifications: low-stock and expiry warnings, with a configurable "days before expiry to warn"
- Security & Sessions: PIN change, auto-lock duration (plan-gated), and Sessions & Devices management (view active sessions across physical tills and web browsers with parsed device names, IP addresses, last active timestamps, and monospace device IDs paired with device labels; revoke individual sessions or log out all other devices remotely)
- Cloud sync and account linking: auto-sync interval is plan-tiered, with Enterprise able to sync instantly on every change ("Sync Instantly"); local backup/restore and a Danger Zone-styled local-only Factory Reset also live here
- Billing and subscription management (Free / Starter / Pro / Enterprise, monthly/yearly, referral program). The Referral tab shows who referred the store, each referral's plan status (Paid / On trial / Not subscribed) and the credit earned from them, and which referral each credit statement line came from. Owners get automatic expiry reminder emails before a trial or subscription ends (yearly: 30, 14, 7, 3, 2 and 1 days before; monthly and longer trials: 7, 3, 2 and 1; trials of 14 days or less: 3, 2 and 1) plus one notice when it lapses into the grace period, each linking to Billing and, when the account manager has a phone number, to WhatsApp

## Authentication
- PIN-based clock-in via an account-tile picker (up to 5 recent accounts per device, each removable from this device), or identifier+PIN/password form (`username` or `email`; email login supports PIN, cloud password, or admin till code), with a multi-store ambiguity check (`ambiguous_multi_store_match`) when identical `username + PIN` exist across two synced stores on one device
- Auto-lock after inactivity (plan-gated), plus a manual lock shortcut
- **Switch Account** (lightweight re-lock to the account picker, nothing cleared) is distinct from **Log out completely** (clears local session state; warns first if there are unsynced offline transactions, since another user logging in next would otherwise inherit them)
- Multi-store and multi-staff account switching from one device; role scoping (nav items, Quick Actions, Action Center) is re-evaluated on every login, not just on first load

## Backup & Restore
- "Download Local Backup" / "Restore from File" export or replace the **entire local database** — every store ever logged into that device, not just one — there's no per-store scoping on either side
- A pre-login restore path exists for a brand-new device ("Have a local backup file? Restore Now" on the no-local-accounts screen), separate from the logged-in Settings → Data flow
- Restoring does not carry cloud-sync linkage across devices (a portable backup file intentionally never contains a live session credential) — a one-time toast prompts re-linking cloud sync on the next load if the device isn't already linked
- An unlinked till can be re-linked without the owner's password: the owner generates a single-use 8-character code (valid 15 minutes, bound to one store) in Settings → Security → Sessions & Devices, and it is entered in Settings → Data → Link Account → "Have a re-link code?"
- Local Danger Zone: Factory Reset (wipe all local data and start fresh)

## Cross-cutting
- Works fully offline; syncs to the cloud automatically when back online, with a plan-tiered minimum sync interval (down to instant on Enterprise)
- Plan-tier feature gating (Free / Starter / Pro / Enterprise): Prescriptions, Procurement, Expenses, Loyalty Program, Advanced Reports, Reseller Commission, Proforma Quotes, Daily Close Report, Cloud Sync, and Auto-Lock are each independently gated, alongside staff-seat and store-count limits
- A store-level Loyalty Program on/off toggle sits independently of plan tier — an entitled store can still pause the program without losing its tier/reward configuration
- Product and category names are stored lowercase and displayed uppercase (or Capitalized, per a store setting) consistently across Inventory, POS, Prescriptions, and report exports
- Dark mode
- Desktop app (Windows, macOS, Linux), Android app, and web dashboard, all backed by the same account

## Online Storefront (`web/`)
- Per-store public storefront at `/s/[slug]`, plan-entitlement gated (`StorefrontEntitlements`), with a 6-month slug-change cooldown; products show online by default, with a per-product "List on online store" switch and a per-store listing cap (`Starter`: `50` with owner/admin opt-in, WhatsApp + pickup + pay on delivery, 1 store-type preset, nightly rebuild, auto-relist on upgrade; `Pro`: `300` with admin-curated presets, adds transfer payment, nightly rebuild, popularity trim; `Enterprise`: unlimited products, all presets + custom accent colour, Paystack/Flutterwave, bookable services, language switcher, badge removal, on-demand publish). Items sharing a `variant_group` count as one listing-cap slot, unavailable items show "Temporarily unavailable" while keeping their slot, product sizes appear on cards, add-on-only items (`is_addon`) stay hidden from standalone catalog slots, and restaurant storefronts use "Menu" wording with dish add-on pickers (`per_unit_quantity`) plus nested checkout, order confirmation, and WhatsApp summaries
- Plan-aware storefront copy & checkout: "How ordering works", FAQs, page metadata, and checkout refusals reflect only the payment methods allowed on that store's plan
- Home page features up to eight best sellers (last 90 days, units and revenue weighted equally, in stock first), refreshed nightly at 23:00 Lagos only when the top eight changed
- Product cards show the product photo when it has one
- Home, Shop (searchable, paginated catalog), Services (Starter, Pro and Enterprise once support switches them on), and Checkout (`StorefrontCheckoutService` validates stock & auto-refunds unfulfillable Paystack payments); multi-branch owners get one storefront with branch routing (`/s/[slug]/[branch]`)
- Static pages rebuild automatically (debounced or scheduled nightly by tier, plus on-demand publish for Enterprise), dispatching per environment (`main` vs `dev`)

## Superadmin Panel (`web/`, a separate app from the store-facing dashboard above)
- PIN/password login gated to `super_admin`/`platform_admin`/`agent` roles; session token is memory-only, restored via a refresh cookie on reload
- Store Fleet: list/search/filter every store on the platform, view details (Overview / Sync / Activity tabs; Sync compares every synced table per device against the cloud and shows oldest unsent edit age; Storefront card shows Starter opt-in status & admin live toggle), assign an account manager, grant a trial, activate a paid plan for a bank-transfer payment (a super admin can opt in to paying the owner's referrer the standard referral reward, shown with the referrer and amount before confirming), mark/unmark demo, suspend/unsuspend, view billing history, register a new store
- Platform Users: list/search/filter every user, open a dedicated user detail page (`/admin/users/detail`), send notification, force password reset, grant a free trial, deactivate/reactivate, delete, and create new platform-level accounts (admin/agent/super admin)
- Impersonate a store: log in as that store's owner in the store-facing app, then return to the superadmin session via a one-time handoff code
- Demo login links: for a store marked demo, copy a permanent, reusable link (`{app}/start#key=…`) that signs anyone who opens it into the app as the demo store's owner, downloading the demo data onto a fresh browser; "Regenerate Demo Link" retires every link already shared
- One-time sign-in links: for a real (non-demo) store, generate a link that signs the client straight into their store; it expires after 30 minutes and works once. Opened inside WhatsApp, Facebook or a similar in-app browser, the app asks the client to open it in Safari, Chrome or Edge first instead of using it up; if the browser already holds another store it asks before replacing it (naming both stores and any unsynced changes) and only uses the link once confirmed
- Global Products: a platform-wide, read-mostly rollup over every store's inventory (category breakdown, per-product store-instance counts, stock-health and NAFDAC-compliance metrics), a bulk "Standardize Catalog" cleanup action, and a metrics CSV export
- Marketing: **Coupons** (create/edit/toggle/delete discount or trial-extension codes) and **Affiliates & Referrals** (program-wide settings, relationship/transaction ledgers, and an administrative credit-balance override that can name the referral a credit rewards and carry a payment reference) — a coupon-style referral program, distinct from the personal "My Referrals" page below
- My Referrals: every platform user's own personal referral code/link and who signed up through it
- Activity Log: a platform-wide audit trail across every store and staff account, searchable and filterable by action type
- System & Maintenance: live server health metrics, live Sentry error feed, default account-manager fallback, Pending Migrations runner, and R2 Database Backups panel (manual trigger, backup pruning with `d-m-Y_H-i` naming, frequency selector, and last-run tracking)
- Communications: **In-App Broadcasts** (create/toggle/delete banners shown in the store-facing app), **Email Campaigns** (pick an audience: everyone with a deliverable email, store owners, store staff, platform admins and agents, specific users, or typed email addresses; optionally send the body as sanitised HTML; preview exactly what recipients will see and send a test to one address first), and **User Feedback** (review and resolve/dismiss submitted crash reports and support tickets)
- Downloads: desktop (Windows/macOS/Linux) and Android release links, sourced live from the production CDN with per-platform existence/size checks
- Platform Settings: System Health, Billing & Plans (subscription tier limits/features + Pro Storefront Presets selector with impact counts and audit log), Dynamic Suggestions, Email Templates, Integrations (e.g. the Smartsupp chat widget), and Security (e.g. require email verification) — each tab saved independently
