---
type: epic
title: "US news on trades"
parent: "initiative-backtester-respec"
covers: [CAP-6]
okrs: [OKR-3]
invariants: [INV-1, INV-2, INV-4, INV-7]
sources:
  - _bmad-output/initiative-backtester-respec/initiative-backtester-respec.md
  - _bmad-output/initiative-backtester-respec/prd-backtester-respec/prd-backtester-respec.md
companions:
  - _bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md
refined: false
risk: medium
---

# US news on trades

## Description

The app knows when US high-impact news came out and records which trades had it that day or that week. The user can narrow combinations by news.

## Outcome

The user sees how a setup performs with and without US high-impact news.

## OKRs

| ID | Measure | It worked when | How Measured |
| --- | --- | --- | --- |
| OKR-3 | Risk is an informed choice | For any setup, the user can see its past results before deciding what to risk | Ask the user |

## Invariants

- **INV-1 — UTC storage:** The app shall store every time in UTC.
- **INV-2 — One chart time zone:** The app shall show every time on screen in the selected time zone.
- **INV-4 — Shared data:** The app shall save backtests, trades, notes and tags through the local server, so both Chrome profiles see them.
- **INV-7 — Always working:** The app shall stay usable after every change.

## Done when

- The app looks up US high-impact release times for the period the user backtests.
- Each trade shows whether it had US high-impact news that day and that week, including trades recorded before this epic.
- OKR-3: the user narrows a combination by news and sees its past results.

## Boundaries

- Non-goal: news from countries other than the US.
- Touch point: the comparison screen; owner: epic-compare-what-works.

## References

- parent — {project-root}/_bmad-output/initiative-backtester-respec/initiative-backtester-respec.md, section Capabilities
- prd — {project-root}/_bmad-output/initiative-backtester-respec/prd-backtester-respec/prd-backtester-respec.md, section Epic map, E07
- architecture — {project-root}/_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md, section Invariants and decisions (AD-1, AD-5, AD-7, AD-9, AD-10)

## Notes

- Open question: OQ-1, which news source covers US high-impact releases back to 2020?
- Open question: does news "that day" or "that week" follow the selected time zone or the New York trading day?
