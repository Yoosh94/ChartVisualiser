---
id: 6
type: story
title: "Write notes at entry and exit"
parent: epic-place-trades-on-the-chart
covers: [E03-REQ-51, E03-REQ-52, E03-REQ-53, E03-REQ-54, E03-REQ-55, E03-REQ-56, E03-REQ-57, E03-REQ-58, E03-REQ-59, E03-REQ-60, E03-REQ-61, E03-REQ-62, E03-REQ-79]
okrs: [OKR-2]
invariants: [INV-3, INV-4, INV-7]
context: [_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md]
after: [8]
refined: false
hitl: false
risk: medium
---

# Write notes at entry and exit

## Description

The user records what they think at the moment they think it. Today there is one comment box, filled in before the trade is even placed.

- **At entry:** a pop-up with an empty box and the user's reminder list, such as bias, supply or demand, and timeframe.
- **At exit:** a pop-up for what happened, including emotions.
- **Later:** both notes can be written or changed in the trade list.

## Requirements

- **E03-REQ-51 (OKR-2) — Ask at entry:** WHEN an order fills, the app shall ask for that trade's entry note in a pop-up over the chart.
- **E03-REQ-52 — Stop at the fill:** WHEN replay moves forward past the price of a waiting order, the app shall stop at the minute that fills it.
- **E03-REQ-53 — Waiting orders do not ask:** WHILE an order is waiting, the app shall not ask for notes, also when it is cancelled.
- **E03-REQ-54 (OKR-2) — Ask at exit:** WHEN a trade closes completely, the app shall ask for that trade's exit note in a pop-up over the chart.
- **E03-REQ-55 — One at a time:** WHEN several notes are due in the same minute, the app shall ask for them one after another, entry before exit, and name the trade each time.
- **E03-REQ-56 — No hindsight at entry:** WHILE the app asks for an entry note, the app shall not show that trade's result.
- **E03-REQ-57 — Reminder list:** WHILE the app asks for an entry note, the app shall show the user's reminder list beside an empty box.
- **E03-REQ-58 — Change the reminder list:** WHEN the user changes the reminder list, the app shall use the new one for later trades in both Chrome profiles.
- **E03-REQ-59 — Notes are optional:** WHEN the user closes the pop-up without writing, the app shall keep the trade and leave its note empty.
- **E03-REQ-60 — Write or change later:** WHEN the user edits a trade in the trade list, the app shall let them change its entry note and exit note.
- **E03-REQ-61 — Failed save keeps the text:** IF a note cannot be saved, THEN the app shall show an error and keep the text on screen.
- **E03-REQ-62 — Earlier comments kept:** WHEN this change is first used, the app shall show each earlier trade's comment as its entry note.
- **E03-REQ-79 — Ask on an addition or one stop-out:** WHEN the user adds to a trade, or a stop closes one entry and leaves the trade open, the app shall ask for a note in a pop-up and append what is written to the trade's entry note for an addition, or its exit note for a stop-out.

## Invariants & Boundaries

- Binding invariants: `INV-3` (No future candles), `INV-4` (Shared data), `INV-7` (Always working)
- Must not change: Entry and exit times, prices and results.
- Must not change: The tag buttons, until epic-notes-become-tags replaces them.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E03-REQ-51 | Buy now; then let a waiting order fill | The pop-up opens over the chart each time and names the trade | Automated test and live app |
| E03-REQ-52 | An order fills at 10:05; skip to 12:00 | Replay stops at 10:05. Auto-play stops there too | Automated test and live app |
| E03-REQ-53 | Place a waiting order, step 30 minutes, cancel it | No pop-up opens | Automated test |
| E03-REQ-54 | Close trades by hand, by stop and by target | Each asks for an exit note | Automated test and live app |
| E03-REQ-54 | Partly close a trade by hand | No pop-up opens | Automated test |
| E03-REQ-55 | An order fills and hits its stop in the same minute, while another trade closes | Three pop-ups in turn, each naming its trade, entry before exit | Automated test |
| E03-REQ-56 | Look at the whole screen while the entry pop-up is open in that case | The pop-up, close message, chart marks, side panel and trade list show neither that the trade has closed nor its result | Automated test |
| E03-REQ-57 | Set the list to bias, supply or demand, timeframe; enter a trade | The three show beside an empty box and can be ignored | Live app |
| E03-REQ-58 | Change the list in one Chrome profile, enter a trade in the other after a reload | The new list shows | Automated test and live app |
| E03-REQ-59 | Close both pop-ups without writing | The trade is saved with empty notes | Automated test |
| E03-REQ-60 | Write an exit note a day later in the trade list | It is saved, and nothing else about the trade changed | Automated test |
| E03-REQ-63 | Write an exit note, then go back to before the exit | The exit note and exit tags are hidden until replay reaches the exit again | Automated test |
| E03-REQ-61 | Stop the server, write a note and save it | An error shows and the text is still there | Automated test and live app |
| E03-REQ-62 | Open a trade that had a comment before this change | The comment is its entry note | Automated test |
| E03-REQ-62 | Import a file exported before this change | Its comments are entry notes | Automated test |
| E03-REQ-79 | Write an entry note, add to the trade and write again, then let the added entry's stop hit and write | The entry note holds both texts in order, and the exit note holds the third | Automated test and live app |
| E03-REQ-63 | Then go back to before the addition | Only the first text shows | Automated test |
| INV-4 | Write both notes and open the other Chrome profile | Both show there | Live app |

Verify: Place a waiting order: nothing is asked. Skip ahead: replay stops as it fills and asks for the entry note. Skip again: replay stops as the trade closes and asks for the exit note. Both show in the other Chrome profile.

## References

- parent — {project-root}/_bmad-output/initiative-backtester-respec/tickets/epic-place-trades-on-the-chart/epic-place-trades-on-the-chart.md, section Requirements
- architecture — {project-root}/_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md, section Invariants and decisions (AD-1, AD-2, AD-8, AD-10)

## Notes

- Decision: 2026-12-26, an addition or a single entry's stop-out asks for a note, which is appended to the trade's entry or exit note (user).
- Assumption: each appended part keeps the time of its action, so that going back hides it with that action. A partial close by hand asks for nothing.
- Assumption: a skip also stops when an order fills, not only when a trade closes. Otherwise the entry note would be written after seeing later prices.
- Assumption: one reminder list for all playbooks and backtests, saved on the server. It is for entry notes only.
- Assumption: closing a pop-up means no note. The app does not ask again, and the trade list is where to add one.
- The reminder list is a new kind of saved record; AGENTS.md says how to add one.
