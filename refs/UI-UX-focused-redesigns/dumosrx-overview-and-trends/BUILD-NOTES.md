# Admin Overview and Trends: build notes

For Claude Code. Designs are in `desktop/` and `mobile/`: `@2x` images, plus an `html/` folder with the same screens as plain HTML for exact sizes and colours.

I designed these from screenshots and have not seen the code. Read the current pages, their endpoints and the models first. If something below is wrong, already exists, or can't be measured honestly, say so before building.

## What the pages are for

- **Overview** answers "what is happening right now, and what should I do about it?"
- **Trends** answers "which way is it going?"

Each opens with one or two sentences that describe the state in words. Build them from rules, not an AI call.

## Fix these whatever else changes

1. Sync success of 15.7% is shown in green. Colour it by value.
2. Sync dots are backwards: grey for a store last seen a week ago, amber for one seen 2 hours ago.
3. Trends charts use smoothed lines on counts, so they show 0.25 of a trial. Use columns with whole numbers.
4. The current month is drawn as a finished month, so lines appear to crash. Mark it "so far" and never compare it with a full one.
5. Signups count stores but churn counts owners, so the two can't be compared. Count stores in both.
6. Overview shows 0 active subscriptions while every store shows Enterprise, Active. Find out which is right.
7. The Next.js badge in the screenshots reports 1 issue. Open it and fix it.

## Three rules for every number

1. **Not synced is not zero.** Stores sell offline, so a store we haven't heard from has unknown sales. Show a dashed outline and "Not known yet", never 0.
2. **Count sales by the date of the sale**, not the upload. Some pharmacies enter paper sales later, so past days can rise. Recalculate any day that receives late sales. Days run on Africa/Lagos time.
3. **Leave out test and demo stores**, and say how many were left out.

Show the number of sales only. Don't show a store's naira sales, products or customers on these pages.

## Overview

### Store status (first match wins)

| Status | When |
|---|---|
| Sync failing | The store reached us in the last 24 hours, but its last 3 or more attempts failed, over at least 1 hour |
| Offline | No contact for 24 hours |
| Setting up | No sale ever, and registered less than 14 days ago |
| Quiet | It has synced, but has gone 3 selling days without a sale. Skip weekdays it normally doesn't sell on |
| Selling | Everything else |

Starter stores only sync every 3 hours, so a gap that long is normal for them.

### What goes in "Needs you"

In this order, one row per store. If a store has two problems, join them in one row.

1. App-wide: Cloud API down, or under 95% of today's syncs went through with failures at 2 or more stores
2. Sync failing
3. Offline for more than 48 hours
4. Quiet
5. Payment overdue
6. Trial ending within 3 days
7. Still setting up after 3 days

Say what happened, since when, and why if we know it. Each row has one action: "See the errors" opens that store's sync log, and "WhatsApp owner" opens a chat with their number. Show 5 rows, then "See all".

These thresholds are suggestions. Keep them in one config file.

### The opening sentence

- Normal: `{sold} of {live} stores have sold today and the app is up. {n} stores need you, starting with {store}, where {reason}.`
- App-wide problem: put it second and end with where to start (see `overview-first-weeks`).
- Nothing wrong: `{sold} of {live} stores have sold today, the app is up and nothing needs you.`

### The four numbers

- **Sold today:** stores with at least one sale dated today, out of live stores.
- **Monthly revenue:** active paid plans, with yearly plans divided by 12. Leave out overdue plans and show them in the note.
- **Collected this month:** successful payments by payment date. The note shows what is still due.
- **On trial:** owners, not stores.

### Stores table

- Stores in "Needs you" come first in the same order, then by sales today. Show 10 rows, then "All stores".
- The 14-day bars are scaled to each store's own best day. They show rhythm, not size.
- The filters work: All, Need you, On trial.

### The app panel

Syncs by hour today, then Cloud API, app errors, background jobs, last backup, security alerts and app version. When all failures come from one store, name it. Leave out any row we don't measure yet. Don't show a placeholder.

## Trends

- Periods: 30 days (days, with weekly columns for stores, trials and cash), 6 months (weeks, with monthly columns), 12 months (months). Default to 6 months, or 30 days when the first store is under 8 weeks old.
- Each card's large line is its finding, and the line below gives the comparison. If there is no earlier period to compare with, leave the comparison out.
- **Stores joined and left:** one block per store, joined above the line, left below. Switch to plain columns when a period passes 8 blocks. A store has left when its owner's plan lapses past the grace window.
- **What became of each trial:** grouped by the month the trial started. The rate counts finished trials only.
- **Every store grid:** shade is that store's sales as a share of its own best period, in 4 steps. Shade an unfinished period by its daily pace. "Sales a week" is the average of the last 4 full weeks, compared with the 4 before. Under 5% either way is "About the same". Sort by oldest first or biggest change. Show 15 stores, then "See all".
- **Cash collected:** yearly payments are a separate colour, because one of them can dwarf a normal month.
- **Syncs that went through:** dashed line at the 98% target. The axis doesn't start at 0, so keep it a line, not columns.
- **App errors:** only if we log them. Otherwise leave the card out and tell me.
- **Export** gives one CSV with the figures behind every card for the chosen period.

## Data

Trends needs daily history. If there is none, add a small daily table per store (sales, syncs that worked, syncs that failed) and one for the platform (errors), filled by a scheduled job. Backfill what we can from sales and sync logs. Don't invent the rest: start those charts from the first day we have.

Follow the backend direction: admin-only policy, a form request for the period, one action per page, API resources, thin controllers. Cache for about a minute. "Updated 22:31" is when the figures were calculated.

## Moved off Overview

| Old card | Where it belongs |
|---|---|
| Catalog products | Global Products |
| Active users | Platform Users |
| Audit log entries | Activity Log |
| Recent stores | "Recently" list and the stores table |
| Store IDs under names | The store's own page |

"Global Control" becomes "Overview". "Refresh Pulse" becomes the refresh button in the top bar.

## Colours

| Use | Light | Dark |
|---|---|---|
| Main data, joined, became paying | `#4C3AED` | `#7C6CF5` |
| Left, didn't continue | `#D9590B` | `#D9690B` |
| So far, still on trial, yearly plans | `#B9B0F8` | choose a muted step and check it |
| Failed syncs | `#C9302C` | choose a step and check it |
| Store grid, quiet to best | `#AFA4F8` `#8D7EF4` `#6C5AF0` `#4632DC` | reverse the order and check it |

Only light mode is designed. Status always has an icon and a word, never colour alone.

## Done when

- [ ] A store that hasn't synced never shows 0 sales
- [ ] Numbers on Overview match Trends and Subscriptions for the same dates
- [ ] Both pages read well with 0, 1, 3 and 100 stores
- [ ] Each part loads and fails on its own (see `overview-states`)
- [ ] Every chart value is reachable by keyboard and on a phone, not only on hover
- [ ] The status and "Needs you" rules have tests
