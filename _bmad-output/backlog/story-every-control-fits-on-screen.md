---
id: 1
type: story
title: "Every control fits on the screen at any computer window size"
context: []
after: []
refined: true
hitl: false
risk: medium
---

# Every control fits on the screen at any computer window size

## Description

No control or text is ever cut off or out of reach, whatever the size of the browser window.

Today, in an open backtest:

- **Top bar:** it needs 1862 px on one line. At 1440 px wide, the time zone, Strategy, Playbook, Tags, Trades, Settings and help are off the screen.
- **Trade panel:** it is wider than the space given to it, so Short and Market Short are cut off even at 1920 px.

Risk is medium: it moves controls used in every session.

## Requirements

- **REQ-01 — Top bar:** WHEN the window is too narrow for the top bar on one line, the app shall move its controls onto further lines or into a menu.
- **REQ-02 — Trade panel:** The trade panel shall show all of its content inside its own width.
- **REQ-03 — Other screens:** The drawing bar, backtest list, trade list, Playbook, Strategy, Tags, Settings and every pop-up shall keep each control reachable, scrolling inside itself where needed.
- **REQ-04 — Sizes:** The app shall meet REQ-01 to REQ-03 at every width from 768 px up, and at every height from 600 px up.
- **REQ-05 — Nothing lost:** The app shall keep every control and keyboard shortcut it has today.

## Invariants & Boundaries

- Must not change: what any control does; saved data; saved chart layout.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01, 04 | Open backtest at 1920, 1440, 1280, 960 and 768 px wide | No control outside the window | Automated browser check; screenshots |
| REQ-02 | Trade panel at its narrowest and widest | Nothing cut off | Automated browser check |
| REQ-03 | Open each screen at 1280x600 and 768x600 | Every control reachable | Automated browser check |
| REQ-05 | Use each shortcut and control | Works as before | Existing tests; live app |

Verify: with a scratch data folder, drag the window from full width to 768 px; every control stays on screen or in a menu.

## Notes

- Decision (2026-12-29): Ayush asked for this story to be built.
