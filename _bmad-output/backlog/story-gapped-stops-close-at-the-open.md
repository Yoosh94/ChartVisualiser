---
id: 2
type: story
title: "A stop that price gaps past closes at the opening price"
context:
  - _bmad-output/initiative-backtester-respec/tickets/epic-place-trades-on-the-chart/epic-place-trades-on-the-chart.md
after: []
refined: false
hitl: false
risk: medium
---

# A stop that price gaps past closes at the opening price

## Description

When price jumps past a stop, for example over a weekend, the trade closes at the first price after the jump and not at the stop. Today it closes at the stop, which makes the loss look smaller than it would have been.

Risk is medium: it changes saved results from now on.

## Requirements

- **REQ-01 — Close at the open:** IF a one-minute candle opens past the stop of an open entry (below it for a long, above it for a short), THEN the app shall close that entry at the candle's open price.
- **REQ-02 — Stop inside the candle:** IF a candle opens on the safe side of a stop and then reaches it, THEN the app shall close the entry at the stop, as today.
- **REQ-03 — Result:** The app shall calculate R and profit from the price the entry closed at, so a gapped stop can lose more than the R it risked.
- **REQ-04 — Each entry:** WHEN one gap passes several stops, the app shall close each of those entries at the same open price.
- **REQ-05 — Every way of moving:** A skip, single steps and auto-play shall give the same result.

## Invariants & Boundaries

- Must not change: trades already closed.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01, 03 | Long at 100, stop 90, next candle opens at 85 | Closed at 85, -1.5R | Automated test |
| REQ-01 | Short at 100, stop 110, next candle opens at 115 | Closed at 115, -1.5R | Automated test |
| REQ-02 | Long, stop 90, candle opens at 95 and trades to 88 | Closed at 90 | Automated test |
| REQ-04 | Two entries, stops 90 and 88, open at 85 | Both closed at 85 | Automated test |
| REQ-05 | The same gap by skip and by single steps | Same result | Automated test |

## Notes

- Decision (2026-12-27): "If it gaps, it MUST close at the open price of the opening price". Read as the open price of the first candle after the gap.
- Open question: does the same rule apply to a target, and to a waiting order's entry, that price gaps past?
- Note for the builder: today a waiting order does not fill at all when a whole candle is past its entry (`passMinute` in `backtester/src/utils/tradeStep.ts`).
