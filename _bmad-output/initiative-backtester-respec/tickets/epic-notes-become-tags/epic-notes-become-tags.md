---
type: epic
title: "Notes become tags"
parent: "initiative-backtester-respec"
covers: [CAP-4]
okrs: [OKR-3]
invariants: [INV-4, INV-5, INV-7, INV-8]
sources:
  - _bmad-output/initiative-backtester-respec/initiative-backtester-respec.md
  - _bmad-output/initiative-backtester-respec/prd-backtester-respec/prd-backtester-respec.md
companions:
  - _bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md
refined: false
risk: medium
---

# Notes become tags

## Description

After each trade, AI creates entry tags from the entry note and exit tags from the exit note. The user can create, view, edit and delete tags.

## Outcome

The user gets consistent tags on every trade without picking them by hand.

## OKRs

| ID | Measure | It worked when | How Measured |
| --- | --- | --- | --- |
| OKR-3 | Risk is an informed choice | For any setup, the user can see its past results before deciding what to risk | Ask the user |

## Invariants

- **INV-4 — Shared data:** The app shall save backtests, trades, notes and tags through the local server, so both Chrome profiles see them.
- **INV-5 — Tagging never blocks a trade:** IF AI tagging fails, THEN the app shall keep the trade and its notes, and tag the trade later.
- **INV-7 — Always working:** The app shall stay usable after every change.
- **INV-8 — No hindsight in entry tags:** The app shall create entry tags without giving the AI the exit note or the trade result.

## Done when

- After a trade is saved, entry tags come from its entry note and exit tags from its exit note.
- INV-8: the entry-tag request holds only the entry note and existing tags.
- INV-5: with the AI provider down, the trade and notes are saved, and the trade is tagged later.
- The user creates, views, edits and deletes tags, and both Chrome profiles show them.
- A tagging quality check and a daily spending limit are in place.
- The AI setup analysis, the hand-picked tag buttons and the browser's own database are gone.

## Boundaries

- Non-goal: bulk analysis on demand.
- Non-goal: grading trades or setups.
- Touch point: entry and exit notes — read only; owner: epic-place-trades-on-the-chart.

## References

- parent — {project-root}/_bmad-output/initiative-backtester-respec/initiative-backtester-respec.md, section Capabilities
- prd — {project-root}/_bmad-output/initiative-backtester-respec/prd-backtester-respec/prd-backtester-respec.md, section Epic map, E05
- architecture — {project-root}/_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md, section Invariants and decisions (AD-1, AD-2, AD-5, AD-8, AD-9, AD-10)

## Notes

- Assumption: this epic moves tags to the server only, then removes the browser's own database.
- Open question: OQ-4, do drawn boxes keep their own tags beside AI tags?
- Open question: is a trade tagged again when its note is edited?
- Unknown: the tagging quality check, model and daily spending limit.
