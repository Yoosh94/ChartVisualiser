---
title: "Draw a trade on any chart"
ticket: 4
status: built
interactive: false
review: "none"
baseline_revision: "5107d3a81f116b648273d9b7350b8dbd0171b71a"
---

# Result

A click draws a draft (entry, stop, target) on every open chart. It is dragged and confirmed beside its box. The side panel has lost its placement steps and keeps the comment box and tag buttons while a draft is up.

## Assumption: lot sizes (not confirmed by the user)

The user was asked and has not answered. One table, `CONTRACTS` in `backtester/src/utils/lots.ts`:

| Instrument | 1 lot | Priced in |
| --- | --- | --- |
| Currency pairs | 100,000 of the base currency | the second currency |
| Gold | 100 oz | USD |
| Silver | 5,000 oz | USD |
| Oil | 1,000 barrels | USD |
| SPX500, NAS100, DOW30 | 1 per point | USD |
| JP225, GER40, UK100 | 1 per point | JPY, EUR, GBP |
| Anything else (shares) | 1 unit | USD |

Other currencies are converted with the last one-minute close of USD/XXX or XXX/USD that had ended by the replay time, at most 7 days old. Without one, the draft says there is no rate and cannot be placed.

## Verification & AC Proof

Commands, from `backtester/`: `npm test` (665 passed, after the review fixes), `npx tsc -b` (clean), `npm run lint` (12 problems, all from before; one fewer than the baseline).

Live: synthetic gold served by Playwright, a scratch `DATA_DIR`, ports 5193 and 8893. Three panes (15m, 1h, 1m) and two panes (daily, 1m).

Tests: D = `src/store/draft.test.tsx` (stand-in charts, `src/test/chart.tsx`), L = `src/utils/lots.test.ts`, T = `src/utils/tradeDraft.test.ts`.

| ID | Implementation | Test | Live |
| --- | --- | --- | --- |
| E03-REQ-23 | components/Chart/DraftBox.tsx, ChartContainer click | D "is drawn on all of them"; T | L and S on each of three panes: a box on all three |
| E03-REQ-24, 25 | DraftBox drag; `shiftLevels` | D "moves one level"; T | Stop, target and body dragged on different panes, the daily one too |
| E03-REQ-26 | `draftFigures` | D "shows its figures"; T | Figures beside each box |
| E03-REQ-27 | the Entry, Stop, Target, R and Size boxes | D "uses typed prices" | R typed |
| E03-REQ-28 | `confirmPlacement` | D "needs a playbook" | Placed from the smallest pane with the panel closed |
| E03-REQ-29, 30 | `checkDraft` | D "confirming"; tradePlaybooks; T | 29 seen |
| E03-REQ-31 | `cancelPlacement` | D "cancelled from all of them" | Esc on six drafts |
| E03-REQ-32, 33, 34 | `confirmPlacement` | D "uses typed prices", "fills an order at the last price" | "Sell now" filled; "Place order" waited |
| E03-REQ-72, 73 | `sizeEntry`, `placeTrade`, `fillOrder`, `moveLevels` | D "size and R"; L | 0.7R placed as 0.14 lots, recorded 0.6972R |
| E03-REQ-74, 75 | BacktestList form, side panel field, box beside the draft | D "what 1R is worth" | 1R given at start and used from a fresh browser |
| E03-REQ-78 | `sizeProblem` | D "places nothing under 0.01 lots", "closes or adds"; L | NOT VERIFIED |
| INV-3 | the box holds levels only; `usdPerQuoteAt` | L, D (yen rate) | Seen |
| INV-7 | comment and tags kept in the draft | D "needs a playbook" | Comment and tag saved |
| OKR-2 | not measured | | NOT VERIFIED (ask the user) |

The L, S and Esc keys, default R:R, drawing tools, order of checks and one-open-trade rule are unchanged. A second trade is now refused when L or S is pressed with one open.

## Rulings

- Ruling: the controls show on one chart (the one last clicked or dragged on); the others show the figures, and clicking them moves the controls there - a card on every pane covers the small ones.
- Ruling: "Buy now"/"Sell now" is always the first button and fills at the last price shown; "Place order" has its own place beside it, hidden when the entry is that price. "At the last price" means equal to the last close once both are rounded as the instrument quotes them.
- Ruling: the side panel keeps "Market Long/Short" (a draft at the last price, stop 0.1% away) and "Long"/"Short" (then click).
- Ruling: a waiting order keeps the R chosen and the 1R amount it was placed with; moving its stop resizes it from those. A move that would take it under 0.01 lots, or has no rate, is refused.
- Ruling: a typed size sets the R that later stop moves keep to.
- Ruling: the recorded R uses the rate at placing time, also when the order fills later.
- Ruling: a waiting order whose stop is moved past its entry keeps its size (no distance to size by). Story 7 refuses such a move.
- Ruling: a typed size that is not a step of 0.01 is refused, not rounded. Closing everything open is always allowed.
- Ruling: entry zone tags are those of the boxes at the placing time, not at the clicked candle.
- Ruling: additions still take typed lots, with R in proportion (the story's assumption until story 8).

## Known limits

- Profit in points now counts lots (0.14 lots over 10 points is 1.4 pts), as E03-REQ-15 says. Earlier trades have size 1, so point totals across old and new trades do not compare. R is not affected.
- A level outside a chart's visible prices cannot be dragged on that chart.
- The box sits at the right edge of the pane and can cover the newest candles (see-through).

## Review fixes (after 139ad12)

- The rate pair's file for the replay year is loaded even while last year's close is still fresh, so a size early in January uses the new year's rate. Last year's file is loaded only if there is still no rate.
- "Buy now"/"Sell now" places at market, so a minute passing while the rate loads no longer leaves a pending order. It no longer changes place with "Place order".
- A market draft fills at once when the price file has more decimals than the instrument quotes (`atLastPrice`, `src/utils/tradeDraft.ts`).
- Drafts asking for the same rate file at once share one load.

## Interfaces for later stories

- `src/utils/lots.ts`: `contractOf`, `sizeEntry` (size and R from 1R, stop distance and rate), `sizeProblem`, `roundDownLots`.
- `useStore`: `placement` (`step` idle, entry or draft), `startPlacement`, `placeDraft`, `updateDraft`, `confirmPlacement({ atMarket })`, `setRiskAmount`, `ensureRate`; `moneyOf(state)` gives contract, rate and 1R. Await `ensureRate` before sizing.
- `Backtest.riskAmount` (USD). A trade's `placed` action has `risk`, `chosenRisk`, `riskAmount`; a resizing `stopMoved` has `size` and `risk`. `moveLevels(..., resize)` applies a new size.
- `components/Chart/DraftBox.tsx` is drawn by every chart; `showTradeOverlay` still gates the open trade's lines and handles (story 7).
- Tests: `placeTrade` and `drawTrade` in `src/test/trades.ts`.
