---
type: epic
title: "Place trades on the chart"
parent: "initiative-backtester-respec"
covers: [CAP-2]
okrs: [OKR-2]
invariants: [INV-1, INV-2, INV-3, INV-4, INV-7]
sources:
  - _bmad-output/initiative-backtester-respec/initiative-backtester-respec.md
  - _bmad-output/initiative-backtester-respec/prd-backtester-respec/prd-backtester-respec.md
companions:
  - _bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md
refined: false
risk: high
---

# Place trades on the chart

## Description

The user draws, drags and confirms a trade on any open chart, and is asked for notes at entry and at exit.

## Outcome

The user records a trade and the thinking behind it without leaving the chart.

## OKRs

| ID | Measure | It worked when | How Measured |
| --- | --- | --- | --- |
| OKR-2 | Recording a trade is easy | The user places a trade and writes its notes without leaving the chart | Ask the user |

## Invariants

- **INV-1 — UTC storage:** The app shall store every time in UTC.
- **INV-2 — One chart time zone:** The app shall show every time on screen in the selected time zone.
- **INV-3 — No future candles:** The app shall not show price data later than the replay time.
- **INV-4 — Shared data:** The app shall save backtests, trades, notes and tags through the local server, so both Chrome profiles see them.
- **INV-7 — Always working:** The app shall stay usable after every change.

## Requirements

Closed trades keep later prices hidden (story 1):

- **E03-REQ-01 — Screenshots stop at the replay time:** WHEN the app takes a trade's screenshots, the app shall draw only prices up to the replay time.
- **E03-REQ-02 — Later screenshots hidden:** WHILE the replay time is before the last price a saved screenshot shows, the app shall hide that screenshot and say why.
- **E03-REQ-03 — Potential Max RR stops at the replay time:** WHILE a backtest is open, the app shall work out each closed trade's Potential Max RR only from prices up to the replay time.
- **E03-REQ-04 — Potential Max RR catches up:** WHEN replay moves on after a trade has closed, the app shall update that trade's Potential Max RR until its first stop is hit or the day it closed on ends.
- **E03-REQ-63 — Later results hidden:** WHILE the replay time is before a trade's exit, the app shall leave that exit, the trade's result, its exit note and exit tags, and everything done to the trade after the replay time out of the open backtest's trade list, side panel and totals.
- **E03-REQ-64 — Later trades hidden:** WHILE the replay time is before a trade's entry, the app shall leave that trade out of the open backtest's trade list, side panel and totals.

One copy of every trade (story 2):

- **E03-REQ-05 — Only on the server:** The app shall keep the only saved copy of each trade and trade screenshot on the server.
- **E03-REQ-06 — Screenshots carried over:** WHEN a Chrome profile first opens this version, the app shall copy to the server each screenshot that only that profile holds, if its trade still exists.
- **E03-REQ-07 — Browser copies removed:** WHEN a profile's screenshots are all on the server, the app shall remove that profile's own copies of trades and screenshots.
- **E03-REQ-08 — Nothing removed without a backup:** IF the backup or the copying fails, THEN the app shall keep that profile's copies and show an error.
- **E03-REQ-09 — Same results in both profiles:** The app shall work out playbook statistics and Strategy Builder results from the trades on the server.
- **E03-REQ-10 — No results without the server:** IF the server cannot be reached, THEN the app shall say that results cannot be loaded, instead of showing none.
- **E03-REQ-11 — Screenshots in the export file:** WHEN the user exports and then imports a file, the app shall restore each trade's screenshots on its copy.
- **E03-REQ-76 — Failed screenshot save:** IF a screenshot cannot be saved to the server, THEN the app shall show an error, keep the image and try again while the page is open, and mark the trade as having screenshots only once they are saved.

Results count every action (story 3):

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

Draw a trade on any chart (story 4):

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
- **E03-REQ-72 — Choose what each entry risks:** WHEN the user places or adds an entry, the app shall let them choose how many R it risks.
- **E03-REQ-73 — Size from the risk:** WHEN the user chooses an entry's R, or the distance between its price and its stop changes before it fills, the app shall set its size in lots, rounded down to 0.01, so that a loss at that stop is as close as it can be to that many times the backtest's 1R amount without going over, and record the R the rounded size risks.
- **E03-REQ-74 — 1R set on the backtest:** WHEN the user starts a backtest, the app shall ask what 1R is worth in US dollars.
- **E03-REQ-75 — Earlier backtests:** IF a backtest has no 1R amount, THEN the app shall ask for one before placing a trade in it.
- **E03-REQ-78 — Smallest size:** IF an entry or partial close would be smaller than 0.01 lots, THEN the app shall not make it and shall say that 0.01 lots is the smallest.

Manage a trade from any chart (story 7):

- **E03-REQ-35 — Seen on every chart:** WHILE a trade is open or an order is waiting, the app shall show its entry, stop and target on every open chart.
- **E03-REQ-36 — Move levels from any chart:** WHEN the user drags a trade's stop or target, or a waiting order's entry, on any chart, the app shall change it on every chart.
- **E03-REQ-37 — Counts when released:** WHILE the user is dragging a level, the app shall keep checking the trade against the level it had before.
- **E03-REQ-38 — Level already passed:** IF the user moves an open trade's stop or target past the last price shown, or moves a waiting order's entry, stop or target onto the wrong side of another, THEN the app shall keep the old level and say why.

Hold several trades at once (story 5):

- **E03-REQ-39 — Several at once:** WHILE trades are open or orders are waiting, the app shall let the user place another in the same backtest.
- **E03-REQ-40 — Tell them apart:** WHILE more than one trade or order is open, the app shall label each one on every chart with its direction, size and playbook.
- **E03-REQ-41 — Only the chosen trade:** WHEN the user changes, closes or cancels one trade, the app shall leave the others as they are.
- **E03-REQ-42 — Close from any chart:** WHEN the user closes a trade or cancels an order on any chart, the app shall do so without the user leaving the chart.
- **E03-REQ-46 — Replay stops at the first close:** WHEN replay moves forward past an entry's stop or a trade's target, the app shall stop at the first minute that hits one.
- **E03-REQ-47 — All trades at the same minute:** WHEN replay stops at a minute, the app shall have checked every open trade and waiting order up to that minute, and closed each one hit in it.
- **E03-REQ-48 — All come back:** WHEN the user opens a backtest, the app shall restore every open trade and waiting order as it was at the saved replay time.
- **E03-REQ-49 — Going back refused:** IF the user goes back while any trade is open or any order is waiting, THEN the app shall keep the replay time and say how many there are.
- **E03-REQ-50 — Actions on the chart:** WHEN replay has reached an entry, addition, partial close or exit, the app shall mark it on every chart.

Add to a trade and take partials (story 8):

- **E03-REQ-43 — Partly close from any chart:** WHEN the user closes part of a trade on any chart, the app shall take it from the entries they choose, oldest first unless they say otherwise, and leave each remaining stop as it is.
- **E03-REQ-44 — More than is open:** IF the user asks to partly close more than is open, THEN the app shall close nothing and say how much is open.
- **E03-REQ-45 — Add with its own stop and risk:** WHEN the user adds to an open trade on any chart, the app shall add an entry with the stop and R they give, also when it makes the trade larger than it began.
- **E03-REQ-66 — A stop closes its own entry:** WHEN price reaches an entry's stop, the app shall close what is open of that entry and keep the trade's other entries open.
- **E03-REQ-69 — New trade or averaging in:** WHILE a trade is open, WHEN the user starts an entry, the app shall have them choose between a new trade and adding to a named open trade, and show that choice in the side panel and on the confirm button until the entry is placed or cancelled.
- **E03-REQ-70 — Move one entry's stop:** WHEN the user drags the stop of one entry, the app shall move only that stop, on every chart, unless the new level is already passed by the last price shown.
- **E03-REQ-71 — Added stop on the wrong side:** IF an added entry's stop is on the wrong side of its price or already passed by the last price shown, THEN the app shall add nothing and say what to correct.
- **E03-REQ-80 — Adding beyond the target:** IF the price of an addition is at or beyond the trade's target, THEN the app shall add nothing until the user sets a new target past that price, and shall apply that target to the whole trade.

Write notes at entry and exit (story 6):

- **E03-REQ-51 (OKR-2) — Ask at entry:** WHEN an order fills, the app shall ask for that trade's entry note in a pop-up over the chart.
- **E03-REQ-52 — Stop at the fill:** WHEN replay moves forward past the price of a waiting order, the app shall stop at the minute that fills it.
- **E03-REQ-53 — Waiting orders do not ask:** WHILE an order is waiting, the app shall not ask for notes, also when it is cancelled.
- **E03-REQ-54 (OKR-2) — Ask at exit:** WHEN a trade closes completely, the app shall ask for that trade's exit note in a pop-up over the chart.
- **E03-REQ-55 — One at a time:** WHEN several notes are due in the same minute, the app shall ask for them one after another, entry before exit, and name the trade each time.
- **E03-REQ-56 — No hindsight at entry:** WHILE the app asks for an entry note, the app shall not show that trade's result.
- **E03-REQ-57 — Reminder list:** WHILE the app asks for an entry note, the app shall show the user's reminder list beside an empty box.
- **E03-REQ-58 — Change the reminder list:** WHEN the user changes the reminder list, the app shall use the new one for later trades in both Chrome profiles.
- **E03-REQ-59 — Notes are optional:** WHEN the user closes the pop-up without writing, the app shall keep the trade and leave its note empty.
- **E03-REQ-60 — Write or change later:** WHEN the user edits a trade in the trade list, the app shall let them change its entry note and exit note.
- **E03-REQ-61 — Failed save keeps the text:** IF a note cannot be saved, THEN the app shall show an error and keep the text on screen.
- **E03-REQ-62 — Earlier comments kept:** WHEN this change is first used, the app shall show each earlier trade's comment as its entry note.
- **E03-REQ-79 — Ask on an addition or one stop-out:** WHEN the user adds to a trade, or a stop closes one entry and leaves the trade open, the app shall ask for a note in a pop-up and append what is written to the trade's entry note for an addition, or its exit note for a stop-out.

## Story Coverage Matrix

| Story | Chunky Vertical Slice | Requirements Covered | Binding Invariants | OKRs Moved |
| --- | --- | --- | --- | --- |
| **S1** | Closed trades keep later prices hidden | E03-REQ-01 to E03-REQ-04, E03-REQ-63, E03-REQ-64 | INV-3, INV-7 | OKR-2 |
| **S2** | One copy of every trade | E03-REQ-05 to E03-REQ-11, E03-REQ-76 | INV-4, INV-7 | OKR-2 |
| **S3** | Results count every action | E03-REQ-12 to E03-REQ-22, E03-REQ-65, E03-REQ-67, E03-REQ-68, E03-REQ-77 | INV-1, INV-4, INV-7 | OKR-2 |
| **S4** | Draw a trade on any chart | E03-REQ-23 to E03-REQ-34, E03-REQ-72 to E03-REQ-75, E03-REQ-78 | INV-1, INV-3, INV-4, INV-7 | OKR-2 |
| **S7** | Manage a trade from any chart | E03-REQ-35 to E03-REQ-38 | INV-1, INV-3, INV-4, INV-7 | OKR-2 |
| **S5** | Hold several trades at once | E03-REQ-39 to E03-REQ-42, E03-REQ-46 to E03-REQ-50 | INV-1, INV-3, INV-4, INV-7 | OKR-2 |
| **S8** | Add to a trade and take partials | E03-REQ-43 to E03-REQ-45, E03-REQ-66, E03-REQ-69 to E03-REQ-71, E03-REQ-80 | INV-1, INV-3, INV-4, INV-7 | OKR-2 |
| **S6** | Write notes at entry and exit | E03-REQ-51 to E03-REQ-62, E03-REQ-79 | INV-3, INV-4, INV-7 | OKR-2 |

## Done when

- OKR-2: on any open chart, the user places a trade and writes its entry and exit notes without leaving the chart.
- Every trade has a playbook that the user chose; without one, the trade cannot be placed.
- An open trade shows on every chart, and its stop and target can be moved from any of them.
- Entry notes are asked for when an order fills, and exit notes when the trade closes; a waiting order asks for neither.
- A skip stops at the minute that fills an order, or hits a stop or a target.
- The user holds two open trades in one backtest, adds to one with its own stop and partly closes the other.
- A trade with several entries and exits shows as one trade that opens to list each of them.
- A trade's R and profit are the same on every screen, and they follow the R each entry risked.
- The user chooses how many R each entry risks, and the app works out its size.
- INV-3: a closed trade shows nothing from after the replay time.
- INV-4: trades, notes and screenshots appear in both Chrome profiles.

## Boundaries

- Non-goal: risk percentage per trade.
- Non-goal: a weekly bias set once for the week; the user writes it on each trade.
- Non-goal: creating tags from notes; owner: epic-notes-become-tags.
- Non-goal: orders that wait to add to a trade or close part of it.
- Non-goal: US dollars, lot values and commission in results; owner: epic-compare-what-works.
- Touch point: the required playbook on each trade comes from epic-backtests, story 5; this epic keeps it in the new trade tool.
- Touch point: the start form from epic-backtests, story 2, gains the 1R amount.
- Touch point: trade screenshots — stay, and move to the server here.

## References

- parent — {project-root}/_bmad-output/initiative-backtester-respec/initiative-backtester-respec.md, section Capabilities
- prd — {project-root}/_bmad-output/initiative-backtester-respec/prd-backtester-respec/prd-backtester-respec.md, section Epic map, E03
- architecture — {project-root}/_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md, section Invariants and decisions (AD-1, AD-3, AD-4, AD-5, AD-8, AD-9, AD-10)

## Notes

- Decision: 2026-12-26, adding at a price beyond the target asks for a new target, which applies to the whole trade (user).
- Decision: 2026-12-26, an addition or a single entry's stop-out asks for a note, which is appended to the trade's entry or exit note (user).
- Assumption: each appended part keeps the time of its action, so that going back hides it with that action. A partial close by hand asks for nothing.
- Decision: 2026-12-26, size is rounded down, and the entry records the R the rounded size really risks (user).
- Assumption: sizes go up in steps of 0.01 lots.
- Decision: 2026-12-26, the smallest size allowed is 0.01 lots (user).
- Assumption: an entry whose R and stop work out to less than 0.01 lots cannot be placed; the app says so and never raises the size or the risk by itself.
- Decision: 2026-12-26, a trade with several entries has one Max RR and Potential Max RR, each entry weighted by the R it risks (user).
- Assumption: an entry's best move for Max RR counts only while some of it is open, and for Potential Max RR until its own first stop is hit or the day the trade closed on ends. Partial closes do not reduce its weight, and today's cap of 20 applies to the trade's total.
- Assumption: this epic moves trades and screenshots to the server only, and export and import keep including them.
- Assumption: today's tag buttons stay reachable until E05 replaces them.
- Assumption: this epic calculates R, profit in points and lot sizes. E06 adds profit in US dollars and commission to the same module.
- Assumption: a backtest's 1R amount can be changed, and applies to entries placed afterwards.
- Decision: 2026-12-25, trade screenshots and the Potential Max RR figure must respect INV-3, which the user confirmed. Today both can use prices from after the replay time.
- Decision: 2026-12-26, after going back, a closed trade's exit and result stay hidden until replay reaches the exit again (user).
- Assumption: going back before a trade's entry hides the whole trade, as INV-3 implies. Playbook statistics and the Strategy Builder, which span backtests, still count it.
- Decision: 2026-12-26, the user must choose a playbook for every trade, and can change it later (user).
- Unknown: each instrument's lot size, and the conversion to US dollars where it is not priced in them. Settled before story 4 starts.
- Decision: 2026-12-26, 1R is a money amount set for each backtest, and lot sizes are worked out from it (user).
- Decision: 2026-12-26, the user chooses how many R each entry risks, for example 0.7R and then 0.3R with its own stop, and the trade's result is the sum in R (user).
- Decision: 2026-12-26, the user picks which entries a partial close comes out of, oldest first unless they say otherwise (user).
- Assumption: a trade has one target, which closes every entry still open.
- Decision: 2026-12-26, an added entry can have its own stop, part of a trade can be closed, starting a new trade and averaging in are clearly told apart, and trades show as totals that open to every entry and exit (user).
- Open question: when price jumps past a stop, for example over a weekend, should the trade close at the first price after the jump? Today it closes at the stop, which makes the loss look smaller. The stories keep today's rule.
- Decision: 2026-12-26, the two largest stories are split, giving eight (user).
- Assumption: eight stories in one ordered lane, because they change the same store and chart code. Story 1 needs nothing else here and can be built first or on its own.
- Assumption: a skip also stops when an order fills, so that the entry note is written before later prices are seen.
- Assumption: a new screenshot ends at the exit, and no longer shows what happened after the trade.
- Assumption: earlier trades are converted and kept, and their R is recalculated.
