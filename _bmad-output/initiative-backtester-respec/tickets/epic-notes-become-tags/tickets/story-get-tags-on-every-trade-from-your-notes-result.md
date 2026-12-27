---
title: "Get tags on every trade from your notes"
ticket: 2
status: built
interactive: false
review: none
baseline_revision: "db349ebc3a88c0da3f45a85b9c261e036bf1412b"
---

# Result

The server tags trades from their notes with a model in Ollama on the user's computer. Nothing is tagged until the user checks the tags for 20 notes and accepts them in the Tags dialog. No review was run.

No real model was tried. There is no Ollama where this was built, so all runs used a fake Ollama HTTP server (`backtester/src/test/fakeOllama.mjs`). Tag quality, speed and the behaviour of real `qwen3.5:4b` and `llama3.1` are NOT VERIFIED. The API shapes were read from the Ollama repository (`docs/api.md`, `docs/capabilities/`, `api/types.go`, `server/routes.go`).

## What the user has to do after merging

1. Get the new code, stop the app and run `npm start` again.
2. Make sure Ollama is running. In a terminal, run `ollama pull qwen3.5:4b`.
3. Open the app, click **Tags**, and under **Tags from notes** click **Check 20 notes**. Then choose `llama3.1` in **Model** and click **Check 20 notes** again. The two answers show side by side.
4. Read the tags. If one model is good enough, click **Tags are good: tag my trades with ...** under the table. If neither is, do nothing: no trade is tagged.

No setting in `backtester/.env` is needed. The accepted model is the one used.

## Verification & AC Proof

Paths are relative to `backtester/`. "Test" is `server/tagging.test.mjs`. "Live" is a Playwright run of the app on a scratch `DATA_DIR` with invented prices and trades, its own ports, and the fake Ollama. All 844 tests pass (826 before), `npx tsc -b` is clean, and `npm run lint` has the same 11 problems as before. The live run logged 0 page errors.

| ID | Implementation (file:line) | Executed Test / Command | Observed Result |
|---|---|---|---|
| E05-REQ-11 | `server/tagNotes.mjs:21`, `server/tagging.mjs:167` | Test "tags old trades once accepted"; live | The note about a supply area gave the entry tag "supply" (the fake picks words from the note). With a real model NOT VERIFIED. |
| E05-REQ-12 | `server/tagNotes.mjs:21`, `server/tagging.mjs:143` | same | Exit notes gave exit tags, with the time of the exit. |
| E05-REQ-13 | `server/tagNotes.mjs:54` | same; live, requests read at the fake | An entry request held one entry note and the entry tag names. No exit note, exit tag, price or result. Each note on an addition is sent by itself. |
| E05-REQ-14 | `server/tagNotes.mjs:54`, `server/tags.mjs` (`ensure`) | Test "uses an existing tag" | The request named the existing tags. A reply that differed in case and hyphens used the existing tag. Whether a real model picks an existing tag NOT VERIFIED. |
| E05-REQ-15 | `server/ollama.mjs:20`, `:23`, `:68` | Tests "only Ollama on this computer"; live | A `-cloud` name, a local name that stands for a cloud model, and an address on another computer were refused with a message. Nothing was sent. Redirects are not followed. |
| E05-REQ-16 | `server/tagging.mjs:53` | Tests "keeps to TAGGING_MODEL", "can compare two models" | The name is `TAGGING_MODEL`, else the accepted model, else `qwen3.5:4b`. `AI_MODEL` is not read. |
| E05-REQ-17 | `server/index.mjs:358` | Test "waits while Ollama is off"; live | A note saved at once with Ollama off and while a reply was held back. |
| E05-REQ-18 | `server/ollama.mjs`, `src/components/ServerNotice.tsx` | same; live | The message named Ollama and `ollama serve` and counted the waiting notes. After the start, the tag showed without a reload. |
| E05-REQ-19 | `server/ollama.mjs:68` | Test "names a model that is not installed"; live | The message showed `ollama pull qwen3.5:4b`. The note was tagged once the model was there. |
| E05-REQ-20 | `server/tagNotes.mjs:72` | Test "reads only a list of tag names"; live | A sentence, a number in the list and an empty name were rejected. No tag was added. |
| E05-REQ-21 | `server/tagging.mjs:143`, `:295`, `src/components/Tags/TradeTags.tsx` | Test "gives a note three tries"; live | Three requests, then a mark on the trade, kept over a restart. **Retry** tagged it. Tries with Ollama off or no model did not count. |
| E05-REQ-22 | `server/tagNotes.mjs:92` | Test "tags a note again when it changes"; live | A removed tag did not return after an edit. Hand tags stayed. |
| E05-REQ-23 | `server/tagging.mjs:133` | Test "removes the tags made from an emptied note"; live | The AI tags of the emptied note went, with Ollama off too. Hand tags stayed. |
| E05-REQ-24 | `server/tagging.mjs:94` | Test "tags old trades once accepted"; live | Both saved trades were tagged after acceptance. |
| E05-REQ-25 | `server/docStore.mjs:111`, `server/backtests.mjs:31` | Test "refuses no save of the user"; live | A hand tag and a note edit during a reply both saved. A page opened before tagging saved a hand tag. A save that knew of no record (as an import makes) was merged. An import through the app while tagging was NOT VERIFIED live. |
| E05-REQ-26 | `server/tagging.mjs:206`, `:249`, `src/components/Tags/TaggingPanel.tsx` | Test "tags no trade ... while the check runs"; live | 20 rows, 4 from saved notes and 16 samples, two model columns. The tag list and the trades did not change. |
| E05-REQ-27 | `server/tagging.mjs:168`, `:280` | same; live | Before acceptance: no request, no tag, no trade tagged. Acceptance is refused for a model that was not checked. |
| E05-REQ-36 | `server/tagging.mjs:143`, `server/backtests.mjs:252` | Test "discards a reply"; live | A reply about a changed note was dropped and the new note was tagged. A reply for a deleted trade wrote nothing. |
| INV-5 | `server/index.mjs:358` | as E05-REQ-17 to 21 | The trade and notes stayed, and were tagged later. |
| INV-7 | | `npm test`; live | The app stayed usable with Ollama off, the model missing and a refused setting. |
| INV-8 | `server/tagNotes.mjs:21` | as E05-REQ-13 | The entry request had no exit note or result. |
| Trades unchanged | `server/tagging.mjs` writes only `tags`, `trade-tags`, `tag-notes`, `tagging` | code | The tagger writes no trade or backtest. |
| OKR-3 | | | NOT VERIFIED: it needs real tags. |
| Verify: note on a scratch folder with Ollama running | | | NOT VERIFIED with real Ollama. Done with the fake. |

## Notes

- Each note is tagged by itself: the first entry note, each note on an addition and each exit note. So each tag has the time of its note, and replay hides it until then.
- An AI tag in `trade-tags/<uid>` lists in `from` the notes that gave it. `tag-notes/<uid>` holds what was tagged of each note, and `tagging/accepted` the acceptance. Only the server writes these two.
- The check's answers are held in memory and go when the server stops.
- A request sends at most 4000 characters of a note and 200 existing tag names.
- Requests send `think: false`, so that a thinking model answers directly. Whether real `qwen3.5:4b` still follows the reply shape then is NOT VERIFIED. A code block around the reply is accepted.
- Once accepted, tagging can be stopped only by stopping Ollama. There is no off switch.
- Changing the model does not tag old notes again.
- `STORE_VERSION` is 11.

## Review fixes

- An import's tags, and a hand change to a trade's tags, are saved from the copy they were built from, so a list load in between no longer makes them overwrite the tagger's tags.
- A 503, or a failed or timed-out request after which the model also fails a tiny test request (the note "test"), counts no try: the pass stops and says why. If the test request is answered, the try counts against that note, so one bad note is given up after three tries. The last error is shown beside "not tagged".
- Nothing is tagged while the model in use differs from the accepted one.
- Tags of emptied notes go after each reply during a pass, also tags that came with an import.
- Creating a tag that was just made elsewhere uses that tag.
- Checked with the fake Ollama only.
