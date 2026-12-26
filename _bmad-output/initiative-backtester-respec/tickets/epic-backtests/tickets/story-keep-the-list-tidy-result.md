---
title: "Keep the list tidy"
ticket: 4
status: built
interactive: false
review: "none"
baseline_revision: "8042f16d133180f770ae9edeaf80b1f8e1603211"
---

# Keep the list tidy: result

Paths are relative to `backtester/`. "Live" is a scripted run of the real `npm start` on scratch data and ports, with separate headless browser contexts as the two Chrome profiles. "Client" is `src/store/keepListTidy.test.tsx`, "server" is `server/backtests.test.mjs`.

## Verification & AC Proof

| ID | Implementation (file:line) | Executed Test / Command | Observed Result |
| --- | --- | --- | --- |
| E02-REQ-36 | `src/store/useStore.ts:598`, `src/components/Backtest/BacktestList.tsx` | Client:109-155; live | The new name shows after a reload and in the other profile. If the other profile has the backtest open, its next step is refused with a message to reload, and the rename is kept |
| E02-REQ-37 | `BacktestList.tsx` | Client:156; live | Renaming shows one field, the name. The list offers nothing else to change |
| E02-REQ-38, delete | `src/utils/deleteBacktest.ts:37`, `src/utils/backtestStore.ts:132`, `server/backtests.mjs:78` | Client:190; server:175; live | A closed trade with real screenshots, an open trade and a box are gone from the server and both profiles. Playbook statistics go from 2 to 1 |
| E02-REQ-38, cancel | `deleteBacktest.ts:37` | Client:172; live | Asks `Delete "Renamed" with its 2 trades and 1 drawing? This cannot be undone.` Cancelled, no file changes |
| E02-REQ-46 | `server/backtests.mjs:110` (`recover`) | Server:185, stopped before each file is written or removed; live, server process killed twice | Killed with 547 of 1,500 trades marked, then with 1,251 screenshots left. After the next start all is gone |
| E02-REQ-47, saves | `server/backtests.mjs:141,161,169`, `src/utils/serverStore.ts` | Server:227,243; client:340,383; live | The second profile steps, closes a trade, places one and draws: a message shows and no file changes. Direct requests for the replay place, drawings, trades and screenshots answer 409. The backtest does not return after two reloads of each profile |
| E02-REQ-47, statistics | `src/store/useStore.ts:1544`, `src/utils/tradeCache.ts:51` | Client:340,396; live | The second profile's copies are gone after its first refused save, and its statistics do not count them |
| E02-REQ-50 | `src/utils/importExport.ts` (unchanged) | `src/store/backtests.test.tsx`, "adds a copy when the backtest was deleted" | A working copy with its trade; the original stays deleted |
| E02-REQ-52 | `deleteBacktest.ts:20` (`recordsHere`) | Client:224,237; live | The new backup holds every file of the backtest as it was. If the backup fails, nothing is deleted |
| E02-REQ-39 | `src/utils/backtestStore.ts` (`loadBacktests`) | Client:329 | A playbook that only the deleted backtest used can be deleted |
| INV-4 | One server record per backtest, with a revision | As REQ-36 and REQ-47 | Both profiles agree |
| INV-7 | `STORE_VERSION` 5 in `server/index.mjs` and `src/utils/serverStatus.ts` | Client:237; live, new app on the previous server | Rename and Delete say that the server is older. Nothing changes |
| OKR-3 | - | - | NOT VERIFIED: needs use |
| Must not change: other backtests, playbooks, EMAs, backups | `server/backtests.mjs:78` | Server:175; live | Earlier backups are unchanged. EMAs in the server test only |
| High-risk check | `server/backtests.mjs:78` | Live, twice | Every file that is not the deleted backtest's is the same byte for byte: 44 files after a normal delete, 643 after a delete that was killed twice |

Final checks: `npx vitest run` 509 passed in 33 files; `npx tsc -b` clean; `npx eslint .` 13 problems, the same as before the story. Both live scripts passed with no unexpected console errors (refused saves and stopped servers, caused on purpose, log errors that the scripts ignore). Of 26 deliberate breaks in the code, 19 failed a test at once, 6 did after the tests were strengthened, and 1 showed code that was not needed, which was removed.

## Rulings

- The delete counts at one moment: when the backtest's file is saved with `deletedAt`. The server then marks its trades and removes screenshots and drawings, and finishes this at start-up. The marked files of the backtest and its trades stay.
- A delete follows the revision rule. If another window changes the backtest or its drawings after the question was asked, it is not deleted and the user is told to try again. The drawings were added in Review fixes. While the other window is on auto-play, a delete may need several tries.
- Rename and Delete first read the backtest again, so an old list does not cause a refusal or a wrong count.
- A page that had the backtest open keeps it on screen (E02-REQ-03) and is told that it was deleted. After its first refused save it sends no more for that backtest.
- Screenshots now name their backtest, so that the server can refuse them, or remove them, when it never got their trade.
- Every delete makes a full backup, as AGENTS.md asks. Backups are never removed automatically, so each one uses disk space.
- `DELETE /api/store/backtests/<uid>` is refused, because the marker must stay.

## Gaps

- The second profile's trades were placed and closed through the store in the live script, not by clicking.
- A second profile that has the backtest open and saves nothing still counts its trades until it goes back to the list or reloads.
- Screenshots that only the other profile's browser holds are not in the backup. They go when that profile next loads.
- Deleting 300 trades took about 2 s here. With several thousand, the answer may take longer than the app's 15 s limit; the app then checks the list to see whether the delete counted. That check is tested for a lost answer, not with that many trades.

## Review fixes

The review of the whole epic found these after the story was built. Each has a test that failed first.

- E02-REQ-52: a drawing that the other profile saved between the backup and the delete was removed without being in a backup. The delete now carries the revision of the drawings it was made from, and the server refuses it with 409 if they are newer (`save` in `server/backtests.mjs`). Tests: server and client.
- One locked file of a deleted backtest no longer stops the list of trades. A trade that could not be marked as deleted still does, because the list would be wrong (`settle` in `server/backtests.mjs`).
- Cancelling a rename, by button or Escape, clears its message.

Ruling: `STORE_VERSION` stays 5. Version 5 has never been on `main`, where the server is version 2, so no server of the user's can be a version 5 without this check. A delete without a drawings revision is still accepted.
