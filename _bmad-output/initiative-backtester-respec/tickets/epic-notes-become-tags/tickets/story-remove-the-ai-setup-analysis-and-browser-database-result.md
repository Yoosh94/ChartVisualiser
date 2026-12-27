---
title: "Remove the AI setup analysis and browser database"
ticket: 3
status: built
baseline_revision: "02aa09018f68d0eabdfe2e197774be2777ecb15e"
---

# Result

The AI setup analysis, its keys and the two AI SDKs are gone. The app no longer creates a browser database. A profile that has one moves or backs up what is in it, copies its display choices to `localStorage`, and then removes it. Server tagging with Ollama is unchanged. No review was run.

## What happens to each browser record

| Table or setting | Outcome |
|---|---|
| `playbooks` | Backed up, moved to the server if the server lacks it or has an older copy, then removed. A deleted one is not moved. |
| `settings.deletedPlaybookUids` | Backed up, the deletes are made on the server, then removed. |
| `drawings` | The EMAs move to the server if it has none for the instrument. The record is backed up, then removed. Drawings are not restored. |
| `trades` without a backtest | Backed up, then removed, also from the server. Also when a profile had done this once and has one again. |
| `trades` in a backtest | Backed up, then removed. |
| `tradeScreenshots` | A missing one of a saved trade is copied to the server. Backed up, then removed. |
| `tagDefinitions`, `tagCategories`, `settings.deletedTagDefinitions` | Backed up, then removed. |
| `settings.displayTimezone`, `chartLayout`, `contextDaysByTimeframe`, `autoScreenshotOnClose`, `sessionSwitches`, `timePresets` | Moved to `localStorage`. |
| `settings.looseTradesRemoved` | Moved to `localStorage`. |
| Any other setting (`referenceEnabled`, `activeReferenceSymbol`, `deletedTradeUids` from older versions) | Backed up, then dropped with the database. |

The database is removed only after every table is read again, the settings are in a backup, and the tables are read once more. Anything left, or a server that cannot be reached, keeps it and shows a message.

## Verification & AC Proof

Paths are relative to `backtester/`. "Test" is `src/store/browserDatabase.test.ts`. "Live" is a Playwright run in Chromium against the app on a scratch `DATA_DIR` with its own ports, invented prices (removed afterwards), and browser databases seeded with Dexie in the old schema. They were not made by running the old app. Final checks: `npm test` 863 passed (67 files), `npx tsc -b` clean, `npm run lint` 11 problems, as before. The live run logged 0 page errors.

| ID | Implementation (file:line) | Executed Test / Command | Observed Result |
|---|---|---|---|
| E05-REQ-28 | `server/index.mjs`, `src/components/App.tsx`, `src/components/Ai/` removed | `grep` of the code; live | No AI button. `/api/analyze` answers 404. `/api/health` names no provider. |
| E05-REQ-29 | `src/utils/playbookStore.ts:151`, `src/utils/emaStore.ts`, `src/utils/looseDrawings.ts` | Test "moves and backs up"; live, two profiles | Each profile's playbook and EMAs were on the server. |
| E05-REQ-30 | `src/utils/removeBrowserDatabase.ts:36`, `src/utils/playbookStore.ts:151`, `src/components/ServerNotice.tsx:48` | Tests "keeps it and says so"; live: server down, playbook save 500, backup 500 | The database and its playbooks stayed, a message showed, and a later load finished. |
| E05-REQ-31 | `src/utils/preferences.ts:17`, `:39` | Test "moves and backs up"; live | All six were unchanged. The time zone, two-chart layout, session switch and time preset showed in an open backtest. |
| E05-REQ-37 | `src/utils/removeBrowserDatabase.ts:17`, `:36` | Tests: server down, older server, EMAs unreadable, a record saved during the last backup | The database stayed each time. |
| E05-REQ-38 | `src/utils/playbookStore.ts:151`, `src/utils/looseTrades.ts:23` | Test "moves and backs up"; live | No loose trade, old drawing, deleted playbook or old tag came back. |
| E05-REQ-32 | `src/db/database.ts:159` | Test "gets no database"; live, new profile | `indexedDB.databases()` was empty. |
| Older tab | as above | Test "deals with a database that an older tab makes again"; live with a second tab holding the database | Removal was not blocked. The tab's later playbook made a new database, which the next load moved and removed. The tab was a Dexie page, not the old app. |
| INV-4, INV-7 | | `npm test`; live | Records are on the server. The app stayed usable with each failure. |
| Trades unchanged | only records without a backtest are removed | existing `looseTrades` and `oneCopy` tests | Trades in backtests stayed as saved. |

NOT VERIFIED: the user's own two Chrome profiles, a database made by an actual older build, and Windows (`npm ci` was not run on it).

## Notes

- `dexie` stays: it is needed to read the old database. `@anthropic-ai/sdk` and `openai` were removed from `package.json`, and their entries and dependencies from `package-lock.json` by hand. The Windows rollup entry stays.
- `STORE_VERSION` stays 11: the new page needs nothing new from the server.
- A choice made in this version is never replaced by one from the old database. A choice changed later in a tab still on the older version is ignored.
- A tab on a version from before the server held playbooks and trades could save a record in the moment between the last read and the removal, and it would be lost.
- `npm ls` reports an `esbuild` version mismatch, before this change and after it.

## Review fixes

Three review findings, each with a test in `src/store/browserDatabase.test.ts` that failed first. `npm test` 869 passed (67 files), `npx tsc -b` clean, lint 11 as before.

- Two tabs loading together: a refused playbook save now lists the server again and merges once more; a second refusal or a failed save is still reported. A database that another tab has already removed is no longer reported as "not removed".
- A database older than version 5 is no longer cleared by its upgrade. Its trades, drawings and tag categories are backed up and removed like any others. Tested with an invented version 4 database, not one made by an old build.
- A window that will not let go of the database no longer makes loads wait for ever. The app reports "another window still has it open"; an open queued behind the delete is given up after 5 seconds.

## After merging

1. Get the new code and run `npm install` in `backtester/`, then stop the app and run `npm start` again.
2. Close other tabs of the app. Open it in each Chrome profile and reload once. If a message says the old database was not removed, keep the data and send the message.
3. Delete `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `AI_PROVIDER` and `AI_MODEL` from `backtester/.env` if they are there. Nothing reads them now.
