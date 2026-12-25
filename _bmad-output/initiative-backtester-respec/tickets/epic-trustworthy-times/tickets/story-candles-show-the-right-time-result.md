---
title: "Candles show the right time"
ticket: 1
status: built
interactive: true
review: medium
baseline_revision: "5adecce8822a4d6041382e871170de655bef68d5"
---

# Result: candles show the right time

Each time now uses the offset in force at its own instant. Daily and 4-hour candles are cut from the New York trading day. The Japan-specific features and weekly levels are gone.

## Trading-day starts (E01-REQ-05)

Read from TradingView on 2026-12-25. All times follow New York daylight saving.

| Instrument | TradingView symbol | Day starts (New York) |
| --- | --- | --- |
| JP225_DUKA | OANDA:JP225USD | 17:00 |
| SPX500_DUKA | OANDA:SPX500USD | 17:00 |
| NAS100_DUKA | OANDA:NAS100USD | 17:00 |
| DOW30_DUKA | OANDA:US30USD | 17:00 |
| TSLA_IB | NASDAQ:TSLA, extended hours | 04:00 |

Gold, EURUSD and USDJPY also start at 17:00. The table lives in `backtester/src/utils/tradingDay.ts`.

## Verification & AC Proof

Final run after the last edit, from `backtester/`: `npm test` 283 passed (19 files); `npx tsc -b` exit 0; `npm run lint` 14 problems, the same count as the baseline. Live checks used a scratch `DATA_DIR` and a headless browser. Paths are under `backtester/src/`.

| ID | Implementation | Executed Test / Command | Observed Result |
| --- | --- | --- | --- |
| E01-REQ-01, candles | `utils/timezone.ts:74`, `utils/chartAxis.ts` | `utils/tradingDay.test.ts`; live gold 4h, Sydney | 4 Oct 2024: 07:00, 11:00, 15:00. 7 Oct: 08:00, 12:00, 16:00 |
| E01-REQ-01, trade and drawing | `components/Chart/ChartContainer.tsx`, `components/Ai/analyzeContext.ts`, `utils/tradeScreenshot.ts` | Live, viewed on 4 and 7 Oct; `components/Ai/analyzeContext.test.ts` | Trade list 11:30 and drawing list 10:30 on both days. Chart and screenshot place them on the same candles. AI context gives 10:30 for the drawing |
| E01-REQ-02 | `utils/timezone.ts` | `store/utcStorage.test.ts`; live, new browser profile | Opens in Sydney time |
| E01-REQ-03 | `components/App.tsx:690` | Live, New York | UTC-4 on 1 Nov 2024, UTC-5 on 4 Nov |
| E01-REQ-04 | `utils/aggregation.ts:32`, `utils/contextWindow.ts` | `utils/tradingDay.test.ts`, `utils/contextWindow.test.ts` | EURUSD daily candle starts 2024-11-03 22:00 UTC and carries the same date in Sydney, London and New York |
| E01-REQ-05 | `utils/tradingDay.ts` | `utils/tradingDay.test.ts`; app candles built from the price files, compared with TradingView | 4h starts agree wherever both have prices, apart from the holiday differences below |
| E01-REQ-06 | `utils/tradingDay.ts` (`tradingDateOf`) | Live app and TradingView | Both print Mon 4 Nov 2024 for gold |
| E01-REQ-07 | `store/useStore.ts` (`loadDrawings`) | Live, scratch records in both older formats; `store/utcStorage.test.ts` | Both load at 01:00 to 03:00 UTC, as saved |
| E01-REQ-08 | Removed from `App.tsx`, `DrawingToolbar.tsx`, `useStore.ts`, `server/index.mjs`; `utils/tagOptions.ts` | Live button search; source search; `utils/tagOptions.test.ts` | No controls remain. Gap tags appear only as filters for trades that carry them |
| E01-REQ-09 (OKR-1) | As REQ-01, REQ-04 and REQ-06 | App candles compared with TradingView, 2024 to 2026 | 4h starts match for gold and EURUSD on the four dates. 30m starts match on every bar TradingView holds, from January 2026, including the 2026 clock changes. **NOT VERIFIED:** 30m on the 2024 dates, because TradingView has no 30m history that far back. EURUSD's printed daily date was not read separately |
| E01-REQ-30 | `utils/reveal.ts`, `utils/htfCountdown.ts:44`, `store/useStore.ts:674` | `store/chartLayout.test.ts`, `utils/htfCountdown.test.ts`; live gold 4h | Countdown shows 240/240 at each stop, including across local midnight |
| INV-1 | `store/useStore.ts` | Live | Saved trade and drawing times are the UTC instants drawn |
| INV-2 | `utils/chartAxis.ts` | `utils/tradingDay.test.ts` | One zone for every chart; daily charts show trading dates |
| INV-3 | `store/useStore.ts`, `utils/contextWindow.ts` | Live stops above | Added history only fills in earlier minutes |
| INV-7 | - | Full checks above | App runs with no console errors |
| Extra: USDJPY, March 2024 | `utils/tradingDay.ts` | `utils/tradingDay.test.ts`; compared with TradingView | Matches across 10 March 2024 |

The new tests were checked by breaking the code they cover; each broken version failed, except one condition that proved redundant and was removed.

### Known differences from TradingView

- **Holidays:** gold and SPX500 around 28-29 November 2024, one NAS100 and one DOW30 candle on 28 November 2025, and EURUSD and USDJPY around Christmas 2024 and 2025.
- **Missing prices:** the index files have no prices for some candles TradingView shows, often 21:30 UTC. DOW30 has the most: 106 of its 4h candles since February 2024.
- **TSLA daily:** TradingView stamps it 09:30 New York, because its daily candle covers regular hours only.

## Rulings

- Ruling: new modules are in `src/utils/`, not `src/domain/` - AGENTS.md says so - a later move costs import changes.
- Ruling: saved trades keep gap tags, their names and their filters - the ticket protects saved tags - none expected.
- Ruling: TSLA is cut from 04:00 New York with Pre/Post on or off - the ticket covers extended hours only - the 4h chart with Pre/Post off may differ from TradingView's regular-hours chart.
- Ruling: drawings saved before UTC storage convert with the zone chosen in this browser, or Tokyo - their own zone was never saved - a drawing could land hours off if the zone changed first. The live store holds no drawings.
- Ruling: Next with a 4h step crosses local midnight to finish the candle - required by E01-REQ-30 - the date changes mid-press.
- Ruling: after a trading break, Next completes the candle trading resumes in - the step matches the chart - none expected.
- Ruling: trade markers sit on the candle that contains them - the chart library otherwise moves them to the next candle - none expected.
- Ruling: tags on drawings already stored in UTC are not re-detected on load - saved drawings must not change - session tags keep the zone they were made in.

## Review

Level: medium. Two independent reviewers: one for the time and candle modules, one for the store and UI. No re-review was run after the fixes; tests and live checks cover them.

Fixed:

1. With Pre/Post off, the 4h step skipped the last candle of the US session.
2. Changing timeframe between the two clicks of a line, ray or fib saved the wrong start time.
3. Drawings made on a daily chart could not be selected on 1m to 1h charts.
4. Loading a drawing could rewrite its AM/PM tag after the default zone changed.
5. Gap tags were offered as filters when no trade used them.
6. The first 4h or daily candle on the chart could be built from part of its prices.
7. No test covered an index's day start.

Not changed:

- Conversion zone for old drawings: same behaviour as the baseline, and the needed zone was never saved.

Coverage gap: neither reviewer clicked through the UI. The author's live checks covered it.
