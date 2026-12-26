---
title: "Each backtest keeps its own drawings"
ticket: 3
status: built
interactive: false
review: "none"
baseline_revision: "e26d10386e1d48854f61cda5e62b487e49fbd25c"
---

# Each backtest keeps its own drawings: result

Paths are relative to `backtester/`. "Live" is a scripted run of the real `npm start` on scratch data and ports, with separate headless browser contexts as the two Chrome profiles.

## Verification & AC Proof

| ID | Implementation (file:line) | Executed Test / Command | Observed Result |
| --- | --- | --- | --- |
| E02-REQ-28 | `src/store/useStore.ts:1518,1575` | `src/store/drawings.test.tsx:88`; live | Box, line, ray and fib drawn with the mouse in one gold backtest: none show in the other, all four show again in the first |
| E02-REQ-30 | `src/utils/drawings.ts:15`, `src/components/Chart/ChartContainer.tsx:738`, `src/components/Controls/DrawingToolbar.tsx:152`, `src/components/Chart/BoxDrawingPlugin.ts` (`boxToPixels`) | `drawings.test.tsx:146`, `BoxDrawingPlugin.test.ts:36`; live, by pixel colour on 15m, 1h and 1m charts | Box 11:00-12:00: at 10:30 on no chart and not in the panel; at 11:00, and each minute to 11:17, on all three charts; in the panel. Live, the right-to-left drag was a separate box whose times were then set to 11:00-12:00; a line and a fib from 12:00 back to 11:00 are in the automated test |
| E02-REQ-31 | `src/store/useStore.ts:1518` | `drawings.test.tsx:124` | The trade gets no tag from the other backtest's box, and Clear all leaves that box |
| E02-REQ-51 | `src/components/Controls/DrawingToolbar.tsx:197,498,810`, `src/utils/drawings.ts:22` | `drawings.test.tsx:175`; live for asking and cancelling | Both buttons ask and count the hidden drawing; cancelled, it stays. Confirmed, a hidden fib is deleted and does not return when replay reaches it |
| E02-REQ-49 | `src/utils/looseDrawings.ts`, `src/utils/backups.ts:31` | `src/store/looseDrawings.test.ts:46-122`; live | One new backup holds the server's, the browser-only and the differing browser set, then all are gone and a reload makes no further backup. With an unwritable backup folder, or the version 3 server, nothing is deleted and a message shows |
| E02-REQ-32 | `src/utils/backtestStore.ts:117`, `server/index.mjs:33` | `drawings.test.tsx:204`; live | The other profile shows the drawing; the browser's `drawings` table is empty |
| E02-REQ-33 | `server/index.mjs:33`, `src/utils/backtestStore.ts:74` | `drawings.test.tsx:246,284,297`; live | The second profile's drawing is refused with a message to reload, and the first's are kept. Drawing in one while the other steps, and dragging a box, are not refused |
| E02-REQ-44 | `src/store/useStore.ts:1518`, `src/utils/serverStore.ts` | `drawings.test.tsx:214,229`; live for closing the tab | The drawing is on the first backtest only; a box drawn just before the tab closed is there on reopening |
| E02-REQ-34 | `src/store/useStore.ts:1526`, `src/utils/emaStore.ts` | `drawings.test.tsx:317`; live | The EMA stays through a switch and Clear all |
| E02-REQ-45 | `src/utils/emaStore.ts:43` | `looseDrawings.test.ts:123-190`; live | Gold's and TSLA's EMAs keep their settings; older or no EMAs from a browser do not replace them. On screen live for gold only; TSLA was checked in the saved record |
| E02-REQ-35 | `src/utils/importExport.ts` | `drawings.test.tsx:357,376` | The copy has the same drawings and the original keeps its own |
| INV-1 | `src/utils/drawings.ts` | `drawings.test.tsx`, `src/store/utcStorage.test.ts` | Drawing times are stored in UTC and converted for display only |
| INV-3 | `src/utils/drawings.ts:15`, `src/components/Ai/analyzeContext.ts:27` | `drawings.test.tsx:146`, `analyzeContext.test.ts` | Unreached drawings are on no chart, not in the panel and not sent to the AI |
| INV-4 | `src/utils/backtestStore.ts`, `src/utils/emaStore.ts` | As REQ-32 and REQ-33 | One server copy, matched on `uid`; outdated saves are refused |
| INV-7 | `src/utils/serverStatus.ts:6`, `server/index.mjs:47` (version 4) | Live: new app on the previous server | A message says the server is older; nothing is moved or removed, and no backtest opens |
| OKR-2 | - | - | NOT VERIFIED: needs use |
| High-risk check | `src/utils/looseDrawings.ts` | Live: server started on a copy of the backup made just before the removal | All three removed records are in it: gold, TSLA, and the browser-only EURUSD set |

Final checks: `npx vitest run` 475 passed in 32 files; `npx tsc -b` clean; `npx eslint .` 13 problems, the same as before the story. The live scripts passed all their checks with no unexpected console errors (refused saves and stopped servers, caused on purpose, log errors that the scripts ignore). Twenty deliberate breaks in the code were tried: 18 failed a test at once, and two did so after the tests were strengthened.

## Rulings

- Drawings are a document of their own, `backtest-drawings/<backtest uid>`, so stepping replay in one window and drawing in another do not refuse each other.
- Drawings are saved on every change, with no delay, so that a switch or a closed tab cannot lose them.
- EMAs are in `emas/<symbol>`. The server's old record wins, also when it says there are none. A browser's EMAs count only for an instrument the server knows nothing about; if two browsers differ, the first one wins and the other's are in the backup.
- There is no "done" flag for the removal. Old drawings found on any load are backed up and removed, so an older tab cannot bring them back for good. As first built, EMAs that such a tab saved after this page had loaded were removed without being moved; see Review fixes.
- Clear all says how many drawings are hidden, and the panel can be opened when all are hidden. This tells the user that something lies ahead, but not where.
- A box whose start has just been reached gets one candle's width, because it would otherwise be invisible at its start.
- Old drawings are removed rather than converted, so the tests of the old conversion to UTC and of one unsaved old-format drawing were removed with that code.
- Export files hold no EMAs, as before.

## Gaps

- A line or ray that is reached but whose end is not is drawn squeezed against the last candle, as before this story. A flat one is not visible until the next candle.
- A drawings save over 64 KB may not be sent when the tab closes at once. Backtest saves have the same limit.
- Trade tags, export and import, and switching backtest while the server is slow were tested automatically, not live.
- The user's own data was not touched, so the removal has only run on scratch data.

## Review fixes

- E02-REQ-45: every removal pass now first moves the EMAs in the same records that it then backs up and removes (`carryOverEmasIn` in `src/utils/emaStore.ts`, called by `src/utils/looseDrawings.ts`). Before, they were moved once per page. As before, EMAs already in the new place are never replaced. Test: `src/store/looseDrawings.test.ts`, "are kept when an older tab saves them while this page is open", which failed first.
