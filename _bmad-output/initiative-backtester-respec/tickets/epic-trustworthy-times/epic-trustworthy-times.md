---
type: epic
title: "Trustworthy times"
parent: "initiative-backtester-respec"
covers: [CAP-1]
okrs: [OKR-1]
invariants: [INV-1, INV-2, INV-3, INV-7]
sources:
  - _bmad-output/initiative-backtester-respec/initiative-backtester-respec.md
  - _bmad-output/initiative-backtester-respec/prd-backtester-respec/prd-backtester-respec.md
companions:
  - _bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md
refined: true
risk: high
status: done
---

# Trustworthy times

## Description

Every candle shows the right time in the selected zone, across clock changes. The user can skip to any time on this day or the next, and see where the Asia, London and New York sessions open and close.

## Outcome

The user trusts the time of every candle, in the selected time zone and across clock changes.

## OKRs

| ID | Measure | It worked when | How Measured |
| --- | --- | --- | --- |
| OKR-1 | Times are trusted | Candle times match a trusted chart on days either side of a clock change | Compare candles with TradingView |

## Invariants

- **INV-1 — UTC storage:** The app shall store every time in UTC.
- **INV-2 — One chart time zone:** The app shall show every time on screen in the selected time zone.
- **INV-3 — No future candles:** The app shall not show price data later than the replay time.
- **INV-7 — Always working:** The app shall stay usable after every change.

## Requirements

Times on screen (story 1):

- **E01-REQ-01 — Right offset:** The app shall show every time, including those on candles, axes, drawings, trades, screenshots, the candle countdown and the AI panel, with the offset that the selected time zone had at that instant.
- **E01-REQ-02 — Sydney default:** WHILE the user has not chosen a time zone, the app shall use Sydney time.
- **E01-REQ-03 — Zone shown:** WHILE a backtest is running, the app shall show the selected time zone's name with its UTC offset at the replay time.
- **E01-REQ-04 — Trading day:** The app shall start daily candles, and the first 4-hour candle of each day, at 17:00 New York time in every selected time zone.
- **E01-REQ-05 — Trading-day exceptions:** WHERE TradingView starts the trading day of an index (OANDA) or TSLA at another time, the app shall start that instrument's day at the TradingView time.
- **E01-REQ-06 — Daily date:** The app shall label each daily candle with the date that TradingView shows for it.
- **E01-REQ-07 — Drawings stay put:** WHEN a saved drawing loads, the app shall show it at the UTC times it was saved with.
- **E01-REQ-08 — Removed features:** The app shall not offer the Tokyo session filter, opening gaps and their tags, the CFD reference chart or weekly levels.
- **E01-REQ-09 (OKR-1) — Times match:** WHEN the user compares gold and EURUSD with OANDA charts on TradingView, on the trading days before and after a clock change, the app shall show the same 30-minute and 4-hour candle start times and the same daily candle dates.
- **E01-REQ-30 — Same candle end everywhere:** The app shall end the candle countdown and the 4-hour step at the same time as the candle on the chart.

Moving forward (story 2):

- **E01-REQ-10 — One replay time:** The app shall show the same replay time on every open chart.
- **E01-REQ-11 — Candle forms:** WHEN the user presses Next with a one-minute step, the app shall update the open candle on each higher-timeframe chart with that minute's prices.
- **E01-REQ-12 — Skip today:** WHEN the user picks a later time on the current day, the app shall show every minute that ends at or before that time in the selected time zone, and none after it.
- **E01-REQ-13 — Skip to the next day:** WHEN the user skips to a time on the next day, the app shall move replay to that time on the next Monday-to-Friday date that has prices, in the selected time zone.
- **E01-REQ-14 — No price at that time:** IF the chosen time has no price, THEN the app shall move replay to the next minute that has one.
- **E01-REQ-15 — End of data:** IF no price exists at or after the chosen time, THEN the app shall keep the replay time and show a message.
- **E01-REQ-16 — Orders checked each minute:** WHEN replay moves forward, including to another day, the app shall check the open trade or waiting order against every minute passed.
- **E01-REQ-17 — Stop at a hit:** WHEN a trade hits its stop or target while replay moves forward, the app shall stop replay at that minute.
- **E01-REQ-31 — Weekend candles shown:** WHEN a skip passes prices on a Saturday or Sunday, the app shall show those candles on every chart.
- **E01-REQ-32 — Time already passed:** IF the user picks a time on the current day that replay has passed, THEN the app shall keep the replay time and show a message.
- **E01-REQ-22 — Every candle reachable:** The app shall include every candle in the price data in replay, whichever time zone is selected.
- **E01-REQ-23 — Zone change keeps your place:** WHEN the user changes the time zone during replay, the app shall keep the replay time and any open trade.
- **E01-REQ-24 — Existing controls:** The app shall keep the step sizes, auto-play, saved skip times, date picker, day buttons, reveal-all button and pre-market switch.

Going back (story 3):

- **E01-REQ-18 — Back button:** WHEN the user presses Back with no open trade and no waiting order, the app shall move replay to the previous candle close of the selected step size, including into an earlier day.
- **E01-REQ-19 — Closed trades kept:** WHEN the user goes back, the app shall keep every closed trade.
- **E01-REQ-20 — Going back refused:** IF the user goes back while a trade is open or an order is waiting, THEN the app shall keep the replay time and say why.
- **E01-REQ-21 — Later actions hidden:** WHILE the replay time is before a trade action, the app shall hide that action on every chart.

Sessions (story 4):

- **E01-REQ-25 — Session marks:** WHILE a session is switched on, the app shall mark its open and close, once replay reaches each, on every intraday chart up to 1 hour at the correct time in the selected time zone.
- **E01-REQ-26 — Session hours:** The app shall use these local hours, adjusted for daylight saving: Asia 08:00–16:00 Sydney time, London 08:00–16:30 London time, New York 09:30–16:00 New York time.
- **E01-REQ-27 — Session switches:** WHEN the user switches one session on or off, the app shall leave the other two unchanged.
- **E01-REQ-28 — Closed days:** IF an instrument has no prices during a session, THEN the app shall not mark that session.
- **E01-REQ-33 — Late open:** IF an instrument has no price at a session's open, THEN the app shall mark the open on the session's first candle.
- **E01-REQ-29 — One definition:** WHEN the app adds a session tag to a drawing, the app shall use the hours in E01-REQ-26.

## Story Coverage Matrix

| Story | Chunky Vertical Slice | Requirements Covered | Binding Invariants | OKRs Moved |
| --- | --- | --- | --- | --- |
| **S1** | Candles show the right time | E01-REQ-01 to E01-REQ-09, E01-REQ-30 | INV-1, INV-2, INV-3, INV-7 | OKR-1 |
| **S2** | Skip to any time | E01-REQ-10 to E01-REQ-17, E01-REQ-22 to E01-REQ-24, E01-REQ-31, E01-REQ-32 | INV-1, INV-2, INV-3, INV-7 | OKR-1 |
| **S3** | Go back in replay | E01-REQ-18 to E01-REQ-21 | INV-2, INV-3, INV-7 | OKR-1 |
| **S4** | See the trading sessions | E01-REQ-25 to E01-REQ-29, E01-REQ-33 | INV-1, INV-2, INV-3, INV-7 | OKR-1 |

## Done when

- OKR-1: on days either side of a clock change, candle times match TradingView in the selected time zone.
- Daily and 4-hour candles start at the instrument's New York trading-day start, whichever time zone is selected.
- The user skips to a chosen time on the current day and on the next day.
- Each session can be switched on or off, and its open and close are correct in any selected time zone.
- The user goes back when no trade is open, and closed trades stay in the list.
- INV-3: every chart shows only minutes that end at or before the replay time.
- The Tokyo session filter, opening gaps, CFD reference chart and weekly levels are gone.

## Boundaries

- Non-goal: saving the replay time; owner: epic-backtests.
- Non-goal: several open trades at once; owner: epic-place-trades-on-the-chart.
- Touch point: auto-play and saved skip times — both keep working.
- Touch point: minute-by-minute stepping — stays, as the user confirmed.
- Non-goal: changing where weekly candles start.
- Touch point: AM and PM tags on drawings — unchanged here; owner: epic-notes-become-tags.

## References

- parent — {project-root}/_bmad-output/initiative-backtester-respec/initiative-backtester-respec.md, section Capabilities
- prd — {project-root}/_bmad-output/initiative-backtester-respec/prd-backtester-respec/prd-backtester-respec.md, section Epic map, E01
- architecture — {project-root}/_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md, section Invariants and decisions (AD-3, AD-4, AD-6, AD-7, AD-9, AD-10)

## Notes

- Assumption: Back mirrors Next, which moves to the next candle close. From 10:20 with a 1-hour step, Back goes to 10:00.
- Assumption: session marks appear only once replay reaches them, so they never reveal whether prices follow.
- Decision: 2026-12-25, session hours are Asia 08:00–16:00, London 08:00–16:30 and New York 09:30–16:00, each in local time, with Asia in Sydney time (user; settles OQ-3).
- Decision: 2026-12-25, four stories in one ordered lane, because they all change the same store and chart code. Removals go in story 1, so their time zone code is not converted and then deleted.
- Decision: 2026-12-25, going back is its own story, so each story can be checked in one sitting.
- Decision: 2026-12-25, a skip to the next day goes from Friday to Monday, and Saturday's candles still show (user: "I don't want to trade weekends").
- Decision: 2026-12-25, the user goes back with a Back button. Picking a time that has passed shows a message instead.
- Decision: 2026-12-25, pressing Next still steps through Saturday's candles, and an open trade is still checked against them; only day skips jump to Monday (user).
- Assumption: stopping at a hit (E01-REQ-17) starts here for today's single open trade, because AD-3 puts it in the replay module. E03 extends it to several trades.
- Decision: 2026-12-25, session marks appear on charts up to 1 hour (user), because larger candles are too wide to show an open or close.
- Assumption: showing the zone's UTC offset (E01-REQ-03) answers the user's doubt about daylight saving.
