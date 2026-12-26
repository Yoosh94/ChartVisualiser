---
id: 2
type: story
title: "A stop, target or order that price gaps past fills at the opening price"
context:
  - _bmad-output/initiative-backtester-respec/tickets/epic-place-trades-on-the-chart/epic-place-trades-on-the-chart.md
after: []
refined: false
hitl: false
risk: medium
---

# A stop, target or order that price gaps past fills at the opening price

## Description

When price jumps past a stop, for example over a weekend, a stop, a target or a waiting order fills at the first price after the jump and not at its own price. Today stops and targets close at their own price, which makes a gapped loss look smaller than it would have been, and a waiting order that is jumped completely does not fill.

Risk is medium: it changes saved results from now on.

## Requirements

- **REQ-01 — Close at the open:** IF a one-minute candle opens past the stop of an open entry (below it for a long, above it for a short), THEN the app shall close that entry at the candle's open price.
- **REQ-02 — Stop inside the candle:** IF a candle opens on the safe side of a stop and then reaches it, THEN the app shall close the entry at the stop, as today.
- **REQ-03 — Result:** The app shall calculate R and profit from the price the entry closed at, so a gapped stop can lose more than the R it risked.
- **REQ-04 — Each entry:** WHEN one gap passes several stops, the app shall close each of those entries at the same open price.
- **REQ-06 — Target:** IF a one-minute candle opens past the target of an open trade (above it for a long, below it for a short), THEN the app shall close what is open at the candle's open price.
- **REQ-07 — Waiting order:** IF price was on one side of a waiting order's entry and a one-minute candle opens on the other side, THEN the app shall fill the order at the candle's open price, even if the candle never trades at the entry.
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
| REQ-06 | Long, target 120, candle opens at 125 | Closed at 125 | Automated test |
| REQ-07 | Order at 100 with price at 95, candle opens at 104 and stays above 100 | Filled at 104 | Automated test |
| REQ-05 | The same gap by skip and by single steps | Same result | Automated test |

## Notes

- Decision (2026-12-27): "If it gaps, it MUST close at the open price of the opening price". Read as the open price of the first candle after the gap.
- Decision (2026-12-27): the same rule applies to targets and waiting orders.
- Assumption: a gapped order keeps its size, and the recorded R is worked out from the price it filled at.
- Assumption: if the opening price is also past the order's stop or target, the order fills and closes at that price.
- Note for the builder: today a waiting order does not fill at all when a whole candle is past its entry (`passMinute` in `backtester/src/utils/tradeStep.ts`).
