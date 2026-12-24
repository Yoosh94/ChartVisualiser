---
id: 1
type: story
title: "Candles show the right time"
parent: epic-trustworthy-times
covers: [E01-REQ-01, E01-REQ-02, E01-REQ-03, E01-REQ-04, E01-REQ-05, E01-REQ-06, E01-REQ-07, E01-REQ-08, E01-REQ-09, E01-REQ-30]
okrs: [OKR-1]
invariants: [INV-1, INV-2, INV-3, INV-7]
context: [_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md]
after: []
refined: true
hitl: false
risk: high
---

# Candles show the right time

## Description

Every time on screen is right in the selected time zone, on both sides of a clock change. Today the whole chart uses one offset, so days before a clock change show one hour out.

- **Time zone:** each candle, drawing and trade uses the offset in force at its own time. The app starts in Sydney time instead of Tokyo.
- **Bigger candles:** daily and 4-hour candles start at 17:00 New York time, so they match the user's OANDA charts on TradingView. Today they start at midnight UTC.
- **Removals:** the Japan-specific features and weekly levels go. Removing them first means their time code is not rewritten and then deleted.

## Requirements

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

## Invariants & Boundaries

- Binding invariants: `INV-1` (UTC storage), `INV-2` (One chart time zone), `INV-3` (No future candles), `INV-7` (Always working)
- Must not change: Stored times, prices and drawings.
- Must not change: Tags already saved on trades, including gap tags.
- Must not change: Where weekly candles start.
- Must not change: Japan 225 as an instrument.
- Must not change: A time zone the user has already chosen.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E01-REQ-01 | Sydney time, replay on 7 October 2024, 4-hour gold chart showing earlier days | Candles before the change start at 07:00, 11:00 and 15:00. Candles from 7 October start at 08:00, 12:00 and 16:00. | Automated test and live app |
| E01-REQ-01 | A trade and a drawing on 4 October 2024, viewed on 7 October | The chart, trade list, drawing list, screenshot and AI panel give the same time for each as on 4 October | Live app |
| E01-REQ-02 | A browser with no saved time zone | The app opens in Sydney time | Automated test |
| E01-REQ-03 | New York selected, replay on 1 November and then 4 November 2024 | New York shows with UTC-4, then UTC-5 | Live app |
| E01-REQ-04 | EURUSD, 4 November 2024, in Sydney, London and New York time | The daily candle covers the same minutes in all three, from 22:00 UTC on 3 November | Automated test |
| E01-REQ-05 | JP225, SPX500, NAS100, DOW30 and TSLA beside TradingView | Each day starts at the TradingView time (TSLA with extended hours on). The five start times are listed in `story-candles-show-the-right-time-result.md`. | Compare with TradingView |
| E01-REQ-06 | Gold daily chart, Monday 4 November 2024 | The candle carries the date TradingView shows | Compare with TradingView |
| E01-REQ-07 | A drawing saved before this change | It covers the same candles as before | Live app with scratch data |
| E01-REQ-08 | Any instrument | No control, label or chart remains for the four removed features | Live app |
| E01-REQ-09 (OKR-1) | Gold and EURUSD on 4 and 7 October 2024 in Sydney time, and on 1 and 4 November in New York time | 30-minute and 4-hour start times and daily dates match OANDA on TradingView | Compare with TradingView |
| E01-REQ-30 | 4-hour chart with the 4-hour step | The countdown reaches zero, and Next stops, at the minute the candle closes | Automated test and live app |

Verify: On 4 and 7 October 2024 in Sydney time, and 1 and 4 November 2024 in New York time, gold and EURUSD match OANDA charts on TradingView: the same 30-minute and 4-hour start times and the same daily dates.

## References

- parent — {project-root}/_bmad-output/initiative-backtester-respec/tickets/epic-trustworthy-times/epic-trustworthy-times.md, section Requirements
- architecture — {project-root}/_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md, section Invariants and decisions (AD-6, AD-7, AD-10)

## Notes

- High risk: every trade recorded later depends on these times. Extra check: compare one more pair, USDJPY, across the March 2024 clock change.
- Prices can differ slightly from OANDA because they come from Dukascopy. Gold restarts at 18:00 New York time, so its first 4-hour candle holds three hours of trading (AD-6). Only times and dates must match.
