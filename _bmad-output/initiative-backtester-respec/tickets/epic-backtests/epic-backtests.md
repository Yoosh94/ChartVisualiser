---
type: epic
title: "Backtests"
parent: "initiative-backtester-respec"
covers: [CAP-8]
okrs: [OKR-2, OKR-3]
invariants: [INV-1, INV-3, INV-4, INV-7]
sources:
  - _bmad-output/initiative-backtester-respec/initiative-backtester-respec.md
  - _bmad-output/initiative-backtester-respec/prd-backtester-respec/prd-backtester-respec.md
companions:
  - _bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md
refined: false
risk: high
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
- **INV-3 — No future candles:** The app shall not show price data later than the replay time.
- **INV-4 — Shared data:** The app shall save backtests, trades, notes and tags through the local server, so both Chrome profiles see them.
- **INV-7 — Always working:** The app shall stay usable after every change.

## Done when

- The user starts a backtest with a name, instrument, playbook, start date and commission in US dollars per lot, round trip.
- INV-4, AD-1: a backtest started in one Chrome profile opens in the other at the same minute, with the same trades and drawings.
- The user switches between two backtests, and each keeps its own trades and place.
- The user sees the drawings of the current backtest, or chooses to see all drawings for the instrument.
- With the server stopped, a save shows an error; a save from an outdated copy is refused with a message to reload.
- One command starts the app and server, and a daily backup appears outside the repo.

## Boundaries

- Non-goal: a starting balance.
- Non-goal: more than one instrument or playbook in a backtest.
- Non-goal: using commission in results; owner: epic-compare-what-works.

## References

- parent — {project-root}/_bmad-output/initiative-backtester-respec/initiative-backtester-respec.md, section Capabilities
- prd — {project-root}/_bmad-output/initiative-backtester-respec/prd-backtester-respec/prd-backtester-respec.md, section Epic map, E02
- architecture — {project-root}/_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md, section Invariants and decisions (AD-1, AD-2, AD-3, AD-4, AD-9, AD-10)

## Notes

- Assumption: this epic adds the shared save rules: visible save errors (AD-1), the stale-save check (AD-2) and the daily backup (AD-9).
- Assumption: this epic moves playbooks and drawings to the server only, and export and import keep including them.
- Assumption: this epic links today's trade record to a backtest and restores its one open trade, with partial closes saved. E03 then replaces that record.
- Assumption: this epic separates the EMA settings from the drawings record, where they are stored today, so E08 can move them to the indicators menu.
- Unknown: whether browser data other than trades needs copying to the server before each record type moves.
