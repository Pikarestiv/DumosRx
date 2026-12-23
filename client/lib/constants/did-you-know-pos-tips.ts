import type { DidYouKnowTipDefinition } from "./did-you-know-tips";

export const POS_TIPS: readonly DidYouKnowTipDefinition[] = [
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
    id: "pos-camera-scan-mode",
    title: "Scan a whole basket with your phone camera",
    description:
      "Tap Scan on POS to open scan mode: the camera stays open, every scan beeps and shows what was added with an Undo, and the cart and Checkout sit right underneath. A USB or Bluetooth scanner works in scan mode too, and staff who manage products can link a new barcode to a product on the spot.",
    permission: "process_sales",
    href: "/pos?action=scan",
    actionLabel: "Open scan mode",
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
    id: "pos-online-orders-claim",
    title: "Fulfil online orders once, from any till",
    description:
      "New storefront orders pop up with a chime and a count on the Online Orders button in POS. Fulfilling holds the order, and any phone you scan for it, while you pack, and the sale is recorded only after the cloud confirms, so two tills can't fulfil the same order.",
    permission: "process_sales",
    href: "/pos?panel=online-orders",
    actionLabel: "Open Online Orders",
    gate: { key: "canUseEcommerce", planLabel: "Pro & Enterprise" },
  },
  {
    id: "pos-calculator",
    title: "Work out sums right on the till",
    description:
      "Tap the calculator icon in the POS header or checkout (Alt + C on a computer). Drop in the cart total, take 10% off, copy the answer. It never changes the sale and works offline.",
    permission: "process_sales",
    href: "/pos",
    actionLabel: "Open POS",
  },
];
