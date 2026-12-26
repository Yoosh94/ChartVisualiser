---
title: "Charts open as they were left"
ticket: 2
status: built
interactive: false
review: "none"
baseline_revision: "50393ed977c79bc56ea4a62d6556f891d4d72a11"
---

## What changed

- The number of charts, stacked side, timeframes and dragged sizes are saved in the browser's `settings` table under `chartLayout` (`backtester/src/utils/chartLayout.ts`), and restored when the app opens.
- Fixed a fault the reload exposed: a chart smaller than its dragged share allows was set up at the unclamped size, and its history then filled only part of it. The charts in `SplitPair.tsx` now wait for the size to be measured.

## Rulings

- A layout with any unreadable part gives the whole default layout. Cost if wrong: change `readChartLayout` to keep the readable parts.
- "Sizes" means chart sizes. The trade panel's width is not remembered. Cost if wrong: one more saved value.

## Verification & AC Proof

`npm test` 62 files, 812 tests pass. `npx tsc -b` passes. `npm run lint` shows 11 problems, as before.

Live checks: Playwright, headless Chromium with a persistent profile, scratch `DATA_DIR`, ports 18795 and 15195, generated gold prices (removed afterwards). No page or console errors. A reload opens the backtest list, so each check opens the backtest again.

| ID | Implementation | Test or command | Observed |
| --- | --- | --- | --- |
| E04-REQ-08 | chartLayout.ts, useStore.ts `keepLayout` | store/chartLayout.test.ts "has the same charts..."; live, 1600x950: daily, 1h and 5m, stacked left, both lines dragged | Chart positions and timeframes identical after a reload, and after closing and reopening the browser |
| E04-REQ-08 (one chart) | same | store/chartLayout.test.ts "has one chart on its timeframe..." | Pass |
| E04-REQ-08 (daily, smaller window) | SplitPair.tsx | SplitPair.test.tsx (fails without the fix); live, reload at 900x520 | All three visible, daily 270x180. Its history fills the chart, as when the timeframe is chosen anew (compared in screenshots over five reloads). Dragged places return at 1600x950 |
| E04-REQ-09 | `readChartLayout` | utils/chartLayout.test.ts, store/chartLayout.test.ts "is the default layout..."; live, damaged record written into IndexedDB | One 1m chart; two charts could then be opened |
| INV-7 | - | Full test run; live above | Pass |

## Not verified

- A real mouse and a real Chrome window.

## Review fix

- A change made before the saved layout was read, or after the manifest failed to load, replaced it with the default. The layout is now read before the manifest is fetched, and nothing is saved until it has been read. A change made during that read is dropped in favour of the saved layout. Covered by two tests in `store/chartLayout.test.ts`; `npm test` and `npx tsc -b` pass. Not checked live.
