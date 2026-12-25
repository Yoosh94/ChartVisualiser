---
title: "Skip to any time"
ticket: 2
status: built
interactive: true
review: medium
baseline_revision: "2d08e4db3e910389bee29afb85ca7762bd317d1a"
---

# Result: skip to any time

One UTC replay time decides what every chart shows. Next, auto-play, skips, the day buttons, the date picker and reveal-all move it through one function, which checks the open trade at every minute passed.

## Verification & AC Proof

Final run after the last code edit, from `backtester/`: `npx vitest run` 312 passed; `npx tsc -b` exit 0; `npm run lint` 13 problems, against 14 at the baseline. Live checks used real price files, a scratch `DATA_DIR` and headless Chrome. Paths are under `backtester/src/`.

| ID | Implementation | Executed Test / Command | Observed Result |
| --- | --- | --- | --- |
| E01-REQ-10 | `store/useStore.ts:1697` | Live, gold, split 30m and 15m, Next, then a skip | Next moved the shared replay time to 03:01 UTC. After the skip, both charts end at the same last price and closing time |
| E01-REQ-11 | `store/useStore.ts:566` | `store/replay.test.ts` | High, low and close of the 30m candle follow each of three minutes. **NOT VERIFIED** separately in the live app |
| E01-REQ-12 | `store/useStore.ts:601`, `utils/replay.ts:33` | `store/replay.test.ts`; live | Skip to 14:00 ends with the 13:59 minute |
| E01-REQ-13 | `store/useStore.ts:615`, `utils/tradingDates.ts:39` | `store/replay.test.ts`; live | Friday 1 November 2024 to Monday 4 November 14:00, Sydney |
| E01-REQ-14 | `utils/replay.ts:33` | `utils/replay.test.ts` | 22:30 UTC in gold's break moves to the 23:00 minute |
| E01-REQ-15 | `store/useStore.ts:1761`, `:1664` | `store/replay.test.ts`; live | Replay time kept and message shown. 31 December 2024 moves into January 2025 with no message |
| E01-REQ-16 | `store/useStore.ts:1779`, `utils/tradeStep.ts:33` | `store/replay.test.ts` | A waiting order fills today and stops out overnight in one skip |
| E01-REQ-17 | `utils/tradeStep.ts:33` | `store/replay.test.ts` for skips, day button, date picker, 4h step and reveal-all; auto-play live | Replay stops at the minute of the hit |
| E01-REQ-22 | `utils/tradingDates.ts:21` | `store/replay.test.ts`; live EURUSD, New York | Next after Friday's close shows Sunday 17:00, 17:01, 17:02 |
| E01-REQ-23 | `store/useStore.ts:1561` | `store/replay.test.ts`; live, Sydney to London | Same last candle, trade still open |
| E01-REQ-24 | `components/App.tsx` | Live | Step sizes, auto-play, date picker, day buttons, reveal-all and Pre/Post work. A saved time was created and pressed after it had passed, so it did not move replay; it calls the same action as Today |
| E01-REQ-31 | `store/useStore.ts:1697` | `store/replay.test.ts`; live | 480 Saturday minutes are in the history all charts read |
| E01-REQ-32 | `store/useStore.ts:601` | `store/replay.test.ts`; live | Replay time kept and message shown |
| INV-1 | `store/useStore.ts` | `store/replay.test.ts` | Replay, fill and exit times are UTC |
| INV-2 | `components/App.tsx` | Live | Replay clock follows the selected zone |
| INV-3 | `utils/replay.ts:19` | `utils/replay.test.ts` | A minute shows only once it has ended |
| INV-7 | - | Full checks above | No console errors in the live runs |
| OKR-1 | Rows above | Rows above | Moves use the time conversions proved in story 1 |
| High-risk check | `store/useStore.ts:1779` | `store/replay.test.ts`; live gold order by steps, auto-play and skip | Same fill, exit time, exit price and result |

Deliberately broken versions of the code each failed the new tests.

## Rulings

- Ruling: a gap under 30 minutes is thin trading, not a break, so a skip stops at the last price before the chosen time - EURUSD misses single minutes about 1,250 times a year - a real break under 30 minutes would be treated the same way.
- Ruling: a skip to the minute a market reopens shows that first minute - replay time is the end of a minute with a price - one minute more than the clock time shows.
- Ruling: the time box moves replay only on Today, Enter or Day @ - it used to move while the time was being typed - one extra press.
- Ruling: dates in years not yet loaded are worked out from the Tokyo date list - reading every year first would be slow - the day count can change slightly when a year loads.
- Ruling: changing zone selects the day the last shown candle falls on - it keeps the replay time - at an untouched day start this can be the day before.

## Review

Level: medium. One independent reviewer. The author checked the fixes with tests and live runs; no re-review was run.

Fixed:

1. Skipping to 00:00 on the next day got stuck on the old day.
2. Editing, closing or placing a trade as a move started could save a wrong result.
3. Stop was undone when a price year finished loading.
4. The closed-trade card did not show when one skip filled and closed an order.

Not changed:

- Changing zone at an untouched day start selects another day: see the last ruling.

Fixed afterwards, at the user's request (2026-12-25), in its own commit with no further review:

- `potentialMaxRR` scanned only the exit day, so it was wrong for trades held overnight. It now scans from entry to the end of the exit day, for stops, targets and manual closes. Two tests in `store/replay.test.ts` failed before the fix. Final run: 314 tests passed, `npx tsc -b` exit 0, lint 13 problems.

Coverage gap: the reviewer did not click through the UI. The author's live checks covered it.
