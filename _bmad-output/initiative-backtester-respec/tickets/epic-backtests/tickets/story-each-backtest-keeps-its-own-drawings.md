---
id: 3
type: story
title: "Each backtest keeps its own drawings"
parent: epic-backtests
covers: [E02-REQ-28, E02-REQ-30, E02-REQ-31, E02-REQ-32, E02-REQ-33, E02-REQ-34, E02-REQ-35, E02-REQ-44, E02-REQ-45, E02-REQ-49, E02-REQ-51]
okrs: [OKR-2]
invariants: [INV-1, INV-3, INV-4, INV-7]
context: [_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md]
after: [2]
refined: true
hitl: false
risk: high
---

# Each backtest keeps its own drawings

## Description

The chart shows only the open backtest's drawings. Today every drawing on an instrument shows in every replay of it, and Clear all also deletes the EMAs.

- **Showing:** a drawing is hidden while replay is before its start, so going back does not give away later prices.
- **Clearing:** Clear all deletes this backtest's drawings, hidden ones included. Other backtests' drawings and the EMAs stay.
- **Saving:** the server holds the only saved copy. EMA settings are kept per instrument, apart from drawings.
- **Old drawings:** drawings that belong to no backtest are removed, after a backup.

## Requirements

- **E02-REQ-28 — Own drawings:** WHILE a backtest is open, the app shall show only that backtest's drawings.
- **E02-REQ-30 — Hidden until reached:** WHILE the replay time is before a drawing's earliest point, the app shall hide that drawing on the charts and in the drawings panel.
- **E02-REQ-31 — Other backtests' drawings are safe:** The app shall not change, delete or use for trade tags a drawing that belongs to another backtest.
- **E02-REQ-51 — Clear all:** WHEN the user clears all drawings, the app shall delete every drawing in the open backtest, including those hidden by E02-REQ-30.
- **E02-REQ-49 — Loose drawings removed:** WHEN a Chrome profile first opens story 3's version, the app shall delete every drawing that has no backtest recorded on it, from that profile and the server, under the rule in E02-REQ-52.
- **E02-REQ-32 — Drawings on the server:** The app shall keep the only saved copy of each drawing on the server.
- **E02-REQ-33 — Outdated drawings refused:** IF the other profile has changed a backtest's drawings since this one last loaded or saved them, THEN the server shall refuse this profile's drawing changes.
- **E02-REQ-44 — Drawings survive a switch:** WHEN the user switches backtest straight after drawing, the app shall save that drawing on the backtest it was drawn in.
- **E02-REQ-34 — EMAs kept apart:** The app shall keep each instrument's EMA settings when the user switches backtest or clears drawings.
- **E02-REQ-45 — EMAs carried over:** WHEN this change is first used, the app shall keep the EMA settings already saved for each instrument.
- **E02-REQ-35 — Drawings in the export file:** WHEN the user exports and then imports a file, the app shall restore every drawing in it on its own backtest's copy.

## Invariants & Boundaries

- Binding invariants: `INV-1` (UTC storage), `INV-3` (No future candles), `INV-4` (Shared data), `INV-7` (Always working)
- Must not change: How each drawing tool works and looks.
- Must not change: EMA settings already saved for gold and TSLA.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E02-REQ-28 | Draw a box, a line, a ray and a fib in one gold backtest; open another gold backtest | None of them show there. All four show again in the first | Automated test and live app |
| E02-REQ-30 | Draw a box from 11:00 to 12:00, dragging right to left; go back to 10:30, then forward to 11:00 | Hidden at 10:30 and shown at 11:00, on every chart and in the drawings panel | Automated test and live app |
| E02-REQ-31 | A trade in the second backtest enters inside the first one's box; then Clear all in the second | The trade gets no tag from that box, and the first backtest still has it | Automated test |
| E02-REQ-51 | Draw at 11:00, go back to 10:00, Clear all, go forward to 11:00 | The drawing does not return | Automated test |
| E02-REQ-51 | Press each Clear all button with one drawing hidden, then cancel | Each asks first and counts the hidden drawing. Nothing is deleted | Live app |
| E02-REQ-49 | Drawings without a backtest, one set only in a browser; open the app. Repeat with a backup folder that cannot be written | A new backup holds both sets, then they are gone and stay gone. In the repeat, none are deleted and an error shows | Automated test |
| E02-REQ-32 | Draw in one Chrome profile, open the backtest in the other | The drawing shows, and no drawing is saved in the browser database | Automated test and live app |
| E02-REQ-33 | Open one backtest in both profiles; draw in the first, then in the second | The second save is refused with a message to reload, and the first drawing is kept | Automated test |
| E02-REQ-44 | Draw, then switch backtest at once; return | The drawing is on the first backtest only | Automated test |
| E02-REQ-44 | Draw, then close the tab at once; reopen the backtest | The drawing is there | Automated test and live app |
| E02-REQ-34 | Set an EMA on gold, switch to another gold backtest, Clear all | The EMA still shows | Automated test |
| E02-REQ-45 | Data saved before this story, with one EMA each on gold and TSLA | Both EMAs show with the same settings | Automated test |
| E02-REQ-35 | Export and import a backtest with drawings | The copy has the same drawings, and the original keeps its own | Automated test |

Verify: Draw a box in one gold backtest and open another: the box is not there. Return to the first, go back past the box's start and it hides. Clear all in the second backtest leaves the box and the EMAs.

## References

- parent — {project-root}/_bmad-output/initiative-backtester-respec/tickets/epic-backtests/epic-backtests.md, section Requirements
- architecture — {project-root}/_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md, section Invariants and decisions (AD-1, AD-2, AD-3, AD-10)

## Notes

- Assumption: a drawing made entirely ahead of the replay time also hides until replay reaches it.
- Drawings made after story 2 and before this story belong to no backtest, so they are removed too.
- High-risk check: remove drawings from a scratch data folder, then start the server on the backup made just before. Every removed drawing is in it.
- From 2.2: a backtest is saved on the server as backtests/<uid> through saveBacktest in src/utils/backtestStore.ts and read with GET /api/backtests/:uid; existing bug, not fixed: loadDrawings keeps the previous instrument's drawings on screen when the new one has none.
