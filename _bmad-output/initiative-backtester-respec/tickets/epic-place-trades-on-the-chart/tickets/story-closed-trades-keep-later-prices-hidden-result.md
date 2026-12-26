---
title: "Closed trades keep later prices hidden"
ticket: 1
status: built
interactive: false
review: "none"
baseline_revision: "3c912f79163d415806ff5395b67252e1d6d377e6"
---

# Result

The rules for what may show at the replay time are in `backtester/src/utils/tradeAsOf.ts`. The stored trade is not changed by looking back.

## Verification & AC Proof

Commands, from `backtester/`: `npm test` (566 passed), `npx tsc -b` (clean), `npm run lint` (13 known problems, none new). The live check used synthetic gold served by Playwright, a scratch `DATA_DIR`, and ports 5199 and 8899.

Tests are in `src/store/laterPrices.test.tsx` unless named.

| ID | Implementation (file:line) | Executed Test / Command | Observed Result |
| --- | --- | --- | --- |
| E03-REQ-01 | utils/tradeScreenshot.ts:209 | `tradeScreenshot.test.ts`; live | Candles and EMA on all three charts end at the exit minute, for a manual close and a target hit |
| E03-REQ-02 | utils/tradeAsOf.ts:110, components/Trade/TradeList.tsx:230 | "screenshots" (3 tests); live | Hidden with a reason, then shown, for new, older and pre-weekend screenshots |
| E03-REQ-03 | utils/tradeAsOf.ts:92, store/useStore.ts:958, 1036, 1852 | "Potential Max RR" | 1R at 10:00 while the stored value is 5 |
| E03-REQ-04 | utils/tradeAsOf.ts:39, store/useStore.ts:1783, 1859 | "Potential Max RR" | 5 after reload in the list and statistics; 3 when the stop is hit first; a jump to a later day catches up |
| E03-REQ-63 | utils/tradeAsOf.ts:55 | "after going back"; live (totals) | Exit, result and exit tags left out until the exit; partial close and open size shown |
| E03-REQ-64 | utils/tradeAsOf.ts:55 | "leaves out a trade not yet entered" | Not in list or totals; still saved |
| INV-3 | all of the above | as above | Holds for the story's three places |
| INV-7 | cheap date tests before time zone work | live, 500 closed trades, 30-minute steps | Median step 36 ms list closed, 63 ms list open; baseline 37 ms and 68 ms |
| OKR-2 | not measured | NOT VERIFIED (ask the user) | |

## Rulings

- Ruling: before its exit a trade shows the stop set at entry - the time of a stop move is not recorded until E03-REQ-12, so a later move must not show - cost if wrong: a move made before the replay time does not show in that view. The target shows its last value.
- Ruling: statistics and Strategy Builder keep the furthest Potential Max RR replay has reached; going back lowers only what the open backtest shows - they span backtests, as the story assumes for hidden trades - cost if wrong: they show a value from after the current replay time.
- Ruling: before its exit a trade counts as open in the list, so the default "Closed" filter does not list it (it is under "Active" and "All") - it has no result at that time - cost if wrong: change the filter to include it.
- Ruling: a new screenshot ends with the exit minute even if replay has moved on while it is drawn.

## Separate finding

The browser console logs "Maximum update depth exceeded" while stepping a backtest with 500 closed trades in the live check. It also happens without this change. Not fixed.

## Review fixes

Tests are in `backtester/src/utils/tradeAsOf.test.ts`.

- Potential Max RR no longer needs a candle at the entry time, which can be the start of a 4-hour, daily or weekly candle. It only checks that every year from entry to exit is loaded.
- An older screenshot's end is now capped at the instrument's last price, so it does not stay hidden at the end of the data.
