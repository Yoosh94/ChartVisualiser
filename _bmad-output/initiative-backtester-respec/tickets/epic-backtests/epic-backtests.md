---
type: epic
title: "Backtests"
parent: "initiative-backtester-respec"
covers: [CAP-8]
okrs: [OKR-2, OKR-3]
invariants: [INV-1, INV-2, INV-3, INV-4, INV-7]
sources:
  - _bmad-output/initiative-backtester-respec/initiative-backtester-respec.md
  - _bmad-output/initiative-backtester-respec/prd-backtester-respec/prd-backtester-respec.md
companions:
  - _bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md
refined: true
risk: high
status: done
---

# Backtests

## Description

The user starts a named backtest, leaves it, and comes back to the same minute with its open trades still there. Each backtest keeps its own trades, drawings and place, saved on the server with visible errors and a daily backup.

## Outcome

The user leaves a backtest and picks it up later exactly where they stopped.

## OKRs

| ID | Measure | It worked when | How Measured |
| --- | --- | --- | --- |
| OKR-2 | Recording a trade is easy | The user places a trade and writes its notes without leaving the chart | Ask the user |
| OKR-3 | Risk is an informed choice | For any setup, the user can see its past results before deciding what to risk | Ask the user |

## Invariants

- **INV-1 — UTC storage:** The app shall store every time in UTC.
- **INV-2 — One chart time zone:** The app shall show every time on screen in the selected time zone.
- **INV-3 — No future candles:** The app shall not show price data later than the replay time.
- **INV-4 — Shared data:** The app shall save backtests, trades, notes and tags through the local server, so both Chrome profiles see them.
- **INV-7 — Always working:** The app shall stay usable after every change.

## Requirements

Saves you can trust (story 1):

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

Start a backtest and pick it up later (story 2):

- **E02-REQ-13 — Start form:** WHEN the user starts a backtest, the app shall ask for a name, instrument, start date, and commission in US dollars per lot, round trip.
- **E02-REQ-14 — Incomplete form:** IF an answer is missing, the commission is below zero, or no prices exist on or after the start date, THEN the app shall say what to correct without creating the backtest.
- **E02-REQ-15 — First minute:** WHEN a backtest is created, the app shall open replay at the start of the first date with prices on or after the start date, in the selected time zone.
- **E02-REQ-16 — List first:** WHEN the app opens, the app shall show the list of backtests with each one's name, instrument, and the date and time replay has reached.
- **E02-REQ-17 — Place saved:** WHEN the replay time changes, the app shall save it on the open backtest.
- **E02-REQ-18 (OKR-2) — Same minute:** WHEN the user opens a saved backtest, the app shall show its instrument at its saved replay time.
- **E02-REQ-19 — Open trade restored:** WHEN the user opens a backtest that has an open trade or a waiting order, the app shall restore it exactly as it was at the saved replay time.
- **E02-REQ-20 — Trade and place agree:** IF the app closes while replay is moving, THEN the reopened backtest shall show its replay time and its trades as they were at the same minute.
- **E02-REQ-21 — Own trades:** WHILE a backtest is open, the app shall show only that backtest's trades on the charts and in the trade list.
- **E02-REQ-22 — Fixed instrument:** The app shall keep every trade in a backtest on that backtest's instrument.
- **E02-REQ-23 — Switching:** WHEN the user switches to another backtest, the app shall leave the first one at its replay time with its trades unchanged.
- **E02-REQ-24 — No loose trades:** WHILE no backtest is open, the app shall not place a trade.
- **E02-REQ-53 — No backtest, no trades:** WHILE no backtest is open, the app shall show no trades on the charts or in the trade list.
- **E02-REQ-25 — Other profile:** WHEN the user opens a backtest in the other Chrome profile, the app shall show the replay time and trades last saved from either profile.
- **E02-REQ-26 — Outdated backtest refused:** IF the other profile has changed a backtest since this one last loaded or saved it, THEN the server shall refuse this profile's changes to its replay time and trades.
- **E02-REQ-42 — Refused means refused:** The app shall not send a refused change again after a reload.
- **E02-REQ-27 (OKR-3) — Details kept for results:** The app shall keep the commission on each saved backtest and the playbook on each saved trade.
- **E02-REQ-39 — Playbook in use:** IF the user deletes a playbook that a trade uses, THEN the app shall keep the playbook and name the backtests that hold those trades.
- **E02-REQ-40 — Backtests in the export file:** WHEN the user exports and then imports a file, the app shall restore every backtest in it with its replay time and trades.
- **E02-REQ-50 — Import adds a copy:** WHEN an imported file holds a backtest, the app shall add it as a new backtest without changing any existing one.
- **E02-REQ-52 — Backup before removal:** IF a new backup holding every record about to be removed cannot be made, including records only that Chrome profile holds, THEN the app shall not remove them.
- **E02-REQ-48 — Loose trades removed:** WHEN a Chrome profile first opens story 2's version, the app shall delete every trade that has no backtest recorded on it, with its screenshots, from that profile and the server.

Each backtest keeps its own drawings (story 3):

- **E02-REQ-28 — Own drawings:** WHILE a backtest is open, the app shall show only that backtest's drawings.
- **E02-REQ-30 — Hidden until reached:** WHILE the replay time is before a drawing's earliest point, the app shall hide that drawing on the charts and in the drawings panel.
- **E02-REQ-31 — Other backtests' drawings are safe:** The app shall not change, delete or use for trade tags a drawing that belongs to another backtest.
- **E02-REQ-51 — Clear all:** WHEN the user clears all drawings, the app shall delete every drawing in the open backtest, including those hidden by E02-REQ-30.
- **E02-REQ-49 — Loose drawings removed:** WHEN a Chrome profile first opens story 3's version, the app shall delete every drawing that has no backtest recorded on it, from that profile and the server, under the rule in E02-REQ-52.
- **E02-REQ-32 — Drawings on the server:** The app shall keep the only saved copy of each drawing on the server.
- **E02-REQ-33 — Outdated drawings refused:** IF the other profile has changed a backtest's drawings since this one last loaded or saved them, THEN the server shall refuse this profile's drawing changes.
- **E02-REQ-44 — Drawings survive a switch:** WHEN the user switches backtest straight after drawing, the app shall save that drawing on the backtest it was drawn in.
- **E02-REQ-34 — EMAs kept apart:** The app shall keep each instrument's EMA settings when the user switches backtest or clears drawings.
- **E02-REQ-45 — EMAs carried over:** WHEN this change is first used, the app shall keep the EMA settings already saved for each instrument.
- **E02-REQ-35 — Drawings in the export file:** WHEN the user exports and then imports a file, the app shall restore every drawing in it on its own backtest's copy.

Keep the list tidy (story 4):

- **E02-REQ-36 — Rename:** WHEN the user renames a backtest, the app shall show the new name in the list.
- **E02-REQ-37 — Fixed details:** The app shall not offer to change a started backtest's instrument, start date or commission.
- **E02-REQ-38 — Delete:** WHEN the user confirms deleting a backtest, the app shall delete it with its trades, their screenshots and its drawings, in both Chrome profiles.
- **E02-REQ-46 — Interrupted delete:** IF a delete is interrupted, THEN the server shall finish it when it next starts.
- **E02-REQ-47 — Deleted stays deleted:** IF a Chrome profile saves to a deleted backtest, THEN the server shall refuse the save.

Choose a playbook for every trade (story 5, which also changes E02-REQ-13, 16, 22, 27, 37 and 39 in the finished code):

- **E02-REQ-54 — Playbook on every trade:** WHEN the user places a trade, the app shall ask which playbook it belongs to.
- **E02-REQ-55 — No playbook, no trade:** IF no playbook is chosen, THEN the app shall say that one is needed without placing the trade.
- **E02-REQ-56 — Earlier trades keep theirs:** WHEN this change is first used, the app shall keep every saved trade on the playbook it already has.
- **E02-REQ-57 — Playbook kept on import:** WHEN an imported file holds a backtest, the app shall keep each of its trades on that trade's own playbook.
- **E02-REQ-58 — Change it later:** WHEN the user chooses another playbook for a placed trade, the app shall move that trade to it.

## Story Coverage Matrix

| Story | Chunky Vertical Slice | Requirements Covered | Binding Invariants | OKRs Moved |
| --- | --- | --- | --- | --- |
| **S1** | Saves you can trust | E02-REQ-01 to E02-REQ-12, E02-REQ-41 | INV-4, INV-7 | OKR-2 |
| **S2** | Start a backtest and pick it up later | E02-REQ-13 to E02-REQ-27, E02-REQ-39, E02-REQ-40, E02-REQ-42, E02-REQ-48, E02-REQ-50, E02-REQ-52, E02-REQ-53 | INV-1, INV-2, INV-3, INV-4, INV-7 | OKR-2, OKR-3 |
| **S3** | Each backtest keeps its own drawings | E02-REQ-28, E02-REQ-30 to E02-REQ-35, E02-REQ-44, E02-REQ-45, E02-REQ-49, E02-REQ-51 | INV-1, INV-3, INV-4, INV-7 | OKR-2 |
| **S4** | Keep the list tidy | E02-REQ-36 to E02-REQ-38, E02-REQ-46, E02-REQ-47 | INV-4, INV-7 | OKR-3 |
| **S5** | Choose a playbook for every trade | E02-REQ-54 to E02-REQ-58, and the new wording of E02-REQ-13, E02-REQ-16, E02-REQ-22, E02-REQ-27, E02-REQ-37, E02-REQ-39 | INV-4, INV-7 | OKR-3 |

## Done when

- The user starts a backtest with a name, instrument, start date and commission in US dollars per lot, round trip.
- The user chooses a playbook for every trade, and one backtest holds trades of two playbooks.
- INV-4, AD-1: a backtest started in one Chrome profile opens in the other at the same minute, with the same trades and drawings.
- The user switches between two backtests, and each keeps its own trades and place.
- The user sees only the drawings of the open backtest, and none that replay has not reached.
- With the server stopped, a save shows an error; a save from an outdated copy is refused with a message to reload.
- One command starts the app and server, and a daily backup appears outside the repo.

## Boundaries

- Non-goal: a starting balance.
- Non-goal: showing drawings from other backtests.
- Non-goal: more than one instrument in a backtest.
- Non-goal: using commission in results; owner: epic-compare-what-works.
- Non-goal: comparing results by backtest; playbook statistics and the Strategy Builder keep covering all trades; owner: epic-compare-what-works.
- Non-goal: several open trades at once, and moving trades and screenshots off the browser database; owner: epic-place-trades-on-the-chart.
- Non-goal: screenshots in the export file, which leaves them out today; owner: epic-place-trades-on-the-chart.
- Touch point: tag definitions keep today's sync; owner: epic-notes-become-tags.
- Touch point: chart layout, time zone and saved skip times stay as they are, per Chrome profile.

## References

- parent — {project-root}/_bmad-output/initiative-backtester-respec/initiative-backtester-respec.md, section Capabilities
- prd — {project-root}/_bmad-output/initiative-backtester-respec/prd-backtester-respec/prd-backtester-respec.md, section Epic map, E02
- architecture — {project-root}/_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md, section Invariants and decisions (AD-1, AD-2, AD-3, AD-4, AD-9, AD-10)

## Notes

- Decision: 2026-12-26, the app opens on a list of backtests (user).
- Decision: 2026-12-26, deleting a backtest deletes its trades and drawings (user).
- Decision: 2026-12-26, only a backtest's name can change after it starts (user).
- Decision: 2026-12-26, a drawing stays hidden until replay reaches its start time (user).
- Assumption: this epic links today's trade record to a backtest. E03 then replaces that record.
- Assumption: a playbook that a trade uses cannot be deleted. Deleted trades do not count.
- Assumption: backups are never deleted automatically.
- Decision: 2026-12-26, importing a backtest always adds a copy, also when the original was deleted (user).
- Decision: 2026-12-26, drawings from other backtests are never shown (user). This replaces the PRD's choice to show all drawings for the instrument.
- Decision: 2026-12-26, trades and drawings that belong to no backtest are removed (user). The server held none that day; browser copies and anything made before stories 2 and 3 are removed when each story is first used.
- Decision: 2026-12-26, Clear all also deletes drawings that replay has not reached (user).
- Decision: 2026-12-26, four stories in one ordered lane, because they change the same store and server code. Saving comes first because every later story relies on it.
- Assumption: drawing and placing trades need an open backtest.
- Assumption: a trade in an older export file that belongs to no backtest is not imported, and the app says how many were left out.
- Dropped: E02-REQ-29 (all drawings) and E02-REQ-43 (earlier trades in the list), 2026-12-26 (user).
- Decision: 2026-12-26, no trades show while no backtest is open (user).
- Decision: 2026-12-26, the user chooses a playbook for every trade, not when starting a backtest (user). This replaces one playbook per backtest. Stories 2 and 4 were already built to the old rule, so story 5 changes that code.
- Decision: 2026-12-26, story 5 comes last in this epic, because it changes code from stories 2 and 4. It comes before epic-place-trades-on-the-chart, which keeps the rule in its new trade tool.
- Assumption: a waiting order needs a playbook too, chosen before it is placed.
- Assumption: no playbook is chosen in advance, so that each choice is deliberate.
- Decision: 2026-12-26, the user can change a trade's playbook after placing it (user).
- Assumption: this covers waiting, open and closed trades, and a trade can never be left without a playbook.
