---
type: epic
title: "Compare what works"
parent: "initiative-backtester-respec"
covers: [CAP-5]
okrs: [OKR-3]
invariants: [INV-2, INV-6, INV-7]
sources:
  - _bmad-output/initiative-backtester-respec/initiative-backtester-respec.md
  - _bmad-output/initiative-backtester-respec/prd-backtester-respec/prd-backtester-respec.md
companions:
  - _bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md
refined: false
risk: medium
---

# Compare what works

## Description

The user starts from a base strategy, narrows it by entry tag and session, and compares each combination's results after commission.

## Outcome

The user sees which combinations have worked and decides how much to risk on each.

## OKRs

| ID | Measure | It worked when | How Measured |
| --- | --- | --- | --- |
| OKR-3 | Risk is an informed choice | For any setup, the user can see its past results before deciding what to risk | Ask the user |

## Invariants

- **INV-2 — One chart time zone:** The app shall show every time on screen in the selected time zone.
- **INV-6 — The user judges:** The app shall not label a trade or combination as A+, B or C.
- **INV-7 — Always working:** The app shall stay usable after every change.

## Done when

- OKR-3: the user picks one backtest, or a playbook in one backtest or across all of them, narrows by entry tag and session, and sees that combination's past results.
- Each combination shows win rate, risk-to-reward, longest losing and winning streaks, number of trades, average R per trade and largest drawdown in R.
- Results are shown after commission.
- INV-6: no screen labels a trade or combination as A+, B or C.

## Boundaries

- Non-goal: narrowing by news; owner: epic-us-news-on-trades.
- Non-goal: Sharpe ratio, account growth and subtracting spread.
- Touch point: session calculation; owner: epic-trustworthy-times.

## References

- parent — {project-root}/_bmad-output/initiative-backtester-respec/initiative-backtester-respec.md, section Capabilities
- prd — {project-root}/_bmad-output/initiative-backtester-respec/prd-backtester-respec/prd-backtester-respec.md, section Epic map, E06
- architecture — {project-root}/_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md, section Invariants and decisions (AD-5, AD-7, AD-9, AD-10)

## Notes

- Decision: 2026-12-26, the playbook is read from each trade, because one backtest can hold trades of several playbooks (user).
- Assumption: this epic extends E03's R and profit module with US dollars and commission. Lot sizes come from E03.
- Decision: 2026-12-26, 1R is a US dollar amount on each backtest, and E03 story 4 settles lot sizes and conversion (user).
- Parked: OQ-2, Monte Carlo simulation; the user decides once this epic is in use.
