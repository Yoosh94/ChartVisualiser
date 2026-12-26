---
id: 2
type: story
title: "Start a backtest and pick it up later"
parent: epic-backtests
covers: [E02-REQ-13, E02-REQ-14, E02-REQ-15, E02-REQ-16, E02-REQ-17, E02-REQ-18, E02-REQ-19, E02-REQ-20, E02-REQ-21, E02-REQ-22, E02-REQ-23, E02-REQ-24, E02-REQ-25, E02-REQ-26, E02-REQ-27, E02-REQ-39, E02-REQ-40, E02-REQ-42, E02-REQ-48, E02-REQ-50, E02-REQ-52, E02-REQ-53]
okrs: [OKR-2, OKR-3]
invariants: [INV-1, INV-2, INV-3, INV-4, INV-7]
context: [_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md]
after: [1, "1.2", "1.3"]
refined: true
hitl: false
risk: high
---

# Start a backtest and pick it up later

## Description

The user can stop a backtest and carry on later from the same minute. Today the replay position is not saved, and stopping drops an open trade from the screen.

- **Starting:** the user gives a name, instrument, playbook, start date and commission. These belong to the backtest from then on.
- **Returning:** the app opens on a list of backtests. Opening one restores its minute and its open trade or waiting order, from either Chrome profile.
- **Trades:** each trade belongs to one backtest. Trades that belong to none are removed, after a backup.
- **Export file:** it now includes backtests. Importing one always adds a copy.

## Requirements

- **E02-REQ-13 — Start form:** WHEN the user starts a backtest, the app shall ask for a name, instrument, playbook, start date, and commission in US dollars per lot, round trip.
- **E02-REQ-14 — Incomplete form:** IF an answer is missing, the commission is below zero, or no prices exist on or after the start date, THEN the app shall say what to correct without creating the backtest.
- **E02-REQ-15 — First minute:** WHEN a backtest is created, the app shall open replay at the start of the first date with prices on or after the start date, in the selected time zone.
- **E02-REQ-16 — List first:** WHEN the app opens, the app shall show the list of backtests with each one's name, instrument, playbook, and the date and time replay has reached.
- **E02-REQ-17 — Place saved:** WHEN the replay time changes, the app shall save it on the open backtest.
- **E02-REQ-18 (OKR-2) — Same minute:** WHEN the user opens a saved backtest, the app shall show its instrument at its saved replay time.
- **E02-REQ-19 — Open trade restored:** WHEN the user opens a backtest that has an open trade or a waiting order, the app shall restore it exactly as it was at the saved replay time.
- **E02-REQ-20 — Trade and place agree:** IF the app closes while replay is moving, THEN the reopened backtest shall show its replay time and its trades as they were at the same minute.
- **E02-REQ-21 — Own trades:** WHILE a backtest is open, the app shall show only that backtest's trades on the charts and in the trade list.
- **E02-REQ-22 — Fixed instrument and playbook:** The app shall keep every trade in a backtest on that backtest's instrument and playbook.
- **E02-REQ-23 — Switching:** WHEN the user switches to another backtest, the app shall leave the first one at its replay time with its trades unchanged.
- **E02-REQ-24 — No loose trades:** WHILE no backtest is open, the app shall not place a trade.
- **E02-REQ-53 — No backtest, no trades:** WHILE no backtest is open, the app shall show no trades on the charts or in the trade list.
- **E02-REQ-25 — Other profile:** WHEN the user opens a backtest in the other Chrome profile, the app shall show the replay time and trades last saved from either profile.
- **E02-REQ-26 — Outdated backtest refused:** IF the other profile has changed a backtest since this one last loaded or saved it, THEN the server shall refuse this profile's changes to its replay time and trades.
- **E02-REQ-42 — Refused means refused:** The app shall not send a refused change again after a reload.
- **E02-REQ-27 (OKR-3) — Details kept for results:** The app shall keep the playbook and commission on each saved backtest.
- **E02-REQ-39 — Playbook in use:** IF the user deletes a playbook that a backtest uses, THEN the app shall keep the playbook and name the backtests that use it.
- **E02-REQ-40 — Backtests in the export file:** WHEN the user exports and then imports a file, the app shall restore every backtest in it with its replay time and trades.
- **E02-REQ-50 — Import adds a copy:** WHEN an imported file holds a backtest, the app shall add it as a new backtest without changing any existing one.
- **E02-REQ-52 — Backup before removal:** IF a new backup holding every record about to be removed cannot be made, including records only that Chrome profile holds, THEN the app shall not remove them.
- **E02-REQ-48 — Loose trades removed:** WHEN a Chrome profile first opens story 2's version, the app shall delete every trade that has no backtest recorded on it, with its screenshots, from that profile and the server.

## Invariants & Boundaries

- Binding invariants: `INV-1` (UTC storage), `INV-2` (One chart time zone), `INV-3` (No future candles), `INV-4` (Shared data), `INV-7` (Always working)
- Must not change: How replay moves, when orders fill, and how results are calculated.
- Must not change: Playbook statistics and the Strategy Builder keep covering all trades.
- Must not change: Markers for deleted trades stay on the server, so the other profile does not send those trades back.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E02-REQ-13 | Start a backtest on gold with playbook raja banks, 4 November 2024, commission 7 | It is created with those details | Live app |
| E02-REQ-14 | Leave the name empty; then commission -1; then a start date after the last price | No backtest is created, and the app says what to correct each time | Automated test |
| E02-REQ-15 | Gold, Sydney time, start date Sunday 3 November 2024 | Replay opens at the start of Monday 4 November | Automated test |
| E02-REQ-15, E02-REQ-18 | Create that backtest, close the tab without stepping, look at the list, then open it | The list and the chart both show the start of Monday 4 November, not Saturday 2 November | Automated test and live app |
| E02-REQ-16 | Open the app with two saved backtests | The list shows each one's name, instrument, playbook and replay time in the selected time zone | Live app |
| E02-REQ-17, E02-REQ-18 | Move replay to 14:37, close the tab, open the backtest | The last minute shown is 14:36–14:37, on the right instrument | Automated test and live app |
| E02-REQ-19 | An open trade with a moved stop, a partial close and an addition; then a waiting order. Close the tab and reopen | Stop, target, open size, actions and best and worst price so far are unchanged | Automated test |
| E02-REQ-20 | Stop saving between the trade and the replay time, for a fill, a partial close and a stop hit; reopen | Trade and replay time are from the same minute | Automated test |
| E02-REQ-21, E02-REQ-23 | Two gold backtests on the same dates, each with trades; switch between them | Each shows only its own trades, at its own minute | Automated test and live app |
| E02-REQ-22 | Place a trade, then edit it in the trade list | It has the backtest's instrument and playbook, and neither can be changed | Live app |
| E02-REQ-24 | No backtest open; press L, then S | No trade can be placed | Automated test |
| E02-REQ-53 | Saved backtests with trades, none open; open the trade list | The list is empty and the chart shows no trades | Automated test and live app |
| E02-REQ-25 | Fill an order and partly close it in one profile; open the backtest in the other | Same minute and same open trade | Live app |
| E02-REQ-26, E02-REQ-42 | A backtest with an open trade is open in both profiles. Step replay in the first. In the second, step, then close the trade, then reload | Both changes are refused with a message to reload. After the reload the first profile's version shows, with the trade open, and stays | Automated test and live app |
| E02-REQ-27 | Read a saved backtest | It holds its playbook and commission | Automated test |
| E02-REQ-39 | Delete a playbook that two backtests use | It stays, and the message names both backtests | Automated test |
| E02-REQ-40 | Export, then import into an empty data folder in a fresh Chrome profile | Both backtests appear with the same replay times and trades | Automated test and live app |
| E02-REQ-50 | Import a file whose backtest still exists; then one whose backtest was deleted | A second, separate backtest appears each time. Changing the copy leaves the original unchanged | Automated test |
| E02-REQ-50 | Import a file whose backtest and playbook were both deleted | The copy appears, with its playbook created again | Automated test |
| E02-REQ-40 | Import an older file with trades that have no backtest | They are not imported, and the app says how many were left out | Automated test |
| E02-REQ-48 | Trades without a backtest on the server and in both profiles; open the app in each | They are gone from both and stay gone after a reload. Trades in backtests remain | Automated test |
| E02-REQ-48 | Trades in backtests, and the list of backtests cannot be loaded | No trade in a backtest is deleted | Automated test |
| E02-REQ-52 | A trade held only in one profile, added after today's daily backup; open the app | A new backup holds that trade before it is deleted | Automated test |
| E02-REQ-52 | The same, with a backup folder that cannot be written | No trade is deleted, and an error shows | Automated test |

Verify: Start two gold backtests, partly close a trade in the first, switch to the second, then open the first in the other Chrome profile: same minute, same open trade, and none of the second's trades. Exporting, then importing into an empty data folder in a fresh Chrome profile, adds a copy of both.

## References

- parent — {project-root}/_bmad-output/initiative-backtester-respec/tickets/epic-backtests/epic-backtests.md, section Requirements
- architecture — {project-root}/_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md, section Invariants and decisions (AD-1, AD-2, AD-3, AD-4, AD-7, AD-10)

## Notes

- Assumption: replay starts at the beginning of the start date. The user skips to a later time as today.
- Assumption: the user can go back to before the start date, as today.
- High-risk check: on gold, auto-play a week with an open trade, close the tab mid-run, reopen and finish. The result equals the same run without a break.
- Save backtests with the rules from story 1: add the collection to VERSIONED in backtester/server/index.mjs and use the versioned calls in src/utils/serverStore.ts; playbookStore.ts is the example. Trades link to playbooks by playbookUid.
- Decision: 2026-12-26, the playbook is chosen for every trade, not for the backtest (user). This story was built before that. Story 5 replaces the playbook part of E02-REQ-13, 16, 22, 27 and 39; the wording above is what was built.
