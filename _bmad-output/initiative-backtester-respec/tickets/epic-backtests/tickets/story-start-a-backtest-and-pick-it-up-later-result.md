---
title: "Start a backtest and pick it up later"
ticket: 2
status: built
interactive: false
review: "none"
baseline_revision: "b3a928cf7b61e52c530df187dafd18101fe1056d"
---

# Start a backtest and pick it up later: result

Paths are relative to `backtester/`. "Live" is a scripted run of the real `npm start` on gold prices, scratch data, scratch ports and separate headless browser profiles. "Client" is `src/store/backtests.test.tsx`, "server" is `server/backtests.test.mjs`, "loose" is `src/store/looseTrades.test.ts`.

## Verification & AC Proof

| ID | Implementation | Executed Test / Command | Observed Result |
| --- | --- | --- | --- |
| E02-REQ-13 | `src/components/Backtest/BacktestList.tsx`, `createBacktest` in `src/store/useStore.ts` | Live | Saved with gold, raja banks, 2024-11-04, commission 7 |
| E02-REQ-14 | `src/utils/backtestForm.ts` | Client; live for an empty form | Nothing created; the form says what to correct |
| E02-REQ-15 | `findFirstDay` in `src/store/useStore.ts` | Client; live | Sunday 3 Nov, Sydney, opens at Monday 4 Nov 00:00 |
| E02-REQ-16 | `BacktestList.tsx` | Client; live | Name, instrument, playbook and replay time in the chosen zone |
| E02-REQ-17, E02-REQ-18, OKR-2 | `src/utils/backtestStore.ts` (`saveBacktest`, `openBacktest`) | Client; live, tab closed | List and chart both show 4 Nov 00:00; after 14:37 the last minute is 14:36-14:37, on gold |
| E02-REQ-19 | `openSavedBacktest` | Client | Moved stop, partial close, addition, best and worst price, and a waiting order come back unchanged |
| E02-REQ-20 | `server/backtests.mjs` (`save`, `recover`), `sendLast` in `src/utils/serverStore.ts` | Client; server | One request holds both. Server stopped while saving a fill and a stop hit: same minute after restart. Partial close: shown to be one request in the client test |
| E02-REQ-21, E02-REQ-23 | `showBacktest`, `src/utils/tradeCache.ts` | Client; live | Each shows its own trade and minute; the first is unchanged after switching |
| E02-REQ-22 | `confirmPlacement`, `editTradeById`, `TradePanel.tsx`, `TradeList.tsx` | Client; live | Playbook is fixed text; no way to change either in the trade list |
| E02-REQ-24 | `startPlacement` | Client; live | L and S do nothing |
| E02-REQ-53 | `stopBacktest` | Client; live | Trade list empty; no chart is shown |
| E02-REQ-25, INV-4 | `GET /api/backtests/:uid` | Live, two profiles | Same minute, same partly closed trade |
| E02-REQ-26, E02-REQ-42 | `server/docStore.mjs` (`put`), `src/utils/tradeCache.ts` | Client; server; live | Step and close refused with a message to reload; the first profile's version shows after two reloads, and the server did not change |
| E02-REQ-27, OKR-3 | `Backtest` in `src/types/index.ts` | Client; live | Record holds playbook and commission |
| E02-REQ-39 | `playbookInUse` in `src/utils/playbookStore.ts` | Client | Kept; message names both backtests |
| E02-REQ-40 | `src/utils/importExport.ts` | Client; live into an empty folder and fresh profile | Same replay times; the partly closed trade opens the same. Older file: loose trades left out and counted (client) |
| E02-REQ-50 | `src/utils/importExport.ts` | Client | A separate copy each time; a deleted playbook is created again |
| E02-REQ-48 | `src/utils/looseTrades.ts` | Loose; live with one profile | Gone from server and browser. Both profiles, reload, and a failed backtest list: loose |
| E02-REQ-52 | `server/backup.mjs` (`beforeRemoval`), `src/utils/backups.ts` | Loose; `server/backup.test.mjs`; live | New backup holds the server's and the browser-only trade. Failed backup: nothing deleted, error shown (tests) |
| INV-1, INV-2 | `replayTime` is a UTC time; `src/utils/timezone.ts` for display | `src/store/utcStorage.test.ts`, client; live | 14:37 Sydney is saved as 03:37 UTC |
| INV-3 | `viewAt` in `src/store/useStore.ts` | `src/store/replay.test.ts`; client | No candle after the replay time |
| INV-7 | `STORE_VERSION` 3 | Client, loose; live, new app on the previous server | Says to restart; no trade, playbook or other record changed (the app still adds its default tags to an empty folder). After a restart removal runs and a backtest can be created |
| High-risk check | All of the above | Live; client "gives the same result as a run without a break" | A week of auto-play in 30-minute steps with an open trade, tab closed four times mid-run: every saved trade field compared is equal to an unbroken run |

Checks: `npx vitest run` 425 passed; `npx tsc -b` exit 0; `npx eslint .` 13 problems, all from before. Deliberate breakages of the new code were caught by tests, after two weak tests found that way were fixed.

Timings on this machine, once each: 10 ms per save, with 2,500 trades in the backtest; 5.7 s to save a new backtest with 2,500 trades; 9.5 s to mark 2,500 trades deleted.

## Rulings

- The backtest file carries the trades changed with it. Writing it is the moment a save counts; trades are then copied to their own files, or on restart if the server stopped.
- Trades stay in IndexedDB as a one-way copy, because playbook statistics and the Strategy Builder read them there.
- Going to a day saves the start of that day, so reopening shows it. As first built this held only for a day after a gap in prices, such as Monday; see Review fixes. Back behaves as before.
- Creating a backtest needs the server. Deleting a playbook is refused when the list of backtests cannot be loaded.
- An imported copy keeps the same name. The export file holds no screenshots.
- After a refusal, that backtest can be opened again only after a reload.
- The app loads no prices until a backtest is opened.
- The toolbar has no instrument picker any more; its Start/Stop button became Close.

## Gaps

- Live scripts set stops, targets, the partial close and the second profile's close through the store, not by clicking.
- Auto-play in 1-minute steps, a killed browser and a killed server were not tried live. The stopped server is simulated in tests.
- The client gives up on a request after 15 s, so an import of one backtest with many thousands of trades could report a failure although it was saved. Not reproduced.
- A last save over 64 KB may not be sent as the tab closes, because browsers limit such requests.

## Review fixes

The review of the whole epic found these after the story was built. Each has a test that failed first, in "client" unless named.

- E02-REQ-15, 16, 18: a backtest whose replay time was exactly the start of a Tuesday to Friday opened on the day before, with all of it shown. `showBacktest` now names the day that starts at that time (`dayStartingAt` in `src/store/useStore.ts`). Changing the time zone had the same fault and the same fix (`src/store/replay.test.ts`). Stepping to midnight still ends the day before. A backtest closed exactly at midnight gives the same trade result as an unbroken run.
- E02-REQ-25, 26: a trade that reached the server through a retry was sent again with the next save after reopening or renaming, over the other profile's change or delete. `saveBacktest` now starts from no trades when nothing is waiting to be saved.
- Shift+Space on the list no longer makes the next opened backtest play.
- A day asked for just before Close no longer opens the chart without a backtest.
- Screenshots that finish while their backtest is being opened again are marked on the trade in turn with the opening, so the mark is not lost and later saves are not refused (`src/store/keepListTidy.test.tsx`).
- Auto is offered at the end of a day when there is a next one, as Step is (`src/components/App.test.tsx`).

Checks after all fixes of the epic: `npx vitest run` 525 passed in 34 files; `npx tsc -b` clean; `npx eslint .` 13 problems, as before. The live scripts of the stories passed again. A new one starts a Sydney backtest on Tuesday 5 Nov 2024, skips to 10:00 (gold's daily break, so the first minute after it shows, to 10:01) and reopens the same, and closes and reopens another exactly at midnight.
