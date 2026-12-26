---
id: 5
type: story
title: "Hold several trades at once"
parent: epic-place-trades-on-the-chart
covers: [E03-REQ-39, E03-REQ-40, E03-REQ-41, E03-REQ-42, E03-REQ-46, E03-REQ-47, E03-REQ-48, E03-REQ-49, E03-REQ-50]
okrs: [OKR-2]
invariants: [INV-1, INV-3, INV-4, INV-7]
context: [_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md]
after: [7, "1.2"]
refined: false
hitl: false
risk: high
---

# Hold several trades at once

## Description

The user can have more than one trade open, and close each where they see it. Today only one can be open, and closing happens in the side panel.

- **On the chart:** each trade has its own label with close. Adding and partial closes on the chart follow in the next story; until then they work in the side panel.
- **Replay:** it stops at the first minute that closes any trade, with every other trade checked up to that same minute.

## Requirements

- **E03-REQ-39 — Several at once:** WHILE trades are open or orders are waiting, the app shall let the user place another in the same backtest.
- **E03-REQ-40 — Tell them apart:** WHILE more than one trade or order is open, the app shall label each one on every chart with its direction, size and playbook.
- **E03-REQ-41 — Only the chosen trade:** WHEN the user changes, closes or cancels one trade, the app shall leave the others as they are.
- **E03-REQ-42 — Close from any chart:** WHEN the user closes a trade or cancels an order on any chart, the app shall do so without the user leaving the chart.
- **E03-REQ-46 — Replay stops at the first close:** WHEN replay moves forward past an entry's stop or a trade's target, the app shall stop at the first minute that hits one.
- **E03-REQ-47 — All trades at the same minute:** WHEN replay stops at a minute, the app shall have checked every open trade and waiting order up to that minute, and closed each one hit in it.
- **E03-REQ-48 — All come back:** WHEN the user opens a backtest, the app shall restore every open trade and waiting order as it was at the saved replay time.
- **E03-REQ-49 — Going back refused:** IF the user goes back while any trade is open or any order is waiting, THEN the app shall keep the replay time and say how many there are.
- **E03-REQ-50 — Actions on the chart:** WHEN replay has reached an entry, addition, partial close or exit, the app shall mark it on every chart.

## Invariants & Boundaries

- Binding invariants: `INV-1` (UTC storage), `INV-3` (No future candles), `INV-4` (Shared data), `INV-7` (Always working)
- Must not change: One instrument per backtest.
- Must not change: The price of a close, partial close or addition by hand starts at the last price shown and can be typed over, as today.
- Must not change: Which stop or target hits, and at what price.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E03-REQ-39 | Open a long, then a short, then place a waiting order | All three are kept | Automated test and live app |
| E03-REQ-40 | Two longs with different playbooks on three charts | Each label shows which is which, and overlapping labels can all be read | Live app |
| E03-REQ-41 | With two open, move one stop, partly close one, then cancel a waiting order | The others' levels, size and results are unchanged | Automated test |
| E03-REQ-42 | Close a trade from the left chart and cancel an order from the right, with the side panel closed | Both are done and saved | Live app |
| E03-REQ-46 | Trade A's target is hit at 10:12 and trade B's stop at 10:40; skip to 12:00 | Replay stops at 10:12 with B still open. Skipping again stops at 10:40 | Automated test and live app |
| E03-REQ-47 | Both are hit at 10:12, and a waiting order's price is reached at 10:05 on the way | Both close, and the order was filled at 10:05 | Automated test |
| E03-REQ-47 | The same minutes as one skip, as single steps and as auto-play | Every trade ends the same | Automated test |
| E03-REQ-48 | Two open trades and a waiting order; close the tab, open the other Chrome profile | All three are there at the same minute | Automated test and live app |
| E03-REQ-49 | Two open trades and one order; press Back | Replay stays, and the message says there are three to close or cancel | Automated test |
| E03-REQ-50 | A trade with an addition and a partial close; go back between them after it closes | Every chart marks the entry and the addition only | Automated test and live app |
| INV-7 | Open a backtest saved by story 7 with one open trade | It opens and carries on | Automated test |

Verify: Hold two trades in one backtest, move a stop on each from different charts, then skip ahead: replay stops at the first minute that closes one, and the other is still open.

## References

- parent — {project-root}/_bmad-output/initiative-backtester-respec/tickets/epic-place-trades-on-the-chart/epic-place-trades-on-the-chart.md, section Requirements
- architecture — {project-root}/_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md, section Invariants and decisions (AD-3, AD-4, AD-5, AD-10)

## Notes

- Assumption: a trade has one target, which closes every entry still open.
- Assumption: a long and a short can be open together, and each keeps its own result.
- From the code, 2026-12-26: the store, passMinutes in src/utils/tradeStep.ts, the close message in App.tsx, TradePanel.tsx and analyzeContext.ts all expect one activeTrade.
