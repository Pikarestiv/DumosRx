# DumosRx landing page redesign: implementation brief

Designs: the "DumosRx landing page redesign" canvas (desktop 1440, phone 390) and the zip (`desktop/` and `mobile/`, each with @2x images and an `html/` folder). Both `html/` folders hold the same responsive page, so build one page, not two. `desktop/html/index.html` is a working reference: copy its layout, copy and behaviour using our own components and tokens. Don't paste the markup in as is.

**Push back** if a claim on the page doesn't match how the app or the plans really work. The page must never promise something the code doesn't do.

---

## What the page is for

People arriving from the WhatsApp, TikTok, Facebook and Instagram ads, mostly on phones. Many aren't tech-savvy. Two actions only: **Start free trial** and **WhatsApp**.

## Decisions

- **Message:** works offline first, own online store second.
- **For all shops**, with pharmacy strengths (batches, expiry) shown in their own section. Current customers are a pharmacy, a med spa and a hardware shop.
- **Colours:** four only. Brand blue #1D6FD8 (darker #124A99 for hover and text on pale blue), navy #0E2240, white and pale blue #E6F0FD. The one exception is the two store cards: each takes its background from that store's own theme (Cutis #33232A, Divamax #F2B705). Keep the logo and Inter.
- **Light only.** Remove the theme toggle from this page.
- **Plan names:** Free, Starter, Pro, Enterprise everywhere. Drop "Standalone", "Cloud", "Connect", "Multi-Store" and "HQ".
- **No "Most popular" badge**, same as Billing in the app.
- **One pricing section.** "Understanding Hybrid-Offline Operations" and "Plan Features Comparison" are deleted.
- **Server Config** stays hidden outside localhost.

## Sections, in order

1. **Header:** sticky. On phones: logo, WhatsApp, menu.
2. **Hero** with the live demo (below).
3. **Selling with DumosRx:** three real shops.
4. **Online store:** two real storefronts, linked.
5. **Stock and expiry:** batch chart, then a real app screenshot.
6. **At your counter:** six situations, each linked to its guide. Phones show four.
7. **What shop owners say:** Cynthia, Favour, and a card about remote help.
8. **Pricing:** four white receipts on pale blue, with the same six lines in the same order. On phones: plan tabs and one receipt, Starter first.
9. **Questions:** open on desktop, tap to open on phones.
10. **WhatsApp number**, then footer.

## The hero demo

Front end only. No API calls, nothing stored. Reference: `desktop/html/demo.js`.

- Starts with the network **off**, three products in the sale and two sales saved.
- Tapping a product adds one. **Charge** clears the sale and adds a pale blue slip.
- Network on: the pill reads "Sending N sales", the slips slide away after about a second, then "Up to date".
- Use the same words as the Sync activity brief: "Waiting for internet", "Up to date".
- At most three slips show. The sentence below always gives the full count.
- Respect reduced motion.

## Loading

- **Pricing must be in the first HTML.** On the live site it shows a spinner until the plans load. Render real prices at build time, then update from the API if they differ.
- Self-host Inter (files in `desktop/html/assets`). Serve the store and stock images as WebP at the size shown, and lazy-load everything below the hero.
- Hide the Smartsupp bubble on this page, or remove it. It competes with WhatsApp and covers buttons on phones.

## Plan facts used on the page: check each against the code

| | Free | Starter | Pro | Enterprise |
|---|---|---|---|---|
| Month / year | ₦0 | ₦3,000 / ₦30,000 | ₦8,000 / ₦80,000 | ₦15,000 / ₦150,000 |
| Devices | 1 | 1 | 3 | No limit |
| Staff accounts | Owner only | 3 | 10 | No limit |
| Online backup | None | Every 3 hours | Every 15 minutes | 15 minutes or less |
| Online store | None | 50 products | 300 products | Full, takes cards |
| Phone app | None | None | Yes | Yes |
| Prescriptions, expenses | None | Yes | Yes | Yes |

1. **Starter sync:** the live site says 30 minutes, and 6 hours for the dashboard. The Sync activity brief says 3 hours. The page uses 3 hours.
2. **Enterprise sync:** the live site says "real-time", "15-Min" and "15-min delay". The page says "15 minutes or less" until confirmed.
3. **Pro is priced per shop:** taken from "Billed per physical store location". Is Starter per shop too?
4. **After the trial:** can an account really move to Free with no payment?
5. **Product import:** which file types, and on which plans?
6. **Free plan:** does it run on Android, or only on computers? The page says "one computer".

## Before it goes live

- [ ] Cynthia and Favour approve what the page says about them, word for word. It is reported from what they told us, so it has **no quote marks**. If they send their own words, use those as real quotes.
- [ ] Cynthia is happy with "they kept failing her" being public.
- [ ] Add their photos. If there's no photo, remove the "Photo" circle.
- [ ] Chiamaka isn't quoted yet. Add a card when she has something to say.
- [ ] Remote help is something we can offer every plan, and during which hours.
- [ ] Cutis and Divamax are happy to have their stores shown and linked.
- [ ] "1,928 beauty products" is a count from 25 December 2026. Load it live or remove the number.
- [ ] Swap `logo-white.png` for the original logo file in white.
- [ ] Add analytics events: trial click, WhatsApp click (with section), demo used, plan tab.

## Fix elsewhere on the site

- **FAQ, payment methods:** "standard healthcare purchasing networks" isn't real. Replace with what you accept.
- **FAQ, data security:** "end-to-end encryption" is a specific claim. Only keep it if it's true.
- **Support page:** says Monday to Friday, 9am to 5pm. Enterprise is sold with "24/7 support". Pick one.
- **Support page number** (0814 123 0877) is not the WhatsApp sales number (0913 741 5823). Label them clearly.
- **"Till"** still appears in the FAQ and guides.

## Done when

- [ ] Works at 360, 390, 768, 1024, 1280 and 1440 px with no sideways scroll.
- [ ] The headline, both buttons and the prices show with JavaScript off.
- [ ] Every plan fact matches the plan config in the code.
- [ ] No "Photo" placeholders, invented quotes or dollar signs anywhere.
