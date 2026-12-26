---
id: 1
type: story
title: "Drag the lines between charts to size them"
parent: "epic-flexible-charts"
covers: [E04-REQ-01, E04-REQ-02, E04-REQ-03, E04-REQ-04, E04-REQ-05, E04-REQ-06, E04-REQ-07, E04-REQ-10, E04-REQ-11, E04-REQ-12]
okrs: [OKR-2]
invariants: [INV-2, INV-3, INV-7]
context:
  - _bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md
after: [epic-trustworthy-times, epic-place-trades-on-the-chart]
refined: false
hitl: false
risk: medium
---

# Drag the lines between charts to size them

## Description

The user can make each open chart the size they want by dragging the lines between charts.

**Today:** the Split control already opens two charts side by side, or three with one side split top and bottom. Each chart has its own timeframe and all follow one replay time. Every split is fixed at half.

**Change:** those lines can be dragged. Trading and drawing keep working at every size a drag allows.

## Requirements

- **E04-REQ-01 — Drag between columns:** WHEN the user drags the line between the left and right charts, the app shall change the width of both sides to follow the pointer.
- **E04-REQ-02 — Drag between stacked charts:** WHEN the user drags the line between two stacked charts, the app shall change the height of both charts to follow the pointer.
- **E04-REQ-03 — A smallest size:** The app shall not let a drag make any chart smaller than the smallest size.
- **E04-REQ-04 — Sizes follow the window:** WHEN the chart area changes size with the browser window, side panel or trade list, the app shall keep each chart's share of it, except where that would break the smallest size.
- **E04-REQ-10 — Too little room:** IF the chart area cannot hold every open chart at the smallest size, THEN the app shall keep all of them visible at reduced sizes and restore the dragged shares when there is room.
- **E04-REQ-05 — Sizes survive a layout change:** WHEN the user changes the number of charts or swaps the stacked side and later returns to that layout, the app shall show the sizes last dragged for it.
- **E04-REQ-06 — Drawings stay put:** WHEN a chart changes size, the app shall keep every drawing, drawing handle, trade level, trade label and draft trade at its price and time on that chart.
- **E04-REQ-07 (OKR-2) — Trade at any size:** WHILE a chart is at any size a drag allows, the app shall let the user draw, confirm, change, partly close and close a trade on that chart.
- **E04-REQ-11 — Controls leave the levels free:** WHILE a draft is on a chart at any size a drag allows, the app shall let the user drag its entry, stop and target there.
- **E04-REQ-12 — Labels stay readable:** WHILE several trades are open, each trade's label on a chart at any size a drag allows shall show which trade it is.

## Invariants & Boundaries

- Binding invariants: `INV-2` (one chart time zone), `INV-3` (no future candles), `INV-7` (always working)
- Must not change: the single-chart layout, the side panel's own drag line, and how a chart is panned and zoomed.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E04-REQ-01 | Two charts, drag the middle line left, then right | Both charts resize with the pointer and keep drawing candles | Live app |
| E04-REQ-02 | Three charts, drag the line between the stacked two, on the left and then on the right | Both charts change height | Live app |
| E04-REQ-03 | Drag each line to both ends | Each drag stops at the smallest size and every chart stays visible | Automated test of the size limits, and live app |
| E04-REQ-04 | Narrow the window, widen the side panel and open the trade list after sizing | Charts keep their shares and none goes below the smallest size | Automated test of the size limits, and live app |
| E04-REQ-10 | Make the window too small for three charts, then large again | All three stay visible, then the dragged shares return | Automated test and live app |
| E04-REQ-05 | Size three charts, switch to one, then back to three; swap the stacked side and back | The dragged sizes return | Automated test |
| E04-REQ-06 | With a box, line, fib, measure readout, open trade and draft showing, drag only the height, then only the width | Each stays on its price and time, and its handles are on it without panning first | Live app |
| E04-REQ-07 | Shrink one chart as far as it goes | A trade can be drawn, confirmed, added to, partly closed and closed there with every control reachable | Live app |
| E04-REQ-11 | A draft on the smallest chart | Entry, stop and target can each be dragged there | Live app |
| E04-REQ-12 | Two trades open on the smallest chart, on gold and on EURUSD | Each label still shows which trade it is | Live app |
| INV-2 | Resize charts with a non-UTC time zone selected | Every time axis shows the selected zone | Live app |

Verify: Open three charts, drag both lines until one is a small daily chart, then step replay one minute at a time: all three show the same replay time, and a trade can be placed and closed on the small chart.

## References

- parent — {project-root}/_bmad-output/initiative-backtester-respec/tickets/epic-flexible-charts/epic-flexible-charts.md, section Requirements
- architecture — {project-root}/_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md, section Invariants and decisions (AD-3, AD-6, AD-10)

## Notes

- Decision: 2026-12-26, charts are sized by dragging the lines between them, so they never overlap (user).
- Assumption: the smallest chart is about 270 by 180 pixels, to be confirmed in the running app. The draft controls may need to fold away or move there.
