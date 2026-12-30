import type { GuideItem } from "./types";

export const OPERATIONS_GUIDES: GuideItem[] = [
  {
    id: "dashboard-today-and-needs-attention",
    title: "Your Dashboard: Today's Figures and What Needs You",
    category: "Reports & Finance",
    badge: "Dashboard",
    readTime: "2 min read",
    videoDuration: "1:15",
    summary:
      "The dashboard shows today's sales, profit, stock value and how customers paid, then lists only the things that need you now. It works offline from this device's data.",
    steps: [
      "Sales today is the same figure as Daily close: every sale today before refunds. Under it you see how far ahead or behind you are compared with yesterday at the same time, and the refunds or the average sale.",
      "Profit today and Stock value need 'View financial reports'. Profit leaves out items with no cost price and says how many, and before the first sale it shows yesterday's profit. Its percentage is profit divided by sales after refunds, tax and items with no cost price, so it reads '% of net sales' on a day with refunds. Stock value is at cost; tap it for Inventory valuation.",
      "How customers paid splits today's sales by cash, transfer, card and credit. A split payment counts under each method, so the parts add up to Sales today. Before the first sale it shows yesterday's split, marked Yesterday.",
      "Finish setting up lists what is left to do, such as business info and batches with no expiry date. The ✕ hides it for 7 days. If your goods never expire, turn off Expiry warning in Settings > Stock alerts and the expiry row goes for good.",
      "Needs attention lists, most urgent first: expired stock, overdue supplier payments, online orders to pack (only while online), items you sell often that are out of stock, supplier payments due within 3 days, stock expiring soon (naming the product that expires first and the date) and items you sell often that are running low. Each row opens the list already filtered to those items. Supplier payments need access to Procurement and show the amount outstanding. The running low row only counts items sold in the last 30 days; when other items are also below their reorder level, it says how many more, and Inventory's Low Stock filter lists them all.",
      "Quick actions are Scan, Add stock, Daily close, Reorder, Add expense and Reports. You only see the ones your role allows.",
      "Branches today appears when you run more than one branch and can view reports. Each branch shows today's sales and total in its own currency and when it last synced; your own branch is live from this device. Other branches' figures come from the cloud, so offline you see the last ones with the time they were fetched.",
      "Sales staff see only their own sales, the cash they took and what they paid out from the drawer (cash expenses and spot-sourced stock bought with drawer cash, the same amounts Daily close takes off), a To do list with online orders and the shop's parked sales, and a Daily close card that opens their own day.",
    ],
    proTip:
      "When Needs attention says 'Nothing needs you right now', expired stock, supplier payments, orders and items running out are all clear.",
    videoPlaceholderText: "Video Walkthrough: Reading the dashboard's Today cards and clearing Needs attention",
  },
  {
    id: "settings-tour",
    title: "Find Your Way Around Settings",
    category: "Device & Security",
    badge: "Settings",
    readTime: "2 min read",
    videoDuration: "1:30",
    summary:
      "Settings is split by who a change affects: your whole account, the branch you are working in, or only the device in your hand. Switches save as soon as you flip them; names, addresses, tax and receipt text wait for Save changes.",
    steps: [
      "Account holds My profile, Security, Branches, Staff, Roles and Billing. These apply to every branch. Billing opens for the account owner and anyone whose role has Manage billing.",
      "This branch holds Business info (with Tax & currency), Checkout, Payment methods, Receipts, Online store, Stock alerts, Units and Categories. If you run more than one branch, pick which one you are editing in the switcher at the top of this group. Switching branch switches this device to it.",
      "This device holds Appearance, Data & sync and App & updates. A small chip marks anything inside that reaches further, such as the colour theme and automatic sync, which apply to every device at the branch.",
      "Appearance > Notifications sets whether this device chimes for a new online order or a new notification in the bell. It is on by default, and switching it off silences every notification chime on this device; popups, badges and the bell still show.",
      "Appearance > Time picks 12-hour (01:43 PM, the default) or 24-hour (13:43) times for this device, and whether the header clock shows seconds. Each device keeps its own choice. Printed receipts and PDF downloads follow the same choice. CSV and spreadsheet exports always use 24-hour times so they sort and import cleanly.",
      "Switches and small numbers save instantly and show a short 'Saved' note. For records like your business name or receipt text, press Edit, make your changes, then Save changes or Cancel. DumosRx warns you before you leave with unsaved changes.",
      "Help & support, open to everyone, holds the guides, the assistant and your account manager's contact. Danger zone sits below it in red. Device actions only affect this device; cloud actions affect every device on your account.",
    ],
    proTip:
      "Old links still work: Register Configs now opens Checkout, General opens Appearance, System opens App & updates, and Alerts opens Stock alerts.",
    videoPlaceholderText: "Video Walkthrough: The Account, This branch and This device groups in Settings",
  },
  {
    id: "data-sync-backups",
    title: "Data & Sync: Sync, Back Up and Restore a Device",
    category: "Device & Security",
    badge: "Settings",
    readTime: "2 min read",
    videoDuration: "1:45",
    summary:
      "Settings > Data & sync shows when this device last synced, lets you sync now, and keeps backups of everything stored on the device.",
    steps: [
      "Press Sync now to send and fetch changes straight away. Turn on Sync automatically and choose How often; this choice applies to every device at the branch.",
      "Under Backups, press Download to save a .drx file of everything on this device. Keep it somewhere safe.",
      "To restore, press Restore… and pick a .drx file. DumosRx asks first, because everything on this device is replaced and anything that hasn't synced to the cloud yet is lost.",
      "In the browser app, a banner offers Undo restore until you close DumosRx. The desktop app can't undo a restore, so download a fresh backup first.",
      "If this device shows different data from your other devices after a normal sync, use Re-download everything under Troubleshooting. Changes this device hasn't sent yet go up first and are never thrown away.",
      "The top of the page says in one sentence whether everything is in the cloud, and when this device last sent and received. Offline is normal: changes stay on the device and send by themselves when you're back online.",
      "Needs you lists anything the cloud refused, one card per problem. Use its button to fix it, or press Send to support; retrying won't help. On the way lists what sends by itself, such as each sale with its total, and Retry now on any that are waiting for a slow connection.",
      "The sync button at the top of every page, checkout and Settings included, shows the same status. Tap it to see what's sending or stuck; staff who can't open Settings see who to ask. If this device hasn't synced for more than a day, it says so, for example \"Synced 3 days ago\".",
    ],
    proTip: "Sync now before you restore, so the cloud already holds this device's latest sales. Clicking the sync pill at the bottom of the sidebar syncs; its i button shows the details and a link to Data & sync. On an iPad or phone, tap the i button or press and hold the pill: the details stay open until you tap outside or tap i again.",
    videoPlaceholderText: "Video Walkthrough: Syncing, downloading a backup and restoring with Undo",
  },
  {
    id: "payment-methods-and-accounts",
    title: "Payment Methods and Receiving Accounts",
    category: "Point of Sale",
    badge: "Settings",
    readTime: "1 min read",
    videoDuration: "1:15",
    summary:
      "Choose which payment methods cashiers see at checkout, and record the bank accounts and POS machines that card and transfer payments go into.",
    steps: [
      "Open Settings > Payment methods. Under Accepted at checkout, switch Cash, Card (POS machine), Bank transfer, Credit (pay later) and Split payment on or off. Each change saves straight away.",
      "Under Receiving accounts, press + Add account for each bank account, POS machine or mobile money wallet. Edit one with its pencil, or delete it from its ⋯ menu.",
      "Once at least one account exists, switch on 'Ask which account received the payment' so cashiers pick the account for every card and transfer payment.",
      "Taking payments on your online store is set up separately, in Settings > Online store.",
    ],
    proTip: "Name accounts the way your cashiers say them, such as 'GTBank POS 1', so the right one is picked every time.",
    videoPlaceholderText: "Video Walkthrough: Choosing payment methods and adding receiving accounts",
  },
  {
    id: "billing-and-plans",
    title: "Billing: Your Plan, Invoices and Referrals",
    category: "Device & Security",
    badge: "Owner and billing access",
    readTime: "1 min read",
    videoDuration: "1:00",
    summary:
      "One plan covers every branch on your account. Settings > Billing opens for the account owner, and for anyone the owner allows by turning on Manage billing for their role.",
    steps: [
      "Open Settings > Billing. The card at the top shows your plan and, during a trial or close to renewal, how many days are left with a Subscribe button for that plan.",
      "Under Compare plans, pick Monthly or Yearly. Your plan has a blue border; other plans say Choose or Switch to. Have a coupon? Tap the link to enter it.",
      "Billing history lists every payment, with any rebate support gave you and its reason shown under the amount paid, and Referrals shows your link and the credit you have earned.",
      "Questions about your plan? Your account manager's details sit at the bottom of the Plan tab, with Call and WhatsApp buttons.",
    ],
    proTip:
      "Manage billing is off for every role, Admin included, until you turn it on in Settings > Roles. Someone with it pays for your account, not their own, and the Danger zone stays yours. Staff without it see 'Contact account manager' wherever a plan link would be.",
    videoPlaceholderText: "Video Walkthrough: Reading your plan, subscribing and using a coupon",
  },
  {
    id: "change-business-type",
    title: "Change Your Business Type",
    category: "Multi-Store",
    badge: "Settings",
    readTime: "1 min read",
    videoDuration: "1:00",
    summary:
      "Your business type sets the words and modules DumosRx uses at a store: Menu items for a restaurant, Prescriptions for a pharmacy. Each branch has its own type, and switching never deletes your products, sales or reports.",
    steps: [
      "Open Settings > Business info, under This branch, and find the Business type card. You need the Manage store settings permission.",
      "Press Change and pick the option closest to what you sell most. The current type is marked 'Current'.",
      "Press Continue. DumosRx lists exactly what changes for this switch, for example Prescriptions leaving the menu when you move away from Pharmacy, or every product tracking stock when you move to Pharmacy.",
      "Press 'Switch to ...' to confirm, or Back to pick again. The change applies to this branch only; its other devices pick it up on their next sync.",
    ],
    proTip:
      "Running several branches of different kinds? Pick the branch in the switcher at the top of This branch, then change its Business info. A pharmacy branch and a supermarket branch can sit under the same owner.",
    videoPlaceholderText: "Video Walkthrough: Changing a store's business type and reading the confirm step",
  },
  {
    id: "branch-transfers",
    title: "Inter-Branch Transfers: Move & Borrow Stock Across Locations",
    category: "Multi-Store",
    badge: "Multi-Branch",
    readTime: "2 min read",
    videoDuration: "2:00",
    summary:
      "Running low at one pharmacy branch while another has excess? Borrow or transfer stock across your locations in seconds, keeping stock balanced without manual phone calls.",
    steps: [
      "Navigate to Inventory > Transfers (or tap 'Transfer Stock' directly from the POS).",
      "Select 'New Transfer', then pick your source branch (sending) and destination branch (receiving).",
      "Search for the products and specify the exact quantities to transfer.",
      "Submit the transfer. Real-time cloud sync immediately updates the stock registers across both branches.",
    ],
    proTip:
      "You have full control over permissions: use Settings > Roles to decide which staff can request or approve stock transfers, and the 'Let staff request transfers' switch in Settings > Checkout.",
    videoPlaceholderText: "Video Walkthrough: Requesting, approving, and syncing stock transfers between branches",
  },
  {
    id: "till-relink",
    title: "Instant Device Re-link: Reconnect Devices Without Traveling or Sharing Passwords",
    category: "Device & Security",
    badge: "New Feature",
    readTime: "1 min read",
    videoDuration: "1:15",
    summary:
      "Sign a signed-out device that already works as your branch back in within seconds using single-use 15-minute codes, without ever having to share your confidential owner password or master PIN with staff. A new or wiped browser still needs a normal sign-in.",
    steps: [
      "Open DumosRx on your phone or owner device and go to Settings > Security.",
      "Tap '+ Link a new device'. If you run more than one branch, pick the branch the device works as. You see an 8-character single-use code with a 15-minute countdown; tap New code for a fresh one.",
      "Share the 8 characters with your shop staff over phone or chat. The cashier enters the code on the unlinked device, under Settings > Data & sync > Have a re-link code? The code only works on a device that was set up for that branch.",
      "The device immediately reconnects and resumes offline-first sync. If it says it couldn't check the account against the data on the device, reconnect and tap Try again in the same window: the code is not needed again. If you are unreachable, DumosRx support can make a code on your behalf from the admin portal (Help them sign in > Till re-link code).",
    ],
    proTip:
      "Codes are single-use and expire after 15 minutes. The Devices list in Settings > Security shows every signed-in device and the branch it works as; rename one so your team recognises it, or sign it out if it goes missing.",
    videoPlaceholderText: "Video Walkthrough: Generating 15-minute device link codes and remote support fallback",
  },
  {
    id: "staff-permissions",
    title: "Staff Accounts, Roles & Cashier PINs: Control Access & Safe Account Archiving",
    category: "Device & Security",
    badge: "Team Security",
    readTime: "2 min read",
    videoDuration: "2:05",
    summary:
      "Create individual cashier logins with unique 4-digit PINs, fine-tune granular permission groups, and safely archive departing employees with 1-click restore.",
    steps: [
      "Open Settings > Staff and tap '+ Add staff'.",
      "Enter the employee's name, assign their role/permission group, and set their 4-digit login PIN.",
      "When cashiers arrive at work, they simply tap their profile or enter their PIN on the lock screen. To step away without signing out, open the account menu and choose Lock (or press Ctrl+L, ⌘L on Mac). To remove a profile from the lock screen, tap Manage under the profiles, then the ✕ on it.",
      "Forgot a PIN? Staff ask an admin to set a new one in Settings > Staff. The owner taps Forgot PIN? on the lock screen, signs in with their DumosRx email and password and sets a new PIN. That needs internet, and the owner's other devices use the new PIN after their next sync.",
      "If a staff member departs, open the ⋯ menu on their row and choose Delete to archive their login (Edit and Disable sign-in live in the same menu). Old sales and receipts remain 100% intact, and you can find and recover their account at any time by setting the Status filter to Deleted.",
      "Open the Activity log tab to see what happened at this branch, grouped by day: sales, stock, settings changes and sign-ins. Filter by person, action type or dates (the last 7 days to start) and tap Load more to go further back.",
    ],
    proTip:
      "Individual cashier PINs ensure that every void, refund, or discount is permanently attributed to the exact staff member who authorized it.",
    videoPlaceholderText: "Video Walkthrough: Managing staff rosters, assigning PINs, and recovering archived accounts",
  },
  {
    id: "online-storefront",
    title: "Online Webstore: Sell Online & Fulfill from Branches",
    category: "Online Storefront",
    badge: "E-Commerce",
    readTime: "2 min read",
    videoDuration: "2:20",
    summary:
      "Launch a professional customer-facing webstore under your brand. Customers can browse your shop, order online for pickup/delivery, and read about your store, branches and policies on one home page.",
    steps: [
      "Products in your catalog automatically list online unless 'List on online store' is turned off.",
      "Share your branded storefront URL (e.g. dumosrx.com/s/your-pharmacy) with customers on WhatsApp and social media.",
      "Customers can switch between branches, search available medicines, and complete purchases via Paystack.",
      "Your home page opens with your tagline and an open/closed status, then shows your best sellers from the last 90 days (refreshed nightly, in-stock items first), how ordering works, and a footer with your address and hours, so keep those details current in the app.",
      "Customers can pay at pickup, and by transfer or mobile money once your account manager adds your payment details; ask them to switch on delivery too if you offer it. Want it to look like your own business? See the guide 'Make Your Storefront Look Like Yours' to pick a style, accent colour, language and opening hours.",
    ],
    proTip:
      "New online orders show on the till within about a minute: a popup with a chime, and a count on the Online Orders button in POS. See 'Fulfil Online Orders at the Till' for how staff hand them over.",
    videoPlaceholderText: "Video Walkthrough: Setting up your webstore and managing online orders",
  },
  {
    id: "fulfil-online-orders-at-the-till",
    title: "Fulfil Online Orders at the Till",
    category: "Online Storefront",
    badge: "New Feature",
    readTime: "2 min read",
    videoDuration: "2:00",
    summary:
      "See new storefront orders as they arrive, and hand each one over exactly once, even with several tills open.",
    steps: [
      "When an order arrives, the till shows a popup with View and plays a short chime. The Online Orders button beside Held Sales in POS, and the POS menu item, show how many are waiting. Turn the chime off for one till in Settings > Appearance > Notifications; the same switch covers new notifications in the bell.",
      "Open Online Orders and press 'Fulfil & deduct stock'. The order is held for you for 5 minutes, and keeps being held while you work on it, up to 30 minutes. Another till sees who is handling it.",
      "Hand over the goods, then press Confirm fulfilment. The sale is recorded on your till only after the cloud confirms it, so two people can never record the same order.",
      "Fulfilling needs an internet connection. If the connection drops, the till says so and records nothing; reconnect and try again. Regular sales keep working offline as usual.",
      "If a till fulfilled an order but its sale never reached the cloud, Online Orders shows 'Sale not recorded'. A manager presses Recover on another till to record the same sale there, with the original prices.",
      "Managers can take over an order someone else is holding, and staff allowed to void and refund can cancel an order (a paid one is refunded or flagged for a refund).",
    ],
    proTip:
      "A till still on an older app version can't fulfil an order another till is holding. If it recorded a sale for an order that was already fulfilled, the cloud blocks it and a manager removes it from that till from the banner on its POS screen. Update every till so this can't happen.",
    videoPlaceholderText: "Video Walkthrough: Alerts, claiming an order, confirming it and recovering a sale",
  },
  {
    id: "customize-your-storefront",
    title: "Make Your Storefront Look Like Yours",
    category: "Online Storefront",
    badge: "Branding",
    readTime: "3 min read",
    videoDuration: "2:45",
    summary:
      "Choose a style that fits your business, set your accent colour, tell customers your hours and WhatsApp number, and offer your storefront in French and English, all from Settings.",
    steps: [
      "Open Settings > Online store, under This branch, and find the Storefront card (it needs a storefront address and a plan with custom branding).",
      "Under 'Look & details', pick a style: Workshop (dark banner, for hardware and general retail), Clinic (light and calm, for pharmacies) or Studio (elegant serif, for beauty, spa and fashion).",
      "Choose an accent colour from the swatches or type your own hex code. If the text on it would be hard to read, you will see a warning.",
      "Add a tagline, your WhatsApp number and a pickup time, and set your opening hours day by day. Your storefront then shows 'Open until 6:00 pm' or 'Closed, opens tomorrow at 8:00 am' automatically.",
      "Choose a default language and tick 'Let customers switch language' to show an English/French switch. Product names and your tagline stay exactly as you wrote them.",
      "Press 'Save look & details'. Your storefront updates once the next site rebuild finishes, which can take a while depending on your plan.",
    ],
    proTip:
      "Products without a price show 'Price on request' with an Ask button that opens WhatsApp with a ready-made message, so a WhatsApp number turns every unpriced item into a lead. With no WhatsApp number, the button becomes a Call link to the store phone.",
    videoPlaceholderText: "Video Walkthrough: Choosing a style, accent colour, hours and language for your storefront",
  },
  {
    id: "online-service-bookings",
    title: "Take Service Bookings on Your Storefront",
    category: "Online Storefront",
    badge: "New Feature",
    readTime: "2 min read",
    videoDuration: "2:15",
    summary:
      "Let customers book your services online from the same cart as your products. They pay now or at the store, get an order code that doubles as their booking code, and you see the booking in Online Orders on the till.",
    steps: [
      "Add your services with a price in Inventory > Services on the till. Give each one a category so customers can filter them.",
      "Ask DumosRx support to switch on 'Show this store's services on the storefront'. Services are part of the Starter, Pro and Enterprise storefronts. Your Services section then appears under Products, with category filters and a count.",
      "A customer taps + on a service to add it to the cart, alongside any products, and checks out with their name and phone number (an email is optional and gets a confirmation).",
      "They choose how to pay: pay at the store, transfer or mobile money if you have given payment details, or online where you accept online payment.",
      "They get an order code, a confirmation page they can print, and, if they gave an email, a confirmation email. There is no time slot to pick: call them on the number they gave to arrange a time.",
      "On the till, open Online Orders. Booked services show with a Booking badge. When the customer comes in, press 'Fulfil & deduct stock', then Confirm fulfilment, and the sale is recorded with the service lines, without touching stock.",
    ],
    proTip:
      "A service with no price shows 'Price on request' and an Enquire on WhatsApp button instead of +, which suits services you quote case by case. Ask customers for feedback using the phone or email they booked with.",
    videoPlaceholderText: "Video Walkthrough: Listing services online, taking a booking, and fulfilling it at the till",
  },
];

