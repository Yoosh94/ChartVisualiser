---
title: "Write notes at entry and exit"
ticket: 6
status: built
interactive: false
review: "none"
baseline_revision: "b951b24"
---

# Result

A pop-up asks for an entry note when an order fills and for an exit note when a trade closes, also for additions and single stop-outs. Replay now stops at a fill. Both notes can be changed in the trade list, and the entry pop-up shows a reminder list saved on the server.

## Verification & AC Proof

From `backtester/`: `npm test` (747 passed), `npx tsc -b` (clean), `npm run lint` (11 problems, all from before).

Live: synthetic gold served by Playwright, a scratch `DATA_DIR`, ports 5236 and 8936, one pane at 1600x900, two browser contexts as the two profiles. Console errors: a price file the script does not serve, and the requests the script aborted on purpose. The server was stopped afterwards.

Tests: N = `backtester/src/store/notes.test.tsx` (the whole app, stand-in charts), U = `backtester/src/utils/tradeNotes.test.ts`.

| ID | Executed test | Live |
| --- | --- | --- |
| E03-REQ-51 | N "asks when bought now", "stops at the minute that fills an order" | Order filled and asked. Buy now in the second profile asked |
| E03-REQ-52 | N, skip and auto-play | Skip to 12:00 stopped after the 10:05 fill. Auto-play NOT VERIFIED live |
| E03-REQ-53 | N "asks nothing of a waiting order" | Waiting order asked nothing |
| E03-REQ-54 | N, by hand, stop and target; part closed by hand | Stop only. By hand and by target NOT VERIFIED live |
| E03-REQ-55, 56 | N "asks one at a time, entry first" | NOT VERIFIED live |
| E03-REQ-57, 58 | N "the reminder list" | List changed in one profile, shown in the other |
| E03-REQ-59 | N "leaves the note empty when closed" | NOT VERIFIED live |
| E03-REQ-60 | N "writes an exit note that changes nothing else" | Edit form opened, saving there NOT VERIFIED live |
| E03-REQ-61 | N, pop-up and trade list | Aborted save: error, text kept, saved on retry |
| E03-REQ-62 | N, a saved comment and an imported old file | NOT VERIFIED live |
| E03-REQ-79, 63 | N "appends for an addition and a stop-out, and hides each on going back" | Addition, stop-out and exit written and seen in the other profile. Going back NOT VERIFIED live |

## Review fixes

Each has a test in N that failed first. None was checked live.

- A move waiting behind one that stopped at a fill no longer runs: every move does nothing while a note is asked for. The page behind the pop-up is inert.
- A note the server refuses (backtest changed or deleted in the other profile) now says to copy the text and reload.
- Note boxes are read-only while saving.
- Escape and Ctrl+Enter in the reminder list box act on the list only. "Save note" saves a list still being changed.
- In the trade list, a typed note hidden by stepping back keeps the form open and says it was not saved.
- After a failed save in the trade list, the message says that saving is still tried, also after Cancel.

## Interfaces

- `utils/tradeNotes.ts`: `noteParts`, `noteText`, `withNote`, `notesDue`. The entry note is `Trade.comment`; an addition's, partial exit's or exit's note is that action's `comment`.
- `useStore`: `notePrompts`, `heldResults`, `saveNote`, `dismissNote`, `saveTradeNotes`. While `heldResults` has a trade, `trades` shows it as it was at its fill; it is saved as closed.
- `utils/reminderStore.ts`: `reminders/entry`, versioned. `STORE_VERSION` is 9: restart the server.

## Rulings

- Ruling: the comment box on the trade panel is removed, as the pop-ups replace it - an entry note is asked with an empty box - cost if wrong: put the box back and append to it.
- Ruling: the pop-up blocks the screen and replay keys until answered - so replay cannot show later prices first - cost if wrong: the chart cannot be panned while writing.
- Ruling: the comment box on the partial close form stays, and what is typed there shows in the exit note - cost if wrong: filter it out.
- Ruling: after a reload, a note that was being asked for is not asked again - the story says the trade list is where to add one.
- Ruling: the reminder list is changed from the entry pop-up only - cost if wrong: add it to Settings.
