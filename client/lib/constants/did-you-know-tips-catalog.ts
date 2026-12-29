import type { DidYouKnowTipDefinition } from "./did-you-know-tips";
import { POS_TIPS } from "./did-you-know-pos-tips";
import { SETTINGS_TIPS } from "./did-you-know-settings-tips";
import { REPORTS_TIPS } from "./did-you-know-reports-tips";

export const DID_YOU_KNOW_TIPS: readonly DidYouKnowTipDefinition[] = [
  ...POS_TIPS,
  {
    id: "sell-beyond-stock",
    title: "Sell incoming deliveries before paperwork finishes",
    description:
      "Switch on 'Allow sales beyond recorded stock' in Settings > Checkout to sell newly arrived cartons now and auto-settle costs on PO receipt.",
    permission: "manage_store_settings",
    href: "/settings/checkout",
    actionLabel: "Open Checkout",
  },
  {
    id: "blind-cycle-count",
    title: "Run Blind Counts & Scan-to-Jump in Stock Audits",
    description:
      "Cycle Count opens cached stock immediately while syncing in the background. Toggle Blind Count to hide system figures and scan to jump rows.",
    permission: "perform_stock_audit",
    href: "/inventory/overview",
    actionLabel: "Open Inventory",
    gate: { key: "canUseAuditMode", planLabel: "Starter, Pro & Enterprise" },
  },
  {
    id: "track-devices-by-imei",
    title: "Sell phones and gadgets by IMEI or serial",
    description:
      "Set Track each unit on a product, register each device's IMEI or serial when it arrives, then scan it at the till. The receipt prints the number, and Inventory > Find IMEI / serial shows any device's history.",
    permission: "manage_products",
    href: "/inventory/catalog",
    actionLabel: "View Catalog",
  },
  {
    id: "multi-location-shelves",
    title: "Track products stored across multiple shelves",
    description:
      "List comma-separated locations on a product (e.g. Shelf A2, Back Store, Fridge 1) and filter by each location during Cycle Count.",
    permission: "manage_products",
    href: "/inventory/catalog",
    actionLabel: "View Catalog",
  },
  {
    id: "batch-cost-expiry-edit",
    title: "Fix batch cost, lot, or expiry typos in place",
    description:
      "Click a product's cost breakdown or Cycle Count price pencil to correct batch cost, expiry, or lot number with a full audit log. Edits save immediately, even mid-count.",
    permission: ["edit_batch_details", "view_cost_fields"],
    href: "/inventory/catalog",
    actionLabel: "View Catalog",
  },
  {
    id: "batch-recall-traceability",
    title: "Trace any batch or lot number to customers",
    description:
      "Use Batch Recall Lookup to see remaining shelf units to quarantine alongside every customer, receipt, and prescription for that lot.",
    permission: "view_sales_history",
    href: "/inventory/overview",
    actionLabel: "Inspect Stock",
  },
  {
    id: "dead-stock-expiry-velocity",
    title: "Spot Dead Stock and batches expiring before sold",
    description:
      "See exact cash trapped in 30/60/90-day zero-sale items and batches whose 30-day sales pace won't clear before expiry.",
    permission: "view_reports",
    href: "/inventory/overview",
    actionLabel: "View Insights",
    gate: { key: "canUseAdvancedReports", planLabel: "Pro & Enterprise" },
  },
  {
    id: "barcode-labels-print",
    title: "Print barcode stickers on thermal rolls or A4 sheets",
    description:
      "Print 50x25mm roll labels or pack 24-per-page A4 sticker sheets with a custom start position so partly used sheets aren't wasted.",
    permission: "print_product_labels",
    href: "/inventory/catalog",
    actionLabel: "Open Catalog",
  },
  {
    id: "product-images-pos",
    title: "Add product photos for POS tiles & your webstore",
    description:
      "Upload or snap a photo on any product's Details panel so cashiers spot items faster at the counter and online shoppers see real pictures.",
    permission: "manage_products",
    href: "/inventory/catalog",
    actionLabel: "View Catalog",
  },
  {
    id: "gs1-datamatrix-scan",
    title: "Scan GS1 2D medicine codes for instant lot & expiry",
    description:
      "Scanning a GS1 DataMatrix pack in PO Receiving fills both batch number and expiry date automatically, and scanning into Add Product looks up the details on its own.",
    permission: "manage_products",
    href: "/inventory/catalog",
    actionLabel: "Open Catalog",
  },
  {
    id: "bulk-import-catalog",
    title: "Preview and audit spreadsheet imports before saving",
    description:
      "Upload Excel or CSV files from Product Actions; DumosRx auto-maps columns (including Expiry Date, Size / Strength, Shelf / Location, and Batch / Lot Number), previews every create, update, batch, and conflict, lets you download CSV reports, and records Import History so untouched runs can be undone once every till has synced.",
    permission: "manage_products",
    href: "/inventory/catalog",
    actionLabel: "Open Catalog",
  },
  {
    id: "po-supplier-price-history",
    title: "Compare supplier prices while raising a Purchase Order",
    description:
      "Purchase Order lines show what you last paid and which vendor offered a lower unit cost before you send the order.",
    permission: "manage_purchase_orders",
    href: "/procurement",
    actionLabel: "Open Procurement",
    gate: { key: "canUseProcurement", planLabel: "Starter, Pro & Enterprise" },
  },
  {
    id: "po-autosave-close-short",
    title: "Autosaving POs, Close Short & Void Receipt",
    description:
      "Purchase Orders autosave from the first item, let you close partial deliveries short, or void an accidental receipt before stock sells.",
    permission: "manage_purchase_orders",
    href: "/procurement",
    actionLabel: "Open Procurement",
    gate: { key: "canUseProcurement", planLabel: "Starter, Pro & Enterprise" },
  },
  {
    id: "inter-branch-transfers",
    title: "Rebalance & transfer stock between branches",
    description:
      "Move surplus or near-expiry stock from a sibling branch instead of over-ordering, or let cashiers borrow stock during a rush.",
    permission: "request_stock_transfers",
    href: "/inventory/overview",
    actionLabel: "View Inventory",
    gate: { key: "canManageMultiStore", planLabel: "Enterprise" },
  },
  {
    id: "nafdac-greenbook-prefill",
    title: "Fill in drug details from the NAFDAC Greenbook",
    description:
      "Type a product name, NAFDAC number or barcode in the Name box when adding a product, pick a match, and the empty fields fill in offline, with Undo if it picked the wrong one.",
    permission: "manage_products",
    pharmacyOnly: true,
    href: "/inventory/catalog",
    actionLabel: "Add a Product",
  },
  {
    id: "prescriptions-refills",
    title: "Track prescriptions and chronic refill reminders",
    description:
      "Verify prescriptions, hand off locked carts to POS for dispensing, and get alerted when chronic patients are due for refills.",
    permission: "manage_prescriptions",
    pharmacyOnly: true,
    href: "/prescriptions",
    actionLabel: "Open Prescriptions",
  },
  {
    id: "loyalty-points-rewards",
    title: "Reward repeat customers with Loyalty Points",
    description:
      "Automatically award points on qualifying purchases and let returning customers redeem points directly at checkout.",
    permission: "manage_loyalty",
    href: "/customers?tab=loyalty",
    actionLabel: "Configure Loyalty",
    gate: { key: "canAccessLoyaltyProgramPlan", planLabel: "Pro & Enterprise" },
  },
  {
    id: "customer-debt-ledger",
    title: "Track customer credit sales & FIFO repayments",
    description:
      "Record credit sales with optional limits and log partial or full repayments that settle oldest balances automatically.",
    permission: "view_customer_balances",
    href: "/customers",
    actionLabel: "View Customers",
  },
  {
    id: "expense-amortization",
    title: "Spread prepaid rent or bulk bills across months",
    description:
      "Set 'Spread over how many months?' when logging lump expenses so monthly Profit & Loss reports reflect true monthly costs.",
    permission: "record_expenses",
    href: "/expenses",
    actionLabel: "Open Expenses",
    gate: { key: "canUseExpenses", planLabel: "Starter, Pro & Enterprise" },
  },
  {
    id: "offline-ai-assistant",
    title: "Ask the In-App Assistant — 100% offline",
    description:
      "Ask 'what's low on stock?', 'total sales yesterday', or 'how do I run daily close?' from the header assistant without internet or API keys.",
    permission: "view_dashboard",
    action: "open-assistant",
    actionLabel: "Ask the Assistant",
    gate: { key: "canUseAiAssistant", planLabel: "Pro & Enterprise" },
  },
  {
    id: "business-profile-checklist",
    title: "See what your business profile is still missing",
    description:
      "Business info counts what is filled in, from logo and address to business registration number and TIN, and Complete profile jumps straight to the first gap. The dashboard checklist counts the same items.",
    permission: "manage_store_settings",
    href: "/settings/business-info",
    actionLabel: "Business info",
  },
  {
    id: "custom-receipts-a4",
    title: "Print thermal roll receipts or A4 Tax Invoices",
    description:
      "Pick an 80 mm roll or A4 paper for each device under Settings > Receipts > Paper width, and use the Print button's arrow for a one-off switch.",
    permission: "manage_store_settings",
    href: "/settings/receipts",
    actionLabel: "Open Receipts",
  },
  {
    id: "instant-till-relink",
    title: "Link a device in seconds with a single-use code",
    description:
      "The account owner presses Link a new device in Settings > Security for an 8-character code, so a new or wiped counter device reconnects without sharing passwords.",
    permission: "manage_staff",
    href: "/settings/security",
    actionLabel: "Open Security",
  },
  {
    id: "custom-permission-groups",
    title: "Tailor custom roles for your staff",
    description:
      "Hide exact stock counts or cost margins from front-desk staff while letting managers audit shelves and receive deliveries.",
    permission: "manage_roles_permissions",
    href: "/settings/roles",
    actionLabel: "Open Roles",
    gate: { key: "canCreateCustomPermissionGroups", planLabel: "Pro & Enterprise" },
  },
  {
    id: "online-storefront",
    title: "Publish live inventory to your online store",
    description:
      "List products online at your own your-store.dumosrx.com address, customize your storefront theme, accept service bookings, and fulfill web orders straight from POS.",
    permission: "manage_online_store",
    href: "/settings/online-store",
    actionLabel: "Open Online store",
    gate: { key: "canUseEcommerce", planLabel: "Pro & Enterprise" },
  },
  {
    id: "mark-item-unavailable",
    title: "Pause a not-counted item as Sold out right on POS",
    description:
      "Mark a not-counted item unavailable (Sold out in restaurants) straight from its POS tile when prep runs out, keeping it visible online as Temporarily unavailable until you restore it. Items counted in stock have no such button: a count that looks wrong is fixed with a stock adjustment.",
    permission: "process_sales",
    href: "/pos",
    actionLabel: "Open POS",
  },
  {
    id: "restaurant-made-to-order-items",
    title: "Set up items you do not count in stock",
    description:
      "In any non-pharmacy store, choose the not-counted option under Stock, worded Not counted, Made to order in Fashion or Made fresh in Restaurants (restaurants start there), add an optional estimated cost to see the profit per sale, and group sizes into one online dish card with a size choice and one online slot (type the dish name in 'A size of which menu item?' on every size; existing names are suggested).",
    permission: "manage_products",
    href: "/inventory/catalog",
    actionLabel: "Open Catalog",
  },
  {
    id: "restaurant-linked-addons",
    title: "Attach extras & toppings to menu dishes with Linked add-ons",
    description:
      "Add extras as an Add-on, then link them to dishes with an optional price on each dish, create a new add-on without leaving the form, or apply one setup across a whole menu section.",
    permission: "manage_products",
    href: "/inventory/catalog",
    actionLabel: "Open Catalog",
  },
  {
    id: "lock-on-demand",
    title: "Lock the till when you step away",
    description:
      "Open the account menu and choose Lock to return to the PIN screen without signing out. On a keyboard, Ctrl+L (⌘L on Mac) does the same.",
    permission: "process_sales",
  },
  {
    id: "dashboard-needs-attention",
    title: "Needs attention opens the exact list",
    description: "Each row on the dashboard opens Inventory already filtered to those items, so the count always matches the list.",
    permission: "manage_products",
    href: "/inventory/catalog?status=expired",
    actionLabel: "See expired stock",
  },
  ...REPORTS_TIPS,
  ...SETTINGS_TIPS,
];
