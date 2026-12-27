---
id: 2
type: story
title: "Get tags on every trade from your notes"
parent: "epic-notes-become-tags"
covers: [E05-REQ-11, E05-REQ-12, E05-REQ-13, E05-REQ-14, E05-REQ-15, E05-REQ-16, E05-REQ-17, E05-REQ-18, E05-REQ-19, E05-REQ-20, E05-REQ-21, E05-REQ-22, E05-REQ-23, E05-REQ-24, E05-REQ-25, E05-REQ-26, E05-REQ-27, E05-REQ-36]
okrs: [OKR-3]
invariants: [INV-5, INV-7, INV-8]
context:
  - _bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md
after: [1]
refined: true
hitl: true
risk: medium
---

# Get tags on every trade from your notes

## Description

A free model running through Ollama tags each trade from its entry and exit notes, without holding up a trade. A person installs Ollama and the model and judges the tags on 20 notes.

**Today:** tags are only added by hand.

**Change:** after a note is saved, a model on your computer adds tags: entry tags from the entry note only, exit tags from the exit note. It reuses your tags. If Ollama is not running or the model is missing, everything still saves and is tagged later.

**Your part:** install Ollama and the model, then read the tags for 20 notes and say whether they are good enough.

## Requirements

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

## Invariants & Boundaries

- Binding invariants: `INV-5`, `INV-7`, `INV-8`
- Must not change: each trade's prices, results, notes and playbook.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E05-REQ-11 | Note: "traded a 15-minute breakdown into a 30-minute supply area" | A supply tag on the entry side | Automated test and live app |
| E05-REQ-13 | A closed trade with both notes | The entry request holds no exit note, exit tag or result | Automated test and live app |
| E05-REQ-18 | Ollama stopped, note saved, Ollama started | The note saves, a message shows, the tag arrives | Automated test and live app |
| E05-REQ-22 | Remove an AI tag, then edit the note | The removed tag does not return | Automated test and live app |
| E05-REQ-25 | Edit a trade while it is being tagged, and save from a page opened before tagging | Both edits save and the tags stay | Automated test and live app |
| E05-REQ-36 | Change a note, or delete the trade, while the model is answering | The old reply is discarded | Automated test and live app |
| E05-REQ-27 | Before the check is accepted | No trade is tagged and the tag list is unchanged | Automated test and live app |
| E05-REQ-15 | A cloud model name in the setting | Refused with a message | Automated test and live app |
| All other requirements above | The situation each one names | The response it states | Automated test or live app |

Verify: With Ollama running, write a note on a scratch data folder and see its tags.

## References

- parent — {project-root}/_bmad-output/initiative-backtester-respec/tickets/epic-notes-become-tags/epic-notes-become-tags.md, section Requirements
- architecture — {project-root}/_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md, section Invariants and decisions (AD-1, AD-2, AD-5, AD-8, AD-9, AD-10)

## Notes

- Decision: 2026-12-27, a free local model through Ollama, not Claude or another paid service, so there is no spending limit (user).
- Decision: 2026-12-27, a trade is tagged again when its note is edited (user).
- Decision: 2026-12-27, the user checks the tags on 20 notes before relying on them (user).
- Assumption: the 20-note check compares qwen3.5:4b (https://ollama.com/library/qwen3.5/tags) with llama3.1 (checked 2026-12-27), and the better one is kept. Neither is tried yet.
- Assumption: if fewer than 20 real notes exist, sample notes make up the rest.
- Assumption: a tag the user deleted can be created again by a later tagging.
