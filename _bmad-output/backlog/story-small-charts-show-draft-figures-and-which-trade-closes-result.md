---
title: "Small charts show a draft's figures and which trade you are closing"
ticket: "story-small-charts-show-draft-figures-and-which-trade-closes"
status: built
interactive: true
review: "medium"
review_model: "opus"
baseline_revision: "959ef1fb65c1fb4d8608a372e6f92d26fe009d79"
---

## Verification & AC Proof

The live checks used made-up GOLD_DUKA prices and a scratch `DATA_DIR`, with three charts dragged to 270 by 180 px.

| ID | Implementation | Executed Test / Command | Observed Result |
| --- | --- | --- | --- |
| REQ-01 | `backtester/src/components/Chart/DraftBox.tsx` (`shortFigures`) | `DraftBox.test.tsx`; live app | Size, risk, target, R and R:R show on the chart with the controls and on a chart without them, at 270 by 180 px and just under the full-controls width. |
| REQ-02 | same | live app, mouse drags | Target, entry and stop each changed by a drag on the smallest chart. |
| REQ-03 | `backtester/src/components/Chart/TradeLabels.tsx` (`twoRows`, `closingShown`) | `TradeLabels.test.tsx`; live app | Number and direction show above the exit price box. |
| REQ-04 | same | `TradeLabels.test.tsx`; live app | The box, "Confirm" and "Back" are inside the chart. |
| Invariant: wider charts and how a trade is placed or closed | both | `npm test` (874 pass), `npx tsc -b` (clean), `npm run lint` (11 problems, as before) | See the rulings. |

Ruling: on a chart under 340 px high, the full controls show the figures above the choice of trade - the choice pushed them out of view on a wide, short chart - only the order of two lines changes.

Ruling: on a narrow chart the order buttons no longer say "(new trade)"; the heading says "New LONG" or "New SHORT" - the two-line buttons pushed "Cancel" and "More" out of view - the words are further from the button.

Ruling: on a narrow chart the "Add to" button is one line and cut off, with the full name as its tooltip - the same reason.

## Known limits

- While a draft is open on a small chart, its figures cover part of the trade labels' names. A label that is asking for an exit price stands above them.
- On a small daily chart with a tight stop, the entry's grab strip lies over most of the stop's. The stop drags only from its outer few pixels. This was so before this change.
- The check that a small chart's layout holds was made in Chromium, not in the user's Chrome.

## Review

Medium, one fresh Opus reviewer. Three findings, all confirmed and fixed: "Cancel" and "More" could scroll out of view with a trade open; the taller "Controls here" panel could cover the label being closed; a test used a placement step that does not exist. No findings rejected.
