---
id: 3
type: story
title: "Results count every action"
parent: epic-place-trades-on-the-chart
covers: [E03-REQ-12, E03-REQ-13, E03-REQ-65, E03-REQ-67, E03-REQ-68, E03-REQ-14, E03-REQ-15, E03-REQ-16, E03-REQ-17, E03-REQ-18, E03-REQ-19, E03-REQ-20, E03-REQ-21, E03-REQ-22, E03-REQ-77]
okrs: [OKR-2]
invariants: [INV-1, INV-4, INV-7]
context: [_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md]
after: [2]
refined: false
hitl: false
risk: high
---

# Results count every action

## Description

The user decides what to risk from past results, so R must mean the same on every trade. Today it does not.

- **Size:** a trade that makes twice its risk shows 4R at size 2, 2R at size 1 and 1R at size 0.5.
- **Partly closing, then adding back:** buy 1 at 100, close half at 110, buy half at 105, close at 120. Profit shows 23.33 points; it is 22.5.
- **What happened:** a moved stop or target replaces the old one, with no record of when.

The user chooses how much of 1R each entry risks, and the trade's result is the sum of its entries' results in R.

One module calculates every result from the trade's list of actions. Earlier trades are converted to that list after a backup.

## Requirements

- **E03-REQ-12 — Every action kept:** WHEN a trade is placed, filled, added to, partly closed, closed or cancelled, or its stop or target moves, the app shall add that action to the trade with its UTC time, and its price and size where they apply.
- **E03-REQ-13 — R adds up by entry:** The app shall calculate a trade's R as the sum over its exits of the R the entry risked, times the share of that entry closed, times the price move in the trade's favour divided by that entry's distance to its stop when it filled.
- **E03-REQ-65 — A stop and risk for each entry:** The app shall keep each entry of a trade with its time, price, size, own stop and the R it risks.
- **E03-REQ-14 — R follows what was risked:** The app shall give a trade's result in proportion to the R its entries risk, whatever 1R is worth.
- **E03-REQ-15 — Profit matches the actions:** The app shall calculate profit in points as what the exits brought in minus what the entries cost, for the size traded.
- **E03-REQ-16 — Cancelled orders do not count:** The app shall leave cancelled orders out of every result.
- **E03-REQ-17 — One result everywhere:** The app shall show the same R and profit for a trade in the close message, side panel, trade list, playbook statistics and Strategy Builder.
- **E03-REQ-18 — Earlier trades kept:** WHEN this change is first used, the app shall keep every saved trade with its entries, exits, stop, target, comment, tags, playbook and screenshots.
- **E03-REQ-19 — Earlier trades use the same rule:** The app shall show the results of trades saved before this change by the rules in E03-REQ-13 to E03-REQ-15.
- **E03-REQ-20 — Backup before converting:** IF a new backup of the saved trades cannot be made, THEN the server shall leave them unconverted and the app shall show an error.
- **E03-REQ-21 — Outdated page refused:** IF a page opened before this change saves a trade, THEN the server shall refuse it without changing the saved trade.
- **E03-REQ-22 — Earlier export files:** WHEN the user imports a file exported before this change, the app shall add its trades with the same entries and exits.
- **E03-REQ-67 — One trade, one total:** The app shall show a trade with several entries or exits as one trade with its totals in the side panel and trade list, and count it once in playbook statistics and the Strategy Builder.
- **E03-REQ-68 — Open a trade to see its parts:** WHEN the user expands a trade wherever trades are listed, the app shall show every entry and exit with its time, price and size, each entry's stop, and each exit's profit.
- **E03-REQ-77 — One Max RR, weighted by R:** The app shall calculate a trade's Max RR and Potential Max RR as the sum over its entries of the R each risked times its best price move in the trade's favour divided by its distance to its stop when it filled.

## Invariants & Boundaries

- Binding invariants: `INV-1` (UTC storage), `INV-4` (Shared data), `INV-7` (Always working)
- Must not change: When orders fill and when stops and targets are hit.
- Must not change: How trades are placed and managed on screen.
- Must not change: Win, loss and break-even still follow the profit in points.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E03-REQ-12 | Place an order, move its stop, let it fill, move the target, partly close, add, then close | Eight actions in that order, each with a UTC time; the size only where it applies | Automated test |
| E03-REQ-12 | Reload, then open the other Chrome profile | The same actions show in both | Automated test |
| E03-REQ-13 | Risk 0.7R at 100, stop 90; add 0.3R at 110, stop 105; close all at 120. Repeat, but let price fall to 90 | +2R, then −1R | Automated test |
| E03-REQ-13 | Long 1 at 100, stop 90; close half at 110 and half at 120 | +1.5R | Automated test |
| E03-REQ-13 | Move the stop to entry after the fill, then close at 120 | +2R, as if the stop had not moved | Automated test |
| E03-REQ-13 | A waiting order's stop is moved from 90 to 95 before it fills at 100; close at 110 | +2R, from the stop at the fill | Automated test |
| E03-REQ-65 | Add to a trade, then reload in the other Chrome profile | Each entry has its own time, price, size, stop and R risked | Automated test |
| E03-REQ-14 | Entry 100, stop 90, closed at 120, risking 1R and then 0.5R. Repeat with 1R worth twice as much | +2R and +1R each time, and the same Max RR | Automated test |
| E03-REQ-77 | Long risking 0.7R at 100, stop 90; add 0.3R at 110, stop 105; price peaks at 120. Repeat at double the size | Max RR is 2R each time (0.7 × 2 + 0.3 × 2) | Automated test |
| E03-REQ-15 | Long 1 at 100, close half at 110, add half at 105, close all at 120 | 22.5 points | Automated test |
| E03-REQ-15 | The same moves as a short, mirrored | 22.5 points | Automated test |
| E03-REQ-16 | Cancel a waiting order | It is kept as cancelled and changes no count, win rate or average | Automated test |
| E03-REQ-17 | Close a trade that was partly closed and added to | The five places show the same R and profit | Automated test and live app |
| E03-REQ-18 | Scratch data from before this change: a closed, a partly closed, an added-to, an open and a waiting trade, and one without a recorded first stop | Each has the same entries, exits, levels, comment, tags, playbook and screenshots; the open and waiting ones carry on | Automated test |
| E03-REQ-19 | A closed trade of size 2 that showed 4R before | It shows 2R | Automated test |
| E03-REQ-20 | Repeat with a backup folder that cannot be written | No trade is converted, and an error shows | Automated test |
| E03-REQ-20 | Stop the server halfway through converting, then restart | Every trade is converted exactly once | Automated test |
| E03-REQ-21 | Leave a page open from before this change in one profile, update in the other, then close a trade on the old page | The save is refused with a message to reload, and the saved trade is unchanged | Automated test and live app |
| E03-REQ-22 | Import a file exported before this change | Its trades have the same entries and exits, with R by the new rule | Automated test |
| E03-REQ-67 | A trade with two entries and two exits | One row with its totals; statistics count one trade | Automated test |
| E03-REQ-68 | Expand that trade in the trade list and in the side panel | All four parts show, the entries with their stops and the exits with their profit | Automated test and live app |
| E03-REQ-63 | Add to a trade and move its stop at 10:30, close it, then go back to 10:15 and expand it | No addition, moved stop, size or total from after 10:15 shows | Automated test |
| INV-7 | Open the new app while the previous server still runs | It asks for a restart and changes no saved record | Live app |

Verify: Close a trade at a target twice the stop distance, at size 1 and again at size 2: both show +2R. Partly close one, add back and close it: the profit matches a sum by hand, and is the same in the trade list and the statistics.

## References

- parent — {project-root}/_bmad-output/initiative-backtester-respec/tickets/epic-place-trades-on-the-chart/epic-place-trades-on-the-chart.md, section Requirements
- architecture — {project-root}/_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md, section Invariants and decisions (AD-1, AD-2, AD-5, AD-9, AD-10)

## Notes

- Decision: 2026-12-26, a trade with several entries has one Max RR and Potential Max RR, each entry weighted by the R it risks (user).
- Assumption: an entry's best move for Max RR counts only while some of it is open, and for Potential Max RR until its own first stop is hit or the day the trade closed on ends. Partial closes do not reduce its weight, and today's cap of 20 applies to the trade's total.
- Assumption: a trade saved before this change records no R risked, so its first entry counts as 1R and each addition in proportion to its risk. Its result then stays profit divided by the first risk.
- Assumption: until story 4 adds the choice, a new trade is counted the same way.
- Decision: 2026-12-26, the user chooses how many R each entry risks, for example 0.7R and then 0.3R with its own stop, and the trade's result is the sum in R (user).
- Assumption: an addition made before this change takes the trade's first stop.
- Assumption: closing part of a trade never changes its 1R.
- Assumption: earlier trades are recalculated, so some of their R figures change on screen.
- Assumption: a stop or target moved before this change has no known time, so the converted trade holds its first and last value only.
- Assumption: a cancelled order is kept, marked cancelled. Today cancelling deletes it.
- High-risk check: convert a scratch copy of real trades and compare each one's profit before and after. Only trades that were added to after a partial close differ.
- From the code, 2026-12-26 (the two results above were reproduced with the app's own functions): calculateLegRMultiple multiplies by the leg's size without dividing by the first size, and weightedAveragePrice counts entries that were already closed. Moving a waiting order's stop leaves initialStopLoss unchanged.
