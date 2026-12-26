---
type: initiative
title: "Backtester respec"
okrs: [OKR-1, OKR-2, OKR-3]
sources:
  - _bmad-output/initiative-backtester-respec/prd-backtester-respec/prd-backtester-respec.md
companions:
  - _bmad-output/initiative-backtester-respec/prd-backtester-respec/prd-backtester-respec.md
  - _bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md
risk: high
---

# Backtester respec

## Description

The user replays past prices by hand to learn a strategy and decide whether it is worth trading. When this initiative completes, candle times are right, trades and notes are recorded on the chart, and past results show which combinations work. The code is replaced piece by piece inside the working app.

## Outcome

The user can take a trade with confidence and know how much to risk on it, because the past results of that setup are recorded and comparable.

## OKRs

The PRD sets no baselines or Passable, Good and Excellent bands.

| ID | Measure | It worked when | How Measured | Owning Children |
| --- | --- | --- | --- | --- |
| OKR-1 | Times are trusted | Candle times match a trusted chart on days either side of a clock change | Compare candles with TradingView | E01 |
| OKR-2 | Recording a trade is easy | The user places a trade and writes its notes without leaving the chart | Ask the user | E02, E03, E04, E08 |
| OKR-3 | Risk is an informed choice | For any setup, the user can see its past results before deciding what to risk | Ask the user | E02, E05, E06, E07 |

## Capabilities

| ID | Capability / Workstream | Owning Children | OKRs Moved |
| --- | --- | --- | --- |
| CAP-1 | Correct times, skipping and sessions | E01 | OKR-1 |
| CAP-2 | Place and annotate trades | E03 | OKR-2 |
| CAP-3 | Flexible chart layout | E04 | OKR-2 |
| CAP-4 | Automatic tags | E05 | OKR-3 |
| CAP-5 | Compare combinations | E06 | OKR-3 |
| CAP-6 | US news on trades | E07 | OKR-3 |
| CAP-7 | Drawing tools and indicators | E08 | OKR-2 |
| CAP-8 | Start, resume and switch backtests | E02 | OKR-2, OKR-3 |

## Invariants

- **INV-1 — UTC storage:** The app shall store every time in UTC.
- **INV-2 — One chart time zone:** The app shall show every time on screen in the selected time zone.
- **INV-3 — No future candles:** The app shall not show price data later than the replay time.
- **INV-4 — Shared data:** The app shall save backtests, trades, notes and tags through the local server, so both Chrome profiles see them.
- **INV-5 — Tagging never blocks a trade:** IF AI tagging fails, THEN the app shall keep the trade and its notes, and tag the trade later.
- **INV-6 — The user judges:** The app shall not label a trade or combination as A+, B or C.
- **INV-7 — Always working:** The app shall stay usable after every change.
- **INV-8 — No hindsight in entry tags:** The app shall create entry tags without giving the AI the exit note or the trade result.

## Done when

- OKR-1: on days either side of a clock change, candle times match TradingView in the selected time zone.
- OKR-2: on any open chart, the user places a trade and writes its entry and exit notes without leaving the chart.
- OKR-3: the user picks a playbook, entry tags, a session and US news, and sees that combination's past results after commission, with its number of trades.
- INV-4, AD-1: a backtest started in one Chrome profile opens in the other at the same minute, with the same trades, notes, tags and drawings.
- CAP-3, CAP-7: the user resizes three charts, switches indicators on and off from one menu, and draws with the improved tools.
- AD-1: every saved backtest, trade, note, tag, playbook, drawing and trade screenshot lives only on the server, and the browser's own database is gone.

## Boundaries

- Non-goal: defining, grading or labelling A+ setups.
- Non-goal: risk percentage per trade, account growth, a starting balance and Sharpe ratio.
- Non-goal: subtracting spread from results.
- Non-goal: news from countries other than the US.
- Non-goal: framework upgrades, unless an epic needs one.
- Removed: Tokyo session filter, opening gaps, CFD reference chart, weekly levels and other Japan-specific features (E01); AI setup analysis and hand-picked tag buttons (E05).
- Touch point: Dukascopy one-minute prices — read as today; no epic changes them.
- Touch point: Japan 225 and US shares — stay as instruments; E01 checks their trading-day start.
- Touch point: auto-play and saved skip times — stay; owner: E01.
- Touch point: playbooks — stay, one chosen for every trade; owner: E02, and E03 keeps the choice when it replaces how trades are placed.
- Touch point: trade screenshots — stay; owner: E03.

## References

- prd — {project-root}/_bmad-output/initiative-backtester-respec/prd-backtester-respec/prd-backtester-respec.md, section Epic map (holds the user's saved notes for each epic)
- architecture — {project-root}/_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md, section Invariants and decisions (AD-1 to AD-10 bind the epics they name)

## Notes

- Decision: 2026-12-25, the user confirmed OKR-1, OKR-2 and OKR-3 as the measures of success.
- Decision: 2026-12-25, the user confirmed INV-3 (no future candles).
- Decision: 2026-12-25, E08 stays last, because it builds on the chart changes in E04 and nothing waits for it.
- Decision: 2026-12-26, the user chooses a playbook for every trade, not for the backtest (user). E02 story 5 changes the finished code; E03 and E06 follow the same rule.
- Assumption: records move to the server with these epics: playbooks and drawings in E02, trades and screenshots in E03, tags in E05. Each move updates export and import, and E05 removes the browser database.
- Open question: OQ-1, which news source covers US high-impact releases back to 2020? Settled in E07.
- Decision: 2026-12-25, OQ-3 session hours are Asia 08:00–16:00 Sydney time, London 08:00–16:30 London time and New York 09:30–16:00 New York time (user).
- Open question: OQ-4, do drawn boxes keep their own tags beside AI tags? Settled in E05.
- Open question: does news "that day" or "that week" follow the selected time zone or the New York trading day? Settled in E07.
- Open question: OQ-6, what is wrong with the drawing tools today? The user answers before E08 starts.
- Parked: OQ-2, Monte Carlo simulation; the user decides once E06 is in use.
