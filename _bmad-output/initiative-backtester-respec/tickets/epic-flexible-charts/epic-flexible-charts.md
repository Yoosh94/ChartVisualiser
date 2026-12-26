---
type: epic
title: "Flexible charts"
parent: "initiative-backtester-respec"
covers: [CAP-3]
okrs: [OKR-2]
invariants: [INV-2, INV-3, INV-7]
sources:
  - _bmad-output/initiative-backtester-respec/initiative-backtester-respec.md
  - _bmad-output/initiative-backtester-respec/prd-backtester-respec/prd-backtester-respec.md
companions:
  - _bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md
refined: false
risk: medium
---

# Flexible charts

## Description

The user opens up to three charts and resizes each one freely.

## Outcome

The user sees the higher timeframe beside the chart they trade, at the sizes they choose.

## OKRs

| ID | Measure | It worked when | How Measured |
| --- | --- | --- | --- |
| OKR-2 | Recording a trade is easy | The user places a trade and writes its notes without leaving the chart | Ask the user |

## Invariants

- **INV-2 — One chart time zone:** The app shall show every time on screen in the selected time zone.
- **INV-3 — No future candles:** The app shall not show price data later than the replay time.
- **INV-7 — Always working:** The app shall stay usable after every change.

## Requirements

Drag the lines between charts (story 1):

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

Charts open as they were left (story 2):

- **E04-REQ-08 — Layout restored:** WHEN the user reloads or reopens the app, the app shall show the number of charts, the stacked side, each chart's timeframe and the sizes last used in that Chrome profile, with each chart's usual history.
- **E04-REQ-09 — Bad saved layout:** IF the saved layout cannot be read, THEN the app shall open with its default layout.

## Done when

- The user opens three charts and drags each to a different size, including a small daily chart.
- INV-3: all three charts show the same replay time as the user steps.
- Trades can still be placed and changed on each chart after resizing.

## Boundaries

- Non-goal: more than three charts.
- Non-goal: charts that float over each other, and new arrangements such as two charts one above the other.
- Touch point: trade placement on every chart; owner: epic-place-trades-on-the-chart.

## References

- parent — {project-root}/_bmad-output/initiative-backtester-respec/initiative-backtester-respec.md, section Capabilities
- prd — {project-root}/_bmad-output/initiative-backtester-respec/prd-backtester-respec/prd-backtester-respec.md, section Epic map, E04
- architecture — {project-root}/_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md, section Invariants and decisions (AD-1, AD-3, AD-6, AD-9, AD-10)

## Notes

- Decision: 2026-12-26, no screen design work for this epic (hobby stakes).
- Assumption: charts are sized by dragging the lines between them, so they never overlap. asked of the user 2026-12-26.
- Assumption: the smallest chart is about 270 by 180 pixels, to be confirmed in the running app.
- Open question: should the app reopen with the charts as they were left (E04-REQ-08, E04-REQ-09, story 2), and if so is one layout per Chrome profile right?
