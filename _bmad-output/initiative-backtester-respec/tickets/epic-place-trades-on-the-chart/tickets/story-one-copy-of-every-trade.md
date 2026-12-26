---
id: 2
type: story
title: "One copy of every trade"
parent: epic-place-trades-on-the-chart
covers: [E03-REQ-05, E03-REQ-06, E03-REQ-07, E03-REQ-08, E03-REQ-09, E03-REQ-10, E03-REQ-11, E03-REQ-76]
okrs: [OKR-2]
invariants: [INV-4, INV-7]
context: [_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md]
after: [1, "2.5"]
refined: false
hitl: false
risk: high
---

# One copy of every trade

## Description

The server already holds the saved trades. Each Chrome profile still keeps its own copy for playbook statistics and the Strategy Builder, and its own copy of screenshots.

- **Results:** both screens read the server's trades.
- **Old copies:** each profile sends any screenshot the server lacks, then removes its own copies after a backup.
- **Export:** the file includes screenshots, which it leaves out today.

## Requirements

- **E03-REQ-05 — Only on the server:** The app shall keep the only saved copy of each trade and trade screenshot on the server.
- **E03-REQ-06 — Screenshots carried over:** WHEN a Chrome profile first opens this version, the app shall copy to the server each screenshot that only that profile holds, if its trade still exists.
- **E03-REQ-07 — Browser copies removed:** WHEN a profile's screenshots are all on the server, the app shall remove that profile's own copies of trades and screenshots.
- **E03-REQ-08 — Nothing removed without a backup:** IF the backup or the copying fails, THEN the app shall keep that profile's copies and show an error.
- **E03-REQ-09 — Same results in both profiles:** The app shall work out playbook statistics and Strategy Builder results from the trades on the server.
- **E03-REQ-10 — No results without the server:** IF the server cannot be reached, THEN the app shall say that results cannot be loaded, instead of showing none.
- **E03-REQ-11 — Screenshots in the export file:** WHEN the user exports and then imports a file, the app shall restore each trade's screenshots on its copy.
- **E03-REQ-76 — Failed screenshot save:** IF a screenshot cannot be saved to the server, THEN the app shall show an error, keep the image and try again while the page is open, and mark the trade as having screenshots only once they are saved.

## Invariants & Boundaries

- Binding invariants: `INV-4` (Shared data), `INV-7` (Always working)
- Must not change: What the statistics and the Strategy Builder show, apart from trades that a profile's copy had missed.
- Must not change: Tags stay in the browser database; owner: epic-notes-become-tags.
- Must not change: A trade is still saved only together with its backtest.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E03-REQ-05 | Close a trade, then look in the browser database | It holds no trades and no screenshots | Automated test and live app |
| E03-REQ-05 | Close a trade in one Chrome profile and open the backtest in the other | The trade and its screenshots show there | Live app |
| E03-REQ-06 | One profile holds a screenshot the server lacks, one the server has, and one of a deleted trade | Only the first is copied. The server's own is unchanged | Automated test |
| E03-REQ-07 | Open this version twice in each profile | Copies are removed the first time, and nothing is copied or removed the second | Automated test |
| E03-REQ-08 | Repeat with a backup folder that cannot be written, then with the server stopping halfway through the copying | Nothing is removed and an error shows. It finishes on the next start | Automated test |
| E03-REQ-09 | Open playbook statistics and the Strategy Builder in both profiles, after a trade was changed in one | Both show the same numbers | Automated test and live app |
| E03-REQ-10 | Stop the server, then open playbook statistics and the Strategy Builder | Each says that results cannot be loaded | Automated test and live app |
| E03-REQ-11 | Export a backtest whose trades have screenshots, import it into an empty data folder | Each copied trade shows its own screenshots, and the originals keep theirs | Automated test and live app |
| E03-REQ-11 | Import a file exported before this change | Its trades are added without screenshots, as today | Automated test |
| E03-REQ-76 | Stop the server, close a trade, then start it again | An error shows; the screenshots are saved afterwards, and the trade shows none until then | Automated test |
| INV-7 | Open the new app while the previous server still runs | It asks for a restart and changes no saved record | Live app |

Verify: Open playbook statistics in both Chrome profiles and see the same numbers. Export, then import into an empty data folder: the trades and their screenshots are there.

## References

- parent — {project-root}/_bmad-output/initiative-backtester-respec/tickets/epic-place-trades-on-the-chart/epic-place-trades-on-the-chart.md, section Requirements
- architecture — {project-root}/_bmad-output/initiative-backtester-respec/arch-spine-backtester-respec/arch-spine-backtester-respec.md, section Invariants and decisions (AD-1, AD-2, AD-9, AD-10)

## Notes

- Assumption: this comes before the change to how a trade is saved, so that only one copy has to be converted.
- High-risk check: in a scratch data folder, compare every trade and screenshot on the server before and after. Nothing is missing or changed, and the backup holds every removed browser copy.
- From the code, 2026-12-26: src/utils/tradeCache.ts keeps the copies, and playbook statistics and StrategyBuilder.tsx read them through getAllTrades. Store actions find trades by the browser's own number (removeTradeById, editTradeById, activeTrade.id); they must use the uid instead.
