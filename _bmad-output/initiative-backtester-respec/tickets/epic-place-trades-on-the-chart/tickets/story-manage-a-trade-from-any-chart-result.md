---
title: "Manage a trade from any chart"
ticket: 7
status: built
interactive: false
review: "none"
baseline_revision: "a93d02ae2b46a21bb64ee6818782905fb74cca12"
---

# Result

The open trade and a waiting order show on every chart. Their stop and target, and a waiting order's entry, drag from any chart and change on release. Commit 5cf3274.

## Verification & AC Proof

From `backtester/`: `npm test` (678 passed), `npx tsc -b` (clean), `npm run lint` (11 problems, all from before; one fewer than the baseline).

Live: synthetic gold served by Playwright, a scratch `DATA_DIR`, ports 5197 and 8897, three panes (15m, 1h, 1m). The servers were stopped afterwards.

Tests: D = `backtester/src/store/draft.test.tsx` (stand-in charts), L = `backtester/src/utils/tradeLevels.test.ts`, A = `backtester/src/store/tradeActions.test.tsx`.

| ID | Implementation | Executed test | Observed result |
| --- | --- | --- | --- |
| E03-REQ-35 | `components/Chart/ChartContainer.tsx:1406` (lines), `components/Chart/TradeHandles.tsx` | D "shows a waiting order's three levels" | Live: lines on all three panes before and after the fill. Levels outside the candles' range: see Review fixes |
| E03-REQ-36 | `TradeHandles.tsx`, `store/useStore.ts:944`, `utils/tradeCalculations.ts:139` | D "moves the stop, target and waiting entry from different charts" | Live: stop, target and entry dragged on different panes; the same after a reload |
| E03-REQ-37 | `levelPreview` in the store | D "keeps the trade open, at its old stop"; A "checks and stores the old stop", "fills an order with the old stop" | Live: stop held past the price with auto-play running; the trade stayed open and the release was refused |
| E03-REQ-38 | `utils/tradeLevels.ts:24` | D "refuses an open trade's stop or target", "from the side panel", "refuses a waiting order's level"; L | Live: both reasons shown (stop past price, entry below stop) |
| E03-REQ-73 | `store/useStore.ts:944` | D "halves a waiting order's size" | Live: size followed each stop and entry move |
| INV-1 | `entryMoved` carries the market time in UTC seconds | L "shows a cancelled order's entry" | Passed |
| INV-3 | `utils/tradeAsOf.ts` rewinds a moved entry; the check uses the last ended minute | L; D "past the last price" | Passed |
| INV-4 | saved through `saveBacktest` | D reload | Passed |
| INV-7 | | full suite | Passed. Live console: only 404s for price files the script does not serve |
| OKR-2 | not measured | | NOT VERIFIED (ask the user) |

The order of checks in a minute and the one-open-trade rule are unchanged.

## Review fixes

`npm test` (683 passed), `npx tsc -b` (clean), `npm run lint` (11 known problems). Live: synthetic gold, a scratch `DATA_DIR`, ports 5197 and 8897, three panes.

- Each chart's price scale now widens to hold the entry, stop and target of the open trade, waiting order and draft (`utils/levelRange.ts`). It goes by the saved levels and holds still while one is dragged; later prices and closed trades are not counted. Live: far levels seen on all panes, unmoved levels stayed put during draft and order drags, and a scale set by hand was left as it was.
- With a drawing tool on, the trade's grab strips are not drawn, so they take no pointer.
- The side panel no longer sends the old level again when a box is left after Enter.
- A right click no longer leaves a grab strip highlighted.

## Rulings

- Ruling: a stop or target equal to the last price (as the instrument quotes it) is not past it, so it is accepted.
- Ruling: a waiting entry moved onto the last price keeps waiting; it fills when a later minute reaches it.
- Ruling: moving a waiting entry works out its entry zone tags again, at the placing time, with the boxes there are now.
- Ruling: an entry released after its order filled is refused ("The order has already filled.").
- Ruling: the side panel's stop and target boxes follow the same refusals, and go back to the old value.
- Ruling: the trade markers (entry and exit arrows) still show on the primary chart only; E03-REQ-50 (story 5) covers them.

## Interfaces for later stories

- `utils/tradeLevels.ts`: `TradeLevels`, `changedLevels`, `levelMoveProblem(trade, changes, lastPrice, symbol)`.
- New action `entryMoved` (`price`, and `size`, `risk` when resized), for waiting orders only. `moveLevels` takes `entryPrice`.
- `adjustActiveTradeLevels(levels)` and `levelPreview` still act on `activeTrade`; story 5 needs a trade `uid` in both and in `TradeHandles`.
- `components/Chart/levelDrag.ts`: `useSpot(refs, prices)`, `dragPrice`, shared by `DraftBox` and `TradeHandles`.
- Tests: `FakeChart` in `src/test/chart.tsx` draws both.
