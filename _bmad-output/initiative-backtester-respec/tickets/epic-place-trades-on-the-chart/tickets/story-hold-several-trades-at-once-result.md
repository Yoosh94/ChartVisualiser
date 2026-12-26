---
title: "Hold several trades at once"
ticket: 5
status: built
interactive: false
review: "none"
baseline_revision: "5b66e832db64f057f4a969e7725b0fea69e952a8"
---

# Result

A backtest holds several open trades and waiting orders. Each has a label on every chart, with Close or Cancel. Replay checks them all minute by minute and stops at the first close. The side panel shows the chosen one and lists the others.

## Verification & AC Proof

From `backtester/`: `npm test` (698 passed), `npx tsc -b` (clean), `npm run lint` (11 problems, all from before).

Live: synthetic gold served by Playwright, a scratch `DATA_DIR`, ports 5205 and 8905, three panes (15m, 1h, 1m). No console errors other than 404s for price files the script does not serve. The servers were stopped afterwards.

Tests: S = `backtester/src/store/severalTrades.test.tsx` (stand-in charts), M = `backtester/src/utils/tradeMarkers.test.ts`, O = `backtester/src/utils/openTrades.test.ts`.

| ID | Implementation | Executed test | Observed result |
| --- | --- | --- | --- |
| E03-REQ-39 | `store/useStore.ts:863` | S "keeps a long, a short and a waiting order" | Live: two longs, a short and an order held together |
| E03-REQ-40 | `components/Chart/TradeLabels.tsx`, `utils/openTrades.ts` (`tradeLabel`, `stackTops`), `components/Chart/ChartContainer.tsx:1417` | S "labels each on every chart"; O | Live: four labels on each of three panes, none overlapping |
| E03-REQ-41 | `store/useStore.ts` actions take a `uid` | S "changes, partly closes and cancels only the one asked for" | Live: a stop moved from the left pane and another from the right; the others unchanged |
| E03-REQ-42 | `TradeLabels.tsx` | S "closes from one chart and cancels from another" | Live: panel closed, one closed from the left pane at a typed price, an order cancelled from the lower right pane |
| E03-REQ-46 | `utils/tradeStep.ts`, `store/useStore.ts:1978` | S "stops at the first minute that closes one" | Live: stopped at the target's minute with the short open, then at its stop |
| E03-REQ-47 | `utils/tradeStep.ts` | S "ends every trade the same way" (one skip, single steps, auto-play) | Live: the waiting order had filled when replay stopped |
| E03-REQ-48 | `store/useStore.ts:1671` | S "brings them all back in the other profile" | Live: after the first stop, a second browser context showed the two open trades |
| E03-REQ-49 | `store/useStore.ts:1815` | S "refuses to go back" | Live: "Close or cancel all 3 open trades and waiting orders before going back." |
| E03-REQ-50 | `utils/tradeMarkers.ts`, `ChartContainer.tsx` (markers effect) | M | Live, before the review fixes: arrows on all three panes. Arrows of earlier days NOT VERIFIED live. Going back between actions was NOT VERIFIED live |
| INV-1 | no change to saved times | full suite | Passed |
| INV-3 | markers go through `tradeAsOf` and the replay time | M | Passed |
| INV-4 | saved through `saveBacktest`, all changed trades in one call | S | Live: the second context read the same trades |
| INV-7 | saved form unchanged | S reload, `store/backtests.test.tsx` | Passed. No test reads a file written by the story 7 build |
| OKR-2 | not measured | | NOT VERIFIED (ask the user) |

## Rulings

- Ruling: `activeTrade` is now the chosen open trade, the one the side panel shows. A new trade is chosen; so is one whose label or handle is pressed. When it closes, the last one placed takes its place.
- Ruling: with more than one open, labels, the panel list and the price lines carry a number (order of placing), so that two alike can be told apart. The numbers move up when one closes.
- Ruling: a label shows with one trade open too, so that it can be closed from a chart.
- Ruling: Close on a label asks for the price there. It follows the last price until one is typed. Cancel acts at once, as in the panel.
- Ruling: markers cover every trade of the open backtest, on every chart, from each chart's first candle. "Today" stays on the primary chart only.
- Ruling: while a click to place a trade is awaited, or a drawing tool is on, labels and handles let the pointer through.
- Ruling: the AI analysis context names every open trade and order.

## Review fixes

Checked by `npm test` (703 passed), `npx tsc -b` (clean) and `npm run lint` (the same 11 problems). Not checked live.

- Arrows of earlier days' trades no longer vanish from longer charts; those before a chart's first candle are left out (M). `currentDayTrades` is no longer read by the charts.
- A level typed in the side panel is saved when another trade is chosen from a chart (S).
- A long label stays inside a narrow chart: its text is cut with an ellipsis, its buttons are not (S, styles only).
- The notice for several closes has one line for each (`components/App.test.tsx`).

## Known limits

- With many trades on a short pane, the labels run past its bottom.
- Labels cover the left part of the price lines and candles under them.

## Interfaces for later stories

- `utils/openTrades.ts`: `openTrades`, `chosenTrade`, `justClosed`, `tradeLabel`, `stackTops`.
- `useStore`: `chooseTrade(uid)`. `adjustActiveTradeLevels(levels, uid?)`, `previewTradeLevels(levels, uid?)`, `manualCloseTrade(price, time, uid?)`, `partialExitTrade(price, time, size, comment?, uid?)` and `reenterTrade(price, time, size, comment?, uid?)` act on the chosen trade without a `uid`. `levelPreview` carries the `uid`.
- `passMinutes(trades, candles, from, to)` returns `{ trades, end }`. It stops at a close only; story 6 must add the stop at a fill (E03-REQ-52).
- `components/Chart/TradeLabels.tsx` is where story 8 adds partial close and add.
