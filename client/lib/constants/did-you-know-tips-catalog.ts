import type { DidYouKnowTipDefinition } from "./did-you-know-tips";
import { POS_TIPS } from "./did-you-know-pos-tips";
import { SETTINGS_TIPS } from "./did-you-know-settings-tips";
import { REPORTS_TIPS } from "./did-you-know-reports-tips";
import { DEVICE_TRACKING_STORE_TYPES } from "./store-types";

export const DID_YOU_KNOW_TIPS: readonly DidYouKnowTipDefinition[] = [
  ...POS_TIPS,
  {
    id: "sell-beyond-stock",
    title: "Sell incoming deliveries before paperwork finishes",
    description:
      "Turn on 'Allow sales beyond recorded stock' in Settings > Checkout to sell new cartons now. Costs settle on receipt.",
    permission: "manage_store_settings",
    href: "/settings/checkout",
    actionLabel: "Open Checkout",
  },
  {
    id: "blind-cycle-count",
    title: "Run Blind Counts & Scan-to-Jump in Stock Audits",
    description:
      "Cycle Count opens at once from saved stock. Turn on Blind Count to hide system figures, and scan to jump to a row.",
    permission: "perform_stock_audit",
    href: "/inventory/overview",
    actionLabel: "Open Inventory",
    gate: { key: "canUseAuditMode", planLabel: "Starter, Pro & Enterprise" },
  },
  {
    id: "track-devices-by-imei",
    title: "Sell phones and gadgets by IMEI or serial",
    description:
      "Turn on Track each unit, record each IMEI or serial on arrival, then scan it at the till. The receipt prints it.",
    permission: "manage_products",
    storeTypes: DEVICE_TRACKING_STORE_TYPES,
    href: "/inventory/catalog",
    actionLabel: "View Catalog",
  },
  {
    id: "multi-location-shelves",
    title: "Track products stored across multiple shelves",
    description:
      "List a product's locations, like Shelf A2, Back Store, Fridge 1, then filter by each one during Cycle Count.",
    permission: "manage_products",
    href: "/inventory/catalog",
    actionLabel: "View Catalog",
  },
  {
    id: "batch-cost-expiry-edit",
    title: "Fix batch cost, lot, or expiry typos in place",
    description:
      "Tap a product's cost breakdown or the Cycle Count pencil to correct cost, expiry or lot. Every edit is logged.",
    permission: ["edit_batch_details", "view_cost_fields"],
    href: "/inventory/catalog",
    actionLabel: "View Catalog",
  },
  {
    id: "batch-recall-traceability",
    title: "Trace any batch or lot number to customers",
    description:
      "Batch Recall Lookup shows the units left on the shelf and every customer, receipt and prescription for that lot.",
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
      "Print 50x25mm roll labels or 24-per-page A4 sheets, starting where a used sheet left off.",
    permission: "print_product_labels",
    href: "/inventory/catalog",
    actionLabel: "Open Catalog",
  },
  {
    id: "product-images-pos",
    title: "Add product photos for POS tiles & your webstore",
    description:
      "Add a photo on a product's Details panel so cashiers spot it faster and online shoppers see the real thing.",
    permission: "manage_products",
    href: "/inventory/catalog",
    actionLabel: "View Catalog",
  },
  {
    id: "gs1-datamatrix-scan",
    title: "Scan GS1 2D medicine codes for instant lot & expiry",
    description:
      "Scan a GS1 DataMatrix pack when receiving and the batch number and expiry date fill in by themselves.",
    permission: "manage_products",
    href: "/inventory/catalog",
    actionLabel: "Open Catalog",
  },
  {
    id: "bulk-import-catalog",
    title: "Preview and audit spreadsheet imports before saving",
    description:
      "Upload Excel or CSV from Product Actions. DumosRx maps the columns and previews every change before saving.",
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
      "Purchase orders save as you go. Close a part delivery short, or void a receipt made by mistake before stock sells.",
    permission: "manage_purchase_orders",
    href: "/procurement",
    actionLabel: "Open Procurement",
    gate: { key: "canUseProcurement", planLabel: "Starter, Pro & Enterprise" },
  },
  {
    id: "inter-branch-transfers",
    title: "Rebalance & transfer stock between branches",
    description:
      "Move surplus or near-expiry stock from another branch instead of ordering more.",
    permission: "request_stock_transfers",
    href: "/inventory/overview",
    actionLabel: "View Inventory",
    gate: { key: "canManageMultiStore", planLabel: "Enterprise" },
  },
  {
    id: "nafdac-greenbook-prefill",
    title: "Fill in drug details from the NAFDAC Greenbook",
    description:
      "Type a name, NAFDAC number or barcode when adding a product, pick a match, and the empty fields fill in offline.",
    permission: "manage_products",
    pharmacyOnly: true,
    href: "/inventory/catalog",
    actionLabel: "Add a Product",
  },
  {
    id: "prescriptions-refills",
    title: "Track prescriptions and chronic refill reminders",
    description:
      "Verify prescriptions, send them to POS for dispensing, and get a reminder when a chronic patient is due a refill.",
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
      "Set 'Spread over how many months?' on a lump expense so each month's Profit & Loss shows its true cost.",
    permission: "record_expenses",
    href: "/expenses",
    actionLabel: "Open Expenses",
    gate: { key: "canUseExpenses", planLabel: "Starter, Pro & Enterprise" },
  },
  {
    id: "offline-ai-assistant",
    title: "Ask the In-App Assistant — 100% offline",
    description:
      "Ask 'what's low on stock?' or 'total sales yesterday' from the header assistant. No internet needed.",
    permission: "view_dashboard",
    action: "open-assistant",
    actionLabel: "Ask the Assistant",
    gate: { key: "canUseAiAssistant", planLabel: "Pro & Enterprise" },
  },
  {
    id: "business-profile-checklist",
    title: "See what your business profile is still missing",
    description:
      "Business info counts what's filled in, from logo to TIN, and Complete profile jumps to the first gap.",
    permission: "manage_store_settings",
    href: "/settings/business-info",
    actionLabel: "Business info",
  },
  {
    id: "custom-receipts-a4",
    title: "Print thermal roll receipts or A4 Tax Invoices",
    description:
      "Pick 80 mm roll or A4 paper per device in Settings > Receipts. The Print button's arrow switches for one print.",
    permission: "manage_store_settings",
    href: "/settings/receipts",
    actionLabel: "Open Receipts",
  },
  {
    id: "instant-till-relink",
    title: "Link a device in seconds with a single-use code",
    description:
      "The owner taps Link a new device in Settings > Security for a one-time code that signs an already-set-up till back in.",
    permission: "manage_staff",
    href: "/settings/security",
    actionLabel: "Open Security",
  },
  {
    id: "custom-permission-groups",
    title: "Tailor custom roles for your staff",
    description:
      "Hide stock counts or cost margins from front-desk staff while managers still audit shelves and receive deliveries.",
    permission: "manage_roles_permissions",
    href: "/settings/roles",
    actionLabel: "Open Roles",
    gate: { key: "canCreateCustomPermissionGroups", planLabel: "Pro & Enterprise" },
  },
  {
    id: "online-storefront",
    title: "Publish live inventory to your online store",
    description:
      "List products at your own your-store.dumosrx.com address, take service bookings and fulfil web orders from POS.",
    permission: "manage_online_store",
    href: "/settings/online-store",
    actionLabel: "Open Online store",
    gate: { key: "canUseEcommerce", planLabel: "Pro & Enterprise" },
  },
  {
    id: "mark-item-unavailable",
    title: "Pause a not-counted item as Sold out right on POS",
    description:
      "Mark a not-counted item Sold out from its POS tile when prep runs out. Online it shows as Temporarily unavailable.",
    permission: "process_sales",
    href: "/pos",
    actionLabel: "Open POS",
  },
  {
    id: "restaurant-made-to-order-items",
    title: "Set up items you do not count in stock",
    description:
      "Choose Not counted under Stock for made-to-order items, and add an estimated cost to see each sale's profit.",
    permission: "manage_products",
    href: "/inventory/catalog",
    actionLabel: "Open Catalog",
  },
  {
    id: "restaurant-linked-addons",
    title: "Attach extras & toppings to menu dishes with Linked add-ons",
    description:
      "Create extras as Add-ons, then link them to dishes, with an optional price per dish or across a whole menu section.",
    permission: "manage_products",
    href: "/inventory/catalog",
    actionLabel: "Open Catalog",
  },
  {
    id: "lock-on-demand",
    title: "Lock the till when you step away",
    description:
      "Choose Lock in the account menu to return to the PIN screen without signing out. Ctrl+L (⌘L on Mac) works too.",
    permission: "process_sales",
  },
  {
    id: "dashboard-needs-attention",
    title: "Needs attention opens the exact list",
    description: "Each Needs attention row opens its list already filtered, stock or supplier payments due, so the count matches the list.",
    permission: "manage_products",
    href: "/inventory/catalog?status=expired",
    actionLabel: "See expired stock",
  },
  ...REPORTS_TIPS,
  ...SETTINGS_TIPS,
];
