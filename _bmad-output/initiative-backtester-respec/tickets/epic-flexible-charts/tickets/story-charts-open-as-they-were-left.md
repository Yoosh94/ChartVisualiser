---
id: 2
type: story
title: "Charts open as they were left"
parent: "epic-flexible-charts"
covers: [E04-REQ-08, E04-REQ-09]
okrs: [OKR-2]
invariants: [INV-7]
context:
  - _bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md
after: [1]
refined: false
hitl: false
risk: low
---

# Charts open as they were left

## Description

After a reload, the app shows the charts as the user left them.

**Today:** a reload goes back to one chart, and the timeframes chosen for each chart are lost.

**Change:** the number of charts, the stacked side, each timeframe and the dragged sizes are remembered in each Chrome profile.

## Requirements

- **E04-REQ-08 — Layout restored:** WHEN the user reloads or reopens the app, the app shall show the number of charts, the stacked side, each chart's timeframe and the sizes last used in that Chrome profile, with each chart's usual history.
- **E04-REQ-09 — Bad saved layout:** IF the saved layout cannot be read, THEN the app shall open with its default layout.

## Invariants & Boundaries

- Binding invariants: `INV-7` (always working)
- Must not change: each backtest's saved place, trades and drawings.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E04-REQ-08 | Three charts, stacked on the left, chosen timeframes and sizes, then reload | The same layout | Automated test and live app |
| E04-REQ-08 | One chart on a chosen timeframe, then reload | One chart on that timeframe | Automated test |
| E04-REQ-08 | A daily chart in the layout, then reload in a smaller window | The daily chart shows its full history and every chart is visible | Live app |
| E04-REQ-09 | A damaged saved layout | The default layout, with the app usable | Negative test |

Verify: Set up three charts, reload the page and see the same layout.

## References

- parent — {project-root}/_bmad-output/initiative-backtester-respec/tickets/epic-flexible-charts/epic-flexible-charts.md, section Requirements
- architecture — {project-root}/_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md, AD-1: display preferences may stay in the browser, with no new browser database tables
- architecture — {project-root}/_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md, section Invariants and decisions (AD-3, AD-6, AD-10)

## Notes

- Open question: should the app reopen with the charts as they were left, and is one layout per Chrome profile right?
