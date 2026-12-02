# Decision Log

Significant product, business, operational, and architectural decisions. Link to canonical specs/docs rather than duplicating them.

## Decisions

### DEC-001 — Documentation Rationalisation & Progressive AI Context Policy
- **Date:** 2026-12-01
- **Status:** Accepted
- **Decision:** Keep existing technical/historical documents (`docs/FIXED_BUGS.md`, `docs/CLIENT_COMMENTS.md`, `docs/CLIENT_LIB_COMMENTS.md`, and the 3 large package `AGENTS.md` files) in place to preserve existing links, but stop auto-loading them. Govern all AI agents via [`../AI_CONTEXT_POLICY.md`](../AI_CONTEXT_POLICY.md) with a ~1,500–2,500 token `ALWAYS READ` baseline and section-targeted retrieval for package manuals.
- **Amendment (2026-12-02):** `docs/superpowers/plans/` was later removed (shipped build scripts, recoverable from git history); the one section worth keeping, the Android widget snapshot schema, moved into its spec.
- **Reason:** `docs/` exceeded 1.1M tokens and the three package `AGENTS.md` files totalled ~280k tokens (~149k in `client/AGENTS.md` alone), causing severe unnecessary context consumption on ordinary tasks.

### DEC-002 — Storefront Tier Entitlements, Listing Caps & Owner Opt-In
- **Date:** 2026-11-27
- **Status:** Shipped (on `dev` / PR #407)
- **Decision:** Gate storefront capabilities by effective plan (`starter`: opt-in via `owner_opted_in_at`, 50 online products, WhatsApp + pay on delivery, auto-relist on upgrade; `pro`: 300 online products, nightly rebuild, non-relisted popularity trim; `enterprise`: unlimited, on-demand rebuild, custom branding/Paystack).
- **Canonical Docs:** `laravel-server/config/storefront_entitlements.php`, `laravel-server/AGENTS.md` ("Storefront plan entitlements"), `web/AGENTS.md` ("Payment-aware storefront wording").

### DEC-003 — Stock Audit UX Overhaul & Intelligence Feature Scope
- **Date:** 2026-12-01
- **Status:** Accepted (Approved for build)
- **Decisions:**
  1. **Background Pre-Audit Sync with Change Summary:** Open the cached catalog immediately on Cycle Count launch instead of blocking behind a spinner; sync in the background and show the user both sync progress and an explicit summary of *if and what stock changed* when sync finishes.
  2. **Scan-to-Jump + `+/-` Steppers (No Scan-to-`+1`):** Scanning a barcode in Cycle Count jumps to and focuses that product rather than incrementing `+1` per scan; add POS-style `+`/`-` buttons around `Counted Qty` and optional **Blind Count** mode.
  3. **Defer Multi-Staff Concurrent Audit Sessions:** Hold off on section-level multi-till write concurrency because store owners generally enter audit figures themselves while staff count shelves (`CI-003`).
  4. **In-Place Modal Pencils for Audit Cost & Selling Price:** Remove inline `Counted Cost` / `Counted Selling` inputs and diff columns from Cycle Count to narrow table width; render pencil icons on `Cost Price` (opening the batch cost breakdown/edit modal in place) and `Selling Price` (opening the edit product modal in place).
  5. **Multi-Location Product Support:** Allow products to match multiple locations (comma-separated `products.location` plus distinct `stock_batches.location` values) so items stored in 2–3 places filter accurately.
  6. **Approved Intelligence, Traceability & Discovery Features:** Build Dead Stock (`30/60/90d`) + Will-Expire-Before-Sold report, inline PO Supplier Price History cue, Instant Batch-to-Customer Recall Traceability, lightweight Multi-Branch PO Rebalance -> Stock Transfer cue, Customer-Linked `Requested Products` arrival prompt, role- & plan-aware in-app `"Did you know?"` tips, and optional GS1 DataMatrix / barcode prefill. Keep Saturday `"Did you know?"` email as an unapproved `Idea` (`PO-006`).

### DEC-004 — Cycle Count: flag rows counted during a background sync instead of rebasing them
- **Date:** 2026-12-01
- **Status:** Accepted (owner decision on PR #408 review finding 5)
- **Decision:** Keep the background pre-count sync (the A-211 mitigation stays; counting is not blocked behind the pull). When a row was counted while the pull was running and its system quantity changed, do not guess which baseline the counter meant and do not move a ticked "matches" row. Flag it "Stock changed during sync, confirm your count", show the entered value next to the new system quantity (hidden in Blind Count), and hold Review/Submit until every flagged row is confirmed or re-entered.
- **Reason:** Whether a count taken mid-sync already reflects the sales the pull brought in is unknowable on the device; silently rebasing could post a wrong delta either way. A one-tap human confirmation is cheaper than either reverting to a blocking pull or guessing.
- **Canonical Docs:** `client/AGENTS.md` ("Counting on a device that is behind sync"), `docs/KNOWN_BUGS.md` A-211.
