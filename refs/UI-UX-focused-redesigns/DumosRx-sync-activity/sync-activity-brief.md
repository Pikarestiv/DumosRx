# DumosRx Sync activity: merged brief

This merges two designs for the "what is syncing / what is stuck" view: Claude Code's Task 3 plan and the screens in this folder. **Where they disagree, this brief wins.** Anything it doesn't mention stays as in your Task 3 plan.

- `desktop/` and `mobile/`: `@2x` images of each screen
- `desktop/html/` and `mobile/html/`: the same screens as static HTML, for exact sizes, spacing and colours (buttons don't work in these files)
- Working version: the "DumosRx Sync activity" canvas

The designs are mockups with sample data. Match layout, copy and behaviour using our existing components and theme tokens. Don't copy the mockup markup. They were made without seeing the code, so **push back** where the queue doesn't work the way this assumes. Answer section 9 before you write code. **Section 12 is feedback on your first build: start there.**

---

## 1. What changes from your Task 3 plan

| Your plan | Do this instead | Why |
|---|---|---|
| Five count chips (Pending, Syncing now, Retrying, Stuck, Synced just now) | **One headline** with one plain sentence | The question is "is my data safe, and must I do something?" Five numbers leave the user to work that out |
| One list grouped by table | Two sections: **Needs you** and **On the way** | What needs a person must not sit among things that send by themselves |
| Last error shown on each item | Stuck items grouped **by cause**: one cause, one card, one fix | 40 changes blocked by an ended session is one problem, not 40 |
| One row per queue record | One row per **thing the user did** | One sale can write several records. Nobody knows what "sale_items · insert" is |
| Operation, attempts and error on every row | The action goes **in the title**, in plain words ("Deleted stock batch"). Attempts and codes go behind **Details**, with "Copy for support" | People must know what they did. The rest is useful to us, noise to a shop owner |
| "Discard change" if a discard already exists | **No discard in this version**, even if one exists | See section 6 |
| Panel in Settings only | Also a **badge in the app header** | Sales staff may never open Settings, and nobody opens it to look for a problem they don't know about |
| Queue (sending) only | Show **last sent and last received** | If receiving breaks, the queue looks empty while stock on this device is out of date |

**Keep from your plan:** build on the existing diagnostics and queue-state code, the existing reason map and label helpers, never raw SQL, the local live subscription, works offline, the 50-item limit, queries in `lib/db/queries`, a hook for live data with presentational components, files under 350 lines, all the tests, the guide, the did-you-know tip and the docs updates.

## 2. Where it goes

Settings → **Data & sync**, in this order:
1. **Status card** (replaces the status card on the settings board): headline, sentence, Sync now, last sent / last received, Sync automatically.
2. **Needs you**: only when something is stuck. Amber border.
3. **On the way**: everything that sends by itself. Its last row is **Just synced**, collapsed.
4. Backups and Troubleshooting, unchanged.

Sync automatically has the "Every device at this branch" chip, and "How often" sits under it while it's on. The page title keeps its "This device" chip, because the lists show this device's changes.

## 3. Definitions (the part to get right)

Sort every queued change into exactly one of these. Use one pure, tested function.

| State | Meaning | Shown in |
|---|---|---|
| **Sending** | In the request that is running now | On the way, spinner |
| **Waiting** | Queued: offline, or before the next scheduled sync | On the way |
| **Retrying** | Failed for a reason that may pass (network, timeout, 5xx, 429) | On the way, with the next try and "Retry now" |
| **Held back** | Can't go until another change goes | Counted on the card of the change blocking it |
| **Stuck** | The cloud refused it, and sending the same thing again will fail again | Needs you |

Rules:
- **Age and attempt count never make something stuck.** Only the reason does. Starter syncs every 3 hours, and shops can be offline all day, so an old change is often perfectly healthy.
- **An unknown reason code** counts as Retrying while automatic retries remain. When they run out, it becomes Stuck with the "Send to support" card. Log the code so we can add it to the map.
- **A change left on "sending" after a crash or closed tab** goes back to Waiting. Never show a spinner with no request behind it.
- **Problems that affect the whole queue** (session ended, plan ended, storage full) are one headline and one card, not a list of failures.

## 4. Headline

Use the first that applies. Exact copy and badge for each are on the "Every sync state" screen.

1. Sign in to keep syncing
2. [N] things need you (N = cards, not records)
3. Waiting for internet
4. Sending [x] of [y] changes, with a progress bar
5. We can't reach DumosRx right now
6. Next sync at [time]
7. Up to date (only if nothing is queued **and** the last download succeeded)

- With 1 item: "1 thing needs you", "1 change is saved on this device".
- Offline is **grey**, not amber or red. It's normal, and nobody has to act.
- While offline with unsent changes, show: "Until these are sent, don't clear your browser data or remove DumosRx from this device."
- "Sync now" is disabled when offline and while syncing.

## 5. The lists

**Needs you cards**
- Title says what's wrong, body says which record and what to do. Then one fix button and **Details**.
- The fix button goes to the place that solves it: "Open product", "Open customer", "Sign in". After the fix, the change sends by itself.
- Changes with the same action and the same reason share one card: "5 deleted stock batches weren't accepted". The body says how long ago, and the names go under Details (see "details open").
- If the user can't fix it: say so, and offer **Send to support**. It sends the existing diagnostics report (the changes, reason code, app version and device ID). No customer names or phone numbers in it. Once it has really been sent, the button says "Report sent". If sending fails or the device is offline, say so and keep the button.
- If it holds back other changes: "Also holding back 3 sales worth ₦6,400."
- Don't offer Retry on a stuck change. It would fail again.
- At most one primary (blue) button in the section.

**On the way rows**
- Label by what happened: "Sale · ₦4,200" with "3 items · Ada · 2:43 PM", "Stock received · Peak Milk Full Cream 400g" with "24 added". Fall back to a plain type name plus short ID.
- Say when it was saved: the time if it was today, relative age if older ("1 day ago"). Exact date and time go in Details.
- For stock batches, include the batch name: "Test Paracetamol 500mg · Opening Stock".
- Order: sending, then oldest first, then retrying.
- **More than 10 changes:** collapse into one row per type, with count, money total for sales, and oldest time ("38 sales · ₦214,500 · Oldest from 9:12 AM"). Tapping a row opens it, 50 at a time.
- Counts and totals come from `COUNT` / `SUM` queries, never from the length of the 50 loaded rows.

**Just synced:** the last 20 since the app was opened, in memory only. It lets someone confirm that one particular sale went.

## 6. Why there is no discard

- Discarding a queued change without also undoing it locally leaves this device and the cloud with different numbers. For a sale or a stock change, that is **stock drift**.
- A sale already happened: the customer has the goods and the money was paid. It must be sent or handled by support, not deleted from a settings page.
- Leave any existing discard action where it is today and list it in your reply. If support ends up needing one, write it in the roadmap with these conditions: never for sales, payments or stock; put the local record back to the cloud's version in the same transaction; owner only; written to the activity log.
- **Refused deletes are a possible exception.** See section 12, point 4.

## 7. Badge in the app header

- On checkout and the main app header, desktop and phone. If the app already has a sync indicator, extend it. Don't add a second one.
- Up to date = icon only. Other states = icon + short text, as on the states screen. On phones, icon + number.
- Tapping it opens a small panel (bottom sheet on phones): what's happening, sending / stuck counts, last synced, and "You can keep selling." The stuck number counts cards, the same as the headline.
- **Can open Data & sync:** button "See what's stuck". **Can't:** "Ask the owner or a manager to open Settings, Data & sync."
- Opening it must not take a barcode scan or change the cart.
- No pop-ups or sounds when something gets stuck. The badge turning amber is enough.

## 8. Live behaviour

- Subscribe to local queue changes. Group bursts into about one refresh every 250 ms, so a 500-item sync doesn't re-render 500 times.
- One shared timer for ages and countdowns, stopped while the page is hidden. Don't poll the database.
- The badge runs on every screen, so it uses the count query only. Load rows only while Data & sync is open.
- With two tabs open, both show the same thing, and only one syncs.
- Screen readers: announce the headline only, not every row. Respect reduced motion.
- All tap targets 44 px. Bottom padding on phones so the floating bubble doesn't cover anything.

## 9. Check before you start

1. Is the queue one entry per record, or per action? If per record, what links a sale to its items, payments and stock movements?
2. Does one refused change block the ones after it: all of them, only related ones, or none? "Holding back" depends on this. If nothing is blocked, drop that line.
3. Which reason codes exist, and which can the user really fix? The duplicate-barcode card is an **example**, so use the real ones.
4. Is there already a sync indicator in the header?
5. Do "Re-download everything", Restore and sign-out keep unsent changes? If any of them loses them, its confirm must say how many. **Tell me before shipping.**
6. Who can open Data & sync today? Use that same permission.

## 10. Done when

- [ ] In airplane mode, 3 sales show as "Waiting for internet" with 3 changes, and send by themselves when the connection returns, without a reload.
- [ ] Each sale counts as 1 change, not several.
- [ ] A 500, a timeout and a 429 show under On the way. A validation refusal shows under Needs you.
- [ ] 40 changes blocked by an ended session show one card.
- [ ] Nothing says "stuck" because of age, on any plan.
- [ ] Closing the app mid-sync and reopening it shows no endless spinner.
- [ ] A staff member without Settings access sees the badge and panel, but no link.
- [ ] With 500 queued changes, checkout stays as fast as before and the counts are right.
- [ ] No table names, SQL or reason codes appear outside Details.
- [ ] The 5 refused stock batch deletions from section 12 show as one card, and the headline says "1 thing needs you".
- [ ] A change the cloud refused for good is not sent again by automatic sync.
- [ ] It looks right on phone and desktop, light and dark.

## 11. Next, not now

The server already receives queue summaries through `DeviceQueueReport`. Use them to show the owner **other devices** with stuck or long-unsent changes, on the Branches and Security → Devices rows from the settings brief ("Counter 2 · 14 unsent · last seen 3 days ago"). With two branches, that's the problem the owner can't see from their own device. Log it in `docs/FEATURE_ROADMAP_SPEC.md`.

## 12. Feedback on your first build (23 Dec screenshot)

**Keep these from your version** (the screens in this folder now include them)
- The "Every device at this branch" chip on Sync automatically. Confirm the setting really is stored per branch, because the settings brief says per device. If it's per device, change the chip to match and tell me.
- The "How often" row.
- The batch name in the label, the visible action, and the relative age.
- The honest "Retrying will not fix this" message, and the existing diagnostics report. "Send to support" should send that report, as a real button on the card. Today the text asks for a report but gives no way to send it.

**Change these**
1. **The top card is green ("Linked to the cloud") while 5 changes are blocked.** Replace it with the section 4 headline. Being linked isn't the same as being in sync.
2. **Two "Sync now" buttons.** Keep the one in the top card.
3. **The same error shown 5 times.** One card: title "5 deleted stock batches weren't accepted", then the reason once, the five names under Details, and one button. It's drawn on the "something is stuck" and "details open" screens.
4. **Refused deletes need their own investigation.** Before building a button, find out and report:
   - Why the cloud refuses them. A likely cause is that the batch is still linked to other records there, such as sales or stock movements. Confirm it from the server code or logs.
   - Whether these batches are now gone on this device but still in the cloud. If so, this device and the others show **different stock**, and that is the real bug.
   - Whether the app should stop someone deleting such a batch in the first place, with a clear message, instead of letting the sync fail later.
   - Whether it's safe to offer **"Put them back on this device"**: restore the cloud's copy and drop the refused delete in one transaction. Unlike discarding a sale, this shouldn't lose a record, but check for local changes made after the delete. Propose it; don't build it yet.
5. **28 attempts on a change that can never succeed.** Check whether automatic sync is still resending blocked changes. If it is, stop. Send again only after the record changes or an app update.
6. **Drop "Read live from this device, so it works offline."** It describes how it was built, not something the user needs.
7. **Amber for stuck, not red.** Red is only for Danger zone.
