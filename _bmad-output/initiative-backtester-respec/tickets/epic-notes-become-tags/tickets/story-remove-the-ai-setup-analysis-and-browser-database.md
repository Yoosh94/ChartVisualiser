---
id: 3
type: story
title: "Remove the AI setup analysis and browser database"
parent: "epic-notes-become-tags"
covers: [E05-REQ-28, E05-REQ-29, E05-REQ-30, E05-REQ-31, E05-REQ-37, E05-REQ-38, E05-REQ-32]
okrs: []
invariants: [INV-4, INV-7]
context:
  - _bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md
after: [2]
refined: true
hitl: false
risk: medium
---

# Remove the AI setup analysis and browser database

## Description

The AI setup analysis and the browser's own database are gone. Anything still only in a browser is moved to the server first, and each profile keeps its display preferences.

**Today:** a panel asks a paid AI service to analyse the chart, and the browser still has a database of its own.

**Change:** the panel and the AI keys go. Whatever is only in a browser moves to the server, then the database is removed. Time zone, chart layout and other display choices stay in each profile.

## Requirements

- **E05-REQ-28 — No setup analysis:** The app shall not offer the AI setup analysis or ask for an AI key.
- **E05-REQ-29 — Move before removing:** WHEN a Chrome profile still holds a playbook or EMA setting that the server lacks and that was not deleted, the app shall save it to the server before removing the browser database.
- **E05-REQ-30 — Move failed:** IF that move or its backup fails, THEN the app shall keep the browser database and shall tell the user.
- **E05-REQ-31 — Preferences kept:** WHEN the browser database is removed, the app shall keep that profile's time zone, chart layout, history length per timeframe, screenshot-on-close choice, session switches and time presets.
- **E05-REQ-37 — Nothing left unhandled:** The app shall remove the browser database only after reading it again and finding no record that is still to be moved or backed up.
- **E05-REQ-38 — Removed records stay removed:** The app shall not restore loose trades, old drawings, deleted playbooks or old tags while moving records.
- **E05-REQ-32 — Database gone:** The app shall not create a browser database.

## Invariants & Boundaries

- Binding invariants: `INV-4`, `INV-7`
- Must not change: each trade's prices, results, notes and playbook.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E05-REQ-29 | A profile with EMA settings only in the browser | They are on the server afterwards | Automated test and live app |
| E05-REQ-30 | The server down during the move | The database is still there and a message shows | Automated test and live app |
| E05-REQ-31 | All six preferences set, then update | All unchanged | Automated test and live app |
| E05-REQ-37 | An unreachable server during any move | The database remains | Automated test and live app |
| E05-REQ-38 | A profile holding loose trades and deleted playbooks | Neither comes back | Automated test and live app |
| All other requirements above | The situation each one names | The response it states | Automated test or live app |

Verify: Load a profile that has old browser data against a scratch data folder, then check the data is on the server and the database is gone.

## References

- parent — {project-root}/_bmad-output/initiative-backtester-respec/tickets/epic-notes-become-tags/epic-notes-become-tags.md, section Requirements
- architecture — {project-root}/_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md, section Invariants and decisions (AD-1, AD-2, AD-5, AD-8, AD-9, AD-10)

## Notes

- High care: this removes user data. Check each record kind arrives on the server from a seeded old profile.
- Each Chrome profile moves its own data the first time it loads the new version.
