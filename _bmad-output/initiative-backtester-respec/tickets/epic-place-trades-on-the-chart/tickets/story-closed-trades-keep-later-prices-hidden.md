---
id: 1
type: story
title: "Closed trades keep later prices hidden"
parent: epic-place-trades-on-the-chart
covers: [E03-REQ-01, E03-REQ-02, E03-REQ-03, E03-REQ-04, E03-REQ-63, E03-REQ-64]
okrs: [OKR-2]
invariants: [INV-3, INV-7]
context: [_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md]
after: []
refined: false
hitl: false
risk: medium
---

# Closed trades keep later prices hidden

## Description

The user closes a trade and carries on replaying without seeing what happens next. Today three places give it away.

- **Screenshots:** they show about 4 hours after the exit on the 1-minute and 3-minute charts, and a day after it on the 15-minute chart.
- **Potential Max RR:** it is worked out from prices up to the end of the day the trade closed on.
- **After going back:** the trade list and side panel still show the exit and result.

## Requirements

- **E03-REQ-01 — Screenshots stop at the replay time:** WHEN the app takes a trade's screenshots, the app shall draw only prices up to the replay time.
- **E03-REQ-02 — Later screenshots hidden:** WHILE the replay time is before the last price a saved screenshot shows, the app shall hide that screenshot and say why.
- **E03-REQ-03 — Potential Max RR stops at the replay time:** WHILE a backtest is open, the app shall work out each closed trade's Potential Max RR only from prices up to the replay time.
- **E03-REQ-04 — Potential Max RR catches up:** WHEN replay moves on after a trade has closed, the app shall update that trade's Potential Max RR until its first stop is hit or the day it closed on ends.
- **E03-REQ-63 — Later results hidden:** WHILE the replay time is before a trade's exit, the app shall leave that exit, the trade's result, its exit note and exit tags, and everything done to the trade after the replay time out of the open backtest's trade list, side panel and totals.
- **E03-REQ-64 — Later trades hidden:** WHILE the replay time is before a trade's entry, the app shall leave that trade out of the open backtest's trade list, side panel and totals.

## Invariants & Boundaries

- Binding invariants: `INV-3` (No future candles), `INV-7` (Always working)
- Must not change: Screenshots already saved. They are hidden until replay has passed them, not deleted.
- Must not change: The prices shown before the entry, and the setting that turns screenshots off.
- Must not change: Max RR, which already uses only prices while the trade is open.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E03-REQ-01 | Close a trade by hand at 10:00, then another by a skip that stops at its target | All three charts end at the replay time, and an unfinished candle holds only the minutes shown | Automated test and live app |
| E03-REQ-01 | Close a trade while an EMA is shown | The EMA in the screenshot ends at the replay time too | Automated test |
| E03-REQ-02 | Open a trade whose screenshots were saved before this change, with replay at its exit; then move a full day on | Hidden with a reason at first, then shown | Automated test and live app |
| E03-REQ-02 | Open a trade closed shortly before the weekend, whose screenshots were saved before this change, with replay a day after the exit; then move past the 240th one-minute candle after it | Still hidden at first, then shown | Automated test |
| E03-REQ-02 | Close a trade at 11:00, then go back to 10:30 | Its screenshots are hidden until replay reaches 11:00 again | Automated test |
| E03-REQ-03 | A long closes at +1R at 10:00 and price reaches +5R at 14:00; look at 10:00 | Potential Max RR is what price had reached by 10:00 | Automated test |
| E03-REQ-04 | Carry on the same trade to 14:00, reload, then open playbook statistics | It shows 5, in the trade list and in the statistics | Automated test |
| E03-REQ-04 | The first stop is hit at 12:00, before price reaches +5R | It stays at the best reached before 12:00 | Automated test |
| E03-REQ-63 | Close a trade at 11:00, then go back to 10:30; then move on to 11:00 | The trade list, side panel and totals show no exit, P&L or R at 10:30, and show them again at 11:00 | Automated test and live app |
| E03-REQ-63 | Partly close at 10:20 and close at 11:00, then go back to 10:30 | The partial close shows; the final exit and the trade's result do not | Automated test |
| E03-REQ-63 | Go back to 10:10 in that case | Neither close shows, and the size is the one open at 10:10 | Automated test |
| E03-REQ-64 | A trade entered at 10:00 and closed; go back to 09:30 | It is in neither the list nor the totals, and is not deleted | Automated test |
| INV-7 | Move replay a week on in 30-minute steps in a backtest with 500 closed trades | Each step takes about as long as before this change | Live app |

Verify: Close a trade and open its screenshots and Potential Max RR at once: neither shows anything after the replay time. Move on past a better price that day: Potential Max RR rises.

## References

- parent — {project-root}/_bmad-output/initiative-backtester-respec/tickets/epic-place-trades-on-the-chart/epic-place-trades-on-the-chart.md, section Requirements
- architecture — {project-root}/_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md, section Invariants and decisions (AD-3, AD-4, AD-10)

## Notes

- Decision: 2026-12-26, after going back, a closed trade's exit and result stay hidden until replay reaches the exit again (user).
- Assumption: going back before a trade's entry hides the whole trade, as INV-3 implies. Playbook statistics and the Strategy Builder, which span backtests, still count it.
- Decision: 2026-12-25, screenshots and Potential Max RR must respect INV-3 (user).
- Assumption: a new screenshot ends at the exit and is not taken again later, so it no longer shows what happened after the trade.
- Assumption: a screenshot saved before this change does not record its own end, so it is treated as ending at the later of one day after the exit and the 240th one-minute candle after the exit. The 1-minute and 3-minute shots run that many candles on, which over a weekend is more than a day.
- It needs nothing else in this epic, so it can be built first or on its own.
- From the code, 2026-12-26: renderChart in src/utils/tradeScreenshot.ts reads all loaded candles; candlesWhileHeld in src/store/useStore.ts runs to the end of the exit day, and both manualCloseTrade and withExitDetails use it. TradeList.tsx does not filter by replay time. partialExitTrade can also close a trade, and then sets neither Potential Max RR nor the exit zone tags.
