# DumosRx AI Context & Documentation Policy

Authoritative policy for how AI agents load, retrieve, and maintain repository knowledge without wasting context tokens.

## 1. Context Classifications

### ALWAYS READ (Target baseline: ~1,500–2,500 tokens)
Only load this minimal core before starting ordinary work:
1. Your agent entrypoint (`GEMINI.md`, `CLAUDE.md`, or `.cursor/rules/dumosrx.mdc`), which points to `.agents/AGENTS.md`.
2. `.agents/AGENTS.md` (core architecture, sync, security, DB, UI, and commit rules).
3. This policy (`docs/AI_CONTEXT_POLICY.md`).
4. `.agents/skills/strict-testing/SKILL.md` — **mandatory only when creating, editing, refactoring, or reviewing tests**.

Do **not** auto-load full package manuals, `docs/superpowers/`, `docs/FIXED_BUGS.md`, or `docs/CLIENT*_COMMENTS.md`.

### READ WHEN RELEVANT (On-Demand Retrieval)
Consult [`docs/README.md`](README.md) to locate the exact file(s) for your task, then read only what applies:

| Task Area | Retrieve On Demand |
|---|---|
| POS cart, checkout, held sales | `docs/state-machines/01-pos-cart-and-sales.md` |
| Inventory, batches, derived stock | `docs/state-machines/02-inventory-stock-and-autoheal.md`, `docs/STOCK_LOSS_METRIC.md` |
| Offline sync engine & cursors | `docs/state-machines/03-offline-sync-engine.md`, `docs/SYNC_PULL_PAGINATION.md`, `docs/SYNC_CRASH_REPORT_POLICY.md` |
| Purchase orders & receiving | `docs/state-machines/04-purchase-orders-and-receiving.md` |
| Prescriptions & refills | `docs/state-machines/05-prescriptions-and-refills.md` |
| Device linking, till auth, staff | `docs/state-machines/06-device-linking-and-till-sessions.md`, `11-staff-accounts-and-tombstones.md`, `docs/DEVICE_TABLE_AGREEMENT.md` |
| Stock audits & cloud leases | `docs/state-machines/07-stock-audit-and-distributed-leases.md` |
| Resellers, credit, licensing | `docs/state-machines/08-*`, `09-*`, `10-*` |
| Storefront, checkout, themes | `docs/state-machines/12-storefront-orders-and-intents.md`, `docs/storefront-redesign.md` |
| Web/PWA SQLite & indexes | `docs/DATABASE_CONCURRENCY.md`, `docs/LOCAL_DB_INDEXES.md` |
| Admin fleet & impersonation | `docs/ADMIN_STORE_LIFECYCLE.md`, `docs/ADMIN_IMPERSONATION.md` |
| Product, GTM, marketing, leads | `docs/FEATURE_LIST.md`, `docs/FEATURE_ROADMAP_SPEC.md`, `docs/GTM_STRATEGY.md`, `docs/marketing/` |
| Past decisions, customer/product intel | `docs/project-knowledge/` (`customer-insights.md`, `product-opportunities.md`, `action-register.md`, `decision-log.md`, `research-index.md`) |
| Approved feature designs | Matching spec in `docs/superpowers/specs/` |
| Package-specific conventions | **Search headings only** (`grep -n "^## " client/AGENTS.md` / `web/AGENTS.md` / `laravel-server/AGENTS.md`) and read only the matching section |

### NEVER AUTO-LOAD (Explicit Lookup Only)
Never include these in default context; open only by exact ID, anchor, or explicit user request:
- Full `client/AGENTS.md` (~149k tok), `laravel-server/AGENTS.md` (~93k tok), `web/AGENTS.md` (~38k tok)
- `docs/FIXED_BUGS.md` (~280k tok) — lookup by `A-*` ID only
- `docs/KNOWN_BUGS.md` (~39k tok) — search by ID/keyword, never read whole file
- `docs/CLIENT_COMMENTS.md` (~136k tok), `docs/CLIENT_LIB_COMMENTS.md` (~111k tok), `docs/SYNC_SERVER_RATIONALE.md` (~18k tok) — lookup by `#anchor` only
- `docs/superpowers/plans/*` (~260k tok historical plans/handoffs)
- `docs/STOREFRONT_REVIEW.md`, `docs/BUG_REVIEW_PROMPT.md`, `docs/dumosrx-seed-*.md`, `docs/partner-sop/*`, `docs/storefront-redesign/*.png`, `docs/*.pdf`

---

## 2. Progressive Context Retrieval
1. Read `ALWAYS READ` instructions.
2. Understand the task and identify affected packages/workflows.
3. Locate relevant code modules first (`grep`/`find`).
4. Retrieve only matching `docs/state-machines/`, `docs/superpowers/specs/`, `docs/project-knowledge/`, or specific `AGENTS.md` sections.
5. Expand context only if new dependencies emerge.

---

## 3. Authority Hierarchy & Handling Stale Docs (Resolving Conflicts)
1. **Current source code & DB migrations** — authoritative for implemented behaviour.
2. **Approved specs (`docs/superpowers/specs/`) & `docs/state-machines/`** — authoritative for intended design *only after verifying they weren't superseded by newer code*.
3. **`docs/project-knowledge/decision-log.md` & technical policies** — authoritative for recorded decisions and constraints.
4. **`docs/project-knowledge/`** — observations, unapproved opportunities (`Idea`/`To Investigate`), open actions, research pointers.
5. **Historical plans, older marketing/PDF exports, & bug/review archives** — background only, never override current code or newer decisions.

Many existing docs have drifted behind rapid development (e.g., `docs/marketing/` from 2026-09, `docs/LOCAL_DB_INDEXES.md` from 2026-09-28, `docs/state-machines/` from 2026-11-11, and PDFs from 2026-09). Whenever you read a doc for a task and spot drift against current code, reconcile it in the same change (or log it in `docs/project-knowledge/action-register.md` if outside scope). Never present an unimplemented spec or `product-opportunities.md` item as shipped behaviour.

---

## 4. Proactive Knowledge & Maintenance Rules
When substantial work or a meaningful product/customer discussion occurs:
- **Code/architecture changes:** Update the relevant package `AGENTS.md` section, `docs/FEATURE_ROADMAP_SPEC.md` / `SYSTEM_FEATURES_DOCUMENTATION.md` / `FEATURE_LIST.md`, or `docs/KNOWN_BUGS.md` -> `docs/FIXED_BUGS.md` in the same change.
- **Customer feedback / pain points:** Record or update patterns in `docs/project-knowledge/customer-insights.md` (anonymised where appropriate; never invent feedback).
- **Competitor / feature ideas:** Record in `docs/project-knowledge/product-opportunities.md` with status (`Idea`, `To Investigate`, etc.); do not duplicate the approved roadmap.
- **Non-code commitments / follow-ups:** Record or update `docs/project-knowledge/action-register.md`.
- **Significant decisions & technical constraints:** Record in `docs/project-knowledge/decision-log.md` and link canonical docs.
- **Keep records clean:** Update existing entries instead of duplicating; mark superseded decisions; never store secrets, credentials, or tokens; skip documentation for trivial edits.
