---
title: "One copy of every trade"
ticket: 2
status: built
interactive: false
review: "none"
baseline_revision: "8da9d97619970d63cb2231a6bca69ce941dea310"
---

# Result

The server holds the only copy of trades and screenshots. A browser's earlier copies are removed by `backtester/src/utils/browserCopies.ts`, after a backup.

## Verification & AC Proof

Commands, from `backtester/`: `npm test` (584 passed), `npx tsc -b` (clean), `npm run lint` (13 known problems, none new). The live check used synthetic gold served by Playwright, a scratch `DATA_DIR`, two browser profiles, ports 5197 and 8897, and first filled one profile with the app and server from before this change.

Tests are in `src/store/oneCopy.test.tsx` unless named.

| ID | Implementation | Executed test | Observed result |
| --- | --- | --- | --- |
| E03-REQ-05 | store/useStore.ts (no IndexedDB trade writes) | "keeps a closed trade..."; live | Browser holds 0 trades and 0 screenshots; the other profile shows the trade and 3 images |
| E03-REQ-06 | utils/browserCopies.ts:30 | "sends only what the server lacks"; live | Only the lacking one is sent, with the same charts and end time; no other server file changes |
| E03-REQ-07 | utils/browserCopies.ts:70 | same; live | Removed once; a second start changes and backs up nothing |
| E03-REQ-08 | utils/browserCopies.ts:61 | "are all kept, with an error" (3 cases) | Backup failure, server stop during copying or marking: nothing removed; next start finishes. The unwritable backup folder itself is covered by `server/backup.test.mjs` and the server's error answer |
| E03-REQ-09 | utils/backtestStore.ts:123 | "are the saved trades"; live | Both profiles show 3 trades in statistics and Strategy Builder |
| E03-REQ-10 | components/Playbook/PlaybookManager.tsx:437, Strategy/StrategyBuilder.tsx:251 | "said to be unloadable" (2 cases); live | Each says results cannot be loaded |
| E03-REQ-11 | utils/importExport.ts:70, 99 | "the export file" (3 tests); live | 3 of 3 copies have identical charts in an empty data folder; an older file adds none |
| E03-REQ-76 | store/useStore.ts:956, utils/serverStore.ts | "a screenshot that the server cannot take" (3 tests) | Error shows; saved on retry, then marked, with the backtest open or closed |
| INV-4 | as E03-REQ-05 and 09 | live | Same data in both profiles |
| INV-7 | STORE_VERSION 6 | live | New app with the old server asks for a restart; no server file or browser record changes |
| OKR-2 | not measured | NOT VERIFIED (ask the user) | |

High-risk check: live, every server trade and screenshot was compared before and after the removal. The only difference is the added screenshot. The backup holds the removed browser copies.

## Rulings

- Ruling: a browser copy of a trade that the server lacks (a save that never arrived) is removed, and stays in the backup under `trades/` - the server holds the only copy - cost if wrong: restore it from the backup.
- Ruling: statistics use saved trades only, after trying unsaved ones again - both profiles then show the same numbers - cost if wrong: a trade whose save fails is missing until it gets through.
- Ruling: a screenshot the server holds identically is not written to the backup a second time, because the backup copies the server's files - cost if wrong: none to data.
- Ruling: statistics order trades by when they were placed, so that consecutive wins and losses agree between profiles.
- Ruling: the server now refuses screenshots of a deleted trade (a late retry), which is why STORE_VERSION is 6.

## Notes

- For later stories: trades have no browser id, so match on `uid` (`removeTrade`, `editTrade`; `TradeLeg` has no `tradeId`). Results read `loadSavedTrades` in `utils/backtestStore.ts`. A new screenshot goes through `serverSaveScreenshots(uid, shots, onSaved)`, and the trade is marked in `onSaved`.
- The export file is built as one string. Around 2,500 trades with screenshots, export fails with a message, and import would hit the same limit.
- Removed unused `utils/tradeQuery.ts` and `utils/tradeCache.ts`.

## Review fixes

Four low-severity findings, each code fix with a test that failed first.

- `AGENTS.md`, `backtester/README.md` and stale comments no longer describe a browser copy. The README says not to clear the browser database while an old-copies notice shows.
- Marking a trade as having screenshots is retried until it works or the trade or backtest is gone. Opening a backtest also marks closed trades whose screenshots are already on the server.
- An expanded trade says that its screenshots cannot be loaded while the server cannot be reached, and loads them when it is back.
- The server checks again, in the backtest's turn, that a trade is not deleted before it writes its screenshots.
