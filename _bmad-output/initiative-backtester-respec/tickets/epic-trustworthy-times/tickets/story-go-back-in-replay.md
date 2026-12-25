---
id: 3
type: story
title: "Go back in replay"
parent: epic-trustworthy-times
covers: [E01-REQ-18, E01-REQ-19, E01-REQ-20, E01-REQ-21]
okrs: [OKR-1]
invariants: [INV-2, INV-3, INV-7]
context: [_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md]
after: [2]
refined: true
hitl: false
risk: medium
---

# Go back in replay

## Description

The user can press Back after clicking Next too far. Today there is no way back except restarting the day.

- **Back:** moves replay to the previous candle close of the selected step size, and can cross into an earlier day.
- **Closed trades:** stay in the list and still count in results. The chart hides any part of a trade that replay has not reached.
- **Open trades:** going back is refused while a trade is open or an order is waiting, and the app says why.

## Requirements

- **E01-REQ-18 — Back button:** WHEN the user presses Back with no open trade and no waiting order, the app shall move replay to the previous candle close of the selected step size, including into an earlier day.
- **E01-REQ-19 — Closed trades kept:** WHEN the user goes back, the app shall keep every closed trade.
- **E01-REQ-20 — Going back refused:** IF the user goes back while a trade is open or an order is waiting, THEN the app shall keep the replay time and say why.
- **E01-REQ-21 — Later actions hidden:** WHILE the replay time is before a trade action, the app shall hide that action on every chart.

## Invariants & Boundaries

- Binding invariants: `INV-2` (One chart time zone), `INV-3` (No future candles), `INV-7` (Always working)
- Must not change: Closed trades' prices, results, notes and tags.
- Must not change: How replay moves forward.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E01-REQ-18 | Replay at 10:00, one-minute step, Back | The last minute shown is 09:58–09:59, on every chart | Automated test |
| E01-REQ-18 | Replay at 10:20, 1-hour step, Back twice | Replay is at 10:00, then 09:00 | Automated test |
| E01-REQ-18 | Gold in Sydney time, first minute of Monday 4 November 2024, one-minute step, Back | Saturday's last candle is the newest one shown | Automated test |
| E01-REQ-18 | Replay at the first minute of a day, Back | The previous day's last minute shows | Automated test |
| E01-REQ-19 | A trade closed at 11:00, Back to 10:30 | The trade is in the list with the same result | Automated test |
| E01-REQ-21 | A trade entered on 4 November and closed on 5 November 2024, Back to 4 November | The entry shows without the exit | Live app |
| E01-REQ-20 | An open trade, then a waiting order; press Back, the previous-day button, an earlier date and the current date again | Replay time is unchanged each time and the reason shows | Automated test and live app |
| E01-REQ-21 | A trade entered at 10:00 and closed at 11:00, replay moved back to 10:30 and then 09:30 | At 10:30 the entry shows without the exit. At 09:30 neither shows. | Live app |

Verify: After a trade closes, the user presses Back until before it: the trade stays in the list and its later actions are hidden on the chart. With a trade open, going back is refused with a reason.

## References

- parent — {project-root}/_bmad-output/initiative-backtester-respec/tickets/epic-trustworthy-times/epic-trustworthy-times.md, section Requirements
- architecture — {project-root}/_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md, section Invariants and decisions (AD-3, AD-4, AD-10)

## Notes

- Assumption: Back mirrors Next, which moves to the next candle close of the selected step.
- Assumption: the previous-day button, an earlier date and picking the current date again follow the same rule, so they are also refused while a trade is open.
- Story 2 added replayTime, viewAt and takeTurn in useStore.ts. Back should set replayTime through viewAt inside takeTurn. Going to an earlier day still drops an open trade.
