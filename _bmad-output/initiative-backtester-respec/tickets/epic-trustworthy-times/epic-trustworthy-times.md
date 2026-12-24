---
type: epic
title: "Trustworthy times"
parent: "initiative-backtester-respec"
covers: [CAP-1]
okrs: [OKR-1]
invariants: [INV-1, INV-2, INV-3, INV-7]
sources:
  - _bmad-output/initiative-backtester-respec/initiative-backtester-respec.md
  - _bmad-output/initiative-backtester-respec/prd-backtester-respec/prd-backtester-respec.md
companions:
  - _bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md
refined: false
risk: high
---

# Trustworthy times

## Description

Every candle shows the right time in the selected zone, across clock changes. The user can skip to any time on this day or the next, and see where the Asia, London and New York sessions open and close.

## Outcome

The user trusts the time of every candle, in the selected time zone and across clock changes.

## OKRs

| ID | Measure | It worked when | How Measured |
| --- | --- | --- | --- |
| OKR-1 | Times are trusted | Candle times match a trusted chart on days either side of a clock change | Compare candles with TradingView |

## Invariants

- **INV-1 — UTC storage:** The app shall store every time in UTC.
- **INV-2 — One chart time zone:** The app shall show every time on screen in the selected time zone.
- **INV-3 — No future candles:** The app shall not show price data later than the replay time.
- **INV-7 — Always working:** The app shall stay usable after every change.

## Done when

- OKR-1: on days either side of a clock change, candle times match TradingView in the selected time zone.
- Daily and 4-hour candles start at the instrument's New York trading-day start, whichever time zone is selected.
- The user skips to a chosen time on the current day and on the next day.
- Each session can be switched on or off, and its open and close are correct in any selected time zone.
- INV-3: every chart shows only minutes that end at or before the replay time.
- The Tokyo session filter, opening gaps, CFD reference chart and weekly levels are gone.

## Boundaries

- Non-goal: saving the replay time; owner: epic-backtests.
- Non-goal: several open trades at once; owner: epic-place-trades-on-the-chart.
- Touch point: auto-play and saved skip times — both keep working.
- Touch point: minute-by-minute stepping — stays, as the user confirmed.

## References

- parent — {project-root}/_bmad-output/initiative-backtester-respec/initiative-backtester-respec.md, section Capabilities
- prd — {project-root}/_bmad-output/initiative-backtester-respec/prd-backtester-respec/prd-backtester-respec.md, section Epic map, E01
- architecture — {project-root}/_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md, section Invariants and decisions (AD-3, AD-4, AD-6, AD-7, AD-9, AD-10)

## Notes

- Open question: OQ-3, which opening and closing hours define Asia, London and New York?
- Unknown: how the chart library draws times across a clock change.
- Unknown: the trading-day start for Japan 225 and US shares, to be checked against TradingView.
