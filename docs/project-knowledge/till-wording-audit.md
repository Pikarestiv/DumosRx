# "Till" wording outside Settings: proposed replacements

**Status:** Awaiting the owner's approval. Nothing below has been changed.
**Date:** 2026-12-10. **Related:** DEC-014 (no "till" or "register" in the UI; "device" for hardware, "checkout" for the selling screen).

Settings no longer says "till". These are the user-facing strings elsewhere that still do. Internal names (`TillSession`, `admin-till-session`, `till-inspection`, `TILL_RELINK_CODE_ISSUED`, the `till-relink` guide slug, regex keywords in `client/lib/assistant/help-catalog.ts`) stay: they are code, URLs or search synonyms, not copy.

**Flagged: cash-drawer meaning.** Rows marked ⚑ use "till" for the cash drawer or for counting cash at end of day, not for a device. "Device" is wrong there. Proposed term: **cash drawer** (and "count the cash drawer" for end-of-day). Needs its own decision.

## Client app (`client/`)

| # | File:line | Current text | Suggested |
|---|---|---|---|
| 1 | `app/inspect/page.tsx:31` | What this till believes about its own sync. | What this device believes about its own sync. |
| 2 | `components/auth/admin-till-login.tsx:79` | Till access code | Support access code (support staff only) |
| 3 | `components/dashboard/unsynced-logout-dialog.tsx:16` | If this till was online while counting… | If this device was online while counting… |
| 4 ⚑ | `components/pos/spot-source-dialog.tsx:311` | Till Cash Drawer | Cash drawer |
| 5 ⚑ | `components/pos/spot-source-dialog.tsx:331` | No cash taken from till. | No cash taken from the cash drawer. |
| 6 | `components/procurement/order-screen/po-order-banners.tsx:45` | It was received or closed on another till… | …on another device… |
| 7 | `components/procurement/order-screen/po-order-banners.tsx:63` | This order was deleted on another till | This order was deleted on another device |
| 8 | `components/procurement/recovered-copies-notice.tsx:19` | Another till changed these orders before this till's edits reached the cloud. | Another device changed these orders before this device's edits reached the cloud. |
| 9 | `components/products/bulk-show-online-actions.tsx:114` | They stay in your inventory and on the till. | They stay in your inventory and at checkout. |
| 10 | `components/products/product-delete-dialog.tsx:65` | …removed from the catalog and the till. | …removed from the catalog and from checkout. |
| 11 | `components/products/product-details/product-image-section.tsx:143` | …category icon on every till and on your online store. | …on every device and on your online store. |
| 12 ⚑ | `components/reports/daily-close/daily-close-sync-note.tsx:11` | Syncing the latest sales from your other tills… | Syncing the latest sales from your other devices… |
| 13 ⚑ | `components/reports/daily-close/daily-close-sync-note.tsx:20` | This till couldn't refresh… Sales on other tills since then… | This device couldn't refresh… Sales on other devices since then… |
| 14 | `components/stock-batch/audit-cloud-banner.tsx:46` | Another Till | Another device |
| 15 | `components/stock-batch/audit-cloud-banner.tsx:118` | Another Till | Another device |
| 16 | `components/stock-batch/audit-cloud-banner.tsx:140` | …grant editing rights to this till… | …to this device… |
| 17 | `components/stock-batch/audit-presync-panel.tsx:55-56` | This till couldn't refresh… Sales made on other tills… | This device couldn't refresh… on other devices… |
| 18 | `components/stock-batch/audit-presync-panel.tsx:124` | …this till's last sync. | …this device's last sync. |
| 19 | `components/stock-batch/audit-presync-panel.tsx:146` | This till could not get the latest stock… what this till believes… | This device could not… what this device believes… |
| 20 | `components/stock-batch/count-freshness-warning.tsx:45` | …a sale on another till… | …a sale on another device… |
| 21 | `lib/db/sync-engine/recover-order-edits.ts:28` | Another till changed {order} first. | Another device changed {order} first. |
| 22 | `lib/hooks/use-cloud-audit-session.ts:91` | Another till submitted this audit… | Another device submitted this audit… |
| 23 | `lib/hooks/use-cloud-audit-session.ts:102` | …was submitted on another till. | …on another device. |
| 24 | `lib/hooks/use-cloud-audit-session.ts:118` | …already submitted on another till. | …on another device. |
| 25 | `lib/hooks/use-cloud-audit-session.ts:124` | …was reset on another till… | …on another device… |
| 26 | `lib/hooks/use-cloud-link.ts:73` | Till re-linked to DumosRx Cloud! | Device re-linked to DumosRx Cloud. |
| 27 | `lib/hooks/use-pre-audit-sync.ts:36` | …some changes from this till didn't upload yet. | …from this device… |
| 28 | `lib/utils/store-refusal-remedy.ts:16` | …to move this till to {store}. | …to move this device to {branch}. |
| 29 | `lib/utils/store-refusal-remedy.ts:17` | Ask the store owner which store this till should use. | Ask the owner which branch this device should work as. |
| 30 | `lib/constants/permissions.ts:53` | …does not encrypt the till's data. It takes effect on each till once that till is updated. | …the device's data. It takes effect on each device once it is updated. |

## Server strings shown in the app (`laravel-server/`)

| # | File:line | Current text | Suggested |
|---|---|---|---|
| 31 | `app/Http/Controllers/Api/Web/NotificationController.php:164-165` | Till Relink Code Issued | Device link code issued |
| 32 | `app/Http/Controllers/Api/Web/NotificationController.php:214` | A one-time re-link code was generated for your till. | A one-time code was created to link one of your devices. |
| 33 | `app/Services/TillRelinkService.php:125` | Till re-link code issued | Device link code issued (keep matching the old text in `format-notification.ts` and `NotificationController` for rows already stored) |
| 34 | `app/Services/TillRelinkService.php:138` | Till re-link code issued by admin {email} for {store} | Device link code issued by admin… |
| 35 | `app/Services/TillRelinkService.php:153-154` | Till re-linked with an admin-issued code / an owner code on {label} | Device re-linked with… |
| 36 | `app/Services/Storefront/StorefrontListingTrimmer.php:47` | They are still in your inventory and on the till. | …and at checkout. |
| 37 | `app/Http/Controllers/Api/App/AuditSessionController.php:42` | Unnamed Till | Unnamed device |
| 38 | `app/Services/Admin/AdminDailySummaryService.php:41,71` | Synced Tills / Devices; PWA & Device Tills | Synced devices; PWA and desktop devices (admin email only) |

## Website and guides (`web/`)

| # | File:line | Current text | Suggested |
|---|---|---|---|
| 39 | `app/faq/page.tsx:40` | What should I do if a store till gets unlinked… | …if a device gets unlinked… |
| 40 | `app/guides/page.tsx:163` | …configure your till permissions… | …configure your staff permissions… |
| 41 ⚑ | `lib/guides/finance-guides.ts:16` | …cash that should remain physically in the till drawer. | …in the cash drawer. |
| 42 ⚑ | `lib/guides/pos-guides.ts:12` | …reconciles your till cash drawer at Daily Close. | …reconciles your cash drawer at Daily Close. |
| 43 | `lib/guides/pos-guides.ts:134` | Held carts are stored… on the till… | …on the device… |
| 44 | `lib/guides/pos-guides.ts:154` | …thermal till rolls… | …thermal receipt rolls… |
| 45 | `lib/guides/pos-guides.ts:247` | …stays dimmed on the till… | …stays dimmed at checkout… |
| 46 | `lib/guides/pos-guides.ts:262, 271` | …ringing up a menu item on the till / Picking add-ons at the till | …at checkout |
| 47 | `lib/guides/inventory-guides.ts:155` | …syncs to your other tills… | …to your other devices… |
| 48 | `lib/guides/inventory-guides.ts:215` | Every till picks up the change… | Every device picks up the change… |
| 49 | `lib/guides/inventory-guides.ts:282` | …products on the till you are using. If two tills add… | …on the device you are using. If two devices add… |
| 50 | `lib/guides/operations-guides.ts:206` | …in Inventory > Services on the till. | …in Inventory > Services. |
| 51 | `lib/guides/operations-guides.ts:211` | On the till, open Online Orders. | At checkout, open Online Orders. |
| 52 | `lib/guides/operations-guides.ts:215` | …fulfilling it at the till | …fulfilling it at checkout |
| 53 | `lib/guides/procurement-guides.ts:6` | …Drafts, Undo and Another Till | …Drafts, Undo and Another Device |
| 54 | `lib/guides/procurement-guides.ts:18` | If another till is editing… if that till has walked away. If two tills… | another device… that device… two devices… |
| 55 | `lib/guides/procurement-guides.ts:23` | …on another till | …on another device |
| 56 | `app/admin/settings/[[...tab]]/settings-client.tsx:70` | Till Access (admin portal tab) | Device access (internal; optional) |

Rows 2, 38 and 56 are seen only by DumosRx support staff; change them last or leave them.
