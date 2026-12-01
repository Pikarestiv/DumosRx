# Decision Log

Significant product, business, operational, and architectural decisions. Link to canonical specs/docs rather than duplicating them.

## Decisions

### DEC-001 — Documentation Rationalisation & Progressive AI Context Policy
- **Date:** 2026-12-01
- **Status:** Accepted
- **Decision:** Keep existing technical/historical documents (`docs/FIXED_BUGS.md`, `docs/CLIENT_COMMENTS.md`, `docs/CLIENT_LIB_COMMENTS.md`, `docs/superpowers/plans/`, and the 3 large package `AGENTS.md` files) in place to preserve existing links, but stop auto-loading them. Govern all AI agents via [`../AI_CONTEXT_POLICY.md`](../AI_CONTEXT_POLICY.md) with a ~1,500–2,500 token `ALWAYS READ` baseline and section-targeted retrieval for package manuals.
- **Reason:** `docs/` exceeded 1.1M tokens and the three package `AGENTS.md` files totalled ~280k tokens (~149k in `client/AGENTS.md` alone), causing severe unnecessary context consumption on ordinary tasks.

### DEC-002 — Storefront Tier Entitlements, Listing Caps & Owner Opt-In
- **Date:** 2026-11-27
- **Status:** Shipped (on `dev` / PR #407)
- **Decision:** Gate storefront capabilities by effective plan (`starter`: opt-in via `owner_opted_in_at`, 50 online products, WhatsApp + pay on delivery, auto-relist on upgrade; `pro`: 300 online products, nightly rebuild, non-relisted popularity trim; `enterprise`: unlimited, on-demand rebuild, custom branding/Paystack).
- **Canonical Docs:** `laravel-server/config/storefront_entitlements.php`, `laravel-server/AGENTS.md` ("Storefront plan entitlements"), `web/AGENTS.md` ("Payment-aware storefront wording").
