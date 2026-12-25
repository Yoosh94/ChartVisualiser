---
title: "See the trading sessions"
ticket: 4
status: built
interactive: true
review: medium
baseline_revision: "35086806879f935d02428f99a2d75711949a7b42"
---

# Result: see the trading sessions

Charts up to 1 hour show a solid line where Asia, London and New York open and a dashed line where they close, labelled with the time in the chart's zone. Three toolbar buttons switch them on or off. Session tags on new drawings use the same hours.

## Verification & AC Proof

Final run after the last code edit, from `backtester/`: `npx vitest run` 360 passed; `npx tsc -b` exit 0; `npm run lint` 13 problems, the same as the baseline. Live checks used real price files, a scratch `DATA_DIR` and headless Chrome, with no console errors. The live run was repeated after the review fix, except the two late opens. Automated tests use made-up candles with the trading hours of the real files. Paths are under `backtester/src/`.

| ID | Implementation | Executed Test / Command | Observed Result |
| --- | --- | --- | --- |
| E01-REQ-25 | `utils/sessions.ts` (`sessionMarks`), `components/Chart/BoxDrawingPlugin.ts` (`markToPixel`), `components/Chart/ChartContainer.tsx` | `utils/sessions.test.ts`, `components/Chart/BoxDrawingPlugin.test.ts`; live gold | 1 November 2024, Sydney: New York open 00:30, close 07:00, London open 19:00. At 18:00 London is not marked. 4-hour and daily charts show no marks |
| E01-REQ-26 | `utils/sessions.ts` (`SESSIONS`) | `utils/sessions.test.ts`; live gold | New York opens at 00:30 on 1 November and 01:30 on 5 November. Asia opens at 08:00 on 4 and 7 October when there are prices |
| E01-REQ-27 | `store/useStore.ts` (`toggleSession`), `components/Controls/DrawingToolbar.tsx` | `store/sessions.test.ts`; live, clicking London | Asia and New York marks stay. The choice is kept after a reload |
| E01-REQ-28 | `utils/sessions.ts` | `utils/sessions.test.ts`; live gold | None of the three sessions dated 25 December 2024 is marked |
| E01-REQ-29 | `utils/tradeCalculations.ts` (`detectTimeBasedZoneTags`) | `store/sessions.test.ts` | January, London time: 07:30 gets neither, 14:00 gets London, 16:15 gets both. AM and PM tags are unchanged |
| E01-REQ-33 | `utils/sessions.ts` | `utils/sessions.test.ts`; live, 1-minute charts | 7 October 2024: gold open at 09:00, EURUSD at 08:03 |
| INV-1 | `utils/sessions.ts` | `utils/sessions.test.ts` | Marks are calculated in UTC and never saved |
| INV-2 | `components/Chart/ChartContainer.tsx` | Live | With London time selected, London opens at 08:00 on both sides of the clock change |
| INV-3 | `utils/sessions.ts` | `utils/sessions.test.ts` | An open shows once its first candle has ended, a close once replay reaches it |
| INV-7 | - | Full checks above | No console errors |
| OKR-1 | Rows above | Rows above | Session times follow each city's clock changes |

Thirteen deliberately broken versions of `sessions.ts` each failed the tests.

## Rulings

- Ruling: sessions run Monday to Friday, for marks and tags - from November to March gold trades until 09:00 on Saturday in Sydney, which would be marked as an Asia open - Saturday morning has no Asia mark or tag.
- Ruling: all three sessions start on, and the choice is saved in the browser as a display preference (AD-1) - the ticket sets no default - the two Chrome profiles can differ.
- Ruling: with Pre/Post off, a mark is hidden when its candle is hidden - otherwise it would sit at a wrong time - London then shows its close without its open.
- Ruling: when prices stopped by a session's close, the line sits between the last candle and the next - on the next candle it would cover the next open - it moves half a candle when the next prices appear.
- Ruling: saved drawings keep their old tags - E01-REQ-29 covers tags the app adds - older boxes can still carry a session tag from the old hours.

## Review

Level: medium. One independent reviewer, full coverage, no rejected findings. One low finding, fixed with a test that failed first; no re-review was run.

1. When prices stopped by a session's close, the close line moved back on to the last candle once the next prices appeared.
