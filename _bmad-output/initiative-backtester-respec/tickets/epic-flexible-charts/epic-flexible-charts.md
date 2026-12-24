---
type: epic
title: "Flexible charts"
parent: "initiative-backtester-respec"
covers: [CAP-3]
okrs: [OKR-2]
invariants: [INV-2, INV-3, INV-7]
sources:
  - _bmad-output/initiative-backtester-respec/initiative-backtester-respec.md
  - _bmad-output/initiative-backtester-respec/prd-backtester-respec/prd-backtester-respec.md
companions:
  - _bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md
refined: false
risk: medium
---

# Flexible charts

## Description

The user opens up to three charts and resizes each one freely.

## Outcome

The user sees the higher timeframe beside the chart they trade, at the sizes they choose.

## OKRs

| ID | Measure | It worked when | How Measured |
| --- | --- | --- | --- |
| OKR-2 | Recording a trade is easy | The user places a trade and writes its notes without leaving the chart | Ask the user |

## Invariants

- **INV-2 — One chart time zone:** The app shall show every time on screen in the selected time zone.
- **INV-3 — No future candles:** The app shall not show price data later than the replay time.
- **INV-7 — Always working:** The app shall stay usable after every change.

## Done when

- The user opens three charts and drags each to a different size, including a small daily chart.
- INV-3: all three charts show the same replay time as the user steps.
- Trades can still be placed and changed on each chart after resizing.

## Boundaries

- Non-goal: more than three charts.
- Touch point: trade placement on every chart; owner: epic-place-trades-on-the-chart.

## References

- parent — {project-root}/_bmad-output/initiative-backtester-respec/initiative-backtester-respec.md, section Capabilities
- prd — {project-root}/_bmad-output/initiative-backtester-respec/prd-backtester-respec/prd-backtester-respec.md, section Epic map, E04
- architecture — {project-root}/_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md, section Invariants and decisions (AD-3, AD-6, AD-9, AD-10)
