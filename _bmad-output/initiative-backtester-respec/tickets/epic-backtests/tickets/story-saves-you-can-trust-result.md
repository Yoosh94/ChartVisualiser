---
title: "Saves you can trust"
ticket: 1
status: built
interactive: true
review: "medium"
baseline_revision: "b839713c14f0acac5fe7811e8e6fc1a065fd6fca"
---

# Saves you can trust: result

Paths are relative to `backtester/`. "Live" is a scripted run of the real `npm start` on scratch data, scratch ports and separate headless browser profiles.

## Verification & AC Proof

| ID | Implementation | Executed Test / Command | Observed Result |
| --- | --- | --- | --- |
| E02-REQ-01 | `scripts/start.mjs` | Live | App and server start; playbooks appear. A crashed server is started again |
| E02-REQ-02 | `src/utils/serverStore.ts` (`run`, `retryUnsaved`), `src/components/ServerNotice.tsx` | `src/utils/serverStore.test.ts` (trade, tag, drawing, screenshot, delete), `src/store/playbooks.test.ts` (playbook add, edit, delete); live for a playbook edit | Error shows until saved, then goes. Trade, tag and drawing saves were not repeated live |
| E02-REQ-03 | `src/utils/playbookStore.ts` (`loadPlaybooks`), `src/store/useStore.ts` (`loadDrawings`) | `src/store/playbooks.test.ts`; live | Unsaved and refused changes stay on screen when lists reload |
| E02-REQ-04 | `src/utils/serverStatus.ts` (`checkServer`) | Live | "The server is not running" |
| E02-REQ-05 | `src/utils/playbookStore.ts`, `src/db/database.ts` | `src/store/playbooks.test.ts`; live | Browser table is empty; the other profile shows the edit |
| E02-REQ-06 | `src/utils/playbookStore.ts` (`movePlaybooksToServer`) | `src/store/playbooks.test.ts`; live | Missing and newer copied, deleted not; waits while the server is down or old |
| E02-REQ-07 | `server/docStore.mjs` (`put`), `server/index.mjs` | `server/docStore.test.mjs`; live | Older copy refused, first copy kept |
| E02-REQ-08 | `src/components/ServerNotice.tsx` | Live | "Reload the page to get the latest version" |
| E02-REQ-09 | `server/docStore.mjs` (`writeAtomic`) | `server/docStore.test.mjs` | Old record still readable after a write that did not finish. Simulated failure, not a killed process |
| E02-REQ-10 | `server/backup.mjs` | `server/backup.test.mjs`; live | One copy a day, a new one after midnight, a partial one is redone |
| E02-REQ-11 | `server/backup.mjs`, `/api/health` | `server/backup.test.mjs`; live | Error shows; a playbook edit still saves |
| E02-REQ-12 | `src/utils/importExport.ts` | `src/store/playbooks.test.ts`; live | Each playbook and trade once, link kept, in both cases |
| E02-REQ-41 | `src/utils/playbookStore.ts` (`playbookOf`, `mergedPlaybook`) | `src/store/playbooks.test.ts`; live | New name in both profiles; the old playbook does not return |
| INV-4 | Playbooks on the server with revisions | Live, two profiles | Same playbooks in both |
| INV-7 | New app against the old server | Live | App works; playbook edits are held and saved after the restart |
| OKR-2 | All of the above | - | NOT VERIFIED: needs use over time |
| High-risk check | `server/backup.mjs` | Live | 403 files equal byte for byte; a server started on a copy of the backup shows the same playbooks |

Checks: `npx vitest run` 385 passed; `npx tsc -b` exit 0; `npm run lint` 13 problems, all from before. Eleven deliberate breakages of the new code were each caught by a test.

## Rulings

- Importing a file brings back playbooks and trades deleted since the export. A returning trade gets a new uid derived from the old one, so importing twice still gives one.
- Trades link to playbooks by `playbookUid`. Linking an old trade does not change its `updatedAt`.
- A new app never saves playbooks to an older server; it says to restart instead.
- The browser asks before leaving a page with unsaved changes, because Vite reloads pages by itself after a restart.
- `npm start` uses a fixed port. Browser data belongs to one address, so another port would seem empty.

## Review

- **Level:** medium. Two fresh reviewers: server and start command; app and the contract between them.
- **Verdict:** nine findings, all confirmed and fixed. Two were high: the move could undo a rename made in the old app, and linking trades could overwrite edits another profile had not sent. The fixes were not reviewed again; tests that failed before them now pass.
- **Rejected findings:** none.
- **Coverage gaps:** Ctrl+C and closing the terminal window were not tried by hand. The change to `import_trades.py` was only compiled, not run.
