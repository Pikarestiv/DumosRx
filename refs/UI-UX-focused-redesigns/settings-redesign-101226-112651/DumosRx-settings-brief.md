# DumosRx Settings revamp: implementation brief

Designs: the "DumosRx Business Info redesign" canvas. Its pages are **Components & sidebar** and **Page redesigns** (round 1 = Business Info + Business type).
The designs are mockups. Match their layout, copy and behaviour using our existing components and tokens. Don't copy the mockup markup.

**Push back** if something conflicts with how the code or data actually works. If a move changes data scope (account / branch / device), stop and ask. Don't rewire it silently.

---

## Decisions already made

- **Three scopes**, and the sidebar shows them:
  - **Account** (owner-wide): My profile, Security, Branches, Staff, Roles, Billing
  - **This branch**: Business info, Checkout, Payment methods, Receipts, Online store, Stock alerts, Units, Categories
  - **This device**: Appearance, Data & sync, App & updates
  - **Danger zone**: on its own at the bottom, in red text, with no group header
- **Currency and VAT are per branch** (`stores` row). They live in a new "Tax & currency" section on Business info, not at account level.
- **Billing is account-level** (`subscriptions.user_id`) and owner-only.
- **Stock alert switches are per branch** (`stores`). Thresholds stay per product.
- **Business type is per branch.** Switch copy: "Nothing is deleted. Your products, sales, customers and reports stay." Show the two flag warnings from `describeStoreTypeSwitch` above it. (ProductBehaviourGuard was checked and supports this.)
- **No "till" or "register" in the UI.** Use **device** for hardware and **checkout** for the selling screen and its rules. Internal names like `TillSession` stay.

## Two save patterns (the core rule)

- **A. Preferences save instantly:** switches, dropdowns, small numbers (save on blur). Show a small "Saved" pill near the card or page title for about 2 s. No pencil, no ✕, no Save button.
- **B. Records:** names, addresses, IDs, tax/currency, receipt text, permissions. Read-only view with a labelled **Edit** button (pencil + "Edit") at the top right of the card. Edit mode: the card gets a blue border, fields become inputs, and the footer has **Cancel** + **Save changes** on the right. Never a ✕. Warn on leaving with unsaved changes.
- **Lists:** labelled primary **"+ Add [thing]"** at the top right of the card. Row actions are an edit icon plus a ⋯ menu. Delete lives in the menu and always asks for confirmation.
- Never show a switch as the text "Enabled"/"Disabled".

---

## Phase 1: Shared components (Components sheet)

Build or fix these, then use them everywhere:

1. **Switch:** on = blue track (#1D6FD8) with a white knob; off = grey track (#D0D5DD) with a white knob; locked = faded track. *Today the off knob is blue and reads as on.* Hit area ≥ 44 px, `role="switch"`, `aria-checked`.
2. **SettingRow:** title, help text, control on the right. Rows are separated by dividers. **Remove the bordered box around each row** (Payment methods, Receipts, Register Configs, Alerts, Data & Sync).
3. **EditableSection** (pattern B), as described above.
4. **SavedToast** (pattern A confirmation).
5. **Buttons:** at most one primary per card. Red buttons only on Danger zone. Icon-only buttons get an `aria-label` and a tooltip.
6. **Tabs vs option switcher:** page-level tabs become **underline tabs** (Staff, Categories, Billing). Single-choice options (Monthly/Yearly, logo position) use a **grey segmented switcher** with a white selected pill. They must not look alike.
7. **Badges:** role badges are always neutral grey. Colour is only for status (Active, Offline, Trial, Current plan). Add a **scope chip** ("This device only", "Owner only", "All branches") for any setting whose scope differs from its page.
8. **Typography fix:** usernames, device IDs, store IDs and build hashes currently fall back to **Times New Roman**. Use `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`. The new Business Info headings are also rendering in a serif, so make them Inter.
9. **Card titles must not repeat the page title** ("Register Configs / Register Configs", "Product Units / Product Units", "Payment Methods / Payment Methods", "Categories / Categories"). Drop the card title or make it say something new.

**Done when:** no screen shows a serif font, every switch's off state looks off, and no settings card uses a pencil-icon/✕ pattern.

---

## Phase 2: Names and copy (low risk)

| Where | Current | New |
|---|---|---|
| Sidebar | Personal Info | My profile |
| Sidebar + page | Register Configs | Checkout |
| Sidebar | Product Units | Units |
| Sidebar + page | Alerts / Stock Batch Alerts | Stock alerts |
| Sidebar + page | General | Appearance |
| Sidebar + page | System | App & updates |
| Sidebar / page / card | Data & Sync / Data / Data Synchronization | Data & sync |
| Page + buttons | Roles & Permissions, New Group, Copy Group, "System Roles", "Staff & Groups" | Roles, New role, Duplicate, Staff & roles |
| Branches | Fleet Overview, Multiple Stores, Add Store, Total Fleet Sales | Branches, Add branch (fleet KPIs move, see phase 3) |
| Staff | Staff Roster / Staff Management / "sub-accounts" | Staff |
| Staff | Activities | Activity log |
| Personal info | "Used to sign in on tills." | "Used to sign in at checkout." |
| Security | Generate till re-link code | Link a new device |
| Payment methods | Card / POS | Card (POS machine) |
| Payment methods | Transfer | Bank transfer |
| Payment methods | Credit (Debt) | Credit (pay later) |
| Payment methods | Mixed Payment | Split payment |
| Payment methods | Require Payment Destination Account | Ask which account received the payment |
| Receipts | Footer Message 1 (Optional) / Footer Message 2 | Footer line 1 / Footer line 2 (both optional) |
| Receipts | Hide "Powered by dumosrx.com" (value "Shown") | Powered by DumosRx (switch, on = shown) |
| Receipts | "Managed under Business Information above." | "Add one in Business info →" (link) |
| Checkout | "…Off by default." in Enable Markup Sales | remove that sentence |
| Billing | "Up to 0 Staff Account" | "No staff accounts" |
| Billing | Enterprise "…large pharmacy chains" | "…large retail chains" |
| Danger zone intro | "…different blast radii." | "Device actions only affect this device. Cloud actions affect every device on your account." |
| Data & sync | Force Full Resync | Re-download everything |

**Done when:** grep finds no "till", "Register Configs", "Fleet" or "Configs" in user-facing strings.

---

## Phase 3: Structure moves

1. **New sidebar** exactly as on the "Sidebar" board. Add a **branch switcher** at the top of "This branch". It changes which `stores` row every page in that group edits. With one branch it shows just the name.
2. **Redirects:** every old settings URL redirects to its new route.
3. **Moves:**
   - General → Regional: **Currency + VAT** → Business info, new "Tax & currency" section (pattern B). **Reseller commission** → Checkout, directly under "Enable markup sales".
   - Business info → **Your Contact Specialist** → Billing (bottom card, "Questions about your plan?").
   - Business info → **Online Storefront** and Payment methods → **Online Payments** → new **Online store** page.
   - System → delete the **Subscription & Billing** card.
   - Receipts → **Printer paper size** stays on Receipts, with a "This device only" chip.
   - Branches → **fleet KPI cards + "Send Daily Summary"** → Reports (or the dashboard). Leave a small "Open branch report →" link.
   - Staff → remove the **stat cards**. **Deleted Accounts** stops being a tab and becomes a **Status** filter option.
   - Data & sync → **Developer / API Server**: hidden in production builds (verify).
4. **Permissions:** check that the permission keys guarding each page still match after the moves (e.g. "Manage Store Settings", "Manage Online Store", "Manage Subscription & Billing"). Billing must be owner-only.

**Done when:** every old link lands somewhere sensible, and a non-owner can't reach Billing.

---

## Phase 4: Redesigned pages (one prompt per page, attach its board)

For each page: build it from the board, using the phase 1 components.

### Receipts (board: Receipts)
- Two columns: settings on the left, a **sticky live preview** on the right that updates instantly.
- **Receipt text** (pattern B): tagline, footer line 1, footer line 2.
- **What's printed** (pattern A): Logo switch → when on, show "Logo position" (Above name / Beside name). Then phone, address, barcode, Powered by DumosRx.
- **Paper width** (pattern A, "This device only" chip). It changes the preview width.

### Branches (board: Branches)
- One list row per branch: type icon, name, a "This device" badge on the branch this device is linked to, business type, address (or "+ Add address"), sync status dot + text, **Open settings** (switches the This-branch group to that branch), and a ⋯ menu (Rename, Delete).
- Stock transfers card: one switch, with the rewritten help text from the board.
- Hide raw store UUIDs. If you need them for support, show them in the branch's own settings in monospace.

### Payment methods (board: Payment methods)
- "Accepted at checkout": one switch per method, each with one line of help.
- "Receiving accounts": list + "+ Add account". "Ask which account received the payment" is **locked until at least one account exists**, with the help text "Add an account first."
- A link card to Online store.

### Billing (board: Billing)
- Underline tabs: Plan · Billing history · Referrals.
- **Trial card** at the top replaces the yellow banner: days-left ring, plan, and the primary "Subscribe to Enterprise". The button names the plan the user is actually on.
- Plans grid: the current/trial plan gets a blue border, a "Your trial" badge and the **only primary button**. Other plans say "Choose Starter" / "Switch to Free", never "Downgrade". **Remove the "Recommended" badge** from Pro.
- "Have a coupon?" is a link that expands into an input.
- Account manager card at the bottom (moved from Business info).
- Yearly prices: use real values. The board shows a placeholder.

### Roles (board: Roles)
- Left: role list (Store owner locked; built-in vs custom labels). Right: **one role at a time**.
- Permission groups are collapsible, each with a summary ("All allowed", "4 of 5 allowed").
- View mode shows "Allowed" / "Not allowed". **Edit permissions** (pattern B) turns them into switches, with a Cancel / Save changes footer and the note "Changes apply to everyone with this role the next time they sign in." **Verify that this is true.**
- ⋯ menu: Duplicate, Reset to default, Delete (custom only).
- Keep the old matrix behind **"Compare all roles"** for power users (read-only is fine).
- Permission labels were shortened on the board (e.g. "Override Price at Checkout" → "Change price at checkout"). Apply them, and flag any that lost meaning.

### Staff (board: Staff)
- Header actions: Export (secondary), + Add staff (primary).
- Underline tabs: Staff · Activity log.
- Filters: search, Branch, Role, Status (Active / Disabled / Deleted).
- Table: name + monospace username + "PIN set", neutral role badge, branch, date added, edit + ⋯ (Reset PIN, Disable sign-in, Delete). The owner row has no ⋯.
- The Deleted filter's empty state explains that sales history is always kept.
- Activity log: grouped by day, with filters for date range / person / action, and "Load more".

### Data & sync (board: Data & sync)
- "This device" chip on the title.
- Status card: state + last synced + Sync now (secondary). "Sync automatically" switch; when on, "How often" appears (pattern A).
- Backups: Download (secondary), Restore… → **confirm dialog** → after a restore, a yellow banner with "Undo restore". The standalone "Undo Last Restore" row is removed.
- Troubleshooting: Re-download everything.
- **Verify:** whether unsynced changes are lost on restore, and how long Undo stays available. The board says "until you close DumosRx".

### Online store (new; board: Online store)
- Storefront: reserved address + Copy link, a "Not live" badge, and "Contact account manager →".
- Online payments: empty state → "Connect bank account" (pattern B form: country, account number → **Check account** shows the account name from the bank → **Connect account**) → connected row with "Change account".

### Business type (round 1 boards)
- The current tile grid becomes a single row showing the current type + **Change** → picker dialog → confirm step. Use the per-branch copy now on the boards.

---

## Minor fixes: pages with no redesign

- **Appearance** (was General): only Theme + Colour theme + Sidebar remain after the Regional move. The theme cards are fine. Give the Sidebar setting a plain switch row, and shorten its help text to "Only works with a mouse or trackpad."
- **My profile:** already the reference for pattern B. Make read-only fields look read-only (plain text, not disabled inputs) in view mode. Keep "Emails can't be changed" as help text in edit mode only.
- **Security:** fine. Device IDs in monospace, and rename the re-link button.
- **Business info:** add the "Tax & currency" section. Move Contact Specialist and Storefront out. Fix the serif headings. Its "Store settings" block (PCN, loyalty, retail suggestions) stays.
- **Checkout** (was Register Configs): rename, plain rows, fixed off switch, Reseller commission added under markup sales (pattern B, since it's money).
- **Units** (was Product Units): one "+ Add unit" button at the top right. Adding happens inline as a new row with Save/Cancel. Remove the extra + icon and the duplicate empty-state button. Built-in units stay as chips.
- **Categories:** "+ Add category" labelled button in place of the bare +. The Services tab gets the same search + Add. Check whether "Display names in uppercase" should apply inside Settings. Note that "BUSICUIT" is a data typo.
- **Stock alerts** (was Alerts): pattern A. "Warn before expiry" days input appears only when Expiry warning is on and saves on blur.
- **App & updates** (was System): delete the Billing card. "Device: Chrome on Android" next to "Platform: Linux" is confusing, so show one, or label the second "Operating system (reported)". Build hash in monospace.
- **Danger zone:** fine. Shorten the intro copy (see phase 2).
- **Everywhere:** the floating bottom-right bubble covers buttons on several pages (Staff delete, Billing button, Checkout switches). Give the page bottom padding or move the bubble. Make sure the Next.js "N" dev badge is off in production.

---

## Things to verify before shipping copy

1. Roles: do permission changes take effect on next sign-in, or immediately?
2. Restore: are unsynced changes lost, and how long is Undo available?
3. Are custom Units and Categories per branch or account-wide? The sidebar assumes per branch.
4. Online payments: does verification need a bank picker? The board follows today's fields (country + account number).
