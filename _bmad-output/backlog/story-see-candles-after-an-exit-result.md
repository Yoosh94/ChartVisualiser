---
title: "Look at the next candles from the exit note pop-up"
ticket: "story-see-candles-after-an-exit"
status: built
interactive: false
review: "medium"
review_model: "opus"
baseline_revision: "90e17428714f2c38bd4faddb5083bed866cc2a7c"
---

## Verification & AC Proof

Source paths are under `backtester/src`. T = `store/lookAhead.test.tsx`, U = `utils/lookAhead.test.ts`. `npm test`: 922 pass; `npx tsc -b` clean; lint unchanged. Live checks used made-up GOLD_DUKA prices and a scratch data folder.

| REQ | Implementation | Test or check | Observed |
|---|---|---|---|
| 01 Button | components/Trade/NotePopup.tsx:246; utils/lookAhead.ts canLookFrom | T: stop-out, close by hand, part stopped out, entry | On exit and stop-out, not on entry. PASS |
| 02 Reveal | lookAhead.ts lookEnd; store/useStore.ts:1002 | T, U; live | Seen at 10:18, first click to 11:45 (15m finished + 5). PASS |
| 03 More | same | T, U; live | Second click to 13:00, third to 14:15. PASS |
| 04 Levels | components/Chart/ChartContainer.tsx:1519, :1555; lookLevels | U; live | Entry, SL, TP on every chart, also with price scales set by hand. PASS |
| 05 Clearly a look | ChartContainer.tsx:816, :1406 | live | "Replay 10:18" line; later candles and volume faded grey. PASS |
| 06 Note kept | NotePopup.tsx | T; live desktop and phone | Text kept across looks and saved. PASS |
| 07 Out of the way | NotePopup.tsx:190-201; Phone/phone.css:32-38 | live | Desktop: bottom left. Phone portrait: under the candles; landscape: over the controls. Draggable. PASS |
| 08 Several charts | ChartContainer.tsx:725 | T; live 5m + 1h | Both end at 2742.42. PASS |
| 09 Hidden again | lookAhead.ts lookUntilOf | T: save, Close, Escape, delete, backtest closed, queue; live | Lines and candles gone, hand-set view and price scale restored. PASS |
| 10 Nothing changes | look is store-only state | T: trades, visibleCandles, server docs unchanged; live | replayTime stays; Next goes 10:18 to 10:19. Screenshots not asserted by a test. PASS |
| 11 No more prices | lookAhead.ts hasLaterPrices; NotePopup.tsx:162 | T, U | Disabled. PASS |
| 12 Phone | NotePopup.tsx, phone.css; ChartContainer.tsx:60, :1437 (zoom) | live on main's phone layout, touch + isMobile, 390x844 and 844x390, with a faked short visual viewport | Button, note, candles usable; all pop-up controls hit-testable; note saved by tap. PASS in Chromium emulation; NOT VERIFIED on a real iPhone or with a real keyboard. |

## Review

Medium, one Opus reviewer, on the change before the merge with the phone layout.

- Fixed (5a8ce69): with a price scale dragged by hand, the later candles could be off the top or bottom with no way back.
- Fixed: this file recorded a baseline hash that did not exist.
- Not reviewed: the merge with the phone layout and its two changes (pop-up placement on a phone; a look zooms in when candles would be under 5 px wide). Covered by tests and a live check.
- Not verified: a real phone and keyboard; three charts live; the chart re-fitting when a look loads the next year.

Rulings: the unfinished candle is not one of the 5; "first chart" is the left one.
