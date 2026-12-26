---
id: 5
type: story
title: "Choose a playbook for every trade"
parent: epic-backtests
covers: [E02-REQ-13, E02-REQ-16, E02-REQ-22, E02-REQ-27, E02-REQ-37, E02-REQ-39, E02-REQ-54, E02-REQ-55, E02-REQ-56, E02-REQ-57, E02-REQ-58]
okrs: [OKR-3]
invariants: [INV-4, INV-7]
context: [_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md]
after: [2, 4]
refined: true
hitl: false
risk: medium
---

# Choose a playbook for every trade

## Description

The user wants to choose the playbook for each trade, not for the whole backtest. Today it is chosen once, when the backtest starts, and copied to every trade.

- **Starting a backtest:** the form, the list and the fixed details no longer include a playbook.
- **Placing a trade:** the user must choose a playbook before the trade or waiting order is placed.
- **Afterwards:** the user can move a trade to another playbook, for example to correct a wrong choice.
- **Earlier backtests:** they stay usable, and their trades keep the playbook they have.

## Requirements

- **E02-REQ-13 — Start form:** WHEN the user starts a backtest, the app shall ask for a name, instrument, start date, and commission in US dollars per lot, round trip.
- **E02-REQ-16 — List first:** WHEN the app opens, the app shall show the list of backtests with each one's name, instrument, and the date and time replay has reached.
- **E02-REQ-22 — Fixed instrument:** The app shall keep every trade in a backtest on that backtest's instrument.
- **E02-REQ-27 (OKR-3) — Details kept for results:** The app shall keep the commission on each saved backtest and the playbook on each saved trade.
- **E02-REQ-37 — Fixed details:** The app shall not offer to change a started backtest's instrument, start date or commission.
- **E02-REQ-39 — Playbook in use:** IF the user deletes a playbook that a trade uses, THEN the app shall keep the playbook and name the backtests that hold those trades.
- **E02-REQ-54 — Playbook on every trade:** WHEN the user places a trade, the app shall ask which playbook it belongs to.
- **E02-REQ-55 — No playbook, no trade:** IF no playbook is chosen, THEN the app shall say that one is needed without placing the trade.
- **E02-REQ-56 — Earlier trades keep theirs:** WHEN this change is first used, the app shall keep every saved trade on the playbook it already has.
- **E02-REQ-57 — Playbook kept on import:** WHEN an imported file holds a backtest, the app shall keep each of its trades on that trade's own playbook.
- **E02-REQ-58 — Change it later:** WHEN the user chooses another playbook for a placed trade, the app shall move that trade to it.

## Invariants & Boundaries

- Binding invariants: `INV-4` (Shared data), `INV-7` (Always working)
- Must not change: How orders fill and how results are calculated.
- Must not change: Playbook statistics and the Strategy Builder keep covering all trades, each under its own playbook.
- Non-goal: a new way to place trades; owner: epic-place-trades-on-the-chart.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E02-REQ-13 | Start a backtest with a name, gold, a start date and commission 7 | It is created, and no playbook was asked for | Automated test and live app |
| E02-REQ-16, E02-REQ-37 | Look at the list and at a started backtest's details | Neither shows a playbook, and only the name can be changed | Live app |
| E02-REQ-54, E02-REQ-27 | Place two trades in one backtest with different playbooks, reload, then open the other Chrome profile | Each trade shows its own playbook in both profiles | Automated test and live app |
| E02-REQ-55 | Confirm a trade, then a waiting order, with no playbook chosen | Neither is placed, and the app says that a playbook is needed | Automated test and live app |
| E02-REQ-55 | No playbooks exist; try to place a trade | It is not placed, and the app says to add a playbook first | Automated test |
| E02-REQ-22 | Edit a trade in the trade list | Its instrument cannot be changed | Live app |
| E02-REQ-54 | Partly close a trade, add to it, then close it | It stays on the same playbook | Automated test |
| E02-REQ-39 | Delete a playbook used by trades in two backtests | It stays, and the message names both backtests | Automated test |
| E02-REQ-39 | Delete a playbook whose only trades were deleted | It is deleted | Automated test |
| E02-REQ-39 | Delete a playbook while the server cannot be reached | It stays, and the app says why | Automated test |
| E02-REQ-56 | Open a backtest saved before this change, with a closed and an open trade; then place a new one | It opens as before, both trades keep their playbook, and the new trade asks for one | Automated test and live app |
| E02-REQ-57 | Export a backtest whose trades use two playbooks, then import it | Each copied trade keeps its own playbook | Automated test |
| E02-REQ-57 | Import a file exported before this change | Its trades keep the playbook they had | Automated test |
| E02-REQ-58 | Change the playbook of a waiting order, an open trade and a closed trade; reload, then open the other Chrome profile | Each shows the new playbook in both profiles, and nothing else about it changed | Automated test and live app |
| E02-REQ-58 | Change a closed trade's playbook, then open playbook statistics | The trade counts under the new playbook only | Automated test |
| E02-REQ-58 | Edit a trade and look for a way to leave it without a playbook | There is none | Live app |
| INV-7 | Open the new app while the previous server still runs | It asks for a restart if it needs one, and changes no saved record | Live app |

Verify: Start a backtest without being asked for a playbook. Try to place a trade without one: it is refused. Place two trades with different playbooks: each shows its own in the trade list, and playbook statistics count each under its own.

## References

- parent — {project-root}/_bmad-output/initiative-backtester-respec/tickets/epic-backtests/epic-backtests.md, section Requirements
- architecture — {project-root}/_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md, sections Consistency conventions and Invariants and decisions (AD-1, AD-2, AD-10)

## Notes

- Assumption: a waiting order needs a playbook too, chosen before it is placed.
- Assumption: no playbook is chosen in advance, so that each choice is deliberate.
- Decision: 2026-12-26, the user can change a trade's playbook after placing it (user).
- Assumption: this covers waiting, open and closed trades, and a trade can never be left without a playbook.
- From the code, 2026-12-26: each trade already stores its playbook's uid, copied from the backtest, so saved trades need no conversion. Import overwrites each trade's playbook with the backtest's, and the check for a playbook in use reads backtests only; both must read the trades instead.
