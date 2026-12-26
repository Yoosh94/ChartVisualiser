---
id: 7
type: story
title: "Manage a trade from any chart"
parent: epic-place-trades-on-the-chart
covers: [E03-REQ-35, E03-REQ-36, E03-REQ-37, E03-REQ-38]
okrs: [OKR-2]
invariants: [INV-1, INV-3, INV-4, INV-7]
context: [_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md]
after: [4]
refined: false
hitl: false
risk: high
---

# Manage a trade from any chart

## Description

The open trade and a waiting order show on every open chart, and their levels can be moved from any of them. Today only one chart shows them.

## Requirements

- **E03-REQ-35 — Seen on every chart:** WHILE a trade is open or an order is waiting, the app shall show its entry, stop and target on every open chart.
- **E03-REQ-36 — Move levels from any chart:** WHEN the user drags a trade's stop or target, or a waiting order's entry, on any chart, the app shall change it on every chart.
- **E03-REQ-37 — Counts when released:** WHILE the user is dragging a level, the app shall keep checking the trade against the level it had before.
- **E03-REQ-38 — Level already passed:** IF the user moves an open trade's stop or target past the last price shown, or moves a waiting order's entry, stop or target onto the wrong side of another, THEN the app shall keep the old level and say why.

## Invariants & Boundaries

- Binding invariants: `INV-1` (UTC storage), `INV-3` (No future candles), `INV-4` (Shared data), `INV-7` (Always working)
- Must not change: The order of checks in one minute: fill, then stop, then target.
- Must not change: Only one trade can be open at a time.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E03-REQ-35 | Three charts open with a waiting order that then fills | Its three levels show on all charts, before and after the fill | Live app |
| E03-REQ-36 | Drag the stop on the left chart, the target on the right one, and a waiting order's entry on the lower one; reload | Each change shows on every chart and is still there after the reload | Automated test and live app |
| E03-REQ-37 | Auto-play is running; hold the stop past the current price without releasing it | The trade does not close at the held level | Automated test |
| E03-REQ-38 | Long at 100, last price 105; move the stop to 110, then the target to 103 | Both are refused with a reason. A stop at 104 is accepted | Automated test |
| E03-REQ-38 | On a waiting long, drag the entry below its stop, then the target below the entry | Both are refused with a reason | Automated test |
| E03-REQ-73 | Drag a waiting order's entry twice as far from its stop | Its size halves, and the R it risks is unchanged | Automated test |

Verify: With three charts open, place a trade, then move its stop from one chart and its target from another. Both change on all three and are still there after a reload.

## References

- parent — {project-root}/_bmad-output/initiative-backtester-respec/tickets/epic-place-trades-on-the-chart/epic-place-trades-on-the-chart.md, section Requirements
- architecture — {project-root}/_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md, section Invariants and decisions (AD-3, AD-5, AD-10)

## Notes

- From the code, 2026-12-26: a stop moved past the price closes the trade at that better price in the next minute (reproduced with checkTradeHit). Dragging writes the level into activeTrade before it is released, so a running replay checks against it.
