# Product Opportunities

Unapproved feature ideas, UX improvements, and competitor patterns. Brainstorming here is **not** roadmap approval—once approved, move or link the item into [`../FEATURE_ROADMAP_SPEC.md`](../FEATURE_ROADMAP_SPEC.md).

Allowed statuses: `Idea` | `To Investigate` | `Under Evaluation` | `Approved` | `In Development` | `Shipped` | `Deferred` | `Rejected`

## Opportunities

### PO-001 — Stock Audit (Cycle Count) Speed & UX Optimisation
- **Status:** `Shipped` (shipped 2026-12-01; multi-staff concurrent counting sub-item remains `Deferred` per `CI-003` & `DEC-003`)
- **Shipped Scope:**
  1. Opens cached stock immediately while syncing in background, surfacing sync status + post-sync summary of *if and what changed*.
  2. Optional **Blind Count** mode toggle.
  3. **Scan-to-Jump** (USB/Bluetooth wedge + camera barcode locates product; no scan-to-`+1`) + POS-style **`+` / `-` steppers** on `Counted Qty` + inline bulk unit conversion hint.
  4. **Multi-location support** (comma/semicolon-separated `products.location` + distinct `stock_batches.location` values) with a Location filter pill.
  5. **Pencil modal triggers** on `Avg. Cost Price` (opens batch cost breakdown/edit modal with auto-focused cost input) and `Selling Price` (opens edit product modal with auto-focused selling price input), removing wide inline price-edit/diff columns.
- **Deferred Sub-Items:** Multi-staff concurrent audit writing (`Deferred` per `CI-003` — owners enter counts while staff count shelves).

### PO-002 — Multi-Branch Staff Login Disambiguation
- **Status:** `To Investigate` (raised 2026-11-28)
- **Problem:** DB enforces `UNIQUE(store_id, username)`, multi-store devices sync all stores' `users` rows, and the till login screen only takes `username + PIN` with no store picker—causing `ambiguous_multi_store_match` collisions (`CI-002`).
- **Options to Evaluate:**
  1. Add a branch/store selector on login when `matches.length > 1` (or always on multi-store devices).
  2. Enforce unique usernames across an owner's fleet or assign one global staff account across multiple stores.
- **Dependencies:** Offline PIN login (`client/lib/context/auth-login.ts`) and staff sync (`docs/state-machines/11-staff-accounts-and-tombstones.md`).

### PO-003 — "Import Messy Catalog & Count in DumosRx" Onboarding Playbook
- **Status:** `Idea` (raised 2026-11-28)
- **Problem:** Prospects on legacy tools (e.g. QuickBooks 2013) delay switching until they finish a painful manual stock-take (`CI-001`).
- **Value:** Shortens sales cycle by turning Cycle Count into an onboarding wedge rather than a prerequisite.
- **Next Step:** Validate messaging with Pharm Ify COUTH Ada and document in `docs/GTM_STRATEGY.md` if effective.

### PO-004 — Optional Product MRZ / GS1 DataMatrix & Barcode Prefill
- **Status:** `Shipped` (shipped 2026-12-01)
- **Scope:** Parses GS1 DataMatrix `(01)` GTIN + `(17)` Expiry + `(10)` Batch/Lot offline across Add Product, PO Receiving, Cycle Count, and POS Checkout, and optionally looks up barcode metadata (local sibling-store catalog / Open Beauty & Food Facts when online), **prefilling empty fields only when found** without blocking manual entry.

### PO-005 — Approved Retail & Pharmacy Intelligence Suite
- **Status:** `Shipped` (shipped 2026-12-01; see `DEC-003`)
- **Shipped Items:**
  1. **Dead Stock (`30/60/90d`) & Will-Expire-Before-Sold** capital exposure panel in Inventory Overview.
  2. **Inline PO Supplier Price History** (`"Last bought at ₦X from Supplier A (vs ₦Y from B)"`).
  3. **Instant Drug Recall / Batch-to-Customer Traceability** (`sale_item_batches` + legacy `sale_items` lookup).
  4. **Lightweight Multi-Branch PO Rebalance Cue** -> 1-click pre-filled Stock Transfer.
  5. **Customer-Linked `Requested Products` (Special Orders)** -> clickable `tel:` links + arrival prompt on PO receiving.
- **Remaining Unapproved Idea:** Weight-embedded EAN-13 scale barcode parsing (`20`–`29` prefixes) for supermarkets (`Idea`).

### PO-006 — Role- & Plan-Aware "Did You Know?" Tips + Optional Saturday Digest Email
- **Status:** In-app card `Shipped` (2026-12-01); Saturday email `Idea`
- **In-App Card (`Shipped`):** Rotating `"Did you know?"` feature discovery card on Dashboard Overview filtered strictly by the viewer's role permissions, and badged with plan availability (`"Available only on ..."`) when gated by subscription tier.
- **Saturday Feature-Tip Email (`Idea`):** Occasional Saturday email highlighting underused features tailored to store owners (`Idea` — thinking out loud, not yet scheduled for build).

### PO-007 — Opt-in "sync all my stores" for owner accounts on a multi-store till
- **Status:** `Idea` (raised 2026-12-01)
- **Problem:** a till holds one store's data at a time (per-store pull windows, one `X-Store-Id` per round). When an owner switches a store's till to another store, that store's pull can be interrupted partway (a cut stream, a closed tab), leaving movements without their batches until the owner switches there again (`A-434`, `docs/FIXED_BUGS.md`).
- **Idea:** let an owner account choose to sync every store it owns, one store's pull at a time to completion, instead of only the active store. Staff tills would stay single-store: a cashier's till should not hold another store's stock, costs or sales.
- **Trade-offs to evaluate:** roughly double the local data per extra store (Nest Amawbia alone has about 2,800 products and 3,500 batches); slower first syncs on weak devices; more load on a shared host that already cuts responses (`DUMOSRX-CLIENT-2J`); the tenant-scoping boundary that keeps staff out of other stores.
- **Cheaper alternative:** finish an interrupted store's pull the next time that store is active, and pull `stock_batches` before `stock_movements` within a round. Not yet checked against the pull ordering.
- **Dependencies:** `PullTenantScope`, per-store `_sync_state` windows (`docs/SYNC_PULL_PAGINATION.md`), `docs/state-machines/03-offline-sync-engine.md`. Roadmap pointer: `FEATURE_ROADMAP_SPEC.md`, "Owner accounts: sync every owned store on one till".

### PO-008 — Interactive square crop when uploading a product image
- **Status:** `Idea` (raised 2026-12-02)
- **Problem:** a gallery upload is centre-cropped to a square and shrunk to 512px automatically (`squareCropSource` in `client/lib/product-images/compress.ts`), and the user never sees the result. An off-centre product, such as a tall bottle, can be cut. The camera path already captures a square (`square-camera-dialog.tsx`).
- **Idea:** after choosing a file, show the square crop before upload. Smallest version: a preview with "Use this" and "Choose another". Fuller version: drag and zoom to reposition the crop.
- **Trade-offs to evaluate:** a full cropper adds UI and touch handling and slows an owner adding dozens of products; the preview step is much cheaper. How the storefront card fits images (`object-contain` in the POS card; storefront fit not checked) decides how much a bad crop matters.
- **Recommendation:** do not build yet. Revisit if customers report cut-off products, starting with the preview step.
- **Dependencies:** `client/components/products/product-details/product-image-section.tsx`, `client/lib/hooks/use-product-image-upload.ts`.

### PO-009 — Select mode with batch actions in the product catalog and services list
- **Status:** `Idea` (raised 2026-12-02; deferred, the bulk "online store" action covers all products for now)
- **Problem:** batch actions today (`Product actions` menu) act on the whole catalog or on whatever the filter shows, so an owner cannot pick specific rows. Show-online and hide-online are the main need; delete, change category and print labels are the others.
- **Idea:** a select mode that puts a checkbox in front of every row (products first, then services) with a batch action bar: list on the online store, remove from it, delete, and later change category and print barcode labels.
- **Hard parts:**
  - Selection across pages (Nest Amawbia has about 2,800 products), so "select all N matching this filter" and a visible count.
  - Delete is the dangerous action: soft-delete tombstones through sync, products with stock or sales history; reuse the existing delete guards and confirm with a count.
  - Listing online must respect the plan's online listing cap and the rules that keep `show_online` truthful, and report how many were skipped and why.
  - Services are a separate table with Enterprise-only storefront listing, so one shared selection hook with a per-list action set.
  - Mobile: long-press to enter select mode with a bottom action bar; per-action permission gating; selection state that does not re-render every row on a 2,800-row list.
- **Recommendation:** run a read-only design pass with mockups first, then build products, then services.
- **Dependencies:** `client/components/products/product-actions-menu.tsx`, `bulk-show-online-actions.tsx`, `use-bulk-show-online-mutation.ts`, `lib/db/queries/product-visibility.ts`; roadmap pointer: `FEATURE_ROADMAP_SPEC.md`, "Select mode with batch actions".

### PO-010 — Online LLM Function-Calling Router for DumosAI (Hugging Face Primary + Offline Fallback)
- **Status:** `Idea` (raised 2026-12-06)
- **Problem:** DumosAI (`client/lib/assistant/router.ts`) is an offline deterministic intent router (`intentRouterBrain` -> `TOOL_REGISTRY`), which guarantees offline availability, zero latency, RBAC checks (`authorizeToolCall`), and truthful local SQLite numbers, but returns a no-match/ambiguous reply when users phrase questions outside hardcoded patterns.
- **Idea:** Run `intentRouterBrain` locally first (~1 ms, zero quota). Only when it returns `none` or `ambiguous` and the device is online, send the user's question + allowed `TOOL_REGISTRY` schema to a **Laravel-proxied Hugging Face function-calling endpoint** (strictly returning `{ tool, args }`, never generating answers), then execute locally through `authorizeToolCall()` against SQLite.
- **Trade-offs & Guardrails:**
  - **Single provider to start:** No need to wire Gemini/Groq initially—just wrap the HF call behind one small server-side adapter so switching providers later is a 1-file change if free-tier limits/cold starts bite.
  - **Privacy:** Send only the user prompt and tool/argument schema—never inventory counts, sales figures, customer names, or prescriptions.
  - **Timeouts:** Give the remote HF call a short timeout (~2–3s) so cold starts or 429s cleanly fall back to the local no-match/ambiguous reply without blocking the till.

### PO-011 — On-Demand Product Images & R2-Linked Catalog Suggestions
- **Status:** `Idea` (raised 2026-12-06)
- **Problem:** Stores onboarding onto the online storefront often lack product photos, and `client/lib/constants/suggestions.ts` initializes product metadata without an image.
- **Idea (Batch-fill on hold):**
  1. **Name-linked R2 CDN images for `suggestions.ts`:** Keep `suggestions.ts` lightweight (product names/metadata only, no image files in the client bundle) and resolve shared curated images on Cloudflare R2 (`ProductImageService`) by product name/key when a suggested product is created.
  2. **Per-product on-demand image lookup / generation:**
     - **Real retail/pharmacy SKUs:** Hugging Face hosts generative/vision models (e.g. CLIP ranking, FLUX/SDXL), **not** a web image search engine. For real branded products, fetch real candidate photos via Open Food/Beauty Facts, stock photo APIs (Unsplash/Pexels for generic food/fashion), or web image search APIs—letting the owner pick from top results before saving to R2.
     - **Unbranded food / made-to-order items:** Optional `"Generate image"` preview via HF text-to-image for dishes/custom crafts (never for regulated pharmacy packaging).
- **Decision Note:** Hold off on catalog-wide batch auto-fill for now; focus on per-product on-demand + shared curated R2 assets for `suggestions.ts`.
- **Dependencies:** `laravel-server/app/Services/ProductImages/ProductImageService.php`, `client/lib/constants/suggestions.ts`, `client/components/products/product-details/product-image-section.tsx`.

### PO-014 — Narrow-Guide-Box OCR Scanner for NAFDAC Registration Numbers
- **Status:** `Idea` (logged 2026-12-08; Phase 1 text-based NAFDAC Greenbook prefill & GTIN ↔ NAFDAC bridge shipped 2026-12-14 via `DEC-018`)
- **Problem:** Typing a NAFDAC number manually works fast offline, but pharmacy staff onboarding shelves of loose/un-barcoded packs still benefit from pointing the camera at the `NAFDAC Reg. No.` line. Full-frame offline OCR (`Tesseract.js`) struggles with glossy blister foil and curved bottles and adds ~10–15 MB to the client bundle.
- **Idea:** Ship text-based NAFDAC lookup/prefill first (`normalized_nrn` matching in both Product Name and NAFDAC No. fields), then add a **narrow horizontal guide-box OCR scanner** (plus regex filtering for NRN formats) or an optional online Vision pack-snap fallback.
- **Dependencies:** Phase 1 `nafdac_catalog` SQLite reference table (`DEC-018`), `client/components/pos/camera-scanner-dialog.tsx`.

### PO-012 — "Stock looks wrong" flag for cashiers on tracked items
- **Status:** `Idea` (raised 2026-12-10, while narrowing the POS availability toggle to made-to-order items)
- **Problem:** A cashier who finds the shelf empty while the app shows stock has no good move. The Sold out toggle used to be the escape hatch, which hid the item without correcting the count or telling anyone. It is now limited to untracked items, so tracked items have no quick way to say the number is wrong.
- **Idea:** a "Stock looks wrong" action on a tracked item's POS card (permission `process_sales`) that records who flagged it and what they saw, notifies a manager, and leaves the item sellable. A manager resolves it with a stock adjustment or a cycle count.
- **Open questions:** whether to keep the item sellable or block it until resolved, how it reaches the owner (Action Center card, notification, both), and whether it feeds the stock-loss metric (`docs/STOCK_LOSS_METRIC.md`).
- **Dependencies:** stock adjustments, Action Center, the permission catalog (see `PO-` items on permissions if a dedicated key is wanted).

### PO-013 — "Waiting to sync" list on Data & sync
- **Status:** `Idea` (raised 2026-12-10, after a branch's store-type change sat in the queue for a day with 18 retries and the only trace was a "1 Change Unsynced" card, `A-465`)
- **Problem:** The dashboard card and the sidebar pill give a pending count and nothing else. Data & sync shows only the last sync time, so an owner or support agent cannot see what is waiting, how long it has waited, or why it keeps failing. The detail exists in `_sync_queue` (`table_name`, `record_id`, `operation`, `retry_count`, `last_error`, `created_at`) and in the API log, and is only readable from the browser console or the support-only diagnostics console (`/inspect`, `settings/diagnostics`).
- **Idea:** a "Waiting to sync" section on Data & sync listing each queued change in plain words (for example "Changed business type for Pikalocal 2, waiting since 09/12/2026 23:40, retried 18 times"), with the last error in a short readable form and a Retry now action. Items with many retries could raise a card in the Action Center instead of a bare count.
- **Live view (added 2026-12-15):** a collapsible panel on the same screen that follows the queue as it drains, showing items moving pending → syncing → done and keeping a few recent completions visible (the "scrolling" feel), capped at 50 rows. Build the static list first; the live view is a subscription to queue changes on top of it. Owners reach it from Settings > Data & sync.
- **Open questions:** how to describe each table's changes in plain language (reuse `describeActivity`?), whether `last_error` text is safe to show owners (server messages can include SQL, so it needs a mapped, readable form), whether the list is owner-only or also shown to staff, and whether "Retry now" should bypass the retry back-off.
- **Dependencies:** `_sync_queue` (`client/lib/db/sync-engine/queue-state.ts`), the unsynced Action Center card (`use-action-center-alerts.ts`), the diagnostics console (`components/settings/device-diagnostics.tsx`), `docs/SYNC_CRASH_REPORT_POLICY.md` on what error text may leave the device.

### PO-015 — Web Push notifications for the PWA (plan expiry, low stock, feature tips)
- **Status:** `Idea` (raised 2026-12-15)
- **Problem:** The only outbound channels are email (plan-expiry reminders) and in-app cards the owner sees when they open the app. An owner who is away from the till is not told about an expiring plan, low stock, or features they have not discovered.
- **Idea:** Web Push to installed PWAs. The client asks permission and registers a push subscription per device; Laravel stores it and sends via the Web Push protocol (VAPID keys) from queued jobs on a schedule. First messages: plan expiry (reuse the `subscriptions:remind` milestones), a daily low-stock / expiring-batch digest, and occasional "Did you know?" feature tips. Each category is separately toggleable.
- **State today:** no Web Push code exists. `client/public/sw.js` and the server `Notification` model are the only related pieces, so this is a new build on both sides.
- **Constraints:** iOS supports web push only for an installed PWA (16.4+), the Tauri desktop app would need its own path, and delivery is best effort, so email stays the reliable channel for expiry. Lock-screen text must stay generic (for example "3 products are low on stock"), with no sale or customer data. Sending from shared hosting is fine through a queued job and cron; it needs no long-lived connection, unlike the deferred WebSocket sync design.
- **Open questions:** per-device versus per-user delivery (an owner with three devices could be sent three copies; options are primary device only, or all devices with quiet hours), permission-prompt timing, how staff roles map to categories, and how to expire dead subscriptions.
- **Dependencies:** `client/public/sw.js`, `laravel-server/app/Models/Notification.php`, `SendSubscriptionReminders`, `did-you-know-tips-catalog.ts`, the Action Center alert sources.

### PO-016 — Admin Maintenance / No-Sync & Server-Actions Mode (Pseudo-Offline Migration Window)
- **Status:** `Idea` (raised 2026-12-22)
- **Problem:** When migrating infrastructure (for example, moving `laravel-server` and MySQL to a VPS) or performing server maintenance, active tills keep hitting the API for sync pushes/pulls and server-dependent actions. That risks partial writes during database cutover, noisy sync errors, or unnecessary retry exhaustion in `_sync_queue`.
- **Idea:** Add a super-admin / server-controlled **Maintenance / No-Sync Mode** that disables server syncs and server-only actions across the platform while keeping POS tills running smoothly in **pseudo-offline mode**—local sales, stock updates, and edits continue writing to local SQLite and queuing in `_sync_queue` until the new server is live and maintenance mode is lifted.
- **Open questions / Design notes:**
  - **Cutover signalling:** How clients learn maintenance has started before the old server goes completely dark (for example, a structured `503` maintenance response or a lightweight edge/DNS flag) so tills do not treat maintenance as a permanent sync failure or burn `_sync_queue` retry counts.
  - **UI & queue behaviour:** Show a calm status indicator (`"Server maintenance in progress — working offline; sync will resume automatically"`) and pause background sync / server-dependent UI actions (`web/` admin mutations, cloud-only operations) without blocking offline POS checkout or offline JWT `LicenseGuard`.
  - **Resumption:** Automatically resume queued sync once maintenance clears (and ensure cutover preserves sync watermarks/cursors cleanly).
- **Dependencies:** `client/lib/db/sync-engine/`, `client/lib/license/` (`LicenseGuard`), `laravel-server/app/Http/Controllers/Api/SyncController.php`, and `web/` super-admin controls.
