---
type: epic
title: "Better chart tools"
parent: "initiative-backtester-respec"
covers: [CAP-7]
okrs: [OKR-2]
invariants: [INV-2, INV-3, INV-4, INV-7]
sources:
  - _bmad-output/initiative-backtester-respec/initiative-backtester-respec.md
  - _bmad-output/initiative-backtester-respec/prd-backtester-respec/prd-backtester-respec.md
companions:
  - _bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md
refined: false
risk: medium
---

# Better chart tools

## Description

The user switches indicators on and off from one menu, and draws on the chart with improved tools.

## Outcome

The user controls indicators from one menu and marks up the chart with less effort.

## OKRs

| ID | Measure | It worked when | How Measured |
| --- | --- | --- | --- |
| OKR-2 | Recording a trade is easy | The user places a trade and writes its notes without leaving the chart | Ask the user |

## Invariants

- **INV-2 — One chart time zone:** The app shall show every time on screen in the selected time zone.
- **INV-3 — No future candles:** The app shall not show price data later than the replay time.
- **INV-4 — Shared data:** The app shall save backtests, trades, notes and tags through the local server, so both Chrome profiles see them.
- **INV-7 — Always working:** The app shall stay usable after every change.

## Done when

- The user switches each EMA on and off from an indicators menu.
- INV-3: indicators use only candles visible at the replay time.
- The box, line, ray, fib and pip measure tools still work, with the improvements the user chose under OQ-6.

## Boundaries

- Non-goal: filtering drawings by backtest; owner: epic-backtests.

## References

- parent — {project-root}/_bmad-output/initiative-backtester-respec/initiative-backtester-respec.md, section Capabilities
- prd — {project-root}/_bmad-output/initiative-backtester-respec/prd-backtester-respec/prd-backtester-respec.md, section Epic map, E08
- architecture — {project-root}/_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md, section Invariants and decisions (AD-1, AD-3, AD-6, AD-9, AD-10)

## Notes

- Open question: OQ-6, what is wrong with the drawing tools today? The user answers before this epic starts.
