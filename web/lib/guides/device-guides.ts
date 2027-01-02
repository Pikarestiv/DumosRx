import type { GuideItem } from "./types";

export const DEVICE_GUIDES: GuideItem[] = [
  {
    id: "track-devices-by-imei-or-serial",
    title: "Track Phones and Gadgets by IMEI or Serial Number",
    category: "Inventory",
    badge: "New Feature",
    readTime: "3 min read",
    videoDuration: "2:30",
    summary:
      "Know exactly which phone, laptop or TV you hold, sold, took back or moved, by its IMEI or serial number, while stock still counts by quantity as before.",
    steps: [
      "Open the product and, under Stock, set Track each unit to IMEI (phones and tablets) or Serial (laptops, TVs, consoles). Update every till first: older app versions can't sell tracked devices. The option appears only in Electronics & Phones, General Store and Other stores (and in any store already tracking devices), so a pharmacy never sees it.",
      "Receive or count the stock as usual, then open the product's details and press Register devices. Scan or paste one number per line; turn on 'Two IMEIs per device' for dual-SIM phones. A number whose check digit looks wrong is flagged until you tick 'I've checked these numbers'.",
      "New devices show 'Waiting for cloud check' until the till syncs and the cloud confirms no other branch holds the same number. A device recorded twice shows 'Under review' and can't be sold until a manager sorts it out. Register phones when they arrive so they're ready to sell offline.",
      "At the till, scan the phone's IMEI or serial to add it straight to the cart, or tap the product and tick the devices the customer is taking. Checked devices sell offline like any sale, and the receipt prints each IMEI or serial.",
      "A phone that was never registered can be sold from the same picker: type or scan its number under 'New device?'. It needs a connection: the till keeps working while the cloud checks it, and only Pay waits. If the check can't finish, retry, remove the line, or hold the sale.",
      "Moving devices to another branch picks the exact devices; they stay checked at the other branch. On a return, tick each device coming back and mark any faulty one so it isn't restocked.",
      "If a count comes up short, the product's devices show 'Not confirmed at count' until someone ticks which ones are missing on the product's Devices panel. They can still be sold by scanning them.",
      "Inventory > Find IMEI / serial looks up any number on this till and shows its history. It appears for Electronics & Phones stores, and for any other store (except restaurants) once a product tracks each unit. Its Conflicts tab lists numbers recorded twice across your branches: fix the number, remove the registration, or record two serials as different devices. Only the owner can record an IMEI exception, with their PIN and a reason.",
      "When you fulfil an online order for a tracked product, each device you scan is held for that order while you pack it. Other tills that are online see 'Being packed for online order' and won't sell it. A till that is offline can't see the hold: if it sells the device, both sales are kept, you're alerted, and you pick another device for the order.",
      "Choose who gets an email when a device is recorded as sold twice in Settings > Stock alerts: the owner (the default), the owner and managers, or nobody. The alert always shows in the app.",
    ],
    proTip:
      "Two tills that are offline can't see each other's sales, so the same phone can occasionally be recorded as sold twice. DumosRx keeps both sales, alerts you when it syncs, and a manager fixes the record on the product's Devices panel by moving the later sale to the device the customer actually got.",
    videoPlaceholderText: "Video Walkthrough: Turning on device tracking, registering IMEIs, and selling a phone by scanning it",
  },
];
