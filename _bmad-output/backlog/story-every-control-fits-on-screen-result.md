---
title: "Every control fits on the screen at any computer window size"
ticket: "story-every-control-fits-on-screen"
status: built
interactive: false
review: "none"
baseline_revision: "f3e1c42"
---

## What changed

- The top bar and drawing bar wrap onto further lines; the trade panel takes the width given to it and no more than half the window.
- Level dragging uses pointer events (the drag tests now fire them), so it works with a finger too.
- The indicators and drawings pop-ups open below the drawing bar, however many lines it has, and scroll inside themselves. Before, they could cover their own button.
- The shortcuts help opens at the bottom right, so it never covers the "?" button.
- The draft box's price boxes show the whole price.
- The trade list is never taller than the window.

## Verification & AC Proof

Checks after the last edit: `npm test` 881 passed, `npx tsc -b` clean, `npm run lint` 11 problems (13 known before).
The browser checks used Chromium, a scratch data folder and generated prices, at 1920x950, 1440x780, 1280x600, 960x600, 768x600 and 768x1000. A script looked for controls clipped or outside the window; screenshots were read by eye.

| ID | Executed check | Observed result |
| --- | --- | --- |
| REQ-01 | All sizes; widths 768 to 1920 in steps of 24 at heights 600 and 900 | No top bar control outside the window. Five lines at 768 |
| REQ-02 | Trade panel dragged to its narrowest and widest; idle, placing, pending, active | Nothing cut off |
| REQ-03 | Drawing bar, its pop-ups with 5 EMAs and 3 lines, split 2 and 3, backtest list and form, trade list, open row, enlarged screenshot, Playbook (with a row being edited), Strategy, Tags, Settings, note pop-up, shortcuts help | Every control on screen or reached by scrolling inside its screen |
| REQ-04 | The sizes and width steps above | Met |
| REQ-05 | Right, Left, Space, Shift+Left, Shift+Right, Shift+Space, L, S, Esc; dragging a draft's stop with the mouse | Work as before |

Known limits:

- Wide tables (trade list, playbooks, statistics) are read by scrolling sideways at narrow widths. A long playbook name is shortened in a closed drop-down, and a long text scrolls in its edit box.
- Three split charts at 768x600 are small, and their labels crowd the price scale.

NOT VERIFIED: Safari, Firefox and a real touch screen; the server notice banner; the partial-exit form and "Entries and exits" were checked only for clipping, not by eye.

## After review

- A closed trade panel leaves no empty column, and a "Trade panel" button beside "Trades" brings it back.
- Esc closes the shortcuts help, and leaves a draft under it.
- A level dragged with the mouse moves by the distance dragged, so it no longer jumps to a pointer beside its line.

`npm test` 902 passed, `npx tsc -b` clean, `npm run lint` the 11 problems there before. Panel closed and reopened in Chromium at 1280x700.
