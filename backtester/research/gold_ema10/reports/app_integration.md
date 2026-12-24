# App integration: importing the 10-EMA trades into ChartVisualiser

**Status.**
- Tag definitions now sync between the two Chrome profiles, and **trade deletes now propagate as tombstones** (option A, approved by the lead). That also fixes the trader's own cross-profile deletes.
- 25 new vitest tests: 16 for tag sync, 9 for trade tombstones.
- The importer is written and was proven end to end against a scratch copy of the store: 56/56 checks, plus 6 tests that run the app's own sync code. Nothing was written to `backtester/server/data`.
- The real import has not been run; it waits for the final trade set.

## 1. App changes

| File | Change | Why |
|---|---|---|
| `src/utils/tagSync.ts` (new) | Server helpers for a `tag-definitions` collection keyed by tag id: `serverSaveTagDefinition`, `serverListTagDefinitions`, `tagStamp`, `tagSyncDirection`, `DELETED_TAGS_SETTING`. | Tag definitions lived only in each profile's IndexedDB. Trades store tag **ids** and get the name and colour from the definition. So tags from the importer, or from the other profile, showed up as bare ids and could not be picked or filtered. |
| `src/types/index.ts` | `TagDefinition` gains optional `updatedAt` and `deletedAt`. | The sync needs to know which copy is newer, and needs tombstones. |
| `src/db/database.ts` | `getDeletedTagDefinitions` / `addDeletedTagDefinition` / `forgetDeletedTagDefinitions` (a local delete record in `settings`). | A delete made while the server is down must be pushed later, not undone by the server's still-live copy. |
| `src/store/useStore.ts` | `loadTagDefinitions` seeds as before, then runs the new `syncTagDefinitionsFromServer`. `addTagDefinition` stamps `updatedAt` and pushes. `removeTagDefinition` records the delete locally and writes a tombstone. | Pull and merge on load, push on add, tombstone on remove. |
| `src/store/tagDefinitionSync.test.ts` (new) | 16 tests against an in-memory fake of the Node store. Covers first-sync publish, pull keeping the server timestamp (no ping-pong), push on add, tombstone on delete, a delete arriving from the other profile, an offline delete, re-creation after delete (both directions), newest-wins, two legacy copies, junk documents, server down, and concurrent syncs. | Same style as `reconcilePlaybooks.test.ts`. |
| `src/utils/tradeSync.ts` | `serverTombstoneTrade`: the whole last trade plus `deletedAt`, with `updatedAt` bumped. `DELETED_TRADES_SETTING`. `serverDeleteTrade` is kept, documented as purge-only. | Trades had no tombstones. `syncTradesFromServer` pushes any local trade missing on the server back up, so a delete made in one profile, or by the importer, was undone by the other profile. |
| `src/types/index.ts` | `Trade.deletedAt?` (set only on a server tombstone) | |
| `src/db/database.ts` | `getDeletedTradeUids` / `addDeletedTradeUids`: a local record of dead uids, as for playbooks. It only writes when a uid is new, because every sync re-reports every tombstone. | |
| `src/store/useStore.ts` | `removeTradeById` records the uid and writes a tombstone instead of deleting the document (still deleting the screenshot doc). `syncTradesFromServer` handles tombstones first (rules below). | |
| `src/store/tradeTombstones.test.ts` (new) | 9 tests. They cover the five the lead listed: a tombstone drops the local copy; a tombstoned uid is never re-pushed; a local-only trade is still pushed; a newer live server trade still pulls; the remove path writes a full tombstone. Plus: server down deletes nothing; the pull never inserts a tombstone; an offline delete is tombstoned on the next sync; an open position deleted elsewhere is cleared. | |

**Trade tombstone rules** (the lead's six, as implemented in `syncTradesFromServer`):
- **Only a tombstone for that exact uid removes a local trade** (and its local screenshots). A trade merely missing from the server is still pushed up, as before. A server that is down removes nothing.
- **A tombstone beats a live local copy whatever the timestamps.** Tombstoned uids go into the local dead record, and a dead uid is never pulled or pushed again. A position still open in this profile is cleared, so its next candle can't re-push it.
- **An offline delete catches up.** A delete made while the server was down, where the server still holds a live copy, is tombstoned from that copy on the next sync. Otherwise the other profile would keep the trade forever.
- **Tombstones never reach local consumers.** They are never inserted into IndexedDB, and every consumer of trades (stats, trade list, day loader, Strategy Builder, export) reads IndexedDB. The only consumer of the server collection is this sync, plus the importer, which also treats a tombstone as deleted, never as existing. No other code or script reads `server/data/trades`; I grepped the whole repo.
- **Screenshot documents** are deleted with the trade (app and importer) and are only ever loaded for trades in the list.

**Sync rules** (mirroring `playbookSync.ts`, with one deliberate difference):
- A tag's id is its slugified name, so it is already the same in every profile. No uid mapping is needed.
- Re-creating a deleted tag produces the **same id**. So a tombstone cannot simply win forever the way a playbook tombstone does, or the tag could never come back. Instead, the newest change wins: add, edit and delete alike (`tagSyncDirection`).
- On an exact tie, a delete beats a live copy.
- Tags from before syncing, including the seeded defaults, carry no timestamp and count as oldest. Two such copies of the same id are left as each profile has them. They share a slug, so at most the colour differs, and neither side keeps overwriting the other.
- The sync is fail-soft: with the server down it pulls nothing and everything keeps working locally.
- Concurrent calls share one pass, because React StrictMode mounts twice in dev.

## 2. Tests, type-check, lint (before → after)

| Check | Before my change | After |
|---|---|---|
| `npm test` (vitest run) | 190 passed, **14 failed** (all in `useStore.test.ts`), 68 unhandled errors | 215 passed (+25 new), **the same 14 failed**, 35 unhandled errors |
| `tsc -b` (the type-check half of `npm run build`) | 2 errors, both in `components/Chart/ChartContainer.tsx` (unused `EMAConfig` import at l.14; `LineData` time type at l.1686) | the same 2, nothing new |
| `npm run lint` | 12 errors + 3 warnings, all in `components/*` (react-hooks rules) | the same 15, nothing new. New and changed files, including the importer's `.ts` test files, lint clean. |

Notes on the before/after numbers:
- **The 14 failures are older than my change.** Those tests assume that `startBacktest` opens the first date (it now opens the latest), that navigation is synchronous (it is now async), and that placement has a `takeProfit` step (it is now `confirm`). One of them is the old `removeTradeById` test. It still fails at its setup (`currentDayTrades[0]` is undefined, l.697) before it reaches the changed remove path; `tradeTombstones.test.ts` covers that path.
- **The unhandled errors are also older, and all come from `useStore.test.ts`.** Closing a trade auto-captures screenshots, and lightweight-charts fails under jsdom (`matchMedia is not a function`, `Value is null`). How many appear depends on timing, which is why the count differs between runs.
- **`npm run build` fails today** because of the 2 `tsc` errors.

## 3. What a GOLD_DUKA trade document must look like

I checked this against all 30 real gold trades in `server/data/trades` ("raja banks") and the code that reads them. The pnl, R, riskReward, pnlPercent, duration, legs and maxRR formulas hold on every trade except the one with a partial exit, which follows the partial-exit rules.

**Which day a trade appears on:**
- `loadTradesForDate` → `getTradesByDate(symbol, date)` matches `backtestDate` **exactly**.
- A day is the calendar day in the display timezone, offset re-resolved per date (DST-aware).
- The GOLD_DUKA day list comes from `public/data/GOLD_DUKA/dates.json`. That file was computed in JST (`offsetHours: 9`): Mon–Sat, **no Sundays**.
- With the display set to London:
  - every Mon–Fri London date is navigable;
  - the Saturdays in the list are empty (0 London bars in 2025);
  - Sunday bars exist only at 22:00–23:59, the session open, and show as context before Monday.
- So `backtestDate` = the **London calendar date of the fill, with Sunday folded into Monday**. That is the research's `sess_ldn`.

| Field | Convention (evidence) | Importer writes |
|---|---|---|
| `uid` | UUID; the server file name and the sync key | `uuid5(fixed namespace, trade_id)`, so re-runs update instead of duplicating |
| `datasetName`, `symbol` | `GOLD_DUKA` | same |
| `backtestDate` | see above | London date of `fill_ts`, Sunday → Monday; checked against `dates.json` |
| `entryTime`, `exitTime`, `legs[].time` | epoch **seconds, UTC**, the **open** time of the 1m candle the fill/exit happened on (`candle.time`) | `fill_ts`, `exit_ts` |
| `entryPrice`, `exitPrice`, `weighted*Price` | the fill and exit prices (equal to the weighted prices for one full-size leg) | `fill_px`, `exit_px` |
| `initialStopLoss` / `stopLoss` | the stop at entry, which defines 1R / the *current* stop (a trailed stop exits at `stopLoss`) | `stop_px` / `exit_stop_px` (default `stop_px`) |
| `takeProfit` | optional | `tp_px`; omitted when NaN |
| `legs` | `[{tradeId, type:'entry', time, price, size:1}, {…, type:'final_exit', pnl, rMultiple}]`. `tradeId` is the creating browser's local IndexedDB id; nothing reads it back. | `tradeId: 0` |
| `status`, `closeReason` | `closed`. Reasons: `stop_loss` / `take_profit` / `manual` / `timeout`. The list and the stats count only closed trades. | mapped: stop/trail/be → `stop_loss`, tp → `take_profit`, eod/time → `timeout` |
| `pnl` = `realizedPnl` | price points × size (= $/oz for gold) | `dir × (exit − fill)` |
| `rMultiple` | Σ leg R; risk comes from `initialStopLoss` (≤ −1 when the price gapped through the stop) | from the prices; cross-checked against `r_multiple` |
| `riskReward`, `pnlPercent`, `duration` | `|pnl / risk|`, `pnl / entry × 100`, `exit − entry` in seconds | same |
| `maxFavorableExcursion`, `maxAdverseExcursion` | price points, max over the bars from the fill through the exit bar. The app includes the exit bar's full range, so MAE ≥ risk on a stop. | `mfe_usd`, `mae_usd` |
| `maxRR` | `min(MFE / risk × size, 20)` | `min(mfe_usd / risk, 20)` |
| `potentialMaxRR` | computed at close: MFE/risk from the entry bar until the **original** stop would be hit or the day's candles end, capped at 20 | `max_r`, clipped to [0, 20] |
| `unrealizedPnl` | a stale mark-to-market; meaningless once closed | `0` |
| `metadata.*Tags` | tag **ids** (slugs). The list looks each one up among the definitions of its own type. Zone tags go in `entryZoneTags` (what the Strategy Builder's "entry zone" filter reads). | ids from the input's names; `exitZoneTags: []`, `referenceTags: []` |
| `metadata.entry/exitTimeOfDay`, `…DayOfWeek` | `HH:MM` / `Tue` in the display timezone. Minute precision, **no bucketing**. The Strategy Builder buckets 30-minute slots itself, from `entryTime`. The app records the order *placement* time as `entryTimeOfDay`, so a pending order's fill can come later. Manual closes store the exit time in UTC (an app bug, §10). | London time of the fill and the exit |
| `playbookName` / `playbookId` | the name is the source of truth. `playbookId` is the creating profile's `++id`, and every profile re-points it by normalised name in `reconcilePlaybooks()` after each sync. | `playbookName: "10ema"`; `playbookId` omitted |
| `id`, `hasScreenshots` | per-browser id (ignored on pull); `hasScreenshots` is true only when images exist in `trade-screenshots/<uid>` | omitted |
| `createdAt`, `updatedAt` | ISO-8601 UTC with milliseconds and `Z`. `updatedAt` decides newest-wins sync. | import time; `createdAt` is kept on update |
| `usedReferenceContext`, `comment` | `false`; free text | `false`; the input's `comment` |

**Playbook document:**
- uid `pbl-1wb0p1d-5`, which is `legacyPlaybookUid("10ema")`. The Python FNV-1a port reproduces the real `pbl-` uids on the server. The one exception is a tombstoned `8:45 sweep` row whose uid came from an older name.
- Fields: `{uid, name: "10ema", description, createdAt, updatedAt}`.
- The name-derived uid matters. `reconcilePlaybooks()` recreates a playbook that trades name under exactly this uid, prefers it when collapsing duplicates, and checks the delete record against it. A random uid would fight the app's repair logic.

**Tag document:** `{id, name, type, color, updatedAt}`.

## 4. The importer

`research/gold_ema10/agents/app_import/import_trades.py`. It uses only the standard library plus pandas.

```
python import_trades.py --input final_trades.pkl --dry-run      # plan only
python import_trades.py --input final_trades.pkl                # real store: HTTP to :8787, files if the server is down
python import_trades.py --input final_trades.pkl --prune        # also remove imported trades no longer in the input
python import_trades.py --delete [--force]                      # remove what it created
options: --limit N  --force  --strict  --description-file F  --rules TEXT
         --server URL --data-dir DIR --mode auto|http|files  --manifest PATH  --no-check-candles
```

**Input** (pickle or CSV). Required columns:
- `trade_id`, `direction` (`long`/`short` or ±1);
- `fill_ts`, `exit_ts`: epoch seconds UTC, the **open** time of the 1m bar;
- `fill_px`, `stop_px`, `tp_px` (NaN if none), `exit_px`;
- `close_reason`, `r_multiple`;
- `max_r`: potential max R to eod, ≤ 20;
- `mfe_usd`, `mae_usd`: in-trade excursions in $;
- `pattern_tags`, `zone_tags`, `interaction_tags`: lists of names; in a CSV, a JSON/Python list or `a|b`;
- `comment`.

Optional: `exit_stop_px`. The full spec is in the module docstring.

**Safety:**
- **Deterministic uids and a manifest.** The default manifest is `agents/app_import/manifests/manifest_<data-dir>.json`. It records every document created and the `updatedAt` written.
- **A document is "ours" only if it is in the manifest and unchanged since.** Documents it didn't create are only referenced, never written. An existing live "10ema" playbook, an app default tag such as `15m-demand`, or a tag another profile already pushed is referenced as it is.
- **App edits are protected.** A trade, tag or playbook edited in the app after the import is skipped unless `--force`. So are imported documents deleted in the app since.
- **Deleted playbook.** If the app deleted the playbook, a re-import stops. With `--force` it re-creates the playbook under a fresh uid, because profiles never pull a deleted uid again.
- **Unchanged rows are not rewritten**, so profiles don't re-pull them. Numbers are written in JS form (`2`, not `2.0`) to match what the server stores.
- **Target guard.** It refuses to run if `--server` does not serve `--data-dir`: it compares the listings and then checks that the first write appears on disk. This guard is what keeps a test run away from the real store.
- **Validation:**
  - rejects rows that are malformed or have the stop on the wrong side;
  - rejects millisecond or naive timestamps;
  - warns when `r_multiple` disagrees with the prices, `max_r` < in-trade R, or realised R > max R;
  - warns when a `backtestDate` isn't navigable, or an exit falls on a later London day;
  - warns when a fill or exit price is outside the app's own 1m bar at that timestamp. That check catches London-vs-UTC and wrong-price mistakes; it cannot catch a one-bar (close-vs-open) shift when both bars contain the price.
- **Delete behaviour.** `--delete` and `--prune` touch only uids in the importer's own manifest, and **tombstone everything**:
  - trades: the whole last document plus `deletedAt`; their screenshot doc is deleted;
  - tags and the playbook, as the app does.

  Profiles that already pulled them drop them on their next load.
- **Re-import after a delete.** A tombstoned uid is dead for good in every profile that saw it. So a trade (or the playbook) re-imported after the importer's own delete gets a fresh uid derived from its tombstone, and repeated runs agree on it. A trade or playbook deleted *in the app* stays deleted (`skip-deleted-in-app`) unless `--force`. Tombstones the importer wrote itself are remembered in the manifest.

## 5. End-to-end proof, without touching the real store

`agents/app_import/make_synthetic.py` builds 4 test trades from real universe fills (candle_b10 stop), with exits simulated the engine's conservative way on real 1m bars:
- a BST long reaching 2R;
- a GMT short that is stopped out;
- a trail-mode long running to eod;
- a Sunday 23:28 fill.

`agents/app_import/e2e/run_e2e.py` starts a second server (`DATA_DIR=<scratch>`, `AI_PROXY_PORT=8799`). It seeds the scratch store with copies of a real trade, a real playbook and a "foreign" PDH tag, then stops the server at the end. **56/56 checks passed.** Highlights:
- **Guard and dry run.** It refuses a mismatched `--data-dir` and writes nothing. A dry run writes nothing, not even the manifest.
- **Import paths.** `--limit 3` works, and a CSV re-import of all 4 creates only the 4th. An identical re-run writes nothing; two changed comments give exactly 2 updates.
- **Field comparison against the real gold trade.** Each imported trade has every field except the per-browser `id`, `playbookId` and `hasScreenshots`, adds no field, and has the same JSON types and the same metadata and leg keys. All formulas match.
- **Conventions.** The BST fill shows `06:14` (London, not UTC). The Sunday fill is filed under Monday 2026-09-21. eod → `timeout`, stop → `stop_loss`, 2R → `take_profit`.
- **Documents it didn't create** (the seeded copies, the foreign PDH, the app default `15m-demand`) stayed byte-identical through every step. A trade edited "in the app" was skipped, and kept live by `--delete` unless `--force`.
- **Delete.** `--delete` left full-document tombstones (`deletedAt` = `updatedAt` = delete time) for trades, tags and the playbook.
- **Re-import after deletes.** After its own `--delete`, a re-import re-creates everything under fresh uids: 4 new trade uids, disjoint from the old ones, and a fresh playbook uid. A trade deleted "in the app" stayed deleted. A playbook deleted "in the app" blocked the run until `--force`, which then re-created both under fresh uids.
- **File mode.** With the server stopped it wrote the files itself, and the restarted server served them. `--delete` writes tombstone files too.
- **`app_delete.e2e.test.ts`.** A profile that had already pulled the import ran `--delete`, then its next load dropped the trades, playbook and tags locally and pushed nothing back. A later load left the tombstones byte-identical.
- **The app's own code, on fresh profiles** (vitest with `e2e/vitest.e2e.config.ts`; the store, Dexie and sync code pointed at the scratch server):
  - pulls the playbook and all 4 trades, and re-points `playbookId` to the local row;
  - `getTradesByDate('GOLD_DUKA', backtestDate)` returns every trade, which is what opening that day shows;
  - every tag id resolves to a definition of the right type, so the list shows names, not ids;
  - the Playbook stats count all 4 trades with the right expectancy;
  - a second load and a second empty profile write **nothing** back.
- **Nothing** from the test appeared in `backtester/server/data`.

## 6. Proposed tag taxonomy

Short names. The id is the app's slug of the name. The importer takes the tags from the input columns, so trim freely.

| Type | Tag (id) | Colour | Meaning |
|---|---|---|---|
| pattern | 10EMA fixed / 10EMA trail / 10EMA next (`10ema-fixed` …) | `#4a9eff` (the app's pattern blue) | which entry-order variant filled |
| pattern | 15m trend PB (`15m-trend-pb`) | `#4a9eff` | pullback to the 15m 9 EMA in the 15m trend direction |
| zone | PDH, PWH, PMH, Asia H | amber `#f59e0b` `#d97706` `#b45309` `#fcd34d` | highs |
| zone | PDL, PWL, PML, Asia L | teal `#2dd4bf` `#14b8a6` `#0d9488` `#5eead4` | lows |
| zone | PDO, PDC, Day open, Week open | violet `#c4b5fd` `#a78bfa` `#8b5cf6` `#7c3aed` | opens and closes |
| zone | 15m Demand, 15m Supply, 30m Demand, 30m Supply | the app's own (`15m-demand` …) | **existing app defaults**: referenced, no new document |
| interaction | Bounce, Sweep, Reclaim, Retest, Fresh zone | `#f472b6` (the app's interaction pink) | how price met the level or zone |
| interaction | With 15m trend / Against 15m trend | `#f9a8d4` / `#be185d` | trend alignment |

Recommendations:
- Where a concept already exists as an app default, use its exact name: **1st Touch** for "Fresh zone", **Sweep & Reclaim**, **Break & Retest**. Otherwise the pickers show near-duplicate chips.
- Never use one name in two tag columns; the importer refuses that.
- Unknown names get the type's default colour.

## 7. How many trades the app handles comfortably

Measured with the app's own code: `e2e/list_bench.py` and `e2e/idb_bench.py` run headless Chrome on a throwaway profile, and `e2e/scale_check.py` measures the server. N is the total number of trades in the store, and the trade list shows all symbols (closed only by default).

| N trades | Server list per page load | First load of each profile (pull + re-point, Chrome IndexedDB) | Open trade list (dev React) | Each store update while the list is open |
|---|---|---|---|---|
| 1,000 | 0.55 s, 1.4 MB | 1.3 s | 0.39 s | 47 ms |
| 3,000 | 1.5–1.8 s, 4.3 MB | 6.9 s | 0.89 s | 123 ms |
| 10,000 | 7.1–8.6 s, 14 MB | 24.7 s | 6.1 s | 0.79 s |

**Comfortable: up to about 2,000 imported trades.** 3,000 works, but keep the trade list closed while replaying. Every revealed candle re-renders all its rows, because the list subscribes to the whole store and isn't virtualised. 10,000 is not recommended.

Where the cost sits:
- **The first load of each profile** does one IndexedDB transaction per trade, in the background. Trades appear when it finishes. After that, a load only lists and compares.
- **The server reads every trade file on every page load.**
- **The stats are cheap:** Playbook stats take about 0.1 s at 3,000 trades (jsdom). The chart only ever draws the markers of the day on screen.

## 8. Using it, and caveats

1. **Reload both Chrome profiles once before the real import.** That pushes each profile's own tags to the server (a first-sync union, see below), so the importer can reference them instead of adding colliding ones. Then run the import, then reload both profiles again.
2. **What the first load of each profile does:**
   - On mount, it pulls the tag definitions.
   - After the chart data loads, it pulls the `10ema` playbook, then all trades (timings in §7), then re-points them.
   - When a profile first runs the new code, the tag lists of the two profiles are merged into their union.
   - A tag deleted in one profile *before* this change comes back there once; delete it again, and that delete now propagates.
3. **Settings in each profile:**
   - Pick **GOLD_DUKA**; the app auto-selects the first ticker.
   - Set the display timezone to **London (GMT/BST)** in *each* profile. It's a per-profile setting that defaults to JST. In JST, entries after 15:00 UTC fall on the next JST day, and their markers never show.
4. **Where to review:**
   - Open a trade's date. Markers appear as the candles are revealed: an entry arrow, then a W/L exit arrow.
   - Trades panel → Playbook `10ema`.
   - Strategy Builder → tag filters and 30-minute entry slots.
5. **Cross-day exits.** A trade that exits on a later London day than its fill (fills after about 22:00 London, measured to the NY close) shows only its entry marker. The importer counts these trades and warns.
6. **Description display.** The playbook description renders on one un-wrapped line in the Playbook table. Keep `--description-file` text to a paragraph.
7. **Time display in the trade list.** The expanded row's "Entry Time" uses the browser's local time (Sydney on this PC). The `Entry: HH:MM` line uses London.
8. **A profile still on the old code.** A Chrome tab that hasn't reloaded since the tombstone change still runs the old sync, which ignores `deletedAt`. It will upsert a tombstone as a live trade and keep showing it until it reloads. Because tombstones carry the whole last document, that is a complete trade, not a stub. The bumped `updatedAt` also stops it pushing an older copy over the tombstone. Vite reloads open tabs on save, so in practice the window is one page load.
9. **Tombstones accumulate.** Each one is a full trade document (about 1.4 KB), and every page load lists them with the live trades (§7). There is no purge yet: `serverDeleteTrade` is kept for one. A purge is safe only once every profile has synced past a tombstone, because each profile's local dead record keeps honouring it.
10. **Deleting an imported trade in the app** now sticks in both profiles. A later import skips it (`skip-deleted-in-app`) unless `--force`.

## 9. Trade deletes (decision A, implemented)

Before, `syncTradesFromServer` pushed any local trade missing on the server back up, and trades had no tombstones. So any delete, the trader's own or the importer's, was undone by the other profile's next load. The lead chose option A, and it's implemented as described in §1:
- tombstones, a local dead record, and "a tombstone always wins";
- only a tombstone for that exact uid removes a local trade;
- 9 tests.

The importer's `--delete`/`--prune` now write full-document tombstones. `e2e/app_delete.e2e.test.ts` shows the delete sticking after a profile has synced.

## 10. Other issues found, not fixed (outside this task)

- The 14 stale tests and the `tsc` and lint errors listed in §2.
- `addTagDefinition` appends a duplicate in-memory entry when the tag id already exists; it clears on reload.
- `manualCloseTrade` stores `exitTimeOfDay` in raw UTC. SL/TP exits use the display timezone.
- `captureScreenshotsForTrade` bumps the local `updatedAt` but pushes the older stamp, so each closed trade is re-pushed once on the next load. That is probably the 26 trade files the running app rewrote in the real store at 00:29:58, before my store edit. The importer wrote nothing to the real store.
- `dates.json` for GOLD_DUKA is JST-based, so it lists empty Saturdays when viewed in London.

## Files

- App:
  - `src/utils/tagSync.ts` (new)
  - `src/utils/tradeSync.ts`
  - `src/types/index.ts`
  - `src/db/database.ts`
  - `src/store/useStore.ts`
  - `src/store/tagDefinitionSync.test.ts` (new)
  - `src/store/tradeTombstones.test.ts` (new)
- Importer (`agents/app_import/`):
  - `import_trades.py`
  - `make_synthetic.py`
  - `e2e/run_e2e.py`
  - `e2e/app_sync.e2e.test.ts`, `e2e/app_delete.e2e.test.ts`, `e2e/scale.e2e.test.ts`, `e2e/vitest.e2e.config.ts`
  - `e2e/scale_check.py`, `e2e/idb_bench.py`, `e2e/list_bench.py`, `e2e/list_bench_entry.tsx`
  - `e2e/synthetic_trades.{pkl,csv}`: test data only, not real trades
