---
id: 1
type: story
title: "Trades show as diamonds at their entry and exit prices"
context:
  - _bmad-output/initiative-backtester-respec/tickets/epic-place-trades-on-the-chart/epic-place-trades-on-the-chart.md
after: []
refined: false
hitl: false
risk: low
---

# Trades show as diamonds at their entry and exit prices

## Description

On every chart, each trade's arrows above and below the candles are replaced by diamonds drawn at the price of each fill, so that the chart shows where in the candle the trade was entered and exited. Entries are green and exits are red. Additions count as entries. Partial closes count as exits.

Risk is low: it changes only how trades are drawn, not what is saved or calculated.

## Requirements

- **REQ-01 — Diamond at the price:** WHEN replay has reached an entry, addition, partial close or exit, the chart shall draw a diamond centred on that action's recorded price, on the candle that holds its time.
- **REQ-02 — Entry colour:** The chart shall colour the diamond of each entry and addition green.
- **REQ-03 — Exit colour:** The chart shall colour the diamond of each partial close and final exit red.
- **REQ-04 — No arrows:** The chart shall show no arrow for any trade.
- **REQ-05 — Every chart:** WHEN more than one chart is open, each chart shall draw the diamonds on its own timeframe.
- **REQ-06 — Labels:** The chart shall keep each action's current label (kind, size, price) beside its diamond.
- **REQ-07 — Screenshots:** WHEN the app takes a new trade screenshot, the screenshot shall mark each of the trade's actions with a diamond by REQ-01 to REQ-04.
- **REQ-08 — Later actions hidden:** IF replay has not reached an action, THEN the chart shall draw no diamond or label for it.
- **REQ-09 — Before the first candle:** IF an action is earlier than a chart's first candle, THEN that chart shall draw no diamond for it.

## Invariants & Boundaries

- Must not change: saved trades, results, the entry, stop and target lines, and the "Today" day separator.
- Must not change: screenshots already saved.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01, 02, 03, 04 | Long with an entry, a partial close, an addition and a final exit | Four diamonds at the four prices, green, red, green, red; no arrows | Automated test; live app |
| REQ-01 to 03 | The same for a short | Same colours by entry or exit, not by direction | Automated test |
| REQ-01, 05 | Two charts, 1-minute and 1-hour | Each diamond sits at its price on the candle holding its time, also after zooming and scrolling | Live app |
| REQ-06 | Any trade | Label text is as before | Automated test |
| REQ-07 | Close a trade | Its screenshot shows diamonds at the fill prices | Automated test; live app |
| REQ-08, 09 | Step replay back; action before the pane's first candle | No diamond or label | Automated test |

Verify: with a scratch data folder, place a trade inside a candle's range, step until it closes, and check on two timeframes that each diamond's centre is level with the price in its label.

## References

- parent area — `_bmad-output/initiative-backtester-respec/tickets/epic-place-trades-on-the-chart/epic-place-trades-on-the-chart.md`

## Notes

- Assumption: green means entry and red means exit, whatever the direction or result.
- Assumption: the labels stay.
- Assumption: new screenshots change too, and show every action rather than one averaged entry and one exit.
- Note for the builder: the chart library (5.1.0) has no diamond marker shape, only arrows, circles and squares, so the diamond has to be drawn by the app.
