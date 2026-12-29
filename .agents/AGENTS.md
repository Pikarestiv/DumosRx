# DumosRx — Core AI Rules & Architecture Guidelines

Follow `docs/AI_CONTEXT_POLICY.md` for progressive context loading and `docs/README.md` to locate docs.

## 0. Package Docs (Section-Targeted Only)
This monorepo has three packages with large reference manuals: `client/AGENTS.md` (~8.4k lines), `web/AGENTS.md` (~2.3k lines), and `laravel-server/AGENTS.md` (~5.5k lines). **Never load a full package `AGENTS.md` file.** Search headings (`grep -n "^## " <pkg>/AGENTS.md`) and read only the section relevant to your task.

## 0.5 Git Worktree Setup (`laravel-server/`)
- **Never symlink `vendor/`** to the main checkout (Composer resolves `dirname($vendorDir)` back to main and silently tests unchanged code). Copy `vendor/` instead (or keep `vendor/{autoload.php,bin,composer}` as real files).
- Create gitignored `storage/framework/{cache,sessions,views}` and copy `laravel-server/.env` so `APP_KEY` and caches work.

## 1. Codebase Is Source of Truth
Treat current migrations and TypeScript/PHP types as authoritative over older docs (e.g. inventory uses `products` and `stock_batches`, not `medicines`/`inventory`).

## 2. Documentation & Knowledge Maintenance (Mandatory With Every Change)
- Update affected package `AGENTS.md` sections, `.agents/AGENTS.md`, or `docs/` in the **same change** as code.
- Move completed items out of `docs/FEATURE_ROADMAP_SPEC.md` into `docs/SYSTEM_FEATURES_DOCUMENTATION.md` / `docs/FEATURE_LIST.md`.
- New user-facing features (or changes/removals of existing ones) require updating **both** the guide entry in `web/lib/guides/` (`/guides/[slug]`) and the in-app `"Did you know?"` tip catalog in `client/lib/constants/did-you-know-tips-catalog.ts` (keeping `permission` and `gate` accurate).
- Log newly spotted unfixed bugs in `docs/KNOWN_BUGS.md`; move fixed bugs out of `docs/KNOWN_BUGS.md` (including summary/order tables) into `docs/FIXED_BUGS.md`.
- Preserve durable customer insights, product opportunities, open non-code actions, and significant decisions in `docs/project-knowledge/` per `docs/AI_CONTEXT_POLICY.md`.

## 3. Code Comments
Write self-documenting code; do not add explanatory inline or block comments. Limit inline comments to at most 2 lines for hyper-local hacks/workarounds. Migrate pre-existing explanatory comments in touched files to `/docs` or the package `AGENTS.md`.

## 4. Architecture & Separation
- **Client/Web (Next.js/Tauri):** Separate business logic (Hooks, Zustand, TanStack Query, Services) from Shadcn UI.
- **Laravel:** Separate Controllers (HTTP/routing) from Services (business logic).
- Keep files `<350` lines, modular, DRY, with no unused imports/variables.
- Never hardcode external URLs or endpoints in UI components; use `constants.ts` or `NEXT_PUBLIC_*` env vars.

## 5. Offline-First Sync
Any new synced table or column must match across `client/lib/db/schema.ts`, Laravel MySQL migrations, and sync push/pull. Run `npm run test:schema` in `client/` after schema changes.

Offline-first is the default. Only functionality that inherently depends on the online storefront (checkout, retrieving and claiming online orders, allocating devices to them, completing or recovering their fulfilment) needs a live server connection; it must never be completed locally and queued as though it succeeded. Do not add internet dependencies to POS, stock, counts, transfers or reports. Where an offline operation conflicts with an online reservation, keep it, detect the conflict at sync and resolve it through an audited workflow (DEC-026).

## 6. Design Language & Formatting
- **Typography & Accents:** `Inter` for body, headings and numbers in `client/`; no serif anywhere in the app. `client/app/globals.css` maps the legacy `font-serif` class to Inter and sets `tabular-nums` on `body` so money columns line up; do not add new `font-serif` usages. Deep emerald/navy primary with gold/muted-yellow alerts.
- **Colors & Cards:** Never use arbitrary hex classes in Tailwind. House card surface is `bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm` (NOT `bg-card`/`border-border`). Dialogs/tooltips use `bg-background/95 backdrop-blur-sm border shadow-sm`. Radix tooltips use `1000ms` delay.
- **Dates & Times:** Use `DD/MM/YYYY` with custom `DatePickerInput` (no native `<input type="date">`). Render instants via `formatDateSafe(value, "dd/MM/yyyy HH:mm", fallback)` (keep calendar-only dates date-only); it follows the device-local time-format preference, 12-hour by default (`22/12/2026 01:43 PM`), 24-hour when chosen. Receipts, PDF stamps and report PDF table rows follow it too; only CSV/XLSX exports, machine-read strings (`formatDateExact`), the license readout and server-formatted times stay 24-hour.
- **Device Labels:** Never render a bare `DRX-…` ID—always pair with `device_label` / `device_nicknames` (`ResolvesDeviceLabels` on server, `DeviceIdValue` on web; fallback `"Unnamed device"`).

## 7. MySQL Timezone Gotcha (`laravel-server/`)
Host MySQL runs `time_zone = SYSTEM` (EDT), while Laravel runs UTC (`config/database.php` sets `SET time_zone = '+00:00'`). Never use MySQL `NOW()`/`CURRENT_TIMESTAMP()` in raw SQL or migrations (sync watermarks compare UTC). In direct DB tools (e.g. phpMyAdmin), put `SET time_zone = '+00:00';` in the **same** query block for reads and writes on `TIMESTAMP` columns.

## 8. Security & Performance
- Prevent prototype pollution: never do `obj[userInputKey]`; use `Map` or `switch`.
- Never alter `LicenseGuard` anti-backdating logic without explicit instruction.
- Paginate/limit lists to 50 items.
- In `web/`, admin access tokens live in memory only (Zustand), never `localStorage`.

## 9. Testing & Validation
- Add/update tests whenever implementing features or changing calculations; cover data integrity, sync, and offline reconciliation.
- Never use `window.confirm`—use `AlertDialog` or a custom modal.
- For permission/role-gated UI changes, verify in a real logged-in browser, not just backend `tinker`/tests.

## 10. Commit Messages
Single-sentence [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `chore:`, `docs:`, `refactor:`, `test:`, etc.)—no multiline bodies.

## 11. Backward Compatibility
Assume all shipped PWA/desktop clients remain active against the current server: add columns/fields rather than repurposing, tolerate old and new forms on input, handle `NULL` explicitly (`orWhereNull`) in sync scoping queries, plan backfills, and document when compatibility shims can retire.

## 12. Never Run Destructive DB Commands to Inspect
`php artisan tinker` and `db:*` CLI commands read `.env` (real local MySQL), whereas `php artisan test` uses `:memory:`. Never run `migrate`, `fresh`, `reset`, `wipe`, `drop`, `truncate`, `delete()`, `update()`, or `save()` to inspect state—read source files or run read-only `SELECT`/`count()`/`pluck()`. Always get explicit user confirmation before writing to any database, and **never** touch production (`dumosrx.com`, `api.dumosrx.com`) without explicit clearance.
