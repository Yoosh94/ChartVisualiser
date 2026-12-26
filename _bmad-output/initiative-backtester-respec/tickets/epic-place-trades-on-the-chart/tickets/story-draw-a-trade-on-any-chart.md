---
id: 4
type: story
title: "Draw a trade on any chart"
parent: epic-place-trades-on-the-chart
covers: [E03-REQ-72, E03-REQ-73, E03-REQ-74, E03-REQ-75, E03-REQ-23, E03-REQ-24, E03-REQ-25, E03-REQ-26, E03-REQ-27, E03-REQ-28, E03-REQ-29, E03-REQ-30, E03-REQ-31, E03-REQ-32, E03-REQ-33, E03-REQ-34, E03-REQ-35, E03-REQ-36, E03-REQ-37, E03-REQ-38]
okrs: [OKR-2]
invariants: [INV-1, INV-3, INV-4, INV-7]
context: [_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md]
after: [3]
refined: false
hitl: false
risk: high
---

# Draw a trade on any chart

## Description

The user places a trade the way they do in TradingView. Today it takes a click for the entry, a click for the stop and a confirmation in a side panel, and works on one chart only.

- **Draft:** one click draws the entry, stop and target as a coloured box. The user drags them, chooses a playbook and confirms beside the box.
- **Every chart:** the draft, the open trade and a waiting order show on all open charts and can be dragged on any of them.
- **The side panel:** its placement steps go. It keeps the open trade's details and its close, partial close and add buttons. The comment box and tag buttons, which today are part of those steps, show there while a draft is on the chart.

## Requirements

- **E03-REQ-23 — Draft on any chart:** WHEN the user picks Long or Short and clicks an open chart, the app shall draw a draft trade with its entry at the clicked price, a stop and a target.
- **E03-REQ-24 — Drag a level:** WHEN the user drags the draft's entry, stop or target on any chart, the app shall move that level on every chart and leave the other two.
- **E03-REQ-25 — Drag the whole draft:** WHEN the user drags the draft by its body, the app shall move entry, stop and target together.
- **E03-REQ-26 — Figures while dragging:** WHILE a draft is on the chart, the app shall show its risk and target in points, the R it risks, its risk-to-reward and its size beside it.
- **E03-REQ-27 — Exact values:** WHEN the user types a price or size for the draft, the app shall use that value.
- **E03-REQ-28 (OKR-2) — Confirm on the chart:** WHEN the user confirms a draft that has a playbook, the app shall place the trade without the user leaving the chart.
- **E03-REQ-29 — Playbook on the draft:** IF the user confirms a draft without choosing a playbook, THEN the app shall keep the draft and say that one is needed.
- **E03-REQ-30 — Levels that make no sense:** IF the draft's stop or target is on the wrong side of its entry, THEN the app shall keep the draft and say what to correct.
- **E03-REQ-31 — Cancel the draft:** WHEN the user cancels the draft, the app shall remove it from every chart without saving anything.
- **E03-REQ-32 — Buy or sell now:** WHEN the user places a trade at the current price, the app shall fill it at the last price shown.
- **E03-REQ-33 — Orders wait for their price:** WHEN the user places an entry that differs from the last price shown, the app shall keep it as a waiting order until a later minute reaches it.
- **E03-REQ-34 — Real placing time:** The app shall record an order as placed at the replay time, whichever candle the user clicked.
- **E03-REQ-35 — Seen on every chart:** WHILE a trade is open or an order is waiting, the app shall show its entry, stop and target on every open chart.
- **E03-REQ-36 — Move levels from any chart:** WHEN the user drags a trade's stop or target, or a waiting order's entry, on any chart, the app shall change it on every chart.
- **E03-REQ-37 — Counts when released:** WHILE the user is dragging a level, the app shall keep checking the trade against the level it had before.
- **E03-REQ-38 — Level already passed:** IF the user moves an open trade's stop or target past the last price shown, THEN the app shall keep the old level and say why.
- **E03-REQ-72 — Choose what each entry risks:** WHEN the user places or adds an entry, the app shall let them choose how many R it risks.
- **E03-REQ-73 — Size from the risk:** WHEN the user chooses an entry's R or moves its stop before it fills, the app shall set its size in lots so that a loss at that stop equals that many times the backtest's 1R amount.
- **E03-REQ-74 — 1R set on the backtest:** WHEN the user starts a backtest, the app shall ask what 1R is worth in US dollars.
- **E03-REQ-75 — Earlier backtests:** IF a backtest has no 1R amount, THEN the app shall ask for one before placing a trade in it.

## Invariants & Boundaries

- Binding invariants: `INV-1` (UTC storage), `INV-3` (No future candles), `INV-4` (Shared data), `INV-7` (Always working)
- Must not change: The L, S and Esc keys, the default risk-to-reward and the drawing tools.
- Must not change: The playbook rule from epic-backtests, story 5: every trade has one, and none is chosen in advance.
- Must not change: The order of checks in one minute: fill, then stop, then target.
- Must not change: Only one trade can be open at a time until story 5.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E03-REQ-23 | Three charts open; press L and click each chart in turn, cancelling between | A draft appears each time, on all three charts, at the clicked price | Live app |
| E03-REQ-23 | Do the same with S | The stop is above the entry and the target below | Automated test and live app |
| E03-REQ-24 | Drag the stop on the daily chart, then the target on the 1-minute chart | Only that level moves, on every chart | Automated test and live app |
| E03-REQ-25 | Drag the box up by 5 points | All three levels rise by 5 points | Automated test |
| E03-REQ-26 | Entry 100, stop 90; drag the target from 120 to 130 | Risk 10, target 30 and risk-to-reward 3 show while dragging | Automated test |
| E03-REQ-72 | Place a draft and set it to 0.7R | 0.7R shows beside it and is saved with the entry | Automated test and live app |
| E03-REQ-73 | 1R is $100 on gold; risk 0.7R with the stop 10 points away, then drag the stop to 5 points | A loss at the stop is $70 both times, and the size doubles | Automated test |
| E03-REQ-74 | Start a backtest and give 1R as $100 | It is saved and shows in the other Chrome profile | Automated test and live app |
| E03-REQ-75 | Place a trade in a backtest made before this change | It asks for the 1R amount first | Automated test |
| E03-REQ-27 | Type entry 1.08345 on EURUSD and size 0.35 | The draft uses exactly those | Automated test |
| E03-REQ-28 | Place a trade using only the chart, with the side panel closed | It is placed and saved | Live app |
| E03-REQ-29 | Confirm without a playbook, then choose one and confirm | Refused with a reason and the draft stays; then placed | Automated test and live app |
| E03-REQ-30 | Drag a long's stop above its entry and confirm; repeat with its target below | Refused each time with what to correct | Automated test |
| E03-REQ-31 | Press Esc on a draft, then Cancel on another | Each is gone from every chart, and no record was saved | Automated test |
| E03-REQ-32 | Last price 100; buy now | It fills at 100 | Automated test |
| E03-REQ-33 | EURUSD last at 1.08500; place a long at 1.08300 | It waits, and fills when a minute reaches 1.08300 | Automated test |
| E03-REQ-34 | Replay at 10:00; click the entry on the 08:00 candle and confirm | The order is recorded at 10:00, in UTC | Automated test |
| E03-REQ-35 | Three charts open with a waiting order that then fills | Its three levels show on all charts, before and after the fill | Live app |
| E03-REQ-36 | Drag the stop on the left chart, the target on the right one, and a waiting order's entry on the lower one; reload | Each change shows on every chart and is still there after the reload | Automated test and live app |
| E03-REQ-37 | Auto-play is running; hold the stop past the current price without releasing it | The trade does not close at the held level | Automated test |
| E03-REQ-38 | Long at 100, last price 105; move the stop to 110, then the target to 103 | Both are refused with a reason. A stop at 104 is accepted | Automated test |
| INV-7 | With a draft on the chart, type a comment and pick a tag in the side panel, then confirm | Both are saved with the trade | Automated test and live app |
| INV-3 | Look at the draft's box on every chart | It shows no price past the replay time | Live app |

Verify: With three charts open, click a trade on the smallest one, drag its levels, choose a playbook and confirm beside it, without touching the side panel. Then move its stop from another chart.

## References

- parent — {project-root}/_bmad-output/initiative-backtester-respec/tickets/epic-place-trades-on-the-chart/epic-place-trades-on-the-chart.md, section Requirements
- architecture — {project-root}/_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md, section Invariants and decisions (AD-3, AD-5, AD-10)

## Notes

- Assumption: the tool follows TradingView's Long and Short Position tools: click for the entry, then drag the box (https://www.tradingview.com/support/solutions/43000475660).
- Assumption: the first stop is placed at a distance that is easy to see and grab on the clicked chart, and the first target uses the default risk-to-reward. Moving the stop does not move the target, which it does today.
- Assumption: the comment box and tag buttons stay in the side panel for now, filled in for the draft and optional. Story 6 replaces the comment box, and epic-notes-become-tags the tag buttons.
- Assumption: a draft starts at 1R. A size can still be typed, and the R then follows it.
- Assumption: a backtest's 1R amount can be changed, and applies to entries placed afterwards.
- Assumption: the side panel's Risk Amt helper gives way to the choice of R.
- Unknown: each instrument's lot size, and the conversion to US dollars where it is not priced in them. Settled before story 4 starts.
- Decision: 2026-12-26, 1R is a money amount set for each backtest, and lot sizes are worked out from it (user).
- Decision: 2026-12-26, the user chooses how many R each entry risks, for example 0.7R and then 0.3R with its own stop, and the trade's result is the sum in R (user).
- From the code, 2026-12-26: only one chart gets showTradeOverlay, in App.tsx. confirmPlacement fills an order at once at its own price when it is within 0.01 of the last price, which on EURUSD is 100 pips; use the instrument's smallest price step. It also stores the clicked candle's time as the entry time.
- From the code, 2026-12-26: a stop moved past the price closes the trade at that better price in the next minute (reproduced with checkTradeHit). Dragging writes the level into activeTrade before it is released, so a running replay checks against it.
