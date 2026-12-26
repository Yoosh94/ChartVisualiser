---
id: 8
type: story
title: "Add to a trade and take partials"
parent: epic-place-trades-on-the-chart
covers: [E03-REQ-43, E03-REQ-44, E03-REQ-45, E03-REQ-66, E03-REQ-69, E03-REQ-70, E03-REQ-71, E03-REQ-80]
okrs: [OKR-2]
invariants: [INV-1, INV-3, INV-4, INV-7]
context: [_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md]
after: [5]
refined: false
hitl: false
risk: high
---

# Add to a trade and take partials

## Description

The user averages into a trade or takes part of it off, from any chart.

- **Adding:** any size, with its own stop and R, and clearly different from starting a new trade. Today the user can only add back what they closed, and it shares the trade's stop.
- **Partials:** the user picks which entries they come out of.
- **Stops:** each entry's stop closes only that entry.

## Requirements

- **E03-REQ-43 — Partly close from any chart:** WHEN the user closes part of a trade on any chart, the app shall take it from the entries they choose, oldest first unless they say otherwise, and leave each remaining stop as it is.
- **E03-REQ-44 — More than is open:** IF the user asks to partly close more than is open, THEN the app shall close nothing and say how much is open.
- **E03-REQ-45 — Add with its own stop and risk:** WHEN the user adds to an open trade on any chart, the app shall add an entry with the stop and R they give, also when it makes the trade larger than it began.
- **E03-REQ-66 — A stop closes its own entry:** WHEN price reaches an entry's stop, the app shall close what is open of that entry and keep the trade's other entries open.
- **E03-REQ-69 — New trade or averaging in:** WHILE a trade is open, WHEN the user starts an entry, the app shall have them choose between a new trade and adding to a named open trade, and show that choice in the side panel and on the confirm button until the entry is placed or cancelled.
- **E03-REQ-70 — Move one entry's stop:** WHEN the user drags the stop of one entry, the app shall move only that stop, on every chart, unless the new level is already passed by the last price shown.
- **E03-REQ-71 — Added stop on the wrong side:** IF an added entry's stop is on the wrong side of its price or already passed by the last price shown, THEN the app shall add nothing and say what to correct.
- **E03-REQ-80 — Adding beyond the target:** IF the price of an addition is at or beyond the trade's target, THEN the app shall add nothing until the user sets a new target past that price, and shall apply that target to the whole trade.

## Invariants & Boundaries

- Binding invariants: `INV-1` (UTC storage), `INV-3` (No future candles), `INV-4` (Shared data), `INV-7` (Always working)
- Must not change: The price of a partial close or addition by hand starts at the last price shown and can be typed over, as today.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E03-REQ-43 | Entries of 1.0 then 1.0; close 0.4 without choosing, then 0.4 from the second | 0.6 of the first and 0.6 of the second stay open, with their own stops | Automated test and live app |
| E03-REQ-44 | Ask to close 1.5 of 1.0 | Nothing closes, and the app says 1.0 is open | Automated test |
| E03-REQ-78 | Ask to partly close 0.005 lots | Nothing closes, and the app says 0.01 is the smallest | Automated test |
| E03-REQ-45 | Add 2.0 to a trade that began at 1.0 | 3.0 is open, and the action is recorded | Automated test |
| E03-REQ-66 | Long 1 at 100, stop 90; add 1 at 110, stop 105; price falls to 104 | The added entry closes and the first stays open | Automated test |
| E03-REQ-69 | With one trade open, press L | It asks new trade or add to that trade, and the choice stays on screen until placed or cancelled | Automated test and live app |
| E03-REQ-70 | Drag the second entry's stop on another chart, then reload | Only that stop moved | Automated test and live app |
| E03-REQ-70 | Drag a long entry's stop above the last price | The old stop stays, with a reason | Automated test |
| E03-REQ-71 | Add to a long at 110 with a stop at 112 | Nothing is added, with a reason | Automated test |
| E03-REQ-71 | Last price 104; add to a long at a typed price of 110 with a stop at 105 | Nothing is added, with a reason | Automated test |
| E03-REQ-80 | Long with its target at 120; add at 125, first without a new target and then with one at 135. Repeat as a short, mirrored | Nothing is added at first; then the entry is added and every entry has the target 135 | Automated test and live app |
| E03-REQ-72 | Add to a trade, choosing 0.3R | The entry saves 0.3R and its size follows | Automated test |
| E03-REQ-46 | Skip forward past one entry's stop, with another entry still open | Replay stops at that minute and the trade stays open | Automated test |

Verify: Add to a trade with its own stop and R, take a partial from the second entry, then let price reach one entry's stop: only that entry closes.

## References

- parent — {project-root}/_bmad-output/initiative-backtester-respec/tickets/epic-place-trades-on-the-chart/epic-place-trades-on-the-chart.md, section Requirements
- architecture — {project-root}/_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md, section Invariants and decisions (AD-3, AD-5, AD-10)

## Notes

- Decision: 2026-12-26, adding at a price beyond the target asks for a new target, which applies to the whole trade (user).
- Decision: 2026-12-26, the smallest size allowed is 0.01 lots (user).
- Decision: 2026-12-26, the user picks which entries a partial close comes out of, oldest first unless they say otherwise (user).
- Assumption: a trade has one target, which closes every entry still open.
- Assumption: replay also stops when one entry's stop closes only part of a trade.
- Assumption: a partial close or an addition happens at once. Orders that wait to do either are not part of this epic.
- Decision: 2026-12-26, the user chooses how many R each entry risks, for example 0.7R and then 0.3R with its own stop, and the trade's result is the sum in R (user).
- Decision: 2026-12-26, an added entry can have its own stop, part of a trade can be closed, starting a new trade and averaging in are clearly told apart, and trades show as totals that open to every entry and exit (user).
