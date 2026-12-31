import type { GuideItem } from "./types";

export const POS_GUIDES: GuideItem[] = [
  {
    id: "spot-sourcing",
    title: "POS Spot Sourcing: Sell Items Sourced from Outside or Neighbor Stores",
    category: "Point of Sale",
    badge: "New Feature",
    readTime: "2 min read",
    videoDuration: "1:45",
    summary:
      "Never turn away a customer when an item is out of stock. Pick it up from a nearby shop or partner pharmacy and ring it up on the spot. DumosRx tracks your true profit margin and automatically reconciles your till cash drawer at Daily Close.",
    steps: [
      "Tap any out-of-stock product tile, or click 'Source outside' on a cart line. The cart line shows it only when its quantity is more than you have in stock, which can only happen when the store allows sales beyond recorded stock; otherwise use the out-of-stock product tile.",
      "Enter the buying cost paid to the outside shop (sourcing cost) and your customer selling price to see your instant profit margin.",
      "Choose payment source: select 'Cash Drawer' if cash was taken from the register, or 'Owner Credit / Paid Externally' if paid on credit.",
      "Tap 'Add to Cart' and complete the sale as usual. DumosRx records the sourcing cost as the line's cost of goods and logs accurate profit without touching shelf batches.",
    ],
    proTip:
      "When paid from the cash drawer, Daily close subtracts the sourcing payout from Cash expected in tills, so your physical drawer cash balances with zero manual calculations. It is not booked as an operating expense, so your profit is not counted twice.",
    videoPlaceholderText: "Video Walkthrough: Ringing up externally sourced items and automatic cash drawer balancing",
  },
  {
    id: "split-payments",
    title: "Split Payments: Mix Cash, Card, and Bank Transfers on One Sale",
    category: "Point of Sale",
    badge: "Cashier Essential",
    readTime: "2 min read",
    videoDuration: "1:30",
    summary:
      "Accept multiple payment methods on a single receipt (such as part cash and part transfer) with automatic exact change calculations.",
    steps: [
      "Rings up the customer's items in the POS and tap the 'Charge' button.",
      "Select 'Mixed Payment' from the payment options.",
      "Enter the amount paid via each method (e.g., ₦5,000 Cash and ₦10,000 Bank Transfer).",
      "Confirm the split. The receipt prints with each split clearly itemized, and cash register balances update accordingly.",
    ],
    proTip:
      "If a customer pays more than the cash portion, DumosRx instantly calculates change due on the cash split without affecting the electronic payments.",
    videoPlaceholderText: "Video Walkthrough: Accepting split payments and calculating change accurately",
  },
  {
    id: "proforma-quotes",
    title: "Proforma Quotes: Generate Price Estimates Without Ringing Up Sales",
    category: "Point of Sale",
    badge: "Sales Tool",
    readTime: "2 min read",
    videoDuration: "1:20",
    summary:
      "Give customers an itemized price quotation for their prescription or shopping list before they commit, without deducting inventory or recording sales revenue.",
    steps: [
      "Add the requested products to the POS cart as normal.",
      "Tap 'Preview' in the cart's action row to open the Proforma Quote.",
      "Optionally select or enter the customer's name and contact information.",
      "Print or export the Proforma Quote. When the customer returns to buy, recall the quote and convert it to a live sale with a single click.",
    ],
    proTip:
      "Proforma quotes never deduct physical shelf stock until they are officially converted into completed sales.",
    videoPlaceholderText: "Video Walkthrough: Generating, printing, and converting proforma quotes into sales",
  },
  {
    id: "reseller-markups",
    title: "Reseller Sales & Markups: Track Third-Party Commissions & Extra Margins",
    category: "Point of Sale",
    badge: "Margin Booster",
    readTime: "2 min read",
    videoDuration: "2:00",
    summary:
      "Sell above or below normal list price. Mark up items for independent resellers with automated commission tracking, or retain store markups directly into your business revenue.",
    steps: [
      "Turn on 'Enable markup sales' in Settings > Checkout, and set the reseller commission in the row just below it.",
      "In the POS cart, tap 'Reseller / Store Markup' on the cart options.",
      "Choose whether this is for an independent reseller (with automated commission payout calculation) or store-retained markup.",
      "Enter the marked-up price. Sales receipts print normal prices while internal logs track commissions and list price differences.",
    ],
    proTip:
      "If a customer returns goods from a reseller sale, DumosRx automatically recalculates unpaid commission to match what was actually retained.",
    videoPlaceholderText: "Video Walkthrough: Applying reseller commissions and store markups at the counter",
  },
  {
    id: "customer-loyalty",
    title: "Customer Loyalty Program: Reward Points & Redemption at Checkout",
    category: "Point of Sale",
    badge: "Customer Retention",
    readTime: "2 min read",
    videoDuration: "1:40",
    summary:
      "Turn one-time shoppers into repeat buyers with automated customer loyalty points earned on every purchase and redeemable for discounts.",
    steps: [
      "Configure your points earning rate in Settings > Loyalty (e.g. 1 point for every ₦1,000 spent).",
      "Attach a customer to the POS cart by searching their phone number or name.",
      "Points are automatically calculated and awarded when the sale is completed.",
      "When a returning customer has enough points, select their available reward tier in the cart to apply an instant discount.",
    ],
    proTip:
      "Loyalty discounts apply transparently to the sale total and are safely recorded in the customer's purchase history for full auditability.",
    videoPlaceholderText: "Video Walkthrough: Enrolling customers, accumulating points, and redeeming rewards at checkout",
  },
  {
    id: "credit-sales",
    title: "Customer Debt Ledger: Manage Credit Sales & Track Repayments",
    category: "Point of Sale",
    badge: "Financial Control",
    readTime: "2 min read",
    videoDuration: "1:50",
    summary:
      "Allow trusted customers to purchase on credit while automatically tracking outstanding balances, debt ceilings, and payment logging.",
    steps: [
      "Select a registered customer in the POS cart.",
      "At checkout, choose 'Credit' or select 'Credit' as part of a mixed payment.",
      "Confirm the sale. The invoice prints with the outstanding balance clearly stated.",
      "When the customer makes a repayment, open Customers > Debt Ledger, click 'Record Repayment', and enter the cash or transfer amount.",
    ],
    proTip:
      "Set customer credit limits under their profile to prevent staff from overextending credit beyond approved store policies.",
    videoPlaceholderText: "Video Walkthrough: Selling on credit and logging customer repayments in the debt ledger",
  },
  {
    id: "hold-cart",
    title: "Park & Hold Transactions: Serve the Next Customer Without Losing Carts",
    category: "Point of Sale",
    badge: "Queue Buster",
    readTime: "1 min read",
    videoDuration: "1:15",
    summary:
      "Keep customer lines moving. If a buyer steps away to grab an additional medicine, park their cart on hold and serve the next person in line.",
    steps: [
      "When a customer needs to pause checkout, tap the 'Hold' button in the POS cart.",
      "The cart clears immediately, allowing you to ring up the next customer.",
      "When the first customer returns, tap the 'Held Sales' icon in the header.",
      "Tap 'Resume' on their parked cart to restore all items and customer details instantly.",
      "Switching branch with a sale in progress? DumosRx asks first: Hold sale and switch keeps it under Held sales at the branch you left, or you can discard it or stay.",
    ],
    proTip:
      "Held carts are stored safely in local SQLite on the till and persist even if the computer is restarted or switched off.",
    videoPlaceholderText: "Video Walkthrough: Holding, recalling, and managing multiple parked sales during peak hours",
  },
  {
    id: "custom-receipts",
    title: "Custom Receipts & A4 Invoices: Tailor Branding, Paper Sizes & Tax Details",
    category: "Point of Sale",
    badge: "Store Branding",
    readTime: "2 min read",
    videoDuration: "1:45",
    summary:
      "Customize thermal receipts with your pharmacy logo, header address, and custom footer slogans. Switch to full-width A4 Tax Invoices for corporate clients.",
    steps: [
      "Go to Settings > Business info and use the profile checklist to add your logo, address, phone number and Tax ID (TIN). Tap Edit, or any '+ Add' link, to fill them in.",
      "Go to Settings > Receipts. Edit the tagline and the two footer lines under Receipt text, and switch the logo, address, phone and barcode on or off under What's printed. The preview updates as you go.",
      "Choose your layout: Logo above or beside store name, thermal 80mm roll, 58mm roll, or full-width A4 page format.",
      "After a sale, pick 'Tax Invoice' in the receipt dialog to print a formal invoice that carries your TIN for institutional buyers.",
      "Print test receipts directly to your USB, Bluetooth, or network receipt printer.",
    ],
    proTip:
      "Paper format is remembered per device, so the sales counter can use thermal till rolls while the back-office PC prints formal A4 invoices. Need a one-time switch? Open the arrow beside 'Print Receipt' (or 'Print Quote') to print in A4 or Thermal (80mm) for just that printout without changing your device settings.",
    videoPlaceholderText: "Video Walkthrough: Configuring receipt headers, logos, tax numbers, and A4 invoice formats",
  },
  {
    id: "customer-returns-disposition",
    title: "Customer Returns & Refunds: Restock vs Damaged Goods Disposition",
    category: "Point of Sale",
    badge: "Pharmacy Essential",
    readTime: "2 min read",
    videoDuration: "1:40",
    summary:
      "Handle partial or full customer returns with granular disposition control. Return sound products back to inventory while writing off broken, unsealed, or compromised medicines as damage loss in a single transaction.",
    steps: [
      "Find the transaction in Sales History and tap 'Return / Refund'.",
      "Select the items being returned and set the 'Qty to Return' (the customer receives a full refund for all returned units). For dishes sold with linked extras, optionally turn on 'Include linked extras when selecting a main item' to select the dish and its attached extras together (the extras' return quantity follows the dish quantity, so returning 1 of 2 burgers returns 1 of 2 cheeses), or pick specific extras individually.",
      "If any units are broken, expired, or unsealed, enter the count under 'Damaged / Discard' and pick the reason.",
      "Review the breakdown: sound units return to stock batches, while damaged units are written off directly as inventory loss without touching shelf stock.",
      "Confirm to process the refund and update inventory and accounting automatically.",
    ],
    proTip:
      "Discarded medicines never re-enter saleable stock batches, protecting pharmacy safety standards while automatically logging an inventory write-off in your Profit & Loss reports.",
    videoPlaceholderText: "Video Walkthrough: Processing split customer returns with damaged medicine write-offs",
  },
  {
    id: "service-sales",
    title: "Service POS: Selling Walk-In Services Alongside Physical Products",
    category: "Point of Sale",
    badge: "New Feature",
    readTime: "2 min read",
    videoDuration: "1:35",
    summary:
      "Offer spa treatments, salon styling, consultations, clinical checks, or repair services alongside physical items in a unified POS cart without creating phantom inventory batches.",
    steps: [
      "In the POS screen, tap the 'Services' tab above the product list.",
      "Browse or search for the service (e.g., Full Body Massage, Consultation, Hair Styling).",
      "Tap 'Add to Cart' to include the service line item alongside any retail products the customer is purchasing.",
      "Adjust quantities as needed. Services never track shelf stock or block checkout on zero inventory.",
      "Complete payment with any supported tender (Cash, Card, Transfer, Split). Receipts print with services clearly designated, and sales revenue is recorded cleanly.",
    ],
    proTip:
      "Because services are tracked separately from physical goods, your inventory reports and cycle counts remain 100% accurate without phantom batch variances or artificial reorder alerts.",
    videoPlaceholderText: "Video Walkthrough: Ringing up mixed carts with physical products and service sales",
  },
  {
    id: "barcode-scanning",
    title: "Barcode Scanning: Ring Up Items with a USB Scanner or Your Camera",
    category: "Point of Sale",
    badge: "Cashier Essential",
    readTime: "3 min read",
    videoDuration: "1:20",
    summary:
      "Scan a product's barcode or batch number to add it straight to the cart, with a plug-in barcode scanner from anywhere on the POS screen, or with your phone or tablet camera in scan mode, which stays open while you scan a whole basket.",
    steps: [
      "USB or Bluetooth scanner: set the scanner to send Enter (or Tab) after each code. Most scanners do this out of the box.",
      "Open the POS and scan. You do not need to click the search box first: a scan is picked up anywhere on the POS screen, even after you have tapped a product or the cart.",
      "Scans are ignored while a dialog (such as Payment) is open or while you are typing in another field, so a scan never lands in the wrong place.",
      "Camera: tap Scan on the POS to open scan mode. The camera stays open with the cart underneath, so you can scan a whole basket without leaving the screen. The first time, allow camera access.",
      "Each scan beeps, flashes the frame green and shows 'Added' with the price and how many are now in the cart. Tap Undo on that message to take back exactly what that scan added. Holding a barcode in front of the camera adds it only once; move it away for a second to scan another of the same item.",
      "A red flash and a low double tone mean the scan did not add anything: the code is not in your products, or there is not enough stock ('Only 2 left' or 'Out of stock'). While scan mode is open, the + button on a cart line stops at the stock you have.",
      "Barcode not in your products: on a phone, scanning pauses and you can Link it to an existing product (it is saved on that product and scans straight in next time), Search, add a New product with the barcode filled in, or Skip. Link and New product need permission to manage products. On a computer scanning carries on, and the message and the scan log offer Link.",
      "If one barcode is on more than one product, scan mode asks which one you mean.",
      "On a computer, scan mode shows the camera, a Barcode box and a log of the last 10 scans on the left, and the usual POS cart on the right, so discounts, Hold and Charge work as normal. A USB or Bluetooth scanner works anywhere on the screen in scan mode, and every scan adds one unit, so scanning the same item twice adds two. After the first scan a 'USB scanner ready' chip appears at the top. You can also type a code in the Barcode box and press Enter. Pause camera turns the webcam off; the scanner and the Barcode box keep working.",
      "Typing in another box, such as the customer search, is never mistaken for a scan.",
      "Use the speaker button in scan mode to turn the beep off on this device, and the torch button (on phones that support it) in poor light. Close scan mode to return to the POS with the cart as it is, or tap Checkout to pay.",
      "The scanned code matches a product's barcode, batch number, or GS1 2D DataMatrix pack code. If nothing matches, the cart is left as it was.",
    ],
    proTip:
      "If a customer asks for an item you do not have in stock, tap 'Request' in the POS cart and attach their name and phone number so DumosRx alerts your team to call them the moment it arrives on a purchase order.",
    videoPlaceholderText: "Video Walkthrough: Scanning products into the cart with a USB scanner and the camera",
  },
  {
    id: "customer-requested-products",
    title: "Customer Special Orders: Log Missing Items & Get Arrival Call Prompts",
    category: "Point of Sale",
    badge: "New",
    readTime: "2 min read",
    videoDuration: "1:25",
    summary:
      "Turn out-of-stock enquiries into guaranteed sales. Log what a customer asked for with their phone number or deposit note, and get prompted to call them as soon as the delivery arrives.",
    steps: [
      "From the POS cart (or Inventory Catalog), tap 'Request' to open Log Missing Product.",
      "Enter the product name and quantity. Select an existing customer to auto-fill their phone number, or type the customer's name and phone manually.",
      "Add any deposit paid, brand preference, or urgency in 'Note / Deposit', then tap 'Save Request'.",
      "When that item is received on a purchase order, DumosRx pops up a 'Call customer' prompt with their phone number and note so your team can close the sale immediately.",
    ],
    proTip:
      "Multiple requests for the same pending product merge automatically, bumping the total requested quantity so your buyer orders enough for everyone waiting.",
    videoPlaceholderText: "Video Walkthrough: Logging customer product requests at POS and receiving arrival call alerts",
  },
  {
    id: "pos-item-availability",
    title: "Mark Not-Counted Items Unavailable (Sold Out) Right From the POS Grid",
    category: "Point of Sale",
    badge: "New",
    readTime: "1 min read",
    videoDuration: "1:00",
    summary:
      "Temporarily pause an item you do not count stock for directly from the POS grid without deleting it or hiding it from your catalog or online menu.",
    steps: [
      "Find the not-counted item on the POS grid and use the availability control on its card to choose 'Mark unavailable' (labelled 'Mark sold out' in restaurant stores). Items counted in stock do not show this control.",
      "While unavailable, the card stays dimmed on the till and refuses new cart additions or checkouts, and your online storefront shows it as 'Temporarily unavailable'.",
      "When the item is ready to sell again, tap the control on the same POS card (or edit the product in Catalog) and mark it available.",
    ],
    proTip:
      "Using the availability switch keeps the product's price, category, size group, and online storefront listing intact—customers can see you carry it while ordering is paused. If a tracked item's count looks wrong, correct it with a stock adjustment or an audit instead, so reports and reorder alerts stay right.",
    videoPlaceholderText: "Video Walkthrough: Toggling an item Sold out and back available from the POS card",
  },
  {
    id: "pos-menu-addons",
    title: "Selling & Returning Restaurant Dishes With Linked Add-Ons",
    category: "Point of Sale",
    badge: "New",
    readTime: "2 min read",
    videoDuration: "1:30",
    summary:
      "Attach extras like toppings or sides when ringing up a menu item on the till, keep standalone add-on-only items out of orphan sales, and handle paired partial returns cleanly.",
    steps: [
      "Click a menu item on the POS grid that has linked add-ons to open the add-on picker, set how many of each extra go on every unit of the dish, and tap 'Add to cart'.",
      "Same dish with different extras stays on separate cart lines, and increasing or decreasing the dish quantity scales attached add-ons proportionally.",
      "Items added as an Add-on ('What are you adding?' in the product form) stay hidden from direct standalone sale and are refused on barcode scan or held-cart recall without a parent dish.",
      "During a return, child extras indent beneath their parent dish line so you can refund either the main dish alone or individual extras up to what remains unreturned.",
    ],
    proTip:
      "Add-on-only items do not take up a catalog slot on your public storefront—customers customize them inside each dish's add-on picker instead.",
    videoPlaceholderText: "Video Walkthrough: Picking add-ons at the till, scaling cart lines, and processing partial returns",
  },
  {
    id: "pos-calculator",
    title: "POS Calculator: Quick Sums Without Leaving the Till",
    category: "Point of Sale",
    badge: "New",
    readTime: "1 min read",
    videoDuration: "1:00",
    summary:
      "Work out a discount, a bulk price or change due from a calculator button in the POS header and the checkout window. It never changes the sale, works offline, and a barcode scan still adds the product to the cart while it is open.",
    steps: [
      "Tap the calculator icon in the POS header, or the same icon in the checkout window. On a computer, Alt + C opens and closes it.",
      "Type with the keys, or click the display and use your keyboard. 'Cart total' drops the current total into the sum, and the answer updates as you type.",
      "Percent works the way a till needs it: 7,250 − 10% gives 6,525, and 7,250 + 7.5% gives 7,793.75.",
      "Tap 'Copy' to copy the plain number, then paste it where you need it. Tap the clock icon to see your last 20 answers and tap one to reuse it.",
    ],
    proTip:
      "History stays on this device only and is cleared when you sign out, so the next cashier on a shared till starts clean.",
    videoPlaceholderText: "Video Walkthrough: Working out a discount and change due with the POS calculator",
  },
];

