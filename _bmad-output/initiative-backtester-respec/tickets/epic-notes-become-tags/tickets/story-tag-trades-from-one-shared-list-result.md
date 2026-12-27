---
title: "Tag trades from one shared list"
ticket: 1
status: built
baseline_revision: "dcde3e87d7cb9885dad607641480b5afa777c6e5"
interactive: false
---

# Result

There is one list of entry tags and exit tags, saved on the server. You add and remove them on a trade. The old tags and tag buttons are removed after a backup. No review was run.

## Verification & AC Proof

Paths are relative to `backtester/`. "Live" is a Playwright run against the app on a scratch `DATA_DIR` with invented prices and records, on its own ports. Final checks: `npm test` 822 passed (66 files), `npx tsc -b` clean, `npm run lint` 11 problems, the same count as before.

| ID | Implementation (file:line) | Executed Test / Command | Observed Result |
|---|---|---|---|
| E05-REQ-01 | `src/components/Tags/TagManager.tsx:78`, `src/utils/tagStore.ts:81`, `server/tags.mjs:48` | `server/tags.test.mjs`, `src/utils/tagStore.test.ts`; live | Entry and exit tags were created, renamed and deleted. A second "supply" entry tag was refused with a message. |
| E05-REQ-02 | `server/tags.mjs:16`, `server/backtests.mjs:215`, `server/index.mjs:36` | `server/tags.test.mjs`; live | The trade record had no tags; `trade-tags/<trade uid>` held them with a revision. A second browser context showed the tag after reload. |
| E05-REQ-03 | `src/components/Tags/TradeTags.tsx:35`, `src/utils/tagStore.ts:106` | `src/utils/tagStore.test.ts`; live | Add and remove by hand were saved in the trade's tag record. |
| E05-REQ-04 | `src/utils/tags.ts:16` | `src/utils/tags.test.ts`; live | A rename showed on the trade. A deleted tag no longer showed. |
| E05-REQ-05 | `src/utils/oldTags.ts:31`, `server/oldTags.mjs:111`, `src/store/useStore.ts:1207` | `server/oldTags.test.mjs`, `src/utils/oldTags.test.ts`; live | Old tags left the trade, the backtest, the boxes and the old list. The backup held them. A second context with its own old tags was backed up and cleared, and the new list did not change. |
| E05-REQ-06 | `server/oldTags.mjs:111`, `src/components/ServerNotice.tsx` | both `oldTags` tests; live, with a file in place of the backups folder | Nothing was removed, no marker was written, and the message showed. The next load removed them. |
| E05-REQ-07 | `src/components/Controls/DrawingToolbar.tsx`, `src/components/Trade/TradePanel.tsx` | `grep` of `src/components` for the old pickers and fields; live screenshot of the toolbar and trade panel | No matches, and no tag picker showed. The pickers for a selected box and a new trade draft were NOT VERIFIED live. |
| E05-REQ-08 | `src/components/Strategy/StrategyBuilder.tsx:152`, `src/utils/tags.ts:34`, `src/utils/tags.ts:51` | `src/utils/tags.test.ts`; live | The filter matched 1 of 1 trade with the used tag and 0 with an unused one. Both breakdown tables showed count, win rate and average RR. |
| E05-REQ-09 | `src/utils/importExport.ts:106` | `src/utils/tagExport.test.ts`; live | The export held the tag list and the trade's tags. Import added no duplicate tags and saved the tags of the copied trade. |
| E05-REQ-10 | `src/utils/tagStore.ts:106`, `src/components/Tags/TradeTags.tsx` | `src/utils/tagStore.test.ts`; live, with tag saves answered 500 | An error showed and the tag did not show as added. |
| E05-REQ-33 | `server/index.mjs:329`, `server/backtests.mjs:81`, `server/oldTags.mjs:126` | `server/oldTags.test.mjs`, `src/utils/tagExport.test.ts`; live, after a server restart | Saves that carried old tags were accepted with the tags taken off. The old list was not recreated. Import of an older export brought no old tags. The old page was simulated with direct requests, not with a build from before this change. |
| E05-REQ-34 | `src/utils/tags.ts:16`, `src/utils/tags.ts:27` | `src/utils/tags.test.ts`; live | Before the exit, the exit tag was hidden. Before the addition, its tag was hidden too. The note-made tag was written into the record by the test script, because AI tagging is not built. |
| E05-REQ-35 | `server/backtests.mjs:21`, `server/index.mjs:308` | `server/tags.test.mjs`; live for a deleted backtest | The tag record was removed and a later save was refused with 409. Deletion of a single trade was checked by the automated test only. |
| INV-4 | `server/tags.mjs`, `server/backtests.mjs:215` | as E05-REQ-02 | The list and the tags of each trade are shared through the server. |
| INV-7 | `src/utils/oldTags.ts:31` | `npm test`; live | The app stayed usable after a failed backup and a failed save. The live run logged 0 page errors. |
| Trades unchanged | `server/tagRules.mjs:55` | `server/oldTags.test.mjs` | Trade prices, note and playbook were equal before and after removal, apart from the tag fields. |
| Backup restore | `server/backup.mjs` | server started on a copy of the `before-removing-old-tags` folder | The server returned the trade, boxes, old list and playbook with their old tags. |
| OKR-3 | as E05-REQ-08 | as E05-REQ-08 | The filter and breakdown work. The key result itself is NOT VERIFIED. |

## Notes

- Tag records use a random `uid`, not a slug `id` as the old tag definitions did.
- A tag added by hand on the entry side has no time. One added on the exit side has the time of the latest exit.
- The Strategy Builder counts the tags of all saved trades, whatever the replay time.
- `research/gold_ema10/agents/app_import/import_trades.py` still writes old tag fields. The server now drops them.

## Review fixes

- A failed save of a trade's tags during import is now tried again, and the rest of the file is still added.
- When the answer to the old-tag removal is lost, the message no longer says that nothing was deleted.
- A tag created while the tags are loading is no longer overwritten.
- `AGENTS.md` and `backtester/README.md` describe the tags as they are now.

After these fixes: `npm test` 826 passed (66 files), `npx tsc -b` clean, `npm run lint` 11 problems.
