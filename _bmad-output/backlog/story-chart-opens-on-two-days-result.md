---
title: "The chart shows two days after a new day or a timeframe change"
ticket: "story-chart-opens-on-two-days"
status: built
interactive: false
review: "medium"
review_model: "opus"
baseline_revision: "b3d17c8b0786f85f69b69a404b79b2a5a9fd91ed"
---

## Verification & AC Proof

| ID | Implementation | Executed test or check | Observed result |
| --- | --- | --- | --- |
| REQ-01 | `zoomRange` in `backtester/src/utils/contextWindow.ts` | `contextWindow.test.ts`; live, made-up EURUSD prices, London | 15m, 1h and next day start at the previous trading day |
| REQ-02 | each `ChartContainer` calls `zoomRange` | live, three charts | each pane two days |
| REQ-03 | `tradingDaySpan` | unit test with a Sunday evening | passes |
| REQ-04 | store loading unchanged | `npm test` (879 pass) | passes |
| REQ-05 | `SettingsModal.tsx` | read only | NOT VERIFIED on screen |
| REQ-06 | `zoomRange` | unit test; live 4h | zoomed as before |
| REQ-07 | `zoomRange` | unit test | all candles |

Also: `minBarSpacing` lowered, because the chart library's 0.5 px limit cut two days of 1m candles short.

## Review

Medium, one Opus reviewer. Stale comments fixed. No crash or data-loss defect.

- Accepted limit: history is loaded in calendar days of the chart's time zone, so it can start partway through the previous trading day (1m on a Monday in London misses 2 hours; on a Tuesday in Sydney, about 15). REQ-04 keeps loading unchanged. Setting 1m to 3 days avoids it.
- Rejected: Next day onto a day with no candles yet shows the two days before it. That is the previous two days with prices, and the view moves on as candles arrive.
- Not added: a component test of the chart calling `zoomRange`; the live check covered it.
