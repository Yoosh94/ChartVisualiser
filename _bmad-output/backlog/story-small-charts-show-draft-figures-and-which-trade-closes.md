---
id: 3
type: story
title: "Small charts show a draft's figures and which trade you are closing"
context:
  - _bmad-output/initiative-backtester-respec/tickets/epic-place-trades-on-the-chart/epic-place-trades-on-the-chart.md
  - _bmad-output/initiative-backtester-respec/tickets/epic-flexible-charts/epic-flexible-charts.md
after: []
refined: false
hitl: false
risk: low
---

# Small charts show a draft's figures and which trade you are closing

## Description

Two things go missing when a chart is narrow.

- **Placing a trade:** the chart you draw on shows only the direction and size. Risk, target and R are behind "More", which covers the levels being dragged.
- **Closing a trade:** on the smallest chart (270 by 180 px), the exit price box and its buttons leave no room for the trade's name.

Risk is low: only what is shown changes, not saved trades.

## Requirements

- **REQ-01 — Figures stay visible:** WHILE a draft is on a chart at any size a drag allows, the app shall show its risk and target in points, the R it risks, its risk-to-reward and its size on that chart without the user pressing anything.
- **REQ-02 — Levels stay free:** WHILE those figures show, the app shall let the user drag the entry, stop and target on that chart.
- **REQ-03 — Name while closing:** WHILE the user is closing a trade on a chart at any size a drag allows, the app shall show that trade's number (when several are open) and its direction with the exit price.
- **REQ-04 — Closing still works:** WHILE the user is closing a trade, the app shall keep the exit price box, "Confirm" and "Back" fully inside the chart.

## Invariants & Boundaries

- Must not change: wider charts, and how a trade is placed or closed.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01, 02 | Draft on a 270 by 180 px chart | All five figures readable; each level drags | Live app |
| REQ-01 | Draft on a chart just too narrow for the full controls | All five figures readable | Live app |
| REQ-03, 04 | Two trades open, close one on a 270 by 180 px chart | Its number and direction readable; box and buttons inside the chart | Live app and automated test |

## References

- parent requirement E03-REQ-26 (figures while dragging) — epic-place-trades-on-the-chart.md, section Requirements
- parent requirements E04-REQ-11 and E04-REQ-12 — epic-flexible-charts.md, section Requirements

## Notes

- Seen in the running app on 2026-12-27 with made-up prices: at 270 by 180 px the trade's name had 0 px of width while closing.
- Assumption: number and direction are enough to identify the trade while closing; the size and playbook name may be cut off.
- Assumption: the figures may be shortened to fit, for example without their words.
- To check while building (suspected, not confirmed): a tight stop may be hard to grab on a small daily chart, because the entry's grab area lies over it.
