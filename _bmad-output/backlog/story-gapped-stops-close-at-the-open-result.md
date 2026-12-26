---
title: "A stop, target or order that price gaps past fills at the opening price"
ticket: 2
status: built
interactive: false
review: "one Opus reviewer"
baseline_revision: "bb17359cecee8d737dcceb413786fa8648bb786d"
---

# Result

A minute that opens past a stop or target closes at its open. A waiting order that price jumps past fills at the open.

## Verification & AC Proof

From `backtester/`: `npm test` (779 passed), `npx tsc -b` (clean), `npm run lint` (11 problems, all from before).

| ID | Executed test (`src/utils/tradeStep.test.ts`) | Observed result |
| --- | --- | --- |
| REQ-01, 03 | "closes at the open and loses more than it risked" (long, short) | 85 and 115, -1.5R |
| REQ-02 | "closes at the stop when the candle only reaches it" | 90, -1R |
| REQ-04 | "closes every entry it passes at the same open" | Both at 85 |
| REQ-05 | "is the same minute by minute as in one skip" | Same |
| REQ-06 | "a target price gaps past" | 125 and 75 |
| REQ-07 | "a waiting order price gaps past" | Filled at the open |

Live app: NOT VERIFIED. No screen code changed.

## Rulings

- Ruling: a gapped order keeps its size; its R is worked out from the fill price.
- Ruling: if the open is also past the order's stop or target, it fills and closes there for 0R.
- Ruling: an order that fills during a minute does not use that minute's open for its stop or target.

## Review

One Opus reviewer, one pass. Fixed: Potential Max RR ignored the open of a gapped target whose minute then reached the stop. Added tests for that and for one entry gapping while another stays open. Corrected the epic's open question.

## Known limits

- A waiting order moved onto the last price, when price then jumps away, stays waiting, as before.
