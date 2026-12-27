---
title: "Notes become tags"
ticket: "epic-notes-become-tags"
status: built
interactive: false
review: medium
review_model: opus
baseline_revision: "dcde3e87d7cb9885dad607641480b5afa777c6e5"
---

Branch: claude/project-thread-r0z1d1
Baseline on main: 814 tests pass, tsc clean, lint 11 known problems.

## Progress

| Story | Commits | Result |
|---|---|---|
| 1 Tag trades from one shared list | be1233f, db349eb | built |
| 2 Tags from your notes | c9d32f4, 02aa090 | built |
| 3 Remove the AI analysis and browser database | b6b9999, 9a0bed8 | built |

Final state (9a0bed8): `npm test` 869 passed, `npx tsc -b` clean, lint 11 known problems (same as main). One combined live run on scratch data: no page errors, old tags backed up and gone, browser database gone, Tags screen opens.

## Rulings

- Ruling: story 2 is marked hitl, but its human steps (Ollama check, 20 notes) come after the code, so the code is built now. Coordinator's call; nothing is tagged until the user accepts the check.

## After merging

1. Run `npm install` in `backtester/`, then stop the app and run `npm start`.
2. Close other tabs of the app. Open it in each Chrome profile and reload once. The old tags are backed up and removed, what is only in the browser moves to the server, and the browser database is removed. If a message says something was not removed, keep the data and report it.
3. Start Ollama and run `ollama pull qwen3.5:4b`. In **Tags**, check 20 notes with `qwen3.5:4b` and `llama3.1`, then accept the better one. No trade is tagged before that.
4. Delete the old AI keys, `AI_PROVIDER` and `AI_MODEL` from `backtester/.env`.

## Verification & AC Proof

| ID | Proof |
|---|---|
| E05-REQ-01 | [story 1](tickets/story-tag-trades-from-one-shared-list-result.md) |
| E05-REQ-02 | [story 1](tickets/story-tag-trades-from-one-shared-list-result.md) |
| E05-REQ-03 | [story 1](tickets/story-tag-trades-from-one-shared-list-result.md) |
| E05-REQ-04 | [story 1](tickets/story-tag-trades-from-one-shared-list-result.md) |
| E05-REQ-05 | [story 1](tickets/story-tag-trades-from-one-shared-list-result.md) |
| E05-REQ-06 | [story 1](tickets/story-tag-trades-from-one-shared-list-result.md) |
| E05-REQ-07 | [story 1](tickets/story-tag-trades-from-one-shared-list-result.md) (part NOT VERIFIED) |
| E05-REQ-08 | [story 1](tickets/story-tag-trades-from-one-shared-list-result.md) |
| E05-REQ-09 | [story 1](tickets/story-tag-trades-from-one-shared-list-result.md) |
| E05-REQ-10 | [story 1](tickets/story-tag-trades-from-one-shared-list-result.md) |
| E05-REQ-11 | [story 2](tickets/story-get-tags-on-every-trade-from-your-notes-result.md) (part NOT VERIFIED) |
| E05-REQ-12 | [story 2](tickets/story-get-tags-on-every-trade-from-your-notes-result.md) |
| E05-REQ-13 | [story 2](tickets/story-get-tags-on-every-trade-from-your-notes-result.md) |
| E05-REQ-14 | [story 2](tickets/story-get-tags-on-every-trade-from-your-notes-result.md) (part NOT VERIFIED) |
| E05-REQ-15 | [story 2](tickets/story-get-tags-on-every-trade-from-your-notes-result.md) |
| E05-REQ-16 | [story 2](tickets/story-get-tags-on-every-trade-from-your-notes-result.md) |
| E05-REQ-17 | [story 2](tickets/story-get-tags-on-every-trade-from-your-notes-result.md) |
| E05-REQ-18 | [story 2](tickets/story-get-tags-on-every-trade-from-your-notes-result.md) |
| E05-REQ-19 | [story 2](tickets/story-get-tags-on-every-trade-from-your-notes-result.md) |
| E05-REQ-20 | [story 2](tickets/story-get-tags-on-every-trade-from-your-notes-result.md) |
| E05-REQ-21 | [story 2](tickets/story-get-tags-on-every-trade-from-your-notes-result.md) |
| E05-REQ-22 | [story 2](tickets/story-get-tags-on-every-trade-from-your-notes-result.md) |
| E05-REQ-23 | [story 2](tickets/story-get-tags-on-every-trade-from-your-notes-result.md) |
| E05-REQ-24 | [story 2](tickets/story-get-tags-on-every-trade-from-your-notes-result.md) |
| E05-REQ-25 | [story 2](tickets/story-get-tags-on-every-trade-from-your-notes-result.md) (part NOT VERIFIED) |
| E05-REQ-26 | [story 2](tickets/story-get-tags-on-every-trade-from-your-notes-result.md) |
| E05-REQ-27 | [story 2](tickets/story-get-tags-on-every-trade-from-your-notes-result.md) |
| E05-REQ-28 | [story 3](tickets/story-remove-the-ai-setup-analysis-and-browser-database-result.md) |
| E05-REQ-29 | [story 3](tickets/story-remove-the-ai-setup-analysis-and-browser-database-result.md) |
| E05-REQ-30 | [story 3](tickets/story-remove-the-ai-setup-analysis-and-browser-database-result.md) |
| E05-REQ-31 | [story 3](tickets/story-remove-the-ai-setup-analysis-and-browser-database-result.md) |
| E05-REQ-32 | [story 3](tickets/story-remove-the-ai-setup-analysis-and-browser-database-result.md) |
| E05-REQ-33 | [story 1](tickets/story-tag-trades-from-one-shared-list-result.md) |
| E05-REQ-34 | [story 1](tickets/story-tag-trades-from-one-shared-list-result.md) |
| E05-REQ-35 | [story 1](tickets/story-tag-trades-from-one-shared-list-result.md) |
| E05-REQ-36 | [story 2](tickets/story-get-tags-on-every-trade-from-your-notes-result.md) |
| E05-REQ-37 | [story 3](tickets/story-remove-the-ai-setup-analysis-and-browser-database-result.md) |
| E05-REQ-38 | [story 3](tickets/story-remove-the-ai-setup-analysis-and-browser-database-result.md) |
| INV-4 | [story 1](tickets/story-tag-trades-from-one-shared-list-result.md), [story 3](tickets/story-remove-the-ai-setup-analysis-and-browser-database-result.md) |
| INV-5 | [story 2](tickets/story-get-tags-on-every-trade-from-your-notes-result.md) |
| INV-7 | [story 1](tickets/story-tag-trades-from-one-shared-list-result.md), [story 2](tickets/story-get-tags-on-every-trade-from-your-notes-result.md) |
| INV-8 | [story 2](tickets/story-get-tags-on-every-trade-from-your-notes-result.md) |
| OKR-3 | [story 1](tickets/story-tag-trades-from-one-shared-list-result.md) (part NOT VERIFIED), [story 2](tickets/story-get-tags-on-every-trade-from-your-notes-result.md) (part NOT VERIFIED) |
| Done when: Entry tags come from the entry note and exit tags from the exit note | story 2, E05-REQ-11 and 12. Fake Ollama only; a real model is NOT VERIFIED. |
| Done when: INV-8: the entry-tag request holds only the entry note and existing entry tags | story 2, E05-REQ-13. |
| Done when: INV-5: with Ollama down or the model missing, the trade is saved and tagged later | story 2, E05-REQ-17 to 19. Fake Ollama. |
| Done when: The user creates, views, edits and deletes tags, and both Chrome profiles show them | story 1, E05-REQ-01 and 02. Two real Chrome profiles NOT VERIFIED. |
| Done when: The user has accepted the tags made for 20 notes | NOT VERIFIED: the user does this after merging. |
| Done when: The AI setup analysis, the hand-picked tag buttons and the browser database are gone | stories 1 and 3, E05-REQ-07, 28 and 32. |

## Review

Level: medium, one fresh reviewer per story on Opus, then one delegated fix pass each. Story 1: 4 findings, story 2: 6, story 3: 3. All 13 fixed with tests. The fix passes were not reviewed again. No findings rejected.

## Follow-ups

- `backtester/research/gold_ema10/agents/app_import/import_trades.py` still writes the old tag fields, which the server now drops. Not changed.
