# Stores and Platform users: build notes for Claude Code

The images and HTML in this folder are the target. Match layout, wording and order, but build with our own components and tokens, not by copying the inline styles. They use the same look as the Overview, Trends and Global products redesigns, so reuse what those already added.

**Push back.** These were designed from screenshots, without reading the code. If something here is wrong, already exists, or would be a bad idea in this codebase, say so before you build it.

All names, numbers and device IDs in the designs are made up. Plan prices are real.

---

## 1. Fix these first, before any redesign

1. **A store owner can be turned into a platform admin.** The Edit Profile form for a store owner shows Role = "Platform Admin". It looks like the select only knows platform roles and falls back to the first one, so saving a phone number could also change the role.
   - Remove the role field from the store owner form.
   - Refuse it on the server too: a store owner can't be given a platform role by this endpoint, and only a super admin can change anyone's role. Put this in the Policy and the Form Request, and add a test for each.
   - Check the activity log and the users table for any store owner whose role has already changed. Report what you find. Don't change any accounts without asking.
2. **"Lifetime revenue" in the Subscription card is the store's own sales,** not what the store paid DumosRx. The new Plan card shows the sum of successful payments.
3. **Last active shows two different dates.** The small date under it is the join date with no label. Split them into "Last signed in" and "Joined".
4. **Sync health says "Healthy" while the Sync tab says "4 devices disagree".** Both must come from one function.
5. **Time zone is UTC for a store in Nigeria.** That moves the start of "today" by an hour in anything that uses it. Check how it gets set at registration. If you change existing stores, tell me how many first.
6. **The storefront WhatsApp placeholder is a Cameroon number (+237)** for every store. Use the store's own country.
7. **Some text falls back to Times:** device IDs, "Change address", the slug and the opening hours inputs. The font stack or variable is missing there.
8. **Export only exports the page you're on.** It should export everything that matches the current filters.
9. **The row menu opens over the page header.** Anchor it to its button and flip it only when there's no room below.

### Worth a look (may help with the stock drift)

On the store in the screenshots, three devices each hold exactly 3 more units than the cloud, with the same batch count and a ₦0 difference. Two of them also say "Every table agrees". That check compares row counts and row versions, so it points to a batch row with the same version but a different quantity. Try to find a batch with no cost price whose quantity differs while its version matches.

Also:
- Two Safari on iOS devices show "Stopped reporting" for records (23 and 30 days ago) but sent a stock report within the last day or so. Record reports may be failing on iOS.
- Three other devices have sent nothing for 19 to 29 days, and their last reports still had unsent changes.
- These figures were read off a small screenshot, so confirm them in the data.
- The "Cloud API" badge said 2361 ms in every screenshot. Check whether it measures once and never updates, or the API really is that slow.

---

## 2. What moved where

| Today | New place |
|---|---|
| Total Stock Value card on Stores | Totals row under the table. It follows the filters, one line per currency |
| Fleet size column | Gone. Each branch is its own row |
| Store ID and device ID in the list | Details tab and Sync tab. Search still finds them |
| 12-item row menu | 7 items. Archive and Delete are only in the Details tab |
| Till re-link code, one-time link, force password reset | One "Help them sign in" dialog |
| Grant Trial, Activate Paid Plan (on stores and on users) | One "Change plan" dialog, on the store only |
| Impersonate (Admin) | "Use as this store" |
| Mark as Demo | "Test store" |
| 6 number cards repeated on every tab | 4 numbers, Overview tab only |
| Business and Operational metrics | Overview: the numbers, the chart, "In the store" |
| Store Profile, Owner Account, Account Manager, Payments | Details tab |
| Three device lists on Sync | One table, one row per device |
| "INSERT on sale_items" activity rows | Real events: "18 sales, ₦46,400" |
| User detail page, half empty | Side panel over the list. Keep the URL, so it can be linked and refreshed |
| "Delete Account" on an owner | Gone on purpose, see section 4 |

---

## 3. Screen by screen

### Stores list (`01`, `02`)
- Status uses the same rules as the Overview page. One shared function on the server, not a second copy.
- "Needs you first" order: sync failing, quiet or overdue, trial ending within 3 days, then the rest by sales.
- Totals come from the server for the whole filtered set, not just the current page. Never add ₦ and FCFA together.
- Test and archived stores never count in totals or in "All".
- Search matches store, town, owner, phone (with or without the country code), store ID and device ID.

### Store header, on every tab
- WhatsApp opens `wa.me` with the number in international form. Hide the button if there's no phone number.
- "Use as this store" and every sign-in link must be written to the activity log with who did it.

### Overview tab (`03`)
- "Needs you" only appears when something needs doing. No empty box.
- Today's bar is dashed because the day isn't over or isn't fully synced.
- "6 months" swaps the same chart to one bar a month.
- Our own support logins don't count as staff.

### Storefront tab (`04`)
- One colour row in place of "Classic accent themes" plus "Accent colour". If classic themes only apply to one style, show them only when that style is picked.
- Opening hours group days that share the same times. "Set each day" opens all seven.
- Bank details become three fields. Today it's one text box, so existing text needs a safe move: if it can't be split with confidence, keep the text and ask the admin to fill in the fields.
- The preview should be the real storefront in a frame, using unsaved settings. If that's expensive, show the last saved version and label it that way.
- Preview and save bar both stick while the form scrolls. The save bar only shows when something has changed.
- Nothing on this page saves by itself except the On switch. Ask before turning a store off.

### Sync tab (`05`, `06`)
- Each device is one row that merges its three reports (records, stock, waiting).
- A device with stuck changes shows "After it sends" for records and stock, because comparing before then is noise.
- Red is for stuck changes. A small stock difference is amber. Suggested line for amber: any difference in units. For red: a difference in value above 1% of the store's stock. Tell me if you'd choose otherwise.
- A device goes in the "stopped reporting" group when it has sent no report of any kind for 14 days. That group doesn't count in the tab badge.
- Removing a device that still has unsent changes needs a confirm that says how many will be lost.
- Refusals are grouped by reason. "See" opens the list for that reason.
- "Copy error" copies the reason, table, record ID, device ID, app version and time.

### Activity tab (`07`)
- Group on the server: one sale is one event, however many rows it writes. Back-to-back sales on the same day become one line with a count and total.
- "Raw log" opens the existing Activity Log filtered to this store.

### Details tab and dialogs (`08` to `11`)
- Change plan: the end date and the button text update as you pick. The button always says what will be recorded.
- Delete stays off until the typed name matches. The counts are real.

### Platform users (`12` to `17`)
- The line under the store name is the store's status, so an owner who hasn't signed in lately isn't mistaken for a store that has stopped.
- "Send app message" and "Message all owners" are today's Send Notification and Notify All.
- You can't change your own role, and there must always be at least one super admin.

### Phone
- Panels become full pages, and menus and dialogs become bottom sheets.
- The storefront preview is left out. "Open" does that job.

---

## 4. Check these lines against the code

I wrote these from what the names suggest. If the code does something else, fix the wording or tell me.

- Suspend: "Nobody at the store can sign in. Their data stays, and you can undo this."
- Archive: "Hides the store and stops its plan. You can bring it back."
- Turn off sign-in: "Stops only [name]. Staff can still sell."
- New password: "Sends the owner a link to choose a new one."
- Till re-link code: "Connects a till back to this store after a reset or a new browser."
- Add to team: "They get an email with a link to set their own password."
- Role descriptions for Agent and Super admin. The Platform admin one comes from the current form.
- Starter "50 products online" and Enterprise "Every storefront style and card checkout". Read these from the plan config, don't hard-code them.
- Deleting an owner is left out because their store would be left without one. If you need it, make it "hand the store to someone else" first.

---

## 5. Not covered here

The Register store form, the Message all owners form and the Export options weren't in the screenshots. Keep them as they are.

Dark mode wasn't drawn. Use the dark tokens we already have.

---

## 6. Suggested order

1. Section 1, starting with the role bug. Ship it on its own.
2. Stores list and row menu.
3. Store page: header, Overview, Details, dialogs.
4. Sync tab.
5. Activity tab, with grouping on the server.
6. Storefront tab.
7. Platform users.

After each step, compare desktop at 1440 and 1024 wide and phone at 390 with the images.
