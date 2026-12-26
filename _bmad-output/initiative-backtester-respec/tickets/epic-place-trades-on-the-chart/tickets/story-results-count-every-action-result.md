---
title: "Results count every action"
ticket: 3
status: built
interactive: false
review: "none"
baseline_revision: "0854fea8cc92ee10c848ba21fdd3bf98d5083eb8"
---

# Result

A trade is now its list of actions. `backtester/server/tradeResults.mjs` works out status, sizes, legs, R, profit and Max RR from the list, in the browser and on the server. The server converts earlier trades once, after a backup (`backtester/server/conversion.mjs`).

## Verification & AC Proof

Commands, from `backtester/`: `npm test` (613 passed), `npx tsc -b` (clean), `npm run lint` (13 known problems, none new).

The live check used synthetic gold served by Playwright, a scratch `DATA_DIR`, ports 5191, 5192, 8891 and 8892. It first made trades with the app and server from before this change, then replaced the server while that page stayed open.

Tests: A = `src/store/tradeActions.test.tsx`, M = `src/utils/tradeResults.test.ts`, C = `server/conversion.test.mjs`.

| ID | Implementation | Executed test | Observed result |
| --- | --- | --- | --- |
| E03-REQ-12 | src/utils/tradeCalculations.ts (placeTrade to createReentry) | A "adds each thing done" | Actions in order with market times, the same after a reload with an empty browser |
| E03-REQ-13 | server/tradeResults.mjs partsOf | M "R adds up by entry" | +2R, -1R, +1.5R; a later stop move changes nothing; A: stop at the fill |
| E03-REQ-14 | riskOfEntry, partsOf | M "R follows what was risked" | 2 x risk at sizes 1 and 2 |
| E03-REQ-15 | partsOf | M "profit is..." | 22.5 long and short |
| E03-REQ-16 | store cancelOrder | A "keeps a cancelled order" | Kept; statistics and list summary count 1 trade |
| E03-REQ-17 | every screen reads pnl and rMultiple | A "shows one trade"; live | Panel, list, statistics, Strategy Builder agree; live close message +2.00R |
| E03-REQ-18, 19 | convertTrade | C, M "a trade saved before"; live | Same entries, exits, levels, comment, tags, playbook, screenshots. Live: size 2 4R -> 2R; added-to 23.33 -> 22.5; the rest unchanged |
| E03-REQ-20 | server/conversion.mjs, index.mjs | C (unwritable folder, stops after 0, 1, 3, 5 writes); live | Nothing converted, 503 and a notice; finished exactly once after a restart |
| E03-REQ-21 | server/backtests.mjs `tradeFormat` | C "refuses a trade saved by a page from before"; live | Refused, trade unchanged, the old page says to reload |
| E03-REQ-22 | utils/importExport.ts | A "adds an earlier export file" | Same entries and exits, 2R |
| E03-REQ-63 | utils/tradeAsOf.ts rewound | A "shows no addition"; laterPrices | No later addition, stop, target or total |
| E03-REQ-65 | entry actions | M, A | Time, price, size, stop and R per entry |
| E03-REQ-67 | one trade record | A "shows one trade" | One row, counted once |
| E03-REQ-68 | components/Trade/TradeParts.tsx | A "opens to every entry and exit"; live | All parts in the list and the panel |
| E03-REQ-77 | maxRROf, calculatePotentialMaxRR | M "weighs each entry" | 2R at both sizes |
| INV-7 | STORE_VERSION 7 | A; live | New app with the old server asks for a restart; no record changes |
| OKR-2 | not measured | NOT VERIFIED (ask the user) | |

High-risk check on real trades: NOT VERIFIED (no real data here). On synthetic data only the trade added to after a partial close changed profit.

## Rulings

- Ruling: the table's case for E03-REQ-12 says eight actions but lists seven steps; the list holds seven for those steps, and one for each further change - cost if wrong: none to results.
- Ruling: an addition takes the trade's stop at that moment, or the first stop where the moved one is no longer on the losing side of its price - an entry needs a distance to measure R by - cost if wrong: its shown stop and R risked differ; results do not, until story 4 lets R be chosen.
- Ruling: action times are market times (the last minute shown), as legs already were.
- Ruling: a converted trade keeps its stored Potential Max RR - the server has no prices to redo it - cost if wrong: a trade with additions counts its first entry only.
- Ruling: a converted trade's entries all take its recorded furthest price for Max RR - when it was reached is not known - cost if wrong: Max RR of an earlier added-to trade is too high.
- Ruling: the side panel's R-Multiple of an open trade now includes what was closed, as Total P&L does.
- Ruling: Weighted Entry of an open trade counts only what is still open.
- Ruling: the closed-trade card does not count down while its entries and exits are shown.
- Ruling: an order that has not filled can only be cancelled, not closed.

## Review fixes

Each was reproduced by a failing test first.

- A closed trade saved with the typed size of its last exit (at most 0.001 short) stays closed when converted or imported: that exit takes everything still open (M "closed trades saved with the typed size").
- A stop or target being dragged is held apart from the trade (`levelPreview`), so replay checks, fills and saves with the old level until release (A "checks and stores the old stop", "fills an order with the old stop"). The side panel now shows the new level on release, not during the drag.
- Retries of a failed conversion reuse the first backup, and the notice says no trade was changed only when the backup failed (C "makes one backup", A "says no trade was changed").
- An order whose stop was moved past its entry fills measuring R from its first stop (M "moved past its entry").

## Known limits

- A page from before this change that closes a trade can still save that close's screenshots; the trade itself is refused and stays open. A later real close draws them again.
- Exits can name the entry they come out of (`entry`), oldest first otherwise. Stops still close the whole trade; story 8 changes that.

## Interfaces for later stories

- `Trade.actions` is the saved truth; `legs` and result fields are worked out by `withResults`. Read parts with `partsOf`, open R with `openR`, R for a new entry with `riskOfEntry` (server/tradeResults.mjs).
- Change a trade with `placeTrade`, `fillOrder`, `cancelOrder`, `moveLevels`, `createPartialExit`, `createReentry` (src/utils/tradeCalculations.ts), from the stored trade.
- Saves of trades carry `tradeFormat: TRADE_FORMAT`. STORE_VERSION is 7.
