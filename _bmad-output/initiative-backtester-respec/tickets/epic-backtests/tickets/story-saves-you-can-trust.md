---
id: 1
type: story
title: "Saves you can trust"
parent: epic-backtests
covers: [E02-REQ-01, E02-REQ-02, E02-REQ-03, E02-REQ-04, E02-REQ-05, E02-REQ-06, E02-REQ-07, E02-REQ-08, E02-REQ-09, E02-REQ-10, E02-REQ-11, E02-REQ-12, E02-REQ-41]
okrs: [OKR-2]
invariants: [INV-4, INV-7]
context: [_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md]
after: []
refined: true
hitl: false
risk: high
---

# Saves you can trust

## Description

Work is no longer lost without a message. Today a failed save says nothing, and each Chrome profile keeps its own copy of the data.

- **Starting:** one command starts the app and its server.
- **Saving:** a failed save shows an error. If the other Chrome profile saved a newer copy, the older one is refused and the app asks the user to reload.
- **Backups:** the server copies all saved data to a dated folder outside the repo each day.
- **Playbooks:** these move first. The server holds the only saved copy, and later stories move other records the same way.

## Requirements

- **E02-REQ-01 — One command:** WHEN the user runs the start command, the computer shall start both the app and its server.
- **E02-REQ-02 — Failed save shown:** IF any save to the server fails, THEN the app shall show an error until that change is saved.
- **E02-REQ-03 — Nothing lost from the screen:** IF a save fails or is refused, THEN the app shall keep the unsaved change on screen until the user reloads.
- **E02-REQ-04 — Server not running:** IF the app opens and cannot reach the server, THEN the app shall say that the server is not running.
- **E02-REQ-05 — Playbooks on the server:** The app shall keep the only saved copy of each playbook on the server.
- **E02-REQ-06 — Playbooks carried over:** WHEN a Chrome profile first reaches the server after this change, the app shall copy to the server each playbook that is missing there or newer in that profile, except those the user deleted.
- **E02-REQ-07 — Outdated playbook refused:** IF a playbook save comes from an older copy than the server holds, THEN the server shall refuse it.
- **E02-REQ-08 — Told to reload:** WHEN the server refuses an outdated save, the app shall tell the user to reload.
- **E02-REQ-09 — Interrupted save:** IF the server stops during a save, THEN the server shall still hold a readable copy of that record when it restarts.
- **E02-REQ-10 — Daily backup:** WHILE the server is running, the server shall copy all saved data to a new dated folder outside the repo once each calendar day.
- **E02-REQ-11 — Backup failed:** IF the daily backup fails, THEN the app shall show an error.
- **E02-REQ-12 — Playbooks in the export file:** WHEN the user exports and then imports a file, the app shall hold each playbook and trade in it once, with the trades still linked to their playbooks.
- **E02-REQ-41 — Playbook links kept:** WHEN a playbook moves to the server or is renamed, the app shall keep its trades linked to it.

## Invariants & Boundaries

- Binding invariants: `INV-4` (Shared data), `INV-7` (Always working)
- Must not change: Trades, tags and drawings keep today's way of saving, apart from showing failed saves.
- Must not change: The live data folder during tests; use a scratch one.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E02-REQ-01 | Run the start command, open the app | The app loads and playbooks appear | Live app |
| E02-REQ-02 | Stop the server, then save a playbook, a trade, a tag and a drawing | An error shows for each. After the server restarts and the change is saved, the error goes | Automated test and live app |
| E02-REQ-02 | Stop the server, then delete a playbook | An error shows until the delete reaches the server | Automated test |
| E02-REQ-03 | Stop the server, edit a playbook's rules, save | The new text is still on screen | Live app |
| E02-REQ-04 | Open the app with the server stopped | A message says the server is not running | Live app |
| E02-REQ-05 | Edit a playbook in one Chrome profile, reload the other | The edit shows in the other, and no playbook is saved in the browser database | Automated test and live app |
| E02-REQ-06 | One profile holds a new playbook, a newer edit and a deleted playbook; the first load happens with the server stopped, then it starts | The new playbook and the edit reach the server. The deleted one does not return | Automated test |
| E02-REQ-07, E02-REQ-08 | Both profiles open the same playbook; save in one, then the other | The second save is refused, the server keeps the first, and the app says to reload | Automated test and live app |
| E02-REQ-09 | Stop the server partway through writing a record, restart | The record is readable, as its old or new version | Automated test |
| E02-REQ-10 | Start the server twice on one day, then keep it running past midnight | One dated copy for each day, matching the saved data | Automated test |
| E02-REQ-10 | Stop the server partway through a backup, restart the same day | A complete copy for that day exists, and the partial one does not count | Automated test |
| E02-REQ-11 | Backup folder cannot be written | The app shows an error, and saving still works | Automated test |
| E02-REQ-12 | Export, then import into the same data; then into an empty data folder in a fresh Chrome profile | Each playbook and trade exists once, and the links are kept | Automated test |
| E02-REQ-41 | Rename a playbook that has trades, then load both Chrome profiles | Its trades show the new name in both, and the old playbook does not return | Automated test |

Verify: Start the app with one command and see today's backup outside the repo. Stop the server, edit a playbook and see an error; edit the same playbook in both Chrome profiles and see the older copy refused.

## References

- parent — {project-root}/_bmad-output/initiative-backtester-respec/tickets/epic-backtests/epic-backtests.md, section Requirements
- architecture — {project-root}/_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md, section Invariants and decisions (AD-1, AD-2, AD-9, AD-10)

## Notes

- Assumption: the day of a backup is the computer's local day.
- Assumption: backups go beside the backup made on 2026-12-24, in ChartVisualiser-backups. Backups of a scratch data folder never go there.
- High-risk check: compare a backup of a scratch data folder with the original, file by file, then start the server on the backup and see the same playbooks.
- Assumption: after a failed save, the app keeps trying until it succeeds or the user reloads.
- Assumption: when an imported playbook already exists on the server, the server's version stays.
