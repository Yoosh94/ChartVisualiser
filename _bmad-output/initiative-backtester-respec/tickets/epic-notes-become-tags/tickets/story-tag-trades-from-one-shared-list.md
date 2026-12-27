---
id: 1
type: story
title: "Tag trades from one shared list"
parent: "epic-notes-become-tags"
covers: [E05-REQ-01, E05-REQ-02, E05-REQ-03, E05-REQ-04, E05-REQ-05, E05-REQ-06, E05-REQ-07, E05-REQ-08, E05-REQ-09, E05-REQ-10, E05-REQ-33, E05-REQ-34, E05-REQ-35]
okrs: [OKR-3]
invariants: [INV-4, INV-7]
context:
  - _bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md
after: [epic-place-trades-on-the-chart, epic-flexible-charts]
refined: true
hitl: false
risk: medium
---

# Tag trades from one shared list

## Description

You create, rename and delete entry and exit tags and put them on trades by hand, the same in both Chrome profiles. The old tags and tag buttons go, after a backup.

**Today:** tags are picked from buttons, boxes carry their own, and each Chrome profile keeps a copy of the list.

**Change:** one list of entry tags and exit tags, saved on the server. You add and remove them on a trade. Old tags are removed after a backup, and boxes have none.

**Not here:** AI tagging, which the next story adds.

## Requirements

- **E05-REQ-01 — Manage tags:** The app shall let the user create, view, rename and delete entry tags and exit tags.
- **E05-REQ-02 — One shared copy:** The app shall save the tag list and the tags of each trade only through the local server, as versioned records of their own keyed by trade uid, apart from the trade.
- **E05-REQ-03 — Tag by hand:** WHEN the user adds or removes a tag on a trade, the app shall save that change with the trade's tags.
- **E05-REQ-04 — Changes reach every trade:** WHEN the user renames or deletes a tag, the app shall show that change on every trade that had it.
- **E05-REQ-05 — Old tags go:** WHEN a Chrome profile first loads the new tags, the app shall remove the old tags on trades, on drawn boxes, on the server's tag list and in that profile, after a backup that holds them, and shall leave the new tag list unchanged.
- **E05-REQ-06 — No backup, no removal:** IF that backup fails, THEN the app shall remove nothing and shall tell the user.
- **E05-REQ-07 — No old pickers:** The app shall not offer the hand-picked tag buttons or tags on drawn boxes.
- **E05-REQ-08 — Filter by tags:** (OKR-3) The Strategy Builder shall filter and break down results by entry tags and exit tags.
- **E05-REQ-09 — Export and import:** WHEN the user exports and then imports, the app shall keep the tag list and the tags of each trade.
- **E05-REQ-10 — Failed tag save:** IF a tag change cannot be saved, THEN the app shall show an error and shall not show the change as saved.
- **E05-REQ-33 — Old tags stay gone:** The app shall not restore an old tag after a server restart, a save from a page opened before the update, or an import of an older export.
- **E05-REQ-34 — Hidden with replay:** WHILE replay has not reached an exit or an addition, the app shall hide the tags made from its note.
- **E05-REQ-35 — Tags follow deletes:** WHEN a trade or backtest is deleted, the app shall remove its tags and refuse later ones for it.

## Invariants & Boundaries

- Binding invariants: `INV-4`, `INV-7`
- Must not change: each trade's prices, results, notes and playbook.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E05-REQ-02 | A tag made in profile A, then reload profile B | Profile B shows it | Automated test and live app |
| E05-REQ-05 | A data folder with old tags | They are gone and the backup holds them | Automated test and live app |
| E05-REQ-06 | A backup that fails | Old tags remain and a message shows | Automated test and live app |
| E05-REQ-05 | A second profile with its own old tags opens later | Its tags are backed up and removed, and the new list is unchanged | Automated test and live app |
| E05-REQ-33 | Restart the server, save from a page opened before the update, import an old export | Old tags stay gone each time | Automated test and live app |
| E05-REQ-34 | Go back to before an exit and an addition | Their tags are hidden | Automated test and live app |
| All other requirements above | The situation each one names | The response it states | Automated test or live app |

Verify: On a scratch data folder, make a tag, add it to a trade, rename it, and filter by it in the Strategy Builder.

## References

- parent — {project-root}/_bmad-output/initiative-backtester-respec/tickets/epic-notes-become-tags/epic-notes-become-tags.md, section Requirements
- architecture — {project-root}/_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md, section Invariants and decisions (AD-1, AD-2, AD-5, AD-8, AD-9, AD-10)

## Notes

- Assumption: the new tag list starts empty, because the old list is removed with the old tags.
- Assumption: a box label that the app made from the box's tags goes with them, and a label you typed stays.
- High care: this removes user data. Check the backup can be restored on a copy of the data.
