---
title: "Trades show as diamonds at their entry and exit prices"
ticket: "story-trade-diamonds-at-fill-prices"
status: built
interactive: true
review: "medium"
review_model: "opus"
baseline_revision: "af84633"
---

## Verification & AC Proof

Checks after the last edit: `npm test` 765 passed, `npx tsc -b` clean, `npm run lint` 11 problems (13 known before).
The live check used a scratch data folder and generated prices. It ran before the label-order fix.

| ID | Implementation | Executed test | Observed result |
| --- | --- | --- | --- |
| REQ-01 | `src/utils/tradeDiamonds.ts:63` | `tradeDiamonds.test.ts`, live | Diamonds level with the fill prices |
| REQ-02 | `src/utils/tradeMarkers.ts:37` | `tradeMarkers.test.ts`, live | Buys green, long and short |
| REQ-03 | `src/utils/tradeMarkers.ts:37` | `tradeMarkers.test.ts`, live | Sells red, long and short |
| REQ-04 | `src/components/Chart/ChartContainer.tsx:1496` | live | No trade arrows |
| REQ-05 | `src/components/Chart/ChartContainer.tsx:866` | live, two panes | Diamonds in both panes. Two different timeframes: NOT VERIFIED live |
| REQ-06 | `src/utils/tradeDiamonds.ts:25` | `tradeDiamonds.test.ts`, live | Same label text, below buys and above sells |
| REQ-07 | `src/utils/tradeScreenshot.ts:141` | `tradeScreenshot.test.ts`, live | Screenshot shows all four fills |
| REQ-08 | `src/utils/tradeMarkers.ts:24` | `tradeMarkers.test.ts` | Nothing before replay reaches it |
| REQ-09 | `src/utils/tradeDiamonds.ts:71` | `tradeDiamonds.test.ts` | Nothing before the first candle |
| Saved data, lines, "Today" | not edited | full suite | Unchanged |

Ruling: screenshots use the same labels as the chart - one rule for both - a label change if "Entry" and "Exit" are wanted.
Ruling: a label at either side of the pane moves in far enough to be read - the latest fill sits at the right edge - a label off centre from its diamond.

## Review

Medium, one Opus reviewer. Two findings, both fixed: labels of one candle could stack in the wrong order, and screenshots had no automated test for their diamonds.
NOT VERIFIED: in a very short pane, labels on the lowest or highest candle could be cut off.
