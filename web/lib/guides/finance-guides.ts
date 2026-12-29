import type { GuideItem } from "./types";

export const FINANCE_GUIDES: GuideItem[] = [
  {
    id: "reports-center",
    title: "Reports: Pick a Report, Set Its Filters, Print or Export",
    category: "Reports & Finance",
    badge: "Reporting",
    readTime: "2 min read",
    videoDuration: "1:40",
    summary:
      "Every report sits in one list grouped by Sales, Inventory, Customers and Finance: sales, top sellers, returns, stock value, near-expiry, low stock, stock adjustments, loyalty, profit & loss, expenses and VAT (pharmacies also get Prescriptions dispensed). Open one to see its figures on screen, with only the filters that report uses and a note saying how fresh the data is.",
    steps: [
      "Open Reports > All reports and pick a report from the list (on a phone, tap it to open it on its own screen).",
      "Set the period with a preset like Last 7 days, or pick a single day on the calendar. Sales reports also filter by staff and payment method; a split sale counts under each method it used, for that method's part only. Stock and customer reports show what's on hand right now.",
      "Read the totals above the table, search the rows, and tap a sale to see what was in it.",
      "Use Print / Export to print or download a PDF or CSV. The 'Generated' line under the table records when it was run and with which filters. Analytics, the Daily Close list and the Branches view have the same Print / Export menu, and each Analytics tab exports its own report.",
    ],
    proTip:
      "An amber note means this device still has changes waiting to sync, so other tills won't see them yet. Reports you exported recently show as chips at the top of the list.",
    videoPlaceholderText: "Video Walkthrough: Opening a report, filtering by period and staff, and exporting it",
  },
  {
    id: "daily-close",
    title: "Daily close & Shift Reconciliation: Know the Cash Expected in Your Tills",
    category: "Reports & Finance",
    badge: "Financial Control",
    readTime: "3 min read",
    videoDuration: "2:20",
    summary:
      "Close the register at the end of each shift or business day. Daily close works out the cash that should be in the drawer from the day's trading: cash received from customers, minus change given back, minus cash refunds, minus cash paid out.",
    steps: [
      "At shift end, owners and anyone whose role has View reports open Reports > Daily close: it opens on today's close. Use the arrows for yesterday, or All days to scan every day in a period (quiet days show as No sales). Sales staff open Daily close from the menu to see My day: only their own sales and the cash from them to hand in.",
      "Review the day: Total sales (before refunds), how customers paid (cash, transfer, POS / card, on credit), Refunds and Sales after refunds. The payment method totals are before refunds; refunds are listed separately.",
      "Open 'Cash expected in tills' to see how it adds up: cash received from customers (the notes handed over, including the cash part of split payments), minus change given back in cash (even when the customer overpaid by transfer), minus cash refunded on returns, minus cash expenses paid out.",
      "Opening floats are not recorded, so add yours, then count the drawer and compare. Print or Export the day (PDF or CSV) to keep a record: the export lists the same lines in the same order as the screen, so the cash lines subtract to the same Cash expected. The list of days has its own Print / Export menu too.",
    ],
    proTip:
      "Every number on a day is tappable: Cash opens the cash sales (split sales included), Cash expected in tills and both profit figures open the calculation line by line. Cash expected can be below zero on a day when more change went out than cash came in. Staff can send their day to the owner on WhatsApp.",
    videoPlaceholderText: "Video Walkthrough: Running daily close, reconciling drawer cash, and generating Z-reports",
  },
  {
    id: "expense-amortization",
    title: "Expense Tracking & Amortization: Log Outgoings & Spread Prepaid Costs",
    category: "Reports & Finance",
    badge: "Accounting",
    readTime: "2 min read",
    videoDuration: "1:45",
    summary:
      "Track daily shop spending, utilities, and runner transport. Spread large upfront prepaid costs (like annual rent) evenly across monthly profit statements.",
    steps: [
      "Open Expenses and tap 'Add Expense'.",
      "Enter the amount, category (e.g. Generator Fuel, Cleaning, Packaging, Rent), and payment method.",
      "If the expense covers multiple months (such as quarterly or annual rent), enter the number of months in 'Spread over how many months?'.",
      "Save the expense. Full cash is deducted immediately from the drawer on payment day, while P&L reports amortize the cost evenly across months.",
    ],
    proTip:
      "Amortization ensures a single annual rent payment in January doesn't distort your monthly profitability throughout the rest of the year.",
    videoPlaceholderText: "Video Walkthrough: Logging expenses, cash vs bank payouts, and prepaid cost amortization",
  },
  {
    id: "in-app-assistant",
    title: "In-App AI Assistant: Instant Natural Language Guidance (100% Offline)",
    category: "Reports & Finance",
    badge: "Smart OS",
    readTime: "2 min read",
    videoDuration: "1:30",
    summary:
      "Ask questions in plain English directly on your store computer, even with zero internet. The assistant answers questions about sales, low stock, and how to use any feature.",
    steps: [
      "Tap the Assistant lightbulb icon in the header or select 'Ask the assistant' from the account menu.",
      "Ask a how-to question (e.g. 'How do I add a product?' or 'How do I run daily close?') to get step-by-step guidance and a direct navigation button.",
      "Ask an inventory question (e.g. 'What is low on stock?' or 'How much paracetamol do we have?') to get real-time answers from your catalog.",
      "Ask a sales question (e.g. 'What did I sell today?' or 'Total sales yesterday') filtered strictly by your staff permissions.",
    ],
    proTip:
      "The assistant runs entirely on your local store PC with zero external AI subscriptions, zero latency, and complete data privacy.",
    videoPlaceholderText: "Video Walkthrough: Interacting with the in-app assistant for instant reports and guidance",
  },
  {
    id: "supplier-payment-due-alerts",
    title: "Supplier Payment Due Dates: Never Miss a Payable",
    category: "Reports & Finance",
    badge: "Cash Flow",
    readTime: "2 min read",
    videoDuration: "1:15",
    summary:
      "Set a due date on a purchase order and DumosRx warns you on the dashboard and in the notification bell before the supplier payment is late, then flags the order Overdue.",
    steps: [
      "When creating or editing a purchase order, set the payment status to Unpaid or Partial and pick a Due Date.",
      "Three days before the due date, Needs attention on the dashboard shows 'N supplier payments due within 3 days' and the notification bell a 'Supplier Payments Due Soon' alert, both with the amount outstanding.",
      "Once the date passes, the dashboard row and the alert turn red ('N supplier payments overdue') and the order shows an Overdue badge in the Orders list. The dashboard row counts exactly the orders the Overdue or Due soon filter shows you.",
      "Record the payment on the order. When it is fully paid the alert and badge disappear.",
    ],
    proTip:
      "Tap the alert to jump straight to your orders, then sort by the Overdue badge to pay the most urgent suppliers first.",
    videoPlaceholderText: "Video Walkthrough: Setting a PO due date and clearing overdue supplier payments",
  },
];

