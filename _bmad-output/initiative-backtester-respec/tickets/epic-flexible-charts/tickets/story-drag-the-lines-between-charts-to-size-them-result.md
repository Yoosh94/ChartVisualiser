---
title: "Drag the lines between charts to size them"
ticket: 1
status: built
interactive: false
review: "none"
baseline_revision: "8f1a9f08b5a5173e39724b7d2af5744944551c38"
---

## What changed

- The lines between charts can be dragged (`backtester/src/components/Chart/SplitPair.tsx`). The limits are in `backtester/src/utils/chartSizes.ts`.
- The dragged shares are in `splitView.sizes`, keyed `2`, `3-left` and `3-right` (`columns`, `rows`). Story 2 can save `splitView` as it is.
- Drawing handles, box overlays and the measure readout follow a change of height or price scale, not only a scroll.
- On a chart whose plot is under 362 px wide, the draft controls fold to Buy now, Place order, Cancel and More, left of the box. More unfolds them over the chart and Less folds them. A refused confirm unfolds them.
- On a chart whose plot is under 260 px wide, the trade label buttons are `+`, `−` and `×`. On every chart, a label that is not asking for an exit price leaves a strip at the right clear to drag a level.
- Fixed a fault from before this story: the measure lines were cut off 150 px below the top of a chart.

## Rulings

- Smallest chart: 270 by 180 px, confirmed in the running app. Cost if wrong: change `SMALLEST_CHART`.
- With too little room for two smallest charts along one direction, the two show at half each, and a drag in that direction changes nothing. Cost if wrong: small change in `chartSizes.ts`.
- Each of the three layouts keeps its own column and row share.

## Verification & AC Proof

Checks after the last edit: `npm test` 60 files, 792 tests pass. `npx tsc -b` passes. `npm run lint` shows the same 11 problems as at the baseline.

Live checks: Playwright, Chromium, scratch `DATA_DIR`, ports 18787 and 15173, generated GOLD and EURUSD prices (removed afterwards). No page or console errors.

| ID | Implementation | Test or command | Observed |
| --- | --- | --- | --- |
| E04-REQ-01 | SplitPair.tsx, App.tsx | Live, two charts, 1600 px window | Widths 636/636 to 336/936 to 836/436 |
| E04-REQ-02 | SplitPair.tsx | Live, three charts, stack on left then right | Left heights 494/380 after a drag; right 437/437 to 537/337 |
| E04-REQ-03 | chartSizes.ts | chartSizes.test.ts; live, drags far past both ends | Stops at 270 wide and 180 high; all charts visible. The right-hand stack was not taken to its ends (same code) |
| E04-REQ-04 | SplitPair.tsx | chartSizes.test.ts; live, window 1600x950 to 1400x800, side panel widened | Column share 0.626 and row share 0.385 to 0.386 held. The trade list lies over the charts and does not resize them |
| E04-REQ-10 | chartSizes.ts | chartSizes.test.ts; live, 1600x420 and 800x400, then 1600x950 | All three visible at halves (184 wide, 162 to 172 high); shares returned |
| E04-REQ-05 | useStore.ts `setChartShare` | chartLayout.test.ts "returns to the sizes of each layout" ; live 3, 1, 3 | Sizes returned |
| E04-REQ-06 | levelDrag.ts `useViewChanges` | Live: box, line, fib, measure, open trade, draft; height only, width only, height again | By eye in screenshots: shapes and handles stayed together without a pan. Not measured by number |
| E04-REQ-07 | DraftBox.tsx, TradeLabels.tsx | Live, 270x180 daily chart, gold and EURUSD | Draft drawn and confirmed; target and stop dragged and saved on the server; added to; partly closed; closed. Box, line and fib were drawn on a larger chart, not on the smallest; a measure was |
| E04-REQ-11 | DraftBox.tsx | Live, draft on the 270x180 chart | Target, stop and entry each moved by drag |
| E04-REQ-12 | TradeLabels.tsx | Live, two trades, gold and EURUSD, 270x180 | Labels read `1 · LONG 0.4…` and `2 · LONG 0.4…`, matching the numbers on the price lines. The playbook name is cut off |
| INV-2 | unchanged | Live, zone set to JST, then resized | Replay time and axes in JST |
| INV-3 | unchanged | Live, three 1m steps with a small daily chart | Countdowns of the 1h and daily charts matched the replay time (19:01 to 19:03) |
| INV-7 | - | Full test run; single chart and side panel live | Single chart 996x878 as before |
| Automated test of the folded controls | DraftBox.tsx | draft.test.tsx "folds its controls" | Pass |

## Not verified

- A real mouse and a real Chrome window; all live checks were headless Chromium.
- The exit price box was widened from 76 to 86 px after the last trade run.
- How the chart pans and zooms was not tested; that code did not change.

## Seen, not changed

- On a chart 270 px wide, the instrument and countdown text in the top left wraps to two lines and lies over the session names.

## Review fixes

Two review findings:

- On the smallest chart, a refused confirm unfolded the controls with the reason scrolled out of view. On a narrow chart the reason now shows under the header, and the controls scroll back to the top on a refusal.
- On a chart a little wider than the narrow limit, a long label could fill the plot and leave no place to take hold of a level. The clear strip now stays at every width.

Checks: `npm test` 60 files, 792 tests pass (assertions added to `draft.test.tsx` "folds its controls" and `severalTrades.test.tsx` "leaves a long label inside the pane"). `npx tsc -b` passes.

Live checks: Playwright, headless Chromium, scratch `DATA_DIR`, ports 18791 and 15191, generated gold prices (removed afterwards). No page or console errors.

| Check | Observed |
| --- | --- |
| Refused confirm, 270x180 chart, no playbooks and none chosen | Reason fully visible without scrolling; also after scrolling down and pressing Place order |
| Long label and pending order, plot 200, 262, 272 and 298 px wide | 30 px clear right of the label at each; the entry line is what is under the pointer there. Dragged by it at 262 px, the entry moved |
| Box, line and fib on a 270x180 chart (not verified before) | All three drawn and saved |
| Handle positions after dragging only the line between stacked charts (not measured before) | Chart heights 180 to 694 px: trade and draft strips, line and fib middle handles, and box top and bottom within 0.03 px of `priceToCoordinate` |
