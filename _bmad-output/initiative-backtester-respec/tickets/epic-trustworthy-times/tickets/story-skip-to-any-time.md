---
id: 2
type: story
title: "Skip to any time"
parent: epic-trustworthy-times
covers: [E01-REQ-10, E01-REQ-11, E01-REQ-12, E01-REQ-13, E01-REQ-14, E01-REQ-15, E01-REQ-16, E01-REQ-17, E01-REQ-22, E01-REQ-23, E01-REQ-24, E01-REQ-31, E01-REQ-32]
okrs: [OKR-1]
invariants: [INV-1, INV-2, INV-3, INV-7]
context: [_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md]
after: [1]
refined: true
hitl: false
risk: high
---

# Skip to any time

## Description

The user steps or skips forward to any time on this day or the next, and the app checks an open trade at every minute on the way.

- **Skipping:** the user can pick a time for today or for the next day. From Friday, the next day is Monday, and Saturday's candles still show.
- **Trades:** replay stops at the minute a trade hits its stop or target. Today, jumping to the next day skips the rest of the current day without checking the trade.
- **Time zones:** changing the time zone keeps the user's place and open trade. Today it restarts the day.

All charts read one replay time, held in memory. Saving it comes with the Backtests epic.

## Requirements

- **E01-REQ-10 — One replay time:** The app shall show the same replay time on every open chart.
- **E01-REQ-11 — Candle forms:** WHEN the user presses Next with a one-minute step, the app shall update the open candle on each higher-timeframe chart with that minute's prices.
- **E01-REQ-12 — Skip today:** WHEN the user picks a later time on the current day, the app shall show every minute that ends at or before that time in the selected time zone, and none after it.
- **E01-REQ-13 — Skip to the next day:** WHEN the user skips to a time on the next day, the app shall move replay to that time on the next Monday-to-Friday date that has prices, in the selected time zone.
- **E01-REQ-14 — No price at that time:** IF the chosen time has no price, THEN the app shall move replay to the next minute that has one.
- **E01-REQ-15 — End of data:** IF no price exists at or after the chosen time, THEN the app shall keep the replay time and show a message.
- **E01-REQ-16 — Orders checked each minute:** WHEN replay moves forward, including to another day, the app shall check the open trade or waiting order against every minute passed.
- **E01-REQ-17 — Stop at a hit:** WHEN a trade hits its stop or target while replay moves forward, the app shall stop replay at that minute.
- **E01-REQ-22 — Every candle reachable:** The app shall include every candle in the price data in replay, whichever time zone is selected.
- **E01-REQ-23 — Zone change keeps your place:** WHEN the user changes the time zone during replay, the app shall keep the replay time and any open trade.
- **E01-REQ-24 — Existing controls:** The app shall keep the step sizes, auto-play, saved skip times, date picker, day buttons, reveal-all button and pre-market switch.
- **E01-REQ-31 — Weekend candles shown:** WHEN a skip passes prices on a Saturday or Sunday, the app shall show those candles on every chart.
- **E01-REQ-32 — Time already passed:** IF the user picks a time on the current day that replay has passed, THEN the app shall keep the replay time and show a message.

## Invariants & Boundaries

- Binding invariants: `INV-1` (UTC storage), `INV-2` (One chart time zone), `INV-3` (No future candles), `INV-7` (Always working)
- Must not change: The order of checks within a minute: fill, then stop, then target.
- Must not change: One open trade at a time.
- Must not change: Saved trades and their notes.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E01-REQ-10 | Split view with 30-minute and 15-minute charts, then Next | Both charts end at the same minute | Live app |
| E01-REQ-11 | 30-minute chart, one-minute step, Next pressed three times | The open candle's high, low and close follow each minute | Automated test and live app |
| E01-REQ-12 | Replay at 09:00, pick 14:00 | The last minute shown is 13:59–14:00 | Automated test |
| E01-REQ-13 | Friday 1 November 2024, Sydney time, next day at 14:00 | Replay is at Monday 4 November 14:00 | Automated test |
| E01-REQ-31 | The same skip | Saturday morning's candles show on every chart | Live app |
| E01-REQ-14 | A time inside gold's daily break | Replay moves to the first minute after the break | Automated test |
| E01-REQ-15 | A time after the last price in the data | Replay time is unchanged and a message shows | Automated test |
| E01-REQ-15 | Gold, 31 December 2024, skip to the next day | Replay moves into January 2025 with no end-of-data message | Automated test |
| E01-REQ-32 | Replay at 14:00, pick 09:00 today | Replay time is unchanged and a message shows | Automated test |
| E01-REQ-16 | A waiting order that fills late today and hits its stop overnight, then a skip to the next day | The order fills and the trade closes at the right minutes | Automated test |
| E01-REQ-17 | An open trade whose stop is hit during a skip, a step, auto-play and reveal-all | Replay stops at that minute each time | Automated test |
| E01-REQ-22 | EURUSD in New York time, stepping from Friday's close | Sunday evening's candles appear one by one | Automated test and live app |
| E01-REQ-23 | Open trade, change Sydney to London | The same last candle and the open trade still show | Automated test |
| E01-REQ-24 | Each control named in the requirement | Each still works | Live app |

Verify: With a trade open, skipping to 14:00 the next day stops at the minute its stop is hit. In New York time, Sunday evening's candles can be replayed, and changing the time zone keeps the replay time.

## References

- parent — {project-root}/_bmad-output/initiative-backtester-respec/tickets/epic-trustworthy-times/epic-trustworthy-times.md, section Requirements
- architecture — {project-root}/_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md, section Invariants and decisions (AD-3, AD-7, AD-10)

## Notes

- Decision: 2026-12-25, pressing Next still steps through Saturday's candles; only day skips jump to Monday (user).
- Decision: 2026-12-25, a trade left open over a weekend is still checked against Saturday's prices, so replay can stop there (user).
- Assumption: the date picker and day buttons follow E01-REQ-16 and E01-REQ-17 when they move forward.
- High risk: a missed stop gives a wrong trade result. Extra check: replay the same trade once by single steps and once by one skip, and confirm the same exit time, price and result.
