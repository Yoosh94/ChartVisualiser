---
id: 4
type: story
title: "Keep the list tidy"
parent: epic-backtests
covers: [E02-REQ-36, E02-REQ-37, E02-REQ-38, E02-REQ-46, E02-REQ-47]
okrs: [OKR-3]
invariants: [INV-4, INV-7]
context: [_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md]
after: [2, 3]
refined: true
hitl: false
risk: high
---

# Keep the list tidy

## Description

The user can correct a backtest's name and remove backtests they no longer want.

- **Renaming:** only the name can change. Instrument, playbook, start date and commission stay fixed, so results stay comparable.
- **Deleting:** after a confirmation, the backtest goes with its trades, their screenshots and its drawings. It does not come back from the other Chrome profile.

## Requirements

- **E02-REQ-36 — Rename:** WHEN the user renames a backtest, the app shall show the new name in the list.
- **E02-REQ-37 — Fixed details:** The app shall not offer to change a started backtest's instrument, playbook, start date or commission.
- **E02-REQ-38 — Delete:** WHEN the user confirms deleting a backtest, the app shall delete it with its trades, their screenshots and its drawings, in both Chrome profiles.
- **E02-REQ-46 — Interrupted delete:** IF a delete is interrupted, THEN the server shall finish it when it next starts.
- **E02-REQ-47 — Deleted stays deleted:** IF a Chrome profile saves to a deleted backtest, THEN the server shall refuse the save.

## Invariants & Boundaries

- Binding invariants: `INV-4` (Shared data), `INV-7` (Always working)
- Must not change: Other backtests and their trades and drawings.
- Must not change: Playbooks, EMA settings and earlier backups.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E02-REQ-36 | Rename a backtest, reload, then open the other Chrome profile | The new name shows in both lists | Automated test and live app |
| E02-REQ-37 | Look at a started backtest's details | Only the name can be changed | Live app |
| E02-REQ-38 | Delete a backtest that has closed trades, screenshots, an open trade and drawings; load both profiles | All of it is gone from both, and its trades no longer count in playbook statistics | Automated test and live app |
| E02-REQ-38 | Press Delete, then cancel | Nothing changes | Live app |
| E02-REQ-46 | Stop the server partway through a delete, restart | Nothing of that backtest remains, and other backtests are complete | Automated test |
| E02-REQ-47 | A backtest is open in the second profile while the first deletes it; the second then steps replay, closes a trade, draws, and reloads | Each save is refused with a message, and the backtest does not return | Automated test and live app |
| E02-REQ-47 | The same second profile opens playbook statistics | The deleted backtest's trades are not counted | Automated test |

Verify: Rename one backtest and delete another: the deleted one, its trades and its drawings are gone in both Chrome profiles and stay gone after a reload.

## References

- parent — {project-root}/_bmad-output/initiative-backtester-respec/tickets/epic-backtests/epic-backtests.md, section Requirements
- architecture — {project-root}/_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md, section Invariants and decisions (AD-1, AD-2, AD-10)

## Notes

- Assumption: the confirmation says how many trades will be deleted.
- High-risk check: delete one of two gold backtests in a scratch data folder and compare the other's files before and after; they are identical.
- From 2.2: rename and delete go through the versioned save in src/utils/backtestStore.ts; keep the backtest's file with a deletedAt marker (a missing file lets an old page save it again), leave it out in loadBacktests, delete its trades through tradeChanges, and call backUpBeforeRemoval in src/utils/backups.ts first.
- From 2.3: a backtest's drawings are saved on the server as backtest-drawings/<backtest uid>, versioned, through saveDrawings in src/utils/backtestStore.ts; the server does not check that the backtest exists, so deleting one must also remove its drawings and refuse late saves of them; EMAs are per instrument in emas/<symbol> and stay.
- Decision: 2026-12-26, the playbook is chosen for every trade, not for the backtest (user). This story was built before that. Story 5 replaces the playbook part of E02-REQ-37; the wording above is what was built.
