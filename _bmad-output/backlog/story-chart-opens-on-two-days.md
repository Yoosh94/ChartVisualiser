---
id: 1
type: story
title: "The chart shows two days after a new day or a timeframe change"
context: []
after: []
refined: true
hitl: false
risk: low
---

# The chart shows two days after a new day or a timeframe change

## Description

When a day ends or the timeframe changes, the chart zooms to the previous trading day and the current one, not the whole week or more. Only the zoom changes: the same history is still loaded, so scrolling left shows it.

Today the zoom and the amount of history loaded are one setting per timeframe (2 days on 1m, 5 on 5m, 10 on 15m, 30 on 1h). This story separates them.

Risk is low: it changes only what is in view, not saved data.

## Requirements

- **REQ-01 — Two days in view:** WHEN a new day starts, the timeframe changes or a chart first opens, the chart shall show from the start of the previous trading day to the newest candle, on 1m to 1h.
- **REQ-02 — Every chart:** WHEN more than one chart is open, each chart shall apply REQ-01 to its own timeframe.
- **REQ-03 — Trading days:** The chart shall count days as the daily candle cuts them, so that a Sunday evening opening is part of Monday.
- **REQ-04 — History kept:** The chart shall load the same history as before for each timeframe, including the days set in Settings.
- **REQ-05 — Settings text:** The Settings window shall describe the per-timeframe days as history loaded, not as days shown.
- **REQ-06 — Larger timeframes:** The 4h, 1d and 1w charts shall zoom as they do now.
- **REQ-07 — Little history:** IF there is no previous trading day loaded, THEN the chart shall show all the candles it has.

## Invariants & Boundaries

- Must not change: scroll and zoom are kept while replay steps within a day; EMA values; trade screenshots.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01, 04 | Change 1m to 15m, then scroll left | Two days in view; older days are there | Automated test; live app |
| REQ-01 | Step replay past the end of a day | Previous day and new day in view | Live app |
| REQ-02, 06 | Split view, 5m and 4h | 5m shows two days; 4h is zoomed as before | Live app |
| REQ-03 | Monday, forex data | Friday and Monday (with Sunday evening) in view | Automated test |
| REQ-05 | Open Settings | Text says history loaded | Live app |
| REQ-07 | First day of the data | All candles in view | Automated test |

Verify: with a scratch data folder, switch timeframes from 1m to 1h and step past a day end; each time the left edge in view is the previous trading day's first candle.

## Notes

- Decision (2026-12-29): Ayush chose two days on 1m to 1h only; 4h, 1d and 1w stay as they are.
- Decision (2026-12-29): Ayush approved the story, with "2 days" meaning the previous trading day and the current one, and asked for it to be built.
