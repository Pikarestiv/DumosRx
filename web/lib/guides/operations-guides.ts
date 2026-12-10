import type { GuideItem } from "./types";

export const OPERATIONS_GUIDES: GuideItem[] = [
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
      "Open Settings > Business Info and find the Business type card. You need the Manage store settings permission.",
      "Press Change and pick the option closest to what you sell most. The current type is marked 'Current'.",
      "Press Continue. DumosRx lists exactly what changes for this switch, for example Prescriptions leaving the menu when you move away from Pharmacy, or every product tracking stock when you move to Pharmacy.",
      "Press 'Switch to ...' to confirm, or Back to pick again. The change applies to this store only; its other devices pick it up on their next sync.",
    ],
    proTip:
      "Running several branches of different kinds? Switch each branch from its own Business Info page. A pharmacy branch and a supermarket branch can sit under the same owner.",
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
      "You have full control over permissions: use Settings > Roles & Permissions to decide which staff members are authorized to request or approve stock transfers.",
    videoPlaceholderText: "Video Walkthrough: Requesting, approving, and syncing stock transfers between branches",
  },
  {
    id: "till-relink",
    title: "Instant Till Re-link: Reconnect Devices Without Traveling or Sharing Passwords",
    category: "Device & Security",
    badge: "New Feature",
    readTime: "1 min read",
    videoDuration: "1:15",
    summary:
      "Re-link disconnected, formatted, or offline till computers in seconds using single-use 15-minute codes, without ever having to share your confidential owner password or master PIN with staff.",
    steps: [
      "Open DumosRx on your phone or owner device and go to Settings > Security > Sessions & Devices.",
      "Tap 'Generate Re-link Code' to view your 8-character single-use code with a 15-minute countdown.",
      "Share the 8 characters with your shop staff over phone or chat. The cashier enters the code directly on the till screen.",
      "The till immediately reconnects and resumes offline-first sync. If you are unreachable, your DumosRx CRM / Support team can generate a code on your behalf from the administrative portal.",
    ],
    proTip:
      "Codes are single-use and expire after 15 minutes. Every code consumption is securely logged in your store activity history with the device identity and timestamp.",
    videoPlaceholderText: "Video Walkthrough: Generating 15-minute till re-link codes and remote support fallback",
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
      "Open Settings > Staff and tap 'Add Staff'.",
      "Enter the employee's name, assign their role/permission group, and set their 4-digit login PIN.",
      "When cashiers arrive at work, they simply tap their profile or enter their PIN at the till lock screen.",
      "If a staff member departs, click 'Delete' to archive their login. Old sales and receipts remain 100% intact, and their account can be restored from the 'Deleted Accounts' tab at any time.",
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
      "Online orders appear in real time on the store's POS screen, allowing staff to prepare items for customer pickup or dispatch.",
    videoPlaceholderText: "Video Walkthrough: Setting up your webstore and managing online orders",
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
      "Open Settings, then the Business Info tab, and find the Online Storefront card (it needs a storefront address and a plan with custom branding).",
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
      "On the till, open Online Orders. Booked services show with a Booking badge. When the customer comes in, press 'Fulfill & Deduct Stock' and the sale is recorded with the service lines, without touching stock.",
    ],
    proTip:
      "A service with no price shows 'Price on request' and an Enquire on WhatsApp button instead of +, which suits services you quote case by case. Ask customers for feedback using the phone or email they booked with.",
    videoPlaceholderText: "Video Walkthrough: Listing services online, taking a booking, and fulfilling it at the till",
  },
];

