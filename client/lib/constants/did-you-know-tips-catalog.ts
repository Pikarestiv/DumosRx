import type { DidYouKnowTipDefinition } from "./did-you-know-tips";

export const DID_YOU_KNOW_TIPS: readonly DidYouKnowTipDefinition[] = [
  {
    id: "pos-barcode-anywhere",
    title: "Scan barcodes from anywhere on the POS screen",
    description:
      "A USB or Bluetooth scanner works anywhere on POS without clicking the search bar first, and supports product barcodes, batch numbers, and GS1 2D packs.",
    permission: "process_sales",
    href: "/pos",
    actionLabel: "Open POS",
  },
  {
    id: "pos-split-payments",
    title: "Accept Split Payments on a single receipt",
    description:
      "Mix Cash, Card, Bank Transfer, and Credit on one checkout with automatic change calculation and destination account tracking.",
    permission: "process_sales",
    href: "/pos",
    actionLabel: "Try in POS",
  },
  {
    id: "hold-resume-sales",
    title: "Park a cart on Hold and serve the next customer",
    description:
      "Hold an in-progress checkout in one tap when a shopper steps aside, then resume it later with every item and price intact.",
    permission: "hold_sales",
    href: "/pos",
    actionLabel: "Open POS",
  },
  {
    id: "pos-proforma-quotes",
    title: "Send printable Proforma Quotes before payment",
    description:
      "Click Preview Quote in the POS cart to print or share an itemized price estimate without deducting shelf stock.",
    permission: "process_sales",
    href: "/pos",
    actionLabel: "Try in POS",
    gate: { key: "canUseProformaQuotes", planLabel: "Pro & Enterprise" },
  },
  {
    id: "customer-requested-products",
    title: "Attach customer contacts to Requested Products",
    description:
      "Log out-of-stock requests from POS with the shopper's name, phone, and deposit note so staff get alerted to call them on PO arrival.",
    permission: "process_sales",
    href: "/pos",
    actionLabel: "Go to POS",
  },
  {
    id: "pos-spot-sourcing",
    title: "Source out-of-stock items on the spot at POS",
    description:
      "Tap an out-of-stock tile to record an external neighbour purchase with exact buying cost so profit and Daily Close cash stay accurate.",
    permission: "process_sales",
    href: "/pos",
    actionLabel: "Open POS",
  },
  {
    id: "pos-service-sales",
    title: "Sell consultations & services alongside products",
    description:
      "Switch to the Services tab on POS to add walk-in services to the same cart without creating phantom stock batches.",
    permission: "process_sales",
    href: "/pos",
    actionLabel: "Open POS",
  },
  {
    id: "pos-reseller-markups",
    title: "Track Reseller Sales and Store Markups",
    description:
      "Mark up a cart for an independent reseller with automatic commission tracking, or claim the markup straight into store revenue.",
    permission: ["process_sales", "override_price"],
    href: "/pos",
    actionLabel: "Open POS",
    gate: { key: "canUseResellerCommission", planLabel: "Pro & Enterprise" },
  },
  {
    id: "pos-returns-disposition",
    title: "Split returns between Restock and Damaged Goods",
    description:
      "On a customer refund, return sound units back to their original FEFO batches while writing off opened or damaged units separately.",
    permission: "void_refund_sales",
    href: "/pos?tab=history",
    actionLabel: "View Sales History",
  },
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
      "Scanning a GS1 DataMatrix pack in PO Receiving fills both batch number and expiry date automatically, and Add Product can look up details.",
    permission: "manage_products",
    href: "/inventory/catalog",
    actionLabel: "Open Catalog",
  },
  {
    id: "bulk-import-catalog",
    title: "Import spreadsheets from QuickBooks or Moniebook",
    description:
      "Upload multi-sheet Excel or CSV files from Product Actions; DumosRx auto-maps known columns and flags duplicate rows before saving.",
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
    id: "daily-close-reconcile",
    title: "Reconcile your cash drawer with Daily Close",
    description:
      "Review Net Cash Expected (after cash refunds, cash expenses, and drawer spot sourcing) plus payment account totals in one view.",
    permission: "run_daily_close",
    href: "/reports?tab=daily-close",
    actionLabel: "Open Daily Close",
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
    id: "settings-scopes",
    title: "Settings is grouped by who a change affects",
    description:
      "Account settings apply to every branch, This branch settings to the branch picked at the top of that group, and This device settings only to the device in your hand.",
    permission: "manage_store_settings",
    href: "/settings/business-info",
    actionLabel: "Open Settings",
  },
  {
    id: "undo-restore",
    title: "Changed your mind after restoring a backup?",
    description:
      "In the browser app, Settings > Data & sync offers Undo restore until you close DumosRx. Restoring replaces everything on the device, so sync first.",
    permission: "backup_restore_data",
    href: "/settings/data-sync",
    actionLabel: "Open Data & sync",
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
    id: "change-business-type",
    title: "Switch a branch's business type safely",
    description:
      "Settings > Business info > Business type shows exactly what a switch changes for this branch before you confirm. Nothing is deleted: products, sales, customers and reports stay.",
    permission: "manage_store_settings",
    href: "/settings/business-info",
    actionLabel: "Business type",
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
    title: "Pause any item as Sold out right on POS",
    description:
      "Mark an item unavailable (Sold out in restaurants) straight from its POS tile when prep runs out, keeping it visible online as Temporarily unavailable until you restore it.",
    permission: "process_sales",
    href: "/pos",
    actionLabel: "Open POS",
  },
  {
    id: "restaurant-made-to-order-items",
    title: "Configure made-to-order items without shelf stock",
    description:
      "In any non-pharmacy store, choose Made to order under Stock (restaurants start there), add an optional estimated cost to see the profit per sale, and share one online slot with size groups.",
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
];
