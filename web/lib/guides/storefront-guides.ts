import type { GuideItem } from "./types";

export const STOREFRONT_GUIDES: GuideItem[] = [
  {
    id: "storefront-plans",
    title: "Online Storefront on Pro and Enterprise: What Each Plan Includes",
    category: "Online Storefront",
    badge: "New Feature",
    readTime: "3 min read",
    videoDuration: "2:30",
    summary:
      "Pro gives your shop a public online store with up to 300 products, three styles, your services and payment by transfer, mobile money or on delivery. Enterprise adds every style, your own colours, card payments, a language switch and instant publishing.",
    steps: [
      "Ask your account manager to switch your online store on. Your plan alone does not publish it. Customers can reach it at dumosrx.com/s/your-store or your-store.dumosrx.com.",
      "On Pro, your account manager picks your style from the styles on your plan and sets your details. On Enterprise, open Settings > Online store and change the look, colours, languages and opening hours yourself.",
      "Choose which products appear online with the List on online store switch on each product, or Product actions > Online store visibility > List all products on online store on the Products page (it lists every product in the store up to your plan's limit, skips controlled substances, and tells you how many it skipped). Controlled substances can't be sold online, so their switch stays off. Pro lists up to 300 products per store; turn one off to free a slot for another. Products sharing a Size group count as one slot together and show in the online menu as one dish card with a choice of size, items marked unavailable or Sold out stay visible online as Temporarily unavailable and keep their slot, and restaurant dishes with linked add-ons let customers pick per-item extras before adding to cart (nested in checkout and WhatsApp summaries).",
      "Set how customers pay. Pro takes bank transfer or mobile money (add your payment instructions) and pay on delivery. Enterprise can also connect a payout account under Settings > Online store to take card payments online.",
      "Publish your changes. On Pro, your home page (featured products, style, colours, services and languages) updates every night at 03:00 Lagos time. On Enterprise, tap Publish changes now in Settings > Online store. The Shop page, cart prices, stock and checkout are always live on both plans.",
    ],
    proTip:
      "If your Pro store has more than 300 products online when the cap starts, DumosRx keeps your 300 best sellers from the last 90 days listed and tells you in a notification. Nothing leaves your inventory or the till, and upgrading to Enterprise lets you switch the rest back on.",
    videoPlaceholderText: "Video Walkthrough: Setting up a Pro storefront, the 300-product cap, and Enterprise instant publishing",
  },
  {
    id: "starter-online-storefront",
    title: "Your Starter Online Storefront: Put Up to 50 Products Online",
    category: "Online Storefront",
    badge: "New Feature",
    readTime: "3 min read",
    videoDuration: "2:00",
    summary:
      "Starter gives your shop a simple public online store at dumosrx.com/s/your-store, also open at your-store.dumosrx.com: up to 50 products you choose, your services, orders by WhatsApp or the cart, pickup in store or pay on delivery, and the style made for your type of store.",
    steps: [
      "Make sure your store has an online address. If Settings > Online store says it isn't set up yet, contact your account manager and they will reserve one for you.",
      "Open Settings > Online store and tap Turn on my online store, or ask your account manager to switch it on for you. Nothing goes online until one of you does.",
      "If the card says your store isn't switched on yet, ask your account manager to switch it on. Your store page appears after the next nightly update at 03:00 Lagos time.",
      "Choose your products with the List on online store switch on each product, or Product actions > Online store visibility > List all products on online store on the Products page (it lists every product in the store up to your plan's limit, skips controlled substances, and tells you how many it skipped). Controlled substances can't be sold online, so their switch stays off. Starter lists up to 50 products per store; turn one off to free a slot for another. Products sharing a Size group count as one slot together and show in the online menu as one dish card with a choice of size, items marked unavailable or Sold out stay visible online as Temporarily unavailable and keep their slot, and restaurant items with linked add-ons let customers choose optional extras right before adding to cart.",
      "Add your WhatsApp number and switch on pay on delivery if you deliver, through your account manager. Customers can order on WhatsApp or check out in the cart and pay when they collect or when you deliver. Online card payment and bank transfer at checkout are part of the Pro and Enterprise plans.",
    ],
    proTip:
      "Put your 50 best sellers online first. The till stops at 50, and if you move down from Pro with more listed, DumosRx keeps your 50 best sellers from the last 90 days on the storefront and keeps the rest in your inventory and on the till. Upgrade to Pro and they go back online automatically.",
    videoPlaceholderText: "Video Walkthrough: Turning on a Starter storefront, picking your 50 products, and taking WhatsApp and pay-on-delivery orders",
  },
];
