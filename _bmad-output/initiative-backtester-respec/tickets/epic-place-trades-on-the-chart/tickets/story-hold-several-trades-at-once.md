---
id: 5
type: story
title: "Hold several trades at once"
parent: epic-place-trades-on-the-chart
covers: [E03-REQ-66, E03-REQ-69, E03-REQ-70, E03-REQ-71, E03-REQ-39, E03-REQ-40, E03-REQ-41, E03-REQ-42, E03-REQ-43, E03-REQ-44, E03-REQ-45, E03-REQ-46, E03-REQ-47, E03-REQ-48, E03-REQ-49, E03-REQ-50]
okrs: [OKR-2]
invariants: [INV-1, INV-3, INV-4, INV-7]
context: [_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md]
after: [4, "1.2"]
refined: false
hitl: false
risk: high
---

# Hold several trades at once

## Description

The user can have more than one trade open, and manage each where they see it. Each entry added to a trade has its own stop. Today only one can be open, and closing or adding happens in the side panel.

- **On the chart:** each trade has its own label with close, partly close and add.
- **Adding:** any size, with its own stop, and clearly different from starting a new trade. Today the user can only add back what they closed, and it shares the trade's stop.
- **Replay:** it stops at the first minute that closes any trade, with every other trade checked up to that same minute.

## Requirements

- **E03-REQ-39 — Several at once:** WHILE trades are open or orders are waiting, the app shall let the user place another in the same backtest.
- **E03-REQ-40 — Tell them apart:** WHILE more than one trade or order is open, the app shall label each one on every chart with its direction, size and playbook.
- **E03-REQ-41 — Only the chosen trade:** WHEN the user changes, closes or cancels one trade, the app shall leave the others as they are.
- **E03-REQ-42 — Close from any chart:** WHEN the user closes a trade or cancels an order on any chart, the app shall do so without the user leaving the chart.
- **E03-REQ-43 — Partly close from any chart:** WHEN the user closes part of a trade on any chart, the app shall take it from the entries they choose, oldest first unless they say otherwise, and leave each remaining stop as it is.
- **E03-REQ-44 — More than is open:** IF the user asks to partly close more than is open, THEN the app shall close nothing and say how much is open.
- **E03-REQ-45 — Add with its own stop and risk:** WHEN the user adds to an open trade on any chart, the app shall add an entry with the stop and R they give, also when it makes the trade larger than it began.
- **E03-REQ-66 — A stop closes its own entry:** WHEN price reaches an entry's stop, the app shall close what is open of that entry and keep the trade's other entries open.
- **E03-REQ-69 — New trade or averaging in:** WHILE a trade is open, WHEN the user starts an entry, the app shall have them choose between a new trade and adding to a named open trade, and show that choice in the side panel and on the confirm button until the entry is placed or cancelled.
- **E03-REQ-70 — Move one entry's stop:** WHEN the user drags the stop of one entry, the app shall move only that stop, on every chart.
- **E03-REQ-71 — Added stop on the wrong side:** IF an added entry's stop is on the wrong side of its price, THEN the app shall add nothing and say what to correct.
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
| E03-REQ-43 | Entries of 1.0 then 1.0; close 0.4 without choosing, then 0.4 from the second | 0.6 of the first and 0.6 of the second stay open, with their own stops | Automated test and live app |
| E03-REQ-44 | Ask to close 1.5 of 1.0 | Nothing closes, and the app says 1.0 is open | Automated test |
| E03-REQ-45 | Add 2.0 to a trade that began at 1.0 | 3.0 is open, and the action is recorded | Automated test |
| E03-REQ-66 | Long 1 at 100, stop 90; add 1 at 110, stop 105; price falls to 104 | The added entry closes and the first stays open | Automated test |
| E03-REQ-69 | With one trade open, press L | It asks new trade or add to that trade, and the choice stays on screen until placed or cancelled | Automated test and live app |
| E03-REQ-70 | Drag the second entry's stop on another chart, then reload | Only that stop moved | Automated test and live app |
| E03-REQ-71 | Add to a long at 110 with a stop at 112 | Nothing is added, with a reason | Automated test |
| E03-REQ-46 | Trade A's target is hit at 10:12 and trade B's stop at 10:40; skip to 12:00 | Replay stops at 10:12 with B still open. Skipping again stops at 10:40 | Automated test and live app |
| E03-REQ-47 | Both are hit at 10:12, and a waiting order's price is reached at 10:05 on the way | Both close, and the order was filled at 10:05 | Automated test |
| E03-REQ-47 | The same minutes as one skip, as single steps and as auto-play | Every trade ends the same | Automated test |
| E03-REQ-48 | Two open trades and a waiting order; close the tab, open the other Chrome profile | All three are there at the same minute | Automated test and live app |
| E03-REQ-49 | Two open trades and one order; press Back | Replay stays, and the message says there are three to close or cancel | Automated test |
| E03-REQ-50 | A trade with an addition and a partial close; go back between them after it closes | Every chart marks the entry and the addition only | Automated test and live app |
| INV-7 | Open a backtest saved by story 4 with one open trade | It opens and carries on | Automated test |

Verify: Hold two trades in one backtest. Add to one and partly close the other from different charts, then skip ahead: replay stops at the first minute that closes one, and the other is still open.

## References

- parent — {project-root}/_bmad-output/initiative-backtester-respec/tickets/epic-place-trades-on-the-chart/epic-place-trades-on-the-chart.md, section Requirements
- architecture — {project-root}/_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md, section Invariants and decisions (AD-3, AD-4, AD-5, AD-10)

## Notes

- Decision: 2026-12-26, the user picks which entries a partial close comes out of, oldest first unless they say otherwise (user).
- Assumption: a trade has one target, which closes every entry still open.
- Assumption: replay also stops when one entry's stop closes only part of a trade.
- Assumption: a long and a short can be open together, and each keeps its own result.
- Assumption: a partial close or an addition happens at once. Orders that wait to do either are not part of this epic.
- Decision: 2026-12-26, the user chooses how many R each entry risks, for example 0.7R and then 0.3R with its own stop, and the trade's result is the sum in R (user).
- Decision: 2026-12-26, an added entry can have its own stop, part of a trade can be closed, starting a new trade and averaging in are clearly told apart, and trades show as totals that open to every entry and exit (user).
- From the code, 2026-12-26: the store, passMinutes in src/utils/tradeStep.ts, the close message in App.tsx, TradePanel.tsx and analyzeContext.ts all expect one activeTrade.
