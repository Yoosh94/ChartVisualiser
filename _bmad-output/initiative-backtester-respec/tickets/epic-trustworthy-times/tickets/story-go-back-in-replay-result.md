---
title: "Go back in replay"
ticket: 3
status: built
interactive: true
review: medium
baseline_revision: "0d372031a772b82d4081ea06bc06e48ef975bb1f"
---

# Result: go back in replay

A Back button, also on the Left arrow key, moves replay to the previous candle close of the step size. Every way of going back is refused while a trade is open or an order is waiting.

## Verification & AC Proof

Final run after the last code edit, from `backtester/`: `npx vitest run` 339 passed; `npx tsc -b` exit 0; `npm run lint` 13 problems, the same as the baseline. Live checks used real price files, a scratch `DATA_DIR` and headless Chrome. After the review fix, only the 4h step on gold was run live again. Paths are under `backtester/src/`.

| ID | Implementation | Executed Test / Command | Observed Result |
| --- | --- | --- | --- |
| E01-REQ-18 | `store/useStore.ts:593`, `utils/replay.ts:48`, `components/App.tsx:496` | `store/replay.test.ts`, `utils/replay.test.ts`; live gold | From 10:00, the last minute is 09:58. With a 1h step, 11:20 goes to 11:00, then 10:00 (the ticket's case one hour later, because gold does not trade from 08:00 to 09:00). Monday's first minute goes to Saturday 07:59. A day's first minute goes to the day before's last |
| E01-REQ-19 | `store/useStore.ts:593` | `store/replay.test.ts`; live | The saved trade is identical after going back past its entry, and the trade list still shows it |
| E01-REQ-20 | `store/useStore.ts:1702`, `store/useStore.ts:1814` | `store/replay.test.ts` for Back, previous day, earlier date and current date; live except current date | Replay time, chart and trade unchanged; the reason shows, for an open trade and for a waiting order |
| E01-REQ-21 | `components/Chart/ChartContainer.tsx:1579` (already in place) | Live, screenshots | Trade from 10:00 to 11:00: at 10:30 only the entry shows, at 09:30 neither. Bought on 4 November and closed on 5 November 2024: on 4 November only the entry shows |
| INV-2 | `components/App.tsx` | Live | The replay clock follows Back in the selected zone |
| INV-3 | `utils/replay.ts:48` | `utils/replay.test.ts` | Minutes after the new replay time are taken off |
| INV-7 | - | Full checks above | No console errors in the live runs |
| OKR-1 | Rows above | Rows above | Back uses the candle cuts proved in story 1 |

Nine deliberately broken versions of the code each failed the tests.

## Rulings

- Ruling: Back stops auto-play, also when it is refused - otherwise replay would run on at once - the user presses Auto again.
- Ruling: a trade being placed but not confirmed is dropped by Back - its price can be in the future after going back - the user places it again.
- Ruling: with Pre/Post off, Back counts only the minutes the chart shows, as Next does - otherwise presses would change nothing on the chart - the clock can show 16:00 where Next had stopped at 17:00.
- Ruling: a Back press during another step is dropped, as for Next - a held key would overshoot - a very fast press can be lost.

## Review

Level: medium. One independent reviewer. One finding, fixed with a test that failed first; no re-review was run.

1. With Pre/Post off and a 4h step on gold, one Back press changed only the clock, not the candles.

Rejected findings: none. The reviewer could not judge the chart view after candles are removed; the live screenshots cover it.

Fixed afterwards, at the user's request (2026-12-25), in its own commit, checked by the author only:

- An overnight trade was missing from the chart on the day it closed, after going back to the day it began and forward again. A day now loads the trades placed on it and the closed trades held during any of it (`getTradesOnDay` in `db/database.ts`). The test in `store/replay.test.ts` failed before the fix, and a live gold run showed the entry and exit again. Final run: 340 tests passed, `npx tsc -b` exit 0, lint 13 problems.
