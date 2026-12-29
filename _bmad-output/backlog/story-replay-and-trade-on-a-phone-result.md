---
title: "Replay and trade on a phone"
ticket: "story-replay-and-trade-on-a-phone"
status: built
interactive: false
review: "none"
baseline_revision: "45f7f91"
---

## What changed

- Phone layout (under 768 px wide, or a touch screen under 500 px high): one chart, with timeframe, Next's step, Back, Next, replay time and trade entry or exit; beside the chart when held sideways. Everything else is in the menu.
- Long and Short work before the day's first candle. Part close opens its own form. Close trade needs a second tap. Prices have the instrument's digits.
- Draft controls stay inside the chart with their buttons in view; labels on the chart only name the trade.
- Backtest list, playbook form, trade list and note pop-up fit a phone; controls are finger-sized and text boxes do not make the phone zoom.
- Level dragging uses pointer events. `npm start` opens the app to the home network, and `crypto.randomUUID` is made where plain http has none.
- The computer layout is unchanged.

## Verification & AC Proof

`npm test` 889 passed, `npx tsc -b` clean, `npm run lint` the 11 problems there before.
Browser checks: Chromium emulating an iPhone 13 with touch, at 390x844, 844x390 and 360x640, opened on the machine's network address (not a secure context), with a scratch data folder and generated prices. Screenshots read by eye: `/mnt/project-files/plans/phone-built-*.png`.

| REQ | Executed check | Observed result |
| --- | --- | --- |
| 01, 02 | All three sizes, without and with an open trade | One chart and every listed control in view |
| 03 | Touch: draft, drag entry, stop, target; set R; Buy now; Place order | Market and waiting trades placed |
| 04 | Touch: drag stop, target and a waiting entry; add; part close; close all; cancel order | Done |
| 05 | Entry, exit and stop-out notes; window shrunk to 390x460 and 844x200 as a keyboard would | Typed and saved; buttons in view |
| 06 | Menu: Playbook, Strategy, Tags, Settings, Trades, Trade details; backtest list | Each opens and closes |
| 07 | Split 3 on 1440x900, resized to phone and back | Three charts and saved split layout as before |
| 08 | New backtest and trades created over the network address | Worked |
| 09 | 5m chart, step 15m, Next | 15 minutes on |

Also: one finger pans the chart and two zoom it. No computer control clipped at 768x600, 1280x600 and 1440x460.

## Known limits

- Box drawing and moving saved drawings use mouse events, so a finger cannot drag them.
- Wide tables (trade list, playbooks) are read by scrolling sideways.
- A 1m chart opens on two days, which is very dense on a phone until zoomed.
- The one-chart timeframe is shared with the computer's single chart; the split layout is not touched.
- The trade panel and note heading show two decimals on every instrument, as before.

## NOT VERIFIED

- A real phone: iOS Safari, Android Chrome, the real keyboard (iOS does not shrink the page for it).
- A second device reaching the server over Wi-Fi, and the computer's firewall.

## After review

- A finger grabs a level by a marked tab at the right of its line. Nothing moves until it has gone 8 px mainly up or down; a second finger or a cancelled touch puts the level back.
- "Keep it" stands where "Close trade" was, and Close and "Cancel trade" ignore a tap in their first half second.
- A filled trade is priced and named correctly before the day's first candle.
- The note pop-up follows the visible part of the screen, with its buttons above the reminders.
- A short, wide tablet keeps the computer layout (the short-screen rule now stops at 959 px wide).
- With a saved split view, the phone's chart loads its own timeframe's history; the menu has no split or second timeframe control.
- The clock shows day and month. `.local` host names are accepted.

`npm test` 902 passed, `npx tsc -b` clean, `npm run lint` no new problems. Chromium with touch at 390x844, 360x640 and 844x390: a pan starting on the stop line, a sideways or tiny drag from its tab, a pinch and a cancelled touch left it unchanged; a deliberate drag moved it; a double tap on Close trade and on Short closed and cancelled nothing.

Still NOT VERIFIED: a real phone, including the iOS keyboard (the pop-up's handling of it is covered by a unit test only).
