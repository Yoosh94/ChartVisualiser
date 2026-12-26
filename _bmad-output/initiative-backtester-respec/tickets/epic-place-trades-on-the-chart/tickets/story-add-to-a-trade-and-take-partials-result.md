---
title: "Add to a trade and take partials"
ticket: 8
status: built
interactive: false
review: "none"
baseline_revision: "6d7f67e1e785506de71bdc120a79ac6a1237ec6d"
---

# Result

An open trade is added to with its own stop and R, partly closed from chosen entries, and each entry's stop closes only that entry. All of it works from any chart.

## Verification & AC Proof

From `backtester/`: `npm test` (723 passed), `npx tsc -b` (clean), `npm run lint` (11 problems, all from before).

Live: synthetic gold served by Playwright, a scratch `DATA_DIR`, ports 5211 and 8911, three panes (15m, 1h, 1m) at 1600x900 and 1100x700. Console errors: only 404s for price files the script does not serve. The servers were stopped afterwards.

Tests: A = `backtester/src/store/addAndPartials.test.tsx` (stand-in charts), U = `backtester/src/utils/tradeEntries.test.ts`, D = `backtester/src/store/draft.test.tsx`.

| ID | Implementation | Executed test | Observed result |
| --- | --- | --- | --- |
| E03-REQ-43 | `components/Trade/PartialForm.tsx`, `utils/tradeCalculations.ts` (`createPartialExit`), `components/Chart/TradeLabels.tsx` | A "takes the oldest first, or from the entries chosen on a chart" | Live: 0.4 taken from the second entry from a pane's label |
| E03-REQ-44 | `utils/tradeEntries.ts` (`partialProblem`) | A "closes nothing when asked for more than is open" | Live: "Nothing was closed. 2.00 lots is open." |
| E03-REQ-45 | `store/useStore.ts` (`confirmPlacement`), `createReentry` | A "adds with its own stop and R" | Live: added from a label with stop 95 |
| E03-REQ-46 | `utils/tradeStep.ts` | A "closes only the entry whose stop price reaches, and stops replay there" | Live: replay stepped one minute at a time until the second entry's stop closed it. A skip past it was tested in A only |
| E03-REQ-66 | `closeHits` | A, U "closes its entry and leaves the others" | Live: the first entry stayed open at stop 90 |
| E03-REQ-69 | `components/Trade/EntryChoice.tsx`, `DraftBox.tsx`, `TradePanel.tsx` | A "asks whether L starts a new trade or adds to the open one" | Live: both choices shown after pressing L |
| E03-REQ-70 | `moveEntryStop`, `TradeHandles.tsx` | A "moves only that stop, from another chart", "keeps the old stop" | Live: second stop dragged, the same after a reload. The refusal was NOT VERIFIED live |
| E03-REQ-71 | `additionProblem` | A "refuses a stop on the wrong side, or already passed" | NOT VERIFIED live |
| E03-REQ-72 | `confirmPlacement`, `checkDraft` | A "sizes the entry from the R chosen" | NOT VERIFIED live (a size was typed) |
| E03-REQ-78 | `partialProblem`, `sizeProblem` | D "closes or adds no less than 0.01 lots either", U | NOT VERIFIED live |
| E03-REQ-80 | `additionProblem`, `createReentry` | A "wants a new target to add beyond it (long, short)" | Live: the long refusal was shown. Adding with the new target and the short were tested in A only |
| INV-1 | action times are market times in UTC seconds | full suite | Passed |
| INV-3 | `utils/tradeAsOf.ts` unchanged; it derives stops from the actions reached | U "leaves what a trade saved before kept" | Passed |
| INV-4 | saved through `saveBacktest` | A reload | Passed |
| INV-7 | `TRADE_FORMAT` 3, `STORE_VERSION` 8 | full suite | Passed |

## Review fixes

Four findings from review, each with a test that failed first.

- Potential Max RR scans an addition, and an order that filled as it was placed, from the minute after. Its own minute's prices came before it. An order that filled later still counts its minute. A trade converted from before lists of actions cannot tell the two apart, so it is scanned from the minute after too.
- When one minute reaches several stops, they exit as price reaches them (long: highest first; short: lowest first), so the trade's exit is the last.
- The dragged stop of an entry that closes mid-drag is no longer drawn on another entry's stop.
- A partial close whose ticked entries have all closed is refused and the ticks cleared, instead of taking the oldest.

After these: `npm test` (728 passed), `npx tsc -b` (clean), `npm run lint` (the same 11 problems). Not checked live. In `tradeResults.test.ts`, one Potential Max RR candle moved to the minute after the addition.

## Rulings

- Ruling: the choice is asked only when a filled trade of the same direction is open. A long cannot add to a short, and a waiting order cannot be added to.
- Ruling: neither choice is preselected. Confirming without one is refused.
- Ruling: an addition is made at once at the draft's entry. That entry follows the last price until another is typed or dragged.
- Ruling: an addition takes the trade's playbook and tags; the comment box is kept as the entry's comment.
- Ruling: the draft's target in an addition is the trade's. A changed one applies to the whole trade.
- Ruling: a partial close from ticked entries takes the oldest of them first and records one exit for each.
- Ruling: the 25 to 75 % buttons of a partial close are of the open size, not of the first entry's.
- Ruling: with several entries open, `trade.stopLoss` is the oldest open entry's stop.
- Ruling: if one minute reaches some stops and the target, the stopped entries close at their stops and the rest at the target.
- Ruling: `TRADE_FORMAT` went to 3 and `STORE_VERSION` to 8, so that a page from before cannot save a trade with stops of its own. Restart `npm start` after this change.

## Known limits

- The stop column in "Entries and exits" shows each entry's stop when it filled, not after a move. The side panel shows the current ones.
- Exit zone tags are not added when a stop closes one entry only.

## Interfaces for later stories

- `utils/tradeStep.ts`: `gaveUp(before, after)` says that something closed; `passMinutes` stops there. A stop-out that leaves the trade open is `stoppedOut` in `moveForward` (`store/useStore.ts`), which also sets `replayNotice`.
- An addition is the `addTo` branch of `confirmPlacement`; it appends an `added` action with `own: true`, and `comment` when typed.
- Exits from a stop or a partial close are `partlyClosed` actions, with `entry` when they name one.
- `partsOf(trade)` entries have `liveStop`. `utils/tradeEntries.ts`: `openEntries`, `stopLevels`, `addCandidates`, `additionProblem`, `partialProblem`.
- `useStore`: `chooseAddTo`, `startAddition(uid, chartId)`, `partialExitTrade(..., uid, entries)`, `adjustActiveTradeLevels(levels, uid, entry)`. `reenterTrade` is gone.
