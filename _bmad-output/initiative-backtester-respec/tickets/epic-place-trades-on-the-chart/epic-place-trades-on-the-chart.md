---
type: epic
title: "Place trades on the chart"
parent: "initiative-backtester-respec"
covers: [CAP-2]
okrs: [OKR-2]
invariants: [INV-1, INV-2, INV-3, INV-4, INV-7]
sources:
  - _bmad-output/initiative-backtester-respec/initiative-backtester-respec.md
  - _bmad-output/initiative-backtester-respec/prd-backtester-respec/prd-backtester-respec.md
companions:
  - _bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md
refined: false
risk: high
---

# Place trades on the chart

## Description

The user draws, drags and confirms a trade on any open chart, and is asked for notes at entry and at exit.

## Outcome

The user records a trade and the thinking behind it without leaving the chart.

## OKRs

| ID | Measure | It worked when | How Measured |
| --- | --- | --- | --- |
| OKR-2 | Recording a trade is easy | The user places a trade and writes its notes without leaving the chart | Ask the user |

## Invariants

- **INV-1 — UTC storage:** The app shall store every time in UTC.
- **INV-2 — One chart time zone:** The app shall show every time on screen in the selected time zone.
- **INV-3 — No future candles:** The app shall not show price data later than the replay time.
- **INV-4 — Shared data:** The app shall save backtests, trades, notes and tags through the local server, so both Chrome profiles see them.
- **INV-7 — Always working:** The app shall stay usable after every change.

## Done when

- OKR-2: on any open chart, the user places a trade and writes its entry and exit notes without leaving the chart.
- Every trade has a playbook that the user chose; without one, the trade cannot be placed.
- An open trade shows on every chart, and its stop and target can be moved from any of them.
- Entry notes are asked for when an order fills, and exit notes when the trade closes; a waiting order asks for neither.
- A skip stops at the minute that hits a stop or a target.
- The user holds two open trades in one backtest, adds to one and partly closes the other.
- INV-4: trades, notes and screenshots appear in both Chrome profiles.

## Boundaries

- Non-goal: risk percentage per trade.
- Non-goal: a weekly bias set once for the week; the user writes it on each trade.
- Non-goal: creating tags from notes; owner: epic-notes-become-tags.
- Touch point: the required playbook on each trade comes from epic-backtests, story 5; this epic keeps it in the new trade tool.
- Touch point: trade screenshots — stay, and move to the server here.

## References

- parent — {project-root}/_bmad-output/initiative-backtester-respec/initiative-backtester-respec.md, section Capabilities
- prd — {project-root}/_bmad-output/initiative-backtester-respec/prd-backtester-respec/prd-backtester-respec.md, section Epic map, E03
- architecture — {project-root}/_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md, section Invariants and decisions (AD-1, AD-3, AD-4, AD-5, AD-8, AD-9, AD-10)

## Notes

- Assumption: this epic moves trades and screenshots to the server only, and export and import keep including them.
- Assumption: today's tag buttons stay reachable until E05 replaces them.
- Assumption: this epic calculates R and profit in points. E06 adds lot sizes, US dollars and commission to the same module.
- Decision: 2026-12-25, trade screenshots and the Potential Max RR figure must respect INV-3, which the user confirmed. Today both can use prices from after the replay time.
- Decision: 2026-12-26, the user must choose a playbook for every trade, and can change it later (user).
- Unknown: how partial closes and additions count when calculating R.
