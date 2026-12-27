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
refined: true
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
- INV-8: the entry-tag request holds only the entry note and existing entry tags.
- INV-5: with Ollama down or the model missing, the trade and notes are saved, and the trade is tagged later.
- The user creates, views, edits and deletes tags, and both Chrome profiles show them.
- The user has accepted the tags made for 20 notes.
- The AI setup analysis, the hand-picked tag buttons and the browser's own database are gone.

## Requirements

Tags by hand (story 1):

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

Tags from notes (story 2):

- **E05-REQ-11 — Entry tags:** WHEN an entry note is saved or changed, the server shall tag the trade from that note with entry tags.
- **E05-REQ-12 — Exit tags:** WHEN an exit note is saved or changed, the server shall tag the trade from that note with exit tags.
- **E05-REQ-13 — No hindsight:** The server shall put only the entry note, meaning the first note and the notes on additions, and the existing entry tags in an entry-tag request.
- **E05-REQ-14 — Reuse tags:** WHEN an existing tag fits a note, the server shall use that tag instead of creating a new one.
- **E05-REQ-15 — Local model only:** The server shall send notes only to Ollama on the user's computer, and shall refuse a cloud model or an Ollama address on another computer.
- **E05-REQ-16 — Model is a setting:** The server shall read the tagging model name from a setting of its own.
- **E05-REQ-17 — Saving comes first:** The app shall save a trade and its notes without waiting for tagging.
- **E05-REQ-18 — Ollama not running:** IF Ollama is not running, THEN the app shall say so, say how to start it, and tag the waiting trades once it runs.
- **E05-REQ-19 — Model not installed:** IF the model is not installed, THEN the app shall name it, show the command that installs it, and tag the waiting trades once it is installed.
- **E05-REQ-20 — Bad reply:** IF the reply is not a list of tag names, THEN the server shall reject it and leave that side untagged.
- **E05-REQ-21 — Three attempts:** IF three attempts on a note fail while Ollama and the model are available, THEN the app shall mark the note as not tagged until the user retries.
- **E05-REQ-22 — Hand changes stay:** WHEN a note is tagged again, the server shall keep the tags the user added by hand and shall not restore a tag the user removed by hand.
- **E05-REQ-23 — Emptied note:** WHEN a note is emptied, the server shall remove the tags the AI made from it.
- **E05-REQ-24 — Old trades:** WHEN the user accepts the quality check, the server shall tag every saved trade that has a note.
- **E05-REQ-25 — No lost edits:** Tagging shall not cause a save by the user to be refused or overwritten.
- **E05-REQ-26 — Quality check:** The app shall give the user a way to read the tags made for 20 notes without adding them to the tag list or to any trade.
- **E05-REQ-27 — Nothing before acceptance:** UNTIL the user accepts that check, the server shall not tag any trade.
- **E05-REQ-36 — Late reply:** IF the note has changed or the trade is gone when a reply arrives, THEN the server shall discard the reply and tag the changed note again.

Clean-up (story 3):

- **E05-REQ-28 — No setup analysis:** The app shall not offer the AI setup analysis or ask for an AI key.
- **E05-REQ-29 — Move before removing:** WHEN a Chrome profile still holds a playbook or EMA setting that the server lacks and that was not deleted, the app shall save it to the server before removing the browser database.
- **E05-REQ-30 — Move failed:** IF that move or its backup fails, THEN the app shall keep the browser database and shall tell the user.
- **E05-REQ-31 — Preferences kept:** WHEN the browser database is removed, the app shall keep that profile's time zone, chart layout, history length per timeframe, screenshot-on-close choice, session switches and time presets.
- **E05-REQ-37 — Nothing left unhandled:** The app shall remove the browser database only after reading it again and finding no record that is still to be moved or backed up.
- **E05-REQ-38 — Removed records stay removed:** The app shall not restore loose trades, old drawings, deleted playbooks or old tags while moving records.
- **E05-REQ-32 — Database gone:** The app shall not create a browser database.

## Boundaries

- Non-goal: bulk analysis on demand.
- Non-goal: grading trades or setups.
- Touch point: entry and exit notes — read only; owner: epic-place-trades-on-the-chart.

## References

- parent — {project-root}/_bmad-output/initiative-backtester-respec/initiative-backtester-respec.md, section Capabilities
- prd — {project-root}/_bmad-output/initiative-backtester-respec/prd-backtester-respec/prd-backtester-respec.md, section Epic map, E05
- architecture — {project-root}/_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md, section Invariants and decisions (AD-1, AD-2, AD-5, AD-8, AD-9, AD-10)

## Notes

- Decision: 2026-12-27, drawn boxes keep no tags; tags come from notes (user). Settles OQ-4.
- Decision: 2026-12-27, tags on old trades are removed after a backup, and old trades are tagged from their notes (user).
- Decision: 2026-12-27, a trade is tagged again when its note is edited (user).
- Decision: 2026-12-27, tagging uses a free local model through Ollama, not Claude or another paid service (user). This replaces the daily spending limit and the AI key in the architecture's AI section.
- Decision: 2026-12-27, the user checks the tags on 20 notes before relying on them (user).
- Assumption: this epic moves tags to the server only, then removes the browser's own database.
