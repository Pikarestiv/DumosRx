import type { DidYouKnowTipDefinition } from "./did-you-know-tips";

export const POS_TIPS: readonly DidYouKnowTipDefinition[] = [
  {
    id: "pos-barcode-anywhere",
    title: "Scan barcodes from anywhere on the POS screen",
    description:
      "A USB or Bluetooth scanner works anywhere on POS without tapping search. It reads barcodes, batch numbers and GS1 codes.",
    permission: "process_sales",
    href: "/pos",
    actionLabel: "Open POS",
  },
  {
    id: "pos-camera-scan-mode",
    title: "Scan a whole basket with your phone camera",
    description:
      "Every scan beeps and shows what was added, with an Undo. The cart and Checkout stay right underneath.",
    permission: "process_sales",
    href: "/pos?action=scan",
    actionLabel: "Open scan mode",
  },
  {
    id: "pos-split-payments",
    title: "Accept Split Payments on a single receipt",
    description:
      "Mix cash, card, transfer and credit on one checkout. The change and the receiving account are worked out for you.",
    permission: "process_sales",
    href: "/pos",
    actionLabel: "Try in POS",
  },
  {
    id: "hold-resume-sales",
    title: "Park a cart on Hold and serve the next customer",
    description:
      "Hold a checkout in one tap when a shopper steps aside, then resume it later with every item and price intact.",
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
      "Log an out-of-stock request with the shopper's name and phone, so staff know to call when the order arrives.",
    permission: "process_sales",
    href: "/pos",
    actionLabel: "Go to POS",
  },
  {
    id: "pos-spot-sourcing",
    title: "Source out-of-stock items on the spot at POS",
    description:
      "Tap an out-of-stock tile to record a neighbour purchase at its real cost, so profit and Daily close cash stay right.",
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
      "Mark up a cart for a reseller and track their commission, or keep the markup as store revenue.",
    permission: ["process_sales", "override_price"],
    href: "/pos",
    actionLabel: "Open POS",
    gate: { key: "canUseResellerCommission", planLabel: "Pro & Enterprise" },
  },
  {
    id: "pos-returns-disposition",
    title: "Split returns between Restock and Damaged Goods",
    description:
      "On a refund, put sound units back on their original batches and write off opened or damaged ones separately.",
    permission: "void_refund_sales",
    href: "/pos?tab=history",
    actionLabel: "View Sales History",
  },
  {
    id: "pos-online-orders-claim",
    title: "Fulfil online orders once, from any till",
    description:
      "New online orders chime in POS. A sale is recorded only after the cloud confirms, so two tills can't fulfil one order.",
    permission: "process_sales",
    href: "/pos?panel=online-orders",
    actionLabel: "Open Online Orders",
    gate: { key: "canUseEcommerce", planLabel: "Pro & Enterprise" },
  },
  {
    id: "pos-calculator",
    title: "Work out sums right on the till",
    description:
      "Tap the calculator in the POS header or checkout (Alt + C). It never changes the sale and works offline.",
    permission: "process_sales",
    href: "/pos",
    actionLabel: "Open POS",
  },
];
